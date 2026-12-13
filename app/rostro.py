"""Entrar con la cara o la huella: llaves de acceso del equipo (WebAuthn).

El equipo reconoce a la persona y firma un reto. Aquí solo llega la firma:
la cara y la huella nunca salen del equipo, y YANA no las recibe ni las guarda.
"""
import base64
import hashlib
import json
import sqlite3
from typing import Any, Dict
from urllib.parse import urlsplit

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, Field

from app.base import anotar, obtener_conexion, transaccion
from app.ingreso import _crear_reto, _leer_reto
from app.seguridad import USUARIOS, ErrorApp, crear_token, huella, leer_token

router = APIRouter(prefix="/rostro")
TEXTO = Field(max_length=4000)


class Nueva(BaseModel):
    reto: str = TEXTO
    id: str = TEXTO
    clave_publica: str = TEXTO
    datos: str = TEXTO
    cliente: str = TEXTO


class Firma(BaseModel):
    reto: str = TEXTO
    id: str = TEXTO
    datos: str = TEXTO
    cliente: str = TEXTO
    firma: str = TEXTO


def _error() -> ErrorApp:
    return ErrorApp("rostro_invalido", "No pudimos reconocerle. Entre con su clave.", 401)


def _bytes(texto: str) -> bytes:
    try:
        return base64.b64decode(texto, altchars=b"-_", validate=True)
    except ValueError:
        raise _error()


def _titular(authorization: str = Header(default="")) -> Dict[str, Any]:
    u = leer_token(authorization.partition(" ")[2])
    if u is None:
        raise ErrorApp("sin_sesion", "Inicie sesión para continuar.", 401)
    return u


def _sujeto(u: Dict[str, Any]) -> str:
    return "solicitud:%d" % u["solicitud"] if u["rol"] == "comerciante" else u["usuario"]


def _revisar(reto: str, tipo: str, cliente: bytes, datos: bytes, request: Request) -> str:
    """Comprueba reto, sitio, presencia y reconocimiento. Devuelve el origen."""
    try:
        c = json.loads(cliente)
        origen, dicho = c["origin"], c["challenge"]
        bien = c["type"] == tipo
    except (ValueError, KeyError, TypeError):
        raise _error()
    esperado = base64.urlsafe_b64encode(reto.encode()).decode().rstrip("=")
    sitio = urlsplit(str(origen))
    if (not bien or dicho != esperado or sitio.netloc != request.headers.get("host")
            or len(datos) < 37 or datos[:32] != hashlib.sha256((sitio.hostname or "").encode()).digest()
            or datos[32] & 5 != 5):  # 1: presente, 4: reconocida por cara, huella o PIN del equipo
        raise _error()
    return str(origen)


def _gastar(con: sqlite3.Connection, reto: str) -> None:
    if con.execute("UPDATE reto SET usado = 1 WHERE id_hash = ? AND usado = 0", (huella("reto", reto),)).rowcount != 1:
        raise _error()


@router.post("/crear")
def crear(con: sqlite3.Connection = Depends(obtener_conexion), u: Dict[str, Any] = Depends(_titular)) -> Dict[str, str]:
    return {"reto": _crear_reto(con, "rostro_crear", _sujeto(u)), "usuario": _sujeto(u), "nombre": u["nombre"]}


@router.post("/guardar")
def guardar(d: Nueva, request: Request, con: sqlite3.Connection = Depends(obtener_conexion),
            u: Dict[str, Any] = Depends(_titular)) -> Dict[str, bool]:
    r = _leer_reto(con, d.reto)
    if r["tipo"] != "rostro_crear" or r["sujeto"] != _sujeto(u):
        raise _error()
    origen = _revisar(d.reto, "webauthn.create", _bytes(d.cliente), _bytes(d.datos), request)
    try:
        clave = serialization.load_der_public_key(_bytes(d.clave_publica))
    except Exception:
        raise _error()
    if not isinstance(clave, (ec.EllipticCurvePublicKey, rsa.RSAPublicKey)):
        raise _error()
    with transaccion(con):
        _gastar(con, d.reto)
        if con.execute("INSERT OR IGNORE INTO llave_acceso (id, sujeto, clave_publica, origen, contador) VALUES (?,?,?,?,?)",
                       (d.id, r["sujeto"], d.clave_publica, origen,
                        int.from_bytes(_bytes(d.datos)[33:37], "big"))).rowcount != 1:
            raise _error()
        anotar(con, u["usuario"], "rostro_activado", r["sujeto"] if ":" in r["sujeto"] else "usuario:" + r["sujeto"])
    return {"activado": True}


@router.post("/entrar")
def entrar(con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    return {"reto": _crear_reto(con, "rostro_entrar", "")}


@router.post("/verificar")
def verificar(d: Firma, request: Request, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    if _leer_reto(con, d.reto)["tipo"] != "rostro_entrar":
        raise _error()
    llave = con.execute("SELECT * FROM llave_acceso WHERE id = ?", (d.id,)).fetchone()
    cliente, datos = _bytes(d.cliente), _bytes(d.datos)
    if llave is None or _revisar(d.reto, "webauthn.get", cliente, datos, request) != llave["origen"]:
        raise _error()
    clave = serialization.load_der_public_key(_bytes(llave["clave_publica"]))
    firmado = datos + hashlib.sha256(cliente).digest()
    try:
        if isinstance(clave, ec.EllipticCurvePublicKey):
            clave.verify(_bytes(d.firma), firmado, ec.ECDSA(hashes.SHA256()))
        else:
            clave.verify(_bytes(d.firma), firmado, padding.PKCS1v15(), hashes.SHA256())
    except InvalidSignature:
        raise _error()
    contador = int.from_bytes(datos[33:37], "big")
    with transaccion(con):
        _gastar(con, d.reto)
        # Muchos equipos siempre mandan 0. Si cuentan, el número debe subir: si no, hay una copia.
        if con.execute("UPDATE llave_acceso SET contador = ? WHERE id = ? AND ((contador = 0 AND ? = 0) OR contador < ?)",
                       (contador, d.id, contador, contador)).rowcount != 1:
            raise _error()
        sujeto = llave["sujeto"]
        es_comerciante = sujeto.startswith("solicitud:")
        anotar(con, "comerciante" if es_comerciante else sujeto, "ingreso_rostro",
               sujeto if es_comerciante else "usuario:" + sujeto)
    if es_comerciante:
        return {"token": crear_token("comerciante", int(sujeto.split(":")[1])), "rol": "comerciante", "nombre": "Comerciante"}
    if sujeto not in USUARIOS:  # llave de una cuenta que ya no existe
        raise _error()
    return {"token": crear_token(sujeto), "rol": USUARIOS[sujeto][0], "nombre": USUARIOS[sujeto][1], "usuario": sujeto}
