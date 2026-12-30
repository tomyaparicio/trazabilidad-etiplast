"""
Router de clientes — Etiplast ERP
===================================
CRUD completo sobre el esquema normalizado.
Las respuestas mantienen estructura plana para compatibilidad con el frontend.
"""
from typing import Any, Dict, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import Date, and_, cast, extract, func, or_, String
from sqlalchemy.orm import Session, joinedload

from core.bloqueos import con_bloqueos
from core.database import get_db
from core.security import require_permiso, verify_token
from models import (
    Cliente, ClienteContacto, ClienteProducto,
    ClienteUbicacion, OrdenTrabajo, Provincia, RazonSocial, Rubro,
)
# Las reglas de nombres de empresa viven en el router de razones sociales y valen
# IGUAL acá: el alta de una marca también puede crear una razón social, y era el
# camino por el que entraban los duplicados. No hay ciclo — razones_sociales no
# importa este módulo.
from routers.razones_sociales import _con_el_mismo_nombre, _esperar_otras_altas_de_nombre
from schemas import ClienteCreateSchema, ClienteUpdateSchema
from services import auditoria, fotos
from services.borrado import borrar
from services.fotos import Almacen
from services.numeracion import esperar_otros_cambios_de_numero, siguiente_numero_cliente
from services.razones_sociales import desvincular_marcas

router = APIRouter(prefix="/api", tags=["clientes"])

# Centinela del filtro de razón social: pide los clientes que NO tienen ninguna.
# Va como valor de la misma query param para no agregar un segundo parámetro
# booleano que habría que mantener en sincronía con el <select> del front.
SIN_RAZON_SOCIAL = "__sin__"

# ──────────────────────────────────────────────────────────────────────────────
# Helpers internos
# ──────────────────────────────────────────────────────────────────────────────

def _sin_puntos(col):
    """La misma cadena sin puntos, para comparar sin que la puntuación estorbe.

    En la base conviven "S.R.L" y "SRL" (y "S.A." y "SA"). Normalizando los dos
    lados de la comparación, el que escribe cualquiera de las dos formas
    encuentra a las dos.
    """
    return func.replace(col, ".", "")


def razon_social_efectiva():
    """La razón social que realmente ve el usuario.

    Puede venir del catálogo (`razon_social_id` → `razones_sociales`) o, en los
    clientes viejos, del texto libre `clientes.razon_social`. El catálogo manda,
    igual que en el orden y en el export, para que filtrar y mostrar coincidan.
    Compartida con /dashboard/filtros, que arma el catálogo del <select>.
    """
    return func.coalesce(RazonSocial.razon_social, Cliente.razon_social)


def fecha_de_la_orden():
    """El día de una orden: su fecha o, si nadie la completó, el día en que se
    cargó. Ese día es el de acá: la base guarda la hora en UTC y lo cargado a la
    noche caería en el día siguiente (y a fin de mes, en otro mes).
    Compartida con /dashboard/filtros, que arma la lista de años.
    """
    cargada = func.timezone("America/Argentina/Buenos_Aires", OrdenTrabajo.created_at)
    return func.coalesce(OrdenTrabajo.fecha, cast(cargada, Date))


class FiltrosClientes:
    """Los filtros de la pantalla Clientes. Los usan la lista y el Excel, así la
    planilla trae siempre lo mismo que se está viendo."""

    def __init__(
        self,
        search: Optional[str] = Query(None, description="Búsqueda por marca, razón social, localidad o producto"),
        fuzzy: bool = Query(False, description="Búsqueda aproximada con pg_trgm (para reconocimiento de voz)"),
        rubro: Optional[str] = Query(None, description="Filtrar por rubro"),
        provincia: Optional[str] = Query(None, description="Filtrar por provincia"),
        razon_social: Optional[str] = Query(
            None,
            description=f"Filtrar por razón social. '{SIN_RAZON_SOCIAL}' = los clientes que no tienen ninguna",
        ),
        year: Optional[int] = Query(None, ge=2000, le=2100, description="Clientes con órdenes de ese año"),
        month: Optional[int] = Query(None, ge=1, le=12, description="Clientes con órdenes de ese mes"),
        responsable_id: Optional[int] = Query(None, description="Clientes con órdenes a cargo de esa persona"),
    ):
        self.search, self.fuzzy = search, fuzzy
        self.rubro, self.provincia, self.razon_social = rubro, provincia, razon_social
        self.year, self.month, self.responsable_id = year, month, responsable_id


def _nombre_cliente(c) -> str:
    """Cómo se nombra un cliente en la auditoría: lo que el usuario reconoce."""
    return c.marca or c.razon_social or f"#{c.id}"


def _con_foto(c, almacen: Optional[Almacen]) -> dict:
    """La marca con la URL firmada de su foto de perfil (None si no tiene). Va acá
    y no en `to_dict()`: esa URL abre el archivo y no puede terminar en un registro."""
    return {**c.to_dict(), "foto_url": fotos.url_de(almacen, c.foto_clave)}


def _nombre_producto(p) -> str:
    """Cómo se nombra una presentación en la auditoría."""
    return p.nombre or p.envase or f"presentación #{p.id}"


def _resolver_id_cliente(db: Session, id_cliente, rs_id):
    """Decide el id_cliente del alta y protege el N° que se ve en pantalla.

    Si la razón social aporta el número, el id_cliente es INTERNO y puede
    repetirse: sumarle una marca a una empresa que ya existe es el caso normal
    de Etiplast, no un error. Sin razón social que lo aporte, el id_cliente ES
    el número visible, así que no puede pisar el de otra entidad.
    """
    if id_cliente is None:
        # El próximo libre mirando TAMBIÉN los números de razones sociales: una
        # recién creada todavía no tiene marcas y, contando sólo clientes, el
        # cliente suelto se quedaba con su mismo N°. Nunca por debajo de los
        # id_cliente internos, por si la marca después se queda sin empresa.
        maximo_interno = db.query(func.max(Cliente.id_cliente)).scalar() or 0
        return max(siguiente_numero_cliente(db), maximo_interno + 1)

    rs = db.query(RazonSocial).filter(RazonSocial.id == rs_id).first() if rs_id else None
    if rs is not None and rs.numero is not None:
        return id_cliente

    # Acá el id_cliente ES el N° visible, así que hay que revisar que esté libre —
    # y revisar no alcanza: sin el turno de la numeración, dos altas simultáneas
    # con el mismo número escrito a mano miran las dos la base de antes, las dos
    # lo ven libre y entran las dos. El turno es el mismo que toma el alta cuando
    # el número lo pone el sistema (rama de arriba).
    esperar_otros_cambios_de_numero(db)
    choca = (
        db.query(Cliente)
        .outerjoin(RazonSocial, RazonSocial.id == Cliente.razon_social_id)
        .filter(func.coalesce(RazonSocial.numero, Cliente.id_cliente) == id_cliente)
        .first()
    )
    if choca:
        de_quien = (
            choca.razon_social_obj.razon_social if choca.razon_social_obj
            else (choca.marca or f"el cliente #{choca.id}")
        )
        # El caso típico: el usuario sabe que la empresa es la 255 y escribe el
        # número a mano, sin elegir la razón social. El mensaje lo lleva ahí.
        raise HTTPException(
            status_code=400,
            detail=(
                f"El N° {id_cliente} ya es de «{de_quien}». Si esta marca es de esa "
                f"empresa, elegila en el paso de Razón Social y el N° se completa "
                f"solo. Si es otra empresa, dejá el número vacío para que el sistema "
                f"le asigne uno."
            ),
        )
    return id_cliente


# Lo que desvincular_marcas deja en la marca y la ficha manda de vuelta con lo
# que se veía (ver _sacar_razon_social).
CAMPOS_QUE_COPIA_DESVINCULAR = (
    "razon_social", "cuit", "telefono", "provincia", "pais",
    "domicilio", "localidad", "transporte", "transporte_domicilio", "transporte_localidad",
)


def _sacar_razon_social(db: Session, user: dict, cliente: Cliente, datos: dict) -> dict:
    """Deja la marca sin razón social conservando su N° y lo que heredaba, y
    devuelve lo que falta aplicar de lo que llegó.

    Es el mismo camino que borrar la empresa eligiendo «dejarlas sin razón social»:
    sin él, la marca pasaba a mostrar su id_cliente interno (otro N°, que puede
    ser el de otra empresa) y perdía el domicilio, el teléfono y el CUIT.

    La ficha manda TODOS los campos con lo que se veía, así que el orden importa
    (el porqué, con casos, en tests/integration/test_ficha_razon_social.py):
    1. Primero se desvincula: la marca queda con el N° y los datos copiados.
    2. Lo que llega DISTINTO de lo que se veía lo escribió el usuario: se aplica
       después y gana, aunque lo haya vaciado a propósito.
    3. Lo que llega IGUAL es la copia de la pantalla y se descarta. Con empresa, la
       ficha muestra el CUIT de la EMPRESA: si no tenía, llega vacío, y aplicarlo
       borraría el CUIT propio de la marca, que el usuario nunca vio.
    """
    visto = cliente.to_dict()
    origen = cliente.razon_social_obj
    desvincular_marcas(db, user, origen, [cliente],
                       motivo=f"al sacarle «{origen.razon_social}» desde su ficha")
    return {
        campo: valor for campo, valor in datos.items()
        if not (campo in CAMPOS_QUE_COPIA_DESVINCULAR and valor == visto.get(campo))
    }


def _eager_options():
    """Opciones de carga eager para traer todas las relaciones en 1 query."""
    return [
        joinedload(Cliente.rubro_obj),
        joinedload(Cliente.razon_social_obj),
        joinedload(Cliente.ubicacion).joinedload(ClienteUbicacion.provincia_obj),
        joinedload(Cliente.contacto),
        joinedload(Cliente.productos).joinedload(ClienteProducto.maquina_impresora),
    ]


def _validar_razon_social_existe(db: Session, rs_id) -> None:
    """La razón social elegida tiene que seguir existiendo al guardar.

    Pasa cuando alguien la borra mientras el formulario está abierto: la pantalla
    sigue mostrándola elegida y manda su id. Sin este corte, el alta reventaba con
    el error de clave foránea de la base (un 500 que no le dice nada a nadie).
    Un solo texto para el alta y para la ficha: es la misma situación.
    """
    if rs_id is not None and db.get(RazonSocial, rs_id) is None:
        raise HTTPException(
            status_code=400,
            detail=(
                "La razón social elegida ya no existe. Puede que alguien la haya borrado "
                "mientras completabas los datos: volvé a elegirla en Razón Social."
            ),
        )


def _get_or_create_razon_social(db: Session, razon_social: str, cuit: Optional[str] = None) -> RazonSocial:
    """La empresa que se llama así, y si no hay ninguna, una nueva.

    Por acá entraron los duplicados de producción («Megaton SAS» con «Megaton» ya
    cargada): comparaba el nombre letra a letra, así que una mayúscula, un espacio
    o la forma societaria al final alcanzaban para crear otra empresa, esquivando
    todo el anti-duplicados del alta de razones sociales.

    Ahora vale la MISMA regla que allá: mismo nombre exacto o mismo nombre
    normalizado es la misma empresa. Y acá, a diferencia del alta de razones
    sociales, no se rechaza nada — quien carga una marca quiere colgarla de esa
    empresa, así que se le devuelve la que ya está, con sus datos intactos (el N°
    que ya tiene es el que la planta conoce, y su CUIT no se pisa con el que venga
    escrito en la marca).
    """
    rs_text = razon_social.strip()
    # Mismo orden de bloqueos que el alta de razones sociales: primero el nombre.
    # Sin esto, dos altas de marca con el mismo nombre nuevo revisan las dos antes
    # de que la otra guarde y crean dos empresas iguales.
    _esperar_otras_altas_de_nombre(db)
    exacta, igual = _con_el_mismo_nombre(db, rs_text)
    ya_existe = exacta or igual
    if ya_existe is not None:
        return db.get(RazonSocial, ya_existe.id)

    obj = RazonSocial(
        razon_social=rs_text, cuit=(cuit or "").strip() or None,
        numero=siguiente_numero_cliente(db),
    )
    db.add(obj)
    db.flush()
    return obj


def _get_or_create_rubro(db: Session, nombre: str) -> Rubro:
    nombre = nombre.strip()
    rubro = db.query(Rubro).filter(Rubro.nombre == nombre).first()
    if not rubro:
        rubro = Rubro(nombre=nombre)
        db.add(rubro)
        db.flush()
    return rubro


def _get_or_create_provincia(db: Session, nombre: str) -> Provincia:
    nombre = nombre.strip()
    prov = db.query(Provincia).filter(Provincia.nombre == nombre).first()
    if not prov:
        prov = Provincia(nombre=nombre)
        db.add(prov)
        db.flush()
    return prov


def _to_float(value) -> Optional[float]:
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (ValueError, TypeError):
        return None


# ──────────────────────────────────────────────────────────────────────────────
# GET /api/clientes
# ──────────────────────────────────────────────────────────────────────────────

def _clientes_filtrados(db: Session, f: FiltrosClientes):
    """La consulta de clientes con los filtros puestos, sin ordenar ni paginar."""
    # Unimos las auxiliares para búsqueda y ordenamiento. Sólo las que NO
    # multiplican filas: ubicación es 1:1 y razón social es N:1. Los productos
    # (1:N) van por EXISTS más abajo — unirlos duplicaría el cliente una vez por
    # presentación, inflando el total y comiéndose lugares de la página.
    query = (
        db.query(Cliente)
        .outerjoin(ClienteUbicacion,  ClienteUbicacion.cliente_id  == Cliente.id)
        .outerjoin(RazonSocial,       RazonSocial.id               == Cliente.razon_social_id)
    )

    # — Filtro de búsqueda textual —
    if f.search:
        if f.fuzzy:
            # Búsqueda aproximada con trigrama — útil cuando el texto viene de reconocimiento de voz
            # Umbral bajo (0.15) para capturar errores fonéticos como "jaugeri" → "jauregui"
            TRGM_THRESHOLD = 0.15
            s = f.search.lower()
            query = query.filter(or_(
                func.similarity(func.lower(func.coalesce(Cliente.marca, "")), s) > TRGM_THRESHOLD,
                func.similarity(func.lower(func.coalesce(Cliente.razon_social, "")), s) > TRGM_THRESHOLD,
                func.similarity(func.lower(func.coalesce(RazonSocial.razon_social, "")), s) > TRGM_THRESHOLD,
            )).order_by(
                func.greatest(
                    func.similarity(func.lower(func.coalesce(Cliente.marca, "")), s),
                    func.similarity(func.lower(func.coalesce(Cliente.razon_social, "")), s),
                ).desc()
            )
        else:
            # Ambos lados sin puntos: buscar "Bahia Jugos SRL" tiene que encontrar
            # a "Bahia Jugos S.R.L", y al reves.
            texto = f"%{f.search.replace('.', '')}%"
            try:
                num = int(f.search.strip())
                # Se busca por el N° que se ve en pantalla y nada más: el de la
                # razón social, compartido por todas sus marcas. El id_cliente
                # interno NO es buscable — si lo fuera, un mismo cliente se
                # encontraría con dos números y ninguno sabría cuál es el bueno.
                # El coalesce cubre a los clientes sin razón social, donde el
                # número de la marca ES el que se muestra.
                id_filter = func.coalesce(RazonSocial.numero, Cliente.id_cliente) == num
            except ValueError:
                id_filter = None
            conditions = [
                _sin_puntos(Cliente.marca).ilike(texto),
                _sin_puntos(Cliente.razon_social).ilike(texto),
                _sin_puntos(RazonSocial.razon_social).ilike(texto),
                _sin_puntos(ClienteUbicacion.localidad).ilike(texto),
                # EXISTS en vez de join: encuentra al cliente por el nombre de
                # cualquiera de sus presentaciones, sin repetirlo por cada una.
                Cliente.productos.any(_sin_puntos(ClienteProducto.nombre).ilike(texto)),
            ]
            if id_filter is not None:
                conditions.insert(0, id_filter)
            query = query.filter(or_(*conditions))

    # — Filtro por rubro (catálogo) —
    if f.rubro:
        rubro_obj = db.query(Rubro).filter(Rubro.nombre == f.rubro).first()
        query = query.filter(Cliente.rubro_id == rubro_obj.id) if rubro_obj else query.filter(False)

    # — Filtro por razón social (catálogo, texto libre legacy, o "las que no tienen") —
    if f.razon_social:
        efectiva = func.upper(func.trim(razon_social_efectiva()))
        if f.razon_social == SIN_RAZON_SOCIAL:
            query = query.filter(or_(efectiva.is_(None), efectiva == ""))
        else:
            query = query.filter(efectiva == f.razon_social.strip().upper())

    # — Filtro por provincia (usa la ubicación ya unida) —
    if f.provincia:
        prov_obj = db.query(Provincia).filter(Provincia.nombre == f.provincia).first()
        if prov_obj:
            query = query.filter(ClienteUbicacion.provincia_id == prov_obj.id)
        else:
            query = query.filter(False)

    # — Por sus órdenes: año, mes y responsable —
    # Las condiciones van juntas en UN solo EXISTS: «marzo» y «Ana» es una orden
    # de marzo a cargo de Ana, no una de marzo y otra cualquiera de Ana.
    de_la_orden = []
    if f.year:
        de_la_orden.append(extract("year", fecha_de_la_orden()) == f.year)
    if f.month:
        de_la_orden.append(extract("month", fecha_de_la_orden()) == f.month)
    if f.responsable_id:
        de_la_orden.append(OrdenTrabajo.responsable_id == f.responsable_id)
    if de_la_orden:
        query = query.filter(Cliente.ordenes.any(and_(*de_la_orden)))

    return query


@router.get("/clientes", summary="Listar clientes con paginación y filtros")
def listar_clientes(
    _user: dict = Depends(verify_token),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
    page: int = Query(1, ge=1, description="Número de página"),
    per_page: int = Query(20, ge=1, le=100, description="Registros por página"),
    filtros: FiltrosClientes = Depends(),
    sort_by: Optional[str] = Query("marca", description="Campo de ordenamiento: id, marca, razon_social, localidad"),
    sort_dir: Optional[str] = Query("asc", description="Dirección: asc o desc"),
):
    query = _clientes_filtrados(db, filtros)
    total = query.count()

    # — Ordenamiento dinámico (no aplica cuando fuzzy ya ordenó por score) —
    if not filtros.fuzzy:
        SORT_FIELDS = {
            "id":           Cliente.id_cliente,
            "marca":        func.upper(Cliente.marca),
            "razon_social": func.coalesce(func.upper(RazonSocial.razon_social), func.upper(Cliente.razon_social)),
            "localidad":    func.upper(ClienteUbicacion.localidad),
        }
        sort_col = SORT_FIELDS.get(sort_by or "marca", func.upper(Cliente.marca))
        order_expr = sort_col.desc().nulls_last() if sort_dir == "desc" else sort_col.asc().nulls_last()
        query = query.order_by(order_expr)

    clientes = (
        query
        .options(*_eager_options())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )

    return {
        "data":        [_con_foto(c, almacen) for c in clientes],
        "total":       total,
        "page":        page,
        "per_page":    per_page,
        "total_pages": -(-total // per_page) if total else 0,
    }


# ──────────────────────────────────────────────────────────────────────────────
# GET /api/clientes/export/excel — planilla completa estilo "Datos Clientes"
# ──────────────────────────────────────────────────────────────────────────────

# Columnas del Excel histórico (hoja "Editable" de NUEVO Datos Clientes.xlsx):
# una fila por producto, con los datos del cliente repetidos.
EXPORT_COLUMNAS = [
    ("N° Cliente",      9),
    ("Marca",          23),
    ("Razon Social",   28),
    ("Domicilio",      23),
    ("Localidad",      19),
    ("Provincia",      17),
    ("País",           12),
    ("CUIT",           16),
    ("Telefono",       20),
    ("Producto",       32),
    ("Muestra",        10),
    ("Alto",            7),
    ("Cierre",         10),
    ("Tipo de Envase", 16),
    ("Codigo Envase",  15),
    ("Ubicacion",      11),
    ("Lamina",         14),
    ("Cilindro",        9),
    ("Maquina",        10),
    ("Transporte",     28),
]


@router.get("/clientes/export/excel", summary="Exportar los clientes a Excel")
def exportar_clientes_excel(
    _user: dict = Depends(verify_token),
    db: Session = Depends(get_db),
    filtros: FiltrosClientes = Depends(),
):
    """
    Genera un .xlsx con los clientes (una fila por producto): todos o, si llegan
    filtros, los mismos que muestra la lista. Replica el formato de la planilla
    histórica "Datos Clientes":
    encabezado en negrita con borde inferior, primera fila congelada.
    """
    import io
    from datetime import date

    from fastapi.responses import StreamingResponse
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, Side
    from openpyxl.utils import get_column_letter

    clientes = _clientes_filtrados(db, filtros).options(*_eager_options()).all()
    # N° Cliente con la MISMA regla que el UI (Cliente.to_dict): prioriza el
    # numero de la razón social (compartido entre marcas) y cae al id_cliente.
    def _numero(c):
        return c.numero_visible

    # Orden estable: por número de cliente (nulos al final) y marca.
    clientes.sort(key=lambda c: (_numero(c) is None, _numero(c) or 0, (c.marca or "").upper()))

    wb = Workbook()
    ws = wb.active
    ws.title = "Clientes"
    ws.freeze_panes = "A2"

    borde_fino = Border(bottom=Side(style="thin"))
    for col, (titulo, ancho) in enumerate(EXPORT_COLUMNAS, start=1):
        celda = ws.cell(row=1, column=col, value=titulo)
        celda.font = Font(bold=True)
        celda.border = borde_fino
        celda.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(col)].width = ancho
    ws.row_dimensions[1].height = 30

    def _num(valor):
        """Numeric → float para que Excel lo trate como número."""
        return float(valor) if valor is not None else None

    fila = 2
    for c in clientes:
        rs = c.razon_social_obj
        ub = c.ubicacion
        ct = c.contacto
        base = [
            _numero(c),
            c.marca,
            (rs.razon_social if rs else None) or c.razon_social,
            ub.domicilio if ub else None,
            ub.localidad if ub else None,
            (ub.provincia_obj.nombre if ub and ub.provincia_obj else None),
            ub.pais if ub else None,
            (rs.cuit if rs else None) or c.cuit,
            ct.telefono if ct else None,
        ]
        transporte = ub.transporte if ub else None
        # Sin productos → una fila igual, con las columnas de producto vacías.
        productos = c.productos or [None]
        for p in productos:
            maquina = None
            if p is not None and p.maquina_impresora:
                maquina = p.maquina_impresora.codigo or p.maquina_impresora.nombre
            fila_producto = [
                p.nombre if p else None,
                p.muestra if p else None,
                _num(p.alto) if p else None,
                _num(p.cierre) if p else None,
                p.envase if p else None,
                p.envase_codificado if p else None,
                p.ubicacion if p else None,
                p.lamina if p else None,
                _num(p.cilindro) if p else None,
                maquina,
            ]
            for col, valor in enumerate(base + fila_producto + [transporte], start=1):
                ws.cell(row=fila, column=col, value=valor)
            fila += 1

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    nombre = f"Datos Clientes Etiplast {date.today().isoformat()}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )


# ──────────────────────────────────────────────────────────────────────────────
# GET /api/clientes/{id}
# ──────────────────────────────────────────────────────────────────────────────

@router.get("/clientes/{cliente_id}", summary="Obtener cliente por ID")
def obtener_cliente(
    cliente_id: int,
    _user: dict = Depends(verify_token),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
):
    cliente = (
        db.query(Cliente)
        .options(*_eager_options())
        .filter(Cliente.id == cliente_id)
        .first()
    )
    if not cliente:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    return _con_foto(cliente, almacen)


# ──────────────────────────────────────────────────────────────────────────────
# POST /api/clientes
# ──────────────────────────────────────────────────────────────────────────────

@router.post("/clientes", status_code=201, summary="Crear nuevo cliente")
# El N° de cliente (y el de una razón social nueva) sale con advisory lock.
@con_bloqueos()
def crear_cliente(
    payload: ClienteCreateSchema,
    user: dict = Depends(require_permiso("clientes:crear")),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
):
    # Validación vía Pydantic; se opera sobre un dict para no cambiar la lógica.
    # exclude_none: las claves ausentes/None se omiten, igual que antes con Body dict.
    datos = payload.model_dump(exclude_none=True)

    # Resolver rubro_id
    rubro_id = None
    if datos.get("rubro"):
        rubro_id = _get_or_create_rubro(db, datos["rubro"]).id

    # La razón social se resuelve ANTES del número, porque es la que lo aporta.
    rs_id = datos.get("razon_social_id")
    rs_text = datos.get("razon_social", "")
    # Antes de armar el cliente: si la eligieron y ya no está, se avisa acá. Más
    # adelante sería la base la que corta, con un 500 y sin explicación.
    _validar_razon_social_existe(db, rs_id)
    if not rs_id and rs_text and rs_text.strip():
        rs_id = _get_or_create_razon_social(db, rs_text, datos.get("cuit")).id

    id_cliente = _resolver_id_cliente(db, datos.get("id_cliente"), rs_id)

    # Crear registro principal
    cliente = Cliente(
        id_cliente=id_cliente,
        marca=datos.get("marca"),
        razon_social=datos.get("razon_social"),
        cuit=datos.get("cuit"),
        razon_social_id=rs_id,
        rubro_id=rubro_id,
    )
    db.add(cliente)
    db.flush()  # obtener cliente.id antes del commit

    # Crear ubicación
    provincia_id = None
    if datos.get("provincia"):
        provincia_id = _get_or_create_provincia(db, datos["provincia"]).id

    db.add(ClienteUbicacion(
        cliente_id=cliente.id,
        domicilio=datos.get("domicilio"),
        localidad=datos.get("localidad"),
        provincia_id=provincia_id,
        pais=datos.get("pais") or "Argentina",
        transporte=datos.get("transporte"),
        transporte_domicilio=datos.get("transporte_domicilio"),
        transporte_localidad=datos.get("transporte_localidad"),
        latitud=_to_float(datos.get("latitud")),
        longitud=_to_float(datos.get("longitud")),
    ))

    # Crear contacto
    db.add(ClienteContacto(
        cliente_id=cliente.id,
        telefono=datos.get("telefono"),
        observaciones=datos.get("observaciones"),
    ))

    # Crear producto (si hay algún campo de producto)
    campos_producto = ["producto", "envase", "envase_codificado", "ubicacion", "volumen_cantidad",
                       "volumen_unidad", "lamina", "muestra", "alto", "cilindro", "cierre"]
    if any(datos.get(c) for c in campos_producto):
        db.add(ClienteProducto(
            cliente_id=cliente.id,
            nombre=datos.get("producto"),
            envase=datos.get("envase"),
            envase_codificado=datos.get("envase_codificado"),
            ubicacion=datos.get("ubicacion"),
            volumen_cantidad=_to_float(datos.get("volumen_cantidad")),
            volumen_unidad=datos.get("volumen_unidad"),
            lamina=datos.get("lamina"),
            muestra=datos.get("muestra"),
            alto=_to_float(datos.get("alto")),
            cilindro=_to_float(datos.get("cilindro")),
            cierre=_to_float(datos.get("cierre")),
        ))

    auditoria.registrar(
        db, user, "crear", "cliente", cliente.id,
        f"Creó cliente {_nombre_cliente(cliente)}",
        datos={"marca": cliente.marca, "razon_social_id": cliente.razon_social_id,
               "id_cliente": cliente.id_cliente},
    )
    db.commit()

    # Recargar con relaciones para devolver dict completo
    db.refresh(cliente)
    cliente = (
        db.query(Cliente)
        .options(*_eager_options())
        .filter(Cliente.id == cliente.id)
        .first()
    )
    return _con_foto(cliente, almacen)


# ──────────────────────────────────────────────────────────────────────────────
# PUT /api/clientes/{id}
# ──────────────────────────────────────────────────────────────────────────────

@router.put("/clientes/{cliente_id}", summary="Actualizar cliente")
# Si crea la razón social, su N° sale con advisory lock.
@con_bloqueos()
def actualizar_cliente(
    cliente_id: int,
    payload: ClienteUpdateSchema,
    user: dict = Depends(require_permiso("clientes:editar")),
    db: Session = Depends(get_db),
    almacen: Optional[Almacen] = Depends(fotos.get_almacen),
):
    # exclude_unset: solo los campos realmente enviados → se preserva la semántica
    # de actualización parcial (`if campo in datos`).
    datos = payload.model_dump(exclude_unset=True)
    enviados = sorted(datos.keys())

    cliente = (
        db.query(Cliente)
        .options(*_eager_options())
        .filter(Cliente.id == cliente_id)
        .first()
    )
    if not cliente:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")

    # Antes de tocar nada, el mismo control que el alta.
    # db.get no consulta si es la misma que ya tiene (quedó cargada arriba).
    _validar_razon_social_existe(db, datos.get("razon_social_id"))

    # Foto previa: sin el "antes" la auditoría dice que algo cambió pero no de qué a qué.
    antes = {
        "marca": cliente.marca,
        "razon_social_id": cliente.razon_social_id,
        "id_cliente": cliente.id_cliente,
        "rubro_id": cliente.rubro_id,
    }

    # Con qué empresa se abrió la ficha: decide si el CUIT que llega es un dato
    # que escribió el usuario o la copia de lo que la pantalla mostraba (ver abajo).
    razon_social_al_abrir = cliente.razon_social_id

    # — Razón social — va ANTES que el resto: al sacársela, la marca copia datos de
    # la empresa, y lo que el usuario escribió en la ficha tiene que ir encima.
    if "razon_social_id" in datos:
        if datos["razon_social_id"] is None and cliente.razon_social_obj is not None:
            datos = _sacar_razon_social(db, user, cliente, datos)
        else:
            cliente.razon_social_id = datos["razon_social_id"]
    elif "razon_social" in datos and datos["razon_social"] and datos["razon_social"].strip():
        # Si se actualizó el texto y no viene razon_social_id, buscar/crear la entidad
        rs = _get_or_create_razon_social(db, datos["razon_social"], datos.get("cuit"))
        cliente.razon_social_id = rs.id

    # — Identidad —
    for campo in ("marca", "razon_social", "cuit"):
        if campo in datos:
            setattr(cliente, campo, datos[campo])

    # El CUIT es de la EMPRESA: corregirlo desde la ficha de cualquiera de sus
    # marcas lo corrige para todas. Pero sólo si es la MISMA empresa con la que se
    # abrió la ficha. Al cambiar de empresa en este mismo guardado, el CUIT que
    # llega es el que se veía de la ANTERIOR (la ficha manda todos los campos con
    # lo que mostraba): nadie lo escribió, y escribírselo al destino le cambiaba
    # el dato fiscal a esa empresa y a todas sus otras marcas.
    if "cuit" in datos and cliente.razon_social_id and cliente.razon_social_id == razon_social_al_abrir:
        rs_obj = db.query(RazonSocial).filter(RazonSocial.id == cliente.razon_social_id).first()
        if rs_obj:
            rs_obj.cuit = datos["cuit"]

    if "rubro" in datos and datos["rubro"]:
        cliente.rubro_id = _get_or_create_rubro(db, datos["rubro"]).id
    elif "rubro" in datos and not datos["rubro"]:
        cliente.rubro_id = None

    # — Ubicación —
    ub = cliente.ubicacion
    if not ub:
        ub = ClienteUbicacion(cliente_id=cliente.id)
        db.add(ub)

    for campo in ("domicilio", "localidad", "pais", "transporte", "transporte_domicilio", "transporte_localidad"):
        if campo in datos:
            setattr(ub, campo, datos[campo])

    for campo in ("latitud", "longitud"):
        if campo in datos:
            setattr(ub, campo, _to_float(datos[campo]))

    if "provincia" in datos:
        if datos["provincia"]:
            ub.provincia_id = _get_or_create_provincia(db, datos["provincia"]).id
        else:
            ub.provincia_id = None

    # — Contacto —
    ct = cliente.contacto
    if not ct:
        ct = ClienteContacto(cliente_id=cliente.id)
        db.add(ct)

    for campo in ("telefono", "observaciones"):
        if campo in datos:
            setattr(ct, campo, datos[campo])

    # — Producto principal —
    pr = cliente.productos[0] if cliente.productos else None
    campos_producto = ["producto", "envase", "envase_codificado", "ubicacion", "volumen_cantidad",
                       "volumen_unidad", "lamina", "muestra", "alto", "cilindro", "cierre"]

    if any(c in datos for c in campos_producto):
        if not pr:
            pr = ClienteProducto(cliente_id=cliente.id)
            db.add(pr)

        if "producto" in datos:
            pr.nombre = datos["producto"]
        for campo in ("envase", "envase_codificado", "ubicacion", "volumen_unidad", "lamina", "muestra"):
            if campo in datos:
                setattr(pr, campo, datos[campo])
        for campo in ("volumen_cantidad", "alto", "cilindro", "cierre"):
            if campo in datos:
                setattr(pr, campo, _to_float(datos[campo]))

    auditoria.registrar(
        db, user, "actualizar", "cliente", cliente.id,
        f"Actualizó cliente {_nombre_cliente(cliente)}",
        datos={"antes": antes, "campos": enviados},
    )
    db.commit()

    cliente = (
        db.query(Cliente)
        .options(*_eager_options())
        .filter(Cliente.id == cliente_id)
        .first()
    )
    return _con_foto(cliente, almacen)


# ──────────────────────────────────────────────────────────────────────────────
# CRUD de cliente_productos (1:N)
# ──────────────────────────────────────────────────────────────────────────────

@router.post("/clientes/{cliente_id}/productos", status_code=201, summary="Agregar producto a un cliente")
def crear_producto_cliente(
    cliente_id: int,
    datos: Dict[str, Any] = Body(...),
    user: dict = Depends(require_permiso("clientes:editar")),
    db: Session = Depends(get_db),
):
    cliente = db.query(Cliente).filter(Cliente.id == cliente_id).first()
    if not cliente:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")

    producto = ClienteProducto(
        cliente_id=cliente_id,
        nombre=datos.get("nombre"),
        envase=datos.get("envase"),
        envase_codificado=datos.get("envase_codificado"),
        ubicacion=datos.get("ubicacion"),
        volumen_cantidad=_to_float(datos.get("volumen_cantidad")),
        volumen_unidad=datos.get("volumen_unidad"),
        lamina=datos.get("lamina"),
        muestra=datos.get("muestra"),
        alto=_to_float(datos.get("alto")),
        cilindro=_to_float(datos.get("cilindro")),
        cierre=_to_float(datos.get("cierre")),
        maquina_impresora_id=datos.get("maquina_impresora_id"),
    )
    db.add(producto)
    db.flush()   # asigna el id sin cerrar la transacción (la auditoría va adentro)

    auditoria.registrar(
        db, user, "crear", "cliente_producto", producto.id,
        f"Agregó {_nombre_producto(producto)} a {_nombre_cliente(cliente)}",
        datos={"cliente_id": cliente_id, "nombre": producto.nombre, "envase": producto.envase},
    )
    db.commit()
    db.refresh(producto)
    return producto.to_dict()


@router.put("/clientes/{cliente_id}/productos/{producto_id}", summary="Actualizar producto de un cliente")
def actualizar_producto_cliente(
    cliente_id: int,
    producto_id: int,
    datos: Dict[str, Any] = Body(...),
    user: dict = Depends(require_permiso("clientes:editar")),
    db: Session = Depends(get_db),
):
    producto = db.query(ClienteProducto).filter(
        ClienteProducto.id == producto_id,
        ClienteProducto.cliente_id == cliente_id,
    ).first()
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")

    antes = {"nombre": producto.nombre, "envase": producto.envase, "lamina": producto.lamina,
             "alto": _to_float(producto.alto), "cilindro": _to_float(producto.cilindro),
             "cierre": _to_float(producto.cierre)}

    for campo in ("nombre", "envase", "envase_codificado", "ubicacion", "volumen_unidad", "lamina", "muestra"):
        if campo in datos:
            setattr(producto, campo, datos[campo])
    for campo in ("volumen_cantidad", "alto", "cilindro", "cierre"):
        if campo in datos:
            setattr(producto, campo, _to_float(datos[campo]))
    if "maquina_impresora_id" in datos:
        producto.maquina_impresora_id = datos["maquina_impresora_id"]

    auditoria.registrar(
        db, user, "actualizar", "cliente_producto", producto.id,
        f"Actualizó {_nombre_producto(producto)} de {_nombre_cliente(producto.cliente)}",
        datos={"antes": antes, "campos": sorted(datos.keys())},
    )
    db.commit()
    db.refresh(producto)
    return producto.to_dict()


@router.delete("/clientes/{cliente_id}/productos/{producto_id}", status_code=204, summary="Eliminar producto de un cliente")
def eliminar_producto_cliente(
    cliente_id: int,
    producto_id: int,
    user: dict = Depends(require_permiso("clientes:editar")),
    db: Session = Depends(get_db),
):
    producto = db.query(ClienteProducto).filter(
        ClienteProducto.id == producto_id,
        ClienteProducto.cliente_id == cliente_id,
    ).first()
    if not producto:
        raise HTTPException(status_code=404, detail="Producto no encontrado")

    auditoria.registrar(
        db, user, "eliminar", "cliente_producto", producto.id,
        f"Eliminó {_nombre_producto(producto)} de {_nombre_cliente(producto.cliente)}",
        datos={"cliente_id": cliente_id, "nombre": producto.nombre, "envase": producto.envase,
               "lamina": producto.lamina, "alto": _to_float(producto.alto),
               "cilindro": _to_float(producto.cilindro), "cierre": _to_float(producto.cierre)},
    )
    borrar(db, producto, user)
    db.commit()


@router.delete("/clientes/{cliente_id}", status_code=204, summary="Eliminar cliente (solo admin)")
def eliminar_cliente(
    cliente_id: int,
    user: dict = Depends(require_permiso("clientes:borrar")),
    db: Session = Depends(get_db),
):
    cliente = db.query(Cliente).filter(Cliente.id == cliente_id).first()
    if not cliente:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    auditoria.registrar(
        db, user, "eliminar", "cliente", cliente.id,
        f"Eliminó cliente {cliente.marca or cliente.razon_social or f'#{cliente.id}'}",
    )
    borrar(db, cliente, user)
    db.commit()
