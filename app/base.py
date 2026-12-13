"""Base de datos: tablas, conexión, transacciones y bitácora de solo inserción."""
import os
import sqlite3
import ssl
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator, Optional

RAIZ = Path(__file__).resolve().parent.parent


def _contexto_https():
    """Certificados del sistema más los de certifi (viene en requirements).
    En algunos Mac, Python no trae certificados y toda consulta a datos.gov.co falla."""
    contexto = ssl.create_default_context()
    try:
        import certifi
        contexto.load_verify_locations(certifi.where())
    except (ImportError, OSError, ssl.SSLError):
        pass
    return contexto


ssl._create_default_https_context = _contexto_https
ZONA = timezone(timedelta(hours=-5))  # Colombia no cambia de hora
CIUDADES = ("cali", "pereira", "manizales")

ESQUEMA = """
CREATE TABLE IF NOT EXISTS persona (
  id INTEGER PRIMARY KEY,
  documento_hmac TEXT,               -- sin UNIQUE: nunca se unen personas solas
  telefono_hmac TEXT,
  telefono_cifrado TEXT,
  nombre_ficticio TEXT NOT NULL,
  autorizacion_fecha TEXT,
  tipo_documento TEXT                -- CC, CE, PPT o TI
);
CREATE INDEX IF NOT EXISTS persona_documento ON persona(documento_hmac);
CREATE INDEX IF NOT EXISTS persona_telefono ON persona(telefono_hmac);

CREATE TABLE IF NOT EXISTS registro_fuente (
  id INTEGER PRIMARY KEY,
  persona_id INTEGER NOT NULL REFERENCES persona(id),
  fuente TEXT NOT NULL,
  ciudad TEXT NOT NULL,
  tipo_negocio TEXT,
  tipo_apoyo TEXT,
  fecha_corte TEXT,
  referencia TEXT NOT NULL,          -- ID estable del origen: ciudad + ID de la fuente o huella del documento
  huella_contenido TEXT,             -- HMAC del contenido de la fila: detecta reenvíos idénticos y correcciones
  version INTEGER NOT NULL DEFAULT 1,
  carga_id INTEGER,                  -- última carga que lo creó o corrigió
  actualizado TEXT,
  UNIQUE (fuente, referencia)
);

CREATE TABLE IF NOT EXISTS registro_version (  -- cada versión de una fila de origen, sin datos personales
  id INTEGER PRIMARY KEY,
  registro_id INTEGER NOT NULL REFERENCES registro_fuente(id),
  version INTEGER NOT NULL,
  huella_contenido TEXT NOT NULL,
  carga_id INTEGER,
  fecha TEXT NOT NULL,
  cambios TEXT NOT NULL              -- lista JSON de campos que cambiaron (nunca sus valores personales)
);

CREATE TABLE IF NOT EXISTS programa (
  id INTEGER PRIMARY KEY,
  ciudad TEXT NOT NULL CHECK (ciudad IN ('cali','pereira','manizales')),
  nombre TEXT NOT NULL,
  reglas TEXT NOT NULL DEFAULT '',
  fecha_limite TEXT NOT NULL,        -- AAAA-MM-DD; después vence el código
  para_informales INTEGER NOT NULL DEFAULT 0,
  destinado INTEGER NOT NULL,
  retirado INTEGER NOT NULL DEFAULT 0 CHECK (retirado >= 0),
  aprobado_sin_retirar INTEGER NOT NULL DEFAULT 0 CHECK (aprobado_sin_retirar >= 0),
  reserva INTEGER NOT NULL DEFAULT 0 CHECK (reserva >= 0),
  sin_asignar INTEGER NOT NULL DEFAULT 0 CHECK (sin_asignar >= 0),
  quien_da TEXT,                     -- alcaldia, gobernacion, nacion, privado
  como_llega TEXT,                   -- billetera, efectivo, transferencia, especie
  CHECK (destinado = retirado + aprobado_sin_retirar + reserva + sin_asignar)
);

CREATE TABLE IF NOT EXISTS solicitud (
  id INTEGER PRIMARY KEY,
  persona_id INTEGER NOT NULL REFERENCES persona(id),
  codigo_hash TEXT NOT NULL UNIQUE,
  codigo_cifrado TEXT NOT NULL,      -- para repetir la respuesta si se reenvía
  ciudad TEXT NOT NULL CHECK (ciudad IN ('cali','pereira','manizales')),
  barrio TEXT,
  tipo_negocio TEXT NOT NULL,
  perdida TEXT,
  tipo_apoyo TEXT NOT NULL,
  programa_id INTEGER REFERENCES programa(id),
  estado TEXT NOT NULL DEFAULT 'recibida'
    CHECK (estado IN ('recibida','en_revision','aprobada','no_aprobada')),
  motivo TEXT,
  clave_idempotencia TEXT NOT NULL UNIQUE,
  creada TEXT NOT NULL,
  decidida TEXT,
  decidida_por TEXT,
  enfoque_cifrado TEXT,              -- respuestas opcionales de enfoque diferencial (JSON cifrado)
  forma_venta TEXT,                  -- ambulante, estacionario o tienda
  personas_hogar TEXT                -- cuántas personas viven del negocio: 1, 2_3, 4_5, 6_mas
);

CREATE TABLE IF NOT EXISTS alerta_duplicado (
  id INTEGER PRIMARY KEY,
  solicitud_id INTEGER NOT NULL REFERENCES solicitud(id),
  nivel TEXT NOT NULL CHECK (nivel IN ('alta','media','baja')),
  motivo TEXT NOT NULL,
  fuentes TEXT NOT NULL,             -- lista JSON
  revision TEXT
);

CREATE TABLE IF NOT EXISTS entrega (
  id INTEGER PRIMARY KEY,
  solicitud_id INTEGER NOT NULL UNIQUE REFERENCES solicitud(id), -- reclamar no crea otro pago
  valor_aprobado INTEGER NOT NULL CHECK (valor_aprobado > 0),
  valor_preparado INTEGER,
  lugar_preparado TEXT,
  valor_reportado INTEGER,
  codigo_hash TEXT NOT NULL,
  codigo_cifrado TEXT NOT NULL,      -- solo se descifra para su dueño
  codigo_usado TEXT,                 -- fecha de uso
  intentos_fallidos INTEGER NOT NULL DEFAULT 0,
  vence TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'por_retirar' CHECK (estado IN
    ('por_retirar','reportada','confirmada','en_disputa','sin_respuesta',
     'vencida','entrega_comprobada','entrega_no_comprobada')),
  clave_idempotencia TEXT UNIQUE,
  payload_hmac TEXT,
  creada TEXT NOT NULL,
  reportada TEXT
);

CREATE TABLE IF NOT EXISTS retiro (
  id INTEGER PRIMARY KEY,
  entrega_id INTEGER NOT NULL REFERENCES entrega(id),
  fecha TEXT NOT NULL,
  valor INTEGER,
  lugar TEXT,
  operador_id TEXT NOT NULL,
  prueba TEXT NOT NULL CHECK (prueba IN ('codigo','firma_testigo','ninguna')),
  motivo_sin_codigo TEXT,
  recibo TEXT,
  resultado TEXT NOT NULL CHECK (resultado IN ('retirado','rechazado','vencido'))
);

CREATE TABLE IF NOT EXISTS testimonio (
  id INTEGER PRIMARY KEY,
  entrega_id INTEGER NOT NULL REFERENCES entrega(id),
  fecha TEXT NOT NULL,
  canal TEXT NOT NULL CHECK (canal IN ('boton','texto','voz')),
  recibio TEXT CHECK (recibio IN ('si','parcial','no')),
  valor_recibido INTEGER,
  le_cobraron INTEGER NOT NULL DEFAULT 0,
  valor_cobrado INTEGER,
  confirmado_por_persona INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS caso (
  id INTEGER PRIMARY KEY,
  entrega_id INTEGER NOT NULL UNIQUE REFERENCES entrega(id),
  estado TEXT NOT NULL DEFAULT 'abierto'
    CHECK (estado IN ('abierto','en_revision','respondido','escalado','resuelto')),
  motivos TEXT NOT NULL,             -- lista JSON
  quien_prueba TEXT NOT NULL CHECK (quien_prueba IN ('entidad','ambas')),
  responsable TEXT NOT NULL,
  fecha_limite TEXT NOT NULL,
  creado TEXT NOT NULL,
  respuesta TEXT,
  prueba_aportada TEXT,
  decision TEXT,
  motivo_decision TEXT,
  decidido_por TEXT,
  resuelto TEXT
);

CREATE TABLE IF NOT EXISTS carga_fuente (  -- cada archivo cargado y sus filas rechazadas (RF-11, RF-29)
  id INTEGER PRIMARY KEY,
  fuente TEXT NOT NULL,
  cargado TEXT NOT NULL,
  por TEXT NOT NULL,
  leidas INTEGER NOT NULL,
  importadas INTEGER NOT NULL,
  errores TEXT NOT NULL,               -- lista JSON: fila y motivo, sin datos personales
  nuevas INTEGER, sin_cambios INTEGER, corregidas INTEGER,
  autoriza_referencia TEXT,           -- convenio, acta o resolución que autoriza usar los datos
  proposito TEXT                      -- para qué se autorizó
);

CREATE TABLE IF NOT EXISTS reporte_ciudadano (
  id INTEGER PRIMARY KEY,
  codigo_hash TEXT NOT NULL UNIQUE,
  ciudad TEXT NOT NULL,
  tipo TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'recibido',
  creado TEXT NOT NULL,
  respuesta TEXT,
  actualizado TEXT,
  clave_idempotencia TEXT,             -- un reenvío por falla de red no crea otro reporte
  codigo_cifrado TEXT
);

CREATE TABLE IF NOT EXISTS bitacora (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL,
  actor TEXT NOT NULL,
  accion TEXT NOT NULL,
  referencia TEXT NOT NULL,
  motivo TEXT
);

CREATE TABLE IF NOT EXISTS cuenta (       -- acceso del comerciante; se borra entera a pedido suyo
  id INTEGER PRIMARY KEY AUTOINCREMENT,    -- un número borrado no se reutiliza: su sesión no abre otra cuenta
  telefono_hmac TEXT NOT NULL UNIQUE,
  nombre_cifrado TEXT NOT NULL,
  clave_sal TEXT NOT NULL,
  clave_hash TEXT NOT NULL,
  rostro_cifrado TEXT NOT NULL,            -- dato sensible: 128 números, nunca la foto
  creada TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cuenta_solicitud (  -- «mis solicitudes»: la persona no tiene que recordar el código
  cuenta_id INTEGER NOT NULL REFERENCES cuenta(id) ON DELETE CASCADE,
  solicitud_id INTEGER NOT NULL REFERENCES solicitud(id),
  creada TEXT NOT NULL,
  PRIMARY KEY (cuenta_id, solicitud_id)
);

-- Datos reales: no se relaciona con ninguna otra tabla.
CREATE TABLE IF NOT EXISTS contrato_publico (
  id_contrato TEXT NOT NULL,
  entidad TEXT,
  ciudad TEXT,
  fecha_firma TEXT,
  valor INTEGER,
  estado TEXT,
  objeto TEXT,
  fuente TEXT NOT NULL,
  fecha_consulta TEXT NOT NULL,
  PRIMARY KEY (fuente, id_contrato)
);

CREATE TRIGGER IF NOT EXISTS bitacora_no_editar BEFORE UPDATE ON bitacora
BEGIN SELECT RAISE(ABORT, 'La bitacora no se edita'); END;
CREATE TRIGGER IF NOT EXISTS bitacora_no_borrar BEFORE DELETE ON bitacora
BEGIN SELECT RAISE(ABORT, 'La bitacora no se borra'); END;
CREATE TRIGGER IF NOT EXISTS retiro_no_editar BEFORE UPDATE ON retiro
BEGIN SELECT RAISE(ABORT, 'El historial de retiros no se edita'); END;
CREATE TRIGGER IF NOT EXISTS retiro_no_borrar BEFORE DELETE ON retiro
BEGIN SELECT RAISE(ABORT, 'El historial de retiros no se borra'); END;

-- Cada entrega reportada cae en un solo grupo: por eso las cifras siempre suman.
CREATE VIEW IF NOT EXISTS semaforo_entrega AS
SELECT e.id AS entrega_id, s.ciudad AS ciudad, s.programa_id AS programa_id,
  CASE
    WHEN c.estado = 'resuelto' THEN 'resueltos'
    WHEN e.estado = 'en_disputa' THEN 'en_disputa'
    WHEN e.estado = 'confirmada' THEN 'confirmados'
    WHEN e.estado IN ('entrega_comprobada','entrega_no_comprobada') THEN 'resueltos'
    ELSE 'pendientes'
  END AS grupo
FROM entrega e
JOIN solicitud s ON s.id = e.solicitud_id
LEFT JOIN caso c ON c.entrega_id = e.id
WHERE e.estado NOT IN ('por_retirar','vencida');
"""


_ATRASO_EJEMPLOS = [0.0]  # horas; solo lo usa la siembra de ejemplos al encender


@contextmanager
def reloj_de_ejemplo(horas_atras: float):
    """Solo para sembrar ejemplos: lo que se crea adentro queda con una fecha pasada.
    Así los ejemplos no se editan después (el historial de retiros no se edita)."""
    _ATRASO_EJEMPLOS[0] = horas_atras
    try:
        yield
    finally:
        _ATRASO_EJEMPLOS[0] = 0.0


def ahora() -> str:
    return (datetime.now(ZONA) - timedelta(hours=_ATRASO_EJEMPLOS[0])).isoformat(timespec="seconds")


def ruta_db() -> str:
    return os.environ.get("DB_PATH") or str(RAIZ / "testimonioco.db")


def conectar(ruta: Optional[str] = None) -> sqlite3.Connection:
    """Cada sentencia suelta se guarda sola; para agrupar varias, usa transaccion()."""
    con = sqlite3.connect(
        ruta or ruta_db(), timeout=10, isolation_level=None, check_same_thread=False
    )
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


# Quién da el apoyo y cómo le llega a la persona (sin cuenta bancaria). Ejemplos: las alcaldías anunciaron estos fondos.
QUIEN_DA = {"alcaldia": "Alcaldía", "gobernacion": "Gobernación", "nacion": "Gobierno nacional", "privado": "Empresa privada o fundación"}
COMO_LLEGA = {"billetera": "Billetera digital en el celular (no necesita cuenta bancaria)", "efectivo": "Efectivo en un punto de entrega",
              "transferencia": "Transferencia a una cuenta", "especie": "En especie (mercancía, herramientas o materiales)"}
PROGRAMA_ORIGEN = {"cali": ("alcaldia", "billetera"), "pereira": ("alcaldia", "efectivo"), "manizales": ("alcaldia", "especie")}


def crear_tablas(con: sqlite3.Connection) -> None:
    con.executescript(ESQUEMA)
    columnas = {fila[1] for fila in con.execute("PRAGMA table_info(persona)")}
    if "tipo_documento" not in columnas:  # bases creadas antes de este campo
        con.execute("ALTER TABLE persona ADD COLUMN tipo_documento TEXT")
    columnas = {fila[1] for fila in con.execute("PRAGMA table_info(reporte_ciudadano)")}
    for nueva in ("respuesta", "actualizado", "clave_idempotencia", "codigo_cifrado"):  # bases creadas antes de la gestión de reportes
        if nueva not in columnas:
            con.execute("ALTER TABLE reporte_ciudadano ADD COLUMN %s TEXT" % nueva)
    columnas = {fila[1] for fila in con.execute("PRAGMA table_info(registro_fuente)")}
    for nueva, tipo in (("huella_contenido", "TEXT"), ("version", "INTEGER NOT NULL DEFAULT 1"), ("carga_id", "INTEGER"), ("actualizado", "TEXT")):
        if nueva not in columnas:  # bases creadas antes del versionado de cargas
            con.execute("ALTER TABLE registro_fuente ADD COLUMN %s %s" % (nueva, tipo))
    # Referencias viejas («archivo:fila») pasan a la estable («ciudad:doc:huella»): reenviar el archivo ya no duplica.
    con.execute("UPDATE OR IGNORE registro_fuente SET referencia = ciudad || ':doc:' || "
                "(SELECT substr(p.documento_hmac, 1, 24) FROM persona p WHERE p.id = registro_fuente.persona_id) "
                "WHERE referencia NOT LIKE '%:doc:%' AND referencia NOT LIKE '%:id:%'")
    columnas = {fila[1] for fila in con.execute("PRAGMA table_info(carga_fuente)")}
    for nueva, tipo in (("nuevas", "INTEGER"), ("sin_cambios", "INTEGER"), ("corregidas", "INTEGER"),
                        ("autoriza_referencia", "TEXT"), ("proposito", "TEXT")):
        if nueva not in columnas:
            con.execute("ALTER TABLE carga_fuente ADD COLUMN %s %s" % (nueva, tipo))
    columnas = {fila[1] for fila in con.execute("PRAGMA table_info(solicitud)")}
    if "enfoque_cifrado" not in columnas:  # bases creadas antes del enfoque diferencial
        con.execute("ALTER TABLE solicitud ADD COLUMN enfoque_cifrado TEXT")
    for nueva in ("forma_venta", "personas_hogar"):  # bases creadas antes de caracterizar el negocio
        if nueva not in columnas:
            con.execute("ALTER TABLE solicitud ADD COLUMN %s TEXT" % nueva)
    columnas = {fila[1] for fila in con.execute("PRAGMA table_info(programa)")}
    for nueva in ("quien_da", "como_llega"):  # bases creadas antes de decir quién da el apoyo y cómo llega
        if nueva not in columnas:
            con.execute("ALTER TABLE programa ADD COLUMN %s TEXT" % nueva)
    for ciudad, (quien, como) in PROGRAMA_ORIGEN.items():
        con.execute("UPDATE programa SET quien_da = COALESCE(quien_da, ?), como_llega = COALESCE(como_llega, ?) WHERE ciudad = ?",
                    (quien, como, ciudad))
    columnas = {fila[1] for fila in con.execute("PRAGMA table_info(entrega)")}
    if "payload_hmac" not in columnas:
        con.execute("ALTER TABLE entrega ADD COLUMN payload_hmac TEXT")


@contextmanager
def transaccion(con: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """Todo o nada. Bloquea la escritura desde el inicio para evitar carreras.

    Si ya hay una transacción abierta, se suma a ella.
    """
    if con.in_transaction:
        yield con
        return
    con.execute("BEGIN IMMEDIATE")
    try:
        yield con
    except BaseException:
        con.execute("ROLLBACK")
        raise
    con.execute("COMMIT")


def obtener_conexion() -> Iterator[sqlite3.Connection]:
    """Dependencia de FastAPI: con=Depends(obtener_conexion)."""
    con = conectar()
    try:
        yield con
    finally:
        con.close()


def anotar(con: sqlite3.Connection, actor: str, accion: str, referencia: str,
           motivo: Optional[str] = None) -> None:
    """Agrega una línea a la bitácora. No pongas nombres, documentos ni códigos."""
    con.execute(
        "INSERT INTO bitacora (fecha, actor, accion, referencia, motivo) VALUES (?,?,?,?,?)",
        (ahora(), actor, accion, referencia, motivo),
    )
