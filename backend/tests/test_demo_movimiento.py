"""La demostración tiene que mostrar una planta en marcha, no pantallas vacías."""
from datetime import datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from models import (
    Base, Cliente, ClienteProducto, Cobranza, Factura, Maquina, OrdenExtrusionBobina,
    OrdenTrabajo, PlanProduccion, Presupuesto, PresupuestoItem, User,
)
from tools.demo_movimiento import ABIERTAS, CERRADAS, TARDE, ZONA, cargar_ordenes, cargar_ventas

TABLAS = [m.__table__ for m in (
    User, Cliente, ClienteProducto, Maquina, OrdenTrabajo, OrdenExtrusionBobina, PlanProduccion,
    Factura, Cobranza, Presupuesto, PresupuestoItem)]


@pytest.fixture()
def demo():
    motor = create_engine("sqlite://")
    Base.metadata.create_all(motor, tables=TABLAS)
    s = sessionmaker(bind=motor)()
    autor = User(email="demo@etiplast.local", hashed_password="x", nombre="Ana", apellido="Demo", role="admin")
    maquinas = [Maquina(codigo=f"{t[:3]}-{n}", nombre=f"{t} {n}", tipo=t)
                for t in ("extrusion", "impresion", "troquelado") for n in (1, 2)]
    clientes = [Cliente(id_cliente=n, marca=f"Marca {n}", razon_social=f"Razón {n}") for n in range(1, 12)]
    s.add_all([autor, *maquinas, *clientes])
    s.flush()
    terminadas, _ = cargar_ordenes(s, clientes, maquinas, autor)
    cargar_ventas(s, terminadas, clientes, autor)
    yield s
    s.close()


def test_hay_ordenes_terminadas_en_curso_esperando_y_sin_arrancar(demo):
    por_estado = {e: demo.query(OrdenTrabajo).filter_by(estado=e).count()
                  for e in ("completada", "en_proceso", "pendiente")}
    con_pasos = sum(1 for horas, _, _ in ABIERTAS if horas)
    # +1: la que rehace un trabajo que salió mal.
    assert por_estado == {"completada": len(CERRADAS), "en_proceso": con_pasos,
                          "pendiente": len(ABIERTAS) - con_pasos + 1}
    en_maquina = {p.etapa for p in demo.query(PlanProduccion).filter_by(estado="en_curso")}
    assert en_maquina == {"extrusion", "impresion", "troquelado"}


def test_las_terminadas_cumplen_o_no_el_plazo_como_se_pidio(demo):
    cerradas = demo.query(OrdenTrabajo).filter_by(estado="completada").order_by(OrdenTrabajo.numero).all()
    tarde = {i for i, o in enumerate(cerradas) if o.fecha_entrega > o.fecha_comprometida}
    assert tarde == TARDE
    # No se cierra sin las tres etapas ni sin que alguien la revise.
    assert all(o.fecha_extrusion <= o.fecha_impresion <= o.fecha_troquelado <= o.fecha_entrega for o in cerradas)
    assert all(o.verificado_por and o.lote and o.fecha_cierre for o in cerradas)


def test_nada_queda_con_fecha_futura(demo):
    hoy = datetime.now(ZONA).date()
    assert all(f.fecha <= hoy and (f.fecha_cobro or hoy) <= hoy for f in demo.query(Factura))
    assert all(c.fecha <= hoy for c in demo.query(Cobranza))
    assert all(o.fecha <= hoy for o in demo.query(OrdenTrabajo))
    assert all(p.fecha_inicio <= hoy for p in demo.query(PlanProduccion))


def test_lo_cobrado_coincide_con_las_facturas_cobradas(demo):
    cobradas = demo.query(Factura).filter_by(estado="cobrada").all()
    assert cobradas and demo.query(Factura).filter_by(estado="pendiente").count()
    assert sum(c.importe for c in demo.query(Cobranza)) == sum(f.total for f in cobradas)


def test_la_que_rehace_apunta_a_la_original_y_hay_presupuestos(demo):
    nueva = demo.query(OrdenTrabajo).filter(OrdenTrabajo.rehace_a_id.isnot(None)).one()
    original = demo.get(OrdenTrabajo, nueva.rehace_a_id)
    assert original.rehacer and original.rehacer_motivo and nueva.cantidad == original.cantidad
    assert demo.query(Presupuesto).filter_by(estado="aprobado").count()


def test_hay_un_cierre_con_diferencia_y_una_etapa_devuelta(demo):
    cerradas = demo.query(OrdenTrabajo).filter_by(estado="completada").all()
    assert all(o.cantidad_producida for o in cerradas)
    # La constancia va sólo cuando lo producido no es lo pedido.
    assert all((o.cantidad_producida != o.cantidad) == bool(o.diferencia_constancia) for o in cerradas)
    assert any(o.diferencia_constancia for o in cerradas)
    devuelta = demo.query(OrdenTrabajo).filter(OrdenTrabajo.devuelta_etapa.isnot(None)).one()
    assert devuelta.devuelta_motivo and devuelta.estado == "en_proceso" and not devuelta.verificado_en
