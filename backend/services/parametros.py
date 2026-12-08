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
