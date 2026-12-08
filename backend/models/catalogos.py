"""Catálogos: tablas de referencia que otras entidades apuntan por id."""

from sqlalchemy import (
    Boolean, Column, Date, DateTime, ForeignKey, Index,
    Integer, Numeric, String, Text, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from core.database import Base


# ──────────────────────────────────────────────────────────────────────────────
# Catálogos
# ──────────────────────────────────────────────────────────────────────────────

class Rubro(Base):
    """Catálogo de rubros/categorías de la industria."""
    __tablename__ = "rubros"

    id     = Column(Integer, primary_key=True, autoincrement=True)
    nombre = Column(String(100), unique=True, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relaciones
    clientes = relationship("Cliente", back_populates="rubro_obj")

    def __repr__(self):
        return f"<Rubro id={self.id} nombre={self.nombre!r}>"

class Envase(Base):
    """Catálogo de tipos de envase."""
    __tablename__ = "envases"

    id     = Column(Integer, primary_key=True, autoincrement=True)
    nombre = Column(String(200), unique=True, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    def __repr__(self):
        return f"<Envase id={self.id} nombre={self.nombre!r}>"

class Provincia(Base):
    """Catálogo de provincias (Argentina + internacional)."""
    __tablename__ = "provincias"

    id     = Column(Integer, primary_key=True, autoincrement=True)
    nombre = Column(String(100), unique=True, nullable=False, index=True)

    # Relaciones
    ubicaciones = relationship("ClienteUbicacion", back_populates="provincia_obj")

    def __repr__(self):
        return f"<Provincia id={self.id} nombre={self.nombre!r}>"



class Maquina(Base):
    """Catálogo de máquinas de producción (extrusión, troquelado, impresión)."""
    __tablename__ = "maquinas"

    id         = Column(Integer, primary_key=True, autoincrement=True)
    codigo     = Column(String(50), unique=True, nullable=False, index=True)
    nombre     = Column(String(200), nullable=False)
    tipo       = Column(String(50))   # 'extrusion' | 'troquelado' | 'impresion'
    activa     = Column(Boolean, default=True)
    # Cuántos espacios de color tiene la ORDEN DE TRABAJO EN PAPEL de esta
    # impresora. La empresa no tiene una hoja: tiene una por máquina, y no son
    # iguales — la de ReinaFlex trae ocho (1 a 8, dos filas de cuatro) y el
    # sistema imprimía seis para todas, así que un trabajo de siete u ocho
    # colores no entraba. Vive acá y no en el código de la ficha porque el
    # catálogo lo edita la empresa: si mañana cargan otra impresora, le ponen su
    # número y la hoja sale bien sin que nadie toque nada.
    # NULL = todavía no lo cargaron → la ficha usa su valor por defecto.
    ficha_colores = Column(Integer)
    # QUÉ HOJA imprime esta máquina. Distinto de `ficha_colores`, que sólo dice
    # cuántos renglones de color dejarle: acá cambia la ESTRUCTURA de la ficha,
    # porque el proceso no es el mismo.
    #
    #   'film'         → Venus y ReinaFlex. El film se EXTRUDE acá adentro, así
    #                    que el paso 1 pide ancho, color, espesor y los kilos de
    #                    cada bobina que sale de la extrusora.
    #   'autoadhesiva' → el material se COMPRA en bobina (OPP blanco, papel): no
    #                    hay nada que extrudar. El paso 1 pide qué material es y
    #                    de qué ancho vino, y el 3 pide el troquel en alto×largo
    #                    y hacia dónde se bobina.
    #
    # NULL = 'film', que es la hoja que el sistema imprimía para todas.
    ficha_tipo = Column(String(20))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    def to_dict(self) -> dict:
        return {
            "id":            self.id,
            "codigo":        self.codigo,
            "nombre":        self.nombre,
            "tipo":          self.tipo,
            "activa":        self.activa,
            "ficha_colores": self.ficha_colores,
            "ficha_tipo":    self.ficha_tipo,
        }


class Parametro(Base):
    """
    Un número de configuración que el administrador cambia sin tocar código.

    Hoy hay uno solo —`micronaje_por_defecto`, con qué micronaje ARRANCA una
    orden nueva— pero la tabla es clave → valor para que el próximo no pida
    otra migración. Qué claves existen, su nombre, unidad, límites y valor por
    defecto viven en `services/parametros.py`: la tabla guarda sólo lo que el
    admin cambió, y una clave sin fila vale su defecto.
    """
    __tablename__ = "parametros"

    clave      = Column(String(60), primary_key=True)
    valor      = Column(Numeric(12, 3), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
