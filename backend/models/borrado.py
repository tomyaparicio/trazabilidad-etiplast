"""Borrado lógico: lo que se borra se oculta, no se pierde.

Las tablas de negocio (`BorradoLogico`) llevan `borrado_en`. Borrar es ponerle
fecha (ver `services/borrado.py`); la fila queda en la base con todo lo suyo.

El filtro vive ACÁ y en un solo lugar: toda consulta del ORM lo recibe sola. Si
cada router tuviera que acordarse de filtrar, el primero que se olvide muestra
órdenes borradas en un listado o las suma en un reporte.

Lo que apunta a algo borrado lo sigue nombrando: una factura dice de qué cliente
era y una orden qué presentación llevaba, aunque ya no figuren en sus listados.
Por eso las relaciones cargan sin el filtro, y las que pueden apuntar a algo
borrado usan `selectinload`: en un `joinedload` el filtro entra en el JOIN y el
nombre desaparece. Las colecciones (las presentaciones de un cliente) sí lo
esconden: lo dice el `primaryjoin` de cada una.
"""
from sqlalchemy import Column, DateTime, ForeignKey, Integer, event
from sqlalchemy.orm import LoaderCriteriaOption, Session, declared_attr, with_loader_criteria

# Para las pocas consultas que tienen que ver también lo borrado (la numeración):
#   db.query(X).execution_options(**CON_BORRADOS)
CON_BORRADOS = {"incluir_borrados": True}


class BorradoLogico:
    borrado_en = Column(DateTime(timezone=True), nullable=True)

    @declared_attr
    def borrado_por(cls):
        return Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


@event.listens_for(Session, "do_orm_execute")
def _ocultar_borrados(estado):
    if not estado.is_select or estado.is_column_load:
        return
    if estado.is_relationship_load:
        # El segundo SELECT de un `selectinload` hereda las opciones del primero,
        # filtro incluido, y SQLAlchemy no ofrece cómo sacarlo: se lo saca acá.
        sin_filtro = estado.statement._clone()
        sin_filtro._with_options = tuple(
            o for o in sin_filtro._with_options if not isinstance(o, LoaderCriteriaOption))
        estado.statement = sin_filtro
    elif not estado.execution_options.get("incluir_borrados", False):
        estado.statement = estado.statement.options(
            with_loader_criteria(
                BorradoLogico,
                lambda cls: cls.borrado_en.is_(None),
                include_aliases=True,
                propagate_to_loaders=False,   # tampoco a los que se cargan recién al leerlos
            )
        )
