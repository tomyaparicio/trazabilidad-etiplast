"""Pruebas de CONFORMIDAD tesis ↔ sistema (auditoría del 8/12/2026).

No son parte de la suite normal: los archivos se llaman `prueba_*.py`, así que
`pytest` a secas no los junta (pytest.ini pide `test_*.py`). Se corren a mano:

    cd backend && venv/bin/python -m pytest -o addopts="" -rA \
        tests/integration/auditoria_tesis/prueba_*.py

Cada prueba pone lado a lado lo que DICE el documento (`doc_dice`) y lo que el
sistema HACE al ejercitarlo (API, base o código), y afirma que coinciden:
«DOC dice X → SISTEMA hace X». Cuando la auditoría encontró una brecha, o se
corrigió el código (la prueba afirma el comportamiento nuevo) o se corrigió el
documento (la prueba afirma que el texto ya dice lo que el sistema hace).
Si el sistema o el documento retroceden, la prueba correspondiente FALLA: son
la red de seguridad de la tabla «tesis ↔ sistema».

Las citas al documento NO fijan números de línea (se corren cuando se edita el
texto): `doc_dice` busca el fragmento en una ventana de pocas líneas.
"""
import re
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[4]
TESIS = RAIZ / "docs" / "tesis"
FRONT = RAIZ / "frontend" / "src"
BACK = RAIZ / "backend"


def leer(ruta: Path) -> str:
    return ruta.read_text(encoding="utf-8")


VENTANA = 6  # líneas contiguas dentro de las cuales deben aparecer todos los fragmentos


def _norm(texto: str) -> str:
    return re.sub(r"\s+", " ", texto).lower()


def linea(archivo: str, n: int) -> str:
    """Línea `n` (desde 1) de un archivo de docs/tesis (sólo para depurar)."""
    return leer(TESIS / archivo).splitlines()[n - 1]


def doc_encuentra(archivo: str, *fragmentos: str, ventana: int = VENTANA):
    """Devuelve la primera línea (desde 1) donde empieza una ventana de `ventana`
    líneas que contiene TODOS los fragmentos (sin mayúsculas ni saltos), o None."""
    lineas = leer(TESIS / archivo).splitlines()
    buscados = [_norm(f) for f in fragmentos]
    for i in range(len(lineas)):
        texto = _norm(" ".join(lineas[i:i + ventana]))
        if all(f in texto for f in buscados):
            return i + 1
    return None


def doc_dice(archivo: str, *fragmentos: str, ventana: int = VENTANA) -> int:
    """Afirma que el documento dice todos los fragmentos, cerca unos de otros.

    Robusto al corrimiento de líneas: no se fija ningún número. Devuelve la línea
    donde la encontró (para mensajes)."""
    donde = doc_encuentra(archivo, *fragmentos, ventana=ventana)
    assert donde is not None, f"{archivo} no dice {list(fragmentos)!r} (en {ventana} líneas contiguas)"
    return donde


def doc_no_dice(archivo: str, *fragmentos: str) -> None:
    """Afirma que NINGUNO de los fragmentos aparece en el documento."""
    texto = _norm(leer(TESIS / archivo))
    presentes = [f for f in fragmentos if _norm(f) in texto]
    assert not presentes, f"{archivo} todavía dice {presentes!r}"


@pytest.fixture()
def api_como(api):
    """Mismo TestClient que `api`, pero autenticado con el rol que se pida.

    Se pisa sólo `verify_token`; `verify_admin` y `require_permiso` quedan
    reales, así que rechazan igual que en producción. `api` limpia los
    overrides al terminar.
    """
    from main import app
    from core.security import verify_admin, verify_token

    def _como(role: str, user_id=None, email=None):
        usuario = {"email": email or f"pytest-{role}@test.local", "role": role, "id": user_id}
        app.dependency_overrides[verify_token] = lambda: usuario
        app.dependency_overrides.pop(verify_admin, None)
        return api

    return _como
