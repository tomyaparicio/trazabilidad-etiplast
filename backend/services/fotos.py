"""
Almacén de fotos de etiquetas — Etiplast ERP
=============================================
Las fotos de cada presentación (`cliente_productos`), y los PDF de la etiqueta
(el arte que manda el cliente o el diseñador), viven en Cloudflare R2, que
habla el mismo idioma que S3. La base guarda sólo la CLAVE del objeto; los bytes
nunca pasan por Postgres.

Cómo viaja una foto:
- Subida: navegador → proxy de Next → este backend → R2. El backend mira los
  bytes de verdad (no la extensión ni lo que dice el navegador) antes de
  guardar nada.
- Vista: el backend firma una URL temporal de R2 y el navegador la pide directo.
  El bucket es privado: sin esa firma no se ve nada, y la firma vence.

Las credenciales salen SÓLO de variables de entorno (`R2_*`). Si falta alguna,
`get_almacen()` devuelve None: la app arranca igual y los endpoints de fotos
avisan que no están configuradas, en vez de tumbar todo el ERP.
"""
import logging
import os
import uuid
from functools import lru_cache
from typing import Iterable, Optional, Protocol

log = logging.getLogger(__name__)

# El proxy de Next corre en Vercel, que corta cualquier pedido de más de 4,5 MB.
# El navegador achica la foto antes de mandarla (queda en ~0,5 MB); este tope es
# para lo que llegue sin achicar, y queda por debajo del de Vercel para que el
# que lo pase reciba nuestro mensaje y no un error genérico.
MAX_BYTES = 4 * 1024 * 1024

# Lo que dura la URL firmada de una foto. Alcanza para mirar la ficha un buen
# rato; al volver a abrirla se firma una nueva.
URL_VENCE_SEGUNDOS = 60 * 60

_EXTENSION = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "application/pdf": "pdf",
}

_VARIABLES = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET")


def detectar_tipo(datos: bytes) -> Optional[str]:
    """El tipo del archivo según sus primeros bytes, o None si no es
    JPG/PNG/WEBP/PDF.

    No se confía en el nombre ni en el Content-Type: un SVG (que puede traer
    scripts) o un Word renombrado a .jpg o .pdf pasaría. Los primeros bytes no
    mienten. El PDF se abre desde el dominio de R2, nunca desde el del ERP: lo
    que traiga adentro no puede tocar la sesión.
    """
    if datos.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if datos.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(datos) >= 12 and datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return "image/webp"
    if datos.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def nombre_del_tipo(tipo: str) -> str:
    """«un PDF» o «una foto», para los textos de la auditoría."""
    return "un PDF" if tipo == "application/pdf" else "una foto"


def clave_nueva(cliente_producto_id: int, tipo: str) -> str:
    """Dónde se guarda una foto nueva: carpeta por presentación + nombre único.

    El nombre es aleatorio a propósito: dos fotos nunca se pisan y la clave no
    deja adivinar las de otras presentaciones.
    """
    return f"presentaciones/{cliente_producto_id}/{uuid.uuid4().hex}.{_EXTENSION[tipo]}"


def clave_de_marca(cliente_id: int, tipo: str) -> str:
    """Dónde se guarda la foto de perfil de una marca. Nombre nuevo cada vez: así
    la anterior queda intacta hasta que la base ya apunta a la nueva."""
    return f"marcas/{cliente_id}/{uuid.uuid4().hex}.{_EXTENSION[tipo]}"


class Almacen(Protocol):
    """Lo que el ERP necesita de un almacén de fotos. En los tests se cambia por
    uno en memoria; en producción es R2."""

    def subir(self, clave: str, datos: bytes, tipo: str) -> None: ...
    def url_temporal(self, clave: str) -> str: ...
    def borrar(self, clave: str) -> None: ...


class AlmacenR2:
    """Cloudflare R2 a través de su API compatible con S3."""

    def __init__(self, account_id: str, access_key_id: str, secret_access_key: str, bucket: str):
        import boto3
        from botocore.config import Config

        self.bucket = bucket
        self._s3 = boto3.client(
            "s3",
            endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
            aws_access_key_id=access_key_id,
            aws_secret_access_key=secret_access_key,
            region_name="auto",
            config=Config(
                signature_version="s3v4",
                # boto3 ≥ 1.36 agrega checksums CRC por defecto; R2 pide
                # dejarlos sólo para cuando la operación los exige.
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
                connect_timeout=5,
                read_timeout=20,
                retries={"max_attempts": 3, "mode": "standard"},
            ),
        )

    def subir(self, clave: str, datos: bytes, tipo: str) -> None:
        self._s3.put_object(Bucket=self.bucket, Key=clave, Body=datos, ContentType=tipo)

    def url_temporal(self, clave: str) -> str:
        return self._s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": clave},
            ExpiresIn=URL_VENCE_SEGUNDOS,
        )

    def borrar(self, clave: str) -> None:
        self._s3.delete_object(Bucket=self.bucket, Key=clave)


@lru_cache(maxsize=1)
def _almacen_r2(account_id: str, access_key_id: str, secret_access_key: str, bucket: str) -> AlmacenR2:
    # Un solo cliente de boto3 por juego de credenciales: armarlo es caro y es
    # seguro compartirlo entre hilos.
    return AlmacenR2(account_id, access_key_id, secret_access_key, bucket)


def get_almacen() -> Optional[Almacen]:
    """Dependencia de FastAPI: el almacén configurado, o None si faltan variables."""
    valores = [(os.getenv(v) or "").strip() for v in _VARIABLES]
    if not all(valores):
        return None
    try:
        return _almacen_r2(*valores)
    except Exception:  # noqa: BLE001 — el listado de clientes también pasa por acá
        # Una foto que no se ve es un detalle; que no abra Clientes, no.
        log.exception("No se pudo armar el almacén de fotos; se sigue sin fotos")
        return None


def url_de(almacen: Optional[Almacen], clave: Optional[str]) -> Optional[str]:
    """La URL firmada de una foto, o None si no hay foto (o no hay R2): la
    pantalla muestra las iniciales y sigue andando."""
    return almacen.url_temporal(clave) if almacen and clave else None


def borrar_sin_fallar(almacen: Optional[Almacen], claves: Iterable[str]) -> None:
    """Borra objetos de R2 sin dejar que un fallo de R2 deshaga lo de la base.

    Se usa DESPUÉS del commit: la fila ya no existe, así que la foto ya no se ve
    en el ERP. Si R2 no responde queda un archivo huérfano en el bucket —que no
    se ve ni se cobra casi nada— y se anota en el log para limpiarlo a mano.
    """
    if almacen is None:
        return
    for clave in claves:
        try:
            almacen.borrar(clave)
        except Exception:  # noqa: BLE001 — ya está borrada en la base; sólo avisar
            log.warning("No se pudo borrar %s de R2; queda huérfana en el bucket", clave, exc_info=True)
