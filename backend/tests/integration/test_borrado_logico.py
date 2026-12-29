"""Borrado lógico: lo que se borra deja de verse en TODO el sistema, y no se pierde.

El riesgo de un borrado lógico es olvidarse de un listado o de una suma. Por eso
la primera prueba no revisa pantallas una por una: recorre todas las rutas de
lectura que tiene el sistema, así la que se agregue mañana también queda cubierta.
"""
import uuid

import pytest
from sqlalchemy import text

# Cambian solas o cuentan justamente lo que pasó: no pueden volver a como estaban.
FUERA = ("/api/auditoria", "/api/admin/auditoria", "/api/notificaciones",
         "/api/produccion/version", "/health", "/")


def _crear(api, ruta, **datos):
    r = api.post(ruta, json=datos)
    assert r.status_code in (200, 201), f"{ruta}: {r.text}"
    return r.json()


def _borrar(api, ruta):
    r = api.delete(ruta)
    assert r.status_code == 204, f"{ruta}: {r.text}"


@pytest.fixture()
def cargado(api, db_session):
    """Un cliente con un documento de cada tipo. Al final se saca de verdad."""
    marca = f"BORRADO-{uuid.uuid4().hex[:8]}"
    c = _crear(api, "/api/clientes", marca=marca, localidad="Córdoba")
    p = _crear(api, f"/api/clientes/{c['id']}/productos", nombre=f"Agua {marca}", volumen_cantidad=500, volumen_unidad="ml")
    o = _crear(api, "/api/ordenes", cliente_id=c["id"], cliente_producto_id=p["id"], cantidad=100,
               estado="en_proceso", fecha="2026-01-10", fecha_comprometida="2026-01-20")
    f = _crear(api, "/api/facturas", cliente_id=c["id"], orden_trabajo_id=o["id"], subtotal=1000)
    datos = {
        "marca": marca, "cliente": c, "producto": p, "orden": o, "factura": f,
        "presupuesto": _crear(api, "/api/presupuestos", cliente_id=c["id"], items=[
            {"descripcion": "x", "cantidad": 1, "precio_unitario": 10}]),
        "remito": _crear(api, "/api/remitos", cliente_id=c["id"], items=[
            {"descripcion": "x", "cantidad": 1, "unidad": "un", "orden_trabajo_id": o["id"]}]),
        "cobranza": _crear(api, "/api/cobranzas", cliente_id=c["id"], importe=500, medio="efectivo", factura_id=f["id"]),
    }
    yield datos
    db_session.rollback()
    for tabla in ("cobranzas", "facturas", "presupuestos", "remitos", "ordenes_trabajo"):
        db_session.execute(text(f"DELETE FROM {tabla} WHERE cliente_id = :c"), {"c": c["id"]})
    db_session.execute(text("DELETE FROM clientes WHERE id = :c"), {"c": c["id"]})
    db_session.commit()


def _pantallas(api) -> dict:
    """Lo que contesta cada lectura del sistema que no necesita un id."""
    rutas = [r for r, m in api.app.openapi()["paths"].items() if "get" in m and "{" not in r and r not in FUERA]
    fotos = {}
    for ruta in rutas:
        # Los listados, enteros: lo borrado podría estar en otra página.
        r = api.get(ruta, params={"per_page": 100})
        if r.headers.get("content-type", "").startswith("application/json"):
            fotos[ruta] = (r.status_code, r.json())
    return fotos


def _ocultos(db, tabla, campo, valor):
    return db.execute(text(f"SELECT borrado_en, borrado_por FROM {tabla} WHERE {campo} = :v"), {"v": valor}).all()


def test_lo_borrado_no_aparece_ni_suma_en_ninguna_pantalla(api, request):
    antes = _pantallas(api)
    d = request.getfixturevalue("cargado")
    con_datos = _pantallas(api)
    cambiaron = {r for r in antes if antes[r] != con_datos[r]}
    # Que la prueba pruebe algo: con los datos cargados, estas tienen que cambiar.
    for ruta in ("/api/clientes", "/api/ordenes", "/api/facturas", "/api/cobranzas", "/api/remitos",
                 "/api/presupuestos", "/api/dashboard/stats", "/api/produccion/tablero"):
        assert ruta in cambiaron, f"{ruta} no cambió al cargar datos: {sorted(cambiaron)}"

    _borrar(api, f"/api/facturas/{d['factura']['id']}")
    _borrar(api, f"/api/presupuestos/{d['presupuesto']['id']}")
    _borrar(api, f"/api/clientes/{d['cliente']['id']}")

    despues = _pantallas(api)
    assert {r: despues[r] for r in antes if despues[r] != antes[r]} == {}


def test_borrar_un_cliente_oculta_lo_suyo_y_lo_guarda(api, admin, cargado, db_session):
    cid = cargado["cliente"]["id"]
    _borrar(api, f"/api/clientes/{cid}")

    for ruta in (f"/api/clientes/{cid}", f"/api/ordenes/{cargado['orden']['id']}",
                 f"/api/remitos/{cargado['remito']['id']}"):
        assert api.get(ruta).status_code == 404, ruta
    assert api.delete(f"/api/clientes/{cid}").status_code == 404

    filas = _ocultos(db_session, "clientes", "id", cid)
    for tabla in ("cliente_productos", "ordenes_trabajo", "remitos", "cobranzas"):
        filas += _ocultos(db_session, tabla, "cliente_id", cid)
    # Siguen las cinco, con la misma marca y quién fue: así se pueden recuperar juntas.
    assert len(filas) == 5
    assert len({f.borrado_en for f in filas}) == 1 and filas[0].borrado_en is not None
    assert {f.borrado_por for f in filas} == {admin["id"]}


def test_lo_que_ya_estaba_borrado_conserva_su_propia_marca(api, cargado, db_session):
    oid = cargado["orden"]["id"]
    _borrar(api, f"/api/ordenes/{oid}")
    primera = _ocultos(db_session, "ordenes_trabajo", "id", oid)[0].borrado_en
    db_session.rollback()
    _borrar(api, f"/api/clientes/{cargado['cliente']['id']}")
    assert _ocultos(db_session, "ordenes_trabajo", "id", oid)[0].borrado_en == primera
    assert _ocultos(db_session, "clientes", "id", cargado["cliente"]["id"])[0].borrado_en > primera


def test_la_factura_de_un_cliente_borrado_dice_de_quien_era_y_se_puede_cobrar(api, cargado):
    fid = cargado["factura"]["id"]
    _borrar(api, f"/api/clientes/{cargado['cliente']['id']}")

    lista = {f["id"]: f for f in api.get("/api/facturas", params={"per_page": 100}).json()["data"]}
    for f in (lista[fid], api.get(f"/api/facturas/{fid}").json()):
        assert f["cliente_nombre"] == cargado["marca"]
        assert f["orden_numero"] == cargado["orden"]["numero"]

    # El formulario manda todo, también el cliente que ya no está.
    r = api.put(f"/api/facturas/{fid}", json={
        "estado": "cobrada", "cliente_id": cargado["cliente"]["id"], "orden_trabajo_id": cargado["orden"]["id"]})
    assert r.status_code == 200 and r.json()["estado"] == "cobrada", r.text


def test_presupuesto_y_cobro_se_pueden_editar_si_se_borro_lo_que_nombran(api, cargado):
    cid = cargado["cliente"]["id"]
    _borrar(api, f"/api/facturas/{cargado['factura']['id']}")
    r = api.put(f"/api/cobranzas/{cargado['cobranza']['id']}", json={
        "observaciones": "ok", "cliente_id": cid, "factura_id": cargado["factura"]["id"]})
    assert r.status_code == 200 and r.json()["factura_numero"] == cargado["factura"]["numero"], r.text

    _borrar(api, f"/api/clientes/{cid}")
    r = api.put(f"/api/presupuestos/{cargado['presupuesto']['id']}", json={"cliente_id": cid, "observaciones": "ok"})
    assert r.status_code == 200 and r.json()["cliente_nombre"] == cargado["marca"], r.text


def test_remito_se_puede_editar_si_se_borro_su_orden(api, cargado):
    rid, oid = cargado["remito"]["id"], cargado["orden"]["id"]
    _borrar(api, f"/api/ordenes/{oid}")
    item = {"descripcion": "x", "cantidad": 2, "unidad": "un", "orden_trabajo_id": oid}
    r = api.put(f"/api/remitos/{rid}", json={"items": [item]})
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["orden_numero"] == cargado["orden"]["numero"]
    # Pero uno nuevo no la puede elegir.
    r = api.post("/api/remitos", json={"cliente_id": cargado["cliente"]["id"], "items": [item]})
    assert r.status_code == 404


def test_la_orden_sigue_diciendo_que_presentacion_llevaba(api, cargado):
    cid, oid = cargado["cliente"]["id"], cargado["orden"]["id"]
    _borrar(api, f"/api/clientes/{cid}/productos/{cargado['producto']['id']}")
    assert api.get(f"/api/clientes/{cid}").json()["productos"] == []
    assert api.get(f"/api/ordenes/{oid}").json()["producto_nombre"] == cargado["producto"]["nombre"]


def test_no_se_puede_cargar_nada_a_un_cliente_borrado(api, cargado):
    cid = cargado["cliente"]["id"]
    _borrar(api, f"/api/clientes/{cid}")
    for ruta, datos in (
        ("/api/ordenes", {"cantidad": 1}),
        ("/api/facturas", {"subtotal": 1}),
        ("/api/presupuestos", {"items": [{"descripcion": "x", "cantidad": 1, "precio_unitario": 1}]}),
        ("/api/remitos", {"items": [{"descripcion": "x", "cantidad": 1}]}),
        ("/api/cobranzas", {"importe": 1, "medio": "efectivo"}),
        (f"/api/clientes/{cid}/productos", {"nombre": "x"}),
    ):
        assert api.post(ruta, json={"cliente_id": cid, **datos}).status_code in (400, 404), ruta


def test_el_numero_de_una_orden_borrada_no_se_repite(api, cargado):
    _borrar(api, f"/api/ordenes/{cargado['orden']['id']}")
    nueva = _crear(api, "/api/ordenes", cliente_id=cargado["cliente"]["id"], cantidad=1)
    assert int(nueva["numero"][3:]) == int(cargado["orden"]["numero"][3:]) + 1


def test_una_factura_mal_cargada_se_vuelve_a_cargar_con_su_numero(api, cargado, db_session):
    cid, numero = cargado["cliente"]["id"], f"0001-{uuid.uuid4().hex[:24]}"
    mal = _crear(api, "/api/facturas", cliente_id=cid, subtotal=1, numero=numero)
    # Viva, el número sigue siendo de una sola.
    assert api.post("/api/facturas", json={"cliente_id": cid, "subtotal": 1, "numero": numero}).status_code == 409
    _borrar(api, f"/api/facturas/{mal['id']}")
    bien = _crear(api, "/api/facturas", cliente_id=cid, subtotal=2, numero=numero)
    assert bien["numero"] == numero
    # También al corregir el número de una que ya existe.
    _borrar(api, f"/api/facturas/{bien['id']}")
    r = api.put(f"/api/facturas/{cargado['factura']['id']}", json={"numero": numero})
    assert r.status_code == 200 and r.json()["numero"] == numero, r.text
    # Las dos borradas siguen guardadas, cada una con un número distinto.
    viejas = db_session.execute(text("SELECT numero FROM facturas WHERE id IN (:a, :b)"),
                                {"a": mal["id"], "b": bien["id"]}).scalars().all()
    assert len(set(viejas)) == 2 and numero not in viejas and all(len(n) <= 30 for n in viejas)


def test_borrar_una_empresa_la_guarda_y_su_nombre_queda_libre(api, db_session):
    nombre = f"EMPRESA-{uuid.uuid4().hex[:8]} SA"
    rs = _crear(api, "/api/razones-sociales", razon_social=nombre)
    assert api.delete(f"/api/razones-sociales/{rs['id']}").status_code == 200
    assert api.get(f"/api/razones-sociales/{rs['id']}").status_code == 404
    assert _ocultos(db_session, "razones_sociales", "id", rs["id"])[0].borrado_en is not None
    # Una marca nueva no se puede colgar de la borrada.
    assert api.post("/api/clientes", json={"marca": "X", "razon_social_id": rs["id"]}).status_code in (400, 404, 422)
    otra = _crear(api, "/api/razones-sociales", razon_social=nombre)
    assert otra["id"] != rs["id"]
    api.delete(f"/api/razones-sociales/{otra['id']}")
