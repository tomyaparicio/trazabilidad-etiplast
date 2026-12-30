"""Una planta en marcha para la demostración: órdenes con su recorrido, plazos y ventas.

Todo se calcula desde hoy, así que cada vez que se siembra hay trabajos en
máquina, alguno esperando y entregas a tiempo y atrasadas. Los datos son
inventados y siempre los mismos: dos sembrados del mismo día dan lo mismo.
"""
import json
import random
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from models import (
    Cliente, ClienteProducto, Cobranza, Factura, Maquina, OrdenExtrusionBobina,
    OrdenTrabajo, PlanProduccion, Presupuesto, PresupuestoItem, User,
)

ZONA = ZoneInfo("America/Argentina/Cordoba")
ETAPAS = ("extrusion", "impresion", "troquelado")
OPERARIOS = ("J. Suárez", "R. Gómez", "M. Ledesma", "C. Bustos", "A. Ferreyra")
COLORES = ("Cyan", "Magenta", "Amarillo", "Negro", "Pantone 286", "Blanco")

# Hace cuántos días se cerró cada orden terminada, de la más vieja a la más nueva.
CERRADAS = (158, 140, 121, 103, 88, 72, 58, 47, 38, 31, 24, 18, 13, 9, 5, 2)
# Cuáles se entregaron después de lo prometido (por posición en CERRADAS).
TARDE = {1, 5, 9, 12}

# (hace cuántas horas pasó por cada etapa, si la última ya terminó, cómo viene con el plazo)
# La fecha comprometida la pone el sembrado con la misma cuenta de los reportes.
ABIERTAS = (
    ((5,), False, "en_riesgo"),
    ((74, 26), False, "en_termino"),
    ((98, 3), False, "en_termino"),
    ((146, 71, 20), False, "demorada"),
    ((52,), True, "en_termino"),
    ((), False, "en_termino"),
    ((), False, "sin_plazo"),
)
# De las abiertas, a cuál le devolvieron la extrusión para corregir.
DEVUELTA = 1


def _instante(hoy: date, dias_atras: int, hora: int) -> datetime:
    d = hoy - timedelta(days=dias_atras)
    return datetime(d.year, d.month, d.day, hora, 17, tzinfo=ZONA)


def _orden(s, n: int, cliente: Cliente, autor: User, maquinas: dict[str, list[Maquina]],
           pasos: list[datetime], *, ultimo_listo: bool, creada: datetime,
           plazo: date | None, cierre: datetime | None = None, operario: User | None = None) -> OrdenTrabajo:
    """Una orden como la dejarían los escaneos de la planta."""
    prod = s.query(ClienteProducto).filter_by(cliente_id=cliente.id).order_by(ClienteProducto.id).first()
    impresora = maquinas["impresion"][n % 2]
    cantidad = 5000 * (1 + n % 8)
    o = OrdenTrabajo(
        numero=f"OT-{n:04d}", cliente_id=cliente.id, cliente_producto_id=prod.id if prod else None,
        fecha=creada.date(), created_at=creada, fecha_comprometida=plazo,
        estado="completada" if cierre else "en_proceso" if pasos else "pendiente",
        created_by=autor.id, responsable_id=autor.id, operador=OPERARIOS[n % 5],
        extrusion_ancho=220 + n * 3, extrusion_color="Natural", extrusion_trat="Tratado 38 dinas",
        extrusion_espesor=60, extrusion_cant_bob=2 + n % 3, extrusion_formulacion="80 % PEBD + 20 % PEAD",
        impresion_frente=f"Etiqueta {cliente.marca}", impresion_cilindro=180 + n * 2,
        impresion_colores=json.dumps(list(COLORES[:3 + n % 4])),
        impresion_maquina=impresora.nombre, impresion_maquina_id=impresora.id,
        troquelado_ancho=90 + n, troquelado_alto=130 + n, cantidad=cantidad,
        observaciones="Orden de demostración: datos ficticios.",
    )
    s.add(o)
    s.flush()

    for i, (etapa, cuando) in enumerate(zip(ETAPAS, pasos)):
        maquina = impresora if etapa == "impresion" else maquinas[etapa][n % len(maquinas[etapa])]
        listo = cierre is not None or i < len(pasos) - 1 or ultimo_listo
        fin = pasos[i + 1] if i + 1 < len(pasos) else cierre or cuando + timedelta(hours=9)
        s.add(PlanProduccion(
            orden_trabajo_id=o.id, maquina_id=maquina.id, etapa=etapa,
            estado="terminada" if listo else "en_curso",
            created_by=operario.id if operario and etapa == "impresion" else autor.id,
            fecha_inicio=cuando.date(), fecha_fin=fin.date() if listo else None,
            created_at=cuando, updated_at=fin if listo else cuando))
        setattr(o, f"fecha_{etapa}", cuando.date())
        setattr(o, f"operador_{etapa}", OPERARIOS[(n + i) % 5])
        setattr(o, f"{etapa}_maquina", maquina.nombre)
        if etapa == "extrusion":
            o.lote = f"L-{cuando:%Y%m%d}-{n:04d}"
            for k in range(2 + n % 3):
                s.add(OrdenExtrusionBobina(orden_id=o.id, metros=1100 + 40 * k + n,
                                           kg_bob=round(24.5 + k + n / 10, 3), numero_lote=f"B-{n:04d}-{k + 1}"))

    if cierre:
        s.add(PlanProduccion(orden_trabajo_id=o.id, etapa="finalizado", estado="terminada", created_by=autor.id,
                             fecha_inicio=cierre.date(), fecha_fin=cierre.date(), created_at=cierre, updated_at=cierre))
        o.fecha_cierre, o.fecha_entrega = cierre, cierre.date()
        o.operador_cierre = f"{autor.nombre} {autor.apellido}"
        o.verificado_por, o.verificado_en = autor.id, cierre - timedelta(hours=2)
        o.cantidad_producida = cantidad
        if n % 4 == 0:   # un cierre con diferencia deja constancia de por qué
            o.cantidad_producida = cantidad - 300
            o.diferencia_constancia = "Merma de arranque en troquelado: 300 etiquetas descartadas."
    s.flush()
    return o


def cargar_ordenes(
    s, clientes: list[Cliente], maquinas: list[Maquina], autor: User, operario: User | None = None,
) -> tuple[list[OrdenTrabajo], list[tuple[OrdenTrabajo, str]]]:
    """Las terminadas, de la más vieja a la más nueva, y cada abierta con cómo viene de plazo."""
    ahora = datetime.now(ZONA)
    hoy, azar = ahora.date(), random.Random(2026)
    por_tipo = {t: [m for m in maquinas if m.tipo == t] for t in ETAPAS}
    terminadas = []

    for i, atras in enumerate(CERRADAS):
        dias = [azar.randint(1, 3), azar.randint(2, 5), azar.randint(1, 2)]   # la impresión es lo que más tarda
        arranque = atras + sum(dias)
        pasos = [_instante(hoy, arranque - sum(dias[:k]), azar.choice((7, 10, 15, 19, 23))) for k in range(3)]
        cierre = _instante(hoy, atras, azar.choice((9, 12, 16)))
        terminadas.append(_orden(
            s, i + 1, clientes[i % len(clientes)], autor, por_tipo, pasos, ultimo_listo=True,
            creada=_instante(hoy, arranque + 1, 9), cierre=cierre, operario=operario,
            plazo=cierre.date() + timedelta(days=-2 if i in TARDE else 3)))

    abiertas = []
    for i, (horas, listo, plazo) in enumerate(ABIERTAS, start=len(CERRADAS)):
        pasos = [ahora - timedelta(hours=h) for h in horas]
        creada = (pasos[0] if pasos else ahora) - timedelta(hours=20 + i)
        abiertas.append((_orden(
            s, i + 1, clientes[(i * 3) % len(clientes)], autor, por_tipo, pasos, ultimo_listo=listo,
            creada=creada, plazo=None, operario=operario), plazo))

    # El responsable encontró un dato mal cargado y se lo devolvió a quien lo registró.
    devuelta = abiertas[DEVUELTA][0]
    devuelta.devuelta_etapa, devuelta.devuelta_por = "extrusion", autor.id
    devuelta.devuelta_motivo = "Falta el peso de la última bobina: cargalo de nuevo."
    devuelta.devuelta_en = ahora - timedelta(hours=2)

    # Un trabajo que salió mal: la original queda marcada y nace la que la rehace.
    original, n = terminadas[-3], len(CERRADAS) + len(ABIERTAS) + 1
    original.rehacer, original.rehacer_por = True, autor.id
    original.rehacer_motivo = "Impresión corrida: el registro de colores quedó fuera de tolerancia."
    original.rehacer_en = ahora - timedelta(hours=22)
    nueva = _orden(s, n, s.get(Cliente, original.cliente_id), autor, por_tipo, [], ultimo_listo=False,
                   creada=ahora - timedelta(hours=21), plazo=None)
    nueva.rehace_a_id, nueva.cantidad = original.id, original.cantidad
    s.flush()
    return terminadas, abiertas


def cargar_ventas(s, terminadas: list[OrdenTrabajo], clientes: list[Cliente], autor: User) -> None:
    """Una factura por orden entregada, lo que ya se cobró y los presupuestos."""
    hoy = datetime.now(ZONA).date()
    for n, o in enumerate(terminadas, start=1):
        neto = 180000 + n * 27000
        emitida = min(o.fecha_entrega + timedelta(days=1), hoy)
        cobrada = n <= len(terminadas) - 5
        f = Factura(
            numero=f"FC-{n:04d}", cliente_id=o.cliente_id, orden_trabajo_id=o.id, fecha=emitida,
            fecha_vencimiento=emitida + timedelta(days=30), estado="cobrada" if cobrada else "pendiente",
            fecha_cobro=min(emitida + timedelta(days=12), hoy) if cobrada else None,
            subtotal=neto, iva_porcentaje=21, total=round(neto * 1.21, 2),
            created_by=autor.id, observaciones="Factura de demostración.")
        s.add(f)
        s.flush()
        if cobrada:
            s.add(Cobranza(numero=f"COB-{n:04d}", cliente_id=o.cliente_id, fecha=f.fecha_cobro, factura_id=f.id,
                           medio="transferencia" if n % 3 else "efectivo", importe=f.total, created_by=autor.id,
                           observaciones="Cobranza de demostración."))

    for n, estado in enumerate(("aprobado", "aprobado", "rechazado", "aprobado", "enviado", "borrador"), start=1):
        c, cantidad, precio = clientes[(n * 2) % len(clientes)], 10000 * n, 18.5
        neto = round(cantidad * precio, 2)
        p = Presupuesto(numero=f"PRES-{n:04d}", cliente_id=c.id, fecha=hoy - timedelta(days=40 - n * 6), estado=estado,
                        validez_dias=30, moneda="ARS", condiciones_pago="30 días", subtotal=neto, iva_porcentaje=21,
                        total=round(neto * 1.21, 2), created_by=autor.id, observaciones="Presupuesto de demostración.")
        s.add(p)
        s.flush()
        s.add(PresupuestoItem(presupuesto_id=p.id, descripcion=f"Etiquetas {c.marca}", cantidad=cantidad,
                              unidad="un", precio_unitario=precio, subtotal=neto))
    s.flush()
