"""Códigos de un solo uso, preparación, registro y vencimiento de entregas."""
import hmac
import json
import sqlite3
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from typing_extensions import Literal

from app import bolsas
from app.base import ZONA, ahora, anotar, obtener_conexion, transaccion
from app.seguridad import (ErrorApp, cifrar, huella_entrega, huella_exacta,
                           nuevo_codigo_entrega, requiere_rol)

router = APIRouter()
MAX_INTENTOS = 5
DIAS_SIN_RESPUESTA = 3
MAXIMO = 10 ** 12


def crear_entrega(con: sqlite3.Connection, solicitud_id: int, programa: sqlite3.Row, valor: int) -> int:
    """Separa el dinero y crea el código. El que llama abre la transacción."""
    bolsas.aplicar(con, programa["id"], "sin_asignar", "aprobado_sin_retirar", valor)
    entrega_id = con.execute(
        "INSERT INTO entrega (solicitud_id, valor_aprobado, codigo_hash, codigo_cifrado, vence, creada) "
        "VALUES (?,?,'','',?,?)", (solicitud_id, valor, programa["fecha_limite"], ahora())).lastrowid
    codigo = nuevo_codigo_entrega()
    con.execute("UPDATE entrega SET codigo_hash = ?, codigo_cifrado = ? WHERE id = ?",
                (huella_entrega(entrega_id, codigo), cifrar(codigo), entrega_id))
    return entrega_id


def actualizar_plazos(con: sqlite3.Connection) -> None:
    """Vence códigos sin usar y marca las entregas que nadie respondió."""
    hoy = datetime.now(ZONA)
    limite = (hoy - timedelta(days=DIAS_SIN_RESPUESTA)).isoformat(timespec="seconds")
    with transaccion(con):
        vencidas = con.execute(
            "SELECT e.*, s.programa_id FROM entrega e JOIN solicitud s ON s.id = e.solicitud_id "
            "WHERE e.estado = 'por_retirar' AND e.vence < ?", (hoy.date().isoformat(),)).fetchall()
        for e in vencidas:
            bolsas.aplicar(con, e["programa_id"], "aprobado_sin_retirar", "sin_asignar", e["valor_aprobado"])
            con.execute("UPDATE entrega SET estado = 'vencida' WHERE id = ?", (e["id"],))
            _retiro(con, e["id"], "sistema", "ninguna", "vencido")
            anotar(con, "sistema", "entrega_vencida", "entrega:%d" % e["id"])
        con.execute("UPDATE entrega SET estado = 'sin_respuesta' "
                    "WHERE estado = 'reportada' AND reportada < ?", (limite,))


def _retiro(con: sqlite3.Connection, entrega_id: int, operador: str, prueba: str, resultado: str,
            valor: Optional[int] = None, lugar: Optional[str] = None,
            motivo: Optional[str] = None, recibo: Optional[str] = None) -> None:
    con.execute(
        "INSERT INTO retiro (entrega_id, fecha, valor, lugar, operador_id, prueba, motivo_sin_codigo, "
        "recibo, resultado) VALUES (?,?,?,?,?,?,?,?,?)",
        (entrega_id, ahora(), valor, lugar, operador, prueba, motivo, recibo, resultado))


def _buscar(con: sqlite3.Connection, entrega_id: int) -> sqlite3.Row:
    fila = con.execute("SELECT e.*, s.programa_id FROM entrega e JOIN solicitud s ON s.id = e.solicitud_id "
                       "WHERE e.id = ?", (entrega_id,)).fetchone()
    if fila is None:
        raise ErrorApp("no_existe", "No encontramos esa entrega.", 404)
    return fila


class Preparacion(BaseModel):
    valor: int = Field(gt=0, le=MAXIMO)
    lugar: str = Field(min_length=1, max_length=120)


class Registro(BaseModel):
    prueba: Literal["codigo", "firma_testigo", "ninguna"]
    codigo: Optional[str] = Field(default=None, max_length=20)
    motivo_sin_codigo: Optional[str] = Field(default=None, max_length=500)
    valor: int = Field(gt=0, le=MAXIMO)
    lugar: str = Field(min_length=1, max_length=120)
    recibo: Optional[str] = Field(default=None, max_length=80)
    clave_idempotencia: str = Field(min_length=8, max_length=100)


@router.get("/operador/entregas")
def por_retirar(con: sqlite3.Connection = Depends(obtener_conexion),
                _: Dict[str, Any] = Depends(requiere_rol("operador"))) -> List[Dict[str, Any]]:
    actualizar_plazos(con)
    filas = con.execute(
        "SELECT e.id, e.estado, s.ciudad, p.nombre AS programa, e.valor_aprobado, e.valor_preparado, "
        "e.lugar_preparado, e.vence, e.intentos_fallidos >= ? AS codigo_bloqueado "
        "FROM entrega e JOIN solicitud s ON s.id = e.solicitud_id "
        "JOIN programa p ON p.id = s.programa_id WHERE e.estado = 'por_retirar' ORDER BY e.id DESC",
        (MAX_INTENTOS,)).fetchall()
    salida = []
    for f in filas:
        d = dict(f, codigo_bloqueado=bool(f["codigo_bloqueado"]))
        valor, lugar = d.pop("valor_preparado"), d.pop("lugar_preparado")
        d["entrega_preparada"] = None if valor is None else {"valor": valor, "lugar": lugar}
        salida.append(d)
    return salida


@router.post("/operador/entregas/{entrega_id}/preparar")
def preparar(entrega_id: int, datos: Preparacion, con: sqlite3.Connection = Depends(obtener_conexion),
             usuario: Dict[str, Any] = Depends(requiere_rol("operador"))) -> Dict[str, Any]:
    actualizar_plazos(con)
    with transaccion(con):
        e = _buscar(con, entrega_id)
        if e["estado"] != "por_retirar":
            raise ErrorApp("entrega_cerrada", "Esta entrega ya no está por retirar.", 409)
        if datos.valor > e["valor_aprobado"]:
            raise ErrorApp("valor_mayor", "El valor supera lo aprobado.", 409)
        con.execute("UPDATE entrega SET valor_preparado = ?, lugar_preparado = ? WHERE id = ?",
                    (datos.valor, datos.lugar, entrega_id))
        anotar(con, usuario["usuario"], "entrega_preparada", "entrega:%d" % entrega_id,
               "valor %d" % datos.valor)
    return {"estado": "por_retirar", "valor": datos.valor, "lugar": datos.lugar,
            "mensaje": "La persona ya puede ver este valor. Pídale que lo revise."}


@router.post("/operador/entregas/{entrega_id}/registrar")
def registrar(entrega_id: int, datos: Registro, con: sqlite3.Connection = Depends(obtener_conexion),
              usuario: Dict[str, Any] = Depends(requiere_rol("operador"))) -> Dict[str, Any]:
    actualizar_plazos(con)
    quien = usuario["usuario"]
    recibo = (datos.recibo or "").strip() or None
    motivo = (datos.motivo_sin_codigo or "").strip() or None
    cuerpo = datos.model_dump(exclude={"clave_idempotencia"})
    huella_payload = huella_exacta(
        "idempotencia-entrega",
        json.dumps(cuerpo, sort_keys=True, ensure_ascii=False, separators=(",", ":")))
    respuesta = {"estado": "reportada",
                 "verificacion": "sin verificar" if datos.prueba == "ninguna" else "con prueba",
                 "mensaje": "Entrega registrada. Le preguntaremos a la persona si le llegó."}
    rechazo = None  # se lanza al final: el intento fallido sí debe quedar guardado
    with transaccion(con):
        previa = con.execute("SELECT id, payload_hmac FROM entrega WHERE clave_idempotencia = ?",
                             (datos.clave_idempotencia,)).fetchone()
        if previa is not None:
            if previa["id"] != entrega_id or not hmac.compare_digest(
                    previa["payload_hmac"] or "", huella_payload):
                raise ErrorApp("clave_repetida", "Ese envío pertenece a otra entrega.", 409)
            guardado = con.execute("SELECT prueba FROM retiro WHERE entrega_id = ? AND resultado = 'retirado'",
                                   (entrega_id,)).fetchone()
            respuesta["verificacion"] = "sin verificar" if guardado["prueba"] == "ninguna" else "con prueba"
            return respuesta
        e = _buscar(con, entrega_id)
        if e["estado"] != "por_retirar":
            rechazo = ErrorApp("entrega_cerrada", "Esta entrega ya fue registrada o venció.", 409)
        elif datos.valor > e["valor_aprobado"]:
            raise ErrorApp("valor_mayor", "El valor supera lo aprobado.", 409)
        elif datos.prueba == "ninguna" and not motivo:
            raise ErrorApp("falta_motivo", "Explique por qué no hay código.", 422)
        elif datos.prueba == "firma_testigo" and not recibo:
            raise ErrorApp("falta_recibo", "Escriba el número del acta firmada por el testigo.", 422)
        elif datos.prueba == "codigo":
            if e["valor_preparado"] != datos.valor:
                raise ErrorApp("sin_preparar", "Prepare la entrega con este valor. La persona debe verlo antes.", 409)
            if e["intentos_fallidos"] >= MAX_INTENTOS:
                rechazo = ErrorApp("codigo_bloqueado", "El código está bloqueado por varios intentos.", 409)
            elif not hmac.compare_digest(huella_entrega(entrega_id, datos.codigo or ""), e["codigo_hash"]):
                con.execute("UPDATE entrega SET intentos_fallidos = intentos_fallidos + 1 WHERE id = ?",
                            (entrega_id,))
                rechazo = ErrorApp("codigo_incorrecto", "El código no coincide. Revíselo.", 409)
        if rechazo is not None:
            _retiro(con, entrega_id, quien, datos.prueba, "rechazado", datos.valor, datos.lugar, motivo, recibo)
            anotar(con, quien, "entrega_rechazada", "entrega:%d" % entrega_id, rechazo.codigo)
        else:
            fecha = ahora()
            bolsas.aplicar(con, e["programa_id"], "aprobado_sin_retirar", "retirado", datos.valor)
            if datos.valor < e["valor_aprobado"]:
                bolsas.aplicar(con, e["programa_id"], "aprobado_sin_retirar", "sin_asignar",
                               e["valor_aprobado"] - datos.valor)
            con.execute(
                "UPDATE entrega SET estado = 'reportada', valor_reportado = ?, reportada = ?, "
                "clave_idempotencia = ?, payload_hmac = ?, codigo_usado = ? WHERE id = ?",
                (datos.valor, fecha, datos.clave_idempotencia,
                 huella_payload, fecha if datos.prueba == "codigo" else None, entrega_id))
            _retiro(con, entrega_id, quien, datos.prueba, "retirado", datos.valor, datos.lugar, motivo, recibo)
            anotar(con, quien, "entrega_registrada", "entrega:%d" % entrega_id, motivo)
    if rechazo is not None:
        raise rechazo
    return respuesta
