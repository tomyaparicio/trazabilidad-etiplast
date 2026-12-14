"""Integración: el límite de 72 bytes de bcrypt no puede romper el servidor.

POR QUÉ EXISTE ESTO. bcrypt sólo usa los primeros 72 bytes de la contraseña, y
desde bcrypt 5 ya no los recorta en silencio: tira `ValueError`. Sin control, una
contraseña larga daba error 500 al crear el usuario, al cambiársela y al entrar.

Ojo: son 72 BYTES, no 72 letras. Una «ñ» o una vocal con tilde ocupan 2.

LO QUE TIENE QUE PASAR: el alta y el cambio la rechazan con un mensaje claro
(400), y el login con una contraseña larga es simplemente «credenciales
incorrectas» (401), nunca un 500.
"""
import bcrypt
import pytest

from models import User

EMAIL = "pytest-password-limite@test.local"
EMAIL_ALTA = "pytest-password-limite-alta@test.local"
VIEJA = "vieja-123"

LARGA = "A" * 73                 # 73 bytes: uno de más
JUSTA = "A" * 72                 # 72 bytes: el máximo que entra
CON_TILDES = "ñ" * 37            # 37 letras pero 74 bytes


@pytest.fixture()
def usuario(db_session):
    db_session.query(User).filter(User.email == EMAIL).delete()
    db_session.commit()
    u = User(
        email=EMAIL, role="user", is_active=True, nombre="Pytest", apellido="Limite",
        hashed_password=bcrypt.hashpw(VIEJA.encode(), bcrypt.gensalt()).decode(),
    )
    db_session.add(u)
    db_session.commit()
    db_session.refresh(u)
    try:
        yield u.id
    finally:
        db_session.query(User).filter(User.email == EMAIL).delete()
        db_session.commit()


@pytest.fixture()
def sin_alta_previa(db_session):
    db_session.query(User).filter(User.email == EMAIL_ALTA).delete()
    db_session.commit()
    try:
        yield
    finally:
        db_session.query(User).filter(User.email == EMAIL_ALTA).delete()
        db_session.commit()


def _login(api, password, email=EMAIL):
    return api.post("/auth/login", json={"email": email, "password": password})


# ── Cambiar la contraseña ─────────────────────────────────────────────────────

@pytest.mark.parametrize("password", [LARGA, CON_TILDES])
def test_cambiar_rechaza_mas_de_72_bytes_sin_romper(api, usuario, password):
    r = api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": password})
    assert r.status_code == 400, r.text
    assert "72" in r.json()["detail"]
    assert _login(api, VIEJA).status_code == 200, "si se rechaza, la vieja sigue sirviendo"


def test_cambiar_acepta_justo_72_bytes(api, usuario):
    r = api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": JUSTA})
    assert r.status_code == 200, r.text
    assert _login(api, JUSTA).status_code == 200


# ── Crear el usuario ──────────────────────────────────────────────────────────

def test_crear_rechaza_mas_de_72_bytes_sin_romper(api, db_session, sin_alta_previa):
    r = api.post("/api/admin/usuarios", json={"email": EMAIL_ALTA, "password": LARGA})
    assert r.status_code == 400, r.text
    assert "72" in r.json()["detail"]
    assert db_session.query(User).filter(User.email == EMAIL_ALTA).first() is None


# ── Entrar ────────────────────────────────────────────────────────────────────

def test_login_con_contrasena_larga_es_401_no_500(api, usuario):
    assert _login(api, LARGA).status_code == 401
