"""
Reglas puras de plazos y turnos (OE-3 · CU-05 · CU-11).

Sin base de datos ni HTTP: son cuentas sobre números, para poder probarlas
solas. El router de reportes las usa y les pone los datos.
"""
from __future__ import annotations

from datetime import datetime
from typing import Tuple
from zoneinfo import ZoneInfo

# La planta está en Argentina: el turno es la hora de la pared de la planta, no
# la del servidor (que corre en UTC) ni la del navegador de quien mira.
ZONA_PLANTA = ZoneInfo("America/Argentina/Buenos_Aires")

TURNOS = ("manana", "tarde", "noche")
ETIQUETA_TURNO = {"manana": "Mañana", "tarde": "Tarde", "noche": "Noche"}


def turno_de_hora(hora: int, manana_desde: int, tarde_desde: int, noche_desde: int) -> str:
    """El turno de una hora entera (0-23).

    Gana el turno cuya hora de arranque es la más grande que no pasa de `hora`.
    Si `hora` es anterior a los tres arranques (las 3 de la mañana con turnos
    6/14/22), todavía manda el último turno del día anterior: la noche cruza la
    medianoche sin que haga falta tratarla aparte.
    """
    inicios = {"manana": manana_desde, "tarde": tarde_desde, "noche": noche_desde}
    ya_empezados = {t: h for t, h in inicios.items() if h <= hora}
    elegibles = ya_empezados or inicios
    return max(elegibles, key=lambda t: elegibles[t])


def turno_de_instante(instante: datetime, manana_desde: int, tarde_desde: int, noche_desde: int) -> str:
    """El turno en que ocurrió un instante con zona horaria (el escaneo)."""
    local = instante.astimezone(ZONA_PLANTA)
    return turno_de_hora(local.hour, manana_desde, tarde_desde, noche_desde)


def calcular_riesgo(restantes: float, disponibles: int, umbral_pct: float) -> Tuple[float, str]:
    """Índice de riesgo de incumplimiento y su estado.

    índice = días estimados que faltan ÷ días disponibles hasta la fecha
    comprometida (desde hoy). Con piso de 1 día en el divisor: una orden que
    vence hoy y todavía necesita trabajo queda en ≥ 1, no en infinito.

      demorada   índice ≥ 1, o la fecha ya pasó
      en riesgo  índice ≥ umbral (porcentaje que fija el admin)
      en término el resto
    """
    indice = restantes / max(disponibles, 1)
    if disponibles < 0:
        indice = max(indice, 1.0)
    if indice >= 1:
        estado = "demorada"
    elif indice * 100 >= umbral_pct:
        estado = "en_riesgo"
    else:
        estado = "en_termino"
    return round(indice, 2), estado


def espera_de_cola(delante: int, extrusoras: int, dias_extrusion: float) -> float:
    """Días que una orden sin iniciar espera para entrar a una extrusora.

    Las órdenes que hay delante se reparten entre las extrusoras activas: cada
    «vuelta» completa de órdenes ocupa `dias_extrusion`. Si hay menos órdenes
    delante que extrusoras, una está libre y no espera.
    """
    return (delante // max(extrusoras, 1)) * dias_extrusion
