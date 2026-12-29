"""Borrar sin perder: marca la fila como borrada, y con ella lo que arrastra."""
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from models import Cliente, ClienteProducto, Cobranza, OrdenTrabajo, Remito
from models.borrado import CON_BORRADOS

# Lo que se va junto con cada cosa. Lo demás que la nombra (facturas,
# presupuestos, stock) queda visible y sigue diciendo de quién era.
ARRASTRA = {
    Cliente: (ClienteProducto, OrdenTrabajo, Remito, Cobranza),
}


def borrar(db: Session, objeto, user: Optional[dict]) -> None:
    """Oculta `objeto` y lo que arrastra. No hace commit.

    `now()` de Postgres es la hora en que empezó la transacción: todo lo que se
    borró junto queda con la misma marca, que es lo que permite recuperarlo junto
    sin traer de vuelta lo que ya estaba borrado de antes.
    """
    marca = {"borrado_en": func.now(), "borrado_por": (user or {}).get("id")}
    for modelo in ARRASTRA.get(type(objeto), ()):
        db.query(modelo).filter(
            modelo.cliente_id == objeto.id, modelo.borrado_en.is_(None),
        ).update(marca, synchronize_session=False)
    for campo, valor in marca.items():
        setattr(objeto, campo, valor)


def existe(db: Session, modelo, id_: Optional[int], actual: Optional[int] = None) -> bool:
    """¿Se puede apuntar a esta fila? Lo borrado no se elige, salvo que ya estuviera
    elegido: si no, no se podría cobrar la factura de un cliente que se borró."""
    if id_ is None or id_ == actual:
        return True
    return db.query(modelo.id).filter(modelo.id == id_).first() is not None


def liberar_numero(db: Session, modelo, numero: str) -> None:
    """Si el número lo tiene una fila BORRADA, se lo corre para poder usarlo.

    Pasa con las facturas, que llevan el número escrito a mano: se carga una mal,
    se borra y se vuelve a cargar con el mismo número. La columna es UNIQUE.
    """
    vieja = (
        db.query(modelo).execution_options(**CON_BORRADOS)
        .filter(modelo.numero == numero, modelo.borrado_en.isnot(None))
        .first()
    )
    if vieja:
        cola = f"~{vieja.id}"
        vieja.numero = numero[:modelo.numero.type.length - len(cola)] + cola
        db.flush()   # ya: el ORM insertaría la nueva antes de correr la vieja
