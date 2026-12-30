"""
Parámetros de producción que el administrador cambia sin tocar código.

ACÁ VIVE EL CATÁLOGO: qué parámetros existen, cómo se llaman, en qué unidad
van, entre qué límites y cuánto valen si nadie los cambió. La tabla
`parametros` guarda sólo lo que el admin cambió; una clave sin fila vale su
defecto. Así una base recién migrada se comporta exactamente como antes de que
existiera esto.

Para sumar un parámetro nuevo alcanza con agregarlo a `CATALOGO`: la pantalla
de administración y el endpoint lo toman solos.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from models import Parametro


@dataclass(frozen=True)
class Definicion:
    nombre: str
    unidad: str
    minimo: float
    maximo: float
    defecto: float
    # Si sólo admite números enteros (un micronaje de 62,5 no existe en planta).
    entero: bool
    ayuda: str


CATALOGO: Dict[str, Definicion] = {
    "micronaje_por_defecto": Definicion(
        nombre="Micronaje por defecto",
        unidad="µ",
        # Límites holgados a propósito: frenan el dedo de más (un 0, un 600),
        # no las decisiones de la planta.
        minimo=1,
        maximo=500,
        defecto=60,
        entero=True,
        ayuda=(
            "Con qué micronaje arranca una orden nueva de film. En cada orden se "
            "puede cambiar. No se usa en la autoadhesiva: compra el material hecho."
        ),
    ),
    # — Turnos de planta (OE-3: cuellos de botella por turno) —
    # Hora de arranque de cada turno, hora entera de 0 a 23. El turno noche
    # cruza la medianoche: va desde su hora hasta el arranque de la mañana.
    "turno_manana_desde": Definicion(
        nombre="Turno mañana: desde las", unidad="h", minimo=0, maximo=23,
        defecto=6, entero=True,
        ayuda="Hora en que empieza el turno mañana. Termina cuando empieza el turno tarde.",
    ),
    "turno_tarde_desde": Definicion(
        nombre="Turno tarde: desde las", unidad="h", minimo=0, maximo=23,
        defecto=14, entero=True,
        ayuda="Hora en que empieza el turno tarde. Termina cuando empieza el turno noche.",
    ),
    "turno_noche_desde": Definicion(
        nombre="Turno noche: desde las", unidad="h", minimo=0, maximo=23,
        defecto=22, entero=True,
        ayuda=(
            "Hora en que empieza el turno noche. Cruza la medianoche: sigue "
            "hasta que empieza el turno mañana."
        ),
    ),
    # — Riesgo de incumplimiento (CU-05) —
    "umbral_riesgo_pct": Definicion(
        nombre="Umbral de riesgo de incumplimiento", unidad="%", minimo=1, maximo=100,
        defecto=80, entero=False,
        ayuda=(
            "Una orden pasa a «en riesgo» cuando los días que le faltan, sobre los "
            "días que quedan hasta la fecha comprometida, llegan a este porcentaje. "
            "Al 100% o más está demorada."
        ),
    ),
    # — Plazos de referencia por etapa (CU-11, alternativa) —
    # Se usan sólo cuando una etapa todavía no tiene historial propio.
    "dias_referencia_extrusion": Definicion(
        nombre="Plazo de referencia: extrusión", unidad="días", minimo=0.5, maximo=60,
        defecto=1, entero=False,
        ayuda=(
            "Cuánto se estima que tarda la extrusión mientras la planta no tenga "
            "tiempos reales medidos. La estimación que lo usa se marca como provisoria."
        ),
    ),
    "dias_referencia_impresion": Definicion(
        nombre="Plazo de referencia: impresión", unidad="días", minimo=0.5, maximo=60,
        defecto=2, entero=False,
        ayuda=(
            "Cuánto se estima que tarda la impresión mientras la planta no tenga "
            "tiempos reales medidos. La estimación que lo usa se marca como provisoria."
        ),
    ),
    "dias_referencia_troquelado": Definicion(
        nombre="Plazo de referencia: troquelado", unidad="días", minimo=0.5, maximo=60,
        defecto=1, entero=False,
        ayuda=(
            "Cuánto se estima que tarda el troquelado mientras la planta no tenga "
            "tiempos reales medidos. La estimación que lo usa se marca como provisoria."
        ),
    ),
}


class ParametroDesconocido(KeyError):
    """La clave no está en el catálogo."""


class ValorInvalido(ValueError):
    """El valor no respeta los límites del parámetro. El mensaje es para la pantalla."""


def _numero(valor: float, entero: bool) -> float | int:
    return int(valor) if entero else float(valor)


def leer(db: Session, clave: str) -> float | int:
    """El valor vigente: el guardado, o el defecto si nadie lo cambió."""
    definicion = CATALOGO.get(clave)
    if definicion is None:
        raise ParametroDesconocido(clave)
    fila = db.query(Parametro).filter(Parametro.clave == clave).first()
    valor = float(fila.valor) if fila is not None else definicion.defecto
    return _numero(valor, definicion.entero)


def describir(db: Session, clave: str) -> dict:
    d = CATALOGO[clave]
    return {
        "clave": clave,
        "nombre": d.nombre,
        "unidad": d.unidad,
        "minimo": _numero(d.minimo, d.entero),
        "maximo": _numero(d.maximo, d.entero),
        "defecto": _numero(d.defecto, d.entero),
        "entero": d.entero,
        "ayuda": d.ayuda,
        "valor": leer(db, clave),
    }


def listar(db: Session) -> List[dict]:
    return [describir(db, clave) for clave in CATALOGO]


def validar(clave: str, valor: object) -> float:
    """Devuelve el valor como número, o levanta con un mensaje para la pantalla."""
    definicion = CATALOGO.get(clave)
    if definicion is None:
        raise ParametroDesconocido(clave)
    # `bool` es subclase de `int` en Python: un `true` no es un micronaje.
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        raise ValorInvalido(f"{definicion.nombre}: tiene que ser un número.")
    numero = float(valor)
    if definicion.entero and not numero.is_integer():
        raise ValorInvalido(f"{definicion.nombre}: tiene que ser un número entero.")
    if not definicion.minimo <= numero <= definicion.maximo:
        raise ValorInvalido(
            f"{definicion.nombre}: tiene que estar entre "
            f"{_numero(definicion.minimo, definicion.entero)} y "
            f"{_numero(definicion.maximo, definicion.entero)} {definicion.unidad}."
        )
    return numero


def guardar(db: Session, clave: str, valor: object) -> tuple[float | int, float | int]:
    """Valida y guarda. Devuelve (anterior, nuevo). NO hace commit."""
    numero = validar(clave, valor)
    anterior = leer(db, clave)
    fila = db.query(Parametro).filter(Parametro.clave == clave).first()
    if fila is None:
        db.add(Parametro(clave=clave, valor=numero))
    else:
        fila.valor = numero
    db.flush()
    return anterior, _numero(numero, CATALOGO[clave].entero)


def micronaje_por_defecto(db: Session) -> Optional[float]:
    """Atajo para el alta de órdenes."""
    return float(leer(db, "micronaje_por_defecto"))
