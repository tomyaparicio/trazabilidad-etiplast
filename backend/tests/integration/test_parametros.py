"""Integración: parámetros de producción que el administrador cambia sin tocar código.

POR QUÉ EXISTE ESTO. El micronaje con el que arranca una orden nueva estaba
escrito fijo en el formulario: 60. Si la planta pasa a trabajar con otro film,
cambiarlo exigía un programador y un deploy. Ahora es un PARÁMETRO: lo guarda
la base, lo cambia un admin desde la pantalla, y lo leen el formulario y el
alta de órdenes.

QUÉ NO ES. No es el micronaje de cada orden: cada orden guarda el suyo, y el
operario lo puede cambiar al cargarla. El parámetro es sólo con qué número
ARRANCA una orden nueva. Cambiarlo no toca ninguna orden ya cargada: la
configuración se corrige, la historia no se reescribe.
"""
import pytest

from models import AuditLog, Cliente, OrdenTrabajo, Parametro

CLAVE = "micronaje_por_defecto"
MARCA = "PARAMETROS TEST SA"


@pytest.fixture()
def sin_parametro(db_session):
    """Arranca sin la fila guardada y deja todo como estaba al terminar."""
    antes = db_session.query(Parametro).filter(Parametro.clave == CLAVE).first()
    valor_antes = antes.valor if antes else None
    db_session.query(Parametro).filter(Parametro.clave == CLAVE).delete()
    db_session.commit()
    try:
        yield
    finally:
        db_session.query(Parametro).filter(Parametro.clave == CLAVE).delete()
        if valor_antes is not None:
            db_session.add(Parametro(clave=CLAVE, valor=valor_antes))
        db_session.commit()


@pytest.fixture()
def cliente_id(api, db_session):
    def limpiar():
        ids = [c.id for c in db_session.query(Cliente).filter(Cliente.marca == MARCA).all()]
        if ids:
            db_session.query(OrdenTrabajo).filter(OrdenTrabajo.cliente_id.in_(ids)).delete(
                synchronize_session=False)
            db_session.query(Cliente).filter(Cliente.id.in_(ids)).delete(synchronize_session=False)
            db_session.commit()

    limpiar()
    r = api.post("/api/clientes", json={"marca": MARCA})
    assert r.status_code == 201, r.text
    try:
        yield r.json()["id"]
    finally:
        limpiar()


@pytest.fixture()
def api_operario(api):
    """El mismo cliente HTTP, pero autenticado como alguien que NO es admin.

    Se pisa sólo `verify_token`: `verify_admin` depende de él y tiene que ser
    el que rechace, igual que en producción.
    """
    from main import app
    from core.security import verify_admin, verify_token

    operario = {"email": "pytest-operario@test.local", "role": "operario", "id": None}
    app.dependency_overrides[verify_token] = lambda: operario
    app.dependency_overrides.pop(verify_admin, None)
    yield api


def _micronaje(respuesta):
    return next(p for p in respuesta.json() if p["clave"] == CLAVE)


# ── Leerlo ────────────────────────────────────────────────────────────────────

def test_sin_nada_guardado_vale_60(api, sin_parametro):
    """60 es lo que la planta usó siempre: una base recién migrada no cambia nada."""
    r = api.get("/api/parametros")
    assert r.status_code == 200, r.text
    p = _micronaje(r)
    assert p["valor"] == 60
    assert p["unidad"] == "µ"
    assert p["nombre"]


def test_trae_los_limites_para_que_la_pantalla_valide_igual(api, sin_parametro):
    p = _micronaje(api.get("/api/parametros"))
    assert p["minimo"] >= 1
    assert p["maximo"] > p["minimo"]


def test_lo_lee_cualquiera_con_sesion(api_operario, sin_parametro):
    """El formulario de alta lo usa gente de planta, no sólo el admin."""
    r = api_operario.get("/api/parametros")
    assert r.status_code == 200, r.text


# ── Cambiarlo ─────────────────────────────────────────────────────────────────

def test_el_admin_lo_cambia_y_queda_guardado(api, db_session, sin_parametro):
    r = api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 80})
    assert r.status_code == 200, r.text
    assert r.json()["valor"] == 80
    assert _micronaje(api.get("/api/parametros"))["valor"] == 80

    db_session.expire_all()
    fila = db_session.query(Parametro).filter(Parametro.clave == CLAVE).one()
    assert float(fila.valor) == 80


def test_cambiarlo_dos_veces_no_duplica(api, db_session, sin_parametro):
    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 70}).status_code == 200
    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 90}).status_code == 200
    db_session.expire_all()
    filas = db_session.query(Parametro).filter(Parametro.clave == CLAVE).all()
    assert len(filas) == 1
    assert float(filas[0].valor) == 90


@pytest.mark.parametrize("valor", [0, -5, 501, 62.5])
def test_rechaza_un_micronaje_que_no_existe(api, sin_parametro, valor):
    """Un 0 o un 600 por un dedo de más arrancaría TODAS las órdenes nuevas
    con un film imposible. Se frena acá, no en el taller."""
    r = api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": valor})
    assert r.status_code == 422, r.text
    assert _micronaje(api.get("/api/parametros"))["valor"] == 60


def test_rechaza_texto(api, sin_parametro):
    r = api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": "sesenta"})
    assert r.status_code == 422, r.text


def test_un_parametro_que_no_existe_da_404(api):
    r = api.put("/api/admin/parametros/inventado", json={"valor": 10})
    assert r.status_code == 404, r.text


def test_solo_lo_cambia_un_admin(api_operario, sin_parametro):
    r = api_operario.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 80})
    assert r.status_code == 403, r.text


def test_el_cambio_queda_en_la_auditoria(api, db_session, sin_parametro):
    """Si mañana todas las órdenes salen con otro micronaje, se tiene que poder
    saber quién lo cambió, cuándo, y qué había antes."""
    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 75}).status_code == 200
    db_session.expire_all()
    log = (db_session.query(AuditLog)
           .filter(AuditLog.entidad == "parametro")
           .order_by(AuditLog.id.desc()).first())
    assert log is not None
    assert "75" in (log.descripcion or "")
    assert "60" in (log.descripcion or "")


# ── Lo que hace en una orden nueva ────────────────────────────────────────────

def test_una_orden_sin_micronaje_arranca_con_el_parametro(api, sin_parametro, cliente_id):
    """El alta por voz o por API no siempre manda el micronaje. Antes quedaba
    vacío y la ficha impresa inventaba «60 µ»; ahora arranca con el parámetro."""
    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 85}).status_code == 200
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id})
    assert r.status_code == 201, r.text
    assert r.json()["extrusion_espesor"] == 85


def test_el_micronaje_que_manda_la_orden_le_gana_al_parametro(api, sin_parametro, cliente_id):
    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 85}).status_code == 200
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id, "extrusion_espesor": 40})
    assert r.status_code == 201, r.text
    assert r.json()["extrusion_espesor"] == 40


def test_cambiar_el_parametro_no_toca_ordenes_ya_cargadas(api, db_session, sin_parametro, cliente_id):
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id, "extrusion_espesor": 60})
    assert r.status_code == 201, r.text
    orden_id = r.json()["id"]

    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 90}).status_code == 200

    db_session.expire_all()
    o = db_session.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).one()
    assert float(o.extrusion_espesor) == 60


# ── La autoadhesiva no extruye: el micronaje no es suyo ───────────────────────

MAQUINAS_TEST = [
    # (código, nombre, ficha_tipo)
    ("PYTPAR-FILM", "Film ParamTest", None),
    ("PYTPAR-AUTO", "Autoadhesiva ParamTest", "autoadhesiva"),
]


@pytest.fixture()
def impresoras(db_session):
    from models import Maquina
    codigos = [c for c, _, _ in MAQUINAS_TEST]
    db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).delete(synchronize_session=False)
    db_session.commit()
    for codigo, nombre, ficha_tipo in MAQUINAS_TEST:
        db_session.add(Maquina(codigo=codigo, nombre=nombre, tipo="impresion", activa=True,
                               ficha_tipo=ficha_tipo))
    db_session.commit()
    try:
        yield
    finally:
        db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).delete(synchronize_session=False)
        db_session.commit()


def test_una_orden_de_la_autoadhesiva_no_recibe_el_micronaje(api, sin_parametro, cliente_id, impresoras):
    """La autoadhesiva COMPRA el material en bobina: no hay film que extruir, y
    su hoja impresa ni siquiera tiene el dato. Ponerle el micronaje del
    parámetro sería grabarle un número que no significa nada."""
    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 85}).status_code == 200
    r = api.post("/api/ordenes", json={
        "cliente_id": cliente_id, "impresion_maquina": "Autoadhesiva ParamTest",
    })
    assert r.status_code == 201, r.text
    assert r.json()["extrusion_espesor"] is None


def test_una_orden_de_film_si_lo_recibe(api, sin_parametro, cliente_id, impresoras):
    assert api.put(f"/api/admin/parametros/{CLAVE}", json={"valor": 85}).status_code == 200
    r = api.post("/api/ordenes", json={
        "cliente_id": cliente_id, "impresion_maquina": "Film ParamTest",
    })
    assert r.status_code == 201, r.text
    assert r.json()["extrusion_espesor"] == 85


def test_lo_que_manda_una_orden_de_la_autoadhesiva_se_respeta(api, sin_parametro, cliente_id, impresoras):
    """El parámetro no la toca, pero tampoco se le borra lo que la orden traiga."""
    r = api.post("/api/ordenes", json={
        "cliente_id": cliente_id, "impresion_maquina": "Autoadhesiva ParamTest",
        "extrusion_espesor": 30,
    })
    assert r.status_code == 201, r.text
    assert r.json()["extrusion_espesor"] == 30


def test_la_pantalla_avisa_que_la_autoadhesiva_no_lo_usa(api, sin_parametro):
    """El que lo cambia tiene que saber que no toca las órdenes de la autoadhesiva."""
    p = _micronaje(api.get("/api/parametros"))
    assert "autoadhesiva" in p["ayuda"].lower()
