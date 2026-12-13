"""Ingreso en dos pasos: algo que la persona sabe (clave) y algo que tiene (celular).

El SMS es SIMULADO: no hay proveedor y el código vuelve en `sms_prueba`.
La app autenticadora es real (TOTP, RFC 6238). Con SMS_PRUEBA=0 solo queda ella.
"""
import base64
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import struct
import time
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from typing_extensions import Literal

from app.base import anotar, obtener_conexion, transaccion
from app.seguridad import (USUARIOS, ErrorApp, cifrar, crear_token, descifrar,
                           huella, nuevo_codigo_entrega)

router = APIRouter()

VIGENCIA = 5 * 60          # segundos que sirve un código
MAX_FALLOS = 5             # sumando claves y códigos errados
BLOQUEO = 15 * 60
VUELTAS = 200000


def normalizar_celular(v: str) -> str:
    """Igual que el registro: FIC-3000001 (prueba) o celular de 10 dígitos que empieza en 3."""
    v = v.strip().upper()
    if re.fullmatch(r"FIC-\d{7}", v):
        return v
    n = re.sub(r"^(\+?57)(?=3\d{9}$)", "", re.sub(r"[\s\-().]", "", v))
    if not re.fullmatch(r"3\d{9}", n):
        raise ValueError("El celular debe tener 10 dígitos y empezar por 3.")
    return n


def normalizar_documento(v: str) -> str:
    v = v.strip().upper()
    if re.fullmatch(r"FIC-\d{6}", v):
        return v
    n = re.sub(r"[\s.\-]", "", v)
    if not (n.isdigit() and 6 <= len(n) <= 11):
        raise ValueError("Revise el número de documento.")
    return n
CLAVE = r"^\d{4}$"


# ---------- intentos ----------
def contar_intento(con: sqlite3.Connection, llave: str) -> None:
    """Cuenta el intento ANTES de revisarlo: así dos intentos a la vez también suman."""
    momento = time.time()
    with transaccion(con):
        f = con.execute("SELECT * FROM intento_ingreso WHERE llave = ?", (llave,)).fetchone()
        if f and f["bloqueado_hasta"] and f["bloqueado_hasta"] > momento:
            raise ErrorApp("bloqueado", "Hubo muchos intentos. Espere 15 minutos, por favor.", 429)
        fallos = 1 if f is None or f["bloqueado_hasta"] else f["fallos"] + 1
        con.execute("INSERT OR REPLACE INTO intento_ingreso (llave, fallos, bloqueado_hasta) VALUES (?,?,?)",
                    (llave, fallos, momento + BLOQUEO if fallos >= MAX_FALLOS else None))


def devolver_intento(con: sqlite3.Connection, llave: str) -> None:
    """La clave estaba bien. Los fallos anteriores siguen contando hasta terminar el ingreso."""
    con.execute("UPDATE intento_ingreso SET fallos = fallos - 1, bloqueado_hasta = NULL WHERE llave = ?", (llave,))


# ---------- clave de 4 números ----------
def revisar_clave_nueva(clave: str) -> None:
    pasos = {int(b) - int(a) for a, b in zip(clave, clave[1:])}
    if pasos in ({0}, {1}, {-1}):
        raise ErrorApp("clave_facil", "Esa clave es fácil de adivinar. Elija otra.", 422)


def _hash_clave(clave: str, sal: str) -> str:
    # huella() añade HMAC_KEY: con solo la base no se pueden probar las 10.000 claves
    return hashlib.pbkdf2_hmac("sha256", huella("clave", clave).encode(), bytes.fromhex(sal), VUELTAS).hex()


def guardar_clave(con: sqlite3.Connection, telefono: str, solicitud_id: int, clave: str) -> None:
    sal = secrets.token_hex(16)
    con.execute("INSERT INTO cuenta (telefono_hmac, solicitud_id, sal, clave_hash) VALUES (?,?,?,?)",
                (huella("telefono", telefono), solicitud_id, sal, _hash_clave(clave, sal)))


def _cuenta(con: sqlite3.Connection, telefono: str) -> Optional[sqlite3.Row]:
    return con.execute("SELECT * FROM cuenta WHERE telefono_hmac = ?", (huella("telefono", telefono),)).fetchone()


# ---------- app autenticadora (TOTP) ----------
def codigo_app(secreto: str, paso: int) -> str:
    h = hmac.new(base64.b32decode(secreto), struct.pack(">Q", paso), hashlib.sha1).digest()
    i = h[-1] & 15
    return "%06d" % ((struct.unpack(">I", h[i:i + 4])[0] & 0x7FFFFFFF) % 1000000)


def _paso_valido(secreto: str, codigo: str, ultimo: int) -> Optional[int]:
    """Acepta 30 segundos de diferencia de reloj y nunca repite un código."""
    actual = int(time.time()) // 30
    for paso in (actual - 1, actual, actual + 1):
        if paso > ultimo and hmac.compare_digest(codigo_app(secreto, paso).encode(), codigo.encode()):
            return paso
    return None


def _app_de(con: sqlite3.Connection, usuario: str) -> Optional[sqlite3.Row]:
    return con.execute("SELECT * FROM app_autenticadora WHERE usuario = ?", (usuario,)).fetchone()


# ---------- retos: el segundo paso ----------
def _sms_disponible() -> bool:
    return os.environ.get("SMS_PRUEBA") != "0"


def _crear_reto(con: sqlite3.Connection, tipo: str, sujeto: str) -> str:
    con.execute("DELETE FROM reto WHERE vence < ?", (time.time() - 3600,))
    reto = secrets.token_hex(24)
    con.execute("INSERT INTO reto (id_hash, tipo, sujeto, vence) VALUES (?,?,?,?)",
                (huella("reto", reto), tipo, sujeto, time.time() + VIGENCIA))
    return reto


def _leer_reto(con: sqlite3.Connection, reto: str) -> sqlite3.Row:
    r = con.execute("SELECT * FROM reto WHERE id_hash = ? AND usado = 0 AND vence > ?",
                    (huella("reto", reto), time.time())).fetchone()
    if r is None:
        raise ErrorApp("reto_vencido", "El código se venció. Empiece de nuevo, por favor.", 410)
    return r


def _enviar_sms(con: sqlite3.Connection, reto: str) -> Dict[str, Any]:
    """Cada envío reemplaza al anterior. Aquí se conectaría un proveedor real."""
    if not _sms_disponible():
        raise ErrorApp("sms_no_disponible", "Aún no podemos enviar mensajes de texto.", 503)
    codigo = nuevo_codigo_entrega()
    con.execute("UPDATE reto SET codigo_hash = ?, secreto_cifrado = NULL WHERE id_hash = ?",
                (huella("sms-" + reto, codigo), huella("reto", reto)))
    return {"reto": reto, "segundos": VIGENCIA,
            "sms_prueba": "YANA: su código es %s. No lo comparta con nadie." % codigo}


def consumir_reto(con: sqlite3.Connection, reto: str, codigo: str, tipo: str,
                  sujeto: Optional[str] = None) -> sqlite3.Row:
    """Revisa el código y gasta el reto. Un reto de un uso no sirve para otro."""
    r = _leer_reto(con, reto)
    if r["tipo"] != tipo or (sujeto is not None and r["sujeto"] != sujeto):
        raise ErrorApp("reto_vencido", "El código se venció. Empiece de nuevo, por favor.", 410)
    llave = tipo + ":" + r["sujeto"]
    contar_intento(con, llave)
    paso, conectada = None, _app_de(con, r["sujeto"]) if tipo == "funcionario" else None
    if conectada:
        paso = _paso_valido(descifrar(conectada["secreto_cifrado"]), codigo, conectada["ultimo_paso"])
        bien = paso is not None
    elif r["secreto_cifrado"]:
        paso = _paso_valido(descifrar(r["secreto_cifrado"]), codigo, 0)
        bien = paso is not None
    else:
        bien = bool(r["codigo_hash"]) and hmac.compare_digest(r["codigo_hash"], huella("sms-" + reto, codigo))
    if not bien:
        raise ErrorApp("codigo_invalido", "Ese código no es correcto. Revíselo, por favor.", 422)
    with transaccion(con):
        if con.execute("UPDATE reto SET usado = 1 WHERE id_hash = ? AND usado = 0", (r["id_hash"],)).rowcount != 1:
            raise ErrorApp("reto_vencido", "Ese código ya se usó.", 410)
        if conectada:
            if con.execute("UPDATE app_autenticadora SET ultimo_paso = ? WHERE usuario = ? AND ultimo_paso < ?",
                           (paso, r["sujeto"], paso)).rowcount != 1:
                raise ErrorApp("codigo_invalido", "Ese código ya se usó. Espere el siguiente.", 422)
        elif paso is not None:
            if con.execute("INSERT OR IGNORE INTO app_autenticadora (usuario, secreto_cifrado, ultimo_paso) "
                           "VALUES (?,?,?)", (r["sujeto"], r["secreto_cifrado"], paso)).rowcount != 1:
                raise ErrorApp("reto_vencido", "Ya hay una app conectada. Empiece de nuevo.", 409)
            anotar(con, r["sujeto"], "app_conectada", "usuario:" + r["sujeto"])
        con.execute("DELETE FROM intento_ingreso WHERE llave = ?", (llave,))
    return r


class Codigo(BaseModel):
    reto: str = Field(max_length=100)
    codigo: str = Field(pattern=r"^\d{6}$")


class Reto(BaseModel):
    reto: str = Field(max_length=100)


# ---------- funcionarios ----------
class IngresoFuncionario(BaseModel):
    usuario: str = Field(max_length=40)
    clave: str = Field(max_length=200)


@router.post("/sesion")
def funcionario(datos: IngresoFuncionario, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    """Paso 1: la clave. Todavía no da sesión."""
    datos.usuario = datos.usuario.strip().lower()  # las cuentas son correos
    u = USUARIOS.get(datos.usuario)
    esperada = os.environ.get(u[2], "") if u else ""
    if not u or not esperada:
        raise ErrorApp("ingreso_invalido", "La clave no es correcta.", 401)
    llave = "funcionario:" + datos.usuario
    contar_intento(con, llave)
    if not hmac.compare_digest(esperada.encode(), datos.clave.encode()):
        raise ErrorApp("ingreso_invalido", "La clave no es correcta.", 401)
    devolver_intento(con, llave)
    conectada = _app_de(con, datos.usuario) is not None
    metodos = ["app"] if conectada or not _sms_disponible() else ["sms", "app"]
    return {"reto": _crear_reto(con, "funcionario", datos.usuario), "metodos": metodos, "app_conectada": conectada}


def _reto_sin_app(con: sqlite3.Connection, reto: str) -> sqlite3.Row:
    r = _leer_reto(con, reto)
    if r["tipo"] != "funcionario" or _app_de(con, r["sujeto"]):
        raise ErrorApp("usar_app", "Use el código de su app autenticadora.", 409)
    return r


@router.post("/sesion/sms")
def funcionario_sms(datos: Reto, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    _reto_sin_app(con, datos.reto)
    return _enviar_sms(con, datos.reto)


@router.post("/sesion/app")
def funcionario_app(datos: Reto, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    """Da la llave para conectar la app. Queda conectada cuando se escribe un código correcto."""
    r = _reto_sin_app(con, datos.reto)
    secreto = base64.b32encode(secrets.token_bytes(20)).decode()
    con.execute("UPDATE reto SET secreto_cifrado = ?, codigo_hash = NULL WHERE id_hash = ?",
                (cifrar(secreto), r["id_hash"]))
    return {"secreto": secreto, "uri": "otpauth://totp/YANA:%s?secret=%s&issuer=YANA" % (r["sujeto"], secreto)}


@router.post("/sesion/verificar")
def funcionario_verificar(datos: Codigo, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    usuario = consumir_reto(con, datos.reto, datos.codigo, "funcionario")["sujeto"]
    anotar(con, usuario, "ingreso", "usuario:" + usuario)
    return {"token": crear_token(usuario), "rol": USUARIOS[usuario][0], "nombre": USUARIOS[usuario][1], "usuario": usuario}


# ---------- comerciante ----------
class Telefono(BaseModel):
    telefono: str = Field(min_length=7, max_length=20)

    @field_validator("telefono")
    @classmethod
    def _celular(cls, v: str) -> str:
        return normalizar_celular(v)


class IngresoComerciante(Telefono):
    clave: str = Field(pattern=CLAVE)


class Olvido(Telefono):
    documento: str = Field(min_length=5, max_length=20)

    @field_validator("documento")
    @classmethod
    def _documento(cls, v: str) -> str:
        return normalizar_documento(v)


class ClaveNueva(Codigo):
    clave: str = Field(pattern=CLAVE)


@router.post("/ingreso/registro")
def codigo_registro(datos: Telefono, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    """Código para comprobar el celular antes de enviar la solicitud."""
    return _enviar_sms(con, _crear_reto(con, "registro", huella("telefono", datos.telefono)))


@router.post("/ingreso")
def comerciante(datos: IngresoComerciante, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    """Paso 1: celular y clave. Responde igual si el celular no existe."""
    sujeto = huella("telefono", datos.telefono)
    contar_intento(con, "comerciante:" + sujeto)
    c = _cuenta(con, datos.telefono)
    calculada = _hash_clave(datos.clave, c["sal"] if c else "00" * 16)
    if c is None or not hmac.compare_digest(calculada, c["clave_hash"]):
        raise ErrorApp("ingreso_invalido", "El celular o la clave no son correctos.", 401)
    devolver_intento(con, "comerciante:" + sujeto)
    return _enviar_sms(con, _crear_reto(con, "comerciante", sujeto))


@router.post("/ingreso/reenviar")
def reenviar(datos: Reto, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    if _leer_reto(con, datos.reto)["tipo"] == "funcionario":
        _reto_sin_app(con, datos.reto)
    return _enviar_sms(con, datos.reto)


@router.post("/ingreso/verificar")
def comerciante_verificar(datos: Codigo, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    sujeto = consumir_reto(con, datos.reto, datos.codigo, "comerciante")["sujeto"]
    c = con.execute("SELECT solicitud_id FROM cuenta WHERE telefono_hmac = ?", (sujeto,)).fetchone()
    return {"token": crear_token("comerciante", c["solicitud_id"])}


@router.post("/ingreso/olvido")
def olvido(datos: Olvido, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    sujeto = huella("telefono", datos.telefono)
    contar_intento(con, "olvido:" + sujeto)
    fila = con.execute("SELECT 1 FROM cuenta c JOIN solicitud s ON s.id = c.solicitud_id JOIN persona p "
                       "ON p.id = s.persona_id WHERE c.telefono_hmac = ? AND p.documento_hmac = ?",
                       (sujeto, huella("documento", datos.documento))).fetchone()
    if fila is None:
        raise ErrorApp("ingreso_invalido", "El celular o el documento no son correctos.", 401)
    devolver_intento(con, "olvido:" + sujeto)
    return _enviar_sms(con, _crear_reto(con, "olvido", sujeto))


@router.post("/ingreso/clave")
def clave_nueva(datos: ClaveNueva, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    revisar_clave_nueva(datos.clave)
    sujeto = consumir_reto(con, datos.reto, datos.codigo, "olvido")["sujeto"]
    sal = secrets.token_hex(16)
    con.execute("UPDATE cuenta SET sal = ?, clave_hash = ? WHERE telefono_hmac = ?",
                (sal, _hash_clave(datos.clave, sal), sujeto))
    con.execute("DELETE FROM intento_ingreso WHERE llave = ?", ("comerciante:" + sujeto,))
    c = con.execute("SELECT solicitud_id FROM cuenta WHERE telefono_hmac = ?", (sujeto,)).fetchone()
    con.execute("DELETE FROM llave_acceso WHERE sujeto = ?", ("solicitud:%d" % c["solicitud_id"],))
    anotar(con, "comerciante", "clave_cambiada", "solicitud:%d" % c["solicitud_id"])
    return {"token": crear_token("comerciante", c["solicitud_id"])}
