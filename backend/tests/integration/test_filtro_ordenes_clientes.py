"""Integración: filtrar Clientes por año, mes y responsable.

El cliente no guarda ninguno de los tres: salen de sus ÓRDENES. «Marzo de 2031 y
responsable Ana» son las marcas con al menos una orden de marzo de 2031 A CARGO
de Ana — la misma orden cumple todo, no una para la fecha y otra para la persona.

Los años son futuros a propósito: la base de prueba se comparte con otros tests,
y así ninguna orden ajena se cuela en los resultados.
"""
import io
from datetime import date, datetime, timezone

import pytest
from openpyxl import load_workbook

PREFIJO = "PYTEST FILTRO ORDENES"


def _cliente(api, marca):
    r = api.post("/api/clientes", json={"marca": f"{PREFIJO} {marca}"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


@pytest.fixture()
def personas(db_session):
    from models import User
    salida = {}
    for nombre in ("Ana", "Beto", "Carla"):
        email = f"pytest-filtro-{nombre.lower()}@test.local"
        u = db_session.query(User).filter(User.email == email).first()
        if not u:
            u = User(email=email, hashed_password="x-not-used-in-tests", role="user",
                     is_active=True, nombre=nombre, apellido="Filtro")
            db_session.add(u)
            db_session.commit()
        salida[nombre] = u.id
    return salida


@pytest.fixture()
def cartera(api, db_session, personas):
    """ALFA: marzo/2031 con Ana y mayo/2031 con Beto. BETA: marzo/2032 con Beto.
    GAMMA: marzo/2031 sin responsable. DELTA: sin órdenes."""
    from models import OrdenTrabajo
    ids = {m: _cliente(api, m) for m in ("ALFA", "BETA", "GAMMA", "DELTA")}

    def orden(marca, fecha, persona=None, **extra):
        o = OrdenTrabajo(
            numero=f"PYF-{len(creadas) + 1:04d}", cliente_id=ids[marca], fecha=fecha,
            responsable_id=personas.get(persona), estado="pendiente", **extra)
        db_session.add(o)
        db_session.commit()
        creadas.append(o.id)
        return o

    creadas = []
    orden("ALFA", date(2031, 3, 10), "Ana")
    orden("ALFA", date(2031, 5, 2), "Beto")
    orden("BETA", date(2032, 3, 31), "Beto")
    orden("GAMMA", date(2031, 3, 1))
    yield {"ids": ids, "orden": orden}
    db_session.rollback()
    db_session.query(OrdenTrabajo).filter(OrdenTrabajo.id.in_(creadas)).delete(synchronize_session=False)
    db_session.commit()
    for cid in ids.values():
        api.delete(f"/api/clientes/{cid}")


def _marcas(api, **params):
    r = api.get("/api/clientes", params={"search": PREFIJO, "per_page": 100, **params})
    assert r.status_code == 200, r.text
    d = r.json()
    marcas = [c["marca"].removeprefix(f"{PREFIJO} ") for c in d["data"]]
    # Una marca con varias órdenes que cumplen no se repite ni infla el total.
    assert len(marcas) == len(set(marcas)) == d["total"]
    return set(marcas)


def test_sin_filtros_estan_todas_hasta_la_que_no_tiene_ordenes(api, cartera):
    assert _marcas(api) == {"ALFA", "BETA", "GAMMA", "DELTA"}


def test_por_anio(api, cartera):
    assert _marcas(api, year=2031) == {"ALFA", "GAMMA"}
    assert _marcas(api, year=2032) == {"BETA"}
    assert _marcas(api, year=2033) == set()


def test_por_mes_de_un_anio(api, cartera):
    assert _marcas(api, year=2031, month=3) == {"ALFA", "GAMMA"}
    assert _marcas(api, year=2031, month=5) == {"ALFA"}
    assert _marcas(api, year=2032, month=3) == {"BETA"}   # el 31 entra
    assert _marcas(api, year=2031, month=4) == set()


def test_por_responsable(api, cartera, personas):
    assert _marcas(api, responsable_id=personas["Ana"]) == {"ALFA"}
    assert _marcas(api, responsable_id=personas["Beto"]) == {"ALFA", "BETA"}
    assert _marcas(api, responsable_id=personas["Carla"]) == set()


def test_todo_junto_lo_cumple_una_misma_orden(api, cartera, personas):
    assert _marcas(api, year=2031, month=3, responsable_id=personas["Ana"]) == {"ALFA"}
    # ALFA tiene una orden de marzo y otra de Beto, pero ninguna de marzo CON Beto.
    assert _marcas(api, year=2031, month=3, responsable_id=personas["Beto"]) == set()


def test_se_suma_a_los_filtros_de_siempre(api, cartera):
    r = api.get("/api/clientes", params={"search": f"{PREFIJO} GAMMA", "year": 2031})
    assert [c["marca"] for c in r.json()["data"]] == [f"{PREFIJO} GAMMA"]
    assert _marcas(api, year=2031, razon_social="NO EXISTE ESTA RAZON SOCIAL SA") == set()


def test_una_orden_borrada_no_cuenta(api, cartera, personas, db_session):
    o = cartera["orden"]("DELTA", date(2034, 1, 5), "Carla")
    assert _marcas(api, year=2034) == {"DELTA"}
    o.borrado_en = datetime.now(timezone.utc)
    db_session.commit()
    assert _marcas(api, year=2034) == set()
    f = api.get("/api/dashboard/filtros").json()
    assert 2034 not in f["anios_ordenes"]
    assert personas["Carla"] not in [p["id"] for p in f["responsables"]]


def test_orden_sin_fecha_vale_por_el_dia_en_que_se_cargo_en_argentina(api, cartera):
    # 01/01/2036 a las 01:30 UTC todavía es 31/12/2035 acá.
    cartera["orden"]("DELTA", None, created_at=datetime(2036, 1, 1, 1, 30, tzinfo=timezone.utc))
    assert _marcas(api, year=2035, month=12) == {"DELTA"}
    assert _marcas(api, year=2036) == set()
    assert 2035 in api.get("/api/dashboard/filtros").json()["anios_ordenes"]


@pytest.mark.parametrize("malo", [{"month": 13}, {"month": 0}, {"year": 1}, {"responsable_id": "ana"}])
def test_valores_imposibles_se_rechazan(api, malo):
    assert api.get("/api/clientes", params=malo).status_code == 422
    assert api.get("/api/clientes/export/excel", params=malo).status_code == 422


def test_opciones_para_los_desplegables(api, cartera, personas):
    f = api.get("/api/dashboard/filtros").json()
    assert f["anios_ordenes"] == sorted(set(f["anios_ordenes"]), reverse=True)
    assert {2031, 2032} <= set(f["anios_ordenes"])
    # Sólo quien tiene órdenes a cargo: elegir a alguien nunca da una lista vacía.
    nombres = {p["id"]: p["nombre"] for p in f["responsables"]}
    assert nombres[personas["Ana"]] == "Ana Filtro"
    assert nombres[personas["Beto"]] == "Beto Filtro"
    assert personas["Carla"] not in nombres
    lista = [p["nombre"] for p in f["responsables"]]
    assert lista == sorted(lista, key=str.upper)


def _excel(api, **params):
    r = api.get("/api/clientes/export/excel", params=params)
    assert r.status_code == 200, r.text
    filas = load_workbook(io.BytesIO(r.content)).active.iter_rows(min_row=2, max_col=2, values_only=True)
    return [m.removeprefix(f"{PREFIJO} ") for _, m in filas if m and m.startswith(PREFIJO)]


def test_el_excel_trae_lo_mismo_que_la_lista(api, cartera, personas):
    assert sorted(_excel(api)) == ["ALFA", "BETA", "DELTA", "GAMMA"]
    assert sorted(_excel(api, year=2031)) == ["ALFA", "GAMMA"]
    assert _excel(api, year=2031, month=3, responsable_id=personas["Ana"]) == ["ALFA"]
    assert _excel(api, search=f"{PREFIJO} BETA") == ["BETA"]
    assert _excel(api, razon_social="NO EXISTE ESTA RAZON SOCIAL SA") == []
