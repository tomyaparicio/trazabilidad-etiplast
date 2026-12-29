"""El Swagger (/docs) tiene que poder mandar la sesión.

Antes la sesión se declaraba como un parámetro de cabecera llamado
«authorization». OpenAPI manda IGNORAR un parámetro con ese nombre, así que
Swagger mostraba el campo pero no lo enviaba: todo respondía «Token requerido».
Lo correcto es declararla como esquema de seguridad (botón «Authorize»).
"""
import re

import pytest

# Lo único que se puede llamar sin haber entrado.
PUBLICAS = {("get", "/health"), ("post", "/auth/login")}


@pytest.fixture(scope="module")
def openapi(client):
    return client.get("/openapi.json").json()


def _operaciones(openapi):
    for ruta, metodos in openapi["paths"].items():
        for metodo, operacion in metodos.items():
            yield (metodo, ruta), operacion


def test_declara_la_sesion_como_token_bearer(openapi):
    esquemas = openapi["components"].get("securitySchemes", {})
    assert [(e["type"], e["scheme"]) for e in esquemas.values()] == [("http", "bearer")]
    # OpenAPI no admite tildes ni espacios en el nombre del esquema.
    assert all(re.fullmatch(r"[a-zA-Z0-9._-]+", nombre) for nombre in esquemas)


def test_todo_lo_protegido_pide_la_sesion_y_lo_publico_no(openapi):
    sin_sesion = {clave for clave, op in _operaciones(openapi) if not op.get("security")}
    assert sin_sesion == PUBLICAS


def test_no_queda_el_campo_que_swagger_ignora(openapi):
    con_campo = [
        clave for clave, op in _operaciones(openapi)
        if any(p["name"].lower() == "authorization" for p in op.get("parameters", []))
    ]
    assert con_campo == []


@pytest.mark.parametrize("cabeceras, detalle", [
    ({}, "Token requerido"),
    ({"Authorization": "Basic abc"}, "Token inválido"),
    ({"Authorization": "Bearer"}, "Token inválido"),
    ({"Authorization": "Bearer token-falso"}, "Token inválido o expirado"),
])
def test_los_rechazos_siguen_iguales(client, cabeceras, detalle):
    """Documentar la sesión no cambia cómo se valida."""
    r = client.get("/auth/me", headers=cabeceras)
    assert (r.status_code, r.json()["detail"]) == (401, detalle)
