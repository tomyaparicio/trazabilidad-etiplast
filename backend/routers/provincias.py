"""Router de provincias — Etiplast ERP
=======================================
Catálogo de provincias administrado desde el sistema (RNF-06).

Cualquiera con sesión puede listarlas (las usan los formularios). Crear, renombrar
y borrar exige lo mismo que los demás catálogos (rubros, envases, máquinas): admin.

Siguen creándose solas al guardar una razón social o un cliente con una provincia
que no existe (`_aplicar_datos_empresa`, `_get_or_create_provincia`): acá se
administra lo que ya hay, no se reemplaza ese camino.
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from core.database import get_db
from core.security import verify_admin, verify_token
from models import ClienteUbicacion, Provincia, RazonSocial
from services import auditoria

router = APIRouter(prefix="/api", tags=["provincias"])


class ProvinciaIn(BaseModel):
    nombre: str = Field(..., max_length=100)


def _usos(db: Session, provincia_id: int) -> int:
    """Cuántas razones sociales y ubicaciones de cliente la usan."""
    rs = db.query(func.count(RazonSocial.id)).filter(RazonSocial.provincia_id == provincia_id).scalar()
    ub = db.query(func.count(ClienteUbicacion.id)).filter(ClienteUbicacion.provincia_id == provincia_id).scalar()
    return (rs or 0) + (ub or 0)


def _dict(p: Provincia, usos: int) -> dict:
    return {"id": p.id, "nombre": p.nombre, "cantidad_usos": usos}


def _nombre_valido(db: Session, data: ProvinciaIn, excluir_id=None) -> str:
    nombre = " ".join((data.nombre or "").split())
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre es requerido")
    q = db.query(Provincia).filter(func.lower(Provincia.nombre) == nombre.lower())
    if excluir_id is not None:
        q = q.filter(Provincia.id != excluir_id)
    if q.first():
        raise HTTPException(status_code=409, detail="Ya existe una provincia con ese nombre")
    return nombre


@router.get("/provincias", summary="Listar provincias")
def listar_provincias(_user: dict = Depends(verify_token), db: Session = Depends(get_db)):
    rs = dict(db.query(RazonSocial.provincia_id, func.count(RazonSocial.id))
              .filter(RazonSocial.provincia_id.isnot(None)).group_by(RazonSocial.provincia_id).all())
    ub = dict(db.query(ClienteUbicacion.provincia_id, func.count(ClienteUbicacion.id))
              .filter(ClienteUbicacion.provincia_id.isnot(None)).group_by(ClienteUbicacion.provincia_id).all())
    return [
        _dict(p, rs.get(p.id, 0) + ub.get(p.id, 0))
        for p in db.query(Provincia).order_by(Provincia.nombre).all()
    ]


@router.post("/provincias", status_code=201, summary="Crear provincia")
def crear_provincia(data: ProvinciaIn, admin: dict = Depends(verify_admin), db: Session = Depends(get_db)):
    nombre = _nombre_valido(db, data)
    prov = Provincia(nombre=nombre)
    db.add(prov)
    db.flush()
    auditoria.registrar(db, admin, "crear", "provincia", prov.id, f"Creó provincia {nombre}")
    db.commit()
    return _dict(prov, 0)


@router.put("/provincias/{provincia_id}", summary="Renombrar provincia")
def renombrar_provincia(provincia_id: int, data: ProvinciaIn,
                        admin: dict = Depends(verify_admin), db: Session = Depends(get_db)):
    prov = db.query(Provincia).filter(Provincia.id == provincia_id).first()
    if not prov:
        raise HTTPException(status_code=404, detail="Provincia no encontrada")
    nombre = _nombre_valido(db, data, excluir_id=provincia_id)
    antes = prov.nombre
    prov.nombre = nombre
    auditoria.registrar(db, admin, "actualizar", "provincia", prov.id,
                        f"Renombró provincia {antes} → {nombre}", datos={"antes": antes, "despues": nombre})
    db.commit()
    return _dict(prov, _usos(db, prov.id))


@router.delete("/provincias/{provincia_id}", summary="Eliminar provincia (si no está en uso)")
def eliminar_provincia(provincia_id: int, admin: dict = Depends(verify_admin), db: Session = Depends(get_db)):
    prov = db.query(Provincia).filter(Provincia.id == provincia_id).first()
    if not prov:
        raise HTTPException(status_code=404, detail="Provincia no encontrada")
    usos = _usos(db, provincia_id)
    if usos:
        raise HTTPException(
            status_code=409,
            detail=f"La provincia está en uso ({usos} registro(s)). Cambiala en esos registros antes de borrarla.",
        )
    auditoria.registrar(db, admin, "eliminar", "provincia", prov.id,
                        f"Eliminó provincia {prov.nombre}", datos={"nombre": prov.nombre})
    db.delete(prov)
    db.commit()
    return {"ok": True}
