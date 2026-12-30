"""Integración: permisos uniformes (razones sociales, roles), CUIT repetido y provincias.

Lo que promete la tesis:
- RF-01 / CU-01: avisar si la razón social O EL CUIT ya existe.
- Los permisos se aplican igual en todos los módulos (alta/edición de razones
  sociales exigen lo mismo que clientes).
- RNF-06: las provincias se administran desde el sistema.
- CU-06/CU-07: la gestión de roles exige `roles:editar`, no ser admin.
"""
import uuid

import pytest

from models import Provincia, RazonSocial, Role

PREFIJO = "PYTEST PERM"


@pytest.fixture()
def api_como(api):
    """Mismo TestClient pero autenticado con el rol pedido (verify_admin real)."""
    from main import app
    from core.security import verify_admin, verify_token

    def _como(role: str):
        usuario = {"email": f"pytest-{role}@test.local", "role": role, "id": None}
        app.dependency_overrides[verify_token] = lambda: usuario
        app.dependency_overrides.pop(verify_admin, None)
        return api

    return _como


@pytest.fixture()
def rol_temporal(db_session):
    """Crea roles de prueba y los borra al final."""
    creados = []

    def _crear(acciones, vistas=()):
        clave = f"pt_{uuid.uuid4().hex[:8]}"
        db_session.add(Role(clave=clave, nombre=clave, vistas=list(vistas), acciones=list(acciones), protegido=False))
        db_session.commit()
        creados.append(clave)
        return clave

    yield _crear
    db_session.rollback()
    db_session.query(Role).filter(Role.clave.in_(creados)).delete(synchronize_session=False)
    db_session.commit()


@pytest.fixture()
def limpiar_rs(db_session):
    yield
    db_session.rollback()
    db_session.query(RazonSocial).filter(RazonSocial.razon_social.like(f"{PREFIJO}%")).delete(synchronize_session=False)
    db_session.commit()


@pytest.fixture()
def limpiar_provincias(db_session):
    yield
    db_session.rollback()
    db_session.query(Provincia).filter(Provincia.nombre.like(f"{PREFIJO}%")).delete(synchronize_session=False)
    db_session.commit()


# ── Razones sociales: los permisos de clientes ────────────────────────────────

def test_operario_no_puede_crear_razon_social(api_como, limpiar_rs):
    r = api_como("operario").post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Op SA"})
    assert r.status_code == 403, r.text


def test_operario_no_puede_editar_razon_social(api, api_como, limpiar_rs):
    creada = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Ed SA"}).json()
    r = api_como("operario").put(f"/api/razones-sociales/{creada['id']}", json={"cuit": "20-1-1"})
    assert r.status_code == 403, r.text


def test_rol_con_permisos_de_clientes_si_puede(api_como, rol_temporal, limpiar_rs):
    rol = rol_temporal(["clientes:crear", "clientes:editar"])
    cli = api_como(rol)
    creada = cli.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Ok SA"})
    assert creada.status_code == 201, creada.text
    r = cli.put(f"/api/razones-sociales/{creada.json()['id']}", json={"telefono": "123"})
    assert r.status_code == 200, r.text


def test_rol_sin_editar_puede_crear_pero_no_editar(api_como, rol_temporal, limpiar_rs):
    rol = rol_temporal(["clientes:crear"])
    cli = api_como(rol)
    creada = cli.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Mix SA"})
    assert creada.status_code == 201, creada.text
    assert cli.put(f"/api/razones-sociales/{creada.json()['id']}", json={"telefono": "1"}).status_code == 403


def test_admin_crea_y_edita_razon_social(api, limpiar_rs):
    creada = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Adm SA"})
    assert creada.status_code == 201, creada.text
    assert api.put(f"/api/razones-sociales/{creada.json()['id']}", json={"telefono": "1"}).status_code == 200


# ── CUIT repetido ─────────────────────────────────────────────────────────────

def test_alta_con_cuit_ya_cargado_avisa_aunque_el_nombre_sea_otro(api, limpiar_rs):
    api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Uno SA", "cuit": "30-71234567-8"})
    r = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Totalmente Distinta", "cuit": "30712345678"})
    assert r.status_code == 409, r.text
    assert "CUIT" in r.json()["detail"]


def test_cuit_se_compara_sin_guiones_ni_espacios(api, limpiar_rs):
    api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Dos SA", "cuit": "30 71234567 8"})
    r = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Otra Dos", "cuit": "30-71234567-8"})
    assert r.status_code == 409


def test_alta_con_cuit_repetido_se_puede_confirmar(api, limpiar_rs):
    api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Tres SA", "cuit": "30-71234567-8"})
    r = api.post("/api/razones-sociales", json={
        "razon_social": f"{PREFIJO} Cuatro", "cuit": "30-71234567-8", "crear_igual": True})
    assert r.status_code == 201, r.text


def test_cuit_vacio_no_cuenta_como_repetido(api, limpiar_rs):
    api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Cinco SA", "cuit": ""})
    r = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Seis SA", "cuit": ""})
    assert r.status_code == 201, r.text
    r = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Siete SA", "cuit": "--"})
    assert r.status_code == 201, r.text


def test_similares_devuelve_la_del_mismo_cuit_marcada(api, limpiar_rs):
    creada = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Ocho SA", "cuit": "30-71234567-8"}).json()
    r = api.get("/api/razones-sociales/similares", params={"nombre": "zzz nada que ver", "cuit": "30712345678"})
    assert r.status_code == 200, r.text
    ids = [x["id"] for x in r.json()]
    assert creada["id"] in ids
    assert next(x for x in r.json() if x["id"] == creada["id"])["coincide_cuit"] is True


def test_similares_por_nombre_no_marca_cuit(api, limpiar_rs):
    creada = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Nueve SA", "cuit": "30-71234567-8"}).json()
    r = api.get("/api/razones-sociales/similares", params={"nombre": f"{PREFIJO} Nueve"})
    fila = next(x for x in r.json() if x["id"] == creada["id"])
    assert fila["coincide_cuit"] is False


def test_similares_sin_nombre_ni_cuit_es_vacio(api):
    assert api.get("/api/razones-sociales/similares").json() == []


# ── Provincias ────────────────────────────────────────────────────────────────

def test_provincias_lista_cualquiera_con_sesion(api_como):
    r = api_como("operario").get("/api/provincias")
    assert r.status_code == 200
    assert isinstance(r.json(), list)


def test_provincias_operario_no_escribe(api_como, limpiar_provincias):
    cli = api_como("operario")
    assert cli.post("/api/provincias", json={"nombre": f"{PREFIJO} X"}).status_code == 403
    assert cli.put("/api/provincias/1", json={"nombre": f"{PREFIJO} X"}).status_code == 403
    assert cli.delete("/api/provincias/1").status_code == 403


def test_provincias_abm_admin(api, limpiar_provincias):
    r = api.post("/api/provincias", json={"nombre": f"{PREFIJO} Tierra"})
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    assert api.post("/api/provincias", json={"nombre": f"{PREFIJO.lower()} tierra"}).status_code == 409
    assert api.post("/api/provincias", json={"nombre": "  "}).status_code == 400
    r = api.put(f"/api/provincias/{pid}", json={"nombre": f"{PREFIJO} Tierra 2"})
    assert r.status_code == 200 and r.json()["nombre"] == f"{PREFIJO} Tierra 2"
    assert any(p["id"] == pid for p in api.get("/api/provincias").json())
    assert api.delete(f"/api/provincias/{pid}").status_code == 200
    assert api.delete(f"/api/provincias/{pid}").status_code == 404
    assert api.put(f"/api/provincias/{pid}", json={"nombre": "x"}).status_code == 404


def test_provincia_en_uso_no_se_borra(api, limpiar_rs, limpiar_provincias):
    nombre = f"{PREFIJO} Usada"
    rs = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Con Prov", "provincia": nombre}).json()
    prov = next(p for p in api.get("/api/provincias").json() if p["nombre"] == nombre)  # se crea sola
    assert prov["cantidad_usos"] == 1
    r = api.delete(f"/api/provincias/{prov['id']}")
    assert r.status_code == 409, r.text
    # al liberarla, se puede
    api.delete(f"/api/razones-sociales/{rs['id']}?confirmado=true")
    api.put(f"/api/razones-sociales/{rs['id']}", json={"provincia": ""})


# ── Roles: roles:editar, no ser admin ─────────────────────────────────────────

def test_rol_con_roles_editar_gestiona_roles(api_como, rol_temporal):
    gestor = rol_temporal(["roles:ver", "roles:crear", "roles:editar", "roles:borrar"])
    cli = api_como(gestor)
    assert cli.get("/api/admin/roles").status_code == 200
    r = cli.post("/api/admin/roles", json={"nombre": f"{PREFIJO} rol", "vistas": ["panel"], "acciones": []})
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert cli.put(f"/api/admin/roles/{rid}", json={"nombre": f"{PREFIJO} rol2", "vistas": [], "acciones": []}).status_code == 200
    assert cli.delete(f"/api/admin/roles/{rid}").status_code == 204


def test_rol_sin_roles_editar_no_toca_roles(api_como, rol_temporal):
    sin = rol_temporal(["clientes:ver"])
    cli = api_como(sin)
    assert cli.get("/api/admin/roles").status_code == 403
    assert cli.post("/api/admin/roles", json={"nombre": "x", "vistas": [], "acciones": []}).status_code == 403
    assert cli.put("/api/admin/roles/1", json={"nombre": "x", "vistas": [], "acciones": []}).status_code == 403
    assert cli.delete("/api/admin/roles/1").status_code == 403


def test_solo_editar_no_alcanza_para_crear(api_como, rol_temporal):
    solo = rol_temporal(["roles:editar"])
    assert api_como(solo).post("/api/admin/roles", json={"nombre": "y", "vistas": [], "acciones": []}).status_code == 403
