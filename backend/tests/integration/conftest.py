"""Fixtures para tests de INTEGRACIÓN contra un Postgres de test real.

Requiere el contenedor `etiplast-test-pg` (puerto 5459) con el esquema migrado:

    docker run -d --name etiplast-test-pg -e POSTGRES_PASSWORD=test \\
      -e POSTGRES_USER=test -e POSTGRES_DB=etiplast_test -p 5459:5432 postgres:16-alpine
    DATABASE_URL="postgresql://test:test@localhost:5459/etiplast_test" python migrations/migrate.py

Si el Postgres de test no está disponible, estos tests se SALTAN (no fallan),
así la suite unitaria sigue corriendo sin Docker.
"""
import os

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

TEST_PG_URL = os.getenv(
    "TEST_DATABASE_URL",
    "postgresql+psycopg2://test:test@localhost:5459/etiplast_test",
)

_engine = create_engine(TEST_PG_URL, pool_pre_ping=True)
_Session = sessionmaker(bind=_engine, autocommit=False, autoflush=False)


def _reachable() -> bool:
    try:
        with _engine.connect() as c:
            c.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


@pytest.fixture(scope="session")
def _pg():
    if not _reachable():
        pytest.skip("Postgres de test (:5459) no disponible — levantá el contenedor")
    return _engine


@pytest.fixture()
def db_session(_pg):
    s = _Session()
    try:
        yield s
    finally:
        s.close()


@pytest.fixture()
def admin(db_session):
    """Siembra (o reutiliza) un usuario admin real en el test DB."""
    from models import User
    email = "pytest-admin@test.local"
    u = db_session.query(User).filter(User.email == email).first()
    if not u:
        u = User(
            email=email, hashed_password="x-not-used-in-tests",
            role="admin", is_active=True, nombre="Pytest", apellido="Admin",
        )
        db_session.add(u)
        db_session.commit()
        db_session.refresh(u)
    return {"email": u.email, "role": "admin", "id": u.id}


@pytest.fixture()
def api(admin):
    """TestClient con get_db → test DB y auth overrideada al admin sembrado."""
    from fastapi.testclient import TestClient
    from main import app
    from core.database import get_db
    from core.security import verify_token, verify_admin

    def _get_db():
        s = _Session()
        try:
            yield s
        finally:
            s.close()

    # El rate limit (120/min) es una defensa de producción, no del test: la suite
    # hace muchas más peticiones que eso y, al recibir 429, los teardown dejaban
    # clientes sin borrar que rompían la corrida siguiente.
    from core.middleware import limiter
    limiter.enabled = False

    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[verify_token] = lambda: admin
    app.dependency_overrides[verify_admin] = lambda: admin
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def _catalogo_sin_maquinas_de_extrusion_ni_troquelado(request, _pg):
    """RF-07/RF-09: el escaneo pide máquina en las tres etapas, pero SÓLO si el
    catálogo tiene alguna activa de ese tipo. La base de test trae las reales,
    así que los tests viejos —que escanean sin máquina— las dan de baja por la
    duración del test y las restauran después. Para probar la regla de verdad,
    marcar el test con `@pytest.mark.maquinas_catalogo`."""
    if request.node.get_closest_marker("maquinas_catalogo"):
        yield
        return
    with _Session() as s:
        ids = [r[0] for r in s.execute(text(
            "UPDATE maquinas SET activa = false "
            "WHERE activa AND tipo IN ('extrusion', 'troquelado') RETURNING id"
        )).fetchall()]
        s.commit()
    try:
        yield
    finally:
        if ids:
            with _Session() as s:
                s.execute(text("UPDATE maquinas SET activa = true WHERE id = ANY(:ids)"), {"ids": ids})
                s.commit()


@pytest.fixture()
def hechas():
    """`hechas(orden_id, "extrusion", ...)`: da etapas por registradas con la
    `fecha_<etapa>` de la ficha, que es como llegan las órdenes que ya estaban
    en producción antes del escaneo (CU-03: cuenta como «hecha»)."""
    from datetime import date

    def _hechas(orden_id, *etapas):
        with _Session() as s:
            for e in etapas:
                s.execute(
                    text(f"UPDATE ordenes_trabajo SET fecha_{e} = :d WHERE id = :i"),
                    {"d": date.today(), "i": orden_id},
                )
            s.commit()

    return _hechas
