"""Siembra la base de TEST con datos ficticios, para las capturas y la demo.

Las capturas del punto «Interfaz gráfica» van dentro de un documento que se
entrega y se publica, así que no pueden mostrar clientes reales de Etiplast. Este
script llena la base descartable (`etiplast-test-pg`, puerto 5459) con empresas
inventadas que reproducen los casos que el informe y la demo necesitan mostrar:

  · una razón social con VARIAS marcas compartiendo número de cliente
  · presentaciones con su especificación técnica completa
  · órdenes cerradas (a tiempo, atrasadas, verificadas) con su recorrido por las
    tres etapas: máquina, operario y hora de cada escaneo repartida en los tres
    turnos, bobinas y colores
  · órdenes abiertas en cada estado de plazo (en término, en riesgo, demorada,
    sin plazo), una con una etapa devuelta, y una todavía sin arrancar
  · un retrabajo (orden marcada para rehacer + la orden nueva)

Con eso cobran vida «A tiempo», «Cuándo termina», «Dónde se acumula el trabajo»,
el tablero y la ficha («Entregar»).

SÓLO escribe en SEED_DATABASE_URL o TEST_DATABASE_URL, y aborta si la base no es
descartable y local. NUNCA lee DATABASE_URL: la de producción.

    SEED_DATABASE_URL=postgresql+psycopg2://test:test@localhost:5459/etiplast_test \
        venv/bin/python tools/seed_demo.py
"""
import os
import sys
from datetime import datetime, timedelta

# Este script vive en backend/tools/ pero importa core y models, que estan un
# nivel arriba: sin esto solo funciona si se lo corre desde backend/.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

import models
from models import (
    Base, Cliente, ClienteContacto, ClienteProducto, ClienteUbicacion, Envase,
    Factura, Maquina, OrdenTrabajo, PlanProduccion,
    Provincia, RazonSocial, Remito, RemitoItem, Role, Rubro, StockItem,
    StockMovimiento, User,
)
from services.plazos import ZONA_PLANTA, calcular_riesgo
from tools.demo_movimiento import cargar_ordenes, cargar_ventas

URL_POR_DEFECTO = "postgresql+psycopg2://test:test@localhost:5459/etiplast_test"

# El script TRUNCATE tablas: sólo puede correr contra una base descartable, y
# nunca contra una remota. El nombre de la base es la única autorización válida.
DESCARTABLES = ("etiplast_test", "etiplast_capturas")
REMOTAS = ("railway", "rlwy.net", "amazonaws", "neon.tech", "supabase")
# La demostración online vive en Railway, así que se la reconoce por el nombre
# exacto de la base. La de producción se llama de otra manera.
BASE_DEMO_ONLINE = "etiplast_demo"


def se_puede_sembrar(url: str) -> bool:
    if make_url(url).database == BASE_DEMO_ONLINE:
        return True
    return any(d in url for d in DESCARTABLES) and not any(r in url for r in REMOTAS)


def validar_url(url):
    """Devuelve la URL si es una base descartable y local; si no, aborta."""
    if not se_puede_sembrar(url):
        sys.exit("ABORTA: esto sólo corre contra una base descartable y local "
                 f"({' o '.join(DESCARTABLES)}). URL recibida: {url}")
    return url


def url_destino():
    # SEED_DATABASE_URL y TEST_DATABASE_URL, y nada más: DATABASE_URL es la real.
    return validar_url(os.getenv("SEED_DATABASE_URL")
                       or os.getenv("TEST_DATABASE_URL", URL_POR_DEFECTO))


# ── datos ficticios ───────────────────────────────────────────────────────────
# Empresas inventadas. Cualquier parecido con la cartera real es casualidad: la
# idea es mostrar la ESTRUCTURA (una razón social, varias marcas), no los datos.

PROVINCIAS = ["Córdoba", "Santa Fe", "Buenos Aires", "Mendoza", "Entre Ríos"]
RUBROS = ["Aguas y gaseosas", "Jugos", "Productos de limpieza", "Agroquímicos",
          "Aceites comestibles", "Lácteos"]
ENVASES = ["Botella PET 500 cc", "Botella PET 1,5 lt", "Bidón 6 lt",
           "Botella HDPE 900 cc", "Sachet 1 lt", "Bidón 20 lt"]
MAQUINAS = [("EXT-1", "Extrusora 1", "extrusion"),
            ("EXT-2", "Extrusora 2", "extrusion"),
            ("IMP-1", "Impresora 1", "impresion"),
            ("IMP-2", "Impresora 2", "impresion"),
            ("TRQ-1", "Troqueladora chica", "troquelado"),
            ("TRQ-2", "Troqueladora grande", "troquelado")]

# (razón social, número compartido, CUIT, localidad, provincia, rubro, [marcas])
EMPRESAS = [
    ("Aguas del Valle S.A.", 104, "30-71000001-4", "Villa Carlos Paz", "Córdoba",
     "Aguas y gaseosas", ["Manantial Puro", "Sierra Fresca", "Vertiente Azul"]),
    ("Jugos Aurora S.R.L.", 118, "30-71000002-2", "Rosario", "Santa Fe",
     "Jugos", ["Aurora Naranja", "Aurora Multifruta"]),
    ("Limpieza Norte S.A.S.", 132, "30-71000003-0", "Córdoba", "Córdoba",
     "Productos de limpieza", ["Brillo Total"]),
    ("Agro Sur S.A.", 147, "30-71000004-9", "Venado Tuerto", "Santa Fe",
     "Agroquímicos", ["Campo Verde", "Rinde Max"]),
    ("Aceitera La Colina S.R.L.", 155, "30-71000005-7", "Mendoza", "Mendoza",
     "Aceites comestibles", ["La Colina"]),
    ("Láctea del Litoral S.A.", 163, "30-71000006-5", "Paraná", "Entre Ríos",
     "Lácteos", ["Litoral Clásica", "Litoral Light"]),
]

LAMINAS = ["Polietileno 60 µ", "Polietileno 80 µ", "BOPP 30 µ", "Autoadhesiva"]


def limpiar(s):
    """Vacía las tablas que este script llena, respetando las dependencias."""
    for tabla in ("notificaciones", "cobranzas", "presupuesto_items", "presupuestos", "plan_produccion",
                  "remito_items", "remitos", "stock_movimientos", "stock_items",
                  "facturas",
                  "orden_extrusion_bobinas", "ordenes_trabajo", "cliente_productos",
                  "cliente_ubicaciones", "cliente_contactos", "clientes",
                  "razones_sociales", "envases", "maquinas", "rubros", "provincias"):
        s.execute(text(f"TRUNCATE {tabla} RESTART IDENTITY CASCADE"))
    s.commit()


# Credenciales de DEMOSTRACIÓN. Valen sólo contra la base descartable local: no
# existen en staging ni en producción, y la base se puede borrar entera.
DEMO_EMAIL = "demo@etiplast.local"
DEMO_PASSWORD = "capturas-demo-2026"


def usuario_demo(s):
    """Crea (o repone) el usuario con el que se entra a sacar las capturas."""
    import bcrypt
    u = s.query(User).filter_by(email=DEMO_EMAIL).first()
    if u is None:
        u = User(email=DEMO_EMAIL)
        s.add(u)
    u.nombre, u.apellido, u.role, u.is_active = "Tomás", "Aparicio", "admin", True
    u.hashed_password = bcrypt.hashpw(DEMO_PASSWORD.encode(), bcrypt.gensalt()).decode()
    s.flush()
    return u


DEMO_OPERARIO_EMAIL = "operario@etiplast.local"


def usuario_operario(s):
    """El operario de impresión: con éste se prueba el escaneo desde el teléfono."""
    import bcrypt
    u = s.query(User).filter_by(email=DEMO_OPERARIO_EMAIL).first()
    if u is None:
        u = User(email=DEMO_OPERARIO_EMAIL)
        s.add(u)
    u.nombre, u.apellido, u.role, u.is_active = "Ramón", "Gómez", "operario", True
    u.etapa_asignada = "impresion"
    u.hashed_password = bcrypt.hashpw(DEMO_PASSWORD.encode(), bcrypt.gensalt()).decode()
    s.flush()
    return u


def plazo_para(estado, restantes, hoy, umbral):
    """La fecha comprometida que deja a una orden en `estado`, con la regla de los reportes.

    `restantes` son los días que el reporte estima que le faltan. Se prueba cada
    cantidad de días disponibles con `calcular_riesgo` —la misma cuenta que usa
    `/reportes/estimaciones`— y se queda con la primera que da el estado pedido.
    """
    if estado == "sin_plazo":
        return None
    if estado == "demorada":
        return hoy - timedelta(days=3)       # la fecha ya pasó
    candidatos = range(max(14, restantes * 4), 0, -1) if estado == "en_termino" else range(1, 120)
    for disponibles in candidatos:
        if calcular_riesgo(restantes, disponibles, umbral)[1] == estado:
            return hoy + timedelta(days=disponibles)
    raise ValueError(f"No hay plazo que deje {restantes} días restantes en «{estado}»")


def fijar_plazos(s, pendientes):
    """Le pone fecha comprometida a cada abierta según lo que el reporte le calcula."""
    from routers.reportes import reporte_estimaciones
    from services import parametros as params
    umbral = float(params.leer(s, "umbral_riesgo_pct"))
    rep = reporte_estimaciones(desde=None, hasta=None, _user=None, db=s)
    restantes = {o["numero"]: o["dias_restantes_estimados"] for o in rep["ordenes"]}
    hoy = datetime.now(ZONA_PLANTA).date()
    for orden, objetivo in pendientes:
        orden.fecha_comprometida = plazo_para(objetivo, restantes[orden.numero], hoy, umbral)
    s.commit()


def sembrar():
    engine = create_engine(url_destino())
    Base.metadata.create_all(engine)
    s = sessionmaker(bind=engine)()
    limpiar(s)
    autor = usuario_demo(s)
    operario = usuario_operario(s)

    provincias = {n: Provincia(nombre=n) for n in PROVINCIAS}
    rubros = {n: Rubro(nombre=n) for n in RUBROS}
    envases = [Envase(nombre=n) for n in ENVASES]
    maquinas = [Maquina(codigo=c, nombre=n, tipo=t) for c, n, t in MAQUINAS]
    s.add_all([*provincias.values(), *rubros.values(), *envases, *maquinas])
    s.flush()

    impresoras = [m for m in maquinas if m.tipo == "impresion"]
    clientes = []

    for razon, numero, cuit, localidad, prov, rubro, marcas in EMPRESAS:
        rs = RazonSocial(
            numero=numero, razon_social=razon, cuit=cuit,
            domicilio=f"Ruta Provincial {numero} km {numero % 40}",
            localidad=localidad, provincia_id=provincias[prov].id, pais="Argentina",
            telefono=f"0351 4{numero:04d}", transporte="Transporte Interurbano S.A.",
        )
        s.add(rs)
        s.flush()

        for i, marca in enumerate(marcas):
            c = Cliente(id_cliente=numero, marca=marca, razon_social=razon,
                        cuit=cuit, razon_social_id=rs.id, rubro_id=rubros[rubro].id)
            s.add(c)
            s.flush()
            clientes.append(c)

            s.add(ClienteUbicacion(
                cliente_id=c.id, domicilio=rs.domicilio, localidad=localidad,
                provincia_id=provincias[prov].id, pais="Argentina"))
            s.add(ClienteContacto(
                cliente_id=c.id, telefono=rs.telefono,
                observaciones="Contacto: área de compras."))

            # Dos o tres presentaciones por marca, con especificación completa.
            for j in range(2 + (i % 2)):
                env = ENVASES[(numero + j) % len(ENVASES)]
                volumen, unidad = [(500, "cc"), (1.5, "lts"), (6, "lts"),
                                   (900, "cc"), (1, "lts"), (20, "lts")][(numero + j) % 6]
                s.add(ClienteProducto(
                    cliente_id=c.id,
                    nombre=f"Etiqueta {marca} {volumen} {unidad}",
                    envase=env, envase_codificado=f"E-{(numero + j) % 90 + 10}",
                    ubicacion=f"{chr(65 + j)}-{(numero + j) % 9 + 1}",
                    volumen_cantidad=volumen, volumen_unidad=unidad,
                    lamina=LAMINAS[(numero + j) % len(LAMINAS)],
                    alto=round(120 + (numero + j * 7) % 80, 2),
                    cilindro=round(180 + (numero + j * 5) % 60, 2),
                    cierre=round(2 + (numero + j) % 4, 2),
                    maquina_impresora_id=impresoras[j % len(impresoras)].id,
                ))
    s.flush()

    terminadas, abiertas = cargar_ordenes(s, clientes, maquinas, autor, operario)
    fijar_plazos(s, abiertas)

    # ── stock: insumos de extrusion e impresion, algunos bajo el minimo ────────
    INSUMOS = [
        ("MP-PEBD-CR", "Polietileno baja densidad — cristal", "materia_prima", "kg", 420, 1200),
        ("MP-PEBD-BL", "Polietileno baja densidad — blanco", "materia_prima", "kg", 1850, 1200),
        ("MP-PEAD", "Polietileno alta densidad", "materia_prima", "kg", 640, 500),
        ("TIN-AZUL", "Tinta azul proceso", "insumo", "kg", 12, 40),
        ("TIN-NEGRA", "Tinta negra proceso", "insumo", "kg", 96, 40),
        ("TIN-ROJA", "Tinta roja proceso", "insumo", "kg", 31, 40),
        ("SOL-ACET", "Solvente acetato", "insumo", "lt", 210, 150),
    ]
    items = []
    for cod, nom, tipo, uni, actual, minimo in INSUMOS:
        it = StockItem(codigo=cod, nombre=nom, tipo=tipo, categoria="Producción",
                       unidad=uni, stock_actual=actual, stock_minimo=minimo, activo=True)
        s.add(it)
        items.append(it)
    s.flush()
    for k, it in enumerate(items):
        # Un ingreso y un egreso por item, para que el kardex no este vacio.
        s.add(StockMovimiento(
            stock_item_id=it.id, tipo="ingreso", cantidad=200 + k * 30,
            motivo="Compra a proveedor", stock_anterior=it.stock_actual,
            stock_resultante=float(it.stock_actual) + 200 + k * 30,
            user_id=autor.id, observaciones="Movimiento de demostración."))
        s.add(StockMovimiento(
            stock_item_id=it.id, tipo="egreso", cantidad=200 + k * 30,
            motivo="Consumo de producción", stock_anterior=float(it.stock_actual) + 200 + k * 30,
            stock_resultante=it.stock_actual, user_id=autor.id,
            observaciones="Movimiento de demostración."))

    # ── remitos y egresos: cierran la cadena de trazabilidad del lote ─────────
    # Sin esto la pantalla de trazabilidad encuentra la orden pero muestra cero
    # movimientos y cero remitos, que es justo lo que el informe quiere ilustrar.
    pt = StockItem(codigo="PT-ETIQ", nombre="Etiquetas terminadas", tipo="producto",
                   categoria="Producto terminado", unidad="un",
                   stock_actual=0, stock_minimo=0, activo=True)
    s.add(pt)
    s.flush()
    for n, o in enumerate(terminadas, start=1):
        rem = Remito(numero=f"REM-{n:04d}", cliente_id=o.cliente_id,
                     fecha=o.fecha_entrega, estado="despachado",
                     transporte="Transporte Interurbano S.A.",
                     domicilio_entrega="Ruta Provincial 104 km 24",
                     created_by=autor.id, observaciones="Remito de demostración.")
        s.add(rem)
        s.flush()
        s.add(RemitoItem(remito_id=rem.id, orden_trabajo_id=o.id,
                         descripcion=f"Etiquetas orden {o.numero}",
                         cantidad=o.cantidad, unidad="un", lote=o.lote))
        s.add(StockMovimiento(
            stock_item_id=pt.id, tipo="egreso", cantidad=o.cantidad,
            motivo="Despacho de producto terminado", stock_anterior=o.cantidad,
            stock_resultante=0, orden_trabajo_id=o.id, remito_id=rem.id,
            lote=o.lote, user_id=autor.id,
            observaciones="Egreso de demostración."))

    # ── facturas, cobranzas y presupuestos: alimentan el tablero de finanzas ──
    cargar_ventas(s, terminadas, clientes, autor)

    s.commit()
    print(f"razones sociales : {s.query(RazonSocial).count()}")
    print(f"clientes (marcas): {s.query(Cliente).count()}")
    print(f"presentaciones   : {s.query(ClienteProducto).count()}")
    print(f"órdenes          : {s.query(OrdenTrabajo).count()}")
    print(f"stock            : {s.query(StockItem).count()} ítems, "
          f"{s.query(StockMovimiento).count()} movimientos")
    print(f"remitos          : {s.query(Remito).count()}")
    print(f"facturas         : {s.query(Factura).count()}")
    print(f"pases            : {s.query(PlanProduccion).count()}")
    print(f"usuarios         : {s.query(User).count()}  ·  roles: {s.query(Role).count()}")
    s.close()


if __name__ == "__main__":
    sembrar()
