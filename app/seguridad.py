"""Claves, HMAC, cifrado, códigos aleatorios, sesión y roles."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from typing import Any, Callable, Dict, Optional

from cryptography.fernet import Fernet
from fastapi import Depends, Header

from app.base import RAIZ, obtener_conexion

ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"  # sin 0/O ni 1/I/L
DURACION_SESION = 12 * 3600
# usuario -> (rol, nombre visible, variable con la clave)
USUARIOS = {
    "gestor": ("gestor", "Gestor de demostración", "CLAVE_GESTOR"),
    "operador": ("operador", "Operador 07", "CLAVE_OPERADOR"),
    "tercero": ("tercero", "Tercero de demostración", "CLAVE_TERCERO"),
}


class ErrorApp(Exception):
    """Error que la persona puede entender. main.py le da la forma del contrato."""

    def __init__(self, codigo: str, mensaje: str, estado: int = 400):
        super().__init__(mensaje)
        self.codigo, self.mensaje, self.estado = codigo, mensaje, estado


def cargar_env() -> None:
    """Lee .env sin reemplazar lo que ya esté en el entorno."""
    ruta = RAIZ / ".env"
    if not ruta.exists():
        return
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        nombre, signo, valor = linea.strip().partition("=")
        if signo and not nombre.startswith("#") and valor.strip():
            os.environ.setdefault(nombre.strip(), valor.strip())


def _clave(nombre: str) -> bytes:
    valor = os.environ.get(nombre)
    if not valor:
        raise RuntimeError(
            "Falta %s. Ejecuta: python -m app.configurar" % nombre)
    return valor.encode()


def normalizar(texto: str) -> str:
    """Mayúsculas y solo letras y números: FIC-000123 y fic 000123 son iguales."""
    return "".join(c for c in texto.upper() if c.isalnum())


def huella(tipo: str, valor: str) -> str:
    """HMAC-SHA256. `tipo` separa usos: 'documento', 'telefono', 'consulta'..."""
    mensaje = (tipo + ":" + normalizar(valor)).encode()
    return hmac.new(_clave("HMAC_KEY"), mensaje, hashlib.sha256).hexdigest()


def cifrar(texto: str) -> str:
    return Fernet(_clave("CIFRADO_KEY")).encrypt(texto.encode()).decode()


def descifrar(texto: str) -> str:
    return Fernet(_clave("CIFRADO_KEY")).decrypt(texto.encode()).decode()


def nuevo_codigo_consulta(prefijo: str = "TC") -> str:
    letras = [secrets.choice(ALFABETO) for _ in range(8)]
    return "%s-%s-%s" % (prefijo, "".join(letras[:4]), "".join(letras[4:]))


def nuevo_codigo_entrega() -> str:
    return "%06d" % secrets.randbelow(1000000)


def huella_entrega(entrega_id: int, codigo: str) -> str:
    """Atada a la entrega: el código de una no sirve en otra."""
    return huella("entrega-%d" % entrega_id, codigo)


def _firma(cuerpo: str) -> str:
    return hmac.new(_clave("HMAC_KEY"), b"sesion:" + cuerpo.encode(), hashlib.sha256).hexdigest()


def crear_token(usuario: str, solicitud_id: Optional[int] = None) -> str:
    """Solo se llama después del segundo paso. `p` deja sin valor las sesiones de un solo paso."""
    datos = {"u": usuario, "s": solicitud_id, "p": 2, "x": int(time.time()) + DURACION_SESION}
    cuerpo = base64.urlsafe_b64encode(json.dumps(datos).encode()).decode()
    return cuerpo + "." + _firma(cuerpo)


def leer_token(token: str) -> Optional[Dict[str, Any]]:
    cuerpo, _, firma = token.partition(".")
    if not hmac.compare_digest(_firma(cuerpo).encode(), firma.encode()):
        return None
    datos = json.loads(base64.urlsafe_b64decode(cuerpo))
    if datos.get("p") != 2 or datos["x"] < time.time():
        return None
    if datos["u"] == "comerciante":
        return {"usuario": "comerciante", "rol": "comerciante", "nombre": "Comerciante", "solicitud": datos["s"]}
    if datos["u"] not in USUARIOS:
        return None
    rol, nombre, _ = USUARIOS[datos["u"]]
    return {"usuario": datos["u"], "rol": rol, "nombre": nombre}


def requiere_rol(rol: str) -> Callable[..., Dict[str, Any]]:
    """Dependencia: usuario=Depends(requiere_rol('gestor')). Un rol no hereda de otro."""

    def revisar(authorization: str = Header(default="")) -> Dict[str, Any]:
        tipo, _, token = authorization.partition(" ")
        usuario = leer_token(token) if tipo.lower() == "bearer" else None
        if usuario is None:
            raise ErrorApp("sin_sesion", "Inicie sesión para continuar.", 401)
        if usuario["rol"] != rol:
            raise ErrorApp("sin_permiso", "Su rol no permite hacer esto.", 403)
        return usuario

    return revisar


def solicitud_actual(
    x_codigo: str = Header(default=""),
    authorization: str = Header(default=""),
    con: sqlite3.Connection = Depends(obtener_conexion),
) -> sqlite3.Row:
    """Dependencia: la solicitud de quien entró con celular y clave.

    X-Codigo queda para quien se registró sin celular. Si hay cuenta, el código solo no abre.
    """
    if authorization:
        usuario = requiere_rol("comerciante")(authorization)
        fila = con.execute("SELECT * FROM solicitud WHERE id = ?", (usuario["solicitud"],)).fetchone()
        if fila is None:
            raise ErrorApp("sin_sesion", "Entre de nuevo, por favor.", 401)
        return fila
    fila = None
    if x_codigo:
        fila = con.execute("SELECT * FROM solicitud WHERE codigo_hash = ?",
                           (huella("consulta", x_codigo),)).fetchone()
    if fila is None:
        raise ErrorApp("codigo_no_encontrado", "No encontramos ese código. Revíselo.", 404)
    if con.execute("SELECT 1 FROM cuenta WHERE solicitud_id = ?", (fila["id"],)).fetchone():
        raise ErrorApp("pide_ingreso", "Esta solicitud está protegida. Entre con su celular y su clave.", 401)
    return fila
