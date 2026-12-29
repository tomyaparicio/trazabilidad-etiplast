"""Integración: la foto de la etiqueta de cada presentación.

POR QUÉ EXISTE ESTO: en planta se reconoce una etiqueta mirándola, no leyendo
"Agua · Starplastic · cilindro 24". Cada presentación (`cliente_productos`)
puede tener fotos, que viven en Cloudflare R2; la base guarda sólo la clave.

Acá R2 se reemplaza por un almacén en memoria: se prueba lo que hace el ERP
(validar, guardar la fila, auditar, limpiar), no la red de Cloudflare.
"""
import pytest

from models import AuditLog, Cliente, ClienteProducto, ClienteProductoFoto
from services import fotos

MARCA = "PYTEST FOTOS ETIQUETA SA"

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 200
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
PDF = b"%PDF-1.7\n%etiqueta\n" + b"\x00" * 200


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
    ids = [c.id for c in db.query(Cliente).filter(Cliente.marca == MARCA).all()]
    if ids:
        db.query(ClienteProducto).filter(ClienteProducto.cliente_id.in_(ids)).delete(
            synchronize_session=False
        )
        db.query(Cliente).filter(Cliente.id.in_(ids)).delete(synchronize_session=False)
        db.commit()


@pytest.fixture()
def almacen(api):
    from main import app
    a = AlmacenEnMemoria()
    app.dependency_overrides[fotos.get_almacen] = lambda: a
    return a


@pytest.fixture()
def presentacion(api, db_session):
    _limpiar(db_session)
    r = api.post("/api/clientes", json={"marca": MARCA})
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    p = api.post(f"/api/clientes/{cid}/productos", json={"nombre": "Agua x 500"})
    assert p.status_code == 201, p.text
    try:
        yield cid, p.json()["id"]
    finally:
        _limpiar(db_session)


def _url(cid, pid, foto_id=None):
    base = f"/api/clientes/{cid}/productos/{pid}/fotos"
    return f"{base}/{foto_id}" if foto_id else base


def _subir(api, cid, pid, datos=JPEG, tipo="image/jpeg"):
    return api.post(_url(cid, pid), content=datos, headers={"Content-Type": tipo})


# ─── Subir y ver ─────────────────────────────────────────────────────────────

def test_subir_una_foto_la_guarda_en_r2_y_la_devuelve_con_url(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    r = _subir(api, cid, pid)
    assert r.status_code == 201, r.text
    foto = r.json()

    assert foto["cliente_producto_id"] == pid
    assert foto["content_type"] == "image/jpeg"
    assert foto["tamano_bytes"] == len(JPEG)
    assert foto["url"].startswith("https://r2.test/presentaciones/")
    # Lo que se guardó en R2 son los mismos bytes, con su tipo.
    [(datos, tipo)] = almacen.objetos.values()
    assert datos == JPEG and tipo == "image/jpeg"
    # La clave interna de R2 no se expone: el front sólo necesita la URL.
    assert "clave" not in foto


def test_las_fotos_se_listan_en_el_orden_en_que_se_subieron(api, almacen, presentacion):
    cid, pid = presentacion
    a = _subir(api, cid, pid).json()
    b = _subir(api, cid, pid, PNG, "image/png").json()

    r = api.get(_url(cid, pid))
    assert r.status_code == 200, r.text
    lista = r.json()
    assert [f["id"] for f in lista] == [a["id"], b["id"]]
    assert all(f["url"].startswith("https://r2.test/") for f in lista)


def test_una_presentacion_sin_fotos_devuelve_lista_vacia(api, almacen, presentacion):
    cid, pid = presentacion
    r = api.get(_url(cid, pid))
    assert r.status_code == 200
    assert r.json() == []


def test_el_tipo_sale_de_los_bytes_aunque_el_navegador_diga_otra_cosa(api, almacen, presentacion):
    cid, pid = presentacion
    r = _subir(api, cid, pid, PNG, "image/jpeg")
    assert r.status_code == 201, r.text
    assert r.json()["content_type"] == "image/png"


def test_subir_un_pdf_lo_guarda_en_r2_como_pdf(api, almacen, presentacion):
    cid, pid = presentacion
    r = _subir(api, cid, pid, PDF, "application/pdf")
    assert r.status_code == 201, r.text
    archivo = r.json()
    assert archivo["content_type"] == "application/pdf"
    assert archivo["tamano_bytes"] == len(PDF)
    [(clave, (datos, tipo))] = almacen.objetos.items()
    assert clave.endswith(".pdf")
    assert datos == PDF and tipo == "application/pdf"


def test_un_pdf_se_reconoce_aunque_el_navegador_diga_otra_cosa(api, almacen, presentacion):
    cid, pid = presentacion
    r = _subir(api, cid, pid, PDF, "image/jpeg")
    assert r.status_code == 201, r.text
    assert r.json()["content_type"] == "application/pdf"


def test_fotos_y_pdf_conviven_en_la_misma_presentacion(api, almacen, presentacion):
    cid, pid = presentacion
    _subir(api, cid, pid)
    _subir(api, cid, pid, PDF, "application/pdf")
    tipos = [f["content_type"] for f in api.get(_url(cid, pid)).json()]
    assert tipos == ["image/jpeg", "application/pdf"]


# ─── Validaciones ────────────────────────────────────────────────────────────

def test_un_archivo_que_no_es_foto_ni_pdf_se_rechaza_y_no_llega_a_r2(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    docx = b"PK\x03\x04" + b"\x00" * 200   # un Word (zip) con nombre .pdf
    r = _subir(api, cid, pid, docx, "application/pdf")
    assert r.status_code == 415
    assert "JPG, PNG, WEBP o PDF" in r.json()["detail"]
    assert almacen.objetos == {}
    assert db_session.query(ClienteProductoFoto).filter_by(cliente_producto_id=pid).count() == 0


def test_un_pedido_vacio_se_rechaza(api, almacen, presentacion):
    cid, pid = presentacion
    r = _subir(api, cid, pid, b"")
    assert r.status_code == 400
    assert almacen.objetos == {}


def test_una_foto_demasiado_grande_se_rechaza(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    grande = JPEG + b"\x00" * fotos.MAX_BYTES
    r = _subir(api, cid, pid, grande)
    assert r.status_code == 413
    assert "4 MB" in r.json()["detail"]
    assert almacen.objetos == {}
    assert db_session.query(ClienteProductoFoto).filter_by(cliente_producto_id=pid).count() == 0


def test_la_presentacion_tiene_que_ser_de_ese_cliente(api, almacen, presentacion):
    cid, pid = presentacion
    otro = api.post("/api/clientes", json={"marca": MARCA}).json()["id"]
    assert _subir(api, otro, pid).status_code == 404
    assert api.get(_url(otro, pid)).status_code == 404
    assert almacen.objetos == {}


def test_presentacion_inexistente_da_404(api, almacen, presentacion):
    cid, _ = presentacion
    assert _subir(api, cid, 999_999_999).status_code == 404


def test_si_r2_falla_no_queda_una_fila_sin_foto(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    almacen.falla_subida = True
    r = _subir(api, cid, pid)
    assert r.status_code == 502
    assert "Probá de nuevo" in r.json()["detail"]
    assert db_session.query(ClienteProductoFoto).filter_by(cliente_producto_id=pid).count() == 0


def test_sin_r2_configurado_avisa_en_vez_de_romper(api, presentacion):
    from main import app
    app.dependency_overrides[fotos.get_almacen] = lambda: None
    cid, pid = presentacion
    r = _subir(api, cid, pid)
    assert r.status_code == 503
    assert "configuradas" in r.json()["detail"]
    assert api.get(_url(cid, pid)).status_code == 503


# ─── Borrar ──────────────────────────────────────────────────────────────────

def test_borrar_una_foto_la_saca_de_la_base_y_de_r2(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    queda = _subir(api, cid, pid).json()
    se_va = _subir(api, cid, pid, PNG, "image/png").json()
    assert len(almacen.objetos) == 2

    r = api.delete(_url(cid, pid, se_va["id"]))
    assert r.status_code == 204, r.text
    assert [f["id"] for f in api.get(_url(cid, pid)).json()] == [queda["id"]]
    assert len(almacen.objetos) == 1
    assert all(k.endswith(".jpg") for k in almacen.objetos)


def test_no_se_borra_una_foto_desde_otra_presentacion(api, almacen, presentacion):
    cid, pid = presentacion
    foto = _subir(api, cid, pid).json()
    otra = api.post(f"/api/clientes/{cid}/productos", json={"nombre": "Soda"}).json()["id"]

    assert api.delete(_url(cid, otra, foto["id"])).status_code == 404
    assert len(almacen.objetos) == 1


def test_borrar_la_presentacion_guarda_sus_fotos(api, almacen, presentacion, db_session):
    """El borrado es lógico: si se recupera la presentación, vuelve con sus fotos."""
    cid, pid = presentacion
    _subir(api, cid, pid)
    _subir(api, cid, pid, PNG, "image/png")

    assert api.delete(f"/api/clientes/{cid}/productos/{pid}").status_code == 204
    assert api.get(_url(cid, pid)).status_code == 404
    assert len(almacen.objetos) == 2
    assert db_session.query(ClienteProductoFoto).filter_by(cliente_producto_id=pid).count() == 2


def test_borrar_el_cliente_guarda_las_fotos_de_sus_presentaciones(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    otra = api.post(f"/api/clientes/{cid}/productos", json={"nombre": "Soda"}).json()["id"]
    _subir(api, cid, pid)
    _subir(api, cid, otra, PNG, "image/png")

    assert api.delete(f"/api/clientes/{cid}").status_code == 204
    assert api.get(_url(cid, otra)).status_code == 404
    assert len(almacen.objetos) == 2
    assert db_session.query(ClienteProductoFoto).filter(
        ClienteProductoFoto.cliente_producto_id.in_([pid, otra])
    ).count() == 2


def test_borrar_una_presentacion_sin_r2_configurado_igual_anda(api, presentacion):
    from main import app
    app.dependency_overrides[fotos.get_almacen] = lambda: None
    cid, pid = presentacion
    assert api.delete(f"/api/clientes/{cid}/productos/{pid}").status_code == 204


# ─── Auditoría ───────────────────────────────────────────────────────────────

def test_subir_y_borrar_quedan_en_la_auditoria(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    corte = (db_session.query(AuditLog.id).order_by(AuditLog.id.desc()).first() or (0,))[0]

    foto = _subir(api, cid, pid).json()
    api.delete(_url(cid, pid, foto["id"]))

    db_session.expire_all()
    filas = db_session.query(AuditLog).filter(
        AuditLog.id > corte, AuditLog.entidad == "cliente_producto_foto"
    ).order_by(AuditLog.id).all()
    assert [f.accion for f in filas] == ["crear", "eliminar"]
    assert all(f.entidad_id == foto["id"] for f in filas)
    assert "Agua x 500" in filas[0].descripcion
    assert "una foto" in filas[0].descripcion


def test_la_auditoria_dice_pdf_cuando_es_un_pdf(api, almacen, presentacion, db_session):
    cid, pid = presentacion
    corte = (db_session.query(AuditLog.id).order_by(AuditLog.id.desc()).first() or (0,))[0]

    archivo = _subir(api, cid, pid, PDF, "application/pdf").json()
    api.delete(_url(cid, pid, archivo["id"]))

    db_session.expire_all()
    filas = db_session.query(AuditLog).filter(
        AuditLog.id > corte, AuditLog.entidad == "cliente_producto_foto"
    ).order_by(AuditLog.id).all()
    assert [f.accion for f in filas] == ["crear", "eliminar"]
    assert filas[0].descripcion.startswith("Subió un PDF")
    assert filas[1].descripcion.startswith("Borró un PDF")
    assert filas[0].datos["content_type"] == "application/pdf"
