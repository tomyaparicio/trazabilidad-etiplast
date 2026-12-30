"""Integración: ÍNDICE DE RIESGO, estimación sin historial y cuellos por TURNO.

OE-3 pide «calcular un índice de riesgo de incumplimiento e identificar los
cuellos de botella comparando etapas, máquinas y turnos»; CU-05 pide informar si
la orden está «en término, en riesgo o demorada»; CU-11 y CU-05/CU-02 piden
estimar también sin historial (plazo de referencia, marcado provisorio) y para
la orden que todavía no empezó (según la carga de la planta).

`hoy` se fija con monkeypatch para que los índices sean exactos.
"""
from datetime import date, datetime, timedelta, timezone

import pytest

from models import Cliente, Maquina, OrdenTrabajo, Parametro, PlanProduccion
from routers import reportes as router_reportes

MARCA = "OTRIESGO TEST SA"
RANGO = {"desde": "2034-01-01", "hasta": "2034-12-31"}
FECHA_OT = date(2034, 6, 1)
T0 = datetime(2034, 6, 1, 12, 0, tzinfo=timezone.utc)   # 09:00 en la planta
HOY = date(2034, 6, 3)
CLAVES = ("turno_manana_desde", "turno_tarde_desde", "turno_noche_desde",
          "umbral_riesgo_pct", "dias_referencia_extrusion",
          "dias_referencia_impresion", "dias_referencia_troquelado")


def _limpiar(db):
    ids = [c.id for c in db.query(Cliente).filter(Cliente.marca == MARCA).all()]
    if ids:
        oids = [o.id for o in db.query(OrdenTrabajo).filter(
            OrdenTrabajo.cliente_id.in_(ids)).all()]
        if oids:
            db.query(PlanProduccion).filter(
                PlanProduccion.orden_trabajo_id.in_(oids)
            ).delete(synchronize_session=False)
        db.query(OrdenTrabajo).filter(OrdenTrabajo.cliente_id.in_(ids)).delete(
            synchronize_session=False)
        db.query(Cliente).filter(Cliente.id.in_(ids)).delete(synchronize_session=False)
        db.commit()


@pytest.fixture()
def cliente_id(db_session):
    _limpiar(db_session)
    c = Cliente(marca=MARCA, razon_social=MARCA)
    db_session.add(c)
    db_session.commit()
    db_session.refresh(c)
    yield c.id
    _limpiar(db_session)


@pytest.fixture()
def parametros_limpios(db_session):
    """Sin filas guardadas de los parámetros de este reporte: rigen los defectos."""
    guardados = {p.clave: p.valor for p in
                 db_session.query(Parametro).filter(Parametro.clave.in_(CLAVES)).all()}
    db_session.query(Parametro).filter(Parametro.clave.in_(CLAVES)).delete(
        synchronize_session=False)
    db_session.commit()
    yield
    db_session.query(Parametro).filter(Parametro.clave.in_(CLAVES)).delete(
        synchronize_session=False)
    for k, v in guardados.items():
        db_session.add(Parametro(clave=k, valor=v))
    db_session.commit()


@pytest.fixture(autouse=True)
def hoy_fijo(monkeypatch):
    monkeypatch.setattr(router_reportes, "_hoy", lambda: HOY)


def _setear(db, clave, valor):
    db.add(Parametro(clave=clave, valor=valor))
    db.commit()


def _orden(db, cliente_id, numero, *, estado="en_proceso", pases=(), comprometida=None):
    """`pases` es [(etapa, instante_utc)]."""
    o = OrdenTrabajo(numero=numero, cliente_id=cliente_id, fecha=FECHA_OT,
                     estado=estado, fecha_comprometida=comprometida)
    db.add(o)
    db.commit()
    db.refresh(o)
    for etapa, instante in pases:
        p = PlanProduccion(orden_trabajo_id=o.id, etapa=etapa,
                           estado="terminada", fecha_inicio=FECHA_OT)
        db.add(p)
        db.commit()
        p.created_at = instante
        db.commit()
    return o


def _cerrada(db, cliente_id, numero, extrusion=2, impresion=3, troquelado=1):
    t = T0
    pases = [("extrusion", t)]
    t += timedelta(days=extrusion)
    pases.append(("impresion", t))
    t += timedelta(days=impresion)
    pases.append(("troquelado", t))
    t += timedelta(days=troquelado)
    pases.append(("finalizado", t))
    return _orden(db, cliente_id, numero, estado="completada", pases=pases)


def _fila(api, numero):
    d = api.get("/api/reportes/estimaciones", params=RANGO).json()
    return next(o for o in d["ordenes"] if o["numero"] == numero), d


# ── Turnos ──────────────────────────────────────────────────────────────────

def _turnos(api):
    r = api.get("/api/reportes/esperas", params={**RANGO, "agrupar": "turno"})
    assert r.status_code == 200, r.text
    return r.json()


def test_agrupar_por_turno_ya_no_es_400(api):
    assert api.get("/api/reportes/esperas", params={"agrupar": "turno"}).status_code == 200


def test_el_error_de_agrupacion_invalida_nombra_turno(api):
    r = api.get("/api/reportes/esperas", params={"agrupar": "nada"})
    assert r.status_code == 400
    assert "turno" in r.json()["detail"]


def test_cada_pase_va_al_turno_de_la_hora_en_que_se_registro(
        api, db_session, cliente_id, parametros_limpios):
    """Hora de la planta = UTC-3. Extrusión de 1 día en cada turno:
    12:00 UTC = 09h mañana · 20:00 UTC = 17h tarde · 03:00 UTC = 00h noche."""
    def una(numero, hora_utc):
        ini = datetime(2034, 6, 1, hora_utc, 0, tzinfo=timezone.utc)
        _orden(db_session, cliente_id, numero, estado="completada", pases=[
            ("extrusion", ini), ("impresion", ini + timedelta(days=1)),
            ("finalizado", ini + timedelta(days=1, hours=1))])
    una("OTR-M", 12)
    una("OTR-T", 20)
    una("OTR-N", 3)
    d = _turnos(api)
    por = {f["clave"]: f for f in d["filas"]}
    for turno in ("manana", "tarde", "noche"):
        assert por[turno]["pases"] >= 1
    assert por["manana"]["etiqueta"] == "Mañana"
    assert d["cuello"] in por


def test_la_noche_cruza_la_medianoche(api, db_session, cliente_id, parametros_limpios):
    """23h y 02h locales son los dos noche."""
    for numero, hora_utc in (("OTR-N1", 2), ("OTR-N2", 5)):  # 23h y 02h locales
        ini = datetime(2034, 6, 1, hora_utc, 0, tzinfo=timezone.utc)
        _orden(db_session, cliente_id, numero, estado="completada", pases=[
            ("extrusion", ini), ("impresion", ini + timedelta(days=2))])
    d = _turnos(api)
    noche = next(f for f in d["filas"] if f["clave"] == "noche")
    assert noche["pases"] == 2 and noche["dias_acumulados"] == 4.0
    assert all(f["clave"] != "manana" or f["pases"] == 0 for f in d["filas"])


def test_los_limites_de_turno_los_fija_el_admin(
        api, db_session, cliente_id, parametros_limpios):
    """Con la tarde desde las 8h, un pase de las 09h locales es tarde."""
    _setear(db_session, "turno_tarde_desde", 8)
    ini = datetime(2034, 6, 1, 12, 0, tzinfo=timezone.utc)  # 09h locales
    _orden(db_session, cliente_id, "OTR-P", estado="completada", pases=[
        ("extrusion", ini), ("impresion", ini + timedelta(days=2))])
    d = _turnos(api)
    assert [f["clave"] for f in d["filas"]] == ["tarde"]


# ── Índice de riesgo ────────────────────────────────────────────────────────

def _riesgo(api, db, cid, numero, comprometida):
    _cerrada(db, cid, f"{numero}-REF")
    _orden(db, cid, numero, pases=[("extrusion", T0)], comprometida=comprometida)
    return _fila(api, numero)[0]


# Escaneó extrusión el 1/6 con promedios 2/3/1 → termina el 7/6. Hoy es el 3/6:
# faltan 4 días.
@pytest.mark.parametrize("comprometida,indice,estado", [
    (date(2034, 6, 13), 0.4, "en_termino"),   # 4 de 10 días
    (date(2034, 6, 8), 0.8, "en_riesgo"),     # 4 de 5 días = umbral
    (date(2034, 6, 7), 1.0, "demorada"),      # 4 de 4 días
    (date(2034, 6, 5), 2.0, "demorada"),      # 4 de 2 días
])
def test_indice_y_estado_de_plazo(api, db_session, cliente_id, parametros_limpios,
                                  comprometida, indice, estado):
    fila = _riesgo(api, db_session, cliente_id, "OTR-R", comprometida)
    assert fila["indice_riesgo"] == indice
    assert fila["estado_plazo"] == estado
    assert fila["dias_restantes_estimados"] == 4


def test_fecha_comprometida_vencida_es_demorada(api, db_session, cliente_id, parametros_limpios):
    fila = _riesgo(api, db_session, cliente_id, "OTR-V", date(2034, 6, 1))
    assert fila["estado_plazo"] == "demorada"
    assert fila["indice_riesgo"] >= 1


def test_sin_fecha_comprometida_es_sin_plazo(api, db_session, cliente_id, parametros_limpios):
    fila = _riesgo(api, db_session, cliente_id, "OTR-S", None)
    assert fila["estado_plazo"] == "sin_plazo"
    assert fila["indice_riesgo"] is None


def test_el_umbral_lo_fija_el_admin(api, db_session, cliente_id, parametros_limpios):
    _setear(db_session, "umbral_riesgo_pct", 30)
    fila = _riesgo(api, db_session, cliente_id, "OTR-U", date(2034, 6, 13))  # índice 0,4
    assert fila["estado_plazo"] == "en_riesgo"


def test_el_atraso_en_dias_sigue_como_dato_secundario(
        api, db_session, cliente_id, parametros_limpios):
    fila = _riesgo(api, db_session, cliente_id, "OTR-A", date(2034, 6, 5))
    assert fila["atraso_proyectado_dias"] == 2


def test_las_demoradas_van_primero(api, db_session, cliente_id, parametros_limpios):
    _cerrada(db_session, cliente_id, "OTR-O-REF")
    _orden(db_session, cliente_id, "OTR-O1", pases=[("extrusion", T0)],
           comprometida=date(2034, 6, 30))
    _orden(db_session, cliente_id, "OTR-O2", pases=[("extrusion", T0)],
           comprometida=date(2034, 6, 5))
    d = api.get("/api/reportes/estimaciones", params=RANGO).json()
    numeros = [o["numero"] for o in d["ordenes"]]
    assert numeros.index("OTR-O2") < numeros.index("OTR-O1")


# ── Sin historial ───────────────────────────────────────────────────────────

def test_sin_historial_usa_el_plazo_de_referencia_y_lo_marca(
        api, db_session, cliente_id, parametros_limpios):
    """Defectos 1 + 2 + 1 = 4 días desde el escaneo de extrusión."""
    _orden(db_session, cliente_id, "OTR-H", pases=[("extrusion", T0)])
    fila, d = _fila(api, "OTR-H")
    assert d["hay_historial"] is False
    assert fila["fecha_estimada"] == "2034-06-05"
    assert fila["estimacion_provisoria"] is True
    assert fila["etapas_provisorias"] == ["extrusion", "impresion", "troquelado"]


def test_el_plazo_de_referencia_lo_fija_el_admin(
        api, db_session, cliente_id, parametros_limpios):
    _setear(db_session, "dias_referencia_impresion", 5)
    _orden(db_session, cliente_id, "OTR-H2", pases=[("extrusion", T0)])
    assert _fila(api, "OTR-H2")[0]["fecha_estimada"] == "2034-06-08"  # 1+5+1


def test_con_historial_parcial_solo_la_etapa_sin_medir_es_provisoria(
        api, db_session, cliente_id, parametros_limpios):
    """La cerrada de referencia mide extrusión e impresión pero nunca troquelado."""
    t = T0
    _orden(db_session, cliente_id, "OTR-HP-REF", estado="completada", pases=[
        ("extrusion", t), ("impresion", t + timedelta(days=2)),
        ("finalizado", t + timedelta(days=5))])
    _orden(db_session, cliente_id, "OTR-HP", pases=[("extrusion", T0)])
    fila, d = _fila(api, "OTR-HP")
    assert fila["etapas_provisorias"] == ["troquelado"]
    assert fila["estimacion_provisoria"] is True
    assert fila["fecha_estimada"] == "2034-06-07"  # 2 + 3 + 1 de referencia


def test_con_historial_completo_no_es_provisoria(
        api, db_session, cliente_id, parametros_limpios):
    fila = _riesgo(api, db_session, cliente_id, "OTR-HC", None)
    assert fila["estimacion_provisoria"] is False
    assert fila["etapas_provisorias"] == []


# ── Orden sin iniciar: carga de la planta ──────────────────────────────────

def test_la_orden_sin_escaneos_aparece_y_se_estima_desde_hoy(
        api, db_session, cliente_id, parametros_limpios):
    """Sin nadie delante no espera: hoy + 1 + 2 + 1 de referencia."""
    _orden(db_session, cliente_id, "OTR-NI", estado="pendiente")
    fila, _ = _fila(api, "OTR-NI")
    assert fila["iniciada"] is False
    assert fila["etapa_actual"] is None
    assert fila["etapas_faltantes"] == ["extrusion", "impresion", "troquelado"]
    espera = fila["espera_cola_dias"]
    assert fila["fecha_estimada"] == (HOY + timedelta(days=round(espera + 4))).isoformat()
    assert fila["posicion_cola"] >= 1


def test_una_orden_en_extrusion_se_suma_a_la_fila_de_las_sin_iniciar(
        api, db_session, cliente_id, parametros_limpios):
    _orden(db_session, cliente_id, "OTR-Q", estado="pendiente")
    antes = _fila(api, "OTR-Q")[0]["posicion_cola"]
    _orden(db_session, cliente_id, "OTR-EXT", pases=[("extrusion", T0)])
    assert _fila(api, "OTR-Q")[0]["posicion_cola"] == antes + 1


def test_la_mas_nueva_va_detras_de_la_mas_vieja(
        api, db_session, cliente_id, parametros_limpios):
    _orden(db_session, cliente_id, "OTR-Q1", estado="pendiente")
    _orden(db_session, cliente_id, "OTR-Q2", estado="pendiente")
    d = api.get("/api/reportes/estimaciones", params=RANGO).json()
    pos = {o["numero"]: o["posicion_cola"] for o in d["ordenes"]}
    assert pos["OTR-Q2"] == pos["OTR-Q1"] + 1


def test_la_espera_es_cola_dividida_por_extrusoras(
        api, db_session, cliente_id, parametros_limpios):
    """espera = (delante // extrusoras activas) × días de extrusión (1 por defecto)."""
    for i in range(3):
        _orden(db_session, cliente_id, f"OTR-E{i}", estado="pendiente")
    d = api.get("/api/reportes/estimaciones", params=RANGO).json()
    extrusoras = d["extrusoras_activas"]
    for o in d["ordenes"]:
        if o["numero"].startswith("OTR-E"):
            delante = o["posicion_cola"] - 1
            assert o["espera_cola_dias"] == (delante // max(extrusoras, 1)) * 1.0


def test_el_catalogo_expone_las_claves_nuevas(api):
    claves = {p["clave"] for p in api.get("/api/parametros").json()}
    assert set(CLAVES) <= claves
