"""Qué se puede mandar al crear o editar órdenes de trabajo."""

from .base import *  # noqa: F403  (Optional, Field, _Schema, OptId…)
from .base import (  # noqa: F401  — los usan las clases de abajo
    Annotated, Any, BaseModel, BeforeValidator, ConfigDict, Field,
    Decimal, List, Optional, OptId, OptNum, date, _Schema,
)

class OrdenBobinaSchema(_Schema):
    metros:      OptNum = None
    kg_bob:      OptNum = None
    numero_lote: Optional[str] = Field(None, max_length=50)

class OrdenUpdateSchema(_Schema):
    cliente_id:          OptId = None
    cliente_producto_id: OptId = None
    fecha:               Optional[str] = None
    # El plazo prometido al cliente (YYYY-MM-DD; el router parsea).
    fecha_comprometida:  Optional[str] = None
    estado:              Optional[str] = Field(None, max_length=20)
    responsable_id:      OptId = None
    operador:            Optional[str] = Field(None, max_length=150)

    # — Extrusión —
    extrusion_ancho:         OptNum = None
    extrusion_color:         Optional[str] = Field(None, max_length=100)
    extrusion_trat:          Optional[str] = Field(None, max_length=100)
    extrusion_espesor:       OptNum = None
    extrusion_cant_bob:      OptNum = None
    # Metros de film a extrudar. Lo manda la pantalla ya calculado; si no viene,
    # el router lo calcula con cantidad + alto (ver services/extrusion.py).
    extrusion_metros:        OptNum = None
    extrusion_formulacion:   Optional[str] = Field(None, max_length=300)
    extrusion_maquina:       Optional[str] = Field(None, max_length=100)
    extrusion_observaciones: Optional[str] = None
    operador_extrusion:      Optional[str] = Field(None, max_length=150)
    bobinas:                 Optional[List[OrdenBobinaSchema]] = None

    # — Impresión —
    impresion_frente:        Optional[str] = None
    impresion_retroverso:    Optional[str] = None
    impresion_observaciones: Optional[str] = None
    impresion_cilindro:      OptNum = None
    impresion_colores:       Optional[List[str]] = None
    impresion_maquina:       Optional[str] = Field(None, max_length=100)
    operador_impresion:      Optional[str] = Field(None, max_length=150)

    # — Troquelado —
    troquelado_ancho:         OptNum = None
    troquelado_cierre:         OptNum = None
    troquelado_alto:          OptNum = None
    troquelado_envase:        Optional[str] = Field(None, max_length=200)
    troquelado_maquina:       Optional[str] = Field(None, max_length=100)
    troquelado_observaciones: Optional[str] = None
    operador_troquelado:      Optional[str] = Field(None, max_length=150)

    # — Control de calidad —
    control_calidad: Optional[str] = None

    # — Fechas por etapa (str; el router parsea) —
    fecha_diseno:     Optional[str] = None
    fecha_preprensa:  Optional[str] = None
    fecha_extrusion:  Optional[str] = None
    fecha_impresion:  Optional[str] = None
    fecha_troquelado: Optional[str] = None
    fecha_entrega:    Optional[str] = None

    # — Totales —
    cantidad:      OptNum = None
    total_final:   OptNum = None
    observaciones: Optional[str] = None

class OrdenCreateSchema(OrdenUpdateSchema):
    """Alta de OT: cliente_id obligatorio, estado por defecto 'borrador'."""
    cliente_id: int
    estado:     str = "borrador"


class EscaneoEtapaSchema(_Schema):
    """Lo que manda la pantalla del QR cuando el operario escanea al entrar.

    `created_by` NO está acá a propósito: quién escaneó sale del token, nunca
    del body, si no cualquiera podría firmar el trabajo a nombre de otro.
    `_Schema` ignora las claves de más, así que mandarlo no rompe: se descarta.
    """
    etapa:      str = Field(..., max_length=20)
    # Obligatoria sólo en impresión; en las otras etapas se ignora.
    maquina_id: OptId = None
    # Para la tablet compartida: quién está realmente en la máquina, si el
    # usuario logueado es una cuenta de oficina y no el operario.
    operario:   Optional[str] = Field(None, max_length=150)
    notas:      Optional[str] = None
    # Extrusión (RF-07): las bobinas producidas. Reemplazan las ya cargadas.
    bobinas:    Optional[List[OrdenBobinaSchema]] = None
    # Impresión (RF-08): los colores empleados, uno por renglón.
    colores:    Optional[List[str]] = None
    # CU-03: pisar una etapa ya registrada exige confirmarlo.
    confirmar:  bool = False
    # CU-04 (sólo en el cierre): lo producido, y por qué difiere de lo pedido.
    cantidad_producida:    Optional[int] = Field(None, ge=0)
    diferencia_constancia: Optional[str] = None


class DevolverOrdenSchema(_Schema):
    """CU-04: el responsable devuelve una etapa al operario que la cargó."""
    etapa:  str = Field(..., max_length=20)
    motivo: str = Field(..., min_length=1)


class RehacerOrdenSchema(_Schema):
    """Por qué hay que rehacer la orden.

    Obligatorio a propósito: un rechazo sin motivo registrado no se puede
    analizar después, y poder analizarlos —qué falla, en qué etapa, con qué
    cliente— es para lo que sirve dejarlos asentados.
    """
    motivo: str = Field(..., min_length=1, max_length=1000)


class VolverEtapaSchema(_Schema):
    """A qué paso vuelve la orden cuando el operario escaneó de más.

    `etapa` es el paso donde la orden QUEDA: extrusion, impresion, troquelado o
    `sin_arrancar` (deshacer todo). Texto libre y no un `Literal` a propósito:
    el router la valida y contesta un 400 en castellano, igual que el escaneo;
    un `Literal` devolvería el 422 genérico de Pydantic.
    """
    etapa:  str = Field(..., max_length=20)
    # Opcional: el que se equivocó no siempre sabe explicar por qué, y trabarle
    # la corrección por un texto sería peor que no tenerlo. Si viene, queda en
    # la auditoría.
    motivo: Optional[str] = Field(None, max_length=1000)
