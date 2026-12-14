"""Integración: un administrador le pone una contraseña nueva a un usuario.

POR QUÉ EXISTE ESTO. Las contraseñas se guardan como hash bcrypt: no se pueden
leer ni recuperar, ni siquiera desde la base. Cuando alguien se olvidaba la suya
no había forma de destrabarlo: editar un usuario no tocaba la contraseña y no
existía ningún reset. Ahora el admin le pone una nueva, el usuario entra con
esa, y la vieja deja de servir.

LO QUE NO PUEDE PASAR: que la contraseña quede en texto plano (en la base, en la
respuesta o en la auditoría), ni que lo haga alguien que no es admin.
"""
import bcrypt
import pytest

from models import AuditLog, User

EMAIL = "pytest-password@test.local"
OTRO_EMAIL = "pytest-password-otro@test.local"
VIEJA = "vieja-123"
NUEVA = "nueva-456"


def _crear_usuario(db_session, email, password):
    db_session.query(User).filter(User.email == email).delete()
    db_session.commit()
    u = User(
        email=email, role="user", is_active=True, nombre="Pytest", apellido="Password",
        hashed_password=bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode(),
    )
    db_session.add(u)
    db_session.commit()
    db_session.refresh(u)
    return u.id


@pytest.fixture()
def usuario(db_session):
    uid = _crear_usuario(db_session, EMAIL, VIEJA)
    try:
        yield uid
    finally:
        db_session.query(User).filter(User.email == EMAIL).delete()
        db_session.commit()


@pytest.fixture()
def otro_usuario(db_session):
    """Un segundo usuario, con su propia contraseña, para probar que un cambio
    no se filtra de uno a otro."""
    uid = _crear_usuario(db_session, OTRO_EMAIL, VIEJA)
    try:
        yield uid
    finally:
        db_session.query(User).filter(User.email == OTRO_EMAIL).delete()
        db_session.commit()


@pytest.fixture()
def api_no_admin(api):
    """El mismo cliente HTTP, autenticado como alguien que NO es admin.

    Se pisa sólo `verify_token`: `verify_admin` depende de él y tiene que ser el
    que rechace, igual que en producción.
    """
    from main import app
    from core.security import verify_admin, verify_token

    app.dependency_overrides[verify_token] = lambda: {"email": "pytest-user@test.local", "role": "user", "id": None}
    app.dependency_overrides.pop(verify_admin, None)
    yield api


def _login(api, password, email=EMAIL):
    return api.post("/auth/login", json={"email": email, "password": password})


# ── Lo que vino a resolver ────────────────────────────────────────────────────

def test_el_admin_le_pone_una_contrasena_nueva_y_entra_con_esa(api, usuario):
    assert _login(api, VIEJA).status_code == 200

    r = api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": NUEVA})
    assert r.status_code == 200, r.text

    assert _login(api, NUEVA).status_code == 200
    assert _login(api, VIEJA).status_code == 401, "la vieja tiene que dejar de servir"


# ── La contraseña nunca queda a la vista ──────────────────────────────────────

def test_se_guarda_como_hash_bcrypt_no_en_texto(api, db_session, usuario):
    assert api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": NUEVA}).status_code == 200
    db_session.expire_all()
    guardado = db_session.query(User).filter(User.id == usuario).one().hashed_password
    assert guardado != NUEVA
    assert guardado.startswith("$2")
    assert bcrypt.checkpw(NUEVA.encode(), guardado.encode())


def test_la_respuesta_no_trae_la_contrasena_ni_el_hash(api, usuario):
    r = api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": NUEVA})
    assert r.status_code == 200, r.text
    assert NUEVA not in r.text
    assert "hashed_password" not in r.json()
    assert r.json()["email"] == EMAIL


def test_queda_en_la_auditoria_sin_la_contrasena(api, db_session, usuario):
    """Se tiene que poder saber quién le cambió la clave a quién y cuándo,
    pero la clave misma no se anota en ningún lado."""
    assert api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": NUEVA}).status_code == 200
    db_session.expire_all()
    log = (db_session.query(AuditLog)
           .filter(AuditLog.entidad == "usuario", AuditLog.entidad_id == usuario)
           .order_by(AuditLog.id.desc()).first())
    assert log is not None
    assert EMAIL in (log.descripcion or "")
    assert NUEVA not in (log.descripcion or "")
    assert NUEVA not in str(log.datos or "")


# ── Lo que se rechaza ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("password", ["", "12345", "     "])
def test_rechaza_una_contrasena_corta_o_vacia(api, usuario, password):
    """La misma regla que al crear el usuario: al menos 6 caracteres."""
    r = api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": password})
    assert r.status_code == 400, r.text
    assert _login(api, VIEJA).status_code == 200, "si se rechaza, la vieja sigue sirviendo"


def test_solo_lo_hace_un_admin(api_no_admin, usuario):
    r = api_no_admin.put(f"/api/admin/usuarios/{usuario}/password", json={"password": NUEVA})
    assert r.status_code == 403, r.text


def test_usuario_inexistente_da_404(api):
    r = api.put("/api/admin/usuarios/999999999/password", json={"password": NUEVA})
    assert r.status_code == 404, r.text


# ── Que no se filtre de un usuario a otro ─────────────────────────────────────

def test_cambiarle_a_uno_no_toca_a_otro(api, usuario, otro_usuario):
    """El caso que da miedo: cambiar una contraseña por id equivocado, o que el
    cambio pise la de todos. Al otro no le cambia nada."""
    assert api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": NUEVA}).status_code == 200
    # El otro sigue entrando con LA SUYA, y no con la nueva del primero.
    assert _login(api, VIEJA, email=OTRO_EMAIL).status_code == 200
    assert _login(api, NUEVA, email=OTRO_EMAIL).status_code == 401


def test_una_contrasena_larga_se_acepta(api, usuario):
    """bcrypt trunca a 72 bytes; una contraseña larga no tiene que romper nada,
    sólo entrar."""
    larga = "A" * 60 + "-fin-9"
    assert api.put(f"/api/admin/usuarios/{usuario}/password", json={"password": larga}).status_code == 200
    assert _login(api, larga).status_code == 200
