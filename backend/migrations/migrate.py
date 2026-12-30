"""
Script de migraciones — Etiplast ERP
=====================================
Ejecutar desde la carpeta backend:

  python migrations/migrate.py           → base de datos LOCAL   (backend/.env)
  python migrations/migrate.py --stage   → base de datos STAGING (backend/.env.stage)
  python migrations/migrate.py --prod    → base de datos RAILWAY (backend/.env.prod)

Las migraciones son idempotentes (pueden correrse múltiples veces sin error).
"""
import os
import sys

# ── Cargar el .env correcto ANTES de importar database (que lee DATABASE_URL) ──
# Este script vive en backend/migrations/, pero los .env y los paquetes (core,
# models) están un nivel arriba: se resuelve contra el padre y se agrega la raíz
# del backend al path para que `from core...` funcione al correrlo directo.
_here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _here not in sys.path:
    sys.path.insert(0, _here)
_prod = "--prod" in sys.argv
_stage = "--stage" in sys.argv

if _prod and _stage:
    print("❌  Elegí UN solo entorno: --prod o --stage (o ninguno para LOCAL)")
    sys.exit(1)


def _cargar_entorno(fname: str, etiqueta: str, emoji: str) -> None:
    """Carga backend/<fname> o aborta si no existe (evita migrar a ciegas)."""
    _env_file = os.path.join(_here, fname)
    if not os.path.exists(_env_file):
        print(f"❌  No existe backend/{fname}")
        print(f"   Crealo con la DATABASE_URL de {etiqueta}:")
        print("   DATABASE_URL=postgresql://usuario:<pass>@<host>:<port>/<db>")
        sys.exit(1)
    from dotenv import load_dotenv
    load_dotenv(_env_file, override=True)
    print(f"{emoji}  Modo {etiqueta}")


if _prod:
    _cargar_entorno(".env.prod", "PRODUCCIÓN — Railway", "🚀")
elif _stage:
    _cargar_entorno(".env.stage", "STAGING", "🧪")
else:
    print("💻  Modo LOCAL (backend/.env)")

from sqlalchemy import text   # noqa: E402
from core.database import engine, Base  # noqa: E402
import models  # noqa: E402 — registra todos los modelos para create_all


# ──────────────────────────────────────────────────────────────────────────────
# Migraciones históricas (columnas legacy)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_LEGACY = [
    ("Agregar columna transporte a clientes",
     "ALTER TABLE clientes ADD COLUMN IF NOT EXISTS transporte TEXT"),

    ("Crear tabla users",
     """
     CREATE TABLE IF NOT EXISTS users (
         id SERIAL PRIMARY KEY,
         email VARCHAR(255) UNIQUE NOT NULL,
         hashed_password VARCHAR(255) NOT NULL,
         is_active BOOLEAN DEFAULT TRUE
     );
     CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);
     """),

    ("Agregar columna role a users",
     """
     ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'user';
     UPDATE users
     SET role = 'admin'
     WHERE id = (SELECT MIN(id) FROM users)
       AND (role IS NULL OR role = 'user');
     """),

    ("Agregar columnas nombre y apellido a users",
     """
     ALTER TABLE users ADD COLUMN IF NOT EXISTS nombre  VARCHAR(100);
     ALTER TABLE users ADD COLUMN IF NOT EXISTS apellido VARCHAR(100);
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Normalización de la tabla clientes (3FN)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_NORMALIZACION = [

    # 1. Catálogo de rubros
    ("Crear tabla rubros",
     """
     CREATE TABLE IF NOT EXISTS rubros (
         id         SERIAL PRIMARY KEY,
         nombre     VARCHAR(100) UNIQUE NOT NULL,
         created_at TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_rubros_nombre ON rubros (nombre);
     """),

    # 2. Catálogo de provincias
    ("Crear tabla provincias",
     """
     CREATE TABLE IF NOT EXISTS provincias (
         id     SERIAL PRIMARY KEY,
         nombre VARCHAR(100) UNIQUE NOT NULL
     );
     CREATE INDEX IF NOT EXISTS ix_provincias_nombre ON provincias (nombre);
     """),

    # 3. Poblar rubros desde datos existentes (solo si existe la columna legacy)
    ("Poblar rubros desde clientes",
     """
     DO $$
     BEGIN
         IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_name='clientes' AND column_name='rubro'
         ) THEN
             INSERT INTO rubros (nombre)
             SELECT DISTINCT TRIM(rubro)
             FROM clientes
             WHERE rubro IS NOT NULL AND TRIM(rubro) != ''
             ON CONFLICT (nombre) DO NOTHING;
         END IF;
     END $$;
     """),

    # 4. Poblar provincias desde datos existentes (solo si existe la columna legacy)
    ("Poblar provincias desde clientes",
     """
     DO $$
     BEGIN
         IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_name='clientes' AND column_name='provincia'
         ) THEN
             INSERT INTO provincias (nombre)
             SELECT DISTINCT TRIM(provincia)
             FROM clientes
             WHERE provincia IS NOT NULL AND TRIM(provincia) != ''
             ON CONFLICT (nombre) DO NOTHING;
         END IF;
     END $$;
     """),

    # 5. Agregar FK rubro_id y updated_at a clientes
    ("Agregar rubro_id y updated_at a clientes",
     """
     ALTER TABLE clientes
         ADD COLUMN IF NOT EXISTS rubro_id   INTEGER REFERENCES rubros(id) ON DELETE SET NULL,
         ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

     CREATE INDEX IF NOT EXISTS ix_clientes_rubro_id ON clientes (rubro_id);
     """),

    # 6. Poblar rubro_id desde la columna legacy rubro (solo si existe)
    ("Poblar rubro_id en clientes",
     """
     DO $$
     BEGIN
         IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_name='clientes' AND column_name='rubro'
         ) THEN
             UPDATE clientes c
             SET rubro_id = r.id
             FROM rubros r
             WHERE TRIM(c.rubro) = r.nombre
               AND c.rubro_id IS NULL;
         END IF;
     END $$;
     """),

    # 7. Tabla de ubicaciones (1:1)
    ("Crear tabla cliente_ubicaciones",
     """
     CREATE TABLE IF NOT EXISTS cliente_ubicaciones (
         id           SERIAL PRIMARY KEY,
         cliente_id   INTEGER NOT NULL UNIQUE REFERENCES clientes(id) ON DELETE CASCADE,
         domicilio    VARCHAR(300),
         localidad    VARCHAR(150),
         provincia_id INTEGER REFERENCES provincias(id) ON DELETE SET NULL,
         pais         VARCHAR(100) DEFAULT 'Argentina',
         transporte   VARCHAR(200)
     );
     CREATE INDEX IF NOT EXISTS ix_cliente_ubicaciones_cliente_id ON cliente_ubicaciones (cliente_id);
     CREATE INDEX IF NOT EXISTS ix_cliente_ubicaciones_provincia_id ON cliente_ubicaciones (provincia_id);
     """),

    # 8. Migrar datos de ubicación (solo si existe columna legacy provincia)
    ("Migrar ubicaciones desde clientes",
     """
     DO $$
     BEGIN
         IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_name='clientes' AND column_name='provincia'
         ) THEN
             INSERT INTO cliente_ubicaciones (cliente_id, domicilio, localidad, provincia_id, pais, transporte)
             SELECT
                 c.id,
                 c.domicilio,
                 c.localidad,
                 p.id,
                 COALESCE(NULLIF(TRIM(c.pais), ''), 'Argentina'),
                 c.transporte
             FROM clientes c
             LEFT JOIN provincias p ON TRIM(p.nombre) = TRIM(c.provincia)
             ON CONFLICT (cliente_id) DO NOTHING;
         END IF;
     END $$;
     """),

    # 9. Tabla de contactos (1:1, extensible a 1:N)
    ("Crear tabla cliente_contactos",
     """
     CREATE TABLE IF NOT EXISTS cliente_contactos (
         id            SERIAL PRIMARY KEY,
         cliente_id    INTEGER NOT NULL UNIQUE REFERENCES clientes(id) ON DELETE CASCADE,
         telefono      VARCHAR(100),
         observaciones TEXT
     );
     CREATE INDEX IF NOT EXISTS ix_cliente_contactos_cliente_id ON cliente_contactos (cliente_id);
     """),

    # 10. Migrar datos de contacto (solo si existe columna legacy telefono)
    ("Migrar contactos desde clientes",
     """
     DO $$
     BEGIN
         IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_name='clientes' AND column_name='telefono'
         ) THEN
             INSERT INTO cliente_contactos (cliente_id, telefono, observaciones)
             SELECT id, telefono, observaciones
             FROM clientes
             ON CONFLICT (cliente_id) DO NOTHING;
         END IF;
     END $$;
     """),

    # 11. Tabla de productos (1:N)
    ("Crear tabla cliente_productos",
     """
     CREATE TABLE IF NOT EXISTS cliente_productos (
         id               SERIAL PRIMARY KEY,
         cliente_id       INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
         nombre           VARCHAR(200),
         envase           VARCHAR(200),
         volumen_cantidad NUMERIC(12, 4),
         volumen_unidad   VARCHAR(50),
         lamina           VARCHAR(200),
         muestra          VARCHAR(200),
         alto             NUMERIC(10, 2),
         cilindro         NUMERIC(10, 2),
         cierre           NUMERIC(10, 2),
         created_at       TIMESTAMPTZ DEFAULT NOW(),
         updated_at       TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_cliente_productos_cliente_id ON cliente_productos (cliente_id);
     """),

    # 12. Migrar datos de producto (solo si existe columna legacy producto)
    ("Migrar productos desde clientes",
     """
     DO $$
     BEGIN
         IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_name='clientes' AND column_name='producto'
         ) THEN
             INSERT INTO cliente_productos
                 (cliente_id, nombre, envase, volumen_cantidad, volumen_unidad,
                  lamina, muestra, alto, cilindro, cierre)
             SELECT
                 id, producto, envase, volumen_cantidad, volumen_unidad,
                 lamina, muestra, alto, cilindro, cierre
             FROM clientes
             WHERE NOT EXISTS (
                 SELECT 1 FROM cliente_productos cp WHERE cp.cliente_id = clientes.id
             );
         END IF;
     END $$;
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Razones Sociales (entidad legal que agrupa marcas)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_RAZONES_SOCIALES = [

    ("Crear tabla razones_sociales",
     """
     CREATE TABLE IF NOT EXISTS razones_sociales (
         id           SERIAL PRIMARY KEY,
         razon_social VARCHAR(300) NOT NULL,
         cuit         VARCHAR(20),
         created_at   TIMESTAMPTZ DEFAULT NOW(),
         updated_at   TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_razones_sociales_razon_social ON razones_sociales (razon_social);
     """),

    ("Poblar razones_sociales desde clientes",
     """
     DO $$
     BEGIN
         IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_name='clientes' AND column_name='razon_social'
         ) THEN
             INSERT INTO razones_sociales (razon_social, cuit)
             SELECT DISTINCT TRIM(razon_social), TRIM(cuit)
             FROM clientes
             WHERE razon_social IS NOT NULL AND TRIM(razon_social) != ''
             ON CONFLICT DO NOTHING;
         END IF;
     END $$;
     """),

    ("Agregar razon_social_id a clientes",
     """
     ALTER TABLE clientes
         ADD COLUMN IF NOT EXISTS razon_social_id INTEGER REFERENCES razones_sociales(id) ON DELETE SET NULL;
     CREATE INDEX IF NOT EXISTS ix_clientes_razon_social_id ON clientes (razon_social_id);
     """),

    ("Vincular clientes existentes a su razon_social",
     """
     UPDATE clientes c
     SET razon_social_id = rs.id
     FROM razones_sociales rs
     WHERE TRIM(c.razon_social) = TRIM(rs.razon_social)
       AND c.razon_social_id IS NULL;
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Órdenes de Trabajo
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_ORDENES = [

    ("Crear tabla ordenes_trabajo",
     """
     CREATE TABLE IF NOT EXISTS ordenes_trabajo (
         id                      SERIAL PRIMARY KEY,
         numero                  VARCHAR(20) UNIQUE NOT NULL,
         cliente_id              INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
         cliente_producto_id     INTEGER REFERENCES cliente_productos(id) ON DELETE SET NULL,
         fecha                   DATE,
         estado                  VARCHAR(20) NOT NULL DEFAULT 'borrador',
         created_by              INTEGER REFERENCES users(id) ON DELETE SET NULL,

         extrusion_ancho         NUMERIC(10, 2),
         extrusion_color         VARCHAR(100),
         extrusion_trat          VARCHAR(100),
         extrusion_espesor       NUMERIC(10, 3),
         extrusion_cant_bob      INTEGER,
         extrusion_formulacion   VARCHAR(300),

         impresion_frente        TEXT,
         impresion_retroverso    TEXT,
         impresion_cilindro      NUMERIC(10, 2),
         impresion_colores       TEXT,

         troquelado_ancho        NUMERIC(10, 2),
         troquelado_alto         NUMERIC(10, 2),
         troquelado_envase       VARCHAR(200),

         cantidad                INTEGER,
         total_final             NUMERIC(14, 2),
         observaciones           TEXT,

         created_at              TIMESTAMPTZ DEFAULT NOW(),
         updated_at              TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_cliente_id ON ordenes_trabajo (cliente_id);
     CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_estado     ON ordenes_trabajo (estado);
     CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_numero     ON ordenes_trabajo (numero);
     """),

    ("Agregar impresion_observaciones a ordenes_trabajo",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS impresion_observaciones TEXT"),

    ("Crear tabla orden_extrusion_bobinas",
     """
     CREATE TABLE IF NOT EXISTS orden_extrusion_bobinas (
         id       SERIAL PRIMARY KEY,
         orden_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
         metros   NUMERIC(10, 2),
         kg_bob   NUMERIC(10, 3)
     );
     CREATE INDEX IF NOT EXISTS ix_orden_extrusion_bobinas_orden_id ON orden_extrusion_bobinas (orden_id);
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Split de marcas con "/" (marca1/marca2 → dos filas separadas)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_SPLIT_MARCAS = [

    ("Convertir índice único id_cliente a no-único",
     """
     DO $$
     BEGIN
         -- Dropear el índice único si existe (esquema legacy)
         IF EXISTS (
             SELECT 1 FROM pg_indexes
             WHERE tablename = 'clientes'
               AND indexname = 'ix_clientes_id_cliente'
         ) THEN
             DROP INDEX ix_clientes_id_cliente;
             CREATE INDEX ix_clientes_id_cliente ON clientes (id_cliente);
         END IF;
     END $$;
     """),

    ("Split marcas con '/' en clientes",
     """
     DO $$
     DECLARE
         r      RECORD;
         parts  TEXT[];
         i      INT;
         new_id INT;
     BEGIN
         FOR r IN SELECT * FROM clientes WHERE marca LIKE '%/%' LOOP
             parts := string_to_array(r.marca, '/');
             IF array_length(parts, 1) < 2 THEN CONTINUE; END IF;

             -- Actualizar fila original con la primera marca
             UPDATE clientes SET marca = TRIM(parts[1]) WHERE id = r.id;

             -- Insertar filas nuevas para las marcas restantes
             FOR i IN 2..array_length(parts, 1) LOOP
                 IF TRIM(parts[i]) = '' THEN CONTINUE; END IF;

                 INSERT INTO clientes (
                     id_cliente, marca, rubro, razon_social, cuit,
                     domicilio, localidad, provincia, pais, telefono,
                     producto, volumen_cantidad, volumen_unidad, lamina, muestra,
                     alto, cilindro, cierre, envase, observaciones, transporte,
                     rubro_id, razon_social_id, updated_at
                 )
                 SELECT
                     id_cliente, TRIM(parts[i]), rubro, razon_social, cuit,
                     domicilio, localidad, provincia, pais, telefono,
                     producto, volumen_cantidad, volumen_unidad, lamina, muestra,
                     alto, cilindro, cierre, envase, observaciones, transporte,
                     rubro_id, razon_social_id, NOW()
                 FROM clientes WHERE id = r.id
                 RETURNING id INTO new_id;

                 -- Copiar ubicacion
                 INSERT INTO cliente_ubicaciones
                     (cliente_id, domicilio, localidad, provincia_id, pais, transporte)
                 SELECT new_id, domicilio, localidad, provincia_id, pais, transporte
                 FROM   cliente_ubicaciones WHERE cliente_id = r.id
                 ON CONFLICT (cliente_id) DO NOTHING;

                 -- Copiar contacto
                 INSERT INTO cliente_contactos (cliente_id, telefono, observaciones)
                 SELECT new_id, telefono, observaciones
                 FROM   cliente_contactos WHERE cliente_id = r.id
                 ON CONFLICT (cliente_id) DO NOTHING;

                 -- Copiar productos
                 INSERT INTO cliente_productos (
                     cliente_id, nombre, envase, volumen_cantidad, volumen_unidad,
                     lamina, muestra, alto, cilindro, cierre
                 )
                 SELECT
                     new_id, nombre, envase, volumen_cantidad, volumen_unidad,
                     lamina, muestra, alto, cilindro, cierre
                 FROM cliente_productos WHERE cliente_id = r.id;

             END LOOP;
         END LOOP;
     END $$;
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Deduplicación de razones_sociales
# Agrupa por nombre (case-insensitive, trim) y conserva el ID más bajo.
# Antes de borrar, rescata el CUIT del grupo si el canónico no lo tiene.
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_DEDUP_RAZONES = [

    ("Rescatar CUIT en entrada canónica de razones_sociales",
     """
     UPDATE razones_sociales rs
     SET cuit = sub.best_cuit
     FROM (
         SELECT
             MIN(id)                                                    AS canonical_id,
             MIN(cuit) FILTER (WHERE cuit IS NOT NULL AND TRIM(cuit) != '') AS best_cuit
         FROM razones_sociales
         GROUP BY LOWER(TRIM(razon_social))
     ) sub
     WHERE rs.id = sub.canonical_id
       AND (rs.cuit IS NULL OR TRIM(rs.cuit) = '')
       AND sub.best_cuit IS NOT NULL;
     """),

    ("Revincular clientes al ID canónico de su razón social",
     """
     WITH dedup AS (
         SELECT id,
                MIN(id) OVER (PARTITION BY LOWER(TRIM(razon_social))) AS canonical_id
         FROM razones_sociales
     )
     UPDATE clientes
     SET razon_social_id = dedup.canonical_id
     FROM dedup
     WHERE clientes.razon_social_id = dedup.id
       AND dedup.id <> dedup.canonical_id;
     """),

    ("Eliminar razones_sociales duplicadas (conservar la de menor ID por nombre)",
     """
     DELETE FROM razones_sociales
     WHERE id NOT IN (
         SELECT MIN(id)
         FROM razones_sociales
         GROUP BY LOWER(TRIM(razon_social))
     );
     """),
]

MIGRATIONS_RESPONSABLE = [
    ("Agregar responsable_id a ordenes_trabajo",
     """
     ALTER TABLE ordenes_trabajo
     ADD COLUMN IF NOT EXISTS responsable_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# V2 — Nuevas funcionalidades industriales y logísticas
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_V2 = [

    # ── Clientes ──────────────────────────────────────────────────────────────

    ("V2: Agregar envase_codificado a cliente_productos",
     "ALTER TABLE cliente_productos ADD COLUMN IF NOT EXISTS envase_codificado VARCHAR(100)"),

    ("V2: Agregar latitud y longitud a cliente_ubicaciones",
     """
     ALTER TABLE cliente_ubicaciones
         ADD COLUMN IF NOT EXISTS latitud  NUMERIC(10, 6),
         ADD COLUMN IF NOT EXISTS longitud NUMERIC(10, 6);
     """),

    # ── Maquinas (catálogo) ───────────────────────────────────────────────────

    ("V2: Crear tabla maquinas",
     """
     CREATE TABLE IF NOT EXISTS maquinas (
         id         SERIAL PRIMARY KEY,
         codigo     VARCHAR(50) UNIQUE NOT NULL,
         nombre     VARCHAR(200) NOT NULL,
         tipo       VARCHAR(50),
         activa     BOOLEAN DEFAULT TRUE,
         created_at TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_maquinas_codigo ON maquinas (codigo);
     CREATE INDEX IF NOT EXISTS ix_maquinas_tipo   ON maquinas (tipo);
     """),

    # ── Órdenes de Trabajo ────────────────────────────────────────────────────

    ("V2: Agregar fechas de etapas a ordenes_trabajo",
     """
     ALTER TABLE ordenes_trabajo
         ADD COLUMN IF NOT EXISTS fecha_diseno     DATE,
         ADD COLUMN IF NOT EXISTS fecha_preprensa  DATE,
         ADD COLUMN IF NOT EXISTS fecha_extrusion  DATE,
         ADD COLUMN IF NOT EXISTS fecha_impresion  DATE,
         ADD COLUMN IF NOT EXISTS fecha_troquelado DATE,
         ADD COLUMN IF NOT EXISTS fecha_entrega    DATE;
     """),

    ("V2: Agregar máquinas a ordenes_trabajo",
     """
     ALTER TABLE ordenes_trabajo
         ADD COLUMN IF NOT EXISTS extrusion_maquina  VARCHAR(100),
         ADD COLUMN IF NOT EXISTS troquelado_maquina VARCHAR(100);
     """),

    ("V2: Agregar operadores a ordenes_trabajo",
     """
     ALTER TABLE ordenes_trabajo
         ADD COLUMN IF NOT EXISTS operador_extrusion  VARCHAR(150),
         ADD COLUMN IF NOT EXISTS operador_impresion  VARCHAR(150),
         ADD COLUMN IF NOT EXISTS operador_troquelado VARCHAR(150);
     """),

    ("V2: Agregar observaciones por proceso a ordenes_trabajo",
     """
     ALTER TABLE ordenes_trabajo
         ADD COLUMN IF NOT EXISTS extrusion_observaciones  TEXT,
         ADD COLUMN IF NOT EXISTS troquelado_observaciones TEXT,
         ADD COLUMN IF NOT EXISTS control_calidad          TEXT;
     """),

    # ── Transporte ────────────────────────────────────────────────────────────

    ("V2: Agregar domicilio y localidad de transporte a cliente_ubicaciones",
     """
     ALTER TABLE cliente_ubicaciones
         ADD COLUMN IF NOT EXISTS transporte_domicilio VARCHAR(300),
         ADD COLUMN IF NOT EXISTS transporte_localidad VARCHAR(150);
     """),

    ("V2: Agregar operador general a ordenes_trabajo",
     """
     ALTER TABLE ordenes_trabajo
         ADD COLUMN IF NOT EXISTS operador VARCHAR(150);
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Catálogo de Envases
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_ENVASES = [

    ("Crear tabla envases",
     """
     CREATE TABLE IF NOT EXISTS envases (
         id         SERIAL PRIMARY KEY,
         nombre     VARCHAR(200) UNIQUE NOT NULL,
         created_at TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_envases_nombre ON envases (nombre);
     """),

    ("Poblar envases desde cliente_productos",
     """
     INSERT INTO envases (nombre)
     SELECT DISTINCT TRIM(envase)
     FROM cliente_productos
     WHERE envase IS NOT NULL AND TRIM(envase) <> ''
     ON CONFLICT (nombre) DO NOTHING;
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Número de cliente en razones_sociales
# El número pertenece a la entidad legal, no a cada marca individualmente.
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_RS_NUMERO = [

    ("RS: Agregar columna numero a razones_sociales",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS numero INTEGER"),

    ("RS: Poblar numero desde id_cliente de clientes asociados",
     """
     UPDATE razones_sociales rs
     SET numero = sub.numero
     FROM (
         SELECT razon_social_id, MIN(id_cliente) AS numero
         FROM clientes
         WHERE razon_social_id IS NOT NULL AND id_cliente IS NOT NULL
         GROUP BY razon_social_id
     ) sub
     WHERE rs.id = sub.razon_social_id
       AND rs.numero IS NULL;
     """),

    ("RS: Índice en razones_sociales.numero",
     "CREATE INDEX IF NOT EXISTS ix_razones_sociales_numero ON razones_sociales (numero)"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Fuzzy Search — pg_trgm para búsqueda fonética/aproximada (agente de voz)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_FUZZY = [

    ("Fuzzy: Habilitar extensión pg_trgm",
     "CREATE EXTENSION IF NOT EXISTS pg_trgm"),

    ("Fuzzy: Índice trigrama en clientes.marca",
     """
     CREATE INDEX IF NOT EXISTS idx_clientes_marca_trgm
     ON clientes USING gin(lower(coalesce(marca, '')) gin_trgm_ops)
     """),

    ("Fuzzy: Índice trigrama en clientes.razon_social",
     """
     CREATE INDEX IF NOT EXISTS idx_clientes_razon_social_trgm
     ON clientes USING gin(lower(coalesce(razon_social, '')) gin_trgm_ops)
     """),
]

MIGRATIONS_MAQUINA_PRODUCTO = [

    ("Producto: Agregar maquina_impresora_id a cliente_productos",
     """
     ALTER TABLE cliente_productos
     ADD COLUMN IF NOT EXISTS maquina_impresora_id INTEGER
         REFERENCES maquinas(id) ON DELETE SET NULL
     """),

    ("Producto: Índice en maquina_impresora_id",
     "CREATE INDEX IF NOT EXISTS ix_cliente_productos_maquina_impresora_id ON cliente_productos (maquina_impresora_id)"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Expansión — Tablas transversales (auditoría y notificaciones)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_EXPANSION_BASE = [

    ("Expansión: Crear tabla audit_log",
     """
     CREATE TABLE IF NOT EXISTS audit_log (
         id          SERIAL PRIMARY KEY,
         user_id     INTEGER,
         user_email  VARCHAR(255),
         accion      VARCHAR(20),
         entidad     VARCHAR(50),
         entidad_id  INTEGER,
         descripcion VARCHAR(300),
         datos       JSONB,
         created_at  TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_audit_log_entidad_entidad_id ON audit_log (entidad, entidad_id);
     CREATE INDEX IF NOT EXISTS ix_audit_log_created_at         ON audit_log (created_at);
     CREATE INDEX IF NOT EXISTS ix_audit_log_user_id            ON audit_log (user_id);
     """),

    ("Expansión: Crear tabla notificaciones",
     """
     CREATE TABLE IF NOT EXISTS notificaciones (
         id         SERIAL PRIMARY KEY,
         user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
         tipo       VARCHAR(30),
         titulo     VARCHAR(200),
         mensaje    TEXT,
         link       VARCHAR(300),
         leida      BOOLEAN DEFAULT FALSE,
         created_at TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_notificaciones_user_id_leida ON notificaciones (user_id, leida);
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Expansión — Módulos (presupuestos, stock, remitos, planificación, calidad)
# Orden de FKs: remitos ANTES que stock_movimientos (remito_id).
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_EXPANSION_MODULOS = [

    ("Expansión: Crear tabla presupuestos",
     """
     CREATE TABLE IF NOT EXISTS presupuestos (
         id                   SERIAL PRIMARY KEY,
         numero               VARCHAR(20) UNIQUE,
         cliente_id           INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
         prospecto_nombre     VARCHAR(200),
         fecha                DATE,
         validez_dias         INTEGER DEFAULT 30,
         estado               VARCHAR(20) DEFAULT 'borrador',
         moneda               VARCHAR(10) DEFAULT 'ARS',
         condiciones_pago     VARCHAR(200),
         subtotal             NUMERIC(14, 2),
         descuento_porcentaje NUMERIC(5, 2) DEFAULT 0,
         iva_porcentaje       NUMERIC(5, 2) DEFAULT 21,
         total                NUMERIC(14, 2),
         observaciones        TEXT,
         orden_trabajo_id     INTEGER REFERENCES ordenes_trabajo(id) ON DELETE SET NULL,
         created_by           INTEGER REFERENCES users(id) ON DELETE SET NULL,
         created_at           TIMESTAMPTZ DEFAULT NOW(),
         updated_at           TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_presupuestos_numero     ON presupuestos (numero);
     CREATE INDEX IF NOT EXISTS ix_presupuestos_estado     ON presupuestos (estado);
     CREATE INDEX IF NOT EXISTS ix_presupuestos_cliente_id ON presupuestos (cliente_id);
     """),

    ("Expansión: Crear tabla presupuesto_items",
     """
     CREATE TABLE IF NOT EXISTS presupuesto_items (
         id                  SERIAL PRIMARY KEY,
         presupuesto_id      INTEGER NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE,
         cliente_producto_id INTEGER REFERENCES cliente_productos(id) ON DELETE SET NULL,
         descripcion         VARCHAR(300),
         cantidad            NUMERIC(12, 2),
         unidad              VARCHAR(20),
         precio_unitario     NUMERIC(14, 4),
         subtotal            NUMERIC(14, 2)
     );
     CREATE INDEX IF NOT EXISTS ix_presupuesto_items_presupuesto_id ON presupuesto_items (presupuesto_id);
     """),

    ("Expansión: Crear tabla stock_items",
     """
     CREATE TABLE IF NOT EXISTS stock_items (
         id                  SERIAL PRIMARY KEY,
         codigo              VARCHAR(50) UNIQUE,
         nombre              VARCHAR(200) NOT NULL,
         tipo                VARCHAR(30) NOT NULL,
         categoria           VARCHAR(100),
         unidad              VARCHAR(20) DEFAULT 'kg',
         stock_actual        NUMERIC(14, 3) DEFAULT 0,
         stock_minimo        NUMERIC(14, 3) DEFAULT 0,
         cliente_id          INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
         cliente_producto_id INTEGER REFERENCES cliente_productos(id) ON DELETE SET NULL,
         activo              BOOLEAN DEFAULT TRUE,
         created_at          TIMESTAMPTZ DEFAULT NOW(),
         updated_at          TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_stock_items_codigo     ON stock_items (codigo);
     CREATE INDEX IF NOT EXISTS ix_stock_items_tipo       ON stock_items (tipo);
     CREATE INDEX IF NOT EXISTS ix_stock_items_cliente_id ON stock_items (cliente_id);
     """),

    ("Expansión: Crear tabla remitos",
     """
     CREATE TABLE IF NOT EXISTS remitos (
         id                SERIAL PRIMARY KEY,
         numero            VARCHAR(20) UNIQUE,
         cliente_id        INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
         fecha             DATE,
         estado            VARCHAR(20) DEFAULT 'pendiente',
         transporte        VARCHAR(200),
         domicilio_entrega VARCHAR(300),
         observaciones     TEXT,
         created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
         created_at        TIMESTAMPTZ DEFAULT NOW(),
         updated_at        TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_remitos_numero     ON remitos (numero);
     CREATE INDEX IF NOT EXISTS ix_remitos_estado     ON remitos (estado);
     CREATE INDEX IF NOT EXISTS ix_remitos_cliente_id ON remitos (cliente_id);
     """),

    ("Expansión: Crear tabla remito_items",
     """
     CREATE TABLE IF NOT EXISTS remito_items (
         id               SERIAL PRIMARY KEY,
         remito_id        INTEGER NOT NULL REFERENCES remitos(id) ON DELETE CASCADE,
         orden_trabajo_id INTEGER REFERENCES ordenes_trabajo(id) ON DELETE SET NULL,
         descripcion      VARCHAR(300),
         cantidad         NUMERIC(14, 2),
         unidad           VARCHAR(20),
         lote             VARCHAR(50)
     );
     CREATE INDEX IF NOT EXISTS ix_remito_items_remito_id        ON remito_items (remito_id);
     CREATE INDEX IF NOT EXISTS ix_remito_items_orden_trabajo_id ON remito_items (orden_trabajo_id);
     CREATE INDEX IF NOT EXISTS ix_remito_items_lote             ON remito_items (lote);
     """),

    ("Expansión: Crear tabla stock_movimientos",
     """
     CREATE TABLE IF NOT EXISTS stock_movimientos (
         id               SERIAL PRIMARY KEY,
         stock_item_id    INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
         tipo             VARCHAR(20),
         cantidad         NUMERIC(14, 3),
         motivo           VARCHAR(50),
         stock_anterior   NUMERIC(14, 3),
         stock_resultante NUMERIC(14, 3),
         orden_trabajo_id INTEGER REFERENCES ordenes_trabajo(id) ON DELETE SET NULL,
         remito_id        INTEGER REFERENCES remitos(id) ON DELETE SET NULL,
         lote             VARCHAR(50),
         observaciones    TEXT,
         user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
         created_at       TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_stock_movimientos_stock_item_id ON stock_movimientos (stock_item_id);
     CREATE INDEX IF NOT EXISTS ix_stock_movimientos_created_at    ON stock_movimientos (created_at);
     """),

    ("Expansión: Crear tabla plan_produccion",
     """
     CREATE TABLE IF NOT EXISTS plan_produccion (
         id               SERIAL PRIMARY KEY,
         orden_trabajo_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
         maquina_id       INTEGER NOT NULL REFERENCES maquinas(id) ON DELETE CASCADE,
         etapa            VARCHAR(20),
         fecha_inicio     DATE,
         fecha_fin        DATE,
         orden_prioridad  INTEGER DEFAULT 0,
         estado           VARCHAR(20) DEFAULT 'planificada',
         notas            TEXT,
         created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
         created_at       TIMESTAMPTZ DEFAULT NOW(),
         updated_at       TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_plan_produccion_orden_trabajo_id ON plan_produccion (orden_trabajo_id);
     CREATE INDEX IF NOT EXISTS ix_plan_produccion_maquina_id       ON plan_produccion (maquina_id);
     CREATE INDEX IF NOT EXISTS ix_plan_produccion_fecha_inicio     ON plan_produccion (fecha_inicio);
     """),

    ("Expansión: Crear tabla qc_plantillas",
     """
     CREATE TABLE IF NOT EXISTS qc_plantillas (
         id         SERIAL PRIMARY KEY,
         etapa      VARCHAR(20),
         nombre     VARCHAR(200),
         activa     BOOLEAN DEFAULT TRUE,
         created_at TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_qc_plantillas_etapa ON qc_plantillas (etapa);
     """),

    ("Expansión: Crear tabla qc_plantilla_items",
     """
     CREATE TABLE IF NOT EXISTS qc_plantilla_items (
         id           SERIAL PRIMARY KEY,
         plantilla_id INTEGER NOT NULL REFERENCES qc_plantillas(id) ON DELETE CASCADE,
         descripcion  VARCHAR(300),
         orden        INTEGER
     );
     CREATE INDEX IF NOT EXISTS ix_qc_plantilla_items_plantilla_id ON qc_plantilla_items (plantilla_id);
     """),

    ("Expansión: Crear tabla qc_registros",
     """
     CREATE TABLE IF NOT EXISTS qc_registros (
         id               SERIAL PRIMARY KEY,
         orden_trabajo_id INTEGER NOT NULL REFERENCES ordenes_trabajo(id) ON DELETE CASCADE,
         etapa            VARCHAR(20),
         plantilla_id     INTEGER REFERENCES qc_plantillas(id) ON DELETE SET NULL,
         user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
         resultado        VARCHAR(20),
         observaciones    TEXT,
         created_at       TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_qc_registros_orden_trabajo_id ON qc_registros (orden_trabajo_id);
     """),

    ("Expansión: Crear tabla qc_registro_items",
     """
     CREATE TABLE IF NOT EXISTS qc_registro_items (
         id               SERIAL PRIMARY KEY,
         registro_id      INTEGER NOT NULL REFERENCES qc_registros(id) ON DELETE CASCADE,
         item_descripcion VARCHAR(300),
         cumple           BOOLEAN,
         valor            VARCHAR(100),
         observacion      VARCHAR(300)
     );
     CREATE INDEX IF NOT EXISTS ix_qc_registro_items_registro_id ON qc_registro_items (registro_id);
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Expansión — Trazabilidad en órdenes de trabajo
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_EXPANSION_OT = [

    ("Expansión: Agregar lote a ordenes_trabajo",
     """
     ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS lote VARCHAR(50);
     CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_lote ON ordenes_trabajo (lote);
     """),

    ("Expansión: Agregar numero_lote a orden_extrusion_bobinas",
     "ALTER TABLE orden_extrusion_bobinas ADD COLUMN IF NOT EXISTS numero_lote VARCHAR(50)"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Expansión — Seeds idempotentes (plantillas QC + parque de máquinas)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_EXPANSION_SEEDS = [

    ("Seed: Plantilla QC de extrusión",
     """
     DO $$
     DECLARE pid INT;
     BEGIN
         IF NOT EXISTS (SELECT 1 FROM qc_plantillas WHERE etapa = 'extrusion') THEN
             INSERT INTO qc_plantillas (etapa, nombre, activa)
             VALUES ('extrusion', 'Control de extrusión estándar', TRUE)
             RETURNING id INTO pid;
             INSERT INTO qc_plantilla_items (plantilla_id, descripcion, orden) VALUES
                 (pid, 'Espesor uniforme según especificación', 1),
                 (pid, 'Ancho de bobina según especificación', 2),
                 (pid, 'Tratamiento corona correcto', 3),
                 (pid, 'Sin gels, agujeros ni impurezas', 4),
                 (pid, 'Color según muestra aprobada', 5);
         END IF;
     END $$;
     """),

    ("Seed: Plantilla QC de impresión",
     """
     DO $$
     DECLARE pid INT;
     BEGIN
         IF NOT EXISTS (SELECT 1 FROM qc_plantillas WHERE etapa = 'impresion') THEN
             INSERT INTO qc_plantillas (etapa, nombre, activa)
             VALUES ('impresion', 'Control de impresión estándar', TRUE)
             RETURNING id INTO pid;
             INSERT INTO qc_plantilla_items (plantilla_id, descripcion, orden) VALUES
                 (pid, 'Registro de colores correcto', 1),
                 (pid, 'Tonos según pantone / muestra aprobada', 2),
                 (pid, 'Sin manchas ni defectos de impresión', 3),
                 (pid, 'Texto legible y completo', 4),
                 (pid, 'Adhesión de tinta correcta', 5);
         END IF;
     END $$;
     """),

    ("Seed: Plantilla QC de troquelado",
     """
     DO $$
     DECLARE pid INT;
     BEGIN
         IF NOT EXISTS (SELECT 1 FROM qc_plantillas WHERE etapa = 'troquelado') THEN
             INSERT INTO qc_plantillas (etapa, nombre, activa)
             VALUES ('troquelado', 'Control de troquelado estándar', TRUE)
             RETURNING id INTO pid;
             INSERT INTO qc_plantilla_items (plantilla_id, descripcion, orden) VALUES
                 (pid, 'Medidas alto/ancho según especificación', 1),
                 (pid, 'Corte limpio sin rebabas', 2),
                 (pid, 'Cierre correcto', 3),
                 (pid, 'Cantidad según orden', 4);
         END IF;
     END $$;
     """),

    # Impresoras flexo: solo se insertan si NO hay ya impresoras cargadas
    # (en prod ya existen con otros nombres/códigos — no duplicar el parque).
    ("Seed: Máquina Impresora Flexo 1 (IMP-01)",
     """
     INSERT INTO maquinas (codigo, nombre, tipo, activa)
     SELECT 'IMP-01', 'Impresora Flexo 1', 'impresion', TRUE
     WHERE NOT EXISTS (SELECT 1 FROM maquinas WHERE codigo = 'IMP-01')
       AND NOT EXISTS (SELECT 1 FROM maquinas WHERE tipo = 'impresion' AND codigo NOT IN ('IMP-AUTO'));
     """),

    ("Seed: Máquina Impresora Flexo 2 (IMP-02)",
     """
     INSERT INTO maquinas (codigo, nombre, tipo, activa)
     SELECT 'IMP-02', 'Impresora Flexo 2', 'impresion', TRUE
     WHERE NOT EXISTS (SELECT 1 FROM maquinas WHERE codigo = 'IMP-02')
       AND NOT EXISTS (SELECT 1 FROM maquinas WHERE tipo = 'impresion' AND codigo NOT IN ('IMP-01', 'IMP-AUTO'));
     """),

    ("Seed: Máquina Impresora Autoadhesiva (IMP-AUTO)",
     """
     INSERT INTO maquinas (codigo, nombre, tipo, activa)
     SELECT 'IMP-AUTO', 'Impresora Autoadhesiva', 'impresion', TRUE
     WHERE NOT EXISTS (
         SELECT 1 FROM maquinas
         WHERE codigo = 'IMP-AUTO' OR LOWER(nombre) LIKE '%autoadhesiva%'
     );
     """),

    ("Seed: Máquina Troqueladora 1 (TRO-01)",
     """
     INSERT INTO maquinas (codigo, nombre, tipo, activa)
     SELECT 'TRO-01', 'Troqueladora 1', 'troquelado', TRUE
     WHERE NOT EXISTS (
         SELECT 1 FROM maquinas
         WHERE codigo = 'TRO-01' OR LOWER(TRIM(nombre)) = 'troqueladora 1'
     );
     """),

    ("Seed: Máquina Troqueladora 2 (TRO-02)",
     """
     INSERT INTO maquinas (codigo, nombre, tipo, activa)
     SELECT 'TRO-02', 'Troqueladora 2', 'troquelado', TRUE
     WHERE NOT EXISTS (
         SELECT 1 FROM maquinas
         WHERE codigo = 'TRO-02' OR LOWER(TRIM(nombre)) = 'troqueladora 2'
     );
     """),

    ("Seed: Máquina Troqueladora 3 (TRO-03)",
     """
     INSERT INTO maquinas (codigo, nombre, tipo, activa)
     SELECT 'TRO-03', 'Troqueladora 3', 'troquelado', TRUE
     WHERE NOT EXISTS (
         SELECT 1 FROM maquinas
         WHERE codigo = 'TRO-03' OR LOWER(TRIM(nombre)) = 'troqueladora 3'
     );
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Resincronización de secuencias
# Tras un import masivo con IDs explícitos, la secuencia SERIAL queda por detrás
# del MAX(id) y el próximo INSERT choca con la PK (duplicate key / 500). Este
# setval la reajusta. Es idempotente: correrlo de nuevo deja el mismo valor.
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_SEQ_RESYNC = [
    ("Resincronizar secuencias de id (users, clientes, razones_sociales)",
     """
     DO $$
     DECLARE
         tbl text;
         seq text;
     BEGIN
         FOREACH tbl IN ARRAY ARRAY['users', 'clientes', 'razones_sociales'] LOOP
             seq := pg_get_serial_sequence(tbl, 'id');
             IF seq IS NOT NULL THEN
                 EXECUTE format(
                     'SELECT setval(%L, COALESCE((SELECT MAX(id) FROM %I), 1), true)',
                     seq, tbl
                 );
             END IF;
         END LOOP;
     END $$;
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Ubicación física del envase por producto (columna P del Excel histórico:
# "Ubicacion", ej. "A-3" / "G-2" — dónde se guarda el envase codificado).
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_PRODUCTO_UBICACION = [
    ("Productos: Agregar columna ubicacion a cliente_productos",
     "ALTER TABLE cliente_productos ADD COLUMN IF NOT EXISTS ubicacion VARCHAR(100)"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Facturas — lo realmente facturado (alimenta el dashboard Administrativo)
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_FACTURAS = [
    ("Crear tabla facturas",
     """
     CREATE TABLE IF NOT EXISTS facturas (
         id                SERIAL PRIMARY KEY,
         numero            VARCHAR(30) UNIQUE,
         tipo              VARCHAR(5)  DEFAULT 'B',
         cliente_id        INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
         orden_trabajo_id  INTEGER REFERENCES ordenes_trabajo(id) ON DELETE SET NULL,
         fecha             DATE,
         fecha_vencimiento DATE,
         estado            VARCHAR(20) DEFAULT 'pendiente',
         fecha_cobro       DATE,
         subtotal          NUMERIC(14, 2),
         iva_porcentaje    NUMERIC(5, 2) DEFAULT 21,
         total             NUMERIC(14, 2),
         observaciones     TEXT,
         created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
         created_at        TIMESTAMPTZ DEFAULT NOW(),
         updated_at        TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_facturas_numero     ON facturas (numero);
     CREATE INDEX IF NOT EXISTS ix_facturas_cliente_id ON facturas (cliente_id);
     CREATE INDEX IF NOT EXISTS ix_facturas_orden_id   ON facturas (orden_trabajo_id);
     CREATE INDEX IF NOT EXISTS ix_facturas_fecha      ON facturas (fecha);
     CREATE INDEX IF NOT EXISTS ix_facturas_estado     ON facturas (estado);
     """),

    ("Facturas: fecha de emisión obligatoria (eje temporal de los agregados)",
     """
     UPDATE facturas SET fecha = COALESCE(fecha, created_at::date, NOW()::date) WHERE fecha IS NULL;
     ALTER TABLE facturas ALTER COLUMN fecha SET NOT NULL;
     """),

    ("RBAC: sumar permisos de facturas al rol admin",
     """
     UPDATE roles
     SET vistas   = (SELECT jsonb_agg(DISTINCT v) FROM jsonb_array_elements(vistas   || '["facturas"]'::jsonb) v),
         acciones = (SELECT jsonb_agg(DISTINCT a) FROM jsonb_array_elements(acciones ||
                     '["facturas:ver","facturas:crear","facturas:editar","facturas:borrar"]'::jsonb) a)
     WHERE clave = 'admin';
     """),
]

# ──────────────────────────────────────────────────────────────────────────────
# Paso 0 de la orden de trabajo: con qué impresora se hace
# ──────────────────────────────────────────────────────────────────────────────
# Antes de cargar nada, el operario elige la máquina impresora (Venus, ReinaFlex
# o la Autoadhesiva — «Taurus» en el catálogo ES la autoadhesiva). Se guarda
# como texto, igual que extrusion_maquina y troquelado_maquina, para no romper
# las órdenes viejas que no tienen máquina elegida.
# ──────────────────────────────────────────────────────────────────────────────
# Cierre de la etiqueta en el troquelado
# ──────────────────────────────────────────────────────────────────────────────
# El cierre es el diámetro de la tapa del envase (13,4 · 24,9 · 27,6…) y ya está
# cargado en la ficha de cada producto. Reemplazó al «Ancho» del paso de
# troquelado, que nadie completaba. Va en SU PROPIA columna: son dos medidas
# distintas de la misma etiqueta y confundirlas se paga en un reporte.
MIGRATIONS_OT_TROQUELADO_CIERRE = [
    ("OT: Agregar cierre de la etiqueta a ordenes_trabajo",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS troquelado_cierre NUMERIC(10,2)"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Cuántos colores entran en la hoja de papel de cada impresora
# ──────────────────────────────────────────────────────────────────────────────
# La empresa tiene UNA orden de trabajo en papel POR IMPRESORA. Son casi
# idénticas, pero la de ReinaFlex trae OCHO espacios de color y la ficha del
# sistema imprimía seis para todas: un trabajo de siete u ocho colores no
# entraba. El número vive en el catálogo —editable desde Administración— y no
# hardcodeado en la ficha, así una impresora nueva o renombrada no deja la hoja
# mintiendo hasta que alguien toque el código.
#
# NULL = no lo cargaron todavía → la ficha usa su default. Se siembra sólo
# ReinaFlex porque es la única hoja que está confirmada contra el papel; las
# otras las carga la empresa cuando se miren las suyas.
MIGRATIONS_MAQUINA_FICHA_COLORES = [
    ("Maquinas: Agregar colores de la hoja de papel",
     "ALTER TABLE maquinas ADD COLUMN IF NOT EXISTS ficha_colores INTEGER"),
    ("Maquinas: ReinaFlex imprime 8 colores en su hoja",
     "UPDATE maquinas SET ficha_colores = 8 "
     "WHERE ficha_colores IS NULL "
     "AND REPLACE(LOWER(nombre), ' ', '') LIKE '%reinaflex%'"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Qué HOJA imprime cada máquina (no cuántos colores: cuál hoja)
# ──────────────────────────────────────────────────────────────────────────────
# `ficha_colores` alcanzaba mientras las tres hojas eran la misma con más o
# menos renglones de color. No lo son: la de la AUTOADHESIVA es otra hoja,
# porque es otro proceso. Venus y ReinaFlex EXTRUDEN el film acá adentro —el
# paso 1 pide ancho, color, espesor y los kilos de cada bobina que sale de la
# extrusora—; la autoadhesiva COMPRA el material en bobina (OPP blanco, papel)
# y no tiene nada que extrudar: su paso 1 pregunta qué material es y de qué
# ancho vino. El 2 agrega barniz y laminación, y el 3 pide el troquel en
# alto×largo y hacia dónde se bobina.
#
# Imprimirle a esa máquina la hoja de film le pone al operario una sección de
# extrusión entera que no aplica.
#
# Se siembran las DOS filas de la autoadhesiva: está cargada dos veces en el
# catálogo —«Impresora Autoadhesiva» (IMP-AUTO) y «Taurus»— y el dueño confirmó
# que son la misma máquina. NULL = 'film', que es la hoja que el sistema venía
# imprimiendo para todas, así que Venus y ReinaFlex no se tocan.
MIGRATIONS_MAQUINA_FICHA_TIPO = [
    ("Maquinas: Agregar que hoja de papel imprime cada maquina",
     "ALTER TABLE maquinas ADD COLUMN IF NOT EXISTS ficha_tipo VARCHAR(20)"),
    ("Maquinas: la autoadhesiva (y Taurus, que es la misma) usan su propia hoja",
     "UPDATE maquinas SET ficha_tipo = 'autoadhesiva' "
     "WHERE ficha_tipo IS NULL "
     "AND LOWER(tipo) = 'impresion' "
     "AND (REPLACE(LOWER(nombre), ' ', '') LIKE '%autoadhesiva%' "
     "     OR REPLACE(LOWER(nombre), ' ', '') LIKE '%taurus%' "
     "     OR REPLACE(REPLACE(LOWER(COALESCE(codigo, '')), ' ', ''), '-', '')"
     "        LIKE '%impauto%')"),
    # LA CLÁUSULA POR CÓDIGO NO MATCHEABA NADA. Se escribió como red por si
    # algún día renombran la máquina, pero sacaba sólo los ESPACIOS: el código
    # real es «IMP-AUTO», que normalizado quedaba «imp-auto» y nunca contiene
    # «impauto». Medido contra el catálogo: daba falso en las cuatro
    # impresoras, incluida la que tenía que encontrar.
    #
    # No rompió nada —las dos filas de la autoadhesiva las agarraron las
    # cláusulas por NOMBRE—, pero una red que no sostiene es peor que ninguna:
    # el que la lee cree que está cubierto. Arriba se le agrega el guión.
    #
    # Este paso vuelve a correr el UPDATE ya corregido, porque el de arriba
    # quedó registrado en `schema_migrations` por su descripción y no se repite
    # solo. Es idempotente: sólo toca filas con `ficha_tipo` en NULL.
    ("Maquinas: reintento del marcado de hoja autoadhesiva (el codigo con guion no matcheaba)",
     "UPDATE maquinas SET ficha_tipo = 'autoadhesiva' "
     "WHERE ficha_tipo IS NULL "
     "AND LOWER(tipo) = 'impresion' "
     "AND (REPLACE(LOWER(nombre), ' ', '') LIKE '%autoadhesiva%' "
     "     OR REPLACE(LOWER(nombre), ' ', '') LIKE '%taurus%' "
     "     OR REPLACE(REPLACE(LOWER(COALESCE(codigo, '')), ' ', ''), '-', '')"
     "        LIKE '%impauto%')"),
]


MIGRATIONS_OT_MAQUINA_IMPRESION = [
    ("OT: Agregar máquina de impresión a ordenes_trabajo",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS impresion_maquina VARCHAR(100)"),
]


# ──────────────────────────────────────────────────────────────────────────────
# La orden guarda EN QUÉ IMPRESORA se hizo, por id y no sólo por nombre
# ──────────────────────────────────────────────────────────────────────────────
# `impresion_maquina` es texto suelto, y ese texto era lo ÚNICO que ataba la
# orden al catálogo. La ficha impresa cruza por ahí para saber cómo es la hoja
# de esa máquina —cuántos colores entran y si es la de film o la de
# autoadhesiva—, así que cualquier cosa que rompa el calce le cambia la
# ESTRUCTURA de la hoja a una orden ya cargada:
#
#   · renombrar la impresora,
#   · darla de baja —que es lo que el sistema hace A PROPÓSITO cuando tiene
#     pases de producción, para no borrar trazabilidad—,
#   · deduplicar las dos filas de la autoadhesiva («Impresora Autoadhesiva» y
#     «Taurus», que son la misma máquina).
#
# Ninguna de las tres toca la orden y las tres se la cambiaban. Con el id, el
# vínculo sobrevive al rename y a la baja.
#
# NO se congela el TIPO de hoja en la orden, se guarda la MÁQUINA: la hoja es
# una propiedad de la impresora física, no del pedido. Si mañana la empresa
# corrige el catálogo —«che, ReinaFlex son ocho colores»—, las órdenes viejas
# tienen que salir bien; congelado, el error quedaría grabado para siempre.
#
# El backfill calza por nombre normalizado contra impresoras del catálogo,
# incluidas las dadas de baja: es la última vez que ese calce tiene que
# funcionar, porque de acá en adelante el id se escribe en el alta.
MIGRATIONS_OT_MAQUINA_IMPRESION_ID = [
    ("OT: Agregar el id de la impresora a ordenes_trabajo",
     "ALTER TABLE ordenes_trabajo "
     "ADD COLUMN IF NOT EXISTS impresion_maquina_id INTEGER"),
    ("OT: La orden apunta al catalogo de maquinas (ON DELETE SET NULL)",
     "DO $$ BEGIN "
     "  IF NOT EXISTS (SELECT 1 FROM pg_constraint "
     "                 WHERE conname = 'ordenes_trabajo_impresion_maquina_id_fkey') THEN "
     "    ALTER TABLE ordenes_trabajo "
     "    ADD CONSTRAINT ordenes_trabajo_impresion_maquina_id_fkey "
     "    FOREIGN KEY (impresion_maquina_id) REFERENCES maquinas(id) ON DELETE SET NULL; "
     "  END IF; "
     "END $$;"),
    ("OT: Indice por impresora",
     "CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_impresion_maquina_id "
     "ON ordenes_trabajo (impresion_maquina_id)"),
    ("OT: Backfill del id de impresora desde el nombre guardado",
     "UPDATE ordenes_trabajo o SET impresion_maquina_id = m.id "
     "FROM maquinas m "
     "WHERE o.impresion_maquina_id IS NULL "
     "AND o.impresion_maquina IS NOT NULL "
     "AND BTRIM(o.impresion_maquina) <> '' "
     "AND LOWER(m.tipo) = 'impresion' "
     "AND REPLACE(LOWER(BTRIM(m.nombre)), ' ', '') "
     "    = REPLACE(LOWER(BTRIM(o.impresion_maquina)), ' ', '')"),
    # EL BACKFILL DE ARRIBA EXIGE IGUALDAD EXACTA Y DEJÓ AFUERA A CASI TODAS.
    #
    # En producción las órdenes viejas guardaron el nombre con el código
    # adelante: «IMP-001 (Venus)», «IMP-002 (Reinaflex)». El catálogo dice
    # «Venus» y «ReinaFlex», así que normalizados no son iguales y no enganchó:
    # 4 de las 5 órdenes quedaron sin id. El dato estaba a la vista —el
    # comentario de `hojaDeLaMaquina` en la ficha impresa dice que producción
    # usa las dos formas— y el primer backfill igual no lo contempló.
    #
    # Este paso agarra la forma con paréntesis, y SÓLO cuando hay UNA sola
    # máquina candidata: si el texto llegara a calzar con dos filas del
    # catálogo, no se elige ninguna. Preferible quedarse sin id —que cae al
    # cruce por nombre, el comportamiento anterior— que enganchar la máquina
    # equivocada y que la ficha imprima la hoja de otra.
    #
    # El paréntesis se exige literal, así que «venus» no puede calzar contra
    # una orden que diga «Venus 2»: tiene que decir «(venus)».
    ("OT: Backfill del id de impresora para el formato «IMP-001 (Venus)»",
     "UPDATE ordenes_trabajo o SET impresion_maquina_id = ("
     "  SELECT m.id FROM maquinas m "
     "  WHERE LOWER(m.tipo) = 'impresion' "
     "  AND REPLACE(LOWER(BTRIM(o.impresion_maquina)), ' ', '') "
     "      LIKE '%(' || REPLACE(LOWER(BTRIM(m.nombre)), ' ', '') || ')%') "
     "WHERE o.impresion_maquina_id IS NULL "
     "AND o.impresion_maquina IS NOT NULL "
     "AND BTRIM(o.impresion_maquina) <> '' "
     "AND (SELECT COUNT(*) FROM maquinas m2 "
     "     WHERE LOWER(m2.tipo) = 'impresion' "
     "     AND REPLACE(LOWER(BTRIM(o.impresion_maquina)), ' ', '') "
     "         LIKE '%(' || REPLACE(LOWER(BTRIM(m2.nombre)), ' ', '') || ')%') = 1"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Metros de film que hay que extrudar para la tirada
# ──────────────────────────────────────────────────────────────────────────────
# En el alta se carga la CANTIDAD de etiquetas y, con el alto del producto, sale
# solo cuánto film hay que sacar: cantidad × (alto_cm / 100) × 1,05 (5% de margen).
# Nullable porque las órdenes ya cargadas nunca tuvieron esta cuenta.
MIGRATIONS_OT_METROS_EXTRUSION = [
    ("OT: Agregar metros de extrusión calculados a ordenes_trabajo",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS extrusion_metros NUMERIC(12,2)"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Datos de la EMPRESA en la razón social
# ──────────────────────────────────────────────────────────────────────────────
# El domicilio, el teléfono y el transporte son de la entidad legal, no de cada
# marca: en la cartera real, 30 de 35 empresas con varias marcas comparten el
# mismo domicilio. Las 5 que difieren (Bahia Jugos, Hielomar, Chiflon, Villa
# Giardino, Labza) conservan el suyo — la marca pisa a la empresa cuando tiene
# dato propio, igual que ya pasa con el N° de cliente.
MIGRATIONS_RS_DATOS = [
    ("RS: domicilio de la empresa",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS domicilio VARCHAR(300)"),
    ("RS: localidad",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS localidad VARCHAR(150)"),
    ("RS: provincia",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS provincia_id INTEGER REFERENCES provincias(id) ON DELETE SET NULL"),
    ("RS: pais",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS pais VARCHAR(100)"),
    ("RS: telefono",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS telefono VARCHAR(100)"),
    ("RS: transporte",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS transporte VARCHAR(200)"),
    ("RS: transporte_domicilio",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS transporte_domicilio VARCHAR(300)"),
    ("RS: transporte_localidad",
     "ALTER TABLE razones_sociales ADD COLUMN IF NOT EXISTS transporte_localidad VARCHAR(150)"),

    # Backfill: se toma el valor MÁS FRECUENTE entre las marcas de cada empresa.
    # Sólo rellena lo que está vacío, así una corrida repetida no pisa ediciones.
    ("RS: poblar datos desde las marcas (valor más frecuente)", """
     WITH frec AS (
       SELECT cl.razon_social_id AS rs_id,
              u.domicilio, u.localidad, u.provincia_id, u.pais,
              u.transporte, u.transporte_domicilio, u.transporte_localidad,
              ct.telefono,
              row_number() OVER (
                PARTITION BY cl.razon_social_id
                ORDER BY count(*) DESC, max(cl.id) DESC
              ) AS puesto
       FROM clientes cl
       LEFT JOIN cliente_ubicaciones u ON u.cliente_id = cl.id
       LEFT JOIN cliente_contactos  ct ON ct.cliente_id = cl.id
       WHERE cl.razon_social_id IS NOT NULL
       GROUP BY cl.razon_social_id, u.domicilio, u.localidad, u.provincia_id, u.pais,
                u.transporte, u.transporte_domicilio, u.transporte_localidad, ct.telefono
     )
     UPDATE razones_sociales rs SET
       domicilio            = coalesce(rs.domicilio,            f.domicilio),
       localidad            = coalesce(rs.localidad,            f.localidad),
       provincia_id         = coalesce(rs.provincia_id,         f.provincia_id),
       pais                 = coalesce(rs.pais,                 f.pais),
       telefono             = coalesce(rs.telefono,             f.telefono),
       transporte           = coalesce(rs.transporte,           f.transporte),
       transporte_domicilio = coalesce(rs.transporte_domicilio, f.transporte_domicilio),
       transporte_localidad = coalesce(rs.transporte_localidad, f.transporte_localidad)
     FROM frec f
     WHERE f.rs_id = rs.id AND f.puesto = 1;
     """),
]



# ──────────────────────────────────────────────────────────────────────────────
# Runner principal
# ──────────────────────────────────────────────────────────────────────────────

# ──────────────────────────────────────────────────────────────────────────────
# Escaneo del QR: el paso por la planta no siempre tiene máquina
# ──────────────────────────────────────────────────────────────────────────────
# `plan_produccion` nació para planificar, donde toda fila lleva una máquina
# asignada. Ahora la llena el escaneo del QR, y ahí sólo IMPRESIÓN distingue
# máquina: Venus, ReinaFlex, Taurus y la Autoadhesiva hacen cosas distintas.
# En extrusión y troquelado las máquinas son intercambiables — lo que importa
# es que la etapa pasó, no en cuál de ellas.
#
# Por eso `maquina_id` deja de ser obligatoria. La FK y el índice quedan igual,
# y la tabla está vacía, así que no hay datos que convertir.
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_PLAN_SIN_MAQUINA = [
    ("Escaneo: plan_produccion.maquina_id pasa a ser opcional",
     "ALTER TABLE plan_produccion ALTER COLUMN maquina_id DROP NOT NULL;"),
]


# ──────────────────────────────────────────────────────────────────────────────
# El escaneo de cierre: cuándo y quién dio la orden por terminada
# ──────────────────────────────────────────────────────────────────────────────
# El QR movía la orden por extrusión, impresión y troquelado y ahí se cortaba:
# nada en el backend la ponía en `completada` salvo editarla a mano. Ahora hay
# un escaneo más (`finalizado`), y necesita dos columnas propias.
#
# `fecha_cierre` es TIMESTAMPTZ y NO DATE como las `fecha_*` de etapa: el
# tablero muestra «hace cuánto» se cerró y con el día solo no se puede.
#
# Y no se reaprovecha `updated_at`: cualquier edición posterior la corre hacia
# adelante, así que corregirle una medida a una orden cerrada el mes pasado la
# mostraba como recién cerrada. `updated_at` queda de respaldo en el tablero
# para las órdenes cerradas antes de que existiera esta columna.
#
# Las dos son aditivas y nullables, así que no hay nada que convertir: las
# órdenes ya cerradas se quedan sin cierre registrado, que es la verdad.
# ──────────────────────────────────────────────────────────────────────────────

MIGRATIONS_OT_CIERRE = [
    ("OT: fecha_cierre (escaneo de finalizado)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS fecha_cierre TIMESTAMPTZ;"),
    ("OT: operador_cierre (escaneo de finalizado)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS operador_cierre VARCHAR(150);"),
]

# La fecha que se le prometió al cliente. Es el dato que faltaba para poder
# medir si los pedidos salen en término: sin ella `pct_a_tiempo` no tenía contra
# qué comparar la entrega real y el reporte devolvía null.
#
# Se agrega como NULLABLE y sin backfill: el plazo de las órdenes ya cerradas no
# está registrado en ninguna parte (ni en el papel), así que inventarlo sería
# fabricar la medición. El indicador de cumplimiento se calcula sólo sobre las
# órdenes que la tengan, y lo informa en `muestras`.
MIGRATIONS_OT_PLAZOS = [
    ("OT: fecha_comprometida (plazo pactado con el cliente)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS fecha_comprometida DATE;"),
    ("OT: índice de fecha_comprometida (reporte de cumplimiento)",
     "CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_fecha_comprometida "
     "ON ordenes_trabajo (fecha_comprometida);"),
]

# Constancia de la verificación del responsable antes del cierre (RF-11).
# Las órdenes ya cerradas quedan sin verificar, y así tiene que ser: nadie las
# verificó en el sistema, y marcarlas sería firmar un control que no se hizo.
MIGRATIONS_OT_VERIFICACION = [
    ("OT: verificado_por (quién verificó las etapas)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS verificado_por INTEGER "
     "REFERENCES users(id) ON DELETE SET NULL;"),
    ("OT: verificado_en (cuándo se verificó)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS verificado_en TIMESTAMPTZ;"),
]

# Rehacer una orden (RF-16). `rehacer` arranca en FALSE para todas las órdenes
# existentes, que es lo correcto: ninguna está marcada, y los retrabajos que la
# empresa hizo antes del sistema no están registrados en ninguna parte.
MIGRATIONS_OT_REHACER = [
    ("OT: rehacer (la orden debe rehacerse)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS rehacer BOOLEAN NOT NULL DEFAULT FALSE;"),
    ("OT: rehacer_motivo (por qué se rechazó)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS rehacer_motivo TEXT;"),
    ("OT: rehacer_en (cuándo se marcó)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS rehacer_en TIMESTAMPTZ;"),
    ("OT: rehacer_por (quién la marcó)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS rehacer_por INTEGER "
     "REFERENCES users(id) ON DELETE SET NULL;"),
    ("OT: rehace_a_id (del rehecho a la orden original)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS rehace_a_id INTEGER "
     "REFERENCES ordenes_trabajo(id) ON DELETE SET NULL;"),
    ("OT: índice de rehacer",
     "CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_rehacer ON ordenes_trabajo (rehacer);"),
    ("OT: índice de rehace_a_id",
     "CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_rehace_a_id ON ordenes_trabajo (rehace_a_id);"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Cobranzas — la plata que entra
# ──────────────────────────────────────────────────────────────────────────────
# Hasta acá el sistema no sabía nada de plata: cero facturas cargadas, cero
# presupuestos y ninguna columna de costo. Y la mayoría de los clientes paga con
# CHEQUE, que es plata con fecha: el estado binario de `facturas`
# (pendiente | cobrada | anulada) no tiene cómo representar un cheque a 60 días
# —marcarla cobrada miente, dejarla pendiente también—.
#
# Módulo aparte y no una columna de `facturas` porque cuando entre ARCA hay que
# reescribir `facturas` entera (numeración y CAE del organismo, IVA
# discriminado, inmutabilidad). La cobranza está aguas abajo de todo eso: es el
# acto de recibir plata, y le da lo mismo de dónde salió el comprobante.
#
# Los FK a facturas y a ordenes_trabajo son SET NULL a propósito: la plata que
# entró NO se va con el comprobante.

MIGRATIONS_COBRANZAS = [
    ("Crear tabla cobranzas",
     """
     CREATE TABLE IF NOT EXISTS cobranzas (
         id                SERIAL PRIMARY KEY,
         numero            VARCHAR(20) UNIQUE,
         cliente_id        INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
         fecha             DATE NOT NULL,
         medio             VARCHAR(20) DEFAULT 'efectivo',
         importe           NUMERIC(14, 2) NOT NULL,
         observaciones     TEXT,
         cheque_numero     VARCHAR(50),
         cheque_banco      VARCHAR(100),
         cheque_fecha_pago DATE,
         cheque_estado     VARCHAR(20),
         factura_id        INTEGER REFERENCES facturas(id) ON DELETE SET NULL,
         orden_trabajo_id  INTEGER REFERENCES ordenes_trabajo(id) ON DELETE SET NULL,
         created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
         created_at        TIMESTAMPTZ DEFAULT NOW(),
         updated_at        TIMESTAMPTZ DEFAULT NOW()
     );
     CREATE INDEX IF NOT EXISTS ix_cobranzas_cliente_id        ON cobranzas (cliente_id);
     CREATE INDEX IF NOT EXISTS ix_cobranzas_fecha             ON cobranzas (fecha);
     CREATE INDEX IF NOT EXISTS ix_cobranzas_medio             ON cobranzas (medio);
     CREATE INDEX IF NOT EXISTS ix_cobranzas_cheque_estado     ON cobranzas (cheque_estado);
     CREATE INDEX IF NOT EXISTS ix_cobranzas_cheque_fecha_pago ON cobranzas (cheque_fecha_pago);
     CREATE INDEX IF NOT EXISTS ix_cobranzas_factura_id        ON cobranzas (factura_id);
     CREATE INDEX IF NOT EXISTS ix_cobranzas_orden_trabajo_id  ON cobranzas (orden_trabajo_id);
     """),

    # El rol admin está protegido, así que ya pasa todo por el bypass; esto es
    # para que la matriz de /admin/roles muestre los checkboxes marcados y el
    # permiso se pueda DAR o QUITAR a los demás roles. A user y operario NO se
    # les suma: la plata la ven sólo los administradores.
    ("RBAC: sumar permisos de cobranzas al rol admin",
     """
     UPDATE roles
     SET vistas   = (SELECT jsonb_agg(DISTINCT v) FROM jsonb_array_elements(vistas   || '["cobranzas"]'::jsonb) v),
         acciones = (SELECT jsonb_agg(DISTINCT a) FROM jsonb_array_elements(acciones ||
                     '["cobranzas:ver","cobranzas:crear","cobranzas:editar","cobranzas:borrar"]'::jsonb) a)
     WHERE clave = 'admin';
     """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Parámetros de producción que el admin cambia sin tocar código.
# Hoy: con qué micronaje arranca una orden nueva (estaba fijo en 60 en el
# formulario). El catálogo de claves vive en `services/parametros.py`; acá sólo
# la tabla y el valor de siempre, para que la base diga explícitamente lo que
# antes decía el código.
# ──────────────────────────────────────────────────────────────────────────────
MIGRATIONS_PARAMETROS = [
    ("Tabla parametros", """
        CREATE TABLE IF NOT EXISTS parametros (
            clave      VARCHAR(60) PRIMARY KEY,
            valor      NUMERIC(12, 3) NOT NULL,
            updated_at TIMESTAMPTZ DEFAULT now()
        );
    """),
    ("Parámetro micronaje por defecto = 60", """
        INSERT INTO parametros (clave, valor) VALUES ('micronaje_por_defecto', 60)
        ON CONFLICT (clave) DO NOTHING;
    """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Fotos de la etiqueta de cada presentación. Los archivos viven en Cloudflare R2
# (ver `services/fotos.py`); acá sólo la clave de cada uno. Sólo AGREGA: tabla
# nueva + índice, nada de lo que ya existe cambia.
# ──────────────────────────────────────────────────────────────────────────────
MIGRATIONS_FOTOS_PRESENTACION = [
    ("Tabla cliente_producto_fotos", """
        CREATE TABLE IF NOT EXISTS cliente_producto_fotos (
            id                  SERIAL PRIMARY KEY,
            cliente_producto_id INTEGER NOT NULL
                                REFERENCES cliente_productos(id) ON DELETE CASCADE,
            clave               VARCHAR(300) NOT NULL UNIQUE,
            content_type        VARCHAR(50)  NOT NULL,
            tamano_bytes        INTEGER      NOT NULL,
            created_at          TIMESTAMPTZ  DEFAULT now()
        );
    """),
    ("Índice fotos por presentación", """
        CREATE INDEX IF NOT EXISTS ix_cliente_producto_fotos_cliente_producto_id
            ON cliente_producto_fotos (cliente_producto_id);
    """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Borrado lógico (ver models/borrado.py). Sólo AGREGA dos columnas vacías a cada
# tabla de negocio: nada de lo cargado cambia ni queda oculto.
# ──────────────────────────────────────────────────────────────────────────────
MIGRATIONS_BORRADO_LOGICO = [
    (f"Borrado lógico en {tabla}", f"""
        ALTER TABLE {tabla}
            ADD COLUMN IF NOT EXISTS borrado_en  TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS borrado_por INTEGER REFERENCES users(id) ON DELETE SET NULL;
    """)
    for tabla in (
        "razones_sociales", "clientes", "cliente_productos", "ordenes_trabajo",
        "presupuestos", "facturas", "remitos", "cobranzas",
    )
]


# ──────────────────────────────────────────────────────────────────────────────
# Foto de perfil de cada marca. Sólo la clave del archivo en Cloudflare R2; vacía
# en las marcas que no tienen foto (se ven con sus iniciales, como siempre).
# ──────────────────────────────────────────────────────────────────────────────
MIGRATIONS_FOTO_MARCA = [
    ("Foto de perfil de la marca", """
        ALTER TABLE clientes ADD COLUMN IF NOT EXISTS foto_clave VARCHAR(300);
    """),
]


# ──────────────────────────────────────────────────────────────────────────────
# Lo que el informe pide al escanear y al cerrar (RF-10 y CU-04). Sólo AGREGA
# columnas vacías: ninguna orden cargada cambia.
# ──────────────────────────────────────────────────────────────────────────────
MIGRATIONS_ESCANEO_TESIS = [
    ("Users: etapa_asignada (RF-10, el operario sólo registra su etapa)",
     "ALTER TABLE users ADD COLUMN IF NOT EXISTS etapa_asignada VARCHAR(20);"),
    ("OT: cantidad_producida (CU-04, control de cantidad al cerrar)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS cantidad_producida INTEGER;"),
    ("OT: diferencia_constancia (CU-04, por qué difiere lo producido de lo pedido)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS diferencia_constancia TEXT;"),
    ("OT: devuelta_etapa (CU-04, etapa devuelta al operario)",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS devuelta_etapa VARCHAR(20);"),
    ("OT: devuelta_motivo",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS devuelta_motivo TEXT;"),
    ("OT: devuelta_en",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS devuelta_en TIMESTAMPTZ;"),
    ("OT: devuelta_por",
     "ALTER TABLE ordenes_trabajo ADD COLUMN IF NOT EXISTS devuelta_por INTEGER "
     "REFERENCES users(id) ON DELETE SET NULL;"),
]


# ──────────────────────────────────────────────────────────────────────────────
# Las tres vistas del Panel de control pasan a elegirse por rol. Cada rol sigue
# viendo lo mismo que antes: Producción y Comercial si entraba al panel, y
# Administrativo si además podía ver las facturas.
# ──────────────────────────────────────────────────────────────────────────────
MIGRATIONS_VISTAS_PANEL = [
    ("RBAC: vistas del panel de control por rol", """
        UPDATE roles
        SET vistas = vistas || '["panel_produccion", "panel_comercial"]'::jsonb
            || CASE WHEN acciones ? 'facturas:ver' THEN '["panel_administrativo"]'::jsonb ELSE '[]'::jsonb END
        WHERE vistas ? 'panel'
          AND NOT vistas ?| ARRAY['panel_produccion', 'panel_administrativo', 'panel_comercial'];
    """),
]


def _ensure_tracking_table(conn):
    """Tabla de control de migraciones ya aplicadas (para saltearlas en re-runs)."""
    conn.execute(text("""
        CREATE TABLE IF NOT EXISTS schema_migrations (
            nombre      TEXT PRIMARY KEY,
            aplicada_at TIMESTAMPTZ DEFAULT now()
        )
    """))
    conn.commit()


def run_migrations():
    print("=" * 52)
    print("   ETIPLAST ERP — Migraciones de base de datos")
    print("=" * 52)

    db_url  = os.getenv("DATABASE_URL", "(no configurada)")
    db_host = "Railway (PRODUCCIÓN)" if "railway" in db_url.lower() else "local"
    print(f"\n  Conectando a: {db_host}...\n")

    # Crear tablas nuevas si no existen (modelos actuales). Defensivo: un fallo acá
    # tampoco debe impedir el arranque.
    print("Verificando esquema...")
    try:
        Base.metadata.create_all(bind=engine)
        print("  ✓ Esquema verificado\n")
    except Exception as e:
        print(f"  ✗ create_all falló (se continúa): {e}\n")

    all_migrations = MIGRATIONS_LEGACY + MIGRATIONS_NORMALIZACION + MIGRATIONS_RAZONES_SOCIALES + MIGRATIONS_ORDENES + MIGRATIONS_SPLIT_MARCAS + MIGRATIONS_DEDUP_RAZONES + MIGRATIONS_RESPONSABLE + MIGRATIONS_V2 + MIGRATIONS_ENVASES + MIGRATIONS_RS_NUMERO + MIGRATIONS_FUZZY + MIGRATIONS_MAQUINA_PRODUCTO + MIGRATIONS_EXPANSION_BASE + MIGRATIONS_EXPANSION_MODULOS + MIGRATIONS_EXPANSION_OT + MIGRATIONS_EXPANSION_SEEDS + MIGRATIONS_SEQ_RESYNC + MIGRATIONS_PRODUCTO_UBICACION + MIGRATIONS_FACTURAS + MIGRATIONS_RS_DATOS + MIGRATIONS_OT_MAQUINA_IMPRESION + MIGRATIONS_OT_METROS_EXTRUSION + MIGRATIONS_OT_TROQUELADO_CIERRE + MIGRATIONS_PLAN_SIN_MAQUINA + MIGRATIONS_OT_CIERRE + MIGRATIONS_OT_PLAZOS + MIGRATIONS_OT_VERIFICACION + MIGRATIONS_OT_REHACER + MIGRATIONS_COBRANZAS + MIGRATIONS_MAQUINA_FICHA_COLORES + MIGRATIONS_MAQUINA_FICHA_TIPO + MIGRATIONS_OT_MAQUINA_IMPRESION_ID + MIGRATIONS_PARAMETROS + MIGRATIONS_FOTOS_PRESENTACION + MIGRATIONS_BORRADO_LOGICO + MIGRATIONS_FOTO_MARCA + MIGRATIONS_ESCANEO_TESIS + MIGRATIONS_VISTAS_PANEL

    aplicadas = 0
    salteadas = 0
    fallidas  = 0

    with engine.connect() as conn:
        # Tracking: saltear las migraciones ya aplicadas → re-runs = no-op real.
        try:
            _ensure_tracking_table(conn)
            ya_aplicadas = {
                r[0] for r in conn.execute(text("SELECT nombre FROM schema_migrations")).fetchall()
            }
        except Exception as e:
            print(f"  ⚠  No se pudo leer schema_migrations (se intentarán todas): {e}")
            ya_aplicadas = set()

        for name, sql in all_migrations:
            if name in ya_aplicadas:
                salteadas += 1
                continue
            try:
                conn.execute(text(sql))
                conn.execute(
                    text("INSERT INTO schema_migrations (nombre) VALUES (:n) ON CONFLICT (nombre) DO NOTHING"),
                    {"n": name},
                )
                conn.commit()
                ya_aplicadas.add(name)
                aplicadas += 1
                print(f"  ✓ {name}")
            except Exception as e:
                # NO se relanza: un fallo de migración NO debe tumbar el arranque.
                conn.rollback()
                fallidas += 1
                print(f"  ✗ {name}: {e}")
                print("     ↳ se omite y se continúa")

    # ── Seed de roles RBAC por defecto (idempotente) ──
    try:
        from sqlalchemy.orm import Session as _Session
        from models import Role
        from core import rbac
        with _Session(bind=engine) as s:
            existentes = {r.clave for r in s.query(Role).all()}
            creados = 0
            for rd in rbac.ROLES_DEFAULT:
                if rd["clave"] not in existentes:
                    s.add(Role(
                        clave=rd["clave"], nombre=rd["nombre"],
                        vistas=rd["vistas"], acciones=rd["acciones"], protegido=rd["protegido"],
                    ))
                    creados += 1
            if creados:
                s.commit()
            print(f"Roles RBAC: {creados} sembrados, {len(existentes)} ya estaban.")
    except Exception as e:  # noqa: BLE001 — no debe tumbar el arranque
        print(f"  ✗ seed de roles falló (se continúa): {e}")

    print(f"\nMigraciones: {aplicadas} aplicadas, {salteadas} ya estaban, {fallidas} con error.")
    print("=" * 52)


if __name__ == "__main__":
    # El arranque nunca debe caerse por migraciones (Procfile: migrate && uvicorn).
    # Los errores por migración ya se capturan y omiten dentro de run_migrations();
    # este try extra cubre fallos de conexión para que uvicorn igual levante.
    try:
        run_migrations()
    except Exception as e:
        print(f"\n⚠  Error no fatal en migraciones (se continúa para no bloquear el arranque): {e}")
    sys.exit(0)
