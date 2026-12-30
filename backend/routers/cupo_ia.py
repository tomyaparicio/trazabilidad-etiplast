"""Tope diario de gasto en IA de la demostración online.

La clave de la demostración es pública y cada pregunta al asistente gasta
crédito de verdad. Antes de llamar a Claude, el servidor web reserva acá el
costo más alto posible; al terminar lo cierra con el real. Si algo se corta en el
medio, la reserva queda gastada: el error siempre cae del lado de no pasarse.

El sistema de la empresa no usa esto. Sin `TOPE_IA_USD_DIA`, no hay cupo.
"""
import os
import secrets
import threading
from datetime import date, datetime
from typing import Callable
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Depends, HTTPException

from core.security import verify_token

router = APIRouter(prefix="/api/ia", tags=["ia"])

# Lo más caro es leer una hoja: 16.000 tokens de salida de Opus más la foto.
RESERVA_USD = 0.35


def _hoy() -> date:
    return datetime.now(ZoneInfo("America/Argentina/Cordoba")).date()


class Cupo:
    """En memoria: la demostración corre en un solo proceso y no hace falta una tabla."""

    def __init__(self, tope: float, hoy: Callable[[], date] = _hoy):
        self.tope, self._hoy = tope, hoy
        self._dia, self._gastado, self._abiertas = hoy(), 0.0, set()
        self._candado = threading.Lock()

    def _cambio_de_dia(self) -> None:
        if (hoy := self._hoy()) != self._dia:
            self._dia, self._gastado, self._abiertas = hoy, 0.0, set()

    def reservar(self) -> str | None:
        with self._candado:
            self._cambio_de_dia()
            comprometido = self._gastado + RESERVA_USD * (len(self._abiertas) + 1)
            if comprometido > self.tope + 1e-9:
                return None
            reserva = secrets.token_urlsafe(16)
            self._abiertas.add(reserva)
            return reserva

    def cerrar(self, reserva: str, usd: float) -> bool:
        """Cada reserva se cierra una sola vez: nadie puede devolver gasto ajeno."""
        with self._candado:
            self._cambio_de_dia()
            if reserva not in self._abiertas:
                return False
            self._abiertas.remove(reserva)
            self._gastado += usd
            return True


cupo = Cupo(float(os.getenv("TOPE_IA_USD_DIA") or 0))


@router.post("/reservas", status_code=201, summary="Reservar gasto de IA (sólo la demostración)")
def reservar(_user: dict = Depends(verify_token)):
    reserva = cupo.reservar()
    if reserva is None:
        raise HTTPException(status_code=429, detail="No queda cupo de IA por hoy")
    return {"id": reserva}


@router.post("/reservas/{reserva}/cierre", summary="Cerrar una reserva con lo que costó de verdad")
def cerrar(
    reserva: str,
    usd: float = Body(..., embed=True, ge=0, allow_inf_nan=False),
    _user: dict = Depends(verify_token),
):
    if not cupo.cerrar(reserva, usd):
        raise HTTPException(status_code=404, detail="Esa reserva no existe o ya se cerró")
    return {"ok": True}
