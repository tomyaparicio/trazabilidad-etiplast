"""El sembrado de la demo tiene que dejar CADA escena de la demostración con datos.

El guion de la demo recorre reportes («A tiempo», «Cuándo termina», «Dónde se
acumula el trabajo»), la ficha («Entregar»), el tablero y la devolución de una
etapa. Si el seed no crea plazos, pases, cierres y verificaciones, esas pantallas
salen vacías y la defensa se cae delante del tribunal.

Dos grupos:

  · los que NO necesitan base (la regla de seguridad y las cuentas puras);
  · los que corren el seed de verdad. Esos TRUNCAN las tablas, así que sólo
    corren si se pide con `SEED_DATABASE_URL` explícita (nunca con la
    `TEST_DATABASE_URL` compartida de la suite) y la base es descartable:

        SEED_DATABASE_URL=postgresql+psycopg2://test:test@localhost:5459/etiplast_test_b \\
            venv/bin/python -m pytest tests/test_seed_demo.py
"""
import importlib.util
import os
import subprocess
import sys
from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = os.path.join(BACKEND, "tools", "seed_demo.py")
SEED_URL = os.getenv("SEED_DATABASE_URL")


def _cargar_seed():
    """Importa tools/seed_demo.py sin conectarse a nada (no es un paquete)."""
    spec = importlib.util.spec_from_file_location("seed_demo_bajo_test", SEED)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ── La regla de seguridad: sólo bases descartables y locales ──────────────────

@pytest.mark.parametrize("url", [
    "postgresql://u:p@monorail.proxy.rlwy.net:5432/railway",
    "postgresql://u:p@db.neon.tech/etiplast_test",
    "postgresql://u:p@localhost:5432/etiplast",
    "postgresql://u:p@localhost:5432/produccion",
])
def test_validar_url_rechaza_remotas_y_no_descartables(url):
    seed = _cargar_seed()
    with pytest.raises(SystemExit) as e:
        seed.validar_url(url)
    assert "ABORTA" in str(e.value)


@pytest.mark.parametrize("url", [
    "postgresql+psycopg2://test:test@localhost:5459/etiplast_test",
    "postgresql+psycopg2://test:test@localhost:5459/etiplast_test_b",
    "postgresql+psycopg2://test:test@localhost:5459/etiplast_capturas",
])
def test_validar_url_acepta_las_descartables(url):
    assert _cargar_seed().validar_url(url) == url


def test_importar_el_seed_no_se_conecta_ni_trunca():
    # Si importar tocara la base, este test (y todos los que importan el módulo)
    # truncarían una base sin que nadie lo pida.
    mod = _cargar_seed()
    assert callable(mod.sembrar)


def test_el_script_aborta_con_una_url_remota():
    env = {**os.environ, "SEED_DATABASE_URL": "postgresql://u:p@host.rlwy.net/railway"}
    env.pop("TEST_DATABASE_URL", None)
    r = subprocess.run([sys.executable, SEED], env=env, capture_output=True, text=True, cwd=BACKEND)
    assert r.returncode != 0
    assert "ABORTA" in (r.stderr + r.stdout)


# ── Las fechas comprometidas se calculan con la MISMA regla que los reportes ──

@pytest.mark.parametrize("estado", ["en_termino", "en_riesgo", "demorada"])
@pytest.mark.parametrize("restantes", [0, 1, 3, 5, 6, 9, 14])
def test_plazo_para_cae_en_el_estado_pedido(estado, restantes):
    from services.plazos import calcular_riesgo
    seed = _cargar_seed()
    hoy = date(2026, 12, 8)
    if estado == "en_riesgo" and restantes < 5:
        pytest.skip("con menos de 5 días restantes no hay un plazo entero que dé riesgo")
    comprometida = seed.plazo_para(estado, restantes, hoy, umbral=80.0)
    _, resultado = calcular_riesgo(restantes, (comprometida - hoy).days, 80.0)
    assert resultado == estado


def test_plazo_para_sin_plazo_es_none():
    assert _cargar_seed().plazo_para("sin_plazo", 4, date(2026, 12, 8), 80.0) is None


# ── Corrida real contra una base descartable ──────────────────────────────────

pytestmark_db = pytest.mark.skipif(
    not SEED_URL, reason="SEED_DATABASE_URL no está: el seed trunca tablas y sólo corre si se pide")


@pytest.fixture(scope="module")
def base():
    """Corre el seed (como proceso, igual que lo corre una persona) y devuelve una sesión."""
    if not SEED_URL:
        pytest.skip("SEED_DATABASE_URL no está")
    env = {**os.environ, "SEED_DATABASE_URL": SEED_URL}
    r = subprocess.run([sys.executable, SEED], env=env, capture_output=True, text=True, cwd=BACKEND)
    assert r.returncode == 0, r.stderr + r.stdout
    engine = create_engine(SEED_URL)
    s = sessionmaker(bind=engine)()
    yield s
    s.close()


@pytest.fixture(scope="module")
def api(base):
    from fastapi.testclient import TestClient
    from core.database import get_db
    from core.security import verify_token, verify_admin
    from core.middleware import limiter
    from main import app

    engine = create_engine(SEED_URL)
    Sesion = sessionmaker(bind=engine)
    admin = {"email": "demo@etiplast.local", "role": "admin", "id": 1}

    def _get_db():
        s = Sesion()
        try:
            yield s
        finally:
            s.close()

    limiter.enabled = False
    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[verify_token] = lambda: admin
    app.dependency_overrides[verify_admin] = lambda: admin
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytestmark_db
def test_estimaciones_tiene_los_cuatro_estados_de_plazo(api):
    d = api.get("/api/reportes/estimaciones").json()
    assert d["hay_historial"] is True
    estados = {o["estado_plazo"] for o in d["ordenes"]}
    assert estados == {"en_termino", "en_riesgo", "demorada", "sin_plazo"}
    # Los que tienen plazo traen el índice; los «sin plazo», no.
    for o in d["ordenes"]:
        assert (o["indice_riesgo"] is None) == (o["estado_plazo"] == "sin_plazo")


@pytestmark_db
def test_estimaciones_incluye_al_menos_una_orden_sin_iniciar(api):
    ordenes = api.get("/api/reportes/estimaciones").json()["ordenes"]
    sin_iniciar = [o for o in ordenes if not o["iniciada"]]
    assert sin_iniciar, "falta una orden que todavía no arrancó"
    assert all(o["posicion_cola"] is not None for o in sin_iniciar)


@pytestmark_db
def test_a_tiempo_tiene_porcentaje_y_muestra_con_cumplidas_y_atrasadas(api):
    d = api.get("/api/reportes/resumen").json()
    assert d["muestras_a_tiempo"] >= 8
    assert 0 < d["pct_a_tiempo"] < 100, "tiene que haber órdenes a tiempo Y atrasadas"
    assert d["atrasadas_abiertas"] >= 1
    assert d["completadas"] >= 8


@pytestmark_db
@pytest.mark.parametrize("agrupar", ["etapa", "maquina", "turno", "mes"])
def test_esperas_tiene_filas_en_cada_agrupacion(api, agrupar):
    d = api.get(f"/api/reportes/esperas?agrupar={agrupar}").json()
    assert d["filas"], f"«Dónde se acumula el trabajo» vacío al agrupar por {agrupar}"
    if agrupar != "mes":
        assert d["cuello"] is not None


@pytestmark_db
def test_esperas_por_turno_reparte_en_mañana_tarde_y_noche(api):
    d = api.get("/api/reportes/esperas?agrupar=turno").json()
    assert {f["clave"] for f in d["filas"]} == {"manana", "tarde", "noche"}


@pytestmark_db
def test_la_ficha_entregar_tiene_plazo_en_las_ordenes_abiertas(api):
    d = api.get("/api/ordenes?per_page=100").json()
    ordenes = d.get("items") or d.get("data") or d.get("ordenes") or d
    abiertas = [o for o in ordenes if o["estado"] in ("pendiente", "en_proceso")]
    assert abiertas
    assert sum(1 for o in abiertas if o["fecha_comprometida"]) >= 4


@pytestmark_db
def test_el_tablero_ubica_ordenes_en_planta_y_en_cola(api):
    d = api.get("/api/produccion/tablero").json()
    en_planta = sum(1 for c in d["maquinas"] if c["orden"]) + sum(
        len(e["ordenes"]) for e in d["etapas"])
    assert en_planta >= 4
    assert d["pendientes"], "falta la cola de órdenes sin arrancar"
    assert d["finalizadas"], "falta el paso de las órdenes cerradas"


@pytestmark_db
def test_hay_ordenes_cerradas_a_tiempo_atrasadas_y_verificadas(base):
    from models import OrdenTrabajo
    cerradas = base.query(OrdenTrabajo).filter(OrdenTrabajo.estado == "completada").all()
    assert len(cerradas) >= 8
    assert all(o.verificado_en and o.fecha_cierre and o.cantidad_producida for o in cerradas)
    a_tiempo = [o for o in cerradas if o.fecha_entrega <= o.fecha_comprometida]
    tarde = [o for o in cerradas if o.fecha_entrega > o.fecha_comprometida]
    assert a_tiempo and tarde
    assert any(o.diferencia_constancia for o in cerradas), "falta un cierre con diferencia de cantidad"


@pytestmark_db
def test_las_ordenes_cerradas_respetan_las_reglas_del_cierre(base):
    """El seed no se salta las reglas nuevas: ninguna cerrada con una etapa sin registrar."""
    from models import OrdenTrabajo
    from services import escaneo
    for o in base.query(OrdenTrabajo).filter(OrdenTrabajo.estado == "completada").all():
        assert escaneo.etapas_faltantes(base, o) == [], o.numero


@pytestmark_db
def test_los_pases_van_en_orden_con_maquina_y_en_las_tres_etapas(base):
    from models import OrdenTrabajo, PlanProduccion
    from models.produccion import ETAPAS_PRODUCCION
    cerradas = base.query(OrdenTrabajo).filter(OrdenTrabajo.estado == "completada").all()
    for o in cerradas:
        pases = (base.query(PlanProduccion).filter_by(orden_trabajo_id=o.id)
                 .order_by(PlanProduccion.created_at).all())
        assert [p.etapa for p in pases] == [*ETAPAS_PRODUCCION, "finalizado"], o.numero
        assert all(p.maquina_id for p in pases[:3]), o.numero
        assert pases[3].maquina_id is None
        assert all(p.estado == "terminada" for p in pases)


@pytestmark_db
def test_cada_orden_abierta_tiene_a_lo_sumo_un_pase_en_curso(base):
    from sqlalchemy import func
    from models import PlanProduccion
    filas = (base.query(PlanProduccion.orden_trabajo_id, func.count())
             .filter(PlanProduccion.estado == "en_curso")
             .group_by(PlanProduccion.orden_trabajo_id).all())
    assert filas and all(n == 1 for _, n in filas)


@pytestmark_db
def test_hay_bobinas_y_colores_cargados(base):
    import json
    from models import OrdenExtrusionBobina, OrdenTrabajo
    assert base.query(OrdenExtrusionBobina).count() >= 10
    con_colores = [o for o in base.query(OrdenTrabajo).all() if o.impresion_colores]
    assert con_colores
    assert all(isinstance(json.loads(o.impresion_colores), list) for o in con_colores)


@pytestmark_db
def test_hay_una_etapa_devuelta_y_un_retrabajo(base):
    from models import OrdenTrabajo
    devuelta = base.query(OrdenTrabajo).filter(OrdenTrabajo.devuelta_etapa.isnot(None)).all()
    assert devuelta and all(o.devuelta_motivo and not o.verificado_en for o in devuelta)
    rehecha = base.query(OrdenTrabajo).filter(OrdenTrabajo.rehacer.is_(True)).first()
    assert rehecha is not None and rehecha.rehacer_motivo
    nueva = base.query(OrdenTrabajo).filter(OrdenTrabajo.rehace_a_id == rehecha.id).first()
    assert nueva is not None and nueva.estado == "pendiente"


@pytestmark_db
def test_hay_un_operario_con_etapa_asignada(base):
    from models import User
    op = base.query(User).filter(User.role == "operario").first()
    assert op is not None and op.etapa_asignada in ("extrusion", "impresion", "troquelado")


@pytestmark_db
def test_el_seed_se_puede_correr_dos_veces(base):
    base.rollback()   # sin esto la sesión retiene locks y el TRUNCATE del seed espera para siempre
    env = {**os.environ, "SEED_DATABASE_URL": SEED_URL}
    r = subprocess.run([sys.executable, SEED], env=env, capture_output=True, text=True, cwd=BACKEND)
    assert r.returncode == 0, r.stderr + r.stdout
