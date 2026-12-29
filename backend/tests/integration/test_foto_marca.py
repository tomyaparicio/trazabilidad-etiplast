"""Integración: la foto de perfil de cada marca (`clientes`).

La sube quien puede editar clientes, vive en Cloudflare R2 igual que las fotos de
las etiquetas, y la base guarda sólo la clave. Cada marca tiene UNA: subir otra la
reemplaza.

R2 se cambia por un almacén en memoria: se prueba lo que hace el ERP, no la red.
"""
import pytest

from models import AuditLog, Cliente, Role
from models.borrado import CON_BORRADOS
from services import fotos

MARCA = "PYTEST FOTO DE MARCA SA"

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 200
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
PDF = b"%PDF-1.7\n%logo\n" + b"\x00" * 200


class AlmacenEnMemoria:
    def __init__(self):
        self.objetos: dict[str, tuple[bytes, str]] = {}
        self.falla_subida = False

    def subir(self, clave, datos, tipo):
        if self.falla_subida:
            raise RuntimeError("R2 no responde")
        self.objetos[clave] = (datos, tipo)

    def url_temporal(self, clave):
        return f"https://r2.test/{clave}?firma=ok"

    def borrar(self, clave):
        self.objetos.pop(clave, None)


def _limpiar(db):
    db.query(Cliente).execution_options(**CON_BORRADOS).filter(
        Cliente.marca == MARCA
    ).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def almacen(api):
    from main import app
    a = AlmacenEnMemoria()
    app.dependency_overrides[fotos.get_almacen] = lambda: a
    return a


@pytest.fixture()
def marca(api, db_session):
    _limpiar(db_session)
    r = api.post("/api/clientes", json={"marca": MARCA})
    assert r.status_code == 201, r.text
    try:
        yield r.json()["id"]
    finally:
        _limpiar(db_session)


def _subir(api, cid, datos=JPEG, tipo="image/jpeg"):
    return api.put(f"/api/clientes/{cid}/foto", content=datos, headers={"Content-Type": tipo})


def _clave(db, cid):
    db.expire_all()
    return db.get(Cliente, cid).foto_clave


# ─── Subir y ver ─────────────────────────────────────────────────────────────

def test_subir_la_foto_la_guarda_y_la_devuelve_con_url(api, almacen, marca, db_session):
    r = _subir(api, marca)
    assert r.status_code == 200, r.text

    clave = _clave(db_session, marca)
    assert clave.startswith(f"marcas/{marca}/") and clave.endswith(".jpg")
    assert almacen.objetos == {clave: (JPEG, "image/jpeg")}
    assert r.json() == {"foto_url": f"https://r2.test/{clave}?firma=ok"}


def test_la_foto_sale_en_la_ficha_en_el_listado_y_al_guardar_cambios(api, almacen, marca):
    url = _subir(api, marca).json()["foto_url"]

    assert api.get(f"/api/clientes/{marca}").json()["foto_url"] == url
    lista = api.get("/api/clientes", params={"search": MARCA}).json()["data"]
    assert [c["foto_url"] for c in lista if c["id"] == marca] == [url]
    # Guardar la ficha no puede hacer desaparecer la foto de la pantalla.
    r = api.put(f"/api/clientes/{marca}", json={"observaciones": "Contacto: compras"})
    assert r.status_code == 200, r.text
    assert r.json()["foto_url"] == url


def test_una_marca_sin_foto_devuelve_null(api, almacen, marca):
    assert api.get(f"/api/clientes/{marca}").json()["foto_url"] is None


def test_la_clave_de_r2_no_sale_en_la_respuesta(api, almacen, marca):
    _subir(api, marca)
    assert "foto_clave" not in api.get(f"/api/clientes/{marca}").json()


# ─── Reemplazar ──────────────────────────────────────────────────────────────

def test_subir_otra_reemplaza_la_anterior_y_no_deja_basura(api, almacen, marca, db_session):
    _subir(api, marca)
    primera = _clave(db_session, marca)
    assert _subir(api, marca, PNG, "image/png").status_code == 200

    segunda = _clave(db_session, marca)
    assert segunda != primera and segunda.endswith(".png")
    assert list(almacen.objetos) == [segunda]


def test_si_r2_falla_queda_la_foto_que_estaba(api, almacen, marca, db_session):
    _subir(api, marca)
    antes = _clave(db_session, marca)
    almacen.falla_subida = True

    r = _subir(api, marca, PNG, "image/png")
    assert r.status_code == 502
    assert _clave(db_session, marca) == antes
    assert list(almacen.objetos) == [antes]


# ─── Lo que no entra ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("datos, tipo, estado", [
    (PDF, "application/pdf", 415),                     # un PDF no sirve de foto de perfil
    (b"<svg onload=alert(1)>", "image/jpeg", 415),     # lo que dice el navegador no alcanza
    (b"", "image/jpeg", 400),
    (JPEG + b"\x00" * fotos.MAX_BYTES, "image/jpeg", 413),
], ids=["pdf", "svg-disfrazado", "vacio", "mas-de-4-mb"])
def test_archivos_que_no_se_aceptan(api, almacen, marca, db_session, datos, tipo, estado):
    r = _subir(api, marca, datos, tipo)
    assert r.status_code == estado, r.text
    assert _clave(db_session, marca) is None
    assert almacen.objetos == {}


def test_marca_que_no_existe(api, almacen):
    assert _subir(api, 99999999).status_code == 404
    assert almacen.objetos == {}


def test_no_se_le_sube_foto_a_una_marca_borrada(api, almacen, marca):
    assert api.delete(f"/api/clientes/{marca}").status_code == 204
    assert _subir(api, marca).status_code == 404
    assert almacen.objetos == {}


def test_sin_r2_configurado_avisa_y_la_ficha_sigue_andando(api, marca):
    from main import app
    app.dependency_overrides[fotos.get_almacen] = lambda: None
    assert _subir(api, marca).status_code == 503
    r = api.get(f"/api/clientes/{marca}")
    assert r.status_code == 200 and r.json()["foto_url"] is None


# ─── Permisos y auditoría ────────────────────────────────────────────────────

def test_sin_permiso_de_editar_clientes_no_se_puede(api, almacen, marca, db_session):
    from core.security import verify_token
    from main import app

    clave_rol = "pytest-solo-mira"
    db_session.query(Role).filter(Role.clave == clave_rol).delete()
    db_session.add(Role(clave=clave_rol, nombre="Sólo mira", vistas=["clientes"], acciones=["clientes:ver"]))
    db_session.commit()
    app.dependency_overrides[verify_token] = lambda: {"email": "mira@test.local", "role": clave_rol, "id": None}
    try:
        assert _subir(api, marca).status_code == 403
        assert _clave(db_session, marca) is None and almacen.objetos == {}
    finally:
        db_session.query(Role).filter(Role.clave == clave_rol).delete()
        db_session.commit()


def test_queda_anotado_quien_la_subio(api, almacen, marca, db_session, admin):
    _subir(api, marca)
    fila = (
        db_session.query(AuditLog)
        .filter(AuditLog.entidad == "cliente", AuditLog.entidad_id == marca,
                AuditLog.accion == "actualizar")
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert fila is not None and "foto" in fila.descripcion and MARCA in fila.descripcion
    # La auditoría no guarda la dirección del archivo.
    assert "http" not in str(fila.datos) and "marcas/" not in str(fila.datos)
