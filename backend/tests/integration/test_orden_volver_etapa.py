"""Integración: VOLVER unos pasos atrás cuando el operario escaneó de más.

El pedido, en palabras de la planta: «cuando esté cambiando y se equivoque y
necesite volver unos pasos atrás, que pueda hacerlo». Hasta ahora el escaneo
del QR sólo avanzaba: si alguien marcaba troquelado de más, o cerraba la orden
antes de tiempo, la orden quedaba en un lugar donde no estaba y no había forma
de corregirlo sin tocar la base a mano.

«Volver a X» deja la orden PARADA EN X otra vez:

  - todo lo que viene después de X en el recorrido (extrusión → impresión →
    troquelado → finalizado) se deshace: se borran sus pases y se limpian la
    fecha y el operario de la ficha;
  - el último pase de X se reabre, así la orden vuelve a ocupar su lugar en el
    tablero;
  - si la máquina de X ya la tomó OTRA orden, no se pisa: 409;
  - si la orden estaba verificada, la verificación se cae, porque lo que el
    responsable verificó ya no es lo que hay.

Y nada se pierde: los pases borrados quedan enteros en la auditoría.
"""
import pytest

from models import AuditLog, Cliente, Maquina, OrdenTrabajo, PlanProduccion, Role

MARCA = "OTVOLVER TEST SA"

MAQUINAS_TEST = [
    ("PYTEST-VU-VENUS", "Venus Volver",     "impresion", True),
    ("PYTEST-VU-REINA", "ReinaFlex Volver", "impresion", True),
]


def _limpiar(db):
    ids = [c.id for c in db.query(Cliente).filter(Cliente.marca == MARCA).all()]
    if not ids:
        return
    ot_ids = [
        o.id for o in db.query(OrdenTrabajo).filter(OrdenTrabajo.cliente_id.in_(ids)).all()
    ]
    if ot_ids:
        db.query(PlanProduccion).filter(
            PlanProduccion.orden_trabajo_id.in_(ot_ids)
        ).delete(synchronize_session=False)
        db.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(ot_ids)).delete(
            synchronize_session=False
        )
    db.query(Cliente).filter(Cliente.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def maquinas(db_session):
    codigos = [m[0] for m in MAQUINAS_TEST]
    db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).delete(
        synchronize_session=False
    )
    db_session.commit()
    for codigo, nombre, tipo, activa in MAQUINAS_TEST:
        db_session.add(Maquina(codigo=codigo, nombre=nombre, tipo=tipo, activa=activa))
    db_session.commit()
    filas = db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).all()
    try:
        yield {m.codigo: m.id for m in filas}
    finally:
        ids = [m.id for m in filas]
        db_session.query(PlanProduccion).filter(
            PlanProduccion.maquina_id.in_(ids)
        ).delete(synchronize_session=False)
        db_session.query(Maquina).filter(Maquina.codigo.in_(codigos)).delete(
            synchronize_session=False
        )
        db_session.commit()


@pytest.fixture()
def cliente_id(api, db_session):
    _limpiar(db_session)
    r = api.post("/api/clientes", json={"marca": MARCA})
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    try:
        yield cid
    finally:
        _limpiar(db_session)


def _nueva_orden(api, cliente_id, **extra):
    r = api.post("/api/ordenes", json={"cliente_id": cliente_id, "cantidad": 20000, **extra})
    assert r.status_code == 201, r.text
    return r.json()["id"]


@pytest.fixture()
def orden_id(api, cliente_id):
    return _nueva_orden(api, cliente_id)


def _escanear(api, oid, etapa, maquina_id=None):
    body = {"etapa": etapa, "confirmar": True}
    if etapa == "finalizado":
        body["cantidad_producida"] = api.get(f"/api/ordenes/{oid}").json()["cantidad"]
    if maquina_id is not None:
        body["maquina_id"] = maquina_id
    r = api.post(f"/api/ordenes/{oid}/etapa", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _recorrer(api, oid, venus, hasta):
    """Escanea las etapas en orden hasta `hasta` inclusive (impresión en Venus)."""
    for etapa in ("extrusion", "impresion", "troquelado", "finalizado"):
        _escanear(api, oid, etapa, venus if etapa == "impresion" else None)
        if etapa == hasta:
            return


def _volver(api, oid, etapa, **body):
    return api.post(f"/api/ordenes/{oid}/volver-etapa", json={"etapa": etapa, **body})


def _pases(db, oid):
    db.expire_all()
    return (
        db.query(PlanProduccion)
        .filter(PlanProduccion.orden_trabajo_id == oid)
        .order_by(PlanProduccion.id)
        .all()
    )


def _recargar(db, oid) -> OrdenTrabajo:
    db.expire_all()
    return db.get(OrdenTrabajo, oid)


def _ultimo_log(db, oid):
    db.expire_all()
    return (
        db.query(AuditLog)
        .filter(AuditLog.entidad == "orden_trabajo", AuditLog.entidad_id == oid)
        .order_by(AuditLog.id.desc())
        .first()
    )


# ──────────────────────────────────────────────────────────────────────────────
# Volver un paso
# ──────────────────────────────────────────────────────────────────────────────

def test_volver_de_troquelado_a_impresion(api, db_session, orden_id, maquinas):
    """El caso de todos los días: marcó troquelado antes de tiempo."""
    venus = maquinas["PYTEST-VU-VENUS"]
    _recorrer(api, orden_id, venus, hasta="troquelado")

    r = _volver(api, orden_id, "impresion")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["orden_id"] == orden_id
    assert d["numero"]
    assert d["estado_orden"] == "en_proceso"
    assert d["etapa_actual"] == "impresion"
    assert d["deshechas"] == ["troquelado"]
    assert d["desverificada"] is False

    # El pase de troquelado ya no existe; impresión vuelve a estar abierta.
    filas = _pases(db_session, orden_id)
    assert [f.etapa for f in filas] == ["extrusion", "impresion"]
    assert filas[0].estado == "terminada"
    assert filas[1].estado == "en_curso"
    assert filas[1].fecha_fin is None
    assert filas[1].maquina_id == venus

    # La ficha ya no dice que se troqueló; lo de impresión queda como estaba.
    ot = _recargar(db_session, orden_id)
    assert ot.fecha_troquelado is None
    assert ot.operador_troquelado is None
    assert ot.fecha_impresion is not None
    assert ot.operador_impresion
    assert ot.impresion_maquina == "Venus Volver"


def test_no_toca_la_maquina_que_cargo_la_oficina(api, db_session, orden_id, maquinas):
    """`*_maquina` puede venir del paso 0 (la oficina elige la impresora): no
    es un dato del escaneo y deshacer el escaneo no lo borra."""
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="impresion")
    db_session.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).update(
        {"troquelado_maquina": "Lo que cargó la oficina"}
    )
    db_session.commit()
    _escanear(api, orden_id, "troquelado")

    assert _volver(api, orden_id, "impresion").status_code == 200
    assert _recargar(db_session, orden_id).troquelado_maquina == "Lo que cargó la oficina"


def test_reabre_el_ultimo_pase_de_la_etapa(api, db_session, orden_id, maquinas):
    """Si impresión se escaneó dos veces (cambió de máquina), la orden vuelve a
    la ÚLTIMA: es donde estaba de verdad."""
    venus, reina = maquinas["PYTEST-VU-VENUS"], maquinas["PYTEST-VU-REINA"]
    _escanear(api, orden_id, "extrusion")
    _escanear(api, orden_id, "impresion", venus)
    _escanear(api, orden_id, "impresion", reina)
    _escanear(api, orden_id, "troquelado")

    assert _volver(api, orden_id, "impresion").status_code == 200

    filas = [f for f in _pases(db_session, orden_id) if f.etapa == "impresion"]
    assert [(f.maquina_id, f.estado) for f in filas] == [
        (venus, "terminada"), (reina, "en_curso"),
    ]


# ──────────────────────────────────────────────────────────────────────────────
# Volver varios pasos, también desde una orden cerrada
# ──────────────────────────────────────────────────────────────────────────────

def test_volver_varios_pasos_desde_una_orden_cerrada(api, db_session, orden_id, maquinas):
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="finalizado")
    assert _recargar(db_session, orden_id).estado == "completada"

    r = _volver(api, orden_id, "extrusion")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["deshechas"] == ["impresion", "troquelado", "finalizado"]
    assert d["etapa_actual"] == "extrusion"
    assert d["estado_orden"] == "en_proceso"

    ot = _recargar(db_session, orden_id)
    assert ot.estado == "en_proceso"
    assert ot.fecha_cierre is None
    assert ot.operador_cierre is None
    assert ot.fecha_impresion is None and ot.operador_impresion is None
    assert ot.fecha_troquelado is None and ot.operador_troquelado is None
    assert ot.fecha_extrusion is not None and ot.operador_extrusion
    # La impresora elegida no es un dato del escaneo: se queda.
    assert ot.impresion_maquina == "Venus Volver"

    filas = _pases(db_session, orden_id)
    assert [(f.etapa, f.estado) for f in filas] == [("extrusion", "en_curso")]
    assert filas[0].fecha_fin is None


def test_reabrir_borra_lo_que_se_conto_al_cerrar(api, db_session, orden_id, maquinas):
    """La cantidad producida y su constancia son del cierre que se deshizo: si
    quedaran, el cierre siguiente arrancaría con un número que nadie contó."""
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="troquelado")
    r = api.post(f"/api/ordenes/{orden_id}/etapa", json={
        "etapa": "finalizado", "cantidad_producida": 7, "diferencia_constancia": "Se cortó el film",
    })
    assert r.status_code == 201, r.text
    ot = _recargar(db_session, orden_id)
    assert (ot.cantidad_producida, ot.diferencia_constancia) == (7, "Se cortó el film")

    assert _volver(api, orden_id, "troquelado").status_code == 200
    ot = _recargar(db_session, orden_id)
    assert (ot.cantidad_producida, ot.diferencia_constancia) == (None, None)


def test_volver_quita_el_pedido_de_corregir_una_etapa_deshecha(api, db_session, orden_id, maquinas):
    """Devuelta «troquelado» y la orden vuelve a impresión: no hay troquelado
    que corregir. Si lo devuelto sigue hecho, el pedido queda."""
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="troquelado")
    devolver = lambda e: api.post(f"/api/ordenes/{orden_id}/devolver", json={"etapa": e, "motivo": "Mal cargado"})

    assert devolver("troquelado").status_code == 200
    assert _volver(api, orden_id, "impresion").status_code == 200
    assert _recargar(db_session, orden_id).devuelta_etapa is None

    assert devolver("extrusion").status_code == 200
    assert _volver(api, orden_id, "extrusion").status_code == 200
    assert _recargar(db_session, orden_id).devuelta_etapa == "extrusion"


def test_una_orden_cerrada_desde_la_oficina_tambien_se_reabre(
    api, db_session, orden_id, maquinas
):
    """Cerrada a mano (sin escaneo de cierre ni `fecha_cierre`): igual está
    cerrada, y volver a troquelado la vuelve a poner en producción."""
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="troquelado")
    db_session.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).update(
        {"estado": "completada"}
    )
    db_session.commit()

    r = _volver(api, orden_id, "troquelado")
    assert r.status_code == 200, r.text
    assert r.json()["deshechas"] == ["finalizado"]
    assert r.json()["estado_orden"] == "en_proceso"
    filas = _pases(db_session, orden_id)
    assert (filas[-1].etapa, filas[-1].estado) == ("troquelado", "en_curso")


# ──────────────────────────────────────────────────────────────────────────────
# Volver al principio
# ──────────────────────────────────────────────────────────────────────────────

def test_volver_a_sin_arrancar_deshace_todo_y_conserva_el_lote(
    api, db_session, orden_id, maquinas
):
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="finalizado")
    lote = _recargar(db_session, orden_id).lote
    assert lote

    r = _volver(api, orden_id, "sin_arrancar")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["etapa_actual"] is None
    assert d["estado_orden"] == "pendiente"
    assert d["deshechas"] == ["extrusion", "impresion", "troquelado", "finalizado"]

    assert _pases(db_session, orden_id) == []
    ot = _recargar(db_session, orden_id)
    assert ot.estado == "pendiente"
    # El lote es la identidad de trazabilidad del pedido: no se regenera.
    assert ot.lote == lote
    for e in ("extrusion", "impresion", "troquelado"):
        assert getattr(ot, f"fecha_{e}") is None
        assert getattr(ot, f"operador_{e}") is None
    assert ot.fecha_cierre is None and ot.operador_cierre is None


def test_sin_arrancar_con_nada_hecho_da_409(api, orden_id):
    r = _volver(api, orden_id, "sin_arrancar")
    assert r.status_code == 409, r.text
    assert "arranc" in r.json()["detail"].lower()


# ──────────────────────────────────────────────────────────────────────────────
# Órdenes viejas: etapas que constan sólo por la ficha
# ──────────────────────────────────────────────────────────────────────────────

def test_una_etapa_cargada_a_mano_cuenta_como_hecha(api, db_session, orden_id):
    """Las órdenes de antes del escaneo tienen la fecha y no el pase. Para
    volver, «hecha» es tener pase O fecha."""
    from datetime import date

    db_session.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).update({
        "estado": "en_proceso",
        "fecha_extrusion": date(2026, 1, 10), "operador_extrusion": "Juan",
        "fecha_impresion": date(2026, 1, 12), "operador_impresion": "Pedro",
    })
    db_session.commit()

    r = _volver(api, orden_id, "extrusion")
    assert r.status_code == 200, r.text
    assert r.json()["deshechas"] == ["impresion"]

    ot = _recargar(db_session, orden_id)
    assert ot.fecha_impresion is None and ot.operador_impresion is None
    assert ot.fecha_extrusion == date(2026, 1, 10)
    assert ot.operador_extrusion == "Juan"


# ──────────────────────────────────────────────────────────────────────────────
# Lo que no se puede
# ──────────────────────────────────────────────────────────────────────────────

def test_no_se_vuelve_a_una_etapa_que_nunca_paso(api, db_session, orden_id):
    _escanear(api, orden_id, "extrusion")
    r = _volver(api, orden_id, "impresion")
    assert r.status_code == 409, r.text
    assert "impresi" in r.json()["detail"].lower()
    # No tocó nada.
    filas = _pases(db_session, orden_id)
    assert [(f.etapa, f.estado) for f in filas] == [("extrusion", "en_curso")]


def test_si_no_hay_nada_despues_da_409(api, db_session, orden_id, maquinas):
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="impresion")
    r = _volver(api, orden_id, "impresion")
    assert r.status_code == 409, r.text
    assert "deshacer" in r.json()["detail"].lower()
    assert len(_pases(db_session, orden_id)) == 2


def test_orden_cancelada_da_409(api, db_session, orden_id):
    _escanear(api, orden_id, "extrusion")
    _escanear(api, orden_id, "troquelado")
    db_session.query(OrdenTrabajo).filter(OrdenTrabajo.id == orden_id).update(
        {"estado": "cancelada"}
    )
    db_session.commit()
    r = _volver(api, orden_id, "extrusion")
    assert r.status_code == 409, r.text
    assert "cancelada" in r.json()["detail"].lower()
    assert len(_pases(db_session, orden_id)) == 2


@pytest.mark.parametrize("etapa", ["embalaje", "finalizado", ""])
def test_etapa_invalida_da_400(api, orden_id, etapa):
    """`finalizado` tampoco: «volver al cierre» no es volver atrás."""
    r = _volver(api, orden_id, etapa)
    assert r.status_code == 400, r.text


def test_orden_inexistente_da_404(api):
    assert _volver(api, 99999999, "extrusion").status_code == 404


def test_si_la_impresora_la_tomo_otra_orden_da_409(api, db_session, cliente_id, maquinas):
    """No se ponen dos órdenes en la misma máquina en silencio: el operario
    tiene que saber qué orden está ahí ahora."""
    venus = maquinas["PYTEST-VU-VENUS"]
    a = _nueva_orden(api, cliente_id)
    b = _nueva_orden(api, cliente_id)
    _escanear(api, a, "extrusion")
    _escanear(api, b, "extrusion")
    _escanear(api, a, "impresion", venus)
    _escanear(api, a, "troquelado")
    _escanear(api, b, "impresion", venus)   # Venus ahora tiene a B

    r = _volver(api, a, "impresion")
    assert r.status_code == 409, r.text
    detalle = r.json()["detail"]
    assert "Venus Volver" in detalle
    assert _recargar(db_session, b).numero in detalle

    # Nada cambió: A sigue en troquelado y B sigue en Venus.
    assert [(f.etapa, f.estado) for f in _pases(db_session, a)] == [
        ("extrusion", "terminada"), ("impresion", "terminada"), ("troquelado", "en_curso"),
    ]
    assert [(f.etapa, f.estado) for f in _pases(db_session, b)] == [
        ("extrusion", "terminada"), ("impresion", "en_curso"),
    ]


def test_un_pase_colgado_de_una_orden_cerrada_no_ocupa_la_maquina(
    api, db_session, cliente_id, maquinas
):
    """Mismo criterio que el tablero: una orden que ya no está `en_proceso`
    no ocupa la máquina aunque haya quedado un pase abierto."""
    venus = maquinas["PYTEST-VU-VENUS"]
    a = _nueva_orden(api, cliente_id)
    b = _nueva_orden(api, cliente_id)
    _escanear(api, a, "extrusion")
    _escanear(api, b, "extrusion")
    _escanear(api, a, "impresion", venus)
    _escanear(api, a, "troquelado")
    _escanear(api, b, "impresion", venus)
    db_session.query(OrdenTrabajo).filter(OrdenTrabajo.id == b).update(
        {"estado": "completada"}
    )
    db_session.commit()

    r = _volver(api, a, "impresion")
    assert r.status_code == 200, r.text


def test_la_orden_no_queda_en_dos_lugares_a_la_vez(api, db_session, orden_id, maquinas):
    """Si un dato viejo dejó abierto un pase de una etapa ANTERIOR, al reabrir
    X se cierra: el pase abierto es «dónde está la orden», y es uno solo."""
    venus = maquinas["PYTEST-VU-VENUS"]
    _recorrer(api, orden_id, venus, hasta="troquelado")
    db_session.query(PlanProduccion).filter(
        PlanProduccion.orden_trabajo_id == orden_id,
        PlanProduccion.etapa == "extrusion",
    ).update({"estado": "en_curso", "fecha_fin": None})
    db_session.commit()

    assert _volver(api, orden_id, "impresion").status_code == 200
    abiertos = [f.etapa for f in _pases(db_session, orden_id) if f.estado == "en_curso"]
    assert abiertos == ["impresion"]


# ──────────────────────────────────────────────────────────────────────────────
# Verificación (RF-11): lo verificado cambió
# ──────────────────────────────────────────────────────────────────────────────

def test_volver_cae_la_verificacion(api, db_session, cliente_id, admin, maquinas):
    oid = _nueva_orden(api, cliente_id, responsable_id=admin["id"])
    _recorrer(api, oid, maquinas["PYTEST-VU-VENUS"], hasta="troquelado")
    assert api.post(f"/api/ordenes/{oid}/verificar").status_code == 200

    r = _volver(api, oid, "impresion")
    assert r.status_code == 200, r.text
    assert r.json()["desverificada"] is True

    ot = _recargar(db_session, oid)
    assert ot.verificado_en is None
    assert ot.verificado_por is None


# ──────────────────────────────────────────────────────────────────────────────
# Auditoría: lo borrado no se pierde
# ──────────────────────────────────────────────────────────────────────────────

def test_queda_auditado_con_los_pases_borrados(api, db_session, orden_id, maquinas):
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="troquelado")
    troquelado = _pases(db_session, orden_id)[-1]
    id_troquelado = troquelado.id

    r = _volver(api, orden_id, "impresion", motivo="Lo escaneé sin querer")
    assert r.status_code == 200, r.text

    log = _ultimo_log(db_session, orden_id)
    assert log.accion == "volver_etapa"
    assert "impresi" in (log.descripcion or "").lower()
    datos = log.datos
    assert datos["a"] == "impresion"
    assert datos["deshechas"] == ["troquelado"]
    assert datos["motivo"] == "Lo escaneé sin querer"
    assert datos["desverificada"] is False
    assert datos["estado_antes"] == "en_proceso"
    assert datos["estado_despues"] == "en_proceso"
    assert [p["id"] for p in datos["pases_borrados"]] == [id_troquelado]
    assert datos["pases_borrados"][0]["etapa"] == "troquelado"
    assert datos["pases_borrados"][0]["created_by"] is not None


def test_un_motivo_largo_no_rompe_la_auditoria(api, db_session, orden_id):
    """`audit_log.descripcion` es VARCHAR(300): si el motivo fuera ahí, uno
    largo haría fallar el guardado entero. Va en `datos`."""
    _escanear(api, orden_id, "extrusion")
    _escanear(api, orden_id, "troquelado")
    motivo = "x" * 1000

    r = _volver(api, orden_id, "extrusion", motivo=motivo)
    assert r.status_code == 200, r.text
    assert _ultimo_log(db_session, orden_id).datos["motivo"] == motivo


# ──────────────────────────────────────────────────────────────────────────────
# Permiso: el mismo que escanear
# ──────────────────────────────────────────────────────────────────────────────

ROL_SIN_EDITAR = "pytest-sin-editar"


@pytest.fixture()
def pasar_a_sin_editar(api, db_session, admin):
    """Un rol que ve órdenes pero no las edita. Devuelve con qué cambiar el
    usuario del token a mitad del test: antes hay que escanear como admin."""
    from main import app
    from core.security import verify_token

    db_session.query(Role).filter(Role.clave == ROL_SIN_EDITAR).delete()
    db_session.add(Role(clave=ROL_SIN_EDITAR, nombre="Pytest sin editar",
                        vistas=["ordenes"], acciones=["ordenes:ver"], protegido=False))
    db_session.commit()

    def _pasar():
        app.dependency_overrides[verify_token] = lambda: {
            "email": "pytest-sin-editar@test.local", "role": ROL_SIN_EDITAR, "id": None,
        }

    try:
        yield _pasar
    finally:
        app.dependency_overrides[verify_token] = lambda: admin
        db_session.query(Role).filter(Role.clave == ROL_SIN_EDITAR).delete()
        db_session.commit()


def test_sin_permiso_de_editar_da_403(api, db_session, orden_id, pasar_a_sin_editar):
    _escanear(api, orden_id, "extrusion")
    _escanear(api, orden_id, "troquelado")

    pasar_a_sin_editar()
    r = _volver(api, orden_id, "extrusion")
    assert r.status_code == 403, r.text
    assert len(_pases(db_session, orden_id)) == 2


# ──────────────────────────────────────────────────────────────────────────────
# El tablero la muestra donde quedó
# ──────────────────────────────────────────────────────────────────────────────

def _paso(tablero, clave):
    return next(p for p in tablero["pasos"] if p["clave"] == clave)


def test_el_tablero_la_muestra_de_vuelta_en_impresion(api, orden_id, maquinas):
    venus = maquinas["PYTEST-VU-VENUS"]
    _recorrer(api, orden_id, venus, hasta="troquelado")
    assert _volver(api, orden_id, "impresion").status_code == 200

    t = api.get("/api/produccion/tablero").json()
    columna = next(c for c in t["maquinas"] if c["id"] == venus)
    assert columna["orden"] and columna["orden"]["id"] == orden_id

    en_impresion = {o["id"]: o for o in _paso(t, "impresion")["ordenes"]}
    assert orden_id in en_impresion
    assert en_impresion[orden_id]["en_maquina"] is True
    assert orden_id not in {o["id"] for o in _paso(t, "troquelado")["ordenes"]}
    troquelado = next(e for e in t["etapas"] if e["etapa"] == "troquelado")
    assert orden_id not in {o["id"] for o in troquelado["ordenes"]}


def test_el_tablero_saca_de_finalizadas_a_la_orden_reabierta(api, orden_id, maquinas):
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="finalizado")
    assert _volver(api, orden_id, "extrusion").status_code == 200

    t = api.get("/api/produccion/tablero").json()
    assert orden_id not in {o["id"] for o in t["finalizadas"]}
    assert orden_id not in {o["id"] for o in _paso(t, "finalizado")["ordenes"]}
    assert orden_id in {o["id"] for o in _paso(t, "extrusion")["ordenes"]}
    extrusion = next(e for e in t["etapas"] if e["etapa"] == "extrusion")
    assert orden_id in {o["id"] for o in extrusion["ordenes"]}


def test_el_tablero_la_devuelve_a_pendientes(api, orden_id, maquinas):
    _recorrer(api, orden_id, maquinas["PYTEST-VU-VENUS"], hasta="impresion")
    assert _volver(api, orden_id, "sin_arrancar").status_code == 200

    t = api.get("/api/produccion/tablero").json()
    assert orden_id in {o["id"] for o in t["pendientes"]}
    assert orden_id in {o["id"] for o in _paso(t, "orden_trabajo")["ordenes"]}
    columna = next(c for c in t["maquinas"] if c["id"] == maquinas["PYTEST-VU-VENUS"])
    assert not columna["orden"] or columna["orden"]["id"] != orden_id
