"""Integración: lo que la tesis promete del escaneo y el cierre (RF-07 a RF-10,
CU-02, CU-03, CU-04, CU-10), ejecutado contra el sistema."""
import json

import pytest

from models import (
    Cliente, Maquina, Notificacion, OrdenExtrusionBobina, OrdenTrabajo,
    PlanProduccion, User,
)

MARCA = "ESCANEO TESIS SA"
MAQ = [
    ("PYTEST-ET-EXT", "Extrusora Tesis", "extrusion"),
    ("PYTEST-ET-IMP", "Impresora Tesis", "impresion"),
    ("PYTEST-ET-TRO", "Troqueladora Tesis", "troquelado"),
    ("PYTEST-ET-AUTO", "Autoadhesiva Tesis", "impresion"),
]


def _limpiar(db):
    ids = [c.id for c in db.query(Cliente).filter(Cliente.marca == MARCA).all()]
    if ids:
        ot = [o.id for o in db.query(OrdenTrabajo).filter(OrdenTrabajo.cliente_id.in_(ids)).all()]
        if ot:
            db.query(Notificacion).filter(Notificacion.link.in_(
                [f"/ordenes?search={o.numero}" for o in
                 db.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(ot)).all()])
            ).delete(synchronize_session=False)
            db.query(PlanProduccion).filter(PlanProduccion.orden_trabajo_id.in_(ot)).delete(synchronize_session=False)
            db.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(ot)).delete(synchronize_session=False)
        db.query(Cliente).filter(Cliente.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def maq(db_session):
    codigos = [m[0] for m in MAQ]
    db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).delete(synchronize_session=False)
    db_session.commit()
    for c, n, t in MAQ:
        db_session.add(Maquina(
            codigo=c, nombre=n, tipo=t, activa=True,
            ficha_tipo="autoadhesiva" if c.endswith("AUTO") else None,
        ))
    db_session.commit()
    filas = db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).all()
    try:
        yield {m.codigo: m.id for m in filas}
    finally:
        ids = [m.id for m in filas]
        db_session.query(PlanProduccion).filter(PlanProduccion.maquina_id.in_(ids)).delete(synchronize_session=False)
        db_session.query(OrdenTrabajo).filter(OrdenTrabajo.impresion_maquina_id.in_(ids)).update(
            {"impresion_maquina_id": None}, synchronize_session=False)
        db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).delete(synchronize_session=False)
        db_session.commit()


@pytest.fixture()
def cliente_id(api, db_session):
    _limpiar(db_session)
    cid = api.post("/api/clientes", json={"marca": MARCA}).json()["id"]
    try:
        yield cid
    finally:
        _limpiar(db_session)


def _orden(api, cliente_id, **extra):
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def _scan(api, oid, etapa, **body):
    return api.post(f"/api/ordenes/{oid}/etapa", json={"etapa": etapa, **body})


@pytest.fixture()
def operario(db_session):
    email = "pytest-operario-et@test.local"
    db_session.query(User).filter(User.email == email).delete(synchronize_session=False)
    u = User(email=email, hashed_password="x", role="operario", is_active=True,
             nombre="Ope", apellido="Rario", etapa_asignada="impresion")
    db_session.add(u)
    db_session.commit()
    db_session.refresh(u)
    try:
        yield u
    finally:
        db_session.query(Notificacion).filter(Notificacion.user_id == u.id).delete(synchronize_session=False)
        db_session.query(User).filter(User.id == u.id).delete(synchronize_session=False)
        db_session.commit()


# ── RF-07/RF-09: máquina en las tres etapas ─────────────────────────────────

@pytest.mark.maquinas_catalogo
def test_con_maquinas_en_el_catalogo_extrusion_la_exige(api, cliente_id, maq):
    o = _orden(api, cliente_id)
    r = _scan(api, o["id"], "extrusion")
    assert r.status_code == 400 and "quina" in r.json()["detail"]
    r = _scan(api, o["id"], "extrusion", maquina_id=maq["PYTEST-ET-EXT"])
    assert r.status_code == 201, r.text
    assert r.json()["maquina"]["id"] == maq["PYTEST-ET-EXT"]


def test_sin_maquinas_del_tipo_la_maquina_es_opcional(api, cliente_id):
    """El conftest da de baja las de extrusión: la planta no se traba."""
    o = _orden(api, cliente_id)
    assert _scan(api, o["id"], "extrusion").status_code == 201


def test_la_maquina_tiene_que_ser_del_tipo_de_la_etapa(api, cliente_id, maq):
    o = _orden(api, cliente_id)
    r = _scan(api, o["id"], "extrusion", maquina_id=maq["PYTEST-ET-IMP"])
    assert r.status_code == 400


# ── RF-07/RF-08: bobinas y colores ──────────────────────────────────────────

def test_extrusion_guarda_las_bobinas_producidas(api, db_session, cliente_id):
    o = _orden(api, cliente_id)
    r = _scan(api, o["id"], "extrusion", bobinas=[
        {"kg_bob": 21.5, "metros": 800, "numero_lote": "B1"}, {"kg_bob": 20.0},
    ])
    assert r.status_code == 201, r.text
    filas = db_session.query(OrdenExtrusionBobina).filter_by(orden_id=o["id"]).all()
    assert sorted(float(f.kg_bob) for f in filas) == [20.0, 21.5]
    assert len(api.get(f"/api/ordenes/{o['id']}").json()["bobinas"]) == 2


def test_impresion_guarda_los_colores_empleados(api, cliente_id, hechas, maq):
    o = _orden(api, cliente_id)
    hechas(o["id"], "extrusion")
    r = _scan(api, o["id"], "impresion", maquina_id=maq["PYTEST-ET-IMP"],
              colores=["Cyan", " ", "Magenta"])
    assert r.status_code == 201, r.text
    assert api.get(f"/api/ordenes/{o['id']}").json()["impresion_colores"] == ["Cyan", "Magenta"]


# ── RF-10: el operario sólo registra su etapa ───────────────────────────────

def test_el_operario_con_etapa_asignada_no_registra_otra(api, cliente_id, operario):
    from main import app
    from core.security import verify_admin, verify_token
    o = _orden(api, cliente_id)
    app.dependency_overrides[verify_token] = lambda: {
        "email": operario.email, "role": "operario", "id": operario.id}
    app.dependency_overrides.pop(verify_admin, None)
    r = _scan(api, o["id"], "extrusion")
    assert r.status_code == 403
    assert "impresi" in r.json()["detail"]
    assert _scan(api, o["id"], "finalizado").status_code == 403


def test_el_operario_sin_etapa_asignada_registra_cualquiera(api, db_session, cliente_id, operario):
    from main import app
    from core.security import verify_admin, verify_token
    operario.etapa_asignada = None
    db_session.commit()
    o = _orden(api, cliente_id)
    app.dependency_overrides[verify_token] = lambda: {
        "email": operario.email, "role": "operario", "id": operario.id}
    app.dependency_overrides.pop(verify_admin, None)
    assert _scan(api, o["id"], "extrusion").status_code == 201


def test_el_admin_asigna_la_etapa_a_un_usuario(api, operario):
    r = api.put(f"/api/admin/usuarios/{operario.id}", json={"etapa_asignada": "troquelado"})
    assert r.status_code == 200, r.text
    assert r.json()["etapa_asignada"] == "troquelado"
    # Sin la clave no se toca; con vacío se quita.
    assert api.put(f"/api/admin/usuarios/{operario.id}", json={"nombre": "X"}).json()["etapa_asignada"] == "troquelado"
    assert api.put(f"/api/admin/usuarios/{operario.id}", json={"etapa_asignada": ""}).json()["etapa_asignada"] is None
    assert api.put(f"/api/admin/usuarios/{operario.id}", json={"etapa_asignada": "embalaje"}).status_code == 400


# ── CU-03: transición, orden completada, confirmación ───────────────────────

def test_no_se_salta_la_etapa_previa(api, cliente_id):
    o = _orden(api, cliente_id)
    r = _scan(api, o["id"], "troquelado")
    assert r.status_code == 409
    assert r.json()["codigo"] == "etapa_previa_pendiente"
    assert "extrusión" in r.json()["detail"]


def test_una_orden_sin_impresion_no_la_exige(api, cliente_id, hechas):
    o = _orden(api, cliente_id)   # sin datos de impresión
    hechas(o["id"], "extrusion")
    assert _scan(api, o["id"], "troquelado").status_code == 201


def test_una_orden_con_impresion_la_exige(api, cliente_id, hechas):
    o = _orden(api, cliente_id, impresion_frente="Logo")
    hechas(o["id"], "extrusion")
    r = _scan(api, o["id"], "troquelado")
    assert r.status_code == 409 and "impresión" in r.json()["detail"]


def test_la_autoadhesiva_no_exige_extrusion(api, cliente_id, maq):
    o = _orden(api, cliente_id, impresion_maquina="Autoadhesiva Tesis", impresion_frente="x")
    r = _scan(api, o["id"], "impresion", maquina_id=maq["PYTEST-ET-AUTO"])
    assert r.status_code == 201, r.text


def test_la_orden_dice_que_etapas_le_corresponden(api, cliente_id, maq):
    """La pantalla del QR avisa lo que falta con la misma regla del escaneo."""
    aplica = lambda o: api.get(f"/api/ordenes/{o['id']}").json()["etapas_aplicables"]
    assert aplica(_orden(api, cliente_id)) == ["extrusion", "troquelado"]
    assert aplica(_orden(api, cliente_id, impresion_colores=["Rojo"])) == ["extrusion", "impresion", "troquelado"]
    assert aplica(_orden(api, cliente_id, impresion_maquina="Autoadhesiva Tesis")) == ["impresion", "troquelado"]


def test_la_fecha_de_la_ficha_cuenta_como_hecha(api, cliente_id):
    o = _orden(api, cliente_id, fecha_extrusion="2026-01-10")
    assert _scan(api, o["id"], "troquelado").status_code == 201


def test_pisar_una_etapa_pide_confirmacion(api, db_session, cliente_id):
    o = _orden(api, cliente_id)
    assert _scan(api, o["id"], "extrusion", operario="Juan").status_code == 201
    r = _scan(api, o["id"], "extrusion")
    assert r.status_code == 409
    j = r.json()
    assert j["codigo"] == "requiere_confirmacion"
    assert j["registro_anterior"]["operario"] == "Juan"
    assert _scan(api, o["id"], "extrusion", confirmar=True).status_code == 201
    assert db_session.query(PlanProduccion).filter_by(orden_trabajo_id=o["id"]).count() == 2


# ── CU-04: el cierre ────────────────────────────────────────────────────────

def test_no_se_cierra_con_etapas_sin_registrar(api, cliente_id):
    o = _orden(api, cliente_id)
    r = _scan(api, o["id"], "finalizado")
    assert r.status_code == 409
    assert r.json()["codigo"] == "etapas_faltantes"
    assert r.json()["faltantes"] == ["extrusion", "troquelado"]


def test_la_cantidad_producida_se_controla(api, db_session, cliente_id):
    o = _orden(api, cliente_id, cantidad=1000, fecha_extrusion="2026-01-10", fecha_troquelado="2026-01-11")
    r = _scan(api, o["id"], "finalizado")
    assert r.status_code == 409 and r.json()["codigo"] == "falta_cantidad_producida"
    r = _scan(api, o["id"], "finalizado", cantidad_producida=900)
    assert r.status_code == 409 and r.json()["codigo"] == "diferencia_cantidad"
    r = _scan(api, o["id"], "finalizado", cantidad_producida=900, diferencia_constancia="Merma de arranque")
    assert r.status_code == 201, r.text
    d = api.get(f"/api/ordenes/{o['id']}").json()
    assert d["cantidad_producida"] == 900 and d["diferencia_constancia"] == "Merma de arranque"


def test_cantidad_coincidente_cierra_sin_constancia(api, cliente_id):
    o = _orden(api, cliente_id, cantidad=1000, fecha_extrusion="2026-01-10", fecha_troquelado="2026-01-11")
    assert _scan(api, o["id"], "finalizado", cantidad_producida=1000).status_code == 201


def test_devolver_una_etapa_al_operario(api, db_session, cliente_id, operario, admin):
    from main import app
    from core.security import verify_token
    o = _orden(api, cliente_id, responsable_id=admin["id"])
    # El operario (con su etapa libre) registra extrusión.
    operario.etapa_asignada = None
    db_session.commit()
    admin_tok = app.dependency_overrides[verify_token]
    app.dependency_overrides[verify_token] = lambda: {"email": operario.email, "role": "operario", "id": operario.id}
    assert _scan(api, o["id"], "extrusion").status_code == 201
    app.dependency_overrides[verify_token] = admin_tok

    api.post(f"/api/ordenes/{o['id']}/verificar")
    r = api.post(f"/api/ordenes/{o['id']}/devolver", json={"etapa": "extrusion", "motivo": "Falta el ancho"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["devuelta_etapa"] == "extrusion" and d["verificado_en"] is None
    n = db_session.query(Notificacion).filter_by(user_id=operario.id, tipo="etapa_devuelta").all()
    assert len(n) == 1 and "Falta el ancho" in n[0].mensaje
    # Registrarla de nuevo limpia la marca.
    assert _scan(api, o["id"], "extrusion", confirmar=True).status_code == 201
    assert api.get(f"/api/ordenes/{o['id']}").json()["devuelta_etapa"] is None


def test_no_se_devuelve_una_etapa_sin_registrar(api, cliente_id):
    o = _orden(api, cliente_id)
    r = api.post(f"/api/ordenes/{o['id']}/devolver", json={"etapa": "extrusion", "motivo": "x"})
    assert r.status_code == 409


# ── Notificaciones ──────────────────────────────────────────────────────────

def _notifs(db, user_id, tipo):
    db.expire_all()
    return db.query(Notificacion).filter_by(user_id=user_id, tipo=tipo).all()


@pytest.fixture()
def responsable(db_session):
    email = "pytest-resp-et@test.local"
    db_session.query(User).filter(User.email == email).delete(synchronize_session=False)
    u = User(email=email, hashed_password="x", role="user", is_active=True, nombre="Resp", apellido="Onsable")
    db_session.add(u)
    db_session.commit()
    db_session.refresh(u)
    try:
        yield u
    finally:
        db_session.query(Notificacion).filter(Notificacion.user_id == u.id).delete(synchronize_session=False)
        db_session.query(User).filter(User.id == u.id).delete(synchronize_session=False)
        db_session.commit()


def test_notifica_al_responsable_alta_etapa_y_rehacer(api, db_session, cliente_id, responsable):
    o = _orden(api, cliente_id, responsable_id=responsable.id)
    assert len(_notifs(db_session, responsable.id, "orden_creada")) == 1
    assert _scan(api, o["id"], "extrusion").status_code == 201
    assert len(_notifs(db_session, responsable.id, "etapa_registrada")) == 1
    assert api.post(f"/api/ordenes/{o['id']}/rehacer", json={"motivo": "Mal color"}).status_code == 201
    assert len(_notifs(db_session, responsable.id, "orden_rehacer")) == 1
    db_session.query(OrdenTrabajo).filter(OrdenTrabajo.rehace_a_id == o["id"]).delete(synchronize_session=False)
    db_session.commit()


def test_sin_responsable_avisa_a_los_admins_menos_al_actor(api, db_session, cliente_id, admin):
    otro = User(email="pytest-admin2-et@test.local", hashed_password="x", role="admin", is_active=True)
    db_session.add(otro)
    db_session.commit()
    try:
        _orden(api, cliente_id)
        assert len(_notifs(db_session, otro.id, "orden_creada")) == 1
        assert _notifs(db_session, admin["id"], "orden_creada") == []   # el actor no se avisa a sí mismo
    finally:
        db_session.query(Notificacion).filter(Notificacion.user_id == otro.id).delete(synchronize_session=False)
        db_session.query(User).filter(User.id == otro.id).delete(synchronize_session=False)
        db_session.commit()


def test_el_responsable_que_actua_no_se_avisa_a_si_mismo(api, db_session, cliente_id, admin):
    _orden(api, cliente_id, responsable_id=admin["id"])
    assert _notifs(db_session, admin["id"], "orden_creada") == []


# ── CU-10: el operario registra el rehacer ──────────────────────────────────

def test_el_operario_puede_rehacer_pero_no_crear(api, cliente_id, operario):
    from main import app
    from core.security import verify_admin, verify_token
    o = _orden(api, cliente_id)
    app.dependency_overrides[verify_token] = lambda: {"email": operario.email, "role": "operario", "id": operario.id}
    app.dependency_overrides.pop(verify_admin, None)
    assert api.post("/api/ordenes", json={"cliente_id": cliente_id}).status_code == 403
    r = api.post(f"/api/ordenes/{o['id']}/rehacer", json={"motivo": "Salió mal"})
    assert r.status_code == 201, r.text
