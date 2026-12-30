"""
Reglas del escaneo y del cierre de una orden (CU-03 y CU-04 de la tesis).

Acá vive lo que NO es HTTP: qué etapas le corresponden a una orden, cuáles ya
están hechas, qué falta y a quién avisar. El router sólo traduce a status codes.

DOS DEFINICIONES, que son el corazón:

  HECHA      → la etapa tiene un pase en `plan_produccion` O la orden trae su
               `fecha_<etapa>` cargada. La segunda mitad existe para las órdenes
               que ya estaban en producción antes del escaneo: sin ella
               quedarían trabadas esperando un pase que nunca va a llegar.

  APLICABLE  → sale de los DATOS DE LA PROPIA ORDEN, no de una lista fija:
                 · extrusión NO aplica si la impresora de la orden es de hoja
                   `autoadhesiva` (compra el material en bobina: no hay nada
                   que extrudar; es la misma regla que usa la ficha impresa);
                 · impresión NO aplica si la orden no trae NADA de impresión
                   (ni frente, retroverso, cilindro, colores ni impresora, ni
                   el producto tiene impresora asignada): es un envase liso;
                 · troquelado aplica siempre.
               Una etapa que ya tiene pase o fecha SIEMPRE aplica: lo que ya
               pasó por la planta no se puede declarar "no corresponde".
"""
import unicodedata
from typing import List, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from models import ClienteProducto, Maquina, OrdenTrabajo, PlanProduccion, User
from models.produccion import ETAPAS_PRODUCCION
from services import notificaciones as notificaciones_service

ETIQUETA = {"extrusion": "extrusión", "impresion": "impresión", "troquelado": "troquelado"}


def _norm(texto: Optional[str]) -> str:
    t = unicodedata.normalize("NFD", (texto or "").strip().lower())
    return "".join(c for c in t if unicodedata.category(c) != "Mn")


def etapas_con_pase(db: Session, orden: OrdenTrabajo) -> set:
    filas = (
        db.query(PlanProduccion.etapa)
        .filter(PlanProduccion.orden_trabajo_id == orden.id)
        .distinct()
        .all()
    )
    return {f[0] for f in filas}


def etapa_hecha(db: Session, orden: OrdenTrabajo, etapa: str, _pases: Optional[set] = None) -> bool:
    """Pase en el plan, o `fecha_<etapa>` cargada (órdenes ya en producción)."""
    pases = _pases if _pases is not None else etapas_con_pase(db, orden)
    return etapa in pases or getattr(orden, f"fecha_{etapa}", None) is not None


def _impresora_de(db: Session, orden: OrdenTrabajo) -> Optional[Maquina]:
    if orden.impresion_maquina_id:
        m = db.query(Maquina).filter(Maquina.id == orden.impresion_maquina_id).first()
        if m:
            return m
    nombre = _norm(orden.impresion_maquina)
    if not nombre:
        return None
    for m in db.query(Maquina).filter(Maquina.tipo == "impresion").all():
        if _norm(m.nombre) == nombre:
            return m
    return None


def etapa_aplica(db: Session, orden: OrdenTrabajo, etapa: str, _pases: Optional[set] = None) -> bool:
    if etapa_hecha(db, orden, etapa, _pases):
        return True
    if etapa == "extrusion":
        imp = _impresora_de(db, orden)
        return not (imp is not None and imp.ficha_tipo == "autoadhesiva")
    if etapa == "impresion":
        if any([
            (orden.impresion_frente or "").strip(),
            (orden.impresion_retroverso or "").strip(),
            orden.impresion_cilindro,
            orden.impresion_colores,
            (orden.impresion_maquina or "").strip(),
            orden.impresion_maquina_id,
        ]):
            return True
        if orden.cliente_producto_id:
            p = db.query(ClienteProducto).filter(ClienteProducto.id == orden.cliente_producto_id).first()
            if p is not None and p.maquina_impresora_id:
                return True
        return False
    return True


def etapas_aplicables(db: Session, orden: OrdenTrabajo) -> List[str]:
    pases = etapas_con_pase(db, orden)
    return [e for e in ETAPAS_PRODUCCION if etapa_aplica(db, orden, e, pases)]


def etapas_faltantes(db: Session, orden: OrdenTrabajo) -> List[str]:
    """Etapas que le corresponden a la orden y todavía no están hechas."""
    pases = etapas_con_pase(db, orden)
    return [
        e for e in ETAPAS_PRODUCCION
        if etapa_aplica(db, orden, e, pases) and not etapa_hecha(db, orden, e, pases)
    ]


def etapa_previa_pendiente(db: Session, orden: OrdenTrabajo, etapa: str) -> Optional[str]:
    """La etapa APLICABLE inmediatamente anterior a `etapa`, si no está hecha."""
    pases = etapas_con_pase(db, orden)
    anteriores = ETAPAS_PRODUCCION[:ETAPAS_PRODUCCION.index(etapa)]
    for e in reversed(anteriores):
        if etapa_aplica(db, orden, e, pases):
            return None if etapa_hecha(db, orden, e, pases) else e
    return None


def maquina_obligatoria(db: Session, etapa: str) -> bool:
    """Se exige máquina sólo si el catálogo tiene al menos una activa del tipo."""
    return db.query(func.count(Maquina.id)).filter(
        Maquina.tipo == etapa, Maquina.activa.is_(True),
    ).scalar() > 0


def destinatarios(db: Session, orden: OrdenTrabajo, actor_id: Optional[int]) -> List[int]:
    """Responsable de la orden; si no tiene, los admins activos. Sin el actor."""
    if orden.responsable_id:
        ids = [orden.responsable_id]
    else:
        ids = [u.id for u in db.query(User.id).filter(
            User.role == "admin", User.is_active.is_(True)).all()]
    return [i for i in ids if i != actor_id]


def notificar_orden(db: Session, orden: OrdenTrabajo, actor_id: Optional[int],
                    tipo: str, titulo: str, mensaje: str) -> list:
    """Avisa al responsable (o a los admins). No avisa al propio actor."""
    ids = destinatarios(db, orden, actor_id)
    if not ids:  # `notificar` con lista vacía avisaría a TODOS: no llamarla
        return []
    return notificaciones_service.notificar(
        db, tipo=tipo, titulo=titulo, mensaje=mensaje,
        link=f"/ordenes?search={orden.numero}", user_ids=ids,
    )
