"""El tope de gasto en IA de la demostración: su clave es pública y el crédito es real."""
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from core.security import verify_token
from routers import cupo_ia
from routers.cupo_ia import RESERVA_USD, Cupo


def test_sin_tope_configurado_no_hay_ia():
    assert Cupo(0).reservar() is None


def test_corta_al_llegar_al_tope():
    c, llamadas = Cupo(1.0), 0
    while reserva := c.reservar():
        c.cerrar(reserva, 0.10)
        llamadas += 1
        assert llamadas < 100
    # Con 0,60 gastados todavía entra una reserva; con 0,70 ya no.
    assert llamadas == 7


def test_las_que_estan_en_curso_cuentan_por_su_maximo():
    c = Cupo(RESERVA_USD * 3)
    assert [c.reservar() is not None for _ in range(4)] == [True] * 3 + [False]


def test_una_reserva_no_se_cierra_dos_veces_ni_se_inventa():
    c = Cupo(RESERVA_USD)
    reserva = c.reservar()
    assert not c.cerrar("inventada", 0)
    assert c.reservar() is None
    assert c.cerrar(reserva, 0.01)
    assert not c.cerrar(reserva, 0)


def test_lo_gastado_no_se_pierde_aunque_supere_la_reserva():
    c = Cupo(1.0)
    c.cerrar(c.reservar(), 0.95)
    assert c.reservar() is None


def test_al_otro_dia_arranca_de_cero():
    dia = [date(2026, 12, 30)]
    c = Cupo(RESERVA_USD, hoy=lambda: dia[0])
    c.cerrar(c.reservar(), RESERVA_USD)
    assert c.reservar() is None
    dia[0] = date(2026, 12, 31)
    assert c.reservar()


@pytest.fixture()
def web(monkeypatch):
    monkeypatch.setattr(cupo_ia, "cupo", Cupo(RESERVA_USD))
    app = FastAPI()
    app.include_router(cupo_ia.router)
    return app


def test_sin_sesion_no_se_reserva(web):
    assert TestClient(web).post("/api/ia/reservas").status_code in (401, 403)


def test_no_se_puede_devolver_gasto_con_un_numero_raro(web):
    web.dependency_overrides[verify_token] = lambda: {"sub": "x"}
    c = TestClient(web, raise_server_exceptions=False)
    reserva = c.post("/api/ia/reservas").json()["id"]
    ruta = f"/api/ia/reservas/{reserva}/cierre"
    for malo in ("-5", "NaN", "-Infinity", '"abc"', "null"):
        r = c.post(ruta, content=f'{{"usd": {malo}}}', headers={"content-type": "application/json"})
        assert r.status_code >= 400, malo
    assert c.post("/api/ia/reservas").status_code == 429
    assert c.post(ruta, json={"usd": 0}).status_code == 200
    assert c.post(ruta, json={"usd": 0}).status_code == 404
    assert c.post("/api/ia/reservas").status_code == 201
