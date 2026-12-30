"""Rutas de administración de usuarios y catálogos (solo admin)."""
import logging
import re
import unicodedata

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import Optional

from core.database import get_db
from models import (User, Rubro, Cliente, Envase, ClienteProducto, Maquina, AuditLog,
                    PlanProduccion, Role)
from core.security import verify_admin
from models.produccion import ETAPAS_PRODUCCION
from schemas import MaquinaCreateSchema, MaquinaUpdateSchema
from services import auditoria

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/admin", tags=["admin"])

# Roles base del sistema: se aceptan siempre, aunque la tabla `roles` esté vacía
# (instalación nueva o seed que aún no corrió).
ROLES_BASE = ("admin", "user", "operario")


def _validar_rol(db: Session, role: Optional[str]) -> None:
    """
    Valida contra los roles REALES de la tabla `roles` (los que el admin crea en
    /admin/roles), no contra una lista fija: si no, un rol nuevo se podía crear
    en la pantalla de Roles pero no se le podía asignar a nadie.
    """
    if not role:
        raise HTTPException(status_code=400, detail="El rol es requerido")
    if role in ROLES_BASE:
        return
    if db.query(Role.id).filter(Role.clave == role).first():
        return
    disponibles = [r[0] for r in db.query(Role.clave).order_by(Role.clave).all()] or list(ROLES_BASE)
    raise HTTPException(
        status_code=400,
        detail=f"Rol inexistente: '{role}'. Roles disponibles: {', '.join(disponibles)}",
    )


class CreateUserRequest(BaseModel):
    email: str
    password: str
    nombre: Optional[str] = None
    apellido: Optional[str] = None
    role: str = "user"
    # RF-10: etapa que ejecuta un operario (extrusion | impresion | troquelado).
    etapa_asignada: Optional[str] = None


class UpdateUserRequest(BaseModel):
    nombre: Optional[str] = None
    apellido: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None
    # Se distingue "no vino" de "vino null / vacío" (= quitar la asignación).
    etapa_asignada: Optional[str] = None


def _validar_etapa(etapa: Optional[str]) -> Optional[str]:
    """RF-10: devuelve la etapa normalizada o None (= cualquiera)."""
    etapa = (etapa or "").strip().lower()
    if not etapa:
        return None
    if etapa not in ETAPAS_PRODUCCION:
        raise HTTPException(
            status_code=400,
            detail=f"Etapa inválida: '{etapa}'. Son {', '.join(ETAPAS_PRODUCCION)}",
        )
    return etapa


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


# bcrypt sólo usa 72 BYTES (una «ñ» o una tilde ocupan 2) y desde bcrypt 5 tira
# ValueError si son más: sin este control, eso era un error 500.
MAX_PASSWORD_BYTES = 72


def _validar_password(password: str | None) -> None:
    """La misma regla al crear el usuario y al ponerle una nueva."""
    if not password or not password.strip() or len(password) < 6:
        raise HTTPException(status_code=400, detail="La contraseña debe tener al menos 6 caracteres")
    if len(password.encode("utf-8")) > MAX_PASSWORD_BYTES:
        raise HTTPException(
            status_code=400,
            detail="La contraseña es demasiado larga: hasta 72 caracteres (menos si lleva ñ o tildes)",
        )


@router.get("/usuarios", summary="Listar usuarios")
def listar_usuarios(
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    usuarios = db.query(User).order_by(User.id).all()
    return [u.to_dict() for u in usuarios]


@router.post("/usuarios", summary="Crear usuario")
def crear_usuario(
    data: CreateUserRequest,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    email = (data.email or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="El email es requerido")
    _validar_password(data.password)
    _validar_rol(db, data.role)
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="El usuario ya existe")

    hashed = _hash_password(data.password)
    user = User(
        email=email,
        hashed_password=hashed,
        nombre=(data.nombre or "").strip() or None,
        apellido=(data.apellido or "").strip() or None,
        role=data.role,
        etapa_asignada=_validar_etapa(data.etapa_asignada),
    )
    db.add(user)
    db.flush()  # obtener user.id para auditar
    auditoria.registrar(
        db, admin, "crear", "usuario", user.id,
        f"Creó usuario {email} (rol={data.role})",
    )
    db.commit()
    db.refresh(user)
    logger.info("Admin %s creó usuario: %s (rol=%s)", admin["email"], email, data.role)
    return user.to_dict()


@router.put("/usuarios/{user_id}", summary="Actualizar usuario")
def actualizar_usuario(
    user_id: int,
    data: UpdateUserRequest,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    if data.role is not None:
        _validar_rol(db, data.role)

    # Protección anti-lockout: no dejar el sistema sin ningún administrador activo.
    # Si este usuario es admin activo y el cambio lo desactiva o le quita el rol,
    # exigir que exista OTRO admin activo.
    es_admin_activo = user.role == "admin" and user.is_active
    pierde_admin = (
        (data.role is not None and data.role != "admin")
        or (data.is_active is False)
    )
    if es_admin_activo and pierde_admin:
        otros_admins = (
            db.query(func.count(User.id))
            .filter(User.role == "admin", User.is_active.is_(True), User.id != user.id)
            .scalar()
        )
        if not otros_admins:
            raise HTTPException(
                status_code=400,
                detail="No se puede desactivar ni quitar el rol de administrador al último administrador activo",
            )

    if data.nombre is not None:
        user.nombre = data.nombre.strip() or None
    if data.apellido is not None:
        user.apellido = data.apellido.strip() or None
    if data.role is not None:
        user.role = data.role
    if "etapa_asignada" in data.model_fields_set:
        user.etapa_asignada = _validar_etapa(data.etapa_asignada)
    if data.is_active is not None:
        user.is_active = data.is_active

    auditoria.registrar(
        db, admin, "actualizar", "usuario", user.id,
        f"Actualizó usuario {user.email}",
        datos={"role": user.role, "is_active": user.is_active},
    )
    db.commit()
    db.refresh(user)
    logger.info("Admin %s actualizó usuario %s: role=%s, active=%s", admin["email"], user.email, user.role, user.is_active)
    return user.to_dict()


class CambiarPasswordRequest(BaseModel):
    password: str


@router.put("/usuarios/{user_id}/password", summary="Poner una contraseña nueva (sólo admin)")
def cambiar_password(
    user_id: int,
    data: CambiarPasswordRequest,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    """
    El admin le pone una contraseña NUEVA a un usuario.

    No existe «ver la contraseña»: se guarda como hash bcrypt, que no se puede
    revertir. Cuando alguien se la olvida, lo único posible —y lo correcto— es
    ponerle una nueva. La vieja deja de servir en el acto.

    La contraseña no se escribe en ningún lado en texto: ni en la respuesta, ni
    en la auditoría, ni en el log. Se anota QUIÉN se la cambió a QUIÉN.
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    # La misma regla que al crear el usuario. Espacios solos no cuentan.
    _validar_password(data.password)

    user.hashed_password = _hash_password(data.password)
    auditoria.registrar(
        db, admin, "actualizar", "usuario", user.id,
        f"Cambió la contraseña de {user.email}",
    )
    db.commit()
    db.refresh(user)
    logger.info("Admin %s cambió la contraseña de %s", admin["email"], user.email)
    return user.to_dict()


# ─────────────────────────────────────────────────────────────────────────────
# Rubros
# ─────────────────────────────────────────────────────────────────────────────

class RubroRequest(BaseModel):
    nombre: str


@router.get("/rubros", summary="Listar rubros con cantidad de clientes")
def listar_rubros(
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Rubro, func.count(Cliente.id).label("cantidad"))
        .outerjoin(Cliente, Cliente.rubro_id == Rubro.id)
        .group_by(Rubro.id)
        .order_by(Rubro.nombre)
        .all()
    )
    return [
        {
            "id": r.id,
            "nombre": r.nombre,
            "cantidad_clientes": cantidad,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r, cantidad in rows
    ]


@router.post("/rubros", summary="Crear rubro", status_code=201)
def crear_rubro(
    data: RubroRequest,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    nombre = data.nombre.strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre es requerido")
    if db.query(Rubro).filter(func.lower(Rubro.nombre) == nombre.lower()).first():
        raise HTTPException(status_code=400, detail="Ya existe un rubro con ese nombre")
    rubro = Rubro(nombre=nombre)
    db.add(rubro)
    db.flush()   # asigna el id sin cerrar la transacción (la auditoría va adentro)
    auditoria.registrar(db, admin, "crear", "rubro", rubro.id, f"Creó rubro {rubro.nombre}")
    db.commit()
    db.refresh(rubro)
    return {"id": rubro.id, "nombre": rubro.nombre, "cantidad_clientes": 0}


@router.put("/rubros/{rubro_id}", summary="Renombrar rubro")
def renombrar_rubro(
    rubro_id: int,
    data: RubroRequest,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    rubro = db.query(Rubro).filter(Rubro.id == rubro_id).first()
    if not rubro:
        raise HTTPException(status_code=404, detail="Rubro no encontrado")
    nombre = data.nombre.strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre es requerido")
    existente = db.query(Rubro).filter(func.lower(Rubro.nombre) == nombre.lower(), Rubro.id != rubro_id).first()
    if existente:
        raise HTTPException(status_code=400, detail="Ya existe un rubro con ese nombre")
    antes = rubro.nombre
    rubro.nombre = nombre
    auditoria.registrar(db, admin, "actualizar", "rubro", rubro.id,
                        f"Renombró rubro {antes} → {nombre}", datos={"antes": antes, "despues": nombre})
    db.commit()
    db.refresh(rubro)
    return {"id": rubro.id, "nombre": rubro.nombre}


@router.delete("/rubros/{rubro_id}", summary="Eliminar rubro (opcionalmente mover clientes)")
def eliminar_rubro(
    rubro_id: int,
    mover_a: Optional[int] = None,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    rubro = db.query(Rubro).filter(Rubro.id == rubro_id).first()
    if not rubro:
        raise HTTPException(status_code=404, detail="Rubro no encontrado")

    clientes_count = db.query(func.count(Cliente.id)).filter(Cliente.rubro_id == rubro_id).scalar()

    if clientes_count > 0:
        if mover_a is None:
            raise HTTPException(
                status_code=409,
                detail=f"El rubro tiene {clientes_count} cliente(s). Indicá ?mover_a=<id> para moverlos antes de eliminar."
            )
        destino = db.query(Rubro).filter(Rubro.id == mover_a).first()
        if not destino:
            raise HTTPException(status_code=404, detail="Rubro destino no encontrado")
        db.query(Cliente).filter(Cliente.rubro_id == rubro_id).update({"rubro_id": mover_a})

    auditoria.registrar(db, admin, "eliminar", "rubro", rubro.id,
                        f"Eliminó rubro {rubro.nombre}",
                        datos={"nombre": rubro.nombre, "clientes": clientes_count, "movidos_a": mover_a})
    db.delete(rubro)
    db.commit()
    logger.info("Admin %s eliminó rubro '%s' (id=%s)", admin["email"], rubro.nombre, rubro_id)
    return {"ok": True}


# ─────────────────────────────────────────────────────────────────────────────
# Envases
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/envases", summary="Listar envases con cantidad de productos")
def listar_envases(
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Envase, func.count(ClienteProducto.id).label("cantidad"))
        .outerjoin(ClienteProducto, func.lower(func.trim(ClienteProducto.envase)) == func.lower(Envase.nombre))
        .group_by(Envase.id)
        .order_by(Envase.nombre)
        .all()
    )
    return [
        {
            "id": e.id,
            "nombre": e.nombre,
            "cantidad_productos": cantidad,
            "created_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e, cantidad in rows
    ]


@router.post("/envases", summary="Crear envase", status_code=201)
def crear_envase(
    data: RubroRequest,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    nombre = data.nombre.strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre es requerido")
    if db.query(Envase).filter(func.lower(Envase.nombre) == nombre.lower()).first():
        raise HTTPException(status_code=400, detail="Ya existe un envase con ese nombre")
    envase = Envase(nombre=nombre)
    db.add(envase)
    db.flush()
    auditoria.registrar(db, admin, "crear", "envase", envase.id, f"Creó envase {envase.nombre}")
    db.commit()
    db.refresh(envase)
    return {"id": envase.id, "nombre": envase.nombre, "cantidad_productos": 0}


@router.put("/envases/{envase_id}", summary="Renombrar envase")
def renombrar_envase(
    envase_id: int,
    data: RubroRequest,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    envase = db.query(Envase).filter(Envase.id == envase_id).first()
    if not envase:
        raise HTTPException(status_code=404, detail="Envase no encontrado")
    nombre = data.nombre.strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre es requerido")
    existente = db.query(Envase).filter(func.lower(Envase.nombre) == nombre.lower(), Envase.id != envase_id).first()
    if existente:
        raise HTTPException(status_code=400, detail="Ya existe un envase con ese nombre")
    antes = envase.nombre
    envase.nombre = nombre
    auditoria.registrar(db, admin, "actualizar", "envase", envase.id,
                        f"Renombró envase {antes} → {nombre}", datos={"antes": antes, "despues": nombre})
    db.commit()
    db.refresh(envase)
    return {"id": envase.id, "nombre": envase.nombre}


@router.delete("/envases/{envase_id}", summary="Eliminar envase")
def eliminar_envase(
    envase_id: int,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    envase = db.query(Envase).filter(Envase.id == envase_id).first()
    if not envase:
        raise HTTPException(status_code=404, detail="Envase no encontrado")
    auditoria.registrar(db, admin, "eliminar", "envase", envase.id,
                        f"Eliminó envase {envase.nombre}", datos={"nombre": envase.nombre})
    db.delete(envase)
    db.commit()
    logger.info("Admin %s eliminó envase '%s' (id=%s)", admin["email"], envase.nombre, envase_id)
    return {"ok": True}


# ─── Máquinas ─────────────────────────────────────────────────────────────────

def _siguiente_codigo_maquina(db: Session, nombre: str) -> str:
    """Código interno único derivado del nombre (no se muestra en la UI)."""
    nfkd = unicodedata.normalize("NFKD", nombre or "")
    ascii_str = "".join(c for c in nfkd if not unicodedata.combining(c))
    base = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_str).strip("-").lower()[:36]
    if not base:
        base = "maq"
    codigo = base
    n = 0
    while db.query(Maquina).filter(Maquina.codigo == codigo).first():
        n += 1
        codigo = f"{base}-{n}"
    return codigo[:50]


@router.get("/maquinas", summary="Listar máquinas")
def listar_maquinas(
    tipo: Optional[str] = None,
    _admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    q = db.query(Maquina)
    if tipo:
        q = q.filter(Maquina.tipo == tipo)
    return [m.to_dict() for m in q.order_by(Maquina.nombre).all()]


@router.post("/maquinas", summary="Crear máquina", status_code=201)
def crear_maquina(
    payload: MaquinaCreateSchema,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    nombre = (payload.nombre or "").strip()
    tipo   = (payload.tipo or "impresion").strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="nombre es requerido")
    codigo = _siguiente_codigo_maquina(db, nombre)
    m = Maquina(codigo=codigo, nombre=nombre, tipo=tipo, activa=True,
                ficha_colores=payload.ficha_colores,
                ficha_tipo=payload.ficha_tipo)
    db.add(m)
    db.flush()
    auditoria.registrar(db, admin, "crear", "maquina", m.id, f"Creó máquina {m.codigo} ({m.nombre})",
                        datos={"codigo": m.codigo, "nombre": m.nombre, "tipo": m.tipo})
    db.commit()
    db.refresh(m)
    logger.info("Admin %s creó máquina '%s' (id=%s)", admin["email"], m.nombre, m.id)
    return m.to_dict()


@router.put("/maquinas/{maquina_id}", summary="Actualizar máquina")
def actualizar_maquina(
    maquina_id: int,
    payload: MaquinaUpdateSchema,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    m = db.query(Maquina).filter(Maquina.id == maquina_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Máquina no encontrada")
    antes = {"nombre": m.nombre, "tipo": m.tipo, "activa": m.activa,
             "ficha_colores": m.ficha_colores, "ficha_tipo": m.ficha_tipo}

    datos = payload.model_dump(exclude_unset=True)
    for campo in ("nombre", "tipo"):
        if campo in datos and datos[campo]:
            setattr(m, campo, datos[campo].strip())
    if "activa" in datos:
        m.activa = bool(datos["activa"])
    # `exclude_unset` y no `exclude_none`: mandar ficha_colores=None es pedir
    # explícitamente «sacale el número, que vuelva al default», y no lo mismo
    # que no mandar la clave, que es «no toques eso». Cargarlo mal y querer
    # dejarlo en blanco es un caso real.
    if "ficha_colores" in datos:
        m.ficha_colores = datos["ficha_colores"]
    if "ficha_tipo" in datos:
        m.ficha_tipo = datos["ficha_tipo"]

    auditoria.registrar(db, admin, "actualizar", "maquina", m.id, f"Actualizó máquina {m.codigo}",
                        datos={"antes": antes,
                               "despues": {"nombre": m.nombre, "tipo": m.tipo,
                                           "activa": m.activa,
                                           "ficha_colores": m.ficha_colores,
                                           "ficha_tipo": m.ficha_tipo}})
    db.commit()
    db.refresh(m)
    return m.to_dict()


@router.get("/maquinas/{maquina_id}/uso", summary="Qué se lleva puesto borrar esta máquina")
def uso_de_maquina(
    maquina_id: int,
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    """Para poder avisar ANTES, no después.

    La pantalla pregunta esto antes de ofrecer el borrado: con los números en
    la mano puede decir qué pasa en vez de un «se eliminará» a secas.
    """
    m = db.query(Maquina).filter(Maquina.id == maquina_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Máquina no encontrada")
    return {
        "maquina": m.to_dict(),
        "productos": _productos_de(db, maquina_id).count(),
        "pases": _pases_de(db, maquina_id).count(),
        "destinos": [
            x.to_dict() for x in db.query(Maquina)
            .filter(Maquina.id != maquina_id, Maquina.tipo == m.tipo,
                    Maquina.activa.is_(True))
            .order_by(Maquina.nombre).all()
        ],
    }


def _productos_de(db: Session, maquina_id: int):
    return db.query(ClienteProducto).filter(
        ClienteProducto.maquina_impresora_id == maquina_id
    )


def _pases_de(db: Session, maquina_id: int):
    return db.query(PlanProduccion).filter(PlanProduccion.maquina_id == maquina_id)


@router.delete("/maquinas/{maquina_id}", summary="Dar de baja o eliminar una máquina")
def eliminar_maquina(
    maquina_id: int,
    reasignar_a: Optional[int] = Query(
        None, description="A qué máquina pasan los productos que usaban ésta"),
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
):
    """Sacar una máquina del catálogo SIN llevarse puesto nada.

    ESTO SE ESCRIBIÓ DESPUÉS DE UN INCIDENTE. Antes acá había un `db.delete(m)`
    pelado, y Postgres propagaba por dos caminos que nadie veía:

        cliente_productos.maquina_impresora_id  ON DELETE SET NULL  → se vació
        plan_produccion.maquina_id              ON DELETE CASCADE   → se BORRÓ

    El primero dejó productos sin impresora. El segundo borró los pases de
    producción, que son el registro de por qué máquina pasó cada orden —la
    trazabilidad, el motivo por el que existe este sistema— y no hay backup:
    el plan de Railway es Hobby y la pestaña Backups dice «No Backups».

    LOS DOS CASOS NO SE TRATAN IGUAL, y es la decisión importante de acá:

      · los PRODUCTOS se reasignan. Son configuración: decir «de ahora en más
        este producto va en la otra» es verdad, y es lo que la empresa quiere
        cuando saca una máquina de la línea.

      · los PASES NO se reasignan. Son historia. Moverlos diría que una orden
        pasó por una máquina por la que no pasó, y un sistema de trazabilidad
        que miente sobre el pasado no sirve para nada. Si hay pases, la máquina
        NO se borra: se da de baja (`activa = False`), desaparece de los
        selectores y las filas le siguen apuntando.

    Una máquina que no usa nadie sí se borra de verdad — el catálogo de
    producción tiene troqueladoras duplicadas que hay que poder limpiar.
    """
    m = db.query(Maquina).filter(Maquina.id == maquina_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Máquina no encontrada")

    productos = _productos_de(db, maquina_id).count()
    pases     = _pases_de(db, maquina_id).count()

    # Hay productos y no dijeron a dónde van: no se toca nada y se explica.
    if productos > 0 and reasignar_a is None:
        raise HTTPException(status_code=409, detail={
            "codigo": "en_uso",
            "productos": productos,
            "pases": pases,
            "mensaje": (f"{productos} producto(s) se imprimen en {m.nombre}. "
                        "Elegí a qué máquina pasan antes de sacarla."),
        })

    reasignados = 0
    if reasignar_a is not None:
        if reasignar_a == maquina_id:
            raise HTTPException(status_code=400,
                                detail="No se puede reasignar a la misma máquina")
        destino = db.query(Maquina).filter(Maquina.id == reasignar_a).first()
        if not destino:
            raise HTTPException(status_code=400, detail="La máquina destino no existe")
        if not destino.activa:
            raise HTTPException(status_code=400,
                                detail=f"{destino.nombre} está dada de baja")
        # MISMO TIPO: los productos guardan una IMPRESORA. Mandarlos a una
        # troqueladora deja un dato que no significa nada y que nadie va a
        # mirar hasta que alguien imprima una orden con la máquina equivocada.
        if destino.tipo != m.tipo:
            raise HTTPException(
                status_code=400,
                detail=f"{destino.nombre} es de {destino.tipo} y {m.nombre} es de {m.tipo}")
        # Mueve también los borrados (por si se recuperan), pero informa los que se ven.
        _productos_de(db, maquina_id).update(
            {ClienteProducto.maquina_impresora_id: reasignar_a},
            synchronize_session=False)
        reasignados = productos

    # Con historia de producción NO se borra: se da de baja.
    if pases > 0:
        m.activa = False
        auditoria.registrar(
            db, admin, "dar_de_baja", "maquina", m.id,
            f"Dio de baja la máquina {m.codigo} ({m.nombre})",
            datos={"codigo": m.codigo, "nombre": m.nombre, "tipo": m.tipo,
                   "pases": pases, "productos_reasignados": reasignados,
                   "reasignados_a": reasignar_a})
        db.commit()
        logger.info("Admin %s dio de baja la máquina '%s' (id=%s): tiene %s pases",
                    admin["email"], m.nombre, maquina_id, pases)
        return {"ok": True, "dada_de_baja": True, "pases": pases,
                "productos_reasignados": reasignados}

    auditoria.registrar(
        db, admin, "eliminar", "maquina", m.id,
        f"Eliminó máquina {m.codigo} ({m.nombre})",
        datos={"codigo": m.codigo, "nombre": m.nombre, "tipo": m.tipo,
               "productos_reasignados": reasignados, "reasignados_a": reasignar_a})
    db.delete(m)
    db.commit()
    logger.info("Admin %s eliminó máquina '%s' (id=%s)", admin["email"], m.nombre, maquina_id)
    return {"ok": True, "eliminada": True, "productos_reasignados": reasignados}


# ─── Auditoría ────────────────────────────────────────────────────────────────

@router.get("/auditoria", summary="Listar registros de auditoría")
def listar_auditoria(
    admin: dict = Depends(verify_admin),
    db: Session = Depends(get_db),
    entidad: Optional[str] = Query(None, description="Filtrar por entidad"),
    entidad_id: Optional[int] = Query(None, description="Filtrar por ID de entidad"),
    user_id: Optional[int] = Query(None, description="Filtrar por usuario"),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
):
    query = db.query(AuditLog)

    if entidad:
        query = query.filter(AuditLog.entidad == entidad)
    if entidad_id is not None:
        query = query.filter(AuditLog.entidad_id == entidad_id)
    if user_id is not None:
        query = query.filter(AuditLog.user_id == user_id)

    total = query.count()
    registros = (
        query
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )

    # Las entidades del <select> salen de la propia tabla: una lista hardcodeada
    # se desfasa apenas se audita algo nuevo (ya había pasado: ofrecía "user"
    # cuando el backend escribe "usuario", y ese filtro no devolvía nada).
    entidades = [
        e for (e,) in db.query(AuditLog.entidad).distinct().order_by(AuditLog.entidad).all() if e
    ]

    return {
        "data":        [r.to_dict() for r in registros],
        "entidades":   entidades,
        "total":       total,
        "page":        page,
        "per_page":    per_page,
        "total_pages": -(-total // per_page) if total else 0,
    }
