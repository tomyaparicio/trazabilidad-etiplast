"""
Router de fotos — Etiplast ERP
==============================
Fotos y PDF de la etiqueta de cada presentación (`cliente_productos`) y la foto
de perfil de cada marca (`clientes`), guardados en Cloudflare R2. Ver
`services/fotos.py` para el porqué del diseño.

    GET    /api/clientes/{cliente_id}/productos/{producto_id}/fotos
    POST   /api/clientes/{cliente_id}/productos/{producto_id}/fotos        (bytes de la foto o el PDF)
    DELETE /api/clientes/{cliente_id}/productos/{producto_id}/fotos/{foto_id}
    PUT    /api/clientes/{cliente_id}/foto                                 (bytes de la foto de perfil)

La subida llega como el cuerpo crudo del pedido (`image/...` o `application/pdf`), no
como formulario multipart: es UN archivo y el proxy de Next lo reenvía tal cual.
"""
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from core.database import get_db
from core.security import require_permiso
from models import Cliente, ClienteProducto, ClienteProductoFoto
from routers.clientes import _nombre_cliente, _nombre_producto
from services import auditoria, fotos
from services.fotos import Almacen

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["fotos"])

_SIN_CONFIGURAR = "Las fotos todavía no están configuradas en el servidor. Avisale al administrador."
_DEMASIADO_GRANDE = "El archivo pesa más de 4 MB. Elegí una foto más chica o un PDF más liviano."


async def leer_imagen(request: Request) -> bytes:
    """El cuerpo del pedido, cortando apenas pasa el máximo.

    Es async porque lee el stream, pero NO toca la base: no traba el servidor
    (ver tests/test_servidor_no_se_traba.py).
    """
    largo = request.headers.get("content-length")
    if largo and largo.isdigit() and int(largo) > fotos.MAX_BYTES:
        raise HTTPException(status_code=413, detail=_DEMASIADO_GRANDE)
    datos = bytearray()
    async for parte in request.stream():
        datos.extend(parte)
        if len(datos) > fotos.MAX_BYTES:
            raise HTTPException(status_code=413, detail=_DEMASIADO_GRANDE)
    return bytes(datos)


def _presentacion(db: Session, cliente_id: int, producto_id: int) -> ClienteProducto:
    producto = db.query(ClienteProducto).filter(
        ClienteProducto.id == producto_id,
        ClienteProducto.cliente_id == cliente_id,
    ).first()
    if not producto:
        raise HTTPException(status_code=404, detail="Presentación no encontrada")
    return producto


def _con_url(foto: ClienteProductoFoto, almacen: Almacen) -> dict:
    return {**foto.to_dict(), "url": almacen.url_temporal(foto.clave)}


def _requerir(almacen: Optional[Almacen]) -> Almacen:
    if almacen is None:
        raise HTTPException(status_code=503, detail=_SIN_CONFIGURAR)
    return almacen


@router.get(
    "/clientes/{cliente_id}/productos/{producto_id}/fotos",
    summary="Fotos de la etiqueta de una presentación",
)
def listar_fotos(
    cliente_id: int,
    producto_id: int,
    user: dict = Depends(require_permiso("clientes:ver")),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
):
    _presentacion(db, cliente_id, producto_id)
    almacen = _requerir(almacen)
    filas = (
        db.query(ClienteProductoFoto)
        .filter(ClienteProductoFoto.cliente_producto_id == producto_id)
        .order_by(ClienteProductoFoto.created_at, ClienteProductoFoto.id)
        .all()
    )
    return [_con_url(f, almacen) for f in filas]


@router.post(
    "/clientes/{cliente_id}/productos/{producto_id}/fotos",
    status_code=201,
    summary="Subir una foto o un PDF de la etiqueta (cuerpo = bytes JPG, PNG, WEBP o PDF)",
)
def subir_foto(
    cliente_id: int,
    producto_id: int,
    user: dict = Depends(require_permiso("clientes:editar")),
    datos: bytes = Depends(leer_imagen),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
):
    producto = _presentacion(db, cliente_id, producto_id)
    almacen = _requerir(almacen)
    if not datos:
        raise HTTPException(status_code=400, detail="No llegó ningún archivo.")
    tipo = fotos.detectar_tipo(datos)
    if tipo is None:
        raise HTTPException(
            status_code=415,
            detail="El archivo no es una foto ni un PDF. Tiene que ser JPG, PNG, WEBP o PDF.",
        )

    # Primero R2, después la base: así nunca queda una fila apuntando a nada.
    clave = fotos.clave_nueva(producto.id, tipo)
    try:
        almacen.subir(clave, datos, tipo)
    except Exception:  # noqa: BLE001 — cualquier falla de R2 es «no se pudo guardar»
        log.exception("Falló la subida a R2 de %s", clave)
        raise HTTPException(status_code=502, detail="No se pudo guardar el archivo. Probá de nuevo.")

    foto = ClienteProductoFoto(
        cliente_producto_id=producto.id, clave=clave, content_type=tipo, tamano_bytes=len(datos),
    )
    try:
        db.add(foto)
        db.flush()
        auditoria.registrar(
            db, user, "crear", "cliente_producto_foto", foto.id,
            f"Subió {fotos.nombre_del_tipo(tipo)} de {_nombre_producto(producto)} de {_nombre_cliente(producto.cliente)}",
            datos={"cliente_id": cliente_id, "cliente_producto_id": producto.id,
                   "content_type": tipo, "tamano_bytes": len(datos)},
        )
        db.commit()
    except Exception:
        db.rollback()
        fotos.borrar_sin_fallar(almacen, [clave])   # que no quede el archivo suelto
        raise
    db.refresh(foto)
    return _con_url(foto, almacen)


@router.delete(
    "/clientes/{cliente_id}/productos/{producto_id}/fotos/{foto_id}",
    status_code=204,
    summary="Borrar una foto o un PDF de la etiqueta",
)
def borrar_foto(
    cliente_id: int,
    producto_id: int,
    foto_id: int,
    user: dict = Depends(require_permiso("clientes:editar")),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
):
    producto = _presentacion(db, cliente_id, producto_id)
    foto = db.query(ClienteProductoFoto).filter(
        ClienteProductoFoto.id == foto_id,
        ClienteProductoFoto.cliente_producto_id == producto.id,
    ).first()
    if not foto:
        raise HTTPException(status_code=404, detail="Foto no encontrada")

    clave = foto.clave
    auditoria.registrar(
        db, user, "eliminar", "cliente_producto_foto", foto.id,
        f"Borró {fotos.nombre_del_tipo(foto.content_type)} de {_nombre_producto(producto)} de {_nombre_cliente(producto.cliente)}",
        datos={"cliente_id": cliente_id, "cliente_producto_id": producto.id},
    )
    db.delete(foto)
    db.commit()
    # Después del commit: si R2 falla, la foto ya no se ve y queda anotada en el log.
    fotos.borrar_sin_fallar(almacen, [clave])


# ─── Foto de perfil de la marca ──────────────────────────────────────────────

@router.put(
    "/clientes/{cliente_id}/foto",
    summary="Poner o cambiar la foto de perfil de una marca (cuerpo = bytes JPG, PNG o WEBP)",
)
def subir_foto_marca(
    cliente_id: int,
    user: dict = Depends(require_permiso("clientes:editar")),
    datos: bytes = Depends(leer_imagen),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
):
    cliente = db.query(Cliente).filter(Cliente.id == cliente_id).first()
    if not cliente:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    almacen = _requerir(almacen)
    if not datos:
        raise HTTPException(status_code=400, detail="No llegó ninguna foto.")
    tipo = fotos.detectar_tipo(datos)
    if tipo is None or tipo == "application/pdf":
        raise HTTPException(status_code=415, detail="El archivo no es una foto. Tiene que ser JPG, PNG o WEBP.")

    # Primero R2, después la base, y la foto anterior se borra recién al final:
    # si algo falla en el medio, la marca se queda con la que tenía.
    clave, anterior = fotos.clave_de_marca(cliente.id, tipo), cliente.foto_clave
    try:
        almacen.subir(clave, datos, tipo)
    except Exception:  # noqa: BLE001 — cualquier falla de R2 es «no se pudo guardar»
        log.exception("Falló la subida a R2 de %s", clave)
        raise HTTPException(status_code=502, detail="No se pudo guardar la foto. Probá de nuevo.")

    try:
        cliente.foto_clave = clave
        auditoria.registrar(
            db, user, "actualizar", "cliente", cliente.id,
            f"{'Cambió' if anterior else 'Subió'} la foto de {_nombre_cliente(cliente)}",
            datos={"campos": ["foto"], "content_type": tipo, "tamano_bytes": len(datos)},
        )
        db.commit()
    except Exception:
        db.rollback()
        fotos.borrar_sin_fallar(almacen, [clave])   # que no quede el archivo suelto
        raise
    if anterior:
        fotos.borrar_sin_fallar(almacen, [anterior])
    return {"foto_url": fotos.url_de(almacen, clave)}
