"""Unitarios: las reglas puras del riesgo de incumplimiento y de los turnos.

Sin base de datos: son cuentas sobre números. Los endpoints que las usan se
prueban en tests/integration/test_reporte_riesgo_turnos.py.
"""
from datetime import datetime, timezone

import pytest

from services.plazos import (
    TURNOS, calcular_riesgo, espera_de_cola, turno_de_instante, turno_de_hora,
)

INICIOS = (6, 14, 22)  # mañana, tarde, noche


@pytest.mark.parametrize("hora,esperado", [
    (6, "manana"), (13, "manana"),
    (14, "tarde"), (21, "tarde"),
    (22, "noche"), (23, "noche"),
    (0, "noche"), (5, "noche"),   # la noche cruza la medianoche
])
def test_turno_por_hora(hora, esperado):
    assert turno_de_hora(hora, *INICIOS) == esperado


def test_turno_con_limites_distintos():
    # Planta con turnos 7 / 15 / 23: a las 6 todavía es noche.
    assert turno_de_hora(6, 7, 15, 23) == "noche"
    assert turno_de_hora(7, 7, 15, 23) == "manana"
    assert turno_de_hora(23, 7, 15, 23) == "noche"


def test_turno_de_instante_usa_la_hora_local_de_la_planta():
    # 01:00 UTC = 22:00 en Buenos Aires (UTC-3) del día anterior → noche.
    t = datetime(2033, 6, 2, 1, 0, tzinfo=timezone.utc)
    assert turno_de_instante(t, *INICIOS) == "noche"
    # 12:00 UTC = 09:00 local → mañana.
    t = datetime(2033, 6, 2, 12, 0, tzinfo=timezone.utc)
    assert turno_de_instante(t, *INICIOS) == "manana"


def test_hay_tres_turnos():
    assert set(TURNOS) == {"manana", "tarde", "noche"}


def test_riesgo_en_termino():
    # Faltan 2 días y quedan 10: 20% del tiempo.
    assert calcular_riesgo(2, 10, 80) == (0.2, "en_termino")


def test_riesgo_en_riesgo_al_llegar_al_umbral():
    # 8 de 10 = 80%: justo el umbral ya es «en riesgo».
    assert calcular_riesgo(8, 10, 80) == (0.8, "en_riesgo")


def test_riesgo_demorada_al_llegar_a_uno():
    assert calcular_riesgo(10, 10, 80) == (1.0, "demorada")
    assert calcular_riesgo(15, 10, 80)[1] == "demorada"


def test_riesgo_fecha_ya_vencida_es_demorada_con_indice_al_menos_uno():
    indice, estado = calcular_riesgo(0, -3, 80)
    assert estado == "demorada"
    assert indice >= 1.0


def test_riesgo_vence_hoy_y_falta_trabajo_es_demorada():
    assert calcular_riesgo(2, 0, 80)[1] == "demorada"


def test_riesgo_vence_hoy_y_no_falta_nada_esta_en_termino():
    assert calcular_riesgo(0, 0, 80) == (0.0, "en_termino")


def test_el_umbral_lo_define_el_admin():
    assert calcular_riesgo(5, 10, 50)[1] == "en_riesgo"
    assert calcular_riesgo(5, 10, 90)[1] == "en_termino"


def test_espera_de_cola_es_division_entera_por_extrusoras():
    # 1 orden adelante y 2 extrusoras: hay una libre, no espera.
    assert espera_de_cola(1, 2, 1.5) == 0
    # 2 adelante y 2 extrusoras: espera una vuelta completa.
    assert espera_de_cola(2, 2, 1.5) == 1.5
    # 5 adelante, 2 extrusoras: dos vueltas.
    assert espera_de_cola(5, 2, 1.0) == 2.0


def test_espera_de_cola_sin_extrusoras_cuenta_como_una():
    assert espera_de_cola(3, 0, 1.0) == 3.0
