"""La demostración online se borra y se rehace sola: que nunca le toque a otra base."""
import pytest

from tools.demo_online import motivo_para_no_borrar
from tools.seed_demo import se_puede_sembrar

REMOTA = "postgresql://u:c@algo.proxy.rlwy.net:1234/"


def test_rehace_la_demostracion_vacia_o_ya_sembrada():
    assert motivo_para_no_borrar("etiplast_demo", hay_cuenta=False, filas=0) is None
    assert motivo_para_no_borrar("etiplast_demo", hay_cuenta=True, filas=12) is None


@pytest.mark.parametrize("nombre", ["railway", "etiplast_dev", "etiplast_demo2", "postgres", "", None])
def test_no_borra_una_base_con_otro_nombre(nombre):
    # Ni siquiera si adentro estuviera la cuenta de demostración, ni si está vacía.
    assert "se llama" in motivo_para_no_borrar(nombre, hay_cuenta=True, filas=12)
    assert "se llama" in motivo_para_no_borrar(nombre, hay_cuenta=False, filas=0)


def test_no_borra_si_hay_datos_y_no_esta_la_cuenta():
    assert "tiene datos" in motivo_para_no_borrar("etiplast_demo", hay_cuenta=False, filas=1)


def test_el_sembrado_acepta_la_demostracion_online_y_las_descartables():
    assert se_puede_sembrar(REMOTA + "etiplast_demo")
    assert se_puede_sembrar("postgresql+psycopg2://test:test@localhost:5459/etiplast_test")
    assert se_puede_sembrar("postgresql://yo@localhost:5432/etiplast_capturas")


@pytest.mark.parametrize("url", [
    REMOTA + "railway",
    REMOTA + "etiplast_test",
    REMOTA + "etiplast_demo_vieja",
    "postgresql://etiplast_demo:c@algo.proxy.rlwy.net:1234/railway",
    "postgresql://u:c@localhost:5432/etiplast_dev",
])
def test_el_sembrado_rechaza_cualquier_otra(url):
    assert not se_puede_sembrar(url)
