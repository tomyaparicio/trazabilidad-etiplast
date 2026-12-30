"""CONFORMIDAD tesis ↔ sistema: objetivos, casos de uso y seguridad.

Cada prueba pone lado a lado lo que DICE el documento (`doc_dice`, sin fijar
números de línea) y lo que el sistema HACE al ejercitarlo por la API, la base o el
código, y afirma que coinciden. No toca código de la app: sólo crea datos propios
con prefijo `AUDTESIS-CU` / `AUD-CU-` / `audtesis-cu-…@test.local` y los borra al
terminar.

Origen de cada fila de la auditoría:
  CÓDIGO     → el sistema no hacía lo que la tesis prometía y se corrigió el
               sistema: la prueba afirma el comportamiento nuevo.
  DOCUMENTO  → se corrigió el texto: la prueba afirma que el texto dice lo que el
               sistema hace.
  RESPALDO   → el documento promete algo que no se puede observar desde acá
               (panel de Railway): se afirma el texto y se salta la mitad del sistema.
"""
import os
import re
import sys
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from jose import jwt
from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parent))
from conftest import BACK, FRONT, TESIS, doc_dice, doc_no_dice, leer  # noqa: E402

from core import rbac  # noqa: E402
from core.config import ACCESS_TOKEN_EXPIRE_HOURS, ALGORITHM, SECRET_KEY  # noqa: E402
from models import (  # noqa: E402
    AuditLog, Cliente, Maquina, Notificacion, OrdenExtrusionBobina, OrdenTrabajo,
    Parametro, PlanProduccion, Provincia, RazonSocial, Role, User,
)
from models.stock import StockItem, StockMovimiento  # noqa: E402
from services import login_throttle  # noqa: E402

PREFIJO = "AUDTESIS-CU"
CODIGO_MAQUINA = "AUD-CU-IMP"
CLAVE_ROL = "audtesis_roles"
GEN_PT = "generar_pt.js"
SPA = "SPA-Informe-borrador.md"
CLAVE_USUARIO = "audtes-clave1"


# ──────────────────────────────────────────────────────────────────────────────
# Datos propios: alta y baja
# ──────────────────────────────────────────────────────────────────────────────

def _limpiar(db) -> None:
    """Borra TODO lo que crean estas pruebas, en orden de FK, y nada más."""
    db.rollback()
    cids = [c.id for c in db.query(Cliente).filter(Cliente.marca.like(f"{PREFIJO}%")).all()]
    uids = [u.id for u in db.query(User).filter(User.email.like("audtesis-cu-%@test.local")).all()]
    mids = [m.id for m in db.query(Maquina).filter(Maquina.codigo.like("AUD-CU-%")).all()]
    sids = [s.id for s in db.query(StockItem).filter(StockItem.codigo.like("AUD-CU-%")).all()]
    rids = [r.id for r in db.query(Role).filter(Role.clave == CLAVE_ROL).all()]
    rsids = [r.id for r in db.query(RazonSocial).filter(RazonSocial.razon_social.like(f"{PREFIJO}%")).all()]

    oids = []
    if cids:
        oids += [o.id for o in db.query(OrdenTrabajo).filter(OrdenTrabajo.cliente_id.in_(cids)).all()]
    if uids:
        oids += [o.id for o in db.query(OrdenTrabajo).filter(OrdenTrabajo.responsable_id.in_(uids)).all()]
    oids = sorted(set(oids))

    if oids:
        db.query(PlanProduccion).filter(PlanProduccion.orden_trabajo_id.in_(oids)).delete(synchronize_session=False)
        db.query(OrdenExtrusionBobina).filter(OrdenExtrusionBobina.orden_id.in_(oids)).delete(synchronize_session=False)
        db.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(oids)).update({"rehace_a_id": None}, synchronize_session=False)
    if mids:
        db.query(PlanProduccion).filter(PlanProduccion.maquina_id.in_(mids)).delete(synchronize_session=False)

    for entidad, ids in (("orden_trabajo", oids), ("cliente", cids), ("usuario", uids),
                         ("rol", rids), ("stock_item", sids), ("razon_social", rsids)):
        if ids:
            db.query(AuditLog).filter(AuditLog.entidad == entidad, AuditLog.entidad_id.in_(ids)).delete(synchronize_session=False)

    if oids:
        db.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(oids)).delete(synchronize_session=False)
    if sids:
        db.query(StockMovimiento).filter(StockMovimiento.stock_item_id.in_(sids)).delete(synchronize_session=False)
        db.query(StockItem).filter(StockItem.id.in_(sids)).delete(synchronize_session=False)
    if uids:
        db.query(Notificacion).filter(Notificacion.user_id.in_(uids)).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_(uids)).delete(synchronize_session=False)
    if mids:
        db.query(Maquina).filter(Maquina.id.in_(mids)).delete(synchronize_session=False)
    if cids:
        db.query(Cliente).filter(Cliente.id.in_(cids)).delete(synchronize_session=False)
    if rsids:
        db.query(RazonSocial).filter(RazonSocial.id.in_(rsids)).delete(synchronize_session=False)
    db.query(AuditLog).filter(AuditLog.entidad == "provincia",
                              AuditLog.descripcion.like(f"%{PREFIJO}%")).delete(synchronize_session=False)
    db.query(Provincia).filter(Provincia.nombre.like(f"{PREFIJO}%")).delete(synchronize_session=False)
    if rids:
        db.query(Role).filter(Role.id.in_(rids)).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def entorno(api, db_session):
    """Un cliente y una máquina propia por etapa; todo se borra al terminar.

    Con una máquina activa de cada tipo el escaneo exige elegirla en las TRES
    etapas (RF-07/08/09), así que los pasos se registran siempre con la suya.
    """
    _limpiar(db_session)
    try:
        r = api.post("/api/clientes", json={"marca": f"{PREFIJO} Cliente"})
        assert r.status_code == 201, r.text
        ids = {}
        for clave, tipo, codigo in (("ext", "extrusion", "AUD-CU-EXT"), ("imp", "impresion", CODIGO_MAQUINA),
                                    ("tro", "troquelado", "AUD-CU-TRO")):
            db_session.add(Maquina(codigo=codigo, nombre=f"{PREFIJO} {tipo}", tipo=tipo, activa=True))
            db_session.commit()
            ids[clave] = db_session.query(Maquina).filter(Maquina.codigo == codigo).one().id
        yield SimpleNamespace(cliente_id=r.json()["id"], maquina_id=ids["imp"],
                              maquina_ext_id=ids["ext"], maquina_tro_id=ids["tro"])
    finally:
        _limpiar(db_session)


def _orden(api, entorno, **extra) -> dict:
    """Una orden con impresión (frente cargado): las TRES etapas le corresponden."""
    cuerpo = {"cliente_id": entorno.cliente_id, "cantidad": 20000, "impresion_frente": f"{PREFIJO} frente"}
    r = api.post("/api/ordenes", json={**cuerpo, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def _escanear(api, orden_id, etapa, **extra):
    return api.post(f"/api/ordenes/{orden_id}/etapa", json={"etapa": etapa, **extra})


def _paso(api, entorno, orden_id, etapa, **extra):
    """Escanea una etapa de planta con la máquina propia de ese tipo."""
    maquina = {"extrusion": entorno.maquina_ext_id, "impresion": entorno.maquina_id,
               "troquelado": entorno.maquina_tro_id}[etapa]
    extra.setdefault("maquina_id", maquina)
    return _escanear(api, orden_id, etapa, **extra)


def _recorrer(api, entorno, orden_id, hasta="troquelado"):
    """Registra las etapas en orden hasta `hasta` inclusive; todas deben dar 201."""
    for etapa in ("extrusion", "impresion", "troquelado"):
        r = _paso(api, entorno, orden_id, etapa)
        assert r.status_code == 201, (etapa, r.text)
        if etapa == hasta:
            return


def _cerrar(api, orden_id, cantidad=20000, **extra):
    return _escanear(api, orden_id, "finalizado", cantidad_producida=cantidad, **extra)


def _usuario(api, nombre, role="user", password=CLAVE_USUARIO, **extra) -> dict:
    r = api.post("/api/admin/usuarios", json={
        "email": f"audtesis-cu-{nombre}@test.local", "password": password,
        "nombre": "AUDTESIS", "apellido": nombre.capitalize(), "role": role, **extra,
    })
    assert r.status_code == 200, r.text
    return r.json()


def _pases(db, orden_id):
    db.expire_all()
    return (db.query(PlanProduccion).filter(PlanProduccion.orden_trabajo_id == orden_id)
            .order_by(PlanProduccion.id).all())


def _recargar(db, orden_id) -> OrdenTrabajo:
    db.expire_all()
    return db.query(OrdenTrabajo).get(orden_id)


def _notificaciones(db, user_id, tipo=None) -> list:
    db.expire_all()
    q = db.query(Notificacion).filter(Notificacion.user_id == user_id)
    if tipo:
        q = q.filter(Notificacion.tipo == tipo)
    return q.order_by(Notificacion.id).all()


@contextmanager
def _parametro(api, db, clave, valor):
    """Cambia un parámetro del admin durante la prueba y lo deja como estaba."""
    antes = next(p for p in api.get("/api/parametros").json() if p["clave"] == clave)["valor"]
    db.rollback()
    existia = db.query(Parametro).filter(Parametro.clave == clave).first() is not None
    desde = db.execute(text("SELECT clock_timestamp()")).scalar()
    db.commit()
    assert api.put(f"/api/admin/parametros/{clave}", json={"valor": valor}).status_code == 200
    try:
        yield
    finally:
        if existia:
            api.put(f"/api/admin/parametros/{clave}", json={"valor": antes})
        else:
            db.rollback()
            db.query(Parametro).filter(Parametro.clave == clave).delete(synchronize_session=False)
        db.query(AuditLog).filter(AuditLog.entidad == "parametro",
                                  AuditLog.created_at >= desde).delete(synchronize_session=False)
        db.commit()


def _claves(obj):
    """Todas las claves de un JSON anidado."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from _claves(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _claves(v)


def _buscar(patron: str, carpetas, sufijos) -> list[str]:
    """Equivalente a `rg -i patron`: devuelve «archivo:línea» de cada coincidencia."""
    rx = re.compile(patron, re.IGNORECASE)
    hallazgos = []
    for carpeta in carpetas:
        for ruta in Path(carpeta).rglob("*"):
            if ruta.suffix not in sufijos or "node_modules" in ruta.parts or "__pycache__" in ruta.parts:
                continue
            for n, texto in enumerate(ruta.read_text(encoding="utf-8").splitlines(), 1):
                if rx.search(texto):
                    hallazgos.append(f"{ruta}:{n}")
    return hallazgos


def _rutas_de_la_app() -> set[str]:
    from main import app
    return {r.path for r in app.routes if hasattr(r, "path")}


# ──────────────────────────────────────────────────────────────────────────────
# OE-3: índice de riesgo y cuellos de botella por turno            (CÓDIGO)
# ──────────────────────────────────────────────────────────────────────────────

def test_oe3_hay_indice_de_riesgo(api, entorno):
    """
    DOC: OE-3 promete «calcular un índice de riesgo de incumplimiento de plazos» (PT, objetivos y alcance).
    SISTEMA: /reportes/estimaciones devuelve `indice_riesgo` y `estado_plazo` por orden, el umbral lo fija el admin
    (`umbral_riesgo_pct`) y la pantalla del reporte lo muestra.
    """
    doc_dice(GEN_PT, "índice de riesgo de incumplimiento")
    assert [r for r in _rutas_de_la_app() if r == "/api/reportes/estimaciones"]
    claves = {p["clave"] for p in api.get("/api/parametros").json()}
    assert "umbral_riesgo_pct" in claves

    con_plazo = _orden(api, entorno, fecha=FECHA_RIESGO, fecha_comprometida="2031-06-30")
    sin_plazo = _orden(api, entorno, fecha=FECHA_RIESGO)
    d = api.get("/api/reportes/estimaciones", params={"desde": FECHA_RIESGO, "hasta": FECHA_RIESGO}).json()
    filas = {f["id"]: f for f in d["ordenes"]}
    assert isinstance(filas[con_plazo["id"]]["indice_riesgo"], (int, float))
    assert filas[con_plazo["id"]]["estado_plazo"] in ("en_termino", "en_riesgo", "demorada")
    assert filas[sin_plazo["id"]]["indice_riesgo"] is None          # sin fecha comprometida no hay contra qué medir
    assert filas[sin_plazo["id"]]["estado_plazo"] == "sin_plazo"
    assert _buscar(r"indice_riesgo", [FRONT], {".ts", ".tsx"}), "la pantalla no lo muestra"


def test_oe3_los_reportes_de_plazo_traen_los_campos_de_riesgo(api, entorno):
    """
    DOC: «índice de riesgo de incumplimiento» como resultado del OE-3 (PT).
    SISTEMA: los ocho reportes GET responden 200; el de estimaciones es el que trae las claves de riesgo
    (`indice_riesgo`, `estado_plazo`, `umbral_riesgo_pct`) y el resto no las necesita.
    """
    doc_dice(GEN_PT, "riesgo de incumplimiento")
    _orden(api, entorno, fecha=FECHA_RIESGO, fecha_comprometida="2031-06-30")
    reportes = ["produccion", "tiempos", "ordenes-series", "clientes-top",
                "stock-resumen", "esperas", "estimaciones", "resumen"]
    con_riesgo = []
    for nombre in reportes:
        r = api.get(f"/api/reportes/{nombre}")
        assert r.status_code == 200, (nombre, r.text)
        if [k for k in _claves(r.json()) if "riesgo" in str(k).lower()]:
            con_riesgo.append(nombre)
    assert con_riesgo == ["estimaciones"], con_riesgo


def test_oe3_los_cuellos_de_botella_se_agrupan_por_turno(api, entorno):
    """
    DOC: «cuellos de botella» por «etapa, máquina y turno» (PT, antecedentes y objetivos).
    SISTEMA: /reportes/esperas acepta etapa|maquina|turno|mes; por turno devuelve filas Mañana/Tarde/Noche
    según la hora de planta, y los límites de cada turno son parámetros del admin.
    """
    doc_dice(GEN_PT, "etapa, máquina y turno")
    doc_dice(GEN_PT, "etapas, máquinas y turnos")
    r = api.get("/api/reportes/esperas", params={"agrupar": "nada"})
    assert r.status_code == 400
    assert "turno" in r.json()["detail"]
    for valido in ("etapa", "maquina", "turno", "mes"):
        assert api.get("/api/reportes/esperas", params={"agrupar": valido}).status_code == 200

    claves = {p["clave"] for p in api.get("/api/parametros").json()}
    assert {"turno_manana_desde", "turno_tarde_desde", "turno_noche_desde"} <= claves

    orden = _orden(api, entorno, fecha="2031-07-10")
    _recorrer(api, entorno, orden["id"])
    d = api.get("/api/reportes/esperas",
                params={"agrupar": "turno", "desde": "2031-07-10", "hasta": "2031-07-10"}).json()
    assert d["agrupar"] == "turno"
    assert d["filas"], "hay dos esperas medidas (extrusión e impresión)"
    assert {f["clave"] for f in d["filas"]} <= {"manana", "tarde", "noche"}
    assert {f["etiqueta"] for f in d["filas"]} <= {"Mañana", "Tarde", "Noche"}
    assert sum(f["pases"] for f in d["filas"]) == 2
    assert d["cuello"] in {f["clave"] for f in d["filas"]}


def test_oe3_conclusiones_dicen_periodo_y_el_periodo_si_existe(api):
    """
    DOC: las Conclusiones hablan de cuellos de botella «por etapa, máquina y período» (PT).
    SISTEMA: `agrupar=mes` existe y devuelve filas por «AAAA-MM»; por mes no hay cuello (no es un recurso).
    """
    doc_dice(GEN_PT, "etapa, máquina y período")
    r = api.get("/api/reportes/esperas", params={"agrupar": "mes"})
    assert r.status_code == 200
    d = r.json()
    assert d["agrupar"] == "mes"
    assert d["cuello"] is None   # por mes no hay cuello: «un mes no es un recurso que se pueda destrabar»
    assert all(re.fullmatch(r"\d{4}-\d{2}", f["clave"]) for f in d["filas"])


FECHA_RIESGO = "2031-06-10"      # rango propio: los reportes se piden sólo para ese día


# ──────────────────────────────────────────────────────────────────────────────
# Notificaciones: CU-02, CU-03, CU-10                                   (CÓDIGO)
# ──────────────────────────────────────────────────────────────────────────────

def test_cu02_crear_orden_notifica_al_responsable(api, db_session, entorno):
    """
    DOC: al crear la orden «el sistema notifica al responsable de producción» (PT, CU-02).
    SISTEMA: crear una orden con responsable agrega UNA notificación `orden_creada` para ese usuario, con el
    número de la orden y el enlace a ella. Sin responsable avisa a los admins (no al propio actor).
    """
    doc_dice(GEN_PT, "notifica al responsable de producción")
    resp = _usuario(api, "resp-alta")
    assert _notificaciones(db_session, resp["id"]) == []
    orden = _orden(api, entorno, responsable_id=resp["id"])
    assert orden["responsable_id"] == resp["id"]
    avisos = _notificaciones(db_session, resp["id"])
    assert [a.tipo for a in avisos] == ["orden_creada"]
    assert orden["numero"] in avisos[0].titulo
    assert orden["numero"] in avisos[0].link and avisos[0].leida is False
    assert "notificar_orden" in leer(BACK / "routers" / "ordenes.py")


def test_cu03_registrar_etapa_notifica_al_responsable(api, db_session, entorno):
    """
    DOC: al registrar la etapa «recalcula la fecha estimada… y notifica al responsable de la orden» (PT, CU-03).
    SISTEMA: escanear extrusión en una orden con responsable responde 201 y crea una notificación
    `etapa_registrada` para el responsable (la fecha estimada se recalcula al consultar el reporte).
    """
    doc_dice(GEN_PT, "notifica al responsable de la orden")
    resp = _usuario(api, "resp-etapa")
    orden = _orden(api, entorno, responsable_id=resp["id"])
    antes = len(_notificaciones(db_session, resp["id"]))
    r = _paso(api, entorno, orden["id"], "extrusion")
    assert r.status_code == 201, r.text
    nuevas = _notificaciones(db_session, resp["id"])[antes:]
    assert [a.tipo for a in nuevas] == ["etapa_registrada"]
    assert orden["numero"] in nuevas[0].titulo and "extrusión" in nuevas[0].titulo


def test_cu10_rehacer_notifica_al_responsable(api, db_session, entorno):
    """
    DOC: el retrabajo «recalcula la fecha estimada de finalización y notifica al responsable» (PT, CU-10).
    SISTEMA: rehacer abre la orden nueva (201) heredando al responsable y le crea una notificación
    `orden_rehacer` que cita la orden nueva.
    """
    doc_dice(GEN_PT, "notifica al responsable")
    resp = _usuario(api, "resp-rehacer")
    orden = _orden(api, entorno, responsable_id=resp["id"])
    antes = len(_notificaciones(db_session, resp["id"]))
    r = api.post(f"/api/ordenes/{orden['id']}/rehacer", json={"motivo": "AUDTESIS-CU: salió fuera de medida"})
    assert r.status_code == 201, r.text
    assert r.json()["nueva"]["responsable_id"] == resp["id"]
    nuevas = [a for a in _notificaciones(db_session, resp["id"])[antes:] if a.tipo == "orden_rehacer"]
    assert len(nuevas) == 1
    assert r.json()["nueva"]["numero"] in nuevas[0].mensaje


# ──────────────────────────────────────────────────────────────────────────────
# CU-03: transición de estado, confirmación y orden cerrada            (CÓDIGO)
# ──────────────────────────────────────────────────────────────────────────────

def test_cu03_valida_la_transicion_de_estado(api, db_session, entorno):
    """
    DOC: «el sistema valida que la transición de estado sea admisible» y la etapa anterior debe estar registrada (PT, CU-03).
    SISTEMA: en una orden nueva el primer escaneo NO puede ser troquelado: 409 `etapa_previa_pendiente` y no
    queda ningún pase; recorriendo las etapas en orden, la orden pasa a en_proceso.
    """
    doc_dice(GEN_PT, "valida que la transición de estado sea admisible")
    doc_dice(GEN_PT, "la etapa anterior")
    orden = _orden(api, entorno)
    assert orden["estado"] == "borrador"
    r = _paso(api, entorno, orden["id"], "troquelado")
    assert r.status_code == 409, r.text
    assert r.json()["codigo"] == "etapa_previa_pendiente"
    assert r.json()["faltantes"] == ["impresion"]
    assert "antes de troquelado" in r.json()["detail"]
    assert _pases(db_session, orden["id"]) == []
    assert _recargar(db_session, orden["id"]).estado == "borrador"

    r = _paso(api, entorno, orden["id"], "extrusion")
    assert r.status_code == 201, r.text
    assert r.json()["estado_orden"] == "en_proceso"
    assert _paso(api, entorno, orden["id"], "troquelado").status_code == 409   # sigue faltando la impresión
    assert _paso(api, entorno, orden["id"], "impresion").status_code == 201
    assert _paso(api, entorno, orden["id"], "troquelado").status_code == 201
    assert [p.etapa for p in _pases(db_session, orden["id"])] == ["extrusion", "impresion", "troquelado"]


def test_cu03_una_orden_cerrada_rechaza_otro_escaneo(api, db_session, entorno):
    """
    DOC: el sistema valida que la transición de estado sea admisible (PT, CU-03).
    SISTEMA: una orden ya `completada` responde 409 `orden_completada` a un escaneo y sigue `completada`
    sin pase nuevo: hay una máquina de estados que la cierra.
    """
    doc_dice(GEN_PT, "transición de estado")
    orden = _orden(api, entorno)
    _recorrer(api, entorno, orden["id"])
    assert _cerrar(api, orden["id"]).status_code == 201
    assert _recargar(db_session, orden["id"]).estado == "completada"
    pases = len(_pases(db_session, orden["id"]))

    for etapa in ("extrusion", "finalizado"):
        r = _paso(api, entorno, orden["id"], etapa) if etapa != "finalizado" else _cerrar(api, orden["id"])
        assert r.status_code == 409, r.text
        assert r.json()["codigo"] == "orden_completada"
    assert _recargar(db_session, orden["id"]).estado == "completada"
    assert len(_pases(db_session, orden["id"])) == pases


def test_cu03_escanear_dos_veces_la_misma_etapa_pide_confirmacion(api, db_session, entorno):
    """
    DOC: si la etapa ya estaba registrada «exhibe el registro anterior y solicita confirmación antes de sobrescribirlo» (PT, CU-03).
    SISTEMA: el segundo escaneo de extrusión da 409 `requiere_confirmacion` con el registro anterior (operario,
    máquina, fecha) y no cambia nada; con `confirmar=true` se sobrescribe: 2.º pase y ficha con el operario nuevo.
    """
    doc_dice(GEN_PT, "solicita confirmación antes de sobrescribirlo")
    from schemas import EscaneoEtapaSchema
    assert "confirmar" in EscaneoEtapaSchema.model_fields

    orden = _orden(api, entorno)
    r1 = _paso(api, entorno, orden["id"], "extrusion", operario=f"{PREFIJO} Ana")
    assert r1.status_code == 201, r1.text
    ot = _recargar(db_session, orden["id"])
    assert ot.operador_extrusion == f"{PREFIJO} Ana"
    ot.fecha_extrusion = date.today() - timedelta(days=3)
    db_session.commit()

    r2 = _paso(api, entorno, orden["id"], "extrusion", operario=f"{PREFIJO} Beto")
    assert r2.status_code == 409, r2.text
    assert r2.json()["codigo"] == "requiere_confirmacion"
    anterior = r2.json()["registro_anterior"]
    assert anterior["operario"] == f"{PREFIJO} Ana"
    assert anterior["maquina"] == f"{PREFIJO} extrusion"
    assert [p.etapa for p in _pases(db_session, orden["id"])] == ["extrusion"]       # nada se pisó
    assert _recargar(db_session, orden["id"]).operador_extrusion == f"{PREFIJO} Ana"

    r3 = _paso(api, entorno, orden["id"], "extrusion", operario=f"{PREFIJO} Beto", confirmar=True)
    assert r3.status_code == 201, r3.text
    pases = _pases(db_session, orden["id"])
    assert [p.etapa for p in pases] == ["extrusion", "extrusion"]
    assert [p.estado for p in pases] == ["terminada", "en_curso"]
    ot = _recargar(db_session, orden["id"])
    assert ot.operador_extrusion == f"{PREFIJO} Beto"
    assert ot.fecha_extrusion == date.today()


# ──────────────────────────────────────────────────────────────────────────────
# CU-04: cierre de la orden                                            (CÓDIGO)
# ──────────────────────────────────────────────────────────────────────────────

def test_cu04_con_etapas_sin_registrar_no_deja_cerrar(api, db_session, entorno):
    """
    DOC: «si alguna etapa está sin registrar, el sistema lo advierte y no permite cerrar la orden» (PT, CU-04).
    SISTEMA: cerrar una orden sin escaneos responde 409 `etapas_faltantes` y lista las tres etapas; la orden no se
    cierra ni queda pase de cierre. Con sólo extrusión faltan impresión y troquelado.
    """
    doc_dice(GEN_PT, "no permite cerrar la orden")
    doc_dice(GEN_PT, "las tres etapas")
    doc_dice(GEN_PT, "alguna etapa está sin registrar")
    orden = _orden(api, entorno)
    r = _cerrar(api, orden["id"])
    assert r.status_code == 409, r.text
    assert r.json()["codigo"] == "etapas_faltantes"
    assert r.json()["faltantes"] == ["extrusion", "impresion", "troquelado"]
    assert "falta registrar" in r.json()["detail"]
    ot = _recargar(db_session, orden["id"])
    assert ot.estado == "borrador" and ot.fecha_cierre is None
    assert _pases(db_session, orden["id"]) == []

    assert _paso(api, entorno, orden["id"], "extrusion").status_code == 201
    r = _cerrar(api, orden["id"])
    assert r.status_code == 409 and r.json()["faltantes"] == ["impresion", "troquelado"]
    assert [p.etapa for p in _pases(db_session, orden["id"])] == ["extrusion"]


def test_cu04_sin_responsable_cierra_con_advertencia_una_vez_registradas_las_tres_etapas(api, db_session, entorno):
    """
    DOC: precondición: «las tres etapas… se encuentren registradas»; el responsable verifica y el sistema cierra (PT, CU-04).
    SISTEMA: con las tres etapas registradas y una orden SIN responsable el cierre da 201 `completada` y sólo trae
    la advertencia de que nadie verificó (no hay a quién exigírselo).
    """
    doc_dice(GEN_PT, "las tres etapas")
    orden = _orden(api, entorno)
    _recorrer(api, entorno, orden["id"])
    r = _cerrar(api, orden["id"])
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["estado_orden"] == "completada"
    assert d["advertencia"].startswith("Se cierra sin verificación porque la orden no tiene responsable")
    ot = _recargar(db_session, orden["id"])
    assert ot.estado == "completada" and ot.fecha_cierre is not None
    assert [p.etapa for p in _pases(db_session, orden["id"])] == ["extrusion", "impresion", "troquelado", "finalizado"]


def test_cu04_con_responsable_exige_las_etapas_y_la_verificacion(api, db_session, entorno, admin):
    """
    DOC: el responsable verifica, el sistema deja constancia de quién y cuándo y cierra la orden; con una etapa sin registrar no cierra (PT, CU-04).
    SISTEMA: con responsable el cierre sin etapas da 409 `etapas_faltantes`; con las etapas pero sin verificar da
    409 «no está verificada»; verificada, cierra y la bitácora asienta quién verificó.
    """
    doc_dice(GEN_PT, "deja constancia de quién verificó")
    doc_dice(GEN_PT, "no permite cerrar")
    resp = _usuario(api, "resp-cierre")
    orden = _orden(api, entorno, responsable_id=resp["id"])

    r = _cerrar(api, orden["id"])
    assert r.status_code == 409 and r.json()["codigo"] == "etapas_faltantes"

    _recorrer(api, entorno, orden["id"])
    r = _cerrar(api, orden["id"])
    assert r.status_code == 409
    assert r.json()["detail"].startswith("La orden no está verificada")

    assert api.post(f"/api/ordenes/{orden['id']}/verificar").status_code == 200
    r = _cerrar(api, orden["id"])
    assert r.status_code == 201, r.text
    assert r.json()["estado_orden"] == "completada"
    assert r.json()["advertencia"] is None          # verificada y con escaneos: sin nada que advertir

    db_session.expire_all()
    fila = (db_session.query(AuditLog)
            .filter(AuditLog.entidad == "orden_trabajo", AuditLog.entidad_id == orden["id"],
                    AuditLog.accion == "verificar").one())
    assert fila.datos["verificado_por"] == admin["id"]


def test_cu04_el_responsable_devuelve_una_etapa_al_operario(api, api_como, db_session, entorno, admin):
    """
    DOC: «si detecta un dato mal cargado, lo corrige o lo devuelve al operario que lo registró» (PT, CU-04).
    SISTEMA: POST /ordenes/{id}/devolver marca la etapa, deshace la verificación y crea una notificación
    `etapa_devuelta` para el operario que cargó ese pase; registrarla de nuevo limpia la marca.
    """
    doc_dice(GEN_PT, "lo devuelve al operario que lo registró")
    resp = _usuario(api, "resp-devuelve")
    op = _usuario(api, "op-devuelve", role="operario")
    orden = _orden(api, entorno, responsable_id=resp["id"])

    api_como("operario", user_id=op["id"], email=op["email"])
    assert _paso(api, entorno, orden["id"], "extrusion").status_code == 201

    api_como("admin", user_id=admin["id"], email=admin["email"])
    assert api.post(f"/api/ordenes/{orden['id']}/verificar").status_code == 200
    r = api.post(f"/api/ordenes/{orden['id']}/devolver",
                 json={"etapa": "extrusion", "motivo": f"{PREFIJO} metros mal cargados"})
    assert r.status_code == 200, r.text
    assert r.json()["devuelta_etapa"] == "extrusion"
    assert r.json()["verificado_en"] is None
    avisos = _notificaciones(db_session, op["id"], "etapa_devuelta")
    assert len(avisos) == 1 and "metros mal cargados" in avisos[0].mensaje

    r = _paso(api, entorno, orden["id"], "extrusion", confirmar=True)
    assert r.status_code == 201, r.text
    assert _recargar(db_session, orden["id"]).devuelta_etapa is None


def test_cu04_controla_la_cantidad_producida(api, db_session, entorno):
    """
    DOC: «si la cantidad producida no coincide con la pedida, el responsable deja constancia de la diferencia antes de cerrar» (PT, CU-04).
    SISTEMA: el cierre pide `cantidad_producida` (409 `falta_cantidad_producida`); si difiere de la pedida y no
    hay constancia, 409 `diferencia_cantidad`; con constancia cierra y la orden guarda cantidad y diferencia.
    """
    doc_dice(GEN_PT, "cantidad producida no coincide con la pedida")
    from schemas import EscaneoEtapaSchema
    assert {"cantidad_producida", "diferencia_constancia"} <= set(EscaneoEtapaSchema.model_fields)
    assert {"cantidad_producida", "diferencia_constancia"} <= {c.name for c in OrdenTrabajo.__table__.columns}

    orden = _orden(api, entorno, cantidad=20000)
    _recorrer(api, entorno, orden["id"])
    r = _escanear(api, orden["id"], "finalizado")
    assert r.status_code == 409 and r.json()["codigo"] == "falta_cantidad_producida"
    assert r.json()["cantidad_pedida"] == 20000

    r = _cerrar(api, orden["id"], cantidad=19000)
    assert r.status_code == 409 and r.json()["codigo"] == "diferencia_cantidad"
    assert _recargar(db_session, orden["id"]).estado != "completada"

    r = _cerrar(api, orden["id"], cantidad=19000, diferencia_constancia=f"{PREFIJO}: faltó material")
    assert r.status_code == 201, r.text
    ot = _recargar(db_session, orden["id"])
    assert ot.estado == "completada" and ot.cantidad == 20000
    assert ot.cantidad_producida == 19000
    assert ot.diferencia_constancia == f"{PREFIJO}: faltó material"

    justa = _orden(api, entorno, cantidad=500)
    _recorrer(api, entorno, justa["id"])
    assert _cerrar(api, justa["id"], cantidad=500).status_code == 201
    ot = _recargar(db_session, justa["id"])
    assert ot.cantidad_producida == 500 and ot.diferencia_constancia is None


# ──────────────────────────────────────────────────────────────────────────────
# CU-05 / CU-11: clasificación del plazo y estimación de órdenes        (CÓDIGO)
# ──────────────────────────────────────────────────────────────────────────────

FECHA_EST = "2031-03-15"      # rango propio: el reporte se pide sólo para este día
FECHA_EST_SIN_HISTORIAL = "2031-04-10"


def _hoy_planta() -> date:
    from services.plazos import ZONA_PLANTA
    return datetime.now(ZONA_PLANTA).date()


def _historial_cerrado(api, entorno, fecha):
    """Una orden recorrida por las tres etapas y cerrada: el historial que promedia el reporte."""
    cerrada = _orden(api, entorno, fecha=fecha)
    _recorrer(api, entorno, cerrada["id"])
    assert _cerrar(api, cerrada["id"]).status_code == 201
    return cerrada


def _estimacion(api, fecha):
    r = api.get("/api/reportes/estimaciones", params={"desde": fecha, "hasta": fecha})
    assert r.status_code == 200, r.text
    d = r.json()
    return d, {f["id"]: f for f in d["ordenes"]}


def test_cu05_estimaciones_clasifica_en_termino_en_riesgo_o_demorada(api, db_session, entorno):
    """
    DOC: «el sistema compara esa fecha con la comprometida e informa si la orden está en término, en riesgo o demorada» (PT, CU-05).
    SISTEMA: /reportes/estimaciones trae `estado_plazo` ∈ en_termino | en_riesgo | demorada | sin_plazo según el
    índice (días que faltan ÷ días disponibles) y el umbral del admin. Una misma orden recorre los cuatro estados
    al mover su fecha comprometida.
    """
    doc_dice(GEN_PT, "en término, en riesgo o demorada")
    orden = _orden(api, entorno, fecha=FECHA_EST)
    _, filas = _estimacion(api, FECHA_EST)
    sin = filas[orden["id"]]
    assert sin["estado_plazo"] == "sin_plazo" and sin["indice_riesgo"] is None
    restantes = sin["dias_restantes_estimados"]
    assert restantes >= 1
    hoy = _hoy_planta()

    def con_plazo(fecha_comprometida):
        r = api.put(f"/api/ordenes/{orden['id']}", json={"fecha_comprometida": fecha_comprometida.isoformat()})
        assert r.status_code == 200, r.text
        return _estimacion(api, FECHA_EST)[1][orden["id"]]

    with _parametro(api, db_session, "umbral_riesgo_pct", 50):
        vencida = con_plazo(hoy - timedelta(days=1))
        assert vencida["estado_plazo"] == "demorada" and vencida["indice_riesgo"] >= 1
        justa = con_plazo(hoy + timedelta(days=restantes + 1))       # índice = R/(R+1): entre 50 % y 100 %
        assert justa["estado_plazo"] == "en_riesgo"
        assert 0.5 <= justa["indice_riesgo"] < 1
        holgada = con_plazo(hoy + timedelta(days=restantes * 20 + 40))
        assert holgada["estado_plazo"] == "en_termino" and holgada["indice_riesgo"] < 0.5
    assert isinstance(holgada["atraso_proyectado_dias"], int) and holgada["atraso_proyectado_dias"] == 0
    assert vencida["atraso_proyectado_dias"] >= 1


def test_cu05_la_pantalla_muestra_en_termino_en_riesgo_y_demorada():
    """
    DOC: el sistema informa si la orden está «en término, en riesgo o demorada» (PT, CU-05).
    SISTEMA: la tabla del reporte pinta los tres estados (y «Sin plazo pactado» cuando no hay fecha comprometida)
    y el índice de riesgo en porcentaje.
    """
    doc_dice(GEN_PT, "en riesgo")
    tabla = leer(FRONT / "app" / "(dashboard)" / "reportes" / "_components" / "estimaciones-tabla.tsx")
    for texto in ("En término", "En riesgo", "Demorada", "Sin plazo", "indice_riesgo", "estado_plazo"):
        assert texto in tabla, texto


def test_cu05_orden_sin_escaneos_se_estima_por_la_carga_de_la_planta(api, entorno):
    """
    DOC: «si ninguna etapa fue registrada… estima su fecha según la carga de la planta» (PT, CU-05).
    SISTEMA: la orden abierta sin escaneos SÍ aparece en estimaciones (`iniciada` False) con su posición en la cola de
    la extrusora, la espera y una fecha estimada; la que ya tiene un escaneo aparece sin cola.
    """
    doc_dice(GEN_PT, "estima su fecha según la carga de la planta")
    fecha = "2031-03-16"
    con_escaneo = _orden(api, entorno, fecha=fecha, fecha_comprometida="2031-03-21")
    assert _paso(api, entorno, con_escaneo["id"], "extrusion").status_code == 201
    sin_escaneo = _orden(api, entorno, fecha=fecha, fecha_comprometida="2031-03-22")

    d, filas = _estimacion(api, fecha)
    assert d["extrusoras_activas"] >= 1
    assert con_escaneo["id"] in filas and sin_escaneo["id"] in filas
    f = filas[sin_escaneo["id"]]
    assert f["iniciada"] is False and f["etapa_actual"] is None
    assert isinstance(f["posicion_cola"], int) and f["posicion_cola"] >= 1
    assert f["espera_cola_dias"] is not None and f["fecha_estimada"] is not None
    g = filas[con_escaneo["id"]]
    assert g["iniciada"] is True and g["posicion_cola"] is None and g["etapa_actual"] == "extrusion"


def test_cu11_sin_historial_usa_el_plazo_de_referencia_y_lo_marca_provisorio(api, db_session, entorno):
    """
    DOC: sin historial suficiente «emplea el plazo de referencia informado por la empresa y lo señala como estimación provisoria» (PT, CU-11).
    SISTEMA: sin órdenes cerradas la orden abierta se estima igual con los `dias_referencia_*` del admin y viene
    marcada `estimacion_provisoria` con sus etapas; con una orden cerrada en el rango la marca desaparece.
    """
    doc_dice(GEN_PT, "plazo de referencia", "estimación provisoria")
    claves = {p["clave"] for p in api.get("/api/parametros").json()}
    assert {"dias_referencia_extrusion", "dias_referencia_impresion", "dias_referencia_troquelado"} <= claves

    abierta = _orden(api, entorno, fecha=FECHA_EST_SIN_HISTORIAL, fecha_comprometida="2031-04-20")
    assert _paso(api, entorno, abierta["id"], "extrusion").status_code == 201

    d, filas = _estimacion(api, FECHA_EST_SIN_HISTORIAL)
    assert d["hay_historial"] is False and d["promedios_etapa"] == {}
    assert set(d["referencia_etapa"]) == {"extrusion", "impresion", "troquelado"}
    f = filas[abierta["id"]]
    assert f["estimacion_provisoria"] is True
    assert f["etapas_provisorias"] == ["extrusion", "impresion", "troquelado"]
    esperado = _hoy_planta() + timedelta(days=round(sum(d["referencia_etapa"].values())))
    assert f["fecha_estimada"] == esperado.isoformat()
    assert _buscar(r"estimacion_provisoria", [FRONT], {".ts", ".tsx"}), "la pantalla no la marca"

    otra_fecha = "2031-04-11"
    _historial_cerrado(api, entorno, otra_fecha)
    pendiente = _orden(api, entorno, fecha=otra_fecha, fecha_comprometida="2031-04-25")
    assert _paso(api, entorno, pendiente["id"], "extrusion").status_code == 201
    d, filas = _estimacion(api, otra_fecha)
    assert d["hay_historial"] is True
    assert filas[pendiente["id"]]["estimacion_provisoria"] is False


# ──────────────────────────────────────────────────────────────────────────────
# CU-10: quién puede rehacer                                           (CÓDIGO)
# ──────────────────────────────────────────────────────────────────────────────

def test_cu10_el_operario_puede_registrar_el_retrabajo(api, api_como, db_session, entorno):
    """
    DOC: CU-10 lo ejecuta el «Operario de Producción (extensión de CU-03)», que «indica que el trabajo debe rehacerse» (PT, CU-10).
    SISTEMA: con rol operario, POST /rehacer responde 201 (alcanza `ordenes:editar`, que el operario tiene) y marca
    la original; el operario sigue sin poder CREAR órdenes sueltas.
    """
    doc_dice(GEN_PT, "Operario de Producción (extensión de CU-03)")
    doc_dice(GEN_PT, "el operario indica que el trabajo debe rehacerse")
    orden = _orden(api, entorno)
    operario = db_session.query(Role).filter(Role.clave == "operario").one()
    assert "ordenes:editar" in operario.acciones and "ordenes:crear" not in operario.acciones

    api_como("operario")
    r = api.post(f"/api/ordenes/{orden['id']}/rehacer", json={"motivo": f"{PREFIJO} motivo"})
    assert r.status_code == 201, r.text
    assert r.json()["nueva"]["rehace_a_id"] == orden["id"]
    assert _recargar(db_session, orden["id"]).rehacer is True

    r = api.post("/api/ordenes", json={"cliente_id": entorno.cliente_id})
    assert r.status_code == 403 and r.json()["detail"] == "Sin permiso para: ordenes:crear"


# ──────────────────────────────────────────────────────────────────────────────
# CU-06: stock en negativo                                           (DOCUMENTO)
# ──────────────────────────────────────────────────────────────────────────────

def test_cu06_un_egreso_que_deja_stock_negativo_se_rechaza(api, db_session, entorno):
    """
    DOC: «si un egreso supera la existencia disponible, el sistema lo rechaza con el aviso de stock insuficiente y no registra el movimiento» (PT, CU-06).
    SISTEMA: el egreso de 10 sobre un stock de 5 se RECHAZA con 400 «Stock insuficiente…»; no hay confirmación
    posible y el stock queda en 5.
    """
    doc_dice(GEN_PT, "egreso supera la existencia disponible", "lo rechaza", "stock insuficiente")
    doc_no_dice(GEN_PT, "deja la existencia en negativo")
    from schemas import StockMovimientoCreateSchema
    assert not [c for c in StockMovimientoCreateSchema.model_fields if "confirm" in c]

    r = api.post("/api/stock", json={"codigo": "AUD-CU-STK", "nombre": f"{PREFIJO} Insumo",
                                     "tipo": "insumo", "unidad": "kg", "stock_actual": 5})
    assert r.status_code == 201, r.text
    item_id = r.json()["id"]

    mov = {"stock_item_id": item_id, "tipo": "egreso", "cantidad": 10, "motivo": "prueba"}
    for cuerpo in (mov, {**mov, "confirmar": True}):
        r = api.post(f"/api/stock/{item_id}/movimientos", json=cuerpo)
        assert r.status_code == 400
        detalle = r.json()["detail"]
        assert detalle.startswith("Stock insuficiente: stock actual 5")
        assert detalle.endswith("se intentó egresar 10")

    db_session.expire_all()
    item = db_session.query(StockItem).get(item_id)
    assert float(item.stock_actual) == 5.0
    assert db_session.query(StockMovimiento).filter(StockMovimiento.stock_item_id == item_id).count() == 1


# ──────────────────────────────────────────────────────────────────────────────
# Estados y actores
# ──────────────────────────────────────────────────────────────────────────────

def test_estados_los_de_la_tesis_son_los_del_sistema(api, entorno):
    """
    DOC: estado = «borrador, pendiente, en proceso, completada o cancelada» (PT, diccionario de datos) (DOCUMENTO).
    SISTEMA: son exactamente esos cinco; los que la tesis decía antes (terminada, entregada, anulada) dan 400 al crear y editar.
    """
    doc_dice(GEN_PT, "borrador, pendiente, en proceso, completada o cancelada")
    doc_no_dice(GEN_PT, "borrador, en proceso, terminada, entregada o anulada")
    from routers.ordenes import ESTADOS_ORDEN
    assert ESTADOS_ORDEN == ("borrador", "pendiente", "en_proceso", "completada", "cancelada")

    orden = _orden(api, entorno)
    for inventado in ("terminada", "entregada", "anulada"):
        r = api.post("/api/ordenes", json={"cliente_id": entorno.cliente_id, "estado": inventado})
        assert r.status_code == 400 and r.json()["detail"] == f"Estado inválido: {inventado}"
        r = api.put(f"/api/ordenes/{orden['id']}", json={"estado": inventado})
        assert r.status_code == 400 and r.json()["detail"] == f"Estado inválido: {inventado}"
    for valido in ESTADOS_ORDEN:
        assert api.put(f"/api/ordenes/{orden['id']}", json={"estado": valido}).status_code == 200


def test_actores_los_actores_de_la_tesis_no_son_roles_del_sistema(db_session):
    """
    DOC: los casos de uso nombran actores «Responsable Comercial», «Responsable de Producción», «Administración», «Operario de Producción» (generar_pt.js:303-473).
    SISTEMA: los roles sembrados son exactamente admin, user y operario; ningún rol lleva el nombre de esos actores.
    """
    actores = set()
    for n, texto in enumerate(leer(TESIS / GEN_PT).splitlines(), 1):
        m = re.match(r'\s+actores: "(.*?)",?$', texto)
        if m:
            for parte in m.group(1).split(","):
                actores.add(re.sub(r"\s*\(.*?\)", "", parte).strip())
    assert {"Responsable Comercial", "Responsable de Producción", "Administración",
            "Operario de Producción"} <= actores
    doc_dice(GEN_PT, "Responsable de Producción")
    doc_dice(GEN_PT, "Administración")

    assert [r["clave"] for r in rbac.ROLES_DEFAULT] == ["admin", "user", "operario"]
    db_session.rollback()
    claves = {r.clave for r in db_session.query(Role).all()
              if not r.clave.endswith("_test") and not r.clave.startswith(("audtesis", "pytest"))}
    assert claves == {"admin", "user", "operario"}

    def normal(s):
        return re.sub(r"\W+", "_", s.lower().replace("ó", "o").replace("é", "e")).strip("_")
    assert {normal(a) for a in actores} & claves == set()


# ──────────────────────────────────────────────────────────────────────────────
# SPA: roles:editar vs verify_admin
# ──────────────────────────────────────────────────────────────────────────────

def test_spa_cu06_un_rol_con_roles_editar_edita_roles_y_el_admin_queda_protegido(api, api_como, db_session, admin):
    """
    DOC: CU-06 (SPA): «el usuario tiene rol con la acción `roles:editar`»; el rol `admin` está protegido: no se puede borrar ni quitarle permisos (CÓDIGO).
    SISTEMA: las rutas de /api/admin/roles piden `require_permiso("roles", acción)`: un rol con sólo `roles:editar`
    EDITA roles (200) y recibe 403 «Sin permiso para: roles:ver/crear/borrar» en el resto; el admin sigue protegido.
    """
    doc_dice(SPA, "rol con la acción `roles:editar`")
    doc_dice(SPA, "El rol `admin` está protegido", "impide borrarlo o quitarle permisos")
    assert "roles:editar" in rbac.ACCIONES_CLAVES
    _limpiar(db_session)
    try:
        r = api.post("/api/admin/roles", json={"clave": CLAVE_ROL, "nombre": f"{PREFIJO} rol",
                                               "vistas": ["roles"], "acciones": ["roles:editar"]})
        assert r.status_code == 201, r.text
        rol_id = r.json()["id"]
        assert r.json()["acciones"] == ["roles:editar"]

        api_como(CLAVE_ROL, user_id=admin["id"])
        assert api.put(f"/api/admin/roles/{rol_id}", json={
            "nombre": f"{PREFIJO} renombrado", "vistas": ["roles"], "acciones": ["roles:editar"]}).status_code == 200
        negados = {
            "roles:ver": api.get("/api/admin/roles"),
            "roles:crear": api.post("/api/admin/roles", json={"nombre": f"{PREFIJO} otro", "acciones": []}),
            "roles:borrar": api.delete(f"/api/admin/roles/{rol_id}"),
        }
        for accion, resp in negados.items():
            assert resp.status_code == 403, (accion, resp.text)
            assert resp.json()["detail"] == f"Sin permiso para: {accion}"

        db_session.expire_all()
        rol = db_session.query(Role).get(rol_id)
        assert rol is not None and rol.acciones == ["roles:editar"] and rol.nombre == f"{PREFIJO} renombrado"

        # El rol admin está protegido: editar no le quita permisos y borrar da 400.
        api_como("admin", user_id=admin["id"], email=admin["email"])
        protegido = db_session.query(Role).filter(Role.clave == "admin").one()
        antes = list(protegido.acciones or [])
        r = api.put(f"/api/admin/roles/{protegido.id}", json={"nombre": protegido.nombre, "acciones": []})
        assert r.status_code == 200
        assert api.delete(f"/api/admin/roles/{protegido.id}").status_code == 400
        db_session.expire_all()
        assert list(db_session.query(Role).get(protegido.id).acciones or []) == antes
    finally:
        _limpiar(db_session)
    assert db_session.query(Role).filter(Role.clave == CLAVE_ROL).count() == 0


# ──────────────────────────────────────────────────────────────────────────────
# Respaldo y terceros
# ──────────────────────────────────────────────────────────────────────────────

def test_respaldo_copia_diaria_automatica_del_proveedor():
    """
    DOC: «diaria para la copia automática del proveedor y semanal para la copia bajo control de la empresa»; restauración cada seis meses (generar_pt.js:1036, :1042).
    SISTEMA: es estado del panel de Railway (plan, retención, copias): desde el código no se puede observar.
    """
    doc_dice(GEN_PT, "copia automática del proveedor", "semanal")
    doc_dice(GEN_PT, "prueba de restauración completa cada seis meses")
    doc_dice(GEN_PT, "Railway Pro")
    pytest.skip("requiere el panel de Railway")


def test_terceros_el_texto_declara_openai_gemini_y_elevenlabs_y_el_front_los_usa():
    """
    DOC: la tesis declara la excepción: tres funciones opcionales envían datos a OpenAI, Gemini y ElevenLabs (PT, seguridad y costos) (DOCUMENTO).
    SISTEMA: cuatro route handlers de Next.js hacen fetch a OpenAI, Gemini y ElevenLabs con texto o imagen de la orden;
    las claves se leen del entorno del servidor, no del navegador.
    """
    doc_dice(GEN_PT, "Tres funciones opcionales del prototipo envían datos a proveedores externos")
    doc_dice(GEN_PT, "OpenAI", "Gemini", "ElevenLabs", ventana=12)
    doc_dice(GEN_PT, "variables de entorno del servidor")
    doc_no_dice(GEN_PT, "el prototipo no utiliza servicios de terceros")
    destinos = {
        "ai/chat/route.ts": "https://api.openai.com/v1/chat/completions",
        "ai/escanear-orden/route.ts": "https://api.openai.com/v1/responses",
        "voice/chat/route.ts": "https://generativelanguage.googleapis.com/",
        "voice/tts/route.ts": "https://api.elevenlabs.io/",
    }
    for ruta, url in destinos.items():
        codigo = leer(FRONT / "app" / "api" / ruta)
        assert url in codigo, ruta
        assert "fetch(" in codigo and "JSON.stringify" in codigo, ruta
        assert re.search(r"process\.env\.(OPENAI|GEMINI|GOOGLE|ELEVENLABS)\w*", codigo), ruta
        assert not re.search(r"NEXT_PUBLIC_\w*(OPENAI|GEMINI|GOOGLE|ELEVENLABS)", codigo), ruta  # la clave no viaja al navegador


# ──────────────────────────────────────────────────────────────────────────────
# RNF-06 y seguridad
# ──────────────────────────────────────────────────────────────────────────────

def test_rnf06_las_provincias_se_administran_desde_el_sistema(api, api_como, db_session, admin):
    """
    DOC: «los catálogos de rubros, provincias, envases y máquinas se administran desde el propio sistema» (PT, RNF-06) (CÓDIGO).
    SISTEMA: existe el ABM /api/provincias (listar con sesión; crear, renombrar y borrar sólo el admin); no deja
    duplicados ni borrar una provincia en uso; y crear una razón social con una provincia nueva sigue sumándola.
    """
    doc_dice(GEN_PT, "rubros, provincias, envases y máquinas se administran desde el propio sistema")
    assert {"/api/provincias", "/api/provincias/{provincia_id}"} <= _rutas_de_la_app()
    _limpiar(db_session)
    try:
        nombre = f"{PREFIJO} Provincia ABM"
        r = api.post("/api/provincias", json={"nombre": nombre})
        assert r.status_code == 201, r.text
        pid = r.json()["id"]
        assert api.post("/api/provincias", json={"nombre": nombre.upper()}).status_code == 409
        assert pid in [p["id"] for p in api.get("/api/provincias").json()]

        r = api.put(f"/api/provincias/{pid}", json={"nombre": f"{nombre} renombrada"})
        assert r.status_code == 200 and r.json()["nombre"] == f"{nombre} renombrada"

        api_como("user")                                   # sin ser admin: lista, pero no administra
        assert api.get("/api/provincias").status_code == 200
        assert api.post("/api/provincias", json={"nombre": f"{PREFIJO} Intrusa"}).status_code == 403
        assert api.delete(f"/api/provincias/{pid}").status_code == 403
        api_como("admin", user_id=admin["id"], email=admin["email"])

        rs = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Razon Social",
                                                      "provincia": f"{nombre} renombrada"})
        assert rs.status_code == 201, rs.text
        r = api.delete(f"/api/provincias/{pid}")
        assert r.status_code == 409 and "en uso" in r.json()["detail"]

        auto = f"{PREFIJO} Provincia Nueva"
        antes = db_session.query(Provincia).count()
        rs2 = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Razon Social 2", "provincia": auto})
        assert rs2.status_code == 201, rs2.text
        db_session.expire_all()
        assert db_session.query(Provincia).count() == antes + 1
        assert db_session.query(RazonSocial).get(rs2.json()["id"]).provincia_id == \
            db_session.query(Provincia).filter(Provincia.nombre == auto).one().id

        db_session.query(RazonSocial).filter(RazonSocial.razon_social.like(f"{PREFIJO}%")).delete(synchronize_session=False)
        db_session.commit()
        assert api.delete(f"/api/provincias/{pid}").status_code == 200
        assert db_session.query(Provincia).filter(Provincia.id == pid).count() == 0
    finally:
        _limpiar(db_session)
    assert db_session.query(Provincia).filter(Provincia.nombre.like(f"{PREFIJO}%")).count() == 0


def test_seguridad_el_catalogo_tiene_diecisiete_vistas_y_trece_modulos(api):
    """
    DOC: «el catálogo comprende diecisiete vistas y trece módulos de acciones» (PT, seguridad) (DOCUMENTO).
    SISTEMA: core/rbac.py y /api/roles/catalogo traen 17 vistas y 13 módulos (las acciones, contadas desde la estructura).
    """
    doc_dice(GEN_PT, "diecisiete vistas y trece módulos de acciones")
    doc_no_dice(GEN_PT, "dieciséis vistas y doce módulos")
    assert (len(rbac.VISTAS), len(rbac.MODULOS)) == (17, 13)
    d = api.get("/api/roles/catalogo").json()
    assert (len(d["vistas"]), len(d["modulos"])) == (17, 13)
    assert len(rbac.ACCIONES_CLAVES) == sum(len(m["acciones"]) for m in d["modulos"])


def test_rnf02_el_sexto_intento_de_login_devuelve_429(api, db_session):
    """
    DOC: «los intentos de ingreso están limitados a cinco por minuto y por cuenta» (generar_pt.js:1006; RNF-02 :271).
    SISTEMA: 5 logins fallidos dan 401; el 6.º da 429 aun con la clave correcta, otra cuenta no se ve afectada y el freno vive en memoria.
    """
    doc_dice(GEN_PT, "cinco por minuto y por cuenta")
    doc_dice(GEN_PT, "intentos de acceso fallidos")
    doc_dice(GEN_PT, "reside en la memoria del proceso")
    assert (login_throttle.MAX_INTENTOS, login_throttle.VENTANA_SEG) == (5, 60.0)
    _limpiar(db_session)
    usuario = _usuario(api, "login")
    email, otro = usuario["email"], "audtesis-cu-otra-cuenta@test.local"
    try:
        for _ in range(5):
            r = api.post("/auth/login", json={"email": email, "password": "incorrecta"})
            assert r.status_code == 401 and r.json()["detail"] == "Credenciales incorrectas"
        r = api.post("/auth/login", json={"email": email, "password": "incorrecta"})
        assert r.status_code == 429
        assert r.json()["detail"].startswith("Demasiados intentos con esta cuenta")
        assert api.post("/auth/login", json={"email": email, "password": CLAVE_USUARIO}).status_code == 429
        assert api.post("/auth/login", json={"email": otro, "password": "x"}).status_code == 401
        assert isinstance(login_throttle._intentos, dict)   # estado del proceso, no de la base
    finally:
        login_throttle.limpiar(email)
        login_throttle.limpiar(otro)
        _limpiar(db_session)
    assert email not in login_throttle._intentos and otro not in login_throttle._intentos
    assert api.post("/auth/login", json={"email": email, "password": "x"}).status_code == 401  # ya no existe


def test_seguridad_el_token_dura_siete_dias(api, db_session):
    """
    DOC: «el testigo tiene una vigencia de siete días y transporta el correo del usuario, su rol y su fecha de vencimiento» (generar_pt.js:1004).
    SISTEMA: el default del código es 168 h, pero `.env.example` fija 24 h (y aquí rige 24); el token vence en las horas configuradas y lleva user_id, nombre y apellido.
    """
    doc_dice(GEN_PT, "vigencia de siete días")
    assert 'os.getenv("ACCESS_TOKEN_EXPIRE_HOURS", "168")' in leer(BACK / "core" / "config.py")
    assert "ACCESS_TOKEN_EXPIRE_HOURS=24" in leer(BACK / ".env.example")
    assert ACCESS_TOKEN_EXPIRE_HOURS == int(os.getenv("ACCESS_TOKEN_EXPIRE_HOURS", "168"))
    _limpiar(db_session)
    usuario = _usuario(api, "token")
    try:
        r = api.post("/auth/login", json={"email": usuario["email"], "password": CLAVE_USUARIO})
        assert r.status_code == 200, r.text
        payload = jwt.decode(r.json()["access_token"], SECRET_KEY, algorithms=[ALGORITHM])
        vence = datetime.fromtimestamp(payload["exp"], tz=timezone.utc)
        restante = vence - datetime.now(timezone.utc)
        esperado = timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
        assert esperado - timedelta(minutes=2) < restante <= esperado
        assert payload["sub"] == usuario["email"] and payload["role"] == "user"
        assert set(payload) == {"sub", "role", "exp", "user_id", "nombre", "apellido"}
    finally:
        login_throttle.limpiar(usuario["email"])
        _limpiar(db_session)


def test_seguridad_clave_minima_de_seis_caracteres(api, db_session):
    """
    DOC: «la exigencia de contraseña es de seis caracteres» (generar_pt.js:1057).
    SISTEMA: crear un usuario con 5 caracteres da 400 «al menos 6 caracteres» y no inserta la fila; con 6 se crea.
    """
    doc_dice(GEN_PT, "contraseña es de seis caracteres")
    _limpiar(db_session)
    email = "audtesis-cu-clave@test.local"
    try:
        r = api.post("/api/admin/usuarios", json={"email": email, "password": "abcde"})
        assert r.status_code == 400
        assert r.json()["detail"] == "La contraseña debe tener al menos 6 caracteres"
        assert db_session.query(User).filter(User.email == email).count() == 0

        r = api.post("/api/admin/usuarios", json={"email": email, "password": "abcdef"})
        assert r.status_code == 200, r.text
        assert db_session.query(User).filter(User.email == email).count() == 1
    finally:
        _limpiar(db_session)
