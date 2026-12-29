"""Unitarios del almacén de fotos de etiquetas (Cloudflare R2).

Ninguno sale a internet: boto3 firma URLs sin conectarse, y las subidas y
borrados se verifican con el Stubber de botocore, que intercepta el pedido
antes de mandarlo.
"""
import pytest
from botocore.stub import Stubber

from services import fotos

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 32
PDF = b"%PDF-1.7\n" + b"\x00" * 32

ENV_R2 = {
    "R2_ACCOUNT_ID": "cuentadeprueba",
    "R2_ACCESS_KEY_ID": "clave-de-prueba",
    "R2_SECRET_ACCESS_KEY": "secreto-de-prueba",
    "R2_BUCKET": "etiplast-fotos-test",
}


@pytest.fixture()
def env_r2(monkeypatch):
    for k, v in ENV_R2.items():
        monkeypatch.setenv(k, v)
    fotos._almacen_r2.cache_clear()
    yield
    fotos._almacen_r2.cache_clear()


# ─── detectar_tipo: lo que dice el archivo, no lo que dice el navegador ──────

@pytest.mark.parametrize("datos, tipo", [
    (JPEG, "image/jpeg"),
    (PNG, "image/png"),
    (WEBP, "image/webp"),
    (PDF, "application/pdf"),
])
def test_detecta_fotos_y_pdf_por_sus_primeros_bytes(datos, tipo):
    assert fotos.detectar_tipo(datos) == tipo


@pytest.mark.parametrize("datos", [
    b"",
    b"GIF89a" + b"\x00" * 32,          # GIF: no es foto de etiqueta
    b"PK\x03\x04" + b"\x00" * 32,       # Word/Excel/ZIP: no es foto ni PDF
    b"x%PDF-1.7\n",                     # «%PDF» tiene que ir al principio
    b"<svg xmlns='http://www.w3.org/2000/svg'/>",  # SVG puede traer scripts
    b"RIFF\x24\x00\x00\x00WAVEfmt ",    # RIFF que no es WEBP (audio)
    b"\xff\xd8",                        # JPEG cortado
])
def test_rechaza_lo_que_no_es_foto_ni_pdf(datos):
    assert fotos.detectar_tipo(datos) is None


# ─── clave_nueva ─────────────────────────────────────────────────────────────

def test_la_clave_cuelga_de_la_presentacion_y_lleva_la_extension_del_tipo():
    clave = fotos.clave_nueva(42, "image/jpeg")
    assert clave.startswith("presentaciones/42/")
    assert clave.endswith(".jpg")


def test_dos_fotos_de_la_misma_presentacion_no_se_pisan():
    assert fotos.clave_nueva(7, "image/png") != fotos.clave_nueva(7, "image/png")


def test_png_y_webp_llevan_su_extension():
    assert fotos.clave_nueva(1, "image/png").endswith(".png")
    assert fotos.clave_nueva(1, "image/webp").endswith(".webp")


def test_el_pdf_lleva_extension_pdf():
    assert fotos.clave_nueva(1, "application/pdf").endswith(".pdf")


@pytest.mark.parametrize("tipo, texto", [
    ("application/pdf", "un PDF"),
    ("image/jpeg", "una foto"),
    ("image/png", "una foto"),
    ("image/webp", "una foto"),
])
def test_nombre_del_tipo_para_la_auditoria(tipo, texto):
    assert fotos.nombre_del_tipo(tipo) == texto


# ─── get_almacen: sin configurar no rompe el arranque ────────────────────────

def test_sin_variables_de_r2_no_hay_almacen(monkeypatch):
    for k in ENV_R2:
        monkeypatch.delenv(k, raising=False)
    fotos._almacen_r2.cache_clear()
    assert fotos.get_almacen() is None


def test_con_una_variable_vacia_tampoco_hay_almacen(env_r2, monkeypatch):
    monkeypatch.setenv("R2_SECRET_ACCESS_KEY", "")
    assert fotos.get_almacen() is None


def test_con_las_variables_arma_el_almacen_de_r2_una_sola_vez(env_r2):
    a = fotos.get_almacen()
    assert isinstance(a, fotos.AlmacenR2)
    assert a.bucket == "etiplast-fotos-test"
    assert fotos.get_almacen() is a  # cacheado: no arma un cliente por request


# ─── AlmacenR2 ───────────────────────────────────────────────────────────────

def test_la_url_temporal_apunta_al_endpoint_de_r2_firmada_y_con_vencimiento(env_r2):
    a = fotos.get_almacen()
    url = a.url_temporal("presentaciones/1/abc.jpg")
    assert url.startswith("https://cuentadeprueba.r2.cloudflarestorage.com/etiplast-fotos-test/presentaciones/1/abc.jpg?")
    assert "X-Amz-Signature=" in url
    assert f"X-Amz-Expires={fotos.URL_VENCE_SEGUNDOS}" in url


def test_subir_manda_los_bytes_con_su_tipo_al_bucket(env_r2):
    a = fotos.get_almacen()
    with Stubber(a._s3) as stub:
        stub.add_response(
            "put_object", {},
            {"Bucket": "etiplast-fotos-test", "Key": "presentaciones/1/x.jpg",
             "Body": JPEG, "ContentType": "image/jpeg"},
        )
        a.subir("presentaciones/1/x.jpg", JPEG, "image/jpeg")
        stub.assert_no_pending_responses()


def test_borrar_borra_la_clave_del_bucket(env_r2):
    a = fotos.get_almacen()
    with Stubber(a._s3) as stub:
        stub.add_response(
            "delete_object", {},
            {"Bucket": "etiplast-fotos-test", "Key": "presentaciones/1/x.jpg"},
        )
        a.borrar("presentaciones/1/x.jpg")
        stub.assert_no_pending_responses()


# ─── borrar_sin_fallar: limpiar R2 nunca tumba lo que ya se guardó ───────────

class _AlmacenQueFalla:
    def __init__(self):
        self.intentos = []

    def borrar(self, clave):
        self.intentos.append(clave)
        raise RuntimeError("R2 caído")


def test_borrar_sin_fallar_intenta_todas_aunque_falle_una():
    a = _AlmacenQueFalla()
    fotos.borrar_sin_fallar(a, ["a.jpg", "b.jpg"])
    assert a.intentos == ["a.jpg", "b.jpg"]


def test_borrar_sin_fallar_sin_almacen_no_hace_nada():
    fotos.borrar_sin_fallar(None, ["a.jpg"])  # no explota


# ─── Una falla del almacén no puede tumbar las pantallas que muestran fotos ───

def test_si_el_almacen_no_se_puede_armar_se_sigue_sin_fotos(env_r2, monkeypatch):
    def _explota(*_a, **_k):
        raise RuntimeError("falta boto3, o la cuenta está mal escrita")

    monkeypatch.setattr(fotos, "AlmacenR2", _explota)
    assert fotos.get_almacen() is None


def test_url_de_una_foto_que_no_esta_o_sin_almacen(env_r2):
    a = fotos.get_almacen()
    assert fotos.url_de(a, None) is None
    assert fotos.url_de(None, "marcas/1/x.jpg") is None
    assert "marcas/1/x.jpg" in fotos.url_de(a, "marcas/1/x.jpg")


def test_clave_de_marca_es_unica_y_va_en_su_carpeta():
    a, b = fotos.clave_de_marca(7, "image/webp"), fotos.clave_de_marca(7, "image/webp")
    assert a != b and a.startswith("marcas/7/") and a.endswith(".webp")
