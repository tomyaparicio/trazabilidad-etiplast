"""Integración: qué vistas del Panel de control ve cada rol.

El panel tiene tres (Producción, Administrativo y Comercial) y se eligen por rol
en /admin/roles. El servidor manda sólo los datos de las que el rol ve: si no, la
facturación viajaría igual y alcanzaría con mirar la respuesta.
"""
import pytest
from sqlalchemy import text

from core import rbac
from core.security import verify_token
from migrations.migrate import MIGRATIONS_VISTAS_PANEL
from models import Role

CLAVE = "pytest-vistas-panel"
DE_PRODUCCION = {"ordenes_activas", "ordenes_por_estado", "ordenes_recientes"}
DE_COMERCIAL = {"total_clientes", "total_razones_sociales", "total_productos",
                "marcas_sin_rs", "marcas_con_productos", "rubros", "provincias"}


@pytest.fixture()
def con(api, db_session):
    """`con(vistas, acciones)`: las llamadas que siguen las hace alguien con ese rol."""
    from main import app

    def _borrar():
        db_session.rollback()
        db_session.query(Role).filter(Role.clave == CLAVE).delete(synchronize_session=False)
        db_session.commit()

    def _con(vistas, acciones=()):
        _borrar()
        db_session.add(Role(clave=CLAVE, nombre="Prueba", vistas=list(vistas), acciones=list(acciones), protegido=False))
        db_session.commit()
        app.dependency_overrides[verify_token] = lambda: {"email": "x@test.local", "role": CLAVE, "id": 0}
        return api

    yield _con
    _borrar()


def _stats(api):
    r = api.get("/api/dashboard/stats")
    assert r.status_code == 200, r.text
    return r.json()


def test_el_catalogo_dice_que_las_tres_son_del_panel(api):
    vistas = api.get("/api/roles/catalogo").json()["vistas"]
    assert [v["nombre"] for v in vistas if v.get("de") == "panel"] == ["Producción", "Administrativo", "Comercial"]
    assert "de" not in next(v for v in vistas if v["clave"] == "panel")


def test_el_admin_ve_las_tres(api):
    d = _stats(api)
    assert DE_PRODUCCION | DE_COMERCIAL <= set(d) and d["finanzas"]
    assert {"panel_produccion", "panel_administrativo", "panel_comercial"} <= set(api.get("/api/roles/mias").json()["vistas"])


@pytest.mark.parametrize("vista, trae", [
    ("panel_produccion", DE_PRODUCCION),
    ("panel_comercial", DE_COMERCIAL),
    ("panel_administrativo", {"finanzas"}),
])
def test_cada_vista_trae_solo_lo_suyo(con, vista, trae):
    d = _stats(con(["panel", vista]))
    assert {k for k, v in d.items() if v is not None} == trae


def test_sin_ninguna_no_viaja_nada(con):
    assert _stats(con(["panel"], ["facturas:ver"])) == {}


def test_apagar_el_panel_apaga_sus_vistas(con):
    api = con(["panel_administrativo", "panel_comercial"])
    assert _stats(api) == {}
    assert api.get("/api/dashboard/finanzas").status_code == 403


def test_las_finanzas_por_periodo_piden_la_vista_administrativo(con):
    assert con(["panel", "panel_produccion"], ["facturas:ver"]).get("/api/dashboard/finanzas").status_code == 403
    assert con(["panel", "panel_administrativo"]).get("/api/dashboard/finanzas").status_code == 200


def test_al_guardar_un_rol_no_quedan_vistas_sueltas(api, db_session):
    r = api.post("/api/admin/roles", json={"nombre": CLAVE, "vistas": ["ordenes", "panel_administrativo"], "acciones": []})
    assert r.status_code == 201, r.text
    ruta = f"/api/admin/roles/{r.json()['id']}"
    try:
        assert r.json()["vistas"] == ["ordenes"]
        r = api.put(ruta, json={"nombre": CLAVE, "vistas": ["panel", "panel_comercial"], "acciones": []})
        assert r.json()["vistas"] == ["panel", "panel_comercial"]
    finally:
        assert api.delete(ruta).status_code == 204


@pytest.mark.parametrize("vistas, acciones, quedan", [
    # Igual que hasta ahora: Producción y Comercial para quien entra al panel…
    (["panel", "ordenes"], ["ordenes:ver"], {"panel", "ordenes", "panel_produccion", "panel_comercial"}),
    # …y Administrativo para quien además podía ver las facturas.
    (["panel"], ["facturas:ver"], {"panel", "panel_produccion", "panel_comercial", "panel_administrativo"}),
    (["stock"], ["facturas:ver"], {"stock"}),
])
def test_la_migracion_deja_a_cada_rol_viendo_lo_mismo(con, db_session, vistas, acciones, quedan):
    con(vistas, acciones)
    for _ in range(2):  # correrla dos veces no cambia nada
        for _nombre, sql in MIGRATIONS_VISTAS_PANEL:
            db_session.execute(text(sql))
        db_session.commit()
    db_session.expire_all()
    guardadas = db_session.query(Role).filter(Role.clave == CLAVE).one().vistas
    assert set(guardadas) == quedan and len(guardadas) == len(quedan)


def test_los_roles_de_fabrica_ven_lo_mismo_que_antes():
    por_clave = {r["clave"]: set(r["vistas"]) for r in rbac.ROLES_DEFAULT}
    for clave in ("user", "operario"):
        assert {"panel_produccion", "panel_comercial"} <= por_clave[clave]
        assert "panel_administrativo" not in por_clave[clave]
