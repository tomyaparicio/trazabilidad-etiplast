"""
Router de Órdenes de Trabajo — Etiplast ERP
============================================
CRUD completo de órdenes de trabajo con manejo de bobinas de extrusión.
Genera números correlativos tipo OT-0001.
"""
import json
import logging
from datetime import date, datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session, joinedload, selectinload

from core.bloqueos import con_bloqueos
from core.database import get_db
from core.security import es_admin, require_permiso, verify_token
from models import (
    ETAPA_CIERRE, ETAPAS_ESCANEABLES, ETAPAS_PRODUCCION, Cliente, ClienteProducto, Maquina,
    OrdenExtrusionBobina, OrdenTrabajo, PlanProduccion, User,
)
from schemas import (
    VolverEtapaSchema,
    EscaneoEtapaSchema, OrdenCreateSchema, OrdenUpdateSchema,
    RehacerOrdenSchema, DevolverOrdenSchema,
)
from services import auditoria, escaneo, parametros
from services import notificaciones as notificaciones_service
from services.borrado import borrar
from services.extrusion import calcular_metros_extrusion
from services.numeracion import generar_numero

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["ordenes"])

# Estados válidos de una OT (ver models.OrdenTrabajo).
ESTADOS_ORDEN = ("borrador", "pendiente", "en_proceso", "completada", "cancelada")


# ──────────────────────────────────────────────────────────────────────────────
# Helpers internos
# ──────────────────────────────────────────────────────────────────────────────

def _eager_options():
    return [
        joinedload(OrdenTrabajo.cliente),
        selectinload(OrdenTrabajo.cliente_producto),
        joinedload(OrdenTrabajo.bobinas),
        joinedload(OrdenTrabajo.creador),
        joinedload(OrdenTrabajo.responsable),
    ]


def _to_float(value) -> Optional[float]:
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (ValueError, TypeError):
        return None


def _to_int(value) -> Optional[int]:
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (ValueError, TypeError):
        return None


def _parse_date(raw) -> Optional[date]:
    """Parseo defensivo de fecha ISO 'YYYY-MM-DD'. None si vacío o inválido (nunca 500)."""
    if not raw:
        return None
    try:
        return date.fromisoformat(raw)
    except (ValueError, TypeError):
        return None


def _resolver_maquina_impresion(db: Session, valor) -> Optional[Maquina]:
    """Paso 0 de la OT: valida la impresora elegida y devuelve LA FILA del catálogo.

    Acepta el nombre o el código de la máquina (sin importar mayúsculas ni
    espacios de más). Vacío o None = todavía no eligieron, y eso se permite.
    Si la máquina no está en el catálogo, no es de impresión o está dada de
    baja, corta con 400 y un mensaje que se entiende sin ser técnico.

    DEVUELVE LA FILA ENTERA Y NO SÓLO EL NOMBRE. Antes devolvía el nombre y el
    id se descartaba acá mismo, teniéndolo en la mano. Ese descarte era el
    origen de un problema serio: la orden quedaba atada al catálogo SÓLO por un
    texto, y la ficha impresa cruza por ese texto para saber cómo es la hoja de
    la máquina —cuántos colores y si es la de film o la de autoadhesiva—. Al
    renombrar la impresora, al darla de baja o al deduplicar las dos filas de
    la autoadhesiva, el calce se rompía y una orden YA CARGADA pasaba a
    imprimirse con otra estructura. Ahora el que llama guarda las dos cosas: el
    nombre, que es lo que lee la gente de planta, y el id, que es el vínculo.
    """
    if valor is None:
        return None
    texto = str(valor).strip()
    if not texto:
        return None

    impresoras = (
        db.query(Maquina)
        .filter(Maquina.tipo == "impresion", Maquina.activa.is_(True))
        .order_by(Maquina.nombre)
        .all()
    )
    buscado = texto.casefold()
    for m in impresoras:
        if buscado in ((m.nombre or "").strip().casefold(),
                       (m.codigo or "").strip().casefold()):
            return m

    disponibles = ", ".join(m.nombre for m in impresoras) or "no hay ninguna cargada"
    raise HTTPException(
        status_code=400,
        detail=(
            f"La máquina de impresión «{texto}» no figura en el listado. "
            f"Elegí una de estas: {disponibles}."
        ),
    )


def _alto_del_producto(db: Session, cliente_producto_id) -> Optional[float]:
    """El alto (en cm) que tiene cargado la ficha del producto elegido."""
    if not cliente_producto_id:
        return None
    pr = (
        db.query(ClienteProducto)
        .filter(ClienteProducto.id == cliente_producto_id)
        .first()
    )
    return _to_float(pr.alto) if pr else None


def _aprender_maquina_del_producto(db: Session, cliente_producto_id, nombre_maquina) -> None:
    """Le guarda al producto la impresora con la que se hace, si todavía no tiene.

    POR QUÉ EXISTE: borrar una máquina del catálogo vacía
    `cliente_productos.maquina_impresora_id` en TODOS los productos que la
    usaban —la FK es `ON DELETE SET NULL`— y no hay backup del que sacarlo de
    vuelta. En vez de un script que adivine, el dato se repuebla trabajando:
    la primera orden que se carga eligiendo impresora se la deja grabada al
    producto, y de ahí en más el alta ya no tiene que preguntarla.

    NUNCA PISA UNA MÁQUINA YA GUARDADA. Que una orden se haya hecho por
    excepción en otra impresora no puede cambiar en qué máquina va ese
    producto de acá en adelante: eso se cambia en la ficha del producto, a
    mano y a propósito. Acá sólo se llena lo que está vacío.

    No falla nunca de cara al que carga la orden: `nombre_maquina` ya viene
    validado contra el catálogo por `_resolver_maquina_impresion`, y si por lo
    que fuera no se encontrara la fila, la orden se guarda igual. Esto es una
    mejora del dato, no un requisito del alta.
    """
    if not cliente_producto_id or not nombre_maquina:
        return

    producto = (
        db.query(ClienteProducto)
        .filter(ClienteProducto.id == cliente_producto_id)
        .first()
    )
    if producto is None or producto.maquina_impresora_id is not None:
        return

    maquina = (
        db.query(Maquina)
        .filter(Maquina.nombre == nombre_maquina, Maquina.tipo == "impresion")
        .first()
    )
    if maquina is None:
        return

    producto.maquina_impresora_id = maquina.id
    logger.info(
        "Producto %s aprendió su impresora: %s (id=%s)",
        cliente_producto_id, maquina.nombre, maquina.id,
    )


def _metros_extrusion(metros_enviados, cantidad, alto_cm) -> Optional[float]:
    """Los metros de film que se guardan en la orden.

    Si el que carga escribió los metros, mandan los de él: la pantalla ya hizo
    la cuenta y además el operario puede corregirla. Si no vinieron —una orden
    dada de alta por la API o por el agente de voz—, el backend la hace igual
    con la fórmula única de `services/extrusion.py`, así ninguna orden con
    cantidad y alto queda sin saber cuánto film preparar.
    """
    if metros_enviados is not None:
        return _to_float(metros_enviados)
    return calcular_metros_extrusion(cantidad, alto_cm)


def _sync_bobinas(db: Session, orden: OrdenTrabajo, bobinas_data: List[Dict]):
    """Reemplaza las bobinas de la orden con la lista enviada."""
    for b in list(orden.bobinas):
        db.delete(b)
    db.flush()
    for row in bobinas_data:
        db.add(OrdenExtrusionBobina(
            orden_id=orden.id,
            metros=_to_float(row.get("metros")),
            kg_bob=_to_float(row.get("kg_bob")),
            numero_lote=(row.get("numero_lote") or None),
        ))


def _autogenerar_lote(orden: OrdenTrabajo) -> str:
    """Genera el lote de trazabilidad: L-YYYYMMDD-NNNN (sufijo del número de OT)."""
    sufijo = orden.numero.split("-", 1)[-1] if orden.numero else str(orden.id)
    return f"L-{date.today().strftime('%Y%m%d')}-{sufijo}"


# ──────────────────────────────────────────────────────────────────────────────
# GET /api/ordenes
# ──────────────────────────────────────────────────────────────────────────────

@router.get("/ordenes", summary="Listar órdenes de trabajo con paginación y filtros")
def listar_ordenes(
    _user: dict = Depends(verify_token),
    db: Session = Depends(get_db),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    estado: Optional[str] = Query(None, description="Filtrar por estado"),
    cliente_id: Optional[int] = Query(None, description="Filtrar por cliente"),
    search: Optional[str] = Query(None, description="Buscar por número o cliente"),
):
    query = db.query(OrdenTrabajo)

    if estado:
        query = query.filter(OrdenTrabajo.estado == estado)

    if cliente_id:
        query = query.filter(OrdenTrabajo.cliente_id == cliente_id)

    if search:
        f = f"%{search}%"
        query = (
            query
            .outerjoin(Cliente, Cliente.id == OrdenTrabajo.cliente_id)
            .filter(
                OrdenTrabajo.numero.ilike(f) |
                Cliente.marca.ilike(f) |
                Cliente.razon_social.ilike(f)
            )
            .distinct()
        )

    total = query.count()

    ordenes = (
        query
        .options(*_eager_options())
        .order_by(OrdenTrabajo.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )

    return {
        "data":        [o.to_dict() for o in ordenes],
        "total":       total,
        "page":        page,
        "per_page":    per_page,
        "total_pages": -(-total // per_page) if total else 0,
    }


# ──────────────────────────────────────────────────────────────────────────────
# GET /api/ordenes/{id}
# ──────────────────────────────────────────────────────────────────────────────

@router.get("/ordenes/{orden_id}", summary="Obtener orden de trabajo por ID")
def obtener_orden(
    orden_id: int,
    user: dict = Depends(verify_token),
    db: Session = Depends(get_db),
):
    orden = (
        db.query(OrdenTrabajo)
        .options(*_eager_options())
        .filter(OrdenTrabajo.id == orden_id)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    # Qué etapas le corresponden y si quien mira la puede cerrar: la pantalla del
    # QR y el cambio de paso avisan ANTES de tocar, con la misma regla que después
    # aplica el escaneo. Sólo acá y no en el listado: hace consultas por orden.
    return {
        **orden.to_dict(),
        "etapas_aplicables": escaneo.etapas_aplicables(db, orden),
        "puede_cerrar": _puede_cerrar(db, user, orden),
    }


# ──────────────────────────────────────────────────────────────────────────────
# POST /api/ordenes
# ──────────────────────────────────────────────────────────────────────────────

def _puede_cerrar(db: Session, user: dict, orden: OrdenTrabajo) -> bool:
    """Cierra el responsable de producción de la orden (CU-04) o un administrador."""
    return es_admin(user, db) or (
        orden.responsable_id is not None and orden.responsable_id == user.get("id"))


def _exigir_que_pueda_cerrar(db: Session, user: dict, orden: OrdenTrabajo) -> None:
    """Vale para los tres caminos que cierran: el escaneo de `finalizado`, el alta
    y la edición del estado. Las etapas las sigue registrando cada operario."""
    if not _puede_cerrar(db, user, orden):
        raise HTTPException(
            status_code=403,
            detail="Sólo el responsable de la orden o un administrador puede cerrarla.",
        )


@router.post("/ordenes", status_code=201, summary="Crear nueva orden de trabajo")
# Numera con advisory lock: se suelta antes de responder cualquier error.
@con_bloqueos()
def crear_orden(
    payload: OrdenCreateSchema,
    user: dict = Depends(require_permiso("ordenes:crear")),
    db: Session = Depends(get_db),
):
    # exclude_none: las claves ausentes/None se omiten (los `.get(k, default)` siguen
    # funcionando, p.ej. bobinas/impresion_colores no se convierten en None).
    datos = payload.model_dump(exclude_none=True)

    cliente_id = datos.get("cliente_id")
    if not cliente_id:
        raise HTTPException(status_code=400, detail="cliente_id es requerido")

    if not db.query(Cliente).filter(Cliente.id == cliente_id).first():
        raise HTTPException(status_code=404, detail="Cliente no encontrado")

    # Validar cliente_producto_id si viene
    cliente_producto_id = datos.get("cliente_producto_id")
    if cliente_producto_id:
        if not db.query(ClienteProducto).filter(ClienteProducto.id == cliente_producto_id).first():
            raise HTTPException(status_code=404, detail="Producto de cliente no encontrado")

    estado = datos.get("estado", "borrador")
    if estado not in ESTADOS_ORDEN:
        raise HTTPException(status_code=400, detail=f"Estado inválido: {estado}")
    if estado == "completada" and not es_admin(user, db):
        raise HTTPException(status_code=403, detail="Sólo un administrador puede cargar una orden ya cerrada.")

    numero = generar_numero(db, OrdenTrabajo, "OT")

    # Colores: lista de hasta 6 strings
    colores = datos.get("impresion_colores", [])
    colores_json = json.dumps(colores) if colores else None

    # Fecha (parse defensivo; default hoy)
    fecha = _parse_date(datos.get("fecha")) or date.today()

    # Paso 0: con qué impresora se hace la orden (valida contra el catálogo).
    # Se guardan las DOS cosas: el nombre, que es lo que lee la gente de
    # planta, y el id, que es el vínculo que sobrevive a un rename o una baja.
    maquina_impresion = _resolver_maquina_impresion(db, datos.get("impresion_maquina"))
    impresion_maquina = maquina_impresion.nombre if maquina_impresion else None
    impresion_maquina_id = maquina_impresion.id if maquina_impresion else None

    # Metros de film: el alto sale de la ficha del producto, salvo que en la
    # pantalla lo hayan corregido a mano (y entonces viaja en troquelado_alto).
    alto_cm = datos.get("troquelado_alto")
    if alto_cm is None:
        alto_cm = _alto_del_producto(db, cliente_producto_id)
    extrusion_metros = _metros_extrusion(
        datos.get("extrusion_metros"), datos.get("cantidad"), alto_cm
    )

    # El producto aprende la impresora de esta orden si todavía no tenía ninguna.
    _aprender_maquina_del_producto(db, cliente_producto_id, impresion_maquina)

    orden = OrdenTrabajo(
        numero=numero,
        cliente_id=cliente_id,
        cliente_producto_id=cliente_producto_id,
        fecha=fecha,
        estado=estado,
        created_by=user.get("id"),
        responsable_id=_to_int(datos.get("responsable_id")),
        operador=datos.get("operador"),

        extrusion_ancho=_to_float(datos.get("extrusion_ancho")),
        extrusion_color=datos.get("extrusion_color"),
        extrusion_trat=datos.get("extrusion_trat"),
        # Sin micronaje (alta por voz o por API), arranca con el parámetro que
        # fija el admin. Antes quedaba vacío y la ficha impresa inventaba «60 µ».
        # SALVO EN LA AUTOADHESIVA: compra el material hecho, no extruye film,
        # y su hoja impresa no tiene micronaje. Ahí queda vacío.
        extrusion_espesor=(
            _to_float(datos.get("extrusion_espesor"))
            if datos.get("extrusion_espesor") is not None
            else None
            if maquina_impresion is not None and maquina_impresion.ficha_tipo == "autoadhesiva"
            else parametros.micronaje_por_defecto(db)
        ),
        extrusion_cant_bob=_to_int(datos.get("extrusion_cant_bob")),
        extrusion_metros=extrusion_metros,
        extrusion_formulacion=datos.get("extrusion_formulacion"),
        extrusion_maquina=datos.get("extrusion_maquina"),
        extrusion_observaciones=datos.get("extrusion_observaciones"),
        operador_extrusion=datos.get("operador_extrusion"),

        impresion_frente=datos.get("impresion_frente"),
        impresion_retroverso=datos.get("impresion_retroverso"),
        impresion_observaciones=datos.get("impresion_observaciones"),
        impresion_cilindro=_to_float(datos.get("impresion_cilindro")),
        impresion_colores=colores_json,
        impresion_maquina=impresion_maquina,
        impresion_maquina_id=impresion_maquina_id,
        operador_impresion=datos.get("operador_impresion"),

        troquelado_ancho=_to_float(datos.get("troquelado_ancho")),
        troquelado_cierre=_to_float(datos.get("troquelado_cierre")),
        troquelado_alto=_to_float(datos.get("troquelado_alto")),
        troquelado_envase=datos.get("troquelado_envase"),
        troquelado_maquina=datos.get("troquelado_maquina"),
        troquelado_observaciones=datos.get("troquelado_observaciones"),
        operador_troquelado=datos.get("operador_troquelado"),

        control_calidad=datos.get("control_calidad"),

        fecha_comprometida=_parse_date(datos.get("fecha_comprometida")),
        fecha_diseno=_parse_date(datos.get("fecha_diseno")),
        fecha_preprensa=_parse_date(datos.get("fecha_preprensa")),
        fecha_extrusion=_parse_date(datos.get("fecha_extrusion")),
        fecha_impresion=_parse_date(datos.get("fecha_impresion")),
        fecha_troquelado=_parse_date(datos.get("fecha_troquelado")),
        fecha_entrega=_parse_date(datos.get("fecha_entrega")),

        cantidad=_to_int(datos.get("cantidad")),
        total_final=_to_float(datos.get("total_final")),
        observaciones=datos.get("observaciones"),
    )
    db.add(orden)
    db.flush()  # obtener orden.id

    bobinas_data = datos.get("bobinas", [])
    for row in bobinas_data:
        db.add(OrdenExtrusionBobina(
            orden_id=orden.id,
            metros=_to_float(row.get("metros")),
            kg_bob=_to_float(row.get("kg_bob")),
            numero_lote=(row.get("numero_lote") or None),
        ))

    auditoria.registrar(
        db, user, "crear", "orden_trabajo", orden.id, f"Creó orden {orden.numero}",
        datos={"numero": orden.numero, "cliente_id": orden.cliente_id, "estado": orden.estado,
               "impresion_maquina": orden.impresion_maquina,
               "cantidad": orden.cantidad, "extrusion_metros": extrusion_metros},
    )
    # CU-02: avisa al responsable de producción (o a los admins).
    escaneo.notificar_orden(
        db, orden, user.get("id"), "orden_creada",
        f"Nueva orden {orden.numero}",
        f"Se creó la orden {orden.numero} y está disponible para iniciar su producción.",
    )
    db.commit()

    orden = (
        db.query(OrdenTrabajo)
        .options(*_eager_options())
        .filter(OrdenTrabajo.id == orden.id)
        .first()
    )
    return orden.to_dict()


# ──────────────────────────────────────────────────────────────────────────────
# PUT /api/ordenes/{id}
# ──────────────────────────────────────────────────────────────────────────────

@router.put("/ordenes/{orden_id}", summary="Actualizar orden de trabajo")
def actualizar_orden(
    orden_id: int,
    payload: OrdenUpdateSchema,
    user: dict = Depends(require_permiso("ordenes:editar")),
    db: Session = Depends(get_db),
):
    # exclude_unset: solo los campos enviados → actualización parcial (`if k in datos`).
    datos = payload.model_dump(exclude_unset=True)

    orden = (
        db.query(OrdenTrabajo)
        .options(*_eager_options())
        .filter(OrdenTrabajo.id == orden_id)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")

    antes = {"estado": orden.estado, "cliente_id": orden.cliente_id,
             "fecha": orden.fecha.isoformat() if orden.fecha else None}

    # Campos simples
    if "estado" in datos:
        if datos["estado"] not in ESTADOS_ORDEN:
            raise HTTPException(status_code=400, detail=f"Estado inválido: {datos['estado']}")
        # Sólo si la CIERRA: el formulario siempre manda el estado actual, y
        # corregir un dato de una orden ya cerrada no es cerrarla.
        if datos["estado"] == "completada" and orden.estado != "completada":
            _exigir_que_pueda_cerrar(db, user, orden)
        orden.estado = datos["estado"]
        # Trazabilidad: al pasar a producción, autogenerar lote si no tiene
        if orden.estado == "en_proceso" and not orden.lote:
            orden.lote = _autogenerar_lote(orden)
    if "responsable_id" in datos:
        orden.responsable_id = _to_int(datos["responsable_id"])
    if "operador" in datos:
        orden.operador = datos["operador"]
    if "cliente_producto_id" in datos:
        orden.cliente_producto_id = datos["cliente_producto_id"]
    if "fecha" in datos and datos["fecha"]:
        orden.fecha = _parse_date(datos["fecha"])

    campos_extrusion_text = [
        "extrusion_color", "extrusion_trat", "extrusion_formulacion",
        "extrusion_maquina", "extrusion_observaciones", "operador_extrusion",
    ]
    for campo in campos_extrusion_text:
        if campo in datos:
            setattr(orden, campo, datos[campo])
    if "extrusion_ancho" in datos:
        orden.extrusion_ancho = _to_float(datos["extrusion_ancho"])
    if "extrusion_espesor" in datos:
        orden.extrusion_espesor = _to_float(datos["extrusion_espesor"])
    if "extrusion_cant_bob" in datos:
        orden.extrusion_cant_bob = _to_int(datos["extrusion_cant_bob"])

    campos_impresion_text = [
        "impresion_frente", "impresion_retroverso",
        "impresion_observaciones", "operador_impresion",
    ]
    for campo in campos_impresion_text:
        if campo in datos:
            setattr(orden, campo, datos[campo])
    if "impresion_cilindro" in datos:
        orden.impresion_cilindro = _to_float(datos["impresion_cilindro"])

    if "impresion_maquina" in datos:
        maquina = _resolver_maquina_impresion(db, datos["impresion_maquina"])
        # Nombre e id SIEMPRE juntos. Si se mandara el nombre y se dejara el id
        # viejo, la orden diría una impresora y la ficha imprimiría la hoja de
        # otra, que es peor que cualquiera de los dos errores por separado.
        orden.impresion_maquina = maquina.nombre if maquina else None
        orden.impresion_maquina_id = maquina.id if maquina else None
        # La impresora se puede elegir después, editando: ahí también se aprende.
        _aprender_maquina_del_producto(db, orden.cliente_producto_id, orden.impresion_maquina)

    if "impresion_colores" in datos:
        colores = datos["impresion_colores"]
        orden.impresion_colores = json.dumps(colores) if colores else None

    campos_troquelado_text = [
        "troquelado_envase", "troquelado_maquina",
        "troquelado_observaciones", "operador_troquelado",
    ]
    for campo in campos_troquelado_text:
        if campo in datos:
            setattr(orden, campo, datos[campo])
    if "troquelado_ancho" in datos:
        orden.troquelado_ancho = _to_float(datos["troquelado_ancho"])
    if "troquelado_cierre" in datos:
        orden.troquelado_cierre = _to_float(datos["troquelado_cierre"])
    if "troquelado_alto" in datos:
        orden.troquelado_alto = _to_float(datos["troquelado_alto"])

    if "control_calidad" in datos:
        orden.control_calidad = datos["control_calidad"]

    # Fechas por etapa (parse defensivo)
    for fecha_campo in ("fecha_comprometida",
                        "fecha_diseno", "fecha_preprensa", "fecha_extrusion",
                        "fecha_impresion", "fecha_troquelado", "fecha_entrega"):
        if fecha_campo in datos:
            setattr(orden, fecha_campo, _parse_date(datos[fecha_campo]))

    if "cantidad" in datos:
        orden.cantidad = _to_int(datos["cantidad"])

    # Metros de film: si vinieron escritos, se respetan tal cual. Si no, pero
    # cambió algo de lo que entra en la cuenta (cantidad, alto o producto), se
    # rehace con lo que quedó guardado en la orden: dejar los metros viejos con
    # una cantidad nueva sería mandar a extrusión un número que ya no es.
    if "extrusion_metros" in datos:
        orden.extrusion_metros = _to_float(datos["extrusion_metros"])
    elif any(c in datos for c in ("cantidad", "troquelado_alto", "cliente_producto_id")):
        alto_cm = orden.troquelado_alto
        if alto_cm is None:
            alto_cm = _alto_del_producto(db, orden.cliente_producto_id)
        orden.extrusion_metros = calcular_metros_extrusion(orden.cantidad, alto_cm)

    if "total_final" in datos:
        orden.total_final = _to_float(datos["total_final"])
    if "observaciones" in datos:
        orden.observaciones = datos["observaciones"]

    # Bobinas: si viene la lista, reemplazar completa
    if "bobinas" in datos:
        _sync_bobinas(db, orden, datos["bobinas"] or [])

    auditoria.registrar(
        db, user, "actualizar", "orden_trabajo", orden.id, f"Actualizó orden {orden.numero}",
        datos={"antes": antes, "campos": sorted(datos.keys()),
               "despues": {"estado": orden.estado,
                           "extrusion_metros": _to_float(orden.extrusion_metros)}},
    )
    db.commit()

    orden = (
        db.query(OrdenTrabajo)
        .options(*_eager_options())
        .filter(OrdenTrabajo.id == orden_id)
        .first()
    )
    return orden.to_dict()


# ──────────────────────────────────────────────────────────────────────────────
# DELETE /api/ordenes/{id}
# ──────────────────────────────────────────────────────────────────────────────

@router.delete("/ordenes/{orden_id}", status_code=204, summary="Eliminar orden de trabajo (solo admin)")
def eliminar_orden(
    orden_id: int,
    user: dict = Depends(require_permiso("ordenes:borrar")),
    db: Session = Depends(get_db),
):
    orden = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).first()
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    auditoria.registrar(
        db, user, "eliminar", "orden_trabajo", orden.id,
        f"Eliminó orden {orden.numero}",
    )
    borrar(db, orden, user)
    db.commit()


# ──────────────────────────────────────────────────────────────────────────────
# POST /api/ordenes/{orden_id}/etapa  — el escaneo del QR
# ──────────────────────────────────────────────────────────────────────────────

def _conflicto(mensaje: str, codigo: str, **extra) -> JSONResponse:
    """409 con `detail` (texto, como siempre) y `codigo` legible por máquina."""
    return JSONResponse(status_code=409, content={"detail": mensaje, "codigo": codigo, **extra})


def _nombre_de(db: Session, user: dict) -> str:
    """Nombre y apellido del usuario del token, para firmar el paso."""
    u = db.query(User).filter(User.id == user.get("id")).first()
    if not u:
        return user.get("email") or ""
    return " ".join(p for p in (u.nombre, u.apellido) if p).strip() or u.email


# ──────────────────────────────────────────────────────────────────────────────
# POST /api/ordenes/{orden_id}/rehacer  — el retrabajo del RF-16
# ──────────────────────────────────────────────────────────────────────────────

# Lo que describe QUÉ hay que fabricar: la especificación del trabajo. Es lo
# único que hereda la orden nueva.
#
# Lo que NO está en esta lista es deliberado y es la mitad del requerimiento:
# las `fecha_*` por etapa, los `operador_*`, el lote, el cierre y la
# verificación describen lo que YA SE HIZO, y eso pertenece a la orden original.
# Copiarlo al rehecho lo haría nacer con una producción que nadie ejecutó.
CAMPOS_ESPECIFICACION = (
    "cliente_id", "cliente_producto_id", "responsable_id",
    "extrusion_ancho", "extrusion_color", "extrusion_trat", "extrusion_espesor",
    "extrusion_cant_bob", "extrusion_metros", "extrusion_formulacion",
    "extrusion_maquina", "extrusion_observaciones",
    "impresion_frente", "impresion_retroverso", "impresion_observaciones",
    "impresion_cilindro", "impresion_colores", "impresion_maquina",
    "troquelado_ancho", "troquelado_cierre", "troquelado_alto",
    "troquelado_envase", "troquelado_maquina", "troquelado_observaciones",
    "cantidad", "total_final",
)


@router.post("/ordenes/{orden_id}/rehacer", status_code=201,
             summary="Marcar que una orden debe rehacerse y abrir el retrabajo (RF-16)")
def rehacer_orden(
    orden_id: int,
    payload: RehacerOrdenSchema,
    user: dict = Depends(require_permiso("ordenes:editar")),
    db: Session = Depends(get_db),
):
    """
    Registra que una orden debe rehacerse y abre la orden del retrabajo.

    NO reabre la original, y ésa es la decisión central: el requerimiento pide
    conservar el registro de la producción original, y reabrirla dejaría que el
    escaneo del trabajo nuevo pise los operarios, las máquinas y las fechas del
    trabajo que sí se hizo. El rechazo —que es justamente lo que la empresa
    necesita poder medir— desaparecería del historial.

    Quedan entonces dos órdenes y dos hechos separados: la original, marcada con
    su motivo, y el rehecho, que hereda la especificación y apunta a ella.

    Pide permiso de EDICIÓN (CU-10: lo registra el operario, que no tiene el
    de alta). Sólo este endpoint lo relaja: crear órdenes sigue pidiendo `crear`.
    """
    motivo = (payload.motivo or "").strip()
    if not motivo:
        raise HTTPException(
            status_code=400,
            detail="Hace falta el motivo: un rechazo sin motivo no se puede analizar después",
        )

    orden = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).first()
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    if orden.rehacer:
        raise HTTPException(
            status_code=409,
            detail=f"La orden ya está marcada para rehacer: «{orden.rehacer_motivo}»",
        )

    # — La marca sobre la original. Nada más se toca —
    orden.rehacer = True
    orden.rehacer_motivo = motivo
    orden.rehacer_en = datetime.now(timezone.utc)
    orden.rehacer_por = user.get("id")

    # — El retrabajo: especificación heredada, producción en blanco —
    nueva = OrdenTrabajo(
        numero=generar_numero(db, OrdenTrabajo, "OT"),
        fecha=date.today(),
        estado="pendiente",
        created_by=user.get("id"),
        rehace_a_id=orden.id,
        # El plazo NO se hereda: el de la orden que falló ya está vencido o por
        # vencer, y arrastrarlo contaría como atraso del rehecho un
        # incumplimiento que todavía no ocurrió. Se renegocia con el cliente.
        fecha_comprometida=None,
        observaciones=f"Rehace la orden {orden.numero}. Motivo: {motivo}",
        **{c: getattr(orden, c) for c in CAMPOS_ESPECIFICACION},
    )
    db.add(nueva)
    db.flush()

    auditoria.registrar(
        db, user, "rehacer", "orden_trabajo", orden.id,
        f"Se marcó {orden.numero} para rehacer. Motivo: {motivo}",
        datos={"motivo": motivo, "orden_nueva_id": nueva.id,
               "orden_nueva_numero": nueva.numero},
    )
    escaneo.notificar_orden(
        db, orden, user.get("id"), "orden_rehacer",
        f"Hay que rehacer {orden.numero}",
        f"{orden.numero} se marcó para rehacer ({motivo}). Nueva orden: {nueva.numero}.",
    )
    db.commit()
    db.refresh(orden)
    db.refresh(nueva)

    return {"original": orden.to_dict(), "nueva": nueva.to_dict()}


# ──────────────────────────────────────────────────────────────────────────────
# POST / DELETE /api/ordenes/{orden_id}/verificar  — la verificación del RF-11
# ──────────────────────────────────────────────────────────────────────────────

# Mensaje único: lo usan el rechazo del cierre y la advertencia, y tienen que
# decir lo mismo.
_FALTA_VERIFICAR = (
    "La orden no está verificada: el responsable de producción tiene que "
    "revisar las etapas cargadas antes de darla por terminada."
)


_SOLO_EL_RESPONSABLE = (
    "Sólo el responsable de la orden (o un administrador) puede verificarla."
)


def _puede_firmar_la_verificacion(orden: OrdenTrabajo, user: dict) -> bool:
    """RF-11: verifica EL RESPONSABLE de producción de la orden.

    La constancia vale porque la firma quien está a cargo: si cualquiera con
    `ordenes:editar` pudiera verificar, un operario firmaría la orden de otro.
    El admin puede siempre (cubre al encargado que falta). Sin responsable
    asignado no hay a quién reservarle la firma —y el cierre tampoco la exige—,
    así que verifica cualquiera con el permiso.
    """
    if user.get("role") == "admin" or orden.responsable_id is None:
        return True
    return orden.responsable_id == user.get("id")


@router.post("/ordenes/{orden_id}/verificar",
             summary="El responsable verifica las etapas cargadas (RF-11)")
def verificar_orden(
    orden_id: int,
    user: dict = Depends(require_permiso("ordenes:editar")),
    db: Session = Depends(get_db),
):
    """
    Deja constancia de que el responsable revisó lo que cargaron los operarios.
    Sin esto el cierre se rechaza (ver `registrar_etapa`).

    Quién verifica sale del TOKEN y nunca del request, por lo mismo que el
    cierre: una constancia que el cliente puede firmar a nombre de otro no es
    una constancia.
    """
    orden = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).first()
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    if not _puede_firmar_la_verificacion(orden, user):
        raise HTTPException(status_code=403, detail=_SOLO_EL_RESPONSABLE)
    if orden.estado == "cancelada":
        raise HTTPException(
            status_code=409,
            detail="La orden está cancelada: no hay nada que verificar",
        )

    orden.verificado_por = user.get("id")
    orden.verificado_en = datetime.now(timezone.utc)

    auditoria.registrar(
        db, user, "verificar", "orden_trabajo", orden.id,
        f"Verificación de las etapas de {orden.numero}",
        datos={"verificado_por": orden.verificado_por},
    )
    db.commit()
    db.refresh(orden)
    return orden.to_dict()


@router.delete("/ordenes/{orden_id}/verificar",
               summary="Dar marcha atrás una verificación")
def desverificar_orden(
    orden_id: int,
    user: dict = Depends(require_permiso("ordenes:editar")),
    db: Session = Depends(get_db),
):
    """
    Se verificó y después apareció algo para corregir. Vuelve a trabar el
    cierre hasta que se verifique de nuevo.
    """
    orden = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).first()
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    if not _puede_firmar_la_verificacion(orden, user):
        raise HTTPException(status_code=403, detail=_SOLO_EL_RESPONSABLE)

    orden.verificado_por = None
    orden.verificado_en = None

    auditoria.registrar(
        db, user, "desverificar", "orden_trabajo", orden.id,
        f"Se dio marcha atrás la verificación de {orden.numero}",
    )
    db.commit()
    db.refresh(orden)
    return orden.to_dict()


# ──────────────────────────────────────────────────────────────────────────────
# POST /api/ordenes/{orden_id}/volver-etapa  — deshacer escaneos de más
# ──────────────────────────────────────────────────────────────────────────────

# El recorrido es el MISMO que escanea el QR y en el mismo orden, con el cierre
# al final: volver a X deshace todo lo que en esa tupla viene después de X. Se
# deriva de ahí y no se escribe de nuevo para que no pueda desalinearse con el
# escaneo si algún día se agrega una etapa.
_RECORRIDO = ETAPAS_ESCANEABLES
_ETAPAS_DE_PLANTA = tuple(e for e in _RECORRIDO if e != ETAPA_CIERRE)

# El destino que no es una etapa: deshacer TODO y dejar la orden como recién
# emitida. Tiene nombre propio y no es «sin etapa» a propósito: un body vacío
# tiene que ser un error, no «borrá todo lo que hizo la planta».
VOLVER_SIN_ARRANCAR = "sin_arrancar"
_DESTINOS_VOLVER = (VOLVER_SIN_ARRANCAR, *_ETAPAS_DE_PLANTA)

# Para los mensajes: el que los lee es el operario, en la tablet.
_NOMBRE_PASO = {
    "extrusion":  "extrusión",
    "impresion":  "impresión",
    "troquelado": "troquelado",
    ETAPA_CIERRE: "el cierre",
}


def _nombre_paso(etapa: str) -> str:
    return _NOMBRE_PASO.get(etapa, etapa)


def _etapa_hecha(orden: OrdenTrabajo, etapa: str, con_pase: set) -> bool:
    """Si la orden pasó por `etapa`: para saber a dónde se puede volver y qué
    hay para deshacer.

    Pase O fecha, y no sólo el pase: las órdenes de antes del escaneo tienen la
    etapa cargada a mano en la ficha y ningún pase. Mirando sólo los pases, a
    esas no se las podría corregir nunca.

    El cierre tiene su propia marca (`fecha_cierre`, no hay `fecha_finalizado`)
    y además cuenta el estado: la oficina puede cerrar una orden editándola, sin
    escaneo y sin `fecha_cierre`, y esa orden igual está cerrada.
    """
    if etapa in con_pase:
        return True
    if etapa == ETAPA_CIERRE:
        return orden.fecha_cierre is not None or orden.estado == "completada"
    return getattr(orden, f"fecha_{etapa}", None) is not None


@router.post("/ordenes/{orden_id}/volver-etapa",
             summary="Volver la orden a un paso anterior (deshacer escaneos de más)")
def volver_etapa(
    orden_id: int,
    payload: VolverEtapaSchema,
    user: dict = Depends(require_permiso("ordenes:editar")),
    db: Session = Depends(get_db),
):
    """
    El operario escaneó un paso de más (o varios, o cerró antes de tiempo) y la
    orden quedó donde no está. Esto la deja PARADA en `etapa` otra vez:

      - lo que viene después en el recorrido se deshace: sus pases se borran y
        la ficha pierde la fecha y el operario de esas etapas;
      - el último pase de `etapa` se reabre, así la orden vuelve a ocupar su
        lugar en el tablero;
      - con `sin_arrancar` se deshace todo y la orden vuelve a `pendiente`.

    Los pases se BORRAN y no se marcan como anulados, y es a propósito: todo lo
    que lee `plan_produccion` —el tablero, el reporte de esperas, la versión del
    tablero— da por hecho que un pase es un paso que ocurrió. Un estado nuevo
    habría que filtrarlo en cada una de esas consultas, y la que se olvide
    vuelve a mostrar justo el error que se quiso corregir. Lo borrado no se
    pierde: los pases enteros quedan en la auditoría.

    Mismo permiso que escanear: el que se equivocó es el que lo corrige, en la
    misma pantalla y en el momento.
    """
    destino = (payload.etapa or "").strip().lower()
    if destino not in _DESTINOS_VOLVER:
        raise HTTPException(
            status_code=400,
            detail=f"Etapa inválida: {payload.etapa}. Se puede volver a {', '.join(_DESTINOS_VOLVER)}",
        )
    al_principio = destino == VOLVER_SIN_ARRANCAR

    orden = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).first()
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    if orden.estado == "cancelada":
        raise HTTPException(status_code=409, detail="La orden está cancelada: no se puede volver atrás")

    # Por `id` y no por fecha: dos escaneos del mismo día empatan en
    # `fecha_inicio` (es DATE), y «el último pase» tiene que ser uno solo.
    pases = (
        db.query(PlanProduccion)
        .filter(PlanProduccion.orden_trabajo_id == orden.id)
        .order_by(PlanProduccion.id)
        .all()
    )
    con_pase = {p.etapa for p in pases}
    hechas = [e for e in _RECORRIDO if _etapa_hecha(orden, e, con_pase)]

    if al_principio:
        posteriores = _RECORRIDO
    else:
        # No se vuelve a un paso que nunca ocurrió: la orden quedaría «en
        # impresión» sin que nadie la haya impreso, que es el mismo error que
        # esto viene a corregir, al revés.
        if destino not in hechas:
            raise HTTPException(
                status_code=409,
                detail=f"No se puede volver a {_nombre_paso(destino)}: la orden nunca pasó por esa etapa.",
            )
        posteriores = _RECORRIDO[_RECORRIDO.index(destino) + 1:]

    deshechas = [e for e in posteriores if e in hechas]
    if not deshechas:
        raise HTTPException(
            status_code=409,
            detail=(
                "La orden todavía no arrancó: no hay nada que deshacer."
                if al_principio else
                f"La orden ya está en {_nombre_paso(destino)}: "
                "no hay ningún paso posterior que deshacer."
            ),
        )

    # El pase que se reabre es el ÚLTIMO de la etapa: si impresión se escaneó
    # dos veces porque cambió de máquina, la orden estaba en la segunda. Puede
    # no haber ninguno (etapa cargada a mano): entonces la orden queda en esa
    # etapa sólo por la ficha, igual que antes de escanear.
    reabrir = None if al_principio else next(
        (p for p in reversed(pases) if p.etapa == destino), None,
    )

    # Si en el medio la máquina la tomó OTRA orden, no se la saca en silencio:
    # el escaneo libera la máquina porque el operario está parado delante de la
    # orden que entra, pero acá nadie está mirando a la otra, y quedaría fuera
    # del tablero sin que nadie lo sepa. Que lo decida el que está en la planta.
    #
    # «Ocupada» con el mismo criterio que el tablero: un pase abierto de una
    # orden que sigue `en_proceso`. Un pase colgado de una orden ya cerrada o
    # cancelada no ocupa nada (el tablero tampoco la muestra ahí).
    if reabrir is not None and reabrir.maquina_id is not None:
        ocupante = (
            db.query(OrdenTrabajo.numero, Maquina.nombre)
            .select_from(PlanProduccion)
            .join(OrdenTrabajo, OrdenTrabajo.id == PlanProduccion.orden_trabajo_id)
            .join(Maquina, Maquina.id == PlanProduccion.maquina_id)
            .filter(
                PlanProduccion.maquina_id == reabrir.maquina_id,
                PlanProduccion.estado == "en_curso",
                PlanProduccion.orden_trabajo_id != orden.id,
                OrdenTrabajo.estado == "en_proceso",
            )
            .order_by(PlanProduccion.id.desc())
            .first()
        )
        if ocupante:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"No se puede volver a {_nombre_paso(destino)}: la máquina "
                    f"«{ocupante.nombre}» ya está con la orden {ocupante.numero}. "
                    "Primero hay que sacar esa orden de la máquina."
                ),
            )

    hoy = date.today()
    estado_antes = orden.estado
    desverificada = orden.verificado_en is not None or orden.verificado_por is not None

    # — Lo que viene después de X: se borra, y queda entero en la auditoría —
    borrados = [p for p in pases if p.etapa in posteriores]
    pases_borrados = [p.to_dict() for p in borrados]
    for p in borrados:
        db.delete(p)

    # La ficha deja de decir que esas etapas pasaron. `*_maquina` NO se toca:
    # puede haberla cargado la oficina (el paso 0 ya elige la impresora) y no es
    # un dato del escaneo, así que deshacer el escaneo no tiene por qué borrarla.
    for e in posteriores:
        if e == ETAPA_CIERRE:
            orden.fecha_cierre = None
            orden.operador_cierre = None
            # Lo contado al cerrar era de ese cierre: el próximo se cuenta de nuevo.
            orden.cantidad_producida = None
            orden.diferencia_constancia = None
        else:
            setattr(orden, f"fecha_{e}", None)
            setattr(orden, f"operador_{e}", None)
    # Pedir que se corrija una etapa que ya no está hecha no tiene sentido.
    if orden.devuelta_etapa in posteriores:
        orden.devuelta_etapa = orden.devuelta_motivo = None
        orden.devuelta_en = orden.devuelta_por = None

    # — X vuelve a ser donde está la orden —
    # Un pase abierto significa «la orden ESTÁ ahí ahora» (ver ESTADOS_PASE), y
    # una orden está en un solo lugar. Si quedó otro abierto (un dato viejo, un
    # escaneo fuera de orden), se cierra como lo cierra el escaneo; si no, el
    # tablero la mostraría en dos columnas a la vez.
    ids_borrados = {p.id for p in borrados}
    for p in pases:
        if p.id in ids_borrados or p is reabrir:
            continue
        if p.estado == "en_curso":
            p.estado = "terminada"
            p.fecha_fin = hoy
    if reabrir is not None:
        reabrir.estado = "en_curso"
        reabrir.fecha_fin = None

    # El estado sigue al recorrido. Volver a una etapa de planta es estar en
    # producción —también si estaba `completada` (se deshizo el cierre) o si la
    # oficina la había dejado en `borrador`/`pendiente` con etapas hechas—: sin
    # esto el tablero la seguiría mostrando cerrada o en la cola de entrada, que
    # es justo lo que no es. Volver al principio es no haber arrancado.
    if al_principio:
        orden.estado = "pendiente"
    elif orden.estado in ("borrador", "pendiente", "completada"):
        orden.estado = "en_proceso"

    # RF-11: lo que el responsable verificó ya no es lo que hay. Mismas columnas
    # que `desverificar_orden`; el cierre vuelve a pedir la verificación.
    orden.verificado_por = None
    orden.verificado_en = None

    # El motivo va en `datos` y NO en la descripción: `audit_log.descripcion`
    # es VARCHAR(300) y un motivo largo haría fallar el guardado entero, con la
    # corrección incluida. El lote no se toca: es la identidad de trazabilidad
    # del pedido y ya puede estar impreso en la ficha.
    motivo = (payload.motivo or "").strip() or None
    descripcion = (
        "Volvió al principio (sin arrancar)" if al_principio
        else f"Volvió a {_nombre_paso(destino)}"
    ) + f" en {orden.numero}: deshizo " + ", ".join(_nombre_paso(e) for e in deshechas)
    auditoria.registrar(
        db, user, "volver_etapa", "orden_trabajo", orden.id, descripcion[:300],
        datos={
            "a": destino,
            "deshechas": deshechas,
            "pases_borrados": pases_borrados,
            "pase_reabierto": reabrir.id if reabrir is not None else None,
            "motivo": motivo,
            "desverificada": desverificada,
            "estado_antes": estado_antes,
            "estado_despues": orden.estado,
        },
    )
    db.commit()

    return {
        "orden_id":      orden.id,
        "numero":        orden.numero,
        "estado_orden":  orden.estado,
        "etapa_actual":  None if al_principio else destino,
        "deshechas":     deshechas,
        "desverificada": desverificada,
    }


@router.post("/ordenes/{orden_id}/etapa", status_code=201,
             summary="Registrar el paso de una orden por una máquina (escaneo del QR)")
def registrar_etapa(
    orden_id: int,
    payload: EscaneoEtapaSchema,
    user: dict = Depends(require_permiso("ordenes:editar")),
    db: Session = Depends(get_db),
):
    """
    El operario escanea el QR de la ficha ANTES de arrancar su paso y elige la
    máquina. Este es el único evento de producción del sistema: de acá sale
    dónde está cada pedido.

    Endpoint propio y no el PUT genérico a propósito: el PUT deja que el cliente
    mande cualquier `operador_*`, y la atribución de quién hizo el trabajo no
    puede salir del request.

    El mismo QR cierra la orden: con `etapa="finalizado"` la saca de la máquina,
    la pone en `completada` y firma el cierre. No es una etapa de planta (ver
    `ETAPA_CIERRE` en models/produccion.py), así que no pide máquina y no
    escribe en las columnas por etapa de la ficha, sino en `fecha_cierre` y
    `operador_cierre`. Y cierra sólo quien puede (`_puede_cerrar`).
    """
    etapa = (payload.etapa or "").strip().lower()
    if etapa not in ETAPAS_ESCANEABLES:
        raise HTTPException(
            status_code=400,
            detail=f"Etapa inválida: {payload.etapa}. Son {', '.join(ETAPAS_ESCANEABLES)}",
        )
    cierre = etapa == ETAPA_CIERRE

    orden = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).first()
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    if orden.estado == "cancelada":
        raise HTTPException(status_code=409, detail="La orden está cancelada: no se puede escanear")
    # CU-03: una orden ya cerrada no admite más registros de etapa.
    if orden.estado == "completada":
        return _conflicto(
            f"La orden {orden.numero} ya está completada: no se pueden registrar más etapas.",
            "orden_completada",
        )
    if cierre:
        _exigir_que_pueda_cerrar(db, user, orden)

    # RF-10: cada operario completa ÚNICAMENTE su etapa. Se lee de la base y no
    # del token: si el admin le cambia la etapa, aplica en el acto.
    actor = db.query(User).filter(User.id == user.get("id")).first()
    if (actor is not None and actor.role == "operario" and actor.etapa_asignada
            and actor.etapa_asignada != etapa):
        raise HTTPException(
            status_code=403,
            detail=(f"Tu usuario sólo registra {escaneo.ETIQUETA.get(actor.etapa_asignada, actor.etapa_asignada)}: "
                    f"no podés registrar {escaneo.ETIQUETA.get(etapa, etapa)}."),
        )

    # RF-07/08/09: las tres etapas registran la máquina. Obligatoria sólo si el
    # catálogo tiene alguna activa de ese tipo (si no, la planta quedaría
    # trabada por un dato que nadie puede elegir).
    maquina = None
    if not cierre:
        if payload.maquina_id is None:
            if escaneo.maquina_obligatoria(db, etapa):
                raise HTTPException(
                    status_code=400,
                    detail=f"Falta la máquina: en {escaneo.ETIQUETA[etapa]} hay que elegir en cuál se hace",
                )
        else:
            maquina = db.query(Maquina).filter(Maquina.id == payload.maquina_id).first()
            if not maquina or not maquina.activa:
                raise HTTPException(status_code=400, detail="Máquina inexistente o dada de baja")
            if (maquina.tipo or "").strip().lower() != etapa:
                raise HTTPException(
                    status_code=400,
                    detail=f"La máquina «{maquina.nombre}» no es de {escaneo.ETIQUETA[etapa]}",
                )

    hoy = date.today()

    if cierre:
        # CU-04: no se cierra con una etapa sin registrar.
        faltan = escaneo.etapas_faltantes(db, orden)
        if faltan:
            nombres = [escaneo.ETIQUETA[e] for e in faltan]
            return _conflicto(
                "No se puede cerrar la orden: falta registrar " + ", ".join(nombres) + ".",
                "etapas_faltantes", faltantes=faltan,
            )
    else:
        # CU-03: la transición tiene que ser admisible.
        previa = escaneo.etapa_previa_pendiente(db, orden, etapa)
        if previa:
            return _conflicto(
                f"Falta registrar {escaneo.ETIQUETA[previa]} antes de {escaneo.ETIQUETA[etapa]}.",
                "etapa_previa_pendiente", faltantes=[previa],
            )
        # CU-03: si la etapa ya estaba registrada, se muestra el registro
        # anterior y se pide confirmación antes de sobrescribirlo.
        anterior = (
            db.query(PlanProduccion)
            .filter(PlanProduccion.orden_trabajo_id == orden.id, PlanProduccion.etapa == etapa)
            .order_by(PlanProduccion.id.desc()).first()
        )
        if anterior is not None and not payload.confirmar:
            return _conflicto(
                f"La etapa de {escaneo.ETIQUETA[etapa]} ya fue registrada. ¿Querés sobrescribirla?",
                "requiere_confirmacion",
                registro_anterior={
                    "operario": getattr(orden, f"operador_{etapa}", None),
                    "maquina": getattr(orden, f"{etapa}_maquina", None),
                    "fecha": anterior.fecha_inicio.isoformat() if anterior.fecha_inicio else None,
                },
            )

    # El cierre exige la verificación del responsable (RF-11), y el límite es
    # tener responsable asignado: si la orden no tiene, no hay quién verifique
    # y trabar el cierre la dejaría muerta para siempre. En ese caso se cierra
    # igual y se avisa.
    if cierre and orden.responsable_id and not orden.verificado_en:
        raise HTTPException(status_code=409, detail=_FALTA_VERIFICAR)

    advertencia = None
    if cierre and not orden.responsable_id and not orden.verificado_en:
        advertencia = (
            "Se cierra sin verificación porque la orden no tiene responsable "
            "de producción asignado: nadie revisó las etapas cargadas."
        )

    # Cerrar una orden SIN UN SOLO pase significa que sus etapas sólo constan
    # por la ficha (órdenes que ya estaban en producción antes del escaneo) o
    # que nunca se escaneó: se permite, pero vuelve como advertencia para que
    # la pantalla lo diga en el momento.
    if cierre and advertencia is None and not db.query(
        db.query(PlanProduccion)
        .filter(PlanProduccion.orden_trabajo_id == orden.id)
        .exists()
    ).scalar():
        advertencia = (
            "Se cierra sin ningún escaneo de planta: esta orden no registra "
            "paso por extrusión, impresión ni troquelado."
        )

    # CU-04: se contrasta lo producido con lo pedido; si difieren, hace falta
    # dejar constancia de la diferencia antes de cerrar.
    constancia = (payload.diferencia_constancia or "").strip() or None
    if cierre and orden.cantidad:
        if payload.cantidad_producida is None:
            return _conflicto(
                f"Falta la cantidad producida: se pidieron {orden.cantidad} y hay que informar cuántas se hicieron.",
                "falta_cantidad_producida", cantidad_pedida=orden.cantidad,
            )
        if payload.cantidad_producida != orden.cantidad and not constancia:
            return _conflicto(
                f"La cantidad producida ({payload.cantidad_producida}) no coincide con la pedida "
                f"({orden.cantidad}). Dejá constancia de la diferencia para poder cerrar.",
                "diferencia_cantidad",
                cantidad_pedida=orden.cantidad, cantidad_producida=payload.cantidad_producida,
            )

    # Dos liberaciones, y las dos van ANTES de crear el pase nuevo:
    #   - la orden suelta donde estaba (avanzó de etapa, o se cerró),
    #   - y si esta etapa usa máquina, la máquina suelta lo que tuviera encima.
    filtros = [PlanProduccion.orden_trabajo_id == orden.id]
    if maquina is not None:
        filtros.append(PlanProduccion.maquina_id == maquina.id)
    for filtro in filtros:
        db.query(PlanProduccion).filter(
            filtro, PlanProduccion.estado == "en_curso",
        ).update({"estado": "terminada", "fecha_fin": hoy}, synchronize_session=False)

    # El pase del cierre nace TERMINADO, y los de planta `en_curso`: un pase
    # abierto significa «la orden ESTÁ ahí ahora» (ver ESTADOS_PASE), y la orden
    # cerrada no está en ninguna parte. Dejarlo abierto la mostraría ocupando un
    # lugar para siempre y le ensuciaría el contador de pases abiertos a
    # `/api/produccion/version`.
    pase = PlanProduccion(
        orden_trabajo_id=orden.id,
        maquina_id=maquina.id if maquina else None,
        etapa=etapa,
        estado="terminada" if cierre else "en_curso",
        fecha_inicio=hoy,
        fecha_fin=hoy if cierre else None,
        notas=(payload.notas or None),
        created_by=user.get("id"),
    )
    db.add(pase)

    if cierre:
        # El cierre NO pasa por el `setattr(orden, f"fecha_{etapa}")` de abajo:
        # no hay `fecha_finalizado` ni `operador_finalizado`, así que el
        # `setattr` genérico escribiría un atributo suelto en el objeto Python y
        # el dato se perdería en el commit SIN UN SOLO ERROR. Van a las columnas
        # propias del cierre.
        #
        # `fecha_cierre` es TIMESTAMPTZ y se escribe con la hora completa, no
        # con `hoy`: el tablero muestra hace cuánto se cerró.
        #
        # Y el que firma sale del TOKEN, no de `payload.operario`. En las etapas
        # de planta ese campo existe para la tablet compartida —quién está
        # realmente en la máquina—, pero el cierre no se hace en una máquina: es
        # la decisión de dar el pedido por terminado, y queda firmada por la
        # cuenta que la tomó. Si pudiera venir en el request, cualquiera podría
        # cerrar órdenes a nombre de otro, que es justo lo que este endpoint
        # existe para impedir.
        operario = _nombre_de(db, user)
        orden.fecha_cierre = datetime.now(timezone.utc)
        orden.operador_cierre = operario[:150] or None
        if payload.cantidad_producida is not None:
            orden.cantidad_producida = payload.cantidad_producida
            orden.diferencia_constancia = (
                constancia if payload.cantidad_producida != orden.cantidad else None
            )
    else:
        # La ficha de siempre se sigue llenando: `fecha_*`, `operador_*` y
        # `*_maquina` son los campos que hoy se escriben a mano en el papel y
        # nunca vuelven al sistema. El escaneo los completa solo, y así el PDF
        # impreso y las pantallas viejas no se enteran de que cambió nada debajo.
        operario = (payload.operario or "").strip() or _nombre_de(db, user)
        setattr(orden, f"fecha_{etapa}", hoy)
        setattr(orden, f"operador_{etapa}", operario[:150] or None)
        # `*_maquina` sólo se pisa si esta etapa eligió una. Si no, se respeta lo
        # que haya cargado la oficina (el paso 0 ya elige la impresora).
        if maquina is not None:
            setattr(orden, f"{etapa}_maquina", (maquina.nombre or "")[:100] or None)
        # RF-07: bobinas producidas (reemplazan las cargadas).
        if etapa == "extrusion" and payload.bobinas is not None:
            _sync_bobinas(db, orden, [b.model_dump() for b in payload.bobinas])
        # RF-08: colores empleados, uno por renglón.
        if etapa == "impresion" and payload.colores is not None:
            colores = [c.strip() for c in payload.colores if c and c.strip()]
            orden.impresion_colores = json.dumps(colores) if colores else None
        # Si el responsable la había devuelto, registrarla de nuevo la limpia.
        if orden.devuelta_etapa == etapa:
            orden.devuelta_etapa = orden.devuelta_motivo = None
            orden.devuelta_en = orden.devuelta_por = None

    # El escaneo del cierre es el ÚNICO que mueve la orden a `completada`: hasta
    # ahora sólo se podía editándola a mano, así que el paso 5 del tablero
    # estaba vacío y no había forma de medir el pedido de punta a punta.
    #
    # Las tres etapas de planta siguen sin cerrar nada: empezar a troquelar no
    # es haber terminado. Lo único que infieren es el arranque.
    if cierre:
        orden.estado = "completada"
    elif orden.estado in ("borrador", "pendiente"):
        orden.estado = "en_proceso"
    if not orden.lote:
        orden.lote = _autogenerar_lote(orden)

    auditoria.registrar(
        db, user, "escanear", "orden_trabajo", orden.id,
        f"Escaneo de {etapa}" + (f" en {maquina.nombre}" if maquina else ""),
        datos={"etapa": etapa,
               "maquina_id": maquina.id if maquina else None,
               "maquina": maquina.nombre if maquina else None,
               "operario": operario, "lote": orden.lote,
               # Queda en el log y no sólo en la respuesta: la pantalla la
               # muestra una vez, y a los dos días la pregunta («¿por qué esta
               # orden no tiene escaneos?») se contesta por acá.
               "advertencia": advertencia},
    )
    # CU-03: avisa al responsable de la orden.
    escaneo.notificar_orden(
        db, orden, user.get("id"), "orden_cerrada" if cierre else "etapa_registrada",
        f"{orden.numero}: " + ("orden cerrada" if cierre else f"{escaneo.ETIQUETA[etapa]} registrada"),
        f"{operario} " + ("cerró la orden." if cierre else f"registró {escaneo.ETIQUETA[etapa]}")
        + (f" en {maquina.nombre}." if maquina else "."),
    )
    db.commit()
    db.refresh(pase)

    return {
        "orden_id":     orden.id,
        "numero":       orden.numero,
        "lote":         orden.lote,
        "estado_orden": orden.estado,
        "etapa":        etapa,
        "maquina":      maquina.to_dict() if maquina else None,
        "operario":     operario,
        "pase":         pase.to_dict(),
        # Nula salvo en el cierre de una orden sin ningún pase de planta.
        "advertencia":  advertencia,
    }


@router.post("/ordenes/{orden_id}/devolver",
             summary="Devolver una etapa al operario que la cargó (CU-04)")
def devolver_etapa(
    orden_id: int,
    payload: DevolverOrdenSchema,
    user: dict = Depends(require_permiso("ordenes:editar")),
    db: Session = Depends(get_db),
):
    """
    El responsable detecta un dato mal cargado y lo devuelve al operario que lo
    registró: marca la etapa a corregir, deshace la verificación (hay que
    volver a verificar) y le avisa al operario. Registrar de nuevo esa etapa
    limpia la marca.
    """
    etapa = (payload.etapa or "").strip().lower()
    if etapa not in ETAPAS_PRODUCCION:
        raise HTTPException(status_code=400, detail=f"Etapa inválida: {payload.etapa}")
    orden = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).first()
    if not orden:
        raise HTTPException(status_code=404, detail="Orden de trabajo no encontrada")
    if orden.estado in ("cancelada", "completada"):
        raise HTTPException(status_code=409, detail=f"La orden está {orden.estado}: no se puede devolver una etapa")
    if not escaneo.etapa_hecha(db, orden, etapa):
        raise HTTPException(status_code=409, detail=f"{escaneo.ETIQUETA[etapa].capitalize()} no está registrada: no hay nada que devolver")

    orden.devuelta_etapa = etapa
    orden.devuelta_motivo = payload.motivo.strip()
    orden.devuelta_en = datetime.now(timezone.utc)
    orden.devuelta_por = user.get("id")
    orden.verificado_por = None
    orden.verificado_en = None

    pase = (
        db.query(PlanProduccion)
        .filter(PlanProduccion.orden_trabajo_id == orden.id, PlanProduccion.etapa == etapa)
        .order_by(PlanProduccion.id.desc()).first()
    )
    operario_id = pase.created_by if pase else None
    if operario_id and operario_id != user.get("id"):
        notificaciones_service.notificar(
            db, tipo="etapa_devuelta",
            titulo=f"{orden.numero}: corregí {escaneo.ETIQUETA[etapa]}",
            mensaje=f"Se te devolvió {escaneo.ETIQUETA[etapa]}: {orden.devuelta_motivo}",
            link=f"/ordenes?search={orden.numero}", user_ids=[operario_id],
        )
    auditoria.registrar(
        db, user, "devolver", "orden_trabajo", orden.id,
        f"Se devolvió {etapa} de {orden.numero} al operario",
        datos={"etapa": etapa, "motivo": orden.devuelta_motivo, "operario_id": operario_id},
    )
    db.commit()
    db.refresh(orden)
    return orden.to_dict()
