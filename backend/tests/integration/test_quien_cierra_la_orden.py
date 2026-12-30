"""Integración: cierra el responsable de la orden o un administrador (CU-04).

La regla vale para los tres caminos que dejan una orden en `completada`: el
escaneo de `finalizado`, el alta y la edición del estado.
"""
from datetime import date, datetime, timezone

import pytest

from models import Cliente, OrdenTrabajo, PlanProduccion, Role, User

MARCA = "CIERRE-ADMIN TEST SA"
CORREO = "pytest-no-admin@test.local"
ROL_PROTEGIDO = "pytest-protegido"


def _limpiar(db):
    db.rollback()
    ids = [c.id for c in db.query(Cliente).filter(Cliente.marca == MARCA)]
    ots = [o.id for o in db.query(OrdenTrabajo).filter(OrdenTrabajo.cliente_id.in_(ids))]
    db.query(PlanProduccion).filter(PlanProduccion.orden_trabajo_id.in_(ots)).delete(synchronize_session=False)
    db.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(ots)).delete(synchronize_session=False)
    db.query(Cliente).filter(Cliente.id.in_(ids)).delete(synchronize_session=False)
    db.query(User).filter(User.email == CORREO).delete(synchronize_session=False)
    db.query(Role).filter(Role.clave == ROL_PROTEGIDO).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def cliente_id(api, db_session):
    _limpiar(db_session)
    r = api.post("/api/clientes", json={"marca": MARCA})
    assert r.status_code == 201, r.text
    yield r.json()["id"]
    _limpiar(db_session)


@pytest.fixture()
def orden(api, cliente_id):
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id, "estado": "en_proceso"})
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture()
def como(api, db_session, cliente_id):
    """`como("operario")`: las llamadas que siguen las hace alguien con ese rol."""
    from core.security import verify_token
    from main import app

    antes = app.dependency_overrides[verify_token]

    def _como(rol):
        u = User(email=CORREO, hashed_password="x", role=rol, is_active=True, nombre="Pepe", apellido="Prueba")
        db_session.add(u)
        db_session.commit()
        quien = {"email": CORREO, "role": rol, "id": u.id}
        app.dependency_overrides[verify_token] = lambda: quien
        return api

    yield _como
    app.dependency_overrides[verify_token] = antes


def _estado(db, orden_id):
    db.expire_all()
    return db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).one().estado


@pytest.mark.parametrize("rol", ["operario", "user"])
def test_quien_no_es_admin_no_puede_finalizar(como, db_session, orden, rol):
    r = como(rol).post(f"/api/ordenes/{orden['id']}/etapa", json={"etapa": "finalizado"})
    assert r.status_code == 403, r.text
    assert "administrador" in r.json()["detail"]
    assert _estado(db_session, orden["id"]) == "en_proceso"


def _con_todo_registrado(db, orden_id, responsable_id=None):
    """Las tres etapas hechas y verificadas: lo único que falta es cerrarla."""
    o = db.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).one()
    o.fecha_extrusion = o.fecha_impresion = o.fecha_troquelado = date(2026, 12, 29)
    o.verificado_en = datetime.now(timezone.utc)
    o.responsable_id = responsable_id
    db.commit()


def _ficha(cliente, orden_id):
    return cliente.get(f"/api/ordenes/{orden_id}").json()


def test_el_responsable_de_la_orden_la_cierra_sin_ser_admin(como, db_session, orden):
    api = como("user")
    yo = db_session.query(User).filter(User.email == CORREO).one().id
    _con_todo_registrado(db_session, orden["id"], responsable_id=yo)
    assert _ficha(api, orden["id"])["puede_cerrar"] is True
    r = api.post(f"/api/ordenes/{orden['id']}/etapa", json={"etapa": "finalizado"})
    assert r.status_code == 201, r.text
    assert _estado(db_session, orden["id"]) == "completada"


def test_el_responsable_de_otra_orden_no(como, admin, db_session, orden):
    api = como("user")
    _con_todo_registrado(db_session, orden["id"], responsable_id=admin["id"])
    assert _ficha(api, orden["id"])["puede_cerrar"] is False
    r = api.post(f"/api/ordenes/{orden['id']}/etapa", json={"etapa": "finalizado"})
    assert r.status_code == 403, r.text


def test_tampoco_la_cierra_editando_el_estado(como, db_session, orden):
    r = como("user").put(f"/api/ordenes/{orden['id']}", json={"estado": "completada"})
    assert r.status_code == 403, r.text
    assert _estado(db_session, orden["id"]) == "en_proceso"


def test_ni_creandola_ya_cerrada(como, cliente_id):
    r = como("user").post("/api/ordenes", json={"cliente_id": cliente_id, "estado": "completada"})
    assert r.status_code == 403, r.text


def test_corregir_un_dato_de_una_orden_cerrada_no_es_cerrarla(api, como, db_session, orden):
    """El formulario siempre manda el estado actual: no puede trabar la edición."""
    _con_todo_registrado(db_session, orden["id"])
    assert api.post(f"/api/ordenes/{orden['id']}/etapa", json={"etapa": "finalizado"}).status_code == 201
    r = como("user").put(f"/api/ordenes/{orden['id']}", json={"estado": "completada", "observaciones": "retiran el lunes"})
    assert r.status_code == 200, r.text
    assert r.json()["observaciones"] == "retiran el lunes"


def test_el_admin_la_cierra(api, db_session, orden):
    _con_todo_registrado(db_session, orden["id"])
    r = api.post(f"/api/ordenes/{orden['id']}/etapa", json={"etapa": "finalizado"})
    assert r.status_code == 201, r.text
    assert _estado(db_session, orden["id"]) == "completada"


def test_un_rol_protegido_tambien_es_admin(como, db_session, orden):
    _con_todo_registrado(db_session, orden["id"])
    db_session.add(Role(clave=ROL_PROTEGIDO, nombre="Protegido", protegido=True, vistas=[], acciones=[]))
    db_session.commit()
    r = como(ROL_PROTEGIDO).post(f"/api/ordenes/{orden['id']}/etapa", json={"etapa": "finalizado"})
    assert r.status_code == 201, r.text


def test_la_fecha_comprometida_se_guarda_y_se_puede_sacar(api, cliente_id):
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id, "fecha": "2026-12-30", "fecha_comprometida": "2027-01-15"})
    assert r.status_code == 201, r.text
    ficha = api.get(f"/api/ordenes/{r.json()['id']}").json()
    assert ficha["fecha_comprometida"] == "2027-01-15"
    r = api.put(f"/api/ordenes/{ficha['id']}", json={"fecha_comprometida": ""})
    assert r.status_code == 200, r.text
    assert r.json()["fecha_comprometida"] is None
