"""Parámetros de producción: los lee cualquiera con sesión, los cambia sólo un admin."""
import logging

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from core.database import get_db
from core.security import verify_admin, verify_token
from services import auditoria
from services import parametros as servicio

logger = logging.getLogger(__name__)
router = APIRouter(tags=["parametros"])


@router.get("/api/parametros", summary="Parámetros de producción vigentes")
def listar_parametros(
    _user: dict = Depends(verify_token),
    db: Session = Depends(get_db),
):
    # Lo lee cualquiera con sesión: el formulario de alta de órdenes lo usa la
    # gente de planta, no sólo el administrador.
    return servicio.listar(db)


@router.put("/api/admin/parametros/{clave}", summary="Cambiar un parámetro de producción")
def cambiar_parametro(
    clave: str,
    # `object` y no `float`: con `float` FastAPI convertiría «60» (texto) o
    # `true` en número sin avisar. La validación de verdad la hace el servicio.
    valor: object = Body(..., embed=True),
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    try:
        anterior, nuevo = servicio.guardar(db, clave, valor)
    except servicio.ParametroDesconocido:
        raise HTTPException(status_code=404, detail="Ese parámetro no existe")
    except servicio.ValorInvalido as e:
        raise HTTPException(status_code=422, detail=str(e))

    definicion = servicio.CATALOGO[clave]
    auditoria.registrar(
        db, admin, "actualizar", "parametro", None,
        f"{definicion.nombre}: {anterior} → {nuevo} {definicion.unidad}",
        datos={"clave": clave, "antes": anterior, "despues": nuevo},
    )
    db.commit()
    logger.info("Admin %s cambió %s: %s → %s", admin.get("email"), clave, anterior, nuevo)
    return servicio.describir(db, clave)
