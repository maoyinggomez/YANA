"""Cuenta del comerciante: celular, contraseña y verificación facial.

El navegador convierte el rostro en 128 números; la foto nunca llega aquí. Esos números son
un dato sensible (Ley 1581): se piden con autorización aparte, se guardan cifrados y se borran
con la cuenta. Límite: no detecta una foto puesta frente a la cámara, por eso nunca va sin contraseña.

El rostro es opcional (Ley 1581: nadie está obligado a dar datos sensibles). Sin rostro se entra
con celular y contraseña, también desde un celular sin cámara buena. En la demostración no se
guardan caras reales: solo se acepta el «rostro de prueba» que el servidor saca del celular ficticio.
"""
import base64
import binascii
import hashlib
import hmac
import json
import math
import re
import secrets
import sqlite3
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, Field, field_validator

from app.base import ahora, obtener_conexion, transaccion
from app.seguridad import (DURACION_SESION, MAX_INTENTOS_INGRESO, MAX_INTENTOS_IP, ErrorApp, _clave_intentos,
                           _contar_intento, _limitado, cifrar, demo_abierta, descifrar, es_ficticio, huella,
                           huella_exacta)

router = APIRouter()

DISTANCIA_MAXIMA = 0.5  # face-api sugiere 0,6; aquí se exige más parecido
VUELTAS = 600000


class Ingreso(BaseModel):
    telefono: str = Field(min_length=7, max_length=20)
    clave: str = Field(min_length=8, max_length=100)
    rostro: Optional[List[float]] = Field(default=None, min_length=128, max_length=128)

    @field_validator("telefono")
    @classmethod
    def _celular(cls, v: str) -> str:
        n = re.sub(r"[\s\-().]", "", v)
        n = re.sub(r"^(\+?57)(?=3\d{9}$)", "", n)
        if not re.fullmatch(r"3\d{9}", n):
            raise ValueError("El celular debe tener 10 dígitos y empezar por 3.")
        return n

    @field_validator("rostro")
    @classmethod
    def _numeros(cls, v: Optional[List[float]]) -> Optional[List[float]]:
        if v is not None and not all(math.isfinite(x) and abs(x) <= 2 for x in v):
            raise ValueError("No pudimos leer el rostro.")
        return v


class Nueva(Ingreso):
    nombre: str = Field(min_length=2, max_length=80)
    autoriza: bool
    autoriza_rostro: bool = False


def rostro_de_prueba(telefono: str) -> List[float]:
    """128 números ficticios que salen del celular de prueba: misma entrada, mismo «rostro»."""
    crudo = b"".join(hashlib.sha256(("rostro-prueba:%s:%d" % (telefono, i)).encode()).digest() for i in range(4))
    return [round((b - 127.5) / 637.5, 4) for b in crudo[:128]]


def _hash_clave(clave: str, sal: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", clave.encode(), bytes.fromhex(sal), VUELTAS).hex()


def _token(cuenta_id: int) -> str:
    cuerpo = base64.urlsafe_b64encode(json.dumps([cuenta_id, int(time.time()) + DURACION_SESION]).encode()).decode()
    return cuerpo + "." + huella_exacta("sesion-cuenta", cuerpo)


def cuenta_actual(authorization: str = Header(default=""),
                  con: sqlite3.Connection = Depends(obtener_conexion)) -> sqlite3.Row:
    cuerpo, _, firma = authorization.partition(" ")[2].partition(".")
    fila = None
    if firma and hmac.compare_digest(huella_exacta("sesion-cuenta", cuerpo).encode(), firma.encode()):
        try:
            cuenta_id, vence = json.loads(base64.urlsafe_b64decode(cuerpo))
        except (ValueError, TypeError, binascii.Error):
            cuenta_id, vence = None, 0
        if vence >= time.time():
            fila = con.execute("SELECT * FROM cuenta WHERE id = ?", (cuenta_id,)).fetchone()
    if fila is None:
        raise ErrorApp("sin_sesion", "Inicie sesión para continuar.", 401)
    return fila


@router.post("/cuentas", status_code=201)
def crear(datos: Nueva, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    if not datos.autoriza:
        raise ErrorApp("sin_autorizacion", "Necesitamos su autorización para crear la cuenta.", 422)
    if datos.rostro is not None and not datos.autoriza_rostro:
        raise ErrorApp("sin_autorizacion", "Para guardar su rostro necesitamos esa autorización aparte.", 422)
    if demo_abierta() and not es_ficticio("FIC-000000", datos.telefono):
        raise ErrorApp("solo_ficticios", "En la demostración use un celular 300 000 ####.", 422)
    if demo_abierta() and datos.rostro is not None and math.dist(datos.rostro, rostro_de_prueba(datos.telefono)) > 1e-6:
        raise ErrorApp("solo_ficticios", "En la demostración no guardamos caras reales. Use el rostro de prueba.", 422)
    nombre = " ".join(datos.nombre.split())
    sal = secrets.token_hex(16)
    clave_hash = _hash_clave(datos.clave, sal)
    telefono = huella("telefono", datos.telefono)
    with transaccion(con):
        if con.execute("SELECT 1 FROM cuenta WHERE telefono_hmac = ?", (telefono,)).fetchone():
            raise ErrorApp("cuenta_existe", "Ese celular ya tiene cuenta. Entre con ella.", 409)
        cuenta_id = con.execute(
            "INSERT INTO cuenta (telefono_hmac, nombre_cifrado, clave_sal, clave_hash, rostro_cifrado, creada) "
            "VALUES (?,?,?,?,?,?)",
            (telefono, cifrar(nombre), sal, clave_hash, cifrar(json.dumps(datos.rostro)), ahora())).lastrowid  # sin rostro: «null» cifrado
    return {"token": _token(cuenta_id), "nombre": nombre}


@router.post("/cuentas/entrar")
def entrar(datos: Ingreso, request: Request, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    telefono = huella("telefono", datos.telefono)
    ip = request.client.host if request.client else "desconocido"
    por_cuenta = _clave_intentos("cuenta:" + telefono)
    por_ip = _clave_intentos("cuenta-ip:" + ip)
    if _limitado(por_cuenta, MAX_INTENTOS_INGRESO) or _limitado(por_ip, MAX_INTENTOS_IP):
        raise ErrorApp("demasiados_intentos", "Espere unos minutos antes de intentar otra vez.", 429)
    fila = con.execute("SELECT * FROM cuenta WHERE telefono_hmac = ?", (telefono,)).fetchone()
    # Sin cuenta también se calcula el hash: la demora no revela qué celulares existen.
    calculado = _hash_clave(datos.clave, fila["clave_sal"] if fila else "00" * 16)
    guardado = json.loads(descifrar(fila["rostro_cifrado"])) if fila else None
    bien = (fila is not None and hmac.compare_digest(calculado, fila["clave_hash"])
            and (guardado is None or (datos.rostro is not None and math.dist(datos.rostro, guardado) <= DISTANCIA_MAXIMA)))
    if not bien:
        _contar_intento(por_cuenta)
        _contar_intento(por_ip)
        raise ErrorApp("ingreso_invalido", "El celular, la contraseña o el rostro no coinciden.", 401)
    return {"token": _token(fila["id"]), "nombre": descifrar(fila["nombre_cifrado"])}


class Recuperar(BaseModel):
    telefono: str = Field(min_length=7, max_length=20)
    rostro: List[float] = Field(min_length=128, max_length=128)
    clave_nueva: str = Field(min_length=8, max_length=100)

    _celular = field_validator("telefono")(Ingreso._celular.__func__)
    _numeros = field_validator("rostro")(Ingreso._numeros.__func__)


@router.post("/cuentas/recuperar")
def recuperar(datos: Recuperar, request: Request, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    """Olvidó la contraseña: si la cuenta guardó rostro y coincide, pone una contraseña nueva.

    Mismo límite de intentos que al entrar y la misma respuesta si el celular no existe o no tiene rostro.
    """
    telefono = huella("telefono", datos.telefono)
    ip = request.client.host if request.client else "desconocido"
    por_cuenta = _clave_intentos("cuenta:" + telefono)
    por_ip = _clave_intentos("cuenta-ip:" + ip)
    if _limitado(por_cuenta, MAX_INTENTOS_INGRESO) or _limitado(por_ip, MAX_INTENTOS_IP):
        raise ErrorApp("demasiados_intentos", "Espere unos minutos antes de intentar otra vez.", 429)
    fila = con.execute("SELECT * FROM cuenta WHERE telefono_hmac = ?", (telefono,)).fetchone()
    guardado = json.loads(descifrar(fila["rostro_cifrado"])) if fila else None
    if guardado is None or math.dist(datos.rostro, guardado) > DISTANCIA_MAXIMA:
        _contar_intento(por_cuenta)
        _contar_intento(por_ip)
        raise ErrorApp("recuperar_invalido", "No pudimos verificar su rostro con ese celular. Si no guardó su rostro, escríbanos por WhatsApp.", 401)
    sal = secrets.token_hex(16)
    with transaccion(con):
        con.execute("UPDATE cuenta SET clave_sal = ?, clave_hash = ? WHERE id = ?", (sal, _hash_clave(datos.clave_nueva, sal), fila["id"]))
    return {"token": _token(fila["id"]), "nombre": descifrar(fila["nombre_cifrado"])}


@router.get("/cuentas/rostro-prueba")
def rostro_prueba(telefono: str) -> Dict[str, Any]:
    """Solo en la demostración y solo para celulares ficticios: un rostro inventado, sin cámara ni descarga."""
    numero = re.sub(r"^57(?=3\d{9}$)", "", re.sub(r"\D", "", telefono))
    if not demo_abierta() or not es_ficticio("FIC-000000", numero):
        raise ErrorApp("no_disponible", "El rostro de prueba solo existe en la demostración, con celular 300 000 ####.", 404)
    return {"rostro": rostro_de_prueba(numero)}


@router.get("/cuentas/yo")
def yo(cuenta: sqlite3.Row = Depends(cuenta_actual)) -> Dict[str, str]:
    return {"nombre": descifrar(cuenta["nombre_cifrado"])}


class Vinculo(BaseModel):
    codigo: str = Field(min_length=6, max_length=20)


@router.post("/cuentas/solicitudes")
def vincular(datos: Vinculo, cuenta: sqlite3.Row = Depends(cuenta_actual),
             con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    """Guarda en la cuenta una solicitud de la que la persona tiene el código (el código es la prueba)."""
    fila = con.execute("SELECT id FROM solicitud WHERE codigo_hash = ?",
                       (huella("consulta", datos.codigo.strip().upper()),)).fetchone()
    if fila is None:
        raise ErrorApp("codigo_no_existe", "No encontramos ese código.", 404)
    with transaccion(con):
        con.execute("INSERT OR IGNORE INTO cuenta_solicitud (cuenta_id, solicitud_id, creada) VALUES (?, ?, ?)",
                    (cuenta["id"], fila["id"], ahora()))
    return {"guardada": True}


@router.get("/cuentas/solicitudes")
def mis_solicitudes(cuenta: sqlite3.Row = Depends(cuenta_actual),
                    con: sqlite3.Connection = Depends(obtener_conexion)) -> List[Dict[str, Any]]:
    """Las solicitudes de la cuenta, con su código: así no tiene que recordarlo."""
    filas = con.execute(
        "SELECT s.codigo_cifrado, s.estado, s.ciudad, s.tipo_apoyo, s.creada FROM cuenta_solicitud cs "
        "JOIN solicitud s ON s.id = cs.solicitud_id WHERE cs.cuenta_id = ? ORDER BY s.creada DESC", (cuenta["id"],)).fetchall()
    return [{"codigo": descifrar(f["codigo_cifrado"]), "estado": f["estado"], "ciudad": f["ciudad"],
             "tipo_apoyo": f["tipo_apoyo"], "creada": f["creada"]} for f in filas]


@router.delete("/cuentas/yo")
def borrar(cuenta: sqlite3.Row = Depends(cuenta_actual),
           con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    con.execute("DELETE FROM cuenta_solicitud WHERE cuenta_id = ?", (cuenta["id"],))
    con.execute("DELETE FROM cuenta WHERE id = ?", (cuenta["id"],))
    return {"borrada": True}
