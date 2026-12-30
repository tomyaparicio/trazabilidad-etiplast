"""CONFORMIDAD tesis ↔ sistema: cada requerimiento funcional (RF-01 a RF-21) contra el
sistema corriendo.

Cada prueba hace dos cosas, en este orden:
  1. `doc_dice(...)`: afirma que el documento (generar_pt.js) dice lo que se está
     auditando, sin fijar números de línea;
  2. ejercita el sistema por la API (o por la base cuando no hay API) y afirma que
     HACE lo que el documento dice, con resultado exacto.

RF-11 (verifica EL RESPONSABLE de la orden) estuvo marcado `xfail` hasta el
8/12/2026: el sistema dejaba verificar a cualquiera con `ordenes:editar`. Se
corrigió en `routers/ordenes.py` (`_puede_firmar_la_verificacion`) y la prueba
ahora pasa sin marca.

Datos propios con prefijo AUDTESIS-RF / AUD-RF- / audtesis-rf-: se limpian antes y
después de cada prueba, en orden de FK, y sólo lo que lleva ese prefijo.

Correr:
    cd backend && venv/bin/python -m pytest -p no:cacheprovider -o addopts="" -rA \
        tests/integration/auditoria_tesis/prueba_requerimientos.py
"""
import re
from datetime import date, datetime, timezone

import pytest
from sqlalchemy import text

from conftest import doc_dice  # noqa: E402  (conftest de auditoria_tesis)
from models import AuditLog, OrdenTrabajo, PlanProduccion, User

PT = "generar_pt.js"
PREFIJO = "AUDTESIS-RF"
EMAIL_PREFIJO = "audtesis-rf-"
MAQ_PREFIJO = "AUD-RF-"


# ──────────────────────────────────────────────────────────────────────────────
# Limpieza (orden de FK) — sólo lo que lleva el prefijo
# ──────────────────────────────────────────────────────────────────────────────

_EPOCA = datetime(2100, 1, 1, tzinfo=timezone.utc)  # sin `desde` no se borra auditoría


def _ids(db, sql, **params):
    return [r[0] for r in db.execute(text(sql), params).fetchall()]


def _borrar_in(db, tabla, columna, ids):
    if ids:
        db.execute(text(f"DELETE FROM {tabla} WHERE {columna} = ANY(:ids)"), {"ids": list(ids)})


def _limpiar(db, desde=None):
    db.rollback()
    clientes = _ids(db, "SELECT id FROM clientes WHERE marca LIKE :p", p=f"{PREFIJO}%")
    productos = _ids(db, "SELECT id FROM cliente_productos WHERE cliente_id = ANY(:i)", i=clientes) if clientes else []
    ordenes = _ids(db, "SELECT id FROM ordenes_trabajo WHERE cliente_id = ANY(:i)", i=clientes) if clientes else []
    rs = _ids(db, "SELECT id FROM razones_sociales WHERE razon_social LIKE :p", p=f"{PREFIJO}%")
    items = _ids(db, "SELECT id FROM stock_items WHERE nombre LIKE :p", p=f"{PREFIJO}%")
    maquinas = _ids(db, "SELECT id FROM maquinas WHERE codigo LIKE :p", p=f"{MAQ_PREFIJO}%")
    usuarios = _ids(db, "SELECT id FROM users WHERE email LIKE :p", p=f"{EMAIL_PREFIJO}%")

    # 1) auditoría de lo que creé (por entidad+id: un id pertenece a una sola fila)
    for entidad, ids in (("cliente", clientes), ("cliente_producto", productos),
                         ("orden_trabajo", ordenes), ("razon_social", rs),
                         ("stock_item", items)):
        if ids:
            # `desde`: sólo filas posteriores al arranque de la prueba (hay auditoría vieja de
            # otras pruebas con los mismos ids reutilizados que no es mía).
            db.execute(text("DELETE FROM audit_log WHERE entidad = :e AND entidad_id = ANY(:i) "
                            "AND created_at >= :d"), {"e": entidad, "i": ids, "d": desde or _EPOCA})
    # 2) notificaciones
    db.execute(text("DELETE FROM notificaciones WHERE titulo LIKE :t"),
               {"t": f"Stock bajo mínimo: {PREFIJO}%"})
    _borrar_in(db, "notificaciones", "user_id", usuarios)
    # 3) movimientos → ítems
    _borrar_in(db, "stock_movimientos", "stock_item_id", items)
    _borrar_in(db, "stock_items", "id", items)
    # 4) pases, bobinas, órdenes (primero se sueltan los punteros entre órdenes)
    _borrar_in(db, "plan_produccion", "orden_trabajo_id", ordenes)
    _borrar_in(db, "plan_produccion", "maquina_id", maquinas)
    _borrar_in(db, "orden_extrusion_bobinas", "orden_id", ordenes)
    if ordenes:
        db.execute(text("UPDATE ordenes_trabajo SET rehace_a_id = NULL WHERE id = ANY(:i)"), {"i": ordenes})
    _borrar_in(db, "ordenes_trabajo", "id", ordenes)
    # 5) productos → clientes → razones sociales → rubros → máquinas → usuarios
    _borrar_in(db, "cliente_productos", "id", productos)
    _borrar_in(db, "clientes", "id", clientes)
    _borrar_in(db, "razones_sociales", "id", rs)
    db.execute(text("DELETE FROM rubros WHERE nombre LIKE :p"), {"p": f"{PREFIJO}%"})
    _borrar_in(db, "maquinas", "id", maquinas)
    _borrar_in(db, "users", "id", usuarios)
    db.commit()


@pytest.fixture(autouse=True)
def _aislar(db_session, request):
    _limpiar(db_session)
    inicio = db_session.execute(text("SELECT clock_timestamp()")).scalar()
    db_session.commit()
    request.node.inicio_db = inicio
    try:
        yield
    finally:
        _limpiar(db_session, desde=inicio)


# ──────────────────────────────────────────────────────────────────────────────
# Ayudas
# ──────────────────────────────────────────────────────────────────────────────

@pytest.fixture()
def como(api_como, admin):
    """como("admin") o como("operario", usuario) → el mismo cliente, con ese rol."""
    def _c(role="admin", usuario=None):
        if usuario is None:
            usuario = admin
        return api_como(role, user_id=usuario["id"], email=usuario["email"])
    return _c


@pytest.fixture()
def maquinas(db_session):
    from models import Maquina
    filas = {}
    for clave, tipo in (("ext", "extrusion"), ("imp", "impresion"), ("tro", "troquelado")):
        m = Maquina(codigo=f"{MAQ_PREFIJO}{clave.upper()}", nombre=f"AUD-RF {tipo}", tipo=tipo, activa=True)
        db_session.add(m)
        db_session.commit()
        db_session.refresh(m)
        filas[clave] = {"id": m.id, "nombre": m.nombre}
    return filas


def _usuario(db, sufijo, role, nombre="AUDTESIS-RF", apellido=None, etapa_asignada=None):
    u = User(email=f"{EMAIL_PREFIJO}{sufijo}@test.local", hashed_password="x-no-se-usa",
             role=role, is_active=True, nombre=nombre, apellido=apellido or sufijo.capitalize(),
             etapa_asignada=etapa_asignada)
    db.add(u)
    db.commit()
    db.refresh(u)
    return {"id": u.id, "email": u.email, "nombre_completo": f"{u.nombre} {u.apellido}"}


def _cliente(api, sufijo="Marca", **extra):
    r = api.post("/api/clientes", json={"marca": f"{PREFIJO} {sufijo}", **extra})
    assert r.status_code == 201, r.text
    return r.json()


def _orden(api, cliente_id, **extra):
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def _orden_impresa(api, cliente_id, **extra):
    """Una orden con impresión cargada: las tres etapas le corresponden."""
    return _orden(api, cliente_id, impresion_frente=f"{PREFIJO} frente", **extra)


def _escanear(api, orden_id, etapa, **extra):
    return api.post(f"/api/ordenes/{orden_id}/etapa", json={"etapa": etapa, **extra})


def _paso(api, maquinas, orden_id, etapa, **extra):
    """Escanea una etapa con la máquina propia de su tipo (el catálogo las exige)."""
    clave = {"extrusion": "ext", "impresion": "imp", "troquelado": "tro"}[etapa]
    extra.setdefault("maquina_id", maquinas[clave]["id"])
    return _escanear(api, orden_id, etapa, **extra)


def _recorrer(api, maquinas, orden_id, hasta="troquelado"):
    for etapa in ("extrusion", "impresion", "troquelado"):
        r = _paso(api, maquinas, orden_id, etapa)
        assert r.status_code == 201, (etapa, r.text)
        if etapa == hasta:
            return


def _orden_db(db, orden_id):
    db.expire_all()
    return db.query(OrdenTrabajo).get(orden_id)


def _pases_db(db, orden_id):
    db.expire_all()
    return (db.query(PlanProduccion).filter(PlanProduccion.orden_trabajo_id == orden_id)
            .order_by(PlanProduccion.id).all())


# ══════════════════════════════════════════════════════════════════════════════
# RF-01 .. RF-03: clientes
# ══════════════════════════════════════════════════════════════════════════════

def test_rf01_avisa_duplicado_por_nombre_y_por_cuit(api):
    """DOC: RF-01 advierte cuando «la razón social o el CUIT» coinciden con una ya registrada.
    SISTEMA: compara el NOMBRE (exacto / normalizado / parecido) Y el CUIT (sólo dígitos): el mismo CUIT con otro
    nombre da 409 con aviso, se puede crear igual confirmando (`crear_igual`), y /similares lo marca `coincide_cuit`.
    """
    doc_dice(PT, "RF-01", "advertir cuando la razón social o el CUIT coincidan")

    cuit = "30-70000001-5"
    r1 = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Alfa Plásticos SA", "cuit": cuit})
    assert r1.status_code == 201, r1.text
    rs1 = r1.json()

    # Mismo nombre exacto: se RECHAZA (409), ni confirmando se crea.
    mismo = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Alfa Plásticos SA", "cuit": "30-70000002-3"})
    assert mismo.status_code == 409, mismo.text
    assert "Ya existe" in mismo.json()["detail"]
    confirmado = api.post("/api/razones-sociales", json={
        "razon_social": f"{PREFIJO} Alfa Plásticos SA", "cuit": "30-70000002-3", "crear_igual": True})
    assert confirmado.status_code == 409, confirmado.text

    # El nombre normalizado (sin puntos, otra mayúscula) también avisa (409) y el endpoint de «similares» la devuelve.
    normalizado = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} ALFA PLASTICOS S.A."})
    assert normalizado.status_code == 409, normalizado.text
    sim = api.get("/api/razones-sociales/similares", params={"nombre": f"{PREFIJO} Alfa Plásticos SA"})
    assert sim.status_code == 200
    assert rs1["id"] in [s["id"] for s in sim.json()]

    # El MISMO CUIT con OTRO nombre: avisa (409), también si viene sin guiones.
    for variante in (cuit, "30700000015"):
        r = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Zeta Envases", "cuit": variante})
        assert r.status_code == 409, r.text
        assert "mismo CUIT" in r.json()["detail"] and rs1["razon_social"] in r.json()["detail"]
    # «similares» pregunta por CUIT y lo marca primero.
    con_cuit = api.get("/api/razones-sociales/similares", params={"nombre": f"{PREFIJO} Zeta Envases", "cuit": cuit})
    assert con_cuit.status_code == 200
    assert con_cuit.json()[0]["id"] == rs1["id"] and con_cuit.json()[0]["coincide_cuit"] is True

    # Confirmando que es otra empresa, se crea igual (un CUIT mal cargado no puede impedir el alta).
    otra = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Zeta Envases", "cuit": cuit,
                                                    "crear_igual": True})
    assert otra.status_code == 201, otra.text
    assert otra.json()["cuit"] == cuit and otra.json()["id"] != rs1["id"]


def test_rf02_cliente_por_marca_vinculado_a_razon_social_y_rubro(api):
    """DOC: RF-02 (línea 239) clientes identificados por marca, vinculados a una razón social y a un rubro.
    SISTEMA: lo hace; el alta guarda marca, razon_social_id y rubro, y las marcas de una razón social comparten su N°.
    """
    doc_dice(PT, "RF-02", "marca comercial", "razón social", "rubro")

    rs = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Holding SA"}).json()
    c1 = api.post("/api/clientes", json={"marca": f"{PREFIJO} Marca Uno", "razon_social_id": rs["id"],
                                         "rubro": f"{PREFIJO} Rubro Lácteos"})
    assert c1.status_code == 201, c1.text
    c2 = api.post("/api/clientes", json={"marca": f"{PREFIJO} Marca Dos", "razon_social_id": rs["id"]})
    assert c2.status_code == 201, c2.text

    leido = api.get(f"/api/clientes/{c1.json()['id']}").json()
    assert leido["marca"] == f"{PREFIJO} Marca Uno"
    assert leido["razon_social_id"] == rs["id"]
    assert leido["razon_social"] == f"{PREFIJO} Holding SA"
    assert leido["rubro"] == f"{PREFIJO} Rubro Lácteos"
    assert leido["rubro_id"] is not None
    # Las dos marcas de la misma razón social comparten el número de cliente.
    assert c1.json()["id_cliente"] == rs["numero"] == c2.json()["id_cliente"]


def test_rf03_especificacion_tecnica_del_producto(api, maquinas):
    """DOC: RF-03 (línea 240) especificación técnica: envase, código de envase, ubicación, lámina, alto, cilindro, cierre, máquina.
    SISTEMA: lo hace; se crea el producto con todos esos campos y se lee de vuelta tal cual.
    """
    doc_dice(PT, "RF-03", "envase", "código de envase", "ubicación de la muestra", "lámina",
             "alto", "cilindro", "cierre", "máquina impresora")

    cliente = _cliente(api)
    spec = {
        "nombre": "Aceite 900", "envase": "Botella PET", "envase_codificado": "ENV-0042",
        "ubicacion": "A-3", "muestra": "OK", "lamina": "BOPP 30", "alto": 21.5,
        "cilindro": 440.0, "cierre": 12.0, "maquina_impresora_id": maquinas["imp"]["id"],
    }
    r = api.post(f"/api/clientes/{cliente['id']}/productos", json=spec)
    assert r.status_code == 201, r.text
    creado = r.json()
    for k, v in spec.items():
        assert creado[k] == v, k
    assert creado["maquina_impresora_nombre"] == maquinas["imp"]["nombre"]

    leido = api.get(f"/api/clientes/{cliente['id']}").json()["productos"]
    assert [p["id"] for p in leido] == [creado["id"]]
    assert leido[0]["envase_codificado"] == "ENV-0042"
    assert leido[0]["cilindro"] == 440.0


# ══════════════════════════════════════════════════════════════════════════════
# RF-04 .. RF-06: la orden
# ══════════════════════════════════════════════════════════════════════════════

def test_rf04_numeracion_correlativa_y_especificacion_heredada(api, db_session):
    """DOC: RF-04 (línea 241) numeración correlativa y toma la especificación del producto sin transcribirla.
    SISTEMA: dos altas dan OT-n y OT-n+1 (sin huecos); la orden trae nombre, código y ubicación del envase del producto POR REFERENCIA, calcula los metros con su alto, pero NO copia cilindro ni alto (eso lo hace la pantalla).
    """
    doc_dice(PT, "RF-04", "numeración correlativa", "sin necesidad de transcribirla")

    cliente = _cliente(api)
    prod = api.post(f"/api/clientes/{cliente['id']}/productos", json={
        "nombre": "Aceite 900", "envase_codificado": "ENV-0042", "ubicacion": "A-3",
        "alto": 20.0, "cilindro": 440.0, "muestra": "OK"}).json()

    o1 = _orden(api, cliente["id"], cliente_producto_id=prod["id"], cantidad=1000)
    o2 = _orden(api, cliente["id"])
    prefijo, n1 = o1["numero"].split("-")
    prefijo2, n2 = o2["numero"].split("-")
    assert prefijo == prefijo2 == "OT"
    assert int(n2) > int(n1)
    # correlativo = sin huecos: todo número entre las dos altas existe como orden (de otro).
    for n in range(int(n1) + 1, int(n2)):
        existe = db_session.query(OrdenTrabajo).filter(OrdenTrabajo.numero == f"OT-{n:0{len(n1)}d}").count()
        assert existe == 1, f"hueco en OT-{n}"

    # Herencia: lo que la orden muestra del producto sale del producto elegido.
    assert o1["cliente_producto_id"] == prod["id"]
    assert o1["producto_nombre"] == "Aceite 900"
    assert o1["envase_codificado"] == "ENV-0042"
    assert o1["envase_ubicacion"] == "A-3"
    assert o1["producto_muestra"] == "OK"
    assert o1["extrusion_metros"] is not None and o1["extrusion_metros"] > 0  # sale de cantidad × alto del producto
    # Lo que el backend NO copia: cilindro y alto llegan a la orden sólo si la pantalla los manda.
    assert o1["impresion_cilindro"] is None
    assert o1["troquelado_alto"] is None


def test_rf05_fecha_comprometida_se_acepta_y_se_guarda_por_api(api):
    """DOC: RF-05 registra en la orden la fecha comprometida con el cliente.
    SISTEMA: el backend la acepta y la guarda por POST y por PUT, y el formulario de la orden tiene el campo.
    """
    doc_dice(PT, "RF-05", "fecha comprometida")
    from conftest import FRONT, leer
    form = leer(FRONT / "app" / "(dashboard)" / "ordenes" / "_components" / "orden-form-dialog.tsx")
    assert "Fecha comprometida con el cliente" in form and 'set("fecha_comprometida"' in form

    cliente = _cliente(api)
    creada = _orden(api, cliente["id"], fecha_comprometida="2031-05-20")
    assert creada["fecha_comprometida"] == "2031-05-20"
    assert api.get(f"/api/ordenes/{creada['id']}").json()["fecha_comprometida"] == "2031-05-20"

    r = api.put(f"/api/ordenes/{creada['id']}", json={"fecha_comprometida": "2031-06-30"})
    assert r.status_code == 200, r.text
    assert r.json()["fecha_comprometida"] == "2031-06-30"
    assert api.get(f"/api/ordenes/{creada['id']}").json()["fecha_comprometida"] == "2031-06-30"


def test_rf06_lote_unico_al_iniciar_produccion(api):
    """DOC: RF-06 (línea 243) asigna un lote de trazabilidad único cuando inicia la producción.
    SISTEMA: la orden nace sin lote; el PRIMER escaneo genera L-AAAAMMDD-NNNN (NNNN = sufijo de la OT) y el segundo lo conserva.
    """
    doc_dice(PT, "RF-06", "lote de trazabilidad único", "inicia su producción")

    cliente = _cliente(api)
    o = _orden(api, cliente["id"])
    otra = _orden(api, cliente["id"])
    assert o["lote"] is None

    r = _escanear(api, o["id"], "extrusion")
    assert r.status_code == 201, r.text
    lote = r.json()["lote"]
    sufijo = o["numero"].split("-", 1)[1]
    assert re.fullmatch(r"L-\d{8}-\d{4}", lote), lote
    assert lote == f"L-{date.today():%Y%m%d}-{sufijo}"
    assert r.json()["estado_orden"] == "en_proceso"

    # Segundo escaneo: no cambia el lote.
    r2 = _escanear(api, o["id"], "troquelado")
    assert r2.status_code == 201
    assert r2.json()["lote"] == lote
    # Único: otra orden, otro lote.
    lote_otra = _escanear(api, otra["id"], "extrusion").json()["lote"]
    assert lote_otra != lote


# ══════════════════════════════════════════════════════════════════════════════
# RF-07 .. RF-10: las etapas
# ══════════════════════════════════════════════════════════════════════════════

def test_rf07_extrusion_guarda_operario_maquina_fecha_y_bobinas(api, db_session, maquinas):
    """DOC: RF-07 extrusión con operario, máquina y fecha, y las bobinas producidas.
    SISTEMA: el escaneo exige la máquina (400 si falta o es de otro tipo) y guarda operario, máquina, fecha y las
    bobinas que mande el operario, que reemplazan las cargadas en el alta.
    """
    doc_dice(PT, "RF-07", "extrusión", "operario, máquina y fecha", "bobinas")

    cliente = _cliente(api)
    o = _orden(api, cliente["id"], extrusion_ancho=30.0,
               bobinas=[{"metros": 1200, "kg_bob": 35.5, "numero_lote": "B-1"}])
    assert len(o["bobinas"]) == 1 and o["bobinas"][0]["metros"] == 1200

    sin = _escanear(api, o["id"], "extrusion", operario="Operario Extrusora")
    assert sin.status_code == 400 and "Falta la máquina" in sin.json()["detail"]
    ajena = _escanear(api, o["id"], "extrusion", maquina_id=maquinas["imp"]["id"])
    assert ajena.status_code == 400 and "no es de extrusión" in ajena.json()["detail"]
    assert _pases_db(db_session, o["id"]) == []              # los rechazos no dejaron nada

    r = _escanear(api, o["id"], "extrusion", operario="Operario Extrusora", maquina_id=maquinas["ext"]["id"],
                  bobinas=[{"metros": 1500, "kg_bob": 36, "numero_lote": "B-9"}, {"metros": 1400, "kg_bob": 35}])
    assert r.status_code == 201, r.text
    cuerpo = r.json()
    assert cuerpo["operario"] == "Operario Extrusora"
    assert cuerpo["maquina"]["id"] == maquinas["ext"]["id"]
    assert cuerpo["pase"]["maquina_id"] == maquinas["ext"]["id"]

    ot = _orden_db(db_session, o["id"])
    assert ot.operador_extrusion == "Operario Extrusora"
    assert ot.fecha_extrusion == date.today()
    assert ot.extrusion_maquina == maquinas["ext"]["nombre"]
    assert sorted((float(b.metros), b.numero_lote) for b in ot.bobinas) == [(1400.0, None), (1500.0, "B-9")]
    assert float(ot.extrusion_ancho) == 30.0                 # el resto de la ficha no se tocó


def test_rf07_rf09_la_maquina_se_exige_solo_si_el_catalogo_tiene_una_activa(api, db_session):
    """DOC: RF-07 y RF-09 piden la máquina en extrusión y troquelado.
    SISTEMA: se exige cuando el catálogo tiene al menos una máquina activa de ese tipo; si no la hay, la planta no se
    traba por un dato que nadie puede elegir. En cuanto se da de alta una, pasa a ser obligatoria.
    """
    doc_dice(PT, "RF-07", "operario, máquina y fecha")
    doc_dice(PT, "RF-09", "operario, máquina y fecha")
    from models import Maquina
    cliente = _cliente(api)
    o = _orden(api, cliente["id"])
    assert _escanear(api, o["id"], "extrusion").status_code == 201         # sin extrusoras activas: opcional

    db_session.add(Maquina(codigo=f"{MAQ_PREFIJO}TRO", nombre="AUD-RF troquelado", tipo="troquelado", activa=True))
    db_session.commit()
    r = _escanear(api, o["id"], "troquelado")
    assert r.status_code == 400 and "Falta la máquina" in r.json()["detail"]


def test_rf08_impresion_exige_maquina_y_recibe_los_colores_por_el_escaneo(api, db_session, maquinas):
    """DOC: RF-08 impresión con operario, máquina y fecha, y los colores empleados.
    SISTEMA: sin máquina se rechaza (400); con máquina guarda impresion_maquina; los colores entran por el escaneo.
    """
    doc_dice(PT, "RF-08", "impresión", "operario, máquina y fecha", "colores")

    cliente = _cliente(api)
    o = _orden_impresa(api, cliente["id"])
    assert _paso(api, maquinas, o["id"], "extrusion").status_code == 201

    sin = _escanear(api, o["id"], "impresion", operario="Operario Prensa")
    assert sin.status_code == 400, sin.text
    assert "Falta la máquina" in sin.json()["detail"]
    assert [p.etapa for p in _pases_db(db_session, o["id"])] == ["extrusion"]   # el rechazo no registró nada

    con = _paso(api, maquinas, o["id"], "impresion", operario="Operario Prensa", colores=["rojo", " azul ", ""])
    assert con.status_code == 201, con.text
    assert con.json()["maquina"]["id"] == maquinas["imp"]["id"]

    ot = _orden_db(db_session, o["id"])
    assert ot.impresion_maquina == maquinas["imp"]["nombre"]
    assert ot.operador_impresion == "Operario Prensa"
    assert ot.fecha_impresion == date.today()
    assert _pases_db(db_session, o["id"])[-1].maquina_id == maquinas["imp"]["id"]
    assert api.get(f"/api/ordenes/{o['id']}").json()["impresion_colores"] == ["rojo", "azul"]


def test_rf09_troquelado_registra_operario_maquina_y_fecha(api, db_session, maquinas):
    """DOC: RF-09 troquelado con operario, máquina y fecha.
    SISTEMA: guarda operario, fecha y la máquina elegida (en la ficha y en el pase); sin máquina se rechaza.
    """
    doc_dice(PT, "RF-09", "troquelado", "operario, máquina y fecha")

    cliente = _cliente(api)
    o = _orden_impresa(api, cliente["id"])
    for etapa in ("extrusion", "impresion"):
        assert _paso(api, maquinas, o["id"], etapa).status_code == 201

    sin = _escanear(api, o["id"], "troquelado", operario="Operario Troquel")
    assert sin.status_code == 400 and "Falta la máquina" in sin.json()["detail"]
    r = _paso(api, maquinas, o["id"], "troquelado", operario="Operario Troquel")
    assert r.status_code == 201, r.text
    assert r.json()["maquina"]["id"] == maquinas["tro"]["id"]
    assert r.json()["pase"]["maquina_id"] == maquinas["tro"]["id"]

    ot = _orden_db(db_session, o["id"])
    assert ot.operador_troquelado == "Operario Troquel"
    assert ot.fecha_troquelado == date.today()
    assert ot.troquelado_maquina == maquinas["tro"]["nombre"]
    assert _pases_db(db_session, o["id"])[-1].maquina_id == maquinas["tro"]["id"]


def test_rf10_un_operario_registra_solo_la_etapa_que_tiene_asignada(api, como, db_session, maquinas, admin):
    """DOC: RF-10 cada operario completa únicamente los datos de la etapa que ejecuta; queda quién y cuándo.
    SISTEMA: un operario con `etapa_asignada` recibe 403 si escanea otra etapa y 201 en la suya; queda quién (el
    `operario` del body si viene, si no el del token) y cuándo; el admin la asigna o la quita por /api/admin/usuarios;
    sin etapa asignada (cuenta de oficina) puede cualquiera.
    """
    doc_dice(PT, "RF-10", "únicamente los datos de la etapa", "el usuario que los cargó", "el momento")

    op_impresion = _usuario(db_session, "impresor", "operario", apellido="Impresor", etapa_asignada="impresion")
    cliente = _cliente(api)
    o = _orden_impresa(api, cliente["id"])
    assert _paso(api, maquinas, o["id"], "extrusion").status_code == 201      # la carga el admin

    como("operario", op_impresion)
    ajena = _paso(api, maquinas, o["id"], "extrusion", confirmar=True)
    assert ajena.status_code == 403, ajena.text
    assert ajena.json()["detail"] == "Tu usuario sólo registra impresión: no podés registrar extrusión."
    propia = _paso(api, maquinas, o["id"], "impresion", operario="Tablet Compartida")
    assert propia.status_code == 201, propia.text
    sin_body = _paso(api, maquinas, o["id"], "troquelado")
    assert sin_body.status_code == 403

    ot = _orden_db(db_session, o["id"])
    assert ot.operador_impresion == "Tablet Compartida"          # con body → el del body
    assert ot.fecha_impresion == date.today()
    pase = _pases_db(db_session, o["id"])[-1]
    assert pase.etapa == "impresion" and pase.created_by == op_impresion["id"]   # la cuenta que cargó
    assert pase.created_at is not None                                           # y cuándo

    # Sin etapa asignada puede cualquiera; el admin la asigna y la quita desde la gestión de usuarios.
    libre = _usuario(db_session, "libre", "operario", apellido="Libre")
    como("operario", libre)
    r = _paso(api, maquinas, o["id"], "troquelado")
    assert r.status_code == 201, r.text
    assert _orden_db(db_session, o["id"]).operador_troquelado == libre["nombre_completo"]   # sin body → el del token

    como("admin")
    r = api.put(f"/api/admin/usuarios/{libre['id']}", json={"etapa_asignada": "extrusion"})
    assert r.status_code == 200 and r.json()["etapa_asignada"] == "extrusion"
    r = api.put(f"/api/admin/usuarios/{libre['id']}", json={"etapa_asignada": ""})
    assert r.status_code == 200 and r.json()["etapa_asignada"] is None


# ══════════════════════════════════════════════════════════════════════════════
# RF-11: verificación y cierre
# ══════════════════════════════════════════════════════════════════════════════

def test_rf11_el_cierre_exige_la_verificacion_con_constancia_de_quien_y_cuando(api, como, db_session, maquinas):
    """DOC: RF-11 verificación del responsable antes de terminar la orden, con constancia de quién y cuándo.
    SISTEMA: cierre con responsable sin verificar → 409; verificada, cierra y la orden guarda quién verificó y cuándo.
    """
    doc_dice(PT, "RF-11", "verificación del responsable de producción", "antes de dar una orden por terminada",
             "quién verificó y cuándo")

    responsable = _usuario(db_session, "responsable", "operario", apellido="Responsable")
    cliente = _cliente(api)
    o = _orden_impresa(api, cliente["id"], responsable_id=responsable["id"])
    _recorrer(api, maquinas, o["id"])

    cierre = _escanear(api, o["id"], "finalizado")
    assert cierre.status_code == 409, cierre.text
    assert "no está verificada" in cierre.json()["detail"]
    assert _orden_db(db_session, o["id"]).estado == "en_proceso"

    como("operario", responsable)
    v = api.post(f"/api/ordenes/{o['id']}/verificar")
    assert v.status_code == 200, v.text
    assert v.json()["verificado_por"] == responsable["id"]
    assert v.json()["verificado_por_nombre"] == responsable["nombre_completo"]
    assert v.json()["verificado_en"] is not None

    como("admin")
    cierre2 = _escanear(api, o["id"], "finalizado")
    assert cierre2.status_code == 201, cierre2.text
    assert cierre2.json()["estado_orden"] == "completada"
    ot = _orden_db(db_session, o["id"])
    assert ot.verificado_por == responsable["id"] and ot.verificado_en is not None


def test_rf11_solo_el_responsable_de_la_orden_puede_verificarla(api, como, db_session):
    """DOC: RF-11 «verificación del responsable de producción sobre las etapas cargadas».
    SISTEMA (esperado por la tesis): un usuario que no es el responsable de la orden NO puede verificarla.
    """
    doc_dice(PT, "RF-11", "verificación del responsable de producción")
    responsable = _usuario(db_session, "responsable", "operario", apellido="Responsable")
    otro = _usuario(db_session, "otro", "operario", apellido="Otro")
    cliente = _cliente(api)
    o = _orden(api, cliente["id"], responsable_id=responsable["id"])

    como("operario", otro)
    v = api.post(f"/api/ordenes/{o['id']}/verificar")
    assert v.status_code == 403, f"verificó un usuario que no es el responsable: {v.status_code} {v.text}"


# ══════════════════════════════════════════════════════════════════════════════
# RF-12 .. RF-15: consulta y reportes
# ══════════════════════════════════════════════════════════════════════════════

def test_rf12_consulta_por_numero_y_por_lote(api):
    """DOC: RF-12 (línea 249) consultar estado y avance de una orden por su número o su lote.
    SISTEMA: lo hace: /api/ordenes?search=<número> y /api/trazabilidad?lote=<lote> devuelven la orden con su estado.
    """
    doc_dice(PT, "RF-12", "su número o de su lote de trazabilidad")

    cliente = _cliente(api)
    o = _orden(api, cliente["id"])
    lote = _escanear(api, o["id"], "extrusion").json()["lote"]

    por_numero = api.get("/api/ordenes", params={"search": o["numero"]}).json()
    assert [x["id"] for x in por_numero["data"]] == [o["id"]]
    assert por_numero["data"][0]["estado"] == "en_proceso"

    por_lote = api.get("/api/trazabilidad", params={"lote": lote})
    assert por_lote.status_code == 200
    ordenes = por_lote.json()["ordenes"]
    assert [x["id"] for x in ordenes] == [o["id"]]
    assert ordenes[0]["numero"] == o["numero"] and ordenes[0]["estado"] == "en_proceso"
    # El listado de órdenes no busca por lote: sólo por número o cliente.
    assert api.get("/api/ordenes", params={"search": lote}).json()["total"] == 0


def test_rf13_la_fecha_estimada_usa_el_historial_y_el_plazo_de_referencia(api, maquinas):
    """DOC: RF-13 calcula la fecha estimada con los tiempos reales de las etapas registradas y de las órdenes anteriores.
    SISTEMA: toda orden abierta se estima: la sin escaneos por la carga de la planta, la escaneada con el promedio
    de las cerradas y, donde una etapa nunca se midió, con el plazo de referencia marcado `estimacion_provisoria`.
    """
    doc_dice(PT, "RF-13", "fecha estimada de finalización", "órdenes anteriores")

    rango = {"desde": "2001-03-01", "hasta": "2001-03-31"}
    f = {"fecha": "2001-03-10"}
    cliente = _cliente(api)
    sin_escaneos = _orden(api, cliente["id"], **f)
    x = _orden_impresa(api, cliente["id"], **f)

    # a) con escaneos pero sin historial: se estima con el plazo de referencia, marcada provisoria.
    assert _paso(api, maquinas, x["id"], "extrusion").status_code == 201
    r = api.get("/api/reportes/estimaciones", params=rango).json()
    assert r["hay_historial"] is False and r["promedios_etapa"] == {}
    por_id = {fila["id"]: fila for fila in r["ordenes"]}
    assert por_id[sin_escaneos["id"]]["iniciada"] is False and por_id[sin_escaneos["id"]]["fecha_estimada"]
    assert por_id[x["id"]]["fecha_estimada"] is not None
    assert por_id[x["id"]]["estimacion_provisoria"] is True
    assert por_id[x["id"]]["etapas_provisorias"] == ["extrusion", "impresion", "troquelado"]

    # b) historial PARCIAL: una orden cerrada sin impresión (envase liso) mide extrusión y troquelado, no impresión.
    liso = _orden(api, cliente["id"], **f)
    assert _paso(api, maquinas, liso["id"], "extrusion").status_code == 201
    assert _paso(api, maquinas, liso["id"], "troquelado").status_code == 201
    assert _escanear(api, liso["id"], "finalizado").status_code == 201
    r = api.get("/api/reportes/estimaciones", params=rango).json()
    assert r["hay_historial"] is True
    assert sorted(r["promedios_etapa"]) == ["extrusion", "troquelado"]
    fila = {fila["id"]: fila for fila in r["ordenes"]}[x["id"]]
    assert fila["fecha_estimada"] is not None
    assert fila["etapas_provisorias"] == ["impresion"]           # sólo la que nunca se midió

    # c) historial COMPLETO: la estimación deja de ser provisoria.
    completo = _orden_impresa(api, cliente["id"], **f)
    _recorrer(api, maquinas, completo["id"])
    assert _escanear(api, completo["id"], "finalizado").status_code == 201
    r = api.get("/api/reportes/estimaciones", params=rango).json()
    assert sorted(r["promedios_etapa"]) == ["extrusion", "impresion", "troquelado"]
    fila = {fila["id"]: fila for fila in r["ordenes"]}[x["id"]]
    assert fila["estimacion_provisoria"] is False and fila["fecha_estimada"] is not None


def test_rf14_una_orden_completada_sin_fecha_comprometida_no_entra_en_el_cumplimiento(api):
    """DOC: RF-14 (línea 251) cumplimiento de plazos comparando fecha comprometida con la entrega efectiva.
    SISTEMA: las completadas SIN fecha comprometida no entran al cálculo (sí a «completadas»); las con plazo se miden.
    """
    doc_dice(PT, "RF-14", "cumplimiento de plazos", "fecha comprometida", "entrega efectiva")

    rango = {"desde": "2001-04-01", "hasta": "2001-04-30"}
    cliente = _cliente(api)
    base = {"estado": "completada", "fecha": "2001-04-02"}
    a_tiempo = _orden(api, cliente["id"], **base, fecha_comprometida="2001-04-20", fecha_entrega="2001-04-15")
    sin_plazo = _orden(api, cliente["id"], **base, fecha_entrega="2001-04-10")
    tarde = _orden(api, cliente["id"], **base, fecha_comprometida="2001-04-05", fecha_entrega="2001-04-12")
    assert sin_plazo["fecha_comprometida"] is None

    r = api.get("/api/reportes/resumen", params=rango).json()
    assert r["completadas"] == 3                  # las tres son completadas…
    assert r["muestras_a_tiempo"] == 2            # …pero sólo dos tienen plazo y entran al cálculo
    assert r["en_termino"] == 1
    assert r["pct_a_tiempo"] == 50.0
    assert a_tiempo["fecha_comprometida"] == "2001-04-20" and tarde["fecha_comprometida"] == "2001-04-05"


def test_rf15_esperas_por_etapa_maquina_turno_y_mes(api, db_session, maquinas):
    """DOC: RF-15 tiempos de espera acumulados por etapa, máquina y período.
    SISTEMA: /api/reportes/esperas agrupa por etapa, por máquina (cada etapa registra la suya), por turno y por mes.
    """
    doc_dice(PT, "RF-15", "etapa, máquina y período", "cuellos de botella")

    rango = {"desde": "2001-05-01", "hasta": "2001-05-31"}
    cliente = _cliente(api)
    o = _orden_impresa(api, cliente["id"], fecha="2001-05-10")
    _recorrer(api, maquinas, o["id"])

    por_etapa = api.get("/api/reportes/esperas", params={**rango, "agrupar": "etapa"}).json()
    assert {f["clave"]: f["pases"] for f in por_etapa["filas"]} == {"extrusion": 1, "impresion": 1}
    assert por_etapa["cuello"] in ("extrusion", "impresion")

    por_maquina = api.get("/api/reportes/esperas", params={**rango, "agrupar": "maquina"}).json()
    assert {f["clave"]: f["pases"] for f in por_maquina["filas"]} == {
        str(maquinas["ext"]["id"]): 1, str(maquinas["imp"]["id"]): 1}
    assert {f["etiqueta"] for f in por_maquina["filas"]} == {maquinas["ext"]["nombre"], maquinas["imp"]["nombre"]}

    por_turno = api.get("/api/reportes/esperas", params={**rango, "agrupar": "turno"}).json()
    assert sum(f["pases"] for f in por_turno["filas"]) == 2
    assert {f["clave"] for f in por_turno["filas"]} <= {"manana", "tarde", "noche"}

    mes = _pases_db(db_session, o["id"])[0].created_at.strftime("%Y-%m")
    por_mes = api.get("/api/reportes/esperas", params={**rango, "agrupar": "mes"}).json()
    assert {f["clave"]: f["pases"] for f in por_mes["filas"]} == {mes: 2}
    assert por_mes["cuello"] is None


# ══════════════════════════════════════════════════════════════════════════════
# RF-16: rehacer
# ══════════════════════════════════════════════════════════════════════════════

def test_rf16_rehacer_crea_otra_orden_y_deja_la_original_intacta(api):
    """DOC: RF-16 (línea 253) registrar que una orden debe rehacerse, conservando la producción original.
    SISTEMA: crea una orden NUEVA con rehace_a_id; la original conserva operarios, fechas, lote y pases, sólo suma la marca de rehacer.
    """
    doc_dice(PT, "RF-16", "rehacerse", "conservando el registro de la producción original")

    cliente = _cliente(api)
    o = _orden(api, cliente["id"], cantidad=500, extrusion_ancho=30.0, fecha_comprometida="2031-01-15")
    assert _escanear(api, o["id"], "extrusion", operario="Op Original").status_code == 201
    antes = api.get(f"/api/ordenes/{o['id']}").json()

    r = api.post(f"/api/ordenes/{o['id']}/rehacer", json={"motivo": "Impresión corrida"})
    assert r.status_code == 201, r.text
    nueva, original = r.json()["nueva"], r.json()["original"]

    assert nueva["id"] != o["id"] and nueva["numero"] != o["numero"]
    assert nueva["rehace_a_id"] == o["id"]
    assert nueva["estado"] == "pendiente"
    assert nueva["cantidad"] == 500 and nueva["extrusion_ancho"] == 30.0     # hereda la especificación
    assert nueva["lote"] is None and nueva["operador_extrusion"] is None     # y nada de lo producido
    assert nueva["fecha_extrusion"] is None and nueva["fecha_comprometida"] is None

    despues = api.get(f"/api/ordenes/{o['id']}").json()
    assert despues["rehacer"] is True and despues["rehacer_motivo"] == "Impresión corrida"
    marcas = {"rehacer", "rehacer_motivo", "rehacer_en", "rehacer_por", "rehacer_por_nombre", "updated_at"}
    assert {k: v for k, v in despues.items() if k not in marcas} == {k: v for k, v in antes.items() if k not in marcas}
    assert despues["operador_extrusion"] == "Op Original" and despues["lote"] == antes["lote"]
    assert original["estado"] == "en_proceso"


# ══════════════════════════════════════════════════════════════════════════════
# RF-17 .. RF-19: stock
# ══════════════════════════════════════════════════════════════════════════════

def test_rf17_items_de_stock_con_unidad_existencia_y_minimo(api):
    """DOC: RF-17 (línea 254) ítems de stock de insumos y producto terminado, con unidad, existencia actual y mínima.
    SISTEMA: lo hace: se crean con unidad, stock_actual y stock_minimo, de tipo insumo y de producto terminado, y se leen del listado.
    """
    doc_dice(PT, "RF-17", "insumos y de producto terminado", "su unidad", "existencia actual", "existencia mínima")

    r1 = api.post("/api/stock", json={"nombre": f"{PREFIJO} Resina", "tipo": "insumo", "unidad": "kg",
                                      "stock_actual": 100, "stock_minimo": 20})
    r2 = api.post("/api/stock", json={"nombre": f"{PREFIJO} Bolsa terminada", "tipo": "producto_terminado",
                                      "unidad": "un", "stock_actual": 5, "stock_minimo": 2})
    assert (r1.status_code, r2.status_code) == (201, 201), (r1.text, r2.text)
    assert (r1.json()["unidad"], r1.json()["stock_actual"], r1.json()["stock_minimo"]) == ("kg", 100.0, 20.0)
    assert (r2.json()["tipo"], r2.json()["unidad"], r2.json()["stock_actual"], r2.json()["stock_minimo"]) == (
        "producto_terminado", "un", 5.0, 2.0)

    listado = api.get("/api/stock", params={"search": PREFIJO}).json()["data"]
    assert {i["nombre"]: i["tipo"] for i in listado} == {
        f"{PREFIJO} Resina": "insumo", f"{PREFIJO} Bolsa terminada": "producto_terminado"}


def test_rf18_movimientos_ingreso_egreso_y_ajuste_con_el_saldo_resultante(api):
    """DOC: RF-18 (línea 255) movimientos de ingreso, egreso y ajuste conservando la existencia resultante de cada uno.
    SISTEMA: lo hace; cada movimiento guarda stock_anterior y stock_resultante correctos, y un egreso de más se rechaza (400).
    """
    doc_dice(PT, "RF-18", "ingreso, egreso y ajuste", "existencia resultante")

    item = api.post("/api/stock", json={"nombre": f"{PREFIJO} Tinta", "tipo": "insumo", "unidad": "kg",
                                        "stock_actual": 100, "stock_minimo": 0}).json()

    def mov(tipo, cantidad):
        r = api.post(f"/api/stock/{item['id']}/movimientos",
                     json={"stock_item_id": item["id"], "tipo": tipo, "cantidad": cantidad, "motivo": "prueba"})
        return r

    r = mov("ingreso", 50)
    assert r.status_code == 201, r.text
    assert (r.json()["stock_anterior"], r.json()["stock_resultante"]) == (100.0, 150.0)
    r = mov("egreso", 30)
    assert (r.json()["stock_anterior"], r.json()["stock_resultante"]) == (150.0, 120.0)
    r = mov("ajuste", 80)
    assert (r.json()["stock_anterior"], r.json()["stock_resultante"]) == (120.0, 80.0)
    de_mas = mov("egreso", 1000)
    assert de_mas.status_code == 400 and "Stock insuficiente" in de_mas.json()["detail"]

    kardex = api.get(f"/api/stock/{item['id']}/movimientos").json()["data"]
    assert sorted((m["tipo"], m["stock_resultante"]) for m in kardex) == sorted(
        [("ingreso", 100.0), ("ingreso", 150.0), ("egreso", 120.0), ("ajuste", 80.0)])
    saldo = [i for i in api.get("/api/stock", params={"search": f"{PREFIJO} Tinta"}).json()["data"]][0]
    assert saldo["stock_actual"] == 80.0


def test_rf19_al_cruzar_el_minimo_hay_una_alerta_por_cada_admin_y_no_se_repite(api, db_session):
    """DOC: RF-19 (línea 256) alertar sobre los ítems cuya existencia esté por debajo de su mínimo.
    SISTEMA: al CRUZAR el mínimo se genera UNA alerta, materializada como una notificación por cada admin activo; un segundo egreso estando ya debajo no crea otra.
    """
    doc_dice(PT, "RF-19", "por debajo de su mínimo")

    nombre = f"{PREFIJO} Solvente"
    titulo = f"Stock bajo mínimo: {nombre}"
    item = api.post("/api/stock", json={"nombre": nombre, "tipo": "insumo", "unidad": "lt",
                                        "stock_actual": 20, "stock_minimo": 10}).json()

    def notificaciones():
        filas = db_session.execute(text(
            "SELECT user_id, count(*) FROM notificaciones WHERE titulo = :t GROUP BY user_id"), {"t": titulo}).fetchall()
        return {u: n for u, n in filas}

    def egreso(cantidad):
        r = api.post(f"/api/stock/{item['id']}/movimientos",
                     json={"stock_item_id": item["id"], "tipo": "egreso", "cantidad": cantidad, "motivo": "prueba"})
        assert r.status_code == 201, r.text

    assert notificaciones() == {}                       # por encima del mínimo: nada
    egreso(15)                                          # 20 → 5: cruza el mínimo
    admins = {r[0] for r in db_session.execute(text("SELECT id FROM users WHERE role = 'admin' AND is_active")).fetchall()}
    primera = notificaciones()
    assert set(primera) == admins
    assert all(n == 1 for n in primera.values())        # una por admin, ninguna duplicada
    assert db_session.execute(text("SELECT count(DISTINCT tipo) FROM notificaciones WHERE titulo = :t"),
                              {"t": titulo}).scalar() == 1

    egreso(2)                                           # 5 → 3: ya estaba debajo
    assert notificaciones() == primera                  # no se crea otra
    alertas = api.get("/api/stock/alertas").json()
    assert item["id"] in [i["id"] for i in alertas]


# ══════════════════════════════════════════════════════════════════════════════
# RF-20 .. RF-21: seguridad y auditoría
# ══════════════════════════════════════════════════════════════════════════════

def test_rf20_las_acciones_de_cada_rol_se_aplican_tambien_a_las_razones_sociales(api, como, db_session):
    """DOC: RF-20 habilitar las vistas y acciones que corresponden al rol de cada usuario.
    SISTEMA: el operario recibe 403 al crear un cliente Y al crear o editar razones sociales (piden `clientes:crear` /
    `clientes:editar`); un usuario con esas acciones (rol user) las crea (201) y edita (200).
    """
    doc_dice(PT, "RF-20", "autenticar", "que corresponden a su rol")

    op = _usuario(db_session, "operario", "operario", apellido="Limitado")
    comercial = _usuario(db_session, "comercial", "user", apellido="Comercial")

    como("operario", op)
    cliente = api.post("/api/clientes", json={"marca": f"{PREFIJO} Intruso"})
    assert cliente.status_code == 403, cliente.text
    assert cliente.json()["detail"] == "Sin permiso para: clientes:crear"
    rs = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Fantasma SA"})
    assert rs.status_code == 403, rs.text
    assert rs.json()["detail"] == "Sin permiso para: clientes:crear"

    como("user", comercial)
    rs = api.post("/api/razones-sociales", json={"razon_social": f"{PREFIJO} Legitima SA"})
    assert rs.status_code == 201, rs.text
    editada = api.put(f"/api/razones-sociales/{rs.json()['id']}", json={"cuit": "30-99999999-9"})
    assert editada.status_code == 200, editada.text
    assert editada.json()["cuit"] == "30-99999999-9"

    como("operario", op)
    sin_permiso = api.put(f"/api/razones-sociales/{rs.json()['id']}", json={"cuit": "30-11111111-1"})
    assert sin_permiso.status_code == 403
    assert sin_permiso.json()["detail"] == "Sin permiso para: clientes:editar"


def test_rf21_crear_un_cliente_deja_una_fila_de_auditoria(api, admin, db_session, request):
    """DOC: RF-21 (línea 258) bitácora de auditoría con usuario, fecha y detalle de cada alta, modificación y baja.
    SISTEMA: crear un cliente deja exactamente una fila en audit_log con usuario, fecha y detalle.
    """
    doc_dice(PT, "RF-21", "bitácora de auditoría", "alta, modificación y baja")

    c = _cliente(api)
    db_session.expire_all()
    filas = (db_session.query(AuditLog)
             .filter(AuditLog.entidad == "cliente", AuditLog.entidad_id == c["id"], AuditLog.accion == "crear",
                     AuditLog.created_at >= request.node.inicio_db).all())
    assert len(filas) == 1
    fila = filas[0]
    assert fila.user_id == admin["id"] and fila.user_email == admin["email"]
    assert fila.created_at is not None
    assert fila.descripcion.startswith("Creó cliente") and PREFIJO in fila.descripcion
    assert fila.datos["marca"] == f"{PREFIJO} Marca"
