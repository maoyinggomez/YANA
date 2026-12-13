"""Claves, HMAC, cifrado, códigos aleatorios, sesión y roles."""
import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import threading
from typing import Any, Callable, Dict, Optional

from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel

from app.base import RAIZ, obtener_conexion

router = APIRouter()

ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"  # sin 0/O ni 1/I/L
DURACION_SESION = 12 * 3600
MAX_INTENTOS_INGRESO = 5
MAX_INTENTOS_CODIGO_CONSULTA = 10
MAX_INTENTOS_IP = 30
VENTANA_INTENTOS = 600
MAX_CLAVES_INTENTOS = 10000
_intentos: Dict[str, list] = {}
_candado_intentos = threading.Lock()
# correo -> (rol, nombre visible, variable con la contraseña). Cuentas ficticias.
USUARIOS = {
    "gestor@demo.yana.co": ("gestor", "Gestora de la alcaldía", "CLAVE_GESTOR"),
    "operador@demo.yana.co": ("operador", "Punto de entrega 07", "CLAVE_OPERADOR"),
    "tercero@demo.yana.co": ("tercero", "Tercero independiente", "CLAVE_TERCERO"),
}
CUENTA = {datos[0]: correo for correo, datos in USUARIOS.items()}  # rol -> correo
QUE_HACE = {"gestor": "Aprueba solicitudes y responde reclamos.",
            "operador": "Entrega la ayuda y deja la prueba.",
            "tercero": "Decide si no hay acuerdo. No es de la alcaldía."}
CLAVE_DEMO = "Demo2026"


class ErrorApp(Exception):
    """Error que la persona puede entender. main.py le da la forma del contrato."""

    def __init__(self, codigo: str, mensaje: str, estado: int = 400):
        super().__init__(mensaje)
        self.codigo, self.mensaje, self.estado = codigo, mensaje, estado


def cargar_env() -> None:
    """Lee .env sin reemplazar lo que ya esté en el entorno."""
    ruta = RAIZ / ".env"
    if ruta.exists():
        for linea in ruta.read_text(encoding="utf-8").splitlines():
            nombre, signo, valor = linea.strip().partition("=")
            valor = valor.strip().strip('"').strip("'").strip()  # GOOGLE_MAPS_KEY="..." también sirve
            nombre = nombre.strip()
            if nombre.startswith("export "):
                nombre = nombre[len("export "):].strip()
            if signo and not nombre.startswith("#") and valor:
                os.environ.setdefault(nombre, valor)
    if os.environ.get("DEMO_ABIERTA") == "1":
        # Servidor de demostración: base temporal con datos ficticios. Llaves nuevas en cada arranque;
        # las cuentas de prueba usan una contraseña pública que se muestra en la pantalla de ingreso.
        import secrets
        from cryptography.fernet import Fernet
        for nombre, valor in (("HMAC_KEY", secrets.token_hex(32)), ("CIFRADO_KEY", Fernet.generate_key().decode()),
                              ("CLAVE_GESTOR", CLAVE_DEMO), ("CLAVE_OPERADOR", CLAVE_DEMO),
                              ("CLAVE_TERCERO", CLAVE_DEMO)):
            if not os.environ.get(nombre):
                os.environ[nombre] = valor


def demo_abierta() -> bool:
    """Solo en el servidor publicado para el jurado: muestra las cuentas de prueba. Todo es ficticio."""
    return os.environ.get("DEMO_ABIERTA") == "1"


def es_ficticio(documento: str, telefono: str) -> bool:
    """Datos de prueba permitidos (AGENTS.md, regla 8): FIC-000123 o documento que empieza en 0000,
    y FIC-3000001 o celular 300 000 ####. En la demostración el servidor rechaza cualquier otro."""
    doc = bool(re.fullmatch(r"FIC-\d{6}", documento) or documento.startswith("0000"))
    tel = bool(re.fullmatch(r"FIC-\d{7}", telefono) or re.fullmatch(r"300000\d{4}", telefono))
    return doc and tel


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


def huella_exacta(tipo: str, valor: str) -> str:
    """HMAC de texto serializado sin normalizar; útil para detectar payloads distintos."""
    mensaje = (tipo + ":" + valor).encode("utf-8")
    return hmac.new(_clave("HMAC_KEY"), mensaje, hashlib.sha256).hexdigest()


def cifrar(texto: str) -> str:
    return Fernet(_clave("CIFRADO_KEY")).encrypt(texto.encode()).decode()


def descifrar(texto: str) -> str:
    return Fernet(_clave("CIFRADO_KEY")).decrypt(texto.encode()).decode()


def nombre_legible(valor: Optional[str]) -> str:
    """Los nombres de quien se registra se guardan cifrados; los de prueba, no."""
    texto = str(valor or "")
    if not texto.startswith("gAAAA"):
        return texto
    try:
        return descifrar(texto)
    except Exception:  # clave distinta o dato dañado: no se muestra
        return "Nombre protegido"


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


def crear_token(usuario: str) -> str:
    datos = {"u": usuario, "x": int(time.time()) + DURACION_SESION}
    cuerpo = base64.urlsafe_b64encode(json.dumps(datos).encode()).decode()
    return cuerpo + "." + _firma(cuerpo)


def leer_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        if not token or len(token) > 2048:
            return None
        cuerpo, separador, firma = token.partition(".")
        if not separador or not hmac.compare_digest(_firma(cuerpo).encode(), firma.encode()):
            return None
        datos = json.loads(base64.urlsafe_b64decode(cuerpo.encode("ascii")))
        if (not isinstance(datos, dict) or not isinstance(datos.get("u"), str)
                or not isinstance(datos.get("x"), int) or isinstance(datos.get("x"), bool)):
            return None
    except (ValueError, TypeError, UnicodeError, binascii.Error, json.JSONDecodeError):
        return None
    if datos["x"] < time.time() or datos["u"] not in USUARIOS:
        return None
    rol, nombre, _ = USUARIOS[datos["u"]]
    return {"usuario": datos["u"], "rol": rol, "nombre": nombre}


def _clave_intentos(valor: str) -> str:
    return hashlib.sha256(valor.encode("utf-8", "replace")).hexdigest()


def _limitado(clave: str, maximo: int) -> bool:
    ahora_monotono = time.monotonic()
    with _candado_intentos:
        previos = [x for x in _intentos.get(clave, []) if ahora_monotono - x < VENTANA_INTENTOS]
        if previos:
            _intentos[clave] = previos
        else:
            _intentos.pop(clave, None)
        return len(previos) >= maximo


def _contar_intento(clave: str) -> None:
    ahora_monotono = time.monotonic()
    with _candado_intentos:
        if len(_intentos) >= MAX_CLAVES_INTENTOS and clave not in _intentos:
            for existente in list(_intentos):
                recientes = [x for x in _intentos[existente]
                             if ahora_monotono - x < VENTANA_INTENTOS]
                if recientes:
                    _intentos[existente] = recientes
                else:
                    _intentos.pop(existente, None)
                if len(_intentos) < MAX_CLAVES_INTENTOS:
                    break
        previos = [x for x in _intentos.get(clave, []) if ahora_monotono - x < VENTANA_INTENTOS]
        previos.append(ahora_monotono)
        _intentos[clave] = previos


def requiere_rol(rol: str) -> Callable[..., Dict[str, Any]]:
    """Dependencia: usuario=Depends(requiere_rol('gestor')). Un rol no hereda de otro."""

    def revisar(authorization: str = Header(default=""), request: Request = None) -> Dict[str, Any]:
        tipo, _, token = authorization.partition(" ")
        usuario = leer_token(token) if tipo.lower() == "bearer" else None
        if usuario is None:
            raise ErrorApp("sin_sesion", "Inicie sesión para continuar.", 401)
        if usuario["rol"] != rol:
            # Queda en la bitácora: quién intentó qué sin permiso (análisis NEG-06)
            from app.base import anotar, conectar
            con = conectar()
            try:
                ruta = "%s %s" % (request.method, request.url.path[:80]) if request is not None else "directo"
                anotar(con, usuario["usuario"], "intento_sin_permiso", "ruta:" + ruta)
            except sqlite3.Error:
                pass  # registrar el intento nunca debe tumbar la respuesta
            finally:
                con.close()
            raise ErrorApp("sin_permiso", "Su rol no permite hacer esto.", 403)
        return usuario

    return revisar


def solicitud_actual(
    x_codigo: str = Header(default=""),
    con: sqlite3.Connection = Depends(obtener_conexion),
    request: Request = None,
) -> sqlite3.Row:
    """Dependencia: la solicitud dueña del encabezado X-Codigo."""
    fila = None
    if x_codigo:
        fila = con.execute("SELECT * FROM solicitud WHERE codigo_hash = ?",
                           (huella("consulta", x_codigo),)).fetchone()
    if fila is None:
        ip = request.client.host if request and request.client else "desconocido"
        clave = _clave_intentos("consulta:" + ip)
        if _limitado(clave, MAX_INTENTOS_CODIGO_CONSULTA):
            raise ErrorApp("demasiados_intentos", "Espere antes de intentar otro código.", 429)
        _contar_intento(clave)
        raise ErrorApp("codigo_no_encontrado", "No encontramos ese código. Revíselo.", 404)
    return fila


class Ingreso(BaseModel):
    usuario: str
    clave: str


@router.get("/demo")
def demo() -> Dict[str, Any]:
    """En la demostración publicada, también los códigos de Rosa y Carlos (personajes ficticios)."""
    if not demo_abierta():
        return {"abierta": False, "personajes": [], "cuentas": []}
    from app.importar import PERSONAJES
    cuentas = [{"usuario": correo, "clave": os.environ.get(datos[2], ""), "rol": datos[0], "nombre": datos[1],
                "que_hace": QUE_HACE[datos[0]]} for correo, datos in USUARIOS.items()]
    return {"abierta": True, "personajes": PERSONAJES, "cuentas": cuentas}


@router.post("/sesion")
def abrir_sesion(ingreso: Ingreso, request: Request) -> Dict[str, str]:
    correo = ingreso.usuario.strip().lower()
    ip = request.client.host if request.client else "desconocido"
    clave_intentos = _clave_intentos("sesion:" + ip + ":" + correo)
    clave_ip = _clave_intentos("sesion-ip:" + ip)
    if (_limitado(clave_intentos, MAX_INTENTOS_INGRESO)
            or _limitado(clave_ip, MAX_INTENTOS_IP)):
        raise ErrorApp("demasiados_intentos", "Espere antes de intentar iniciar sesión.", 429)
    datos = USUARIOS.get(correo)
    esperada = os.environ.get(datos[2], "") if datos else ""
    correcta = hmac.compare_digest(esperada.encode(), ingreso.clave.encode())
    if not datos or not esperada or not correcta:
        _contar_intento(clave_intentos)
        _contar_intento(clave_ip)
        raise ErrorApp("ingreso_invalido", "Correo o contraseña incorrectos.", 401)
    with _candado_intentos:
        _intentos.pop(clave_intentos, None)
        _intentos.pop(clave_ip, None)
    return {"token": crear_token(correo), "rol": datos[0], "nombre": datos[1], "usuario": correo}
