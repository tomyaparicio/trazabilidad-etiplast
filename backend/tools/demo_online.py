"""Deja la demostración online como recién hecha: vacía, migrada y sembrada.

La cuenta de la demostración es pública (figura en el instructivo de la tesis),
así que cualquiera puede entrar y cambiar lo que quiera. Esto corre todas las
madrugadas en Railway y la devuelve a su estado inicial, con fechas de hoy.

BORRA TODA LA BASE. Por eso se niega si no se cumplen las dos cosas:
  1. La base se llama exactamente «etiplast_demo».
  2. Está sin datos, o adentro está la cuenta de demostración. Una base con
     clientes o usuarios y sin esa cuenta no es la demostración.

    DATABASE_URL=.../etiplast_demo python3 tools/demo_online.py
"""
import os
import subprocess
import sys

_BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BASE = "etiplast_demo"
CUENTA = "demo@etiplast.local"


def motivo_para_no_borrar(nombre: str | None, hay_cuenta: bool, filas: int) -> str | None:
    """`None` = es la demostración y se puede rehacer."""
    if nombre != BASE:
        return f"la base se llama «{nombre}», no «{BASE}»"
    if filas and not hay_cuenta:
        return f"tiene datos y no está la cuenta {CUENTA}"
    return None


def _mirar(conexion) -> tuple[bool, int]:
    """Si está la cuenta de demostración, y cuántos usuarios y clientes hay."""
    def existe(tabla: str) -> bool:
        return conexion.execute(text("SELECT to_regclass(:t)"), {"t": f"public.{tabla}"}).scalar() is not None

    filas = sum(conexion.execute(text(f"SELECT count(*) FROM {t}")).scalar()
                for t in ("users", "clientes") if existe(t))
    hay_cuenta = existe("users") and bool(conexion.execute(
        text("SELECT count(*) FROM users WHERE email = :e"), {"e": CUENTA}).scalar())
    return hay_cuenta, filas


def rehacer(url: str) -> None:
    motor = create_engine(url)
    # El nombre se le pregunta al servidor: es la base donde de verdad se va a borrar.
    with motor.begin() as c:
        motivo = motivo_para_no_borrar(c.execute(text("SELECT current_database()")).scalar(), *_mirar(c))
        if motivo:
            sys.exit(f"ABORTA, no se tocó nada: {motivo}.")
        # Si alguien está usando la demostración, esperar un poco y no colgarse.
        c.execute(text("SET LOCAL lock_timeout = '60s'"))
        c.execute(text("DROP SCHEMA public CASCADE"))
        c.execute(text("CREATE SCHEMA public"))
    motor.dispose()

    entorno = {**os.environ, "DATABASE_URL": url, "SEED_DATABASE_URL": url}
    for paso in ("migrations/migrate.py", "tools/seed_demo.py"):
        subprocess.run([sys.executable, paso], cwd=_BACKEND, env=entorno, check=True)


if __name__ == "__main__":
    destino = os.getenv("DATABASE_URL", "")
    if not destino or make_url(destino).database != BASE:
        sys.exit(f"ABORTA, no se tocó nada: DATABASE_URL no apunta a «{BASE}».")
    rehacer(destino)
