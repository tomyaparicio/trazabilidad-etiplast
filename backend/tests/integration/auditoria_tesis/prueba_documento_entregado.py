"""El lado DOCUMENTO de la auditoría, contra el PDF que se entregó.

Las otras pruebas leen `generar_pt.js`, la fuente del documento. Ésta cierra
el círculo: comprueba que el PDF entregado es el que sale de esa fuente y que
cada afirmación auditada figura, tal cual, en su texto.

DOC: TFG_ULTIMA_VERSION__APARICIO__TOMAS_1.pdf (97 págs., 9/11/2026 23:40).
"""
import hashlib
import shutil
import subprocess
from pathlib import Path

import pytest

from conftest import TESIS

ENTREGADO = Path.home() / "Downloads" / "TFG_ULTIMA_VERSION__APARICIO__TOMAS_1.pdf"
GENERADO = TESIS / "PT-Entregable4-ENTREGA.pdf"


def _sha(ruta: Path) -> str:
    return hashlib.sha256(ruta.read_bytes()).hexdigest()


@pytest.fixture(scope="module")
def texto_pdf() -> str:
    if shutil.which("pdftotext") is None:
        pytest.skip("falta pdftotext (brew install poppler)")
    crudo = subprocess.run(
        ["pdftotext", str(GENERADO), "-"], capture_output=True, text=True, check=True
    ).stdout
    return " ".join(crudo.split()).lower()


def test_el_pdf_entregado_es_el_que_genera_generar_pt():
    """DOC: el PDF subido al campus.
    SISTEMA: es idéntico byte a byte a docs/tesis/PT-Entregable4-ENTREGA.pdf."""
    if not ENTREGADO.exists():
        pytest.skip(f"no está {ENTREGADO}")
    assert _sha(ENTREGADO) == _sha(GENERADO)


# (fila de la tabla, fragmento tal como aparece en el PDF)
AFIRMACIONES = [
    ("RF-05 fecha comprometida", "fecha comprometida con el cliente"),
    ("RF-01 aviso por CUIT", "o el cuit"),
    ("RF-07 bobinas", "bobinas producidas"),
    ("RF-08 colores", "colores empleados"),
    ("RF-10 cada operario su etapa", "cada operario completa únicamente"),
    ("OE-3 índice de riesgo", "índice de riesgo de incumplimiento"),
    ("OE-3 turnos", "máquinas y turnos"),
    ("CU notificaciones", "notifica al responsable"),
    ("CU-03 transición de estado", "transición de estado"),
    ("CU-03/CU-06 confirmación", "solicita confirmación"),
    ("CU-05 clasificación", "en término, en riesgo o demorada"),
    ("Estados de la orden", "terminada, entregada o anulada"),
    ("Lectura de la orden", "no implementa hoy ninguna de las dos modalidades"),
    ("DER tablas excluidas", "únicas tablas del sistema que no aparecen"),
    ("RBAC 16/12", "dieciséis vistas y doce módulos"),
    ("Permisos uniformes", "de manera uniforme"),
    ("Respaldo diario", "copia diaria"),
    ("Respaldo Railway Pro", "railway pro"),
    ("RNF-06 provincias", "provincias, envases y máquinas"),
    ("Impresoras", "dos impresoras"),
    ("Cantidad de pruebas", "485"),
]


@pytest.mark.parametrize("fila,fragmento", AFIRMACIONES, ids=[a[0] for a in AFIRMACIONES])
def test_la_afirmacion_auditada_esta_en_el_pdf_entregado(texto_pdf, fila, fragmento):
    """DOC: cada afirmación que la auditoría contrasta con el sistema.
    SISTEMA: (no aplica) — sólo prueba que el documento entregado la dice."""
    assert fragmento in texto_pdf, f"{fila}: el PDF entregado no dice «{fragmento}»"
