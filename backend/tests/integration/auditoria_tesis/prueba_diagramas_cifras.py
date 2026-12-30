"""CONFORMIDAD tesis ↔ sistema: cifras, diagramas UML y documentos de demo.

Cada prueba toma una afirmación escrita (en el PT, el SPA, los diagramas o los
documentos de demo) y la contrasta con el sistema, ejecutándolo o leyendo sus
fuentes, y afirma que coinciden. Donde la auditoría halló una diferencia se
corrigió el documento (la prueba afirma que el texto ya dice lo que el sistema
hace) o el código (la prueba afirma el comportamiento nuevo). Las citas no fijan
números de línea. Se corre a mano (los archivos `prueba_*.py` no los junta pytest):

    cd backend && venv/bin/python -m pytest -p no:cacheprovider -o addopts="" -rA \
        tests/integration/auditoria_tesis/prueba_diagramas_cifras.py

Un caso queda `xfail(strict=True)`: SPA CU-02 2a (ver más abajo), brecha real.
Datos propios: prefijo `AUDTESIS-DG`, números de razón social 9_870_001+.
"""
import ast
import re
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import func

from conftest import BACK, FRONT, TESIS, doc_dice, doc_no_dice, leer, linea

PREFIJO = "AUDTESIS-DG"
NUMERO_RS = 9_870_001
ID_CLIENTE_OTRO = 9_870_002

# Los módulos complementarios que el PT dice que el DER omite (presupuestos, remitos,
# facturas, cobranzas y control de calidad) y las tablas que les pertenecen.
TABLAS_MODULOS_OMITIDOS = {
    "presupuestos", "presupuesto_items",
    "remitos", "remito_items",
    "facturas", "cobranzas",
    "qc_plantillas", "qc_plantilla_items", "qc_registros", "qc_registro_items",
}
# Las dos tablas de detalle 1:1 con la marca, que el PT dice que no se dibujan aparte.
TABLAS_DETALLE_CLIENTE = {"cliente_ubicaciones", "cliente_contactos"}


# ───────────────────────────────────────────────────────────── utilidades

def _tablas_reales() -> set:
    import models  # noqa: F401  (registra todos los modelos en Base.metadata)
    from core.database import Base
    return set(Base.metadata.tables)


def _git(*args) -> str:
    return subprocess.run(
        ["git", *args], cwd=BACK, capture_output=True, text=True, check=True
    ).stdout


def _cuantos_tests_junta_pytest(ignorar=()) -> int:
    cmd = [sys.executable, "-m", "pytest", "--collect-only", "-q",
           "-p", "no:cacheprovider", "-o", "addopts="]
    cmd += [f"--ignore={r}" for r in ignorar]
    salida = subprocess.run(cmd, cwd=BACK, capture_output=True, text=True).stdout
    m = re.search(r"(\d+) tests? collected", salida)
    assert m, f"pytest --collect-only no informó la cantidad: {salida[-300:]!r}"
    return int(m.group(1))


def _limpiar(db):
    from models import Cliente, Notificacion, OrdenTrabajo, PlanProduccion, RazonSocial, User
    uids = [u.id for u in db.query(User).filter(User.email.like("audtesis-dg-%@test.local")).all()]
    ids = [c.id for c in db.query(Cliente).filter(Cliente.marca.like(f"{PREFIJO}%")).all()]
    if ids:
        ots = [o.id for o in db.query(OrdenTrabajo).filter(OrdenTrabajo.cliente_id.in_(ids)).all()]
        if ots:
            db.query(PlanProduccion).filter(
                PlanProduccion.orden_trabajo_id.in_(ots)).delete(synchronize_session=False)
            db.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(ots)).delete(synchronize_session=False)
        db.query(Cliente).filter(Cliente.id.in_(ids)).delete(synchronize_session=False)
    if uids:
        db.query(Notificacion).filter(Notificacion.user_id.in_(uids)).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_(uids)).delete(synchronize_session=False)
    db.query(RazonSocial).filter(
        RazonSocial.razon_social.like(f"{PREFIJO}%")).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def limpio(db_session):
    _limpiar(db_session)
    try:
        yield db_session
    finally:
        db_session.rollback()
        _limpiar(db_session)


# ═══════════════════════════════════════════════════════════════ CIFRAS

def test_tablas_el_spa_y_el_pt_dicen_29_y_la_base_tiene_29():
    """DOC: SPA y PT dicen «veintinueve entidades», «29 entidades sobre 29 tablas», «veintinueve tablas» (DOCUMENTO).
    SISTEMA: `Base.metadata` declara 29 tablas.
    """
    doc_dice("SPA-Informe-borrador.md", "veintinueve entidades")
    doc_dice("SPA-Informe-borrador.md", "twenty-nine entities")
    doc_dice("SPA-Informe-borrador.md", "29 entidades sobre 29 tablas")
    doc_dice("generar_pt.js", "veintinueve tablas del modelo")
    doc_no_dice("SPA-Informe-borrador.md", "veintiséis entidades", "26 entidades sobre 26 tablas", "twenty-six entities")

    tablas = sorted(_tablas_reales())
    print(f"\n[tablas] {len(tablas)}: {tablas}")
    assert len(tablas) == 29, f"Base.metadata tiene {len(tablas)} tablas: {tablas}"
    assert "plan_produccion" in tablas


def test_routers_todo_router_esta_montado_y_la_unica_ruta_propia_de_main_es_health():
    """DOC: el informe de auditoría interno cuenta los routers y endpoints del sistema; el recuento exacto cambia con cada módulo.
    SISTEMA: cada archivo de routers/ que define un `router` está montado en main.py, y la única ruta que main define
    por su cuenta es `/health`. (La cifra exacta se cuenta, no se fija: ver el informe de la corrida.)
    """
    texto = leer(BACK / "main.py")
    montados = len(re.findall(r"^app\.include_router\(", texto, flags=re.M))
    con_router = [p.stem for p in (BACK / "routers").glob("*.py")
                  if re.search(r"^router\s*=\s*APIRouter", leer(p), flags=re.M)]
    print(f"\n[routers] montados={montados} archivos_con_router={len(con_router)}")
    assert montados == len(con_router), (montados, sorted(con_router))
    for modulo in con_router:
        assert re.search(rf"\b{modulo}\b", texto), f"routers/{modulo}.py no está montado en main.py"

    from fastapi.routing import APIRoute
    from main import app
    rutas = [r for r in app.routes if isinstance(r, APIRoute)]
    propias = [r for r in rutas if r.endpoint.__module__ == "main"]
    print(f"[rutas] total={len(rutas)} de_routers={len(rutas) - len(propias)}")
    assert [r.path for r in propias] == ["/health"]
    assert len(rutas) - len(propias) > 100


def _numero_de_pruebas_en(archivo: str, patron: str):
    m = re.search(patron, leer(TESIS / archivo))
    return int(m.group(1)) if m else None


def test_pruebas_la_cantidad_que_dicen_los_documentos_no_supera_la_que_pytest_junta():
    """DOC: generar_pt.js «N pruebas automatizadas» y SPA «Total N» (la cifra la está actualizando otro frente).
    SISTEMA: `pytest --collect-only` junta al menos esa cantidad: el documento no puede prometer más pruebas de las
    que existen. La igualdad exacta no se fija acá porque la cifra de los textos se actualiza aparte.
    """
    total = _cuantos_tests_junta_pytest()
    en_pt = _numero_de_pruebas_en("generar_pt.js", r"cuenta con (\d+) pruebas automatizadas")
    en_spa = _numero_de_pruebas_en("SPA-Informe-borrador.md", r"\*\*Total\*\* \| \*\*(\d+)\*\*")
    print(f"\n[pruebas] pytest junta {total}; el PT dice {en_pt}; el SPA dice {en_spa}")
    assert en_pt is not None and en_spa is not None, "no se encontró la cifra en el PT o el SPA"
    assert 0 < en_pt <= total, f"el PT dice {en_pt} y pytest junta {total}"
    assert 0 < en_spa <= total, f"el SPA dice {en_spa} y pytest junta {total}"
    doc_dice("SPA-Informe-borrador.md", "suite de")


# ═══════════════════════════════════════════════════════════════ DER

def test_der_las_tablas_que_no_dibuja_son_las_que_el_pt_enumera():
    """DOC: generar_pt.js: «de las veintinueve tablas del modelo, diecisiete figuran en el diagrama. Las doce restantes
    son las de presupuestos, remitos, facturas, cobranzas y control de calidad… y las dos de ubicación y contacto» (DOCUMENTO).
    SISTEMA: el DER dibuja 17 tablas (incluidas plan_produccion, notificaciones, envases y parametros); las 12 que
    faltan son exactamente las que el texto enumera.
    """
    doc_dice("generar_pt.js", "veintinueve tablas del modelo, diecisiete figuran en el diagrama", "Las doce restantes")
    doc_dice("generar_pt.js", "presupuestos, remitos, facturas, cobranzas y control de calidad",
             "ubicación y el contacto de cada cliente", ventana=3)

    fuente = leer(TESIS / "generar_der.py")
    nodo = next(n for n in ast.parse(fuente).body
                if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "ATTRS")
    dibujadas = {k.value for k in nodo.value.keys}
    reales = _tablas_reales()
    sobran_en_der = dibujadas - reales
    sin_dibujar = reales - dibujadas

    print(f"\n[DER] dibuja {len(dibujadas)}: {sorted(dibujadas)}")
    print(f"[DER] sin dibujar ({len(sin_dibujar)}): {sorted(sin_dibujar)}")
    assert not sobran_en_der, f"el DER dibuja tablas que no existen: {sobran_en_der}"
    assert len(dibujadas) == 17
    assert {"plan_produccion", "notificaciones", "envases", "parametros"} <= dibujadas
    assert sin_dibujar == TABLAS_MODULOS_OMITIDOS | TABLAS_DETALLE_CLIENTE
    assert len(sin_dibujar) == 12


# ═══════════════════════════════════════════════════════ SECUENCIA «avance»

@pytest.fixture()
def orden_nueva(api, limpio):
    r = api.post("/api/clientes", json={"marca": f"{PREFIJO} Avance"})
    assert r.status_code == 201, r.text
    r = api.post("/api/ordenes", json={"cliente_id": r.json()["id"], "cantidad": 1000})
    assert r.status_code == 201, r.text
    return r.json()


def _pases(db, orden_id) -> int:
    from models import PlanProduccion
    db.expire_all()
    return db.query(func.count(PlanProduccion.id)).filter(
        PlanProduccion.orden_trabajo_id == orden_id).scalar()


def test_secuencia_avance_usa_post_etapa_y_es_el_escaneo_el_que_crea_el_pase(api, limpio, orden_nueva):
    """DOC: generar_secuencia.py: el avance se registra con `POST /ordenes/{id}/etapa` y crea el pase (DOCUMENTO).
    SISTEMA: POST /etapa crea la fila en plan_produccion; el PUT genérico que cambia una fecha de etapa no deja pase.
    """
    doc_dice("generar_secuencia.py", "POST /ordenes/{id}/etapa")
    doc_dice("generar_secuencia.py", "Registra el pase por la máquina", "Persiste el pase", ventana=3)
    doc_no_dice("generar_secuencia.py", "PUT /ordenes/{id}")
    oid = orden_nueva["id"]
    assert _pases(limpio, oid) == 0

    r = api.put(f"/api/ordenes/{oid}", json={"fecha_extrusion": "2026-12-01"})
    assert r.status_code == 200, r.text
    assert _pases(limpio, oid) == 0, "el PUT no deja constancia en plan_produccion"

    r = api.post(f"/api/ordenes/{oid}/etapa", json={"etapa": "extrusion", "confirmar": True})
    assert r.status_code == 201, r.text
    assert _pases(limpio, oid) == 1, "el escaneo es el que crea el pase"


def test_secuencia_avance_verifica_estado_y_la_estimacion_se_calcula_al_consultar(api, limpio, orden_nueva):
    """DOC: el diagrama «avance» verifica que la orden no esté cancelada ni completada, y ya no dice que la orden
    guarde una fecha estimada recalculada (DOCUMENTO).
    SISTEMA: una orden completada rechaza el escaneo (409); `ordenes_trabajo` no tiene columna de fecha estimada: la
    estimación se calcula al consultar /reportes/estimaciones.
    """
    doc_dice("generar_secuencia.py", "Verifica que la orden no esté cancelada ni completada")
    doc_no_dice("generar_secuencia.py", "Recalcula la fecha estimada")
    from models import OrdenTrabajo
    columnas = [c.name for c in OrdenTrabajo.__table__.columns]
    assert not [c for c in columnas if "estim" in c.lower()], columnas

    oid = orden_nueva["id"]
    assert api.put(f"/api/ordenes/{oid}", json={"estado": "completada"}).status_code == 200
    r = api.post(f"/api/ordenes/{oid}/etapa", json={"etapa": "extrusion"})
    assert r.status_code == 409 and r.json()["codigo"] == "orden_completada"
    assert api.put(f"/api/ordenes/{oid}", json={"estado": "cancelada"}).status_code == 200
    r = api.post(f"/api/ordenes/{oid}/etapa", json={"etapa": "extrusion"})
    assert r.status_code == 409 and "cancelada" in r.json()["detail"]


def test_secuencia_avance_el_escaneo_notifica_al_responsable(api, limpio, orden_nueva):
    """DOC: generar_secuencia.py: «Notifica al responsable de la orden» (CÓDIGO).
    SISTEMA: escanear una etapa crea una notificación `etapa_registrada` para el responsable de la orden.
    """
    doc_dice("generar_secuencia.py", "Notifica al responsable de la orden")
    from models import Notificacion
    r = api.post("/api/admin/usuarios", json={"email": "audtesis-dg-resp@test.local", "password": "audtes-clave1",
                                              "nombre": "AUDTESIS", "apellido": "Resp", "role": "user"})
    assert r.status_code == 200, r.text
    resp_id = r.json()["id"]
    r = api.put(f"/api/ordenes/{orden_nueva['id']}", json={"responsable_id": resp_id})
    assert r.status_code == 200, r.text

    r = api.post(f"/api/ordenes/{orden_nueva['id']}/etapa", json={"etapa": "extrusion"})
    assert r.status_code == 201, r.text
    limpio.expire_all()
    avisos = limpio.query(Notificacion).filter(Notificacion.user_id == resp_id).all()
    assert [a.tipo for a in avisos] == ["etapa_registrada"]
    assert orden_nueva["numero"] in avisos[0].titulo


def test_secuencia_y_clases_la_busqueda_por_lote_la_atiende_la_ruta_de_trazabilidad(api, limpio, orden_nueva):
    """DOC: generar_clases.py declara la clase «service» ServicioTrazabilidad con `buscarPorLote(lote)`; el diagrama de
    secuencia ya no atribuye la búsqueda a la «API de órdenes» (DOCUMENTO).
    SISTEMA: `GET /api/trazabilidad?lote=` existe (la define routers/remitos.py: la trazabilidad se arma con remitos)
    y devuelve la orden con ese lote; no hay una clase `ServicioTrazabilidad`: el «servicio» es esa ruta.
    """
    doc_dice("generar_clases.py", "ServicioTrazabilidad")
    doc_dice("generar_clases.py", "buscarPorLote(lote): OrdenTrabajo")
    doc_no_dice("generar_secuencia.py", "GET /trazabilidad?lote=", "Servicio de trazabilidad")

    from fastapi.routing import APIRoute
    from main import app
    rutas = [r for r in app.routes if isinstance(r, APIRoute) and "trazabilidad" in r.path.lower()]
    assert [r.path for r in rutas] == ["/api/trazabilidad"]
    assert "lote" in [p.name for p in rutas[0].dependant.query_params]

    oid = orden_nueva["id"]
    lote = api.post(f"/api/ordenes/{oid}/etapa", json={"etapa": "extrusion"}).json()["lote"]
    r = api.get("/api/trazabilidad", params={"lote": lote})
    assert r.status_code == 200, r.text
    assert [o["id"] for o in r.json()["ordenes"]] == [oid]


# ═══════════════════════════════════════════════════════════════ CLASES

@pytest.mark.parametrize("metodo_uml", [
    "estaDisponible()", "diasDeCobertura()", "peso()", "recalcularEstimaciones()",
])
def test_clases_el_diagrama_ya_no_declara_metodos_que_el_modelo_no_tiene(metodo_uml):
    """DOC: generar_clases.py ya no declara esa operación (DOCUMENTO).
    SISTEMA: ninguna clase de models/services/routers la define ni con alias snake_case.
    """
    doc_no_dice("generar_clases.py", metodo_uml)
    nombre = metodo_uml.rstrip("()")
    snake = re.sub(r"(?<!^)(?=[A-Z])", "_", nombre).lower()
    funciones = _nombres_de_funciones("models", "services", "routers")
    assert nombre not in funciones and snake not in funciones, (nombre, funciones.get(snake))


def _nombres_de_funciones(*carpetas) -> dict:
    """{nombre: [archivo:clase]} de todas las funciones/métodos de esas carpetas."""
    hallados = {}
    for carpeta in carpetas:
        for py in (BACK / carpeta).glob("*.py"):
            arbol = ast.parse(leer(py))
            for clase in [n for n in ast.walk(arbol) if isinstance(n, ast.ClassDef)] + [arbol]:
                for f in clase.body:
                    if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        donde = f"{py.name}:{getattr(clase, 'name', '<modulo>')}"
                        hallados.setdefault(f.name, []).append(donde)
    return hallados


def test_clases_cada_operacion_que_declara_el_diagrama_tiene_su_equivalente_en_el_sistema():
    """DOC: generar_clases.py declara las operaciones de dominio de cada clase.
    SISTEMA: cada una existe como relación del modelo, función de servicio, campo del reporte o ruta de la API.
    """
    import models
    from fastapi.routing import APIRoute
    from main import app
    from routers import ordenes as router_ordenes
    from services import escaneo, numeracion

    rutas = {(m, r.path) for r in app.routes if isinstance(r, APIRoute) for m in r.methods}
    reportes = leer(BACK / "routers" / "reportes.py")
    equivalentes = {
        "clientes":         lambda: hasattr(models.RazonSocial, "clientes"),
        "productos":        lambda: hasattr(models.Cliente, "productos"),
        "historialOrdenes": lambda: hasattr(models.Cliente, "ordenes"),
        "especificacion":   lambda: {"envase", "alto", "cilindro", "cierre"} <= set(models.ClienteProducto.__table__.columns.keys()),
        "registrarEtapa":   lambda: ("POST", "/api/ordenes/{orden_id}/etapa") in rutas,
        "generarLote":      lambda: callable(router_ordenes._autogenerar_lote),
        "etapaActual":      lambda: '"etapa_actual"' in reportes,
        "fechaEstimadaFin": lambda: '"fecha_estimada"' in reportes,
        "diasDeAtraso":     lambda: '"atraso_proyectado_dias"' in reportes,
        "cerrar":           lambda: "finalizado" in leer(BACK / "models" / "produccion.py"),
        "estaRegistrada":   lambda: callable(escaneo.etapa_hecha),
        "bajoMinimo":       lambda: ("GET", "/api/stock/alertas") in rutas,
        "aplicar":          lambda: ("POST", "/api/stock/{item_id}/movimientos") in rutas,
        "siguienteNumero":  lambda: callable(numeracion.generar_numero),
        "buscarPorLote":    lambda: ("GET", "/api/trazabilidad") in rutas,
    }
    arbol = ast.parse(leer(TESIS / "generar_clases.py"))
    nodo = next(n for n in arbol.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "CLASES")
    declaradas = {}
    for clase, tupla in zip(nodo.value.keys, nodo.value.values):
        for metodo in tupla.elts[1].elts:
            declaradas[metodo.value.split("(")[0]] = clase.value
    print(f"\n[clases] operaciones declaradas: {declaradas}")
    sin_equivalente = sorted(set(declaradas) - set(equivalentes))
    assert not sin_equivalente, f"el diagrama declara operaciones que este test no sabe contrastar: {sin_equivalente}"
    for operacion in declaradas:
        assert equivalentes[operacion](), f"{declaradas[operacion]}.{operacion}(): no tiene equivalente en el sistema"


# ═══════════════════════════════════════════════════════════════ DESPLIEGUE

def test_despliegue_existen_procfile_y_vercel_json_y_el_diagrama_dice_vercel_railway_postgres():
    """DOC: generar_despliegue.py:68-76 — navegador → Vercel (Next + proxy) → Railway (FastAPI) → Postgres.
    SISTEMA: existen backend/Procfile (uvicorn) y frontend/vercel.json (Next.js).
    """
    doc_dice("generar_despliegue.py", "Vercel")
    doc_dice("generar_despliegue.py", "Railway")
    doc_dice("generar_despliegue.py", "Railway", "servidor de base de datos")
    doc_dice("generar_despliegue.py", "PostgreSQL")
    procfile = leer(BACK / "Procfile")
    assert "uvicorn main:app" in procfile and "migrate.py" in procfile
    vercel = leer(BACK.parent / "frontend" / "vercel.json")
    assert '"framework": "nextjs"' in vercel


def test_despliegue_el_jwt_no_viaja_en_la_cookie_hasta_la_api_sino_en_authorization():
    """DOC: generar_despliegue.py:82 — «llamadas del proxy a la API, con el JWT en la cookie».
    SISTEMA: el proxy lee la cookie `auth-token` del navegador y la API recibe `Authorization: Bearer`.
    """
    doc_dice("generar_despliegue.py", "con el JWT en la cookie")
    proxy = leer(FRONT / "app" / "api" / "backend" / "[...path]" / "route.ts")
    assert 'cookieStore.get("auth-token")' in proxy, "la cookie sólo se lee entre navegador y proxy"
    assert "Authorization: `Bearer ${token}`" in proxy, "hacia la API el JWT va en el encabezado"
    # El fetch hacia Railway arma sus propios headers: ni reenvía Cookie ni setea una.
    armado = proxy.split("const headers")[1].split("}")[0].lower()
    assert "cookie" not in armado
    # Y del lado de la API sólo se lee el encabezado Authorization.
    seguridad = leer(BACK / "core" / "security.py")
    assert 'startswith("Bearer ")' in seguridad
    assert "cookie" not in seguridad.lower()


# ═══════════════════════════════════════════════════════════════ SPA · CU-02

def test_cu02_alt_2a_con_razon_social_numerada_el_numero_de_la_marca_es_interno(api, limpio):
    """DOC: SPA CU-02, 2a (corregido el 8/12): si la razón social ya tiene número, el que se ingrese para la marca
    «se conserva como número interno y el alta continúa».
    SISTEMA: POST /api/clientes con un `id_cliente` distinto al de la razón social → 201, y el número que
    identifica al cliente (el que devuelve la API) es el de la razón social (routers/clientes.py
    `_resolver_id_cliente`: sumar una marca a una empresa existente es el caso normal).
    """
    doc_dice("SPA-Informe-borrador.md", "2a.", "se conserva como número interno", "el alta continúa")
    razon = f"{PREFIJO} RS CU02 S.R.L"
    r = api.post("/api/razones-sociales", json={"razon_social": razon, "numero": NUMERO_RS})
    assert r.status_code == 201, r.text
    assert r.json()["numero"] == NUMERO_RS

    r = api.post("/api/clientes", json={
        "marca": f"{PREFIJO} Marca CU02", "razon_social": razon,
        "id_cliente": ID_CLIENTE_OTRO,
    })
    assert r.status_code == 201, r.text
    assert r.json()["id_cliente"] == NUMERO_RS


# ═══════════════════════════════════════════════════════════════ PT · impresoras

def test_impresoras_el_pt_dice_dos_y_el_catalogo_real_vive_en_produccion():
    """DOC: generar_pt.js:647 — «dos extrusoras, dos impresoras y tres troqueladoras».
    SISTEMA: el catálogo de máquinas vive en la base de producción; no se puede probar acá.
    """
    doc_dice("generar_pt.js", "dos extrusoras, dos impresoras y tres troqueladoras")
    pytest.skip("requiere la base de producción")


# ═══════════════════════════════════════════════════════ DOCUMENTOS DE DEMO

def test_demo_descripcion_los_requerimientos_en_negrita_son_siete():
    """DOC: DEMO-DESCRIPCION.md «once requerimientos» y «los siete requerimientos en negrita» (DOCUMENTO).
    SISTEMA: la tabla de escenas tiene 7 RF distintos en negrita y 11 RF en total.
    """
    doc_dice("DEMO-DESCRIPCION.md", "once requerimientos")
    doc_dice("DEMO-DESCRIPCION.md", "siete requerimientos en negrita")
    doc_no_dice("DEMO-DESCRIPCION.md", "seis requerimientos en negrita")
    filas = [l for l in leer(TESIS / "DEMO-DESCRIPCION.md").splitlines()
             if re.match(r"\|\s*\d+\s*\|", l) and "RF-" in l]       # filas numeradas de la tabla de escenas
    tabla = "\n".join(filas)
    negrita = set(re.findall(r"\*\*(RF-\d+)\*\*", tabla))
    todos = set(re.findall(r"RF-\d+", tabla))
    print(f"\n[demo] RF en negrita ({len(negrita)}): {sorted(negrita)}; RF en la tabla: {len(todos)}")
    assert len(todos) == 11, "los «once» cierran"
    assert len(negrita) == 7, f"RF en negrita: {sorted(negrita)}"


def test_demo_descripcion_escena_11_el_titulo_es_donde_se_acumula_el_trabajo():
    """DOC: DEMO-DESCRIPCION.md escena 11 — «Dónde se acumula el trabajo» (DOCUMENTO).
    SISTEMA: ese es el título que tiene la pantalla en frontend/src; «Dónde se traba la planta» no existe.
    """
    doc_dice("DEMO-DESCRIPCION.md", "11", "Reportes", "Dónde se acumula el trabajo")
    doc_no_dice("DEMO-DESCRIPCION.md", "Dónde se traba la planta")
    fuentes = [p for ext in ("*.ts", "*.tsx") for p in FRONT.rglob(ext)]
    textos = {p: leer(p) for p in fuentes}
    con_doc = [p for p, t in textos.items() if "Dónde se traba la planta" in t]
    con_real = [p.name for p, t in textos.items() if "Dónde se acumula el trabajo" in t]
    print(f"\n[escena 11] texto real en: {con_real}")
    assert not con_doc
    assert con_real


def test_demo_guion_el_usuario_y_la_contrasena_del_guion_son_los_que_siembra_el_seed():
    """DOC: demo-guion.md indica el usuario demo `demo@etiplast.local` y su contraseña.
    SISTEMA: backend/tools/seed_demo.py siembra ese usuario con esa misma contraseña (no se imprime ninguna acá).
    """
    doc_dice("demo-guion.md", "demo@etiplast.local", "contraseña")
    texto = leer(TESIS / "demo-guion.md")
    del_guion = re.search(r"`demo@etiplast\.local`[^\n]*contraseña\s+`([^`]+)`", texto)
    assert del_guion, "no se encontró la contraseña en el guion"
    seed = leer(BACK / "tools" / "seed_demo.py")
    del_seed = re.search(r"^DEMO_PASSWORD\s*=\s*[\"']([^\"']+)[\"']", seed, flags=re.M)
    assert del_seed, "no se encontró DEMO_PASSWORD en el seed"
    email_seed = re.search(r"^DEMO_EMAIL\s*=\s*[\"']([^\"']+)[\"']", seed, flags=re.M)
    assert email_seed and email_seed.group(1) == "demo@etiplast.local"
    assert del_guion.group(1) == del_seed.group(1), "la contraseña del guion difiere de la del seed"


def test_demo_guion_el_comando_del_seed_apunta_a_un_archivo_que_existe_y_a_las_variables_que_lee():
    """DOC: demo-guion.md — `cd backend && SEED_DATABASE_URL=… venv/bin/python tools/seed_demo.py`.
    SISTEMA: existe backend/tools/seed_demo.py; lee SEED_DATABASE_URL o TEST_DATABASE_URL y nunca DATABASE_URL, como dice el guion.
    """
    doc_dice("demo-guion.md", "cd backend", "SEED_DATABASE_URL", "tools/seed_demo.py", ventana=4)
    doc_dice("demo-guion.md", "TEST_DATABASE_URL", "nunca `DATABASE_URL`", ventana=4)
    assert (BACK / "tools" / "seed_demo.py").is_file()
    assert not (BACK / "seed_demo.py").exists()
    seed = leer(BACK / "tools" / "seed_demo.py")
    variables = set(re.findall(r"getenv\(\s*[\"']([A-Z_]+)[\"']", seed))
    print(f"\n[seed] variables de entorno que lee: {sorted(variables)}")
    assert variables == {"SEED_DATABASE_URL", "TEST_DATABASE_URL"}
    assert "DATABASE_URL" not in variables


# ═══════════════════════════════════════════════════ REGLAS-NEGOCIO.md

TOLERANCIA_LINEAS = 5   # las citas `archivo:línea` envejecen: se pide que la regla viva cerca de donde dice


def _buscar(archivo: str, fragmento: str, despues_de: str = None) -> int:
    """Línea (desde 1) del primer renglón con `fragmento`, a partir de `despues_de`."""
    lineas = leer(BACK / archivo).splitlines()
    inicio = 0
    if despues_de:
        inicio = next(i for i, l in enumerate(lineas) if despues_de in l)
    for i in range(inicio, len(lineas)):
        if fragmento in lineas[i]:
            return i + 1
    raise AssertionError(f"{archivo}: no aparece {fragmento!r}")


# (n.º de regla, archivo, fragmento que la identifica, a partir de)
REGLAS = [
    (1, "routers/ordenes.py", "raise HTTPException(status_code=409, detail=_FALTA_VERIFICAR)", None),
    (2, "routers/ordenes.py", "if cierre and not orden.responsable_id and not orden.verificado_en:", None),
    (3, "routers/ordenes.py", "escaneo.etapas_faltantes(db, orden)", None),
    (4, "routers/ordenes.py", "Hace falta el motivo", None),
    (5, "routers/ordenes.py", "ya está marcada para rehacer", None),
    (6, "routers/ordenes.py", "El retrabajo: especificación heredada, producción en blanco", None),
    (7, "routers/ordenes.py", "Falta la máquina", None),
    (8, "routers/ordenes.py", "no es de {escaneo.ETIQUETA[etapa]}", None),
    (9, "routers/ordenes.py", "Máquina inexistente o dada de baja", None),
    (10, "routers/ordenes.py", "no se puede escanear", None),
    (11, "routers/ordenes.py", "no hay nada que verificar", None),
    (12, "routers/ordenes.py", "Etapa inválida", None),
    (13, "routers/clientes.py", "raise HTTPException(", "if choca:"),
    (14, "services/numeracion.py", "pg_advisory_xact_lock(hashtext(:prefijo))", None),
    (15, "services/extrusion.py", "film = cant * alto / _CENTIMETROS_POR_METRO", None),
    (16, "services/extrusion.py", "rounding=ROUND_CEILING", None),
]


def _citas_de_reglas() -> dict:
    """{n: (archivo, línea)} con la PRIMERA cita `archivo:línea` de cada fila numerada de REGLAS-NEGOCIO.md."""
    citas = {}
    for fila in leer(TESIS / "REGLAS-NEGOCIO.md").splitlines():
        m = re.match(r"\|\s*(\d+)\s*\|.*?`((?:routers|services)/[\w/]+\.py):(\d+)`", fila)
        if m:
            citas[int(m.group(1))] = (m.group(2), int(m.group(3)))
    return citas


@pytest.mark.parametrize("n, archivo, fragmento, despues_de", REGLAS, ids=[f"regla_{r[0]:02d}" for r in REGLAS])
def test_reglas_negocio_cada_regla_vive_donde_dice_el_documento(n, archivo, fragmento, despues_de):
    """DOC: REGLAS-NEGOCIO.md — cada regla cita `archivo:línea` (DOCUMENTO, la actualiza otro frente).
    SISTEMA: la regla existe en ese archivo y su línea real está a no más de 5 líneas de la citada.
    """
    citas = _citas_de_reglas()
    assert n in citas, f"REGLAS-NEGOCIO.md no tiene una fila numerada {n} con una cita archivo:línea"
    citado, linea_citada = citas[n]
    assert citado == archivo, f"regla {n}: el documento cita {citado} y la regla vive en {archivo}"
    real = _buscar(archivo, fragmento, despues_de)
    print(f"\n[regla {n:02d}] doc {citado}:{linea_citada} -> real {archivo}:{real} (diferencia {real - linea_citada:+d})")
    assert abs(real - linea_citada) <= TOLERANCIA_LINEAS, (
        f"regla {n}: el documento cita {linea_citada} y la regla vive en {real} "
        f"(diferencia {real - linea_citada:+d}; se tolera ±{TOLERANCIA_LINEAS})"
    )
