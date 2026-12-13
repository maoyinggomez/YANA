"""Testimonio, casos en disputa, respuesta de la entidad y decisión del tercero."""
import json
import sqlite3
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from typing_extensions import Literal

from app.base import ZONA, ahora, anotar, obtener_conexion, transaccion
from app.contraste import contrastar
from app.entregas import MAXIMO, actualizar_plazos
from app.seguridad import ErrorApp, requiere_rol, solicitud_actual

router = APIRouter()
DIAS_PARA_RESPONDER = 15

CONSULTA = """
SELECT c.*, s.ciudad, e.valor_aprobado, e.valor_reportado, e.reportada,
       r.prueba AS prueba_entrega, r.recibo, r.motivo_sin_codigo, r.lugar,
       t.recibio, t.valor_recibido, t.le_cobraron, t.valor_cobrado
FROM caso c
JOIN entrega e ON e.id = c.entrega_id
JOIN solicitud s ON s.id = e.solicitud_id
LEFT JOIN retiro r ON r.entrega_id = e.id AND r.resultado = 'retirado'
LEFT JOIN testimonio t ON t.id = (SELECT MAX(id) FROM testimonio WHERE entrega_id = e.id)
"""


def escalar_vencidos(con: sqlite3.Connection) -> None:
    """Si vence el plazo sin acuerdo, el caso pasa al tercero."""
    hoy = datetime.now(ZONA).date().isoformat()
    with transaccion(con):
        for c in con.execute("SELECT id FROM caso WHERE estado IN ('abierto','en_revision','respondido') "
                             "AND fecha_limite < ?", (hoy,)).fetchall():
            con.execute("UPDATE caso SET estado = 'escalado' WHERE id = ?", (c["id"],))
            anotar(con, "sistema", "caso_escalado", "caso:%d" % c["id"], "Venció el plazo")


def ficha(c: sqlite3.Row) -> Dict[str, Any]:
    if c["recibio"] == "no":
        confirmado = 0  # type: Optional[int]
    elif c["recibio"] == "si" and c["valor_recibido"] is None:
        confirmado = c["valor_reportado"]
    else:
        confirmado = c["valor_recibido"]
    if c["prueba_aportada"]:
        falta = "Ninguna. La entidad ya aportó: " + c["prueba_aportada"]
    elif c["quien_prueba"] == "entidad":
        falta = "Código, recibo o firma con testigo"
    else:
        falta = "Revisar las pruebas de ambas partes"
    return {
        "id": c["id"], "estado": c["estado"], "ciudad": c["ciudad"],
        "que_no_coincide": json.loads(c["motivos"]),
        "valor_reportado": c["valor_reportado"], "valor_confirmado": confirmado,
        "le_cobraron": bool(c["le_cobraron"]), "valor_cobrado": c["valor_cobrado"],
        "quien_prueba": c["quien_prueba"], "prueba_que_falta": falta,
        "prueba_entrega": c["prueba_entrega"], "recibo": c["recibo"],
        "motivo_sin_codigo": c["motivo_sin_codigo"], "lugar": c["lugar"],
        "fecha_entrega": c["reportada"], "responsable": c["responsable"],
        "fecha_limite": c["fecha_limite"], "respuesta": c["respuesta"],
        "prueba_aportada": c["prueba_aportada"], "decision": c["decision"],
        "motivo_decision": c["motivo_decision"],
    }


def buscar_caso(con: sqlite3.Connection, caso_id: int) -> sqlite3.Row:
    fila = con.execute(CONSULTA + "WHERE c.id = ?", (caso_id,)).fetchone()
    if fila is None:
        raise ErrorApp("no_existe", "No encontramos ese caso.", 404)
    return fila


class Testimonio(BaseModel):
    canal: Literal["boton", "texto", "voz"]
    recibio: Optional[Literal["si", "parcial", "no"]] = None
    valor_recibido: Optional[int] = Field(default=None, ge=0, le=MAXIMO)
    le_cobraron: bool = False
    valor_cobrado: Optional[int] = Field(default=None, ge=0, le=MAXIMO)


class Aceptacion(BaseModel):
    acepta: bool


class Respuesta(BaseModel):
    respuesta: str = Field(max_length=2000)
    prueba: Optional[str] = Field(default=None, max_length=500)


class Decision(BaseModel):
    decision: Literal["entrega_comprobada", "entrega_no_comprobada"]
    motivo: str = Field(max_length=2000)


@router.post("/mi-apoyo/testimonio")
def guardar_testimonio(datos: Testimonio, con: sqlite3.Connection = Depends(obtener_conexion),
                       solicitud: sqlite3.Row = Depends(solicitud_actual)) -> Dict[str, Any]:
    with transaccion(con):
        e = con.execute("SELECT * FROM entrega WHERE solicitud_id = ?", (solicitud["id"],)).fetchone()
        # Quien ya dijo "sí" puede reclamar después; un caso abierto no se duplica.
        caso = e and con.execute("SELECT 1 FROM caso WHERE entrega_id = ?", (e["id"],)).fetchone()
        if e is None or caso or e["estado"] not in ("reportada", "sin_respuesta", "confirmada"):
            raise ErrorApp("sin_pregunta", "No hay una entrega por confirmar.", 409)
        retiro = con.execute("SELECT prueba FROM retiro WHERE entrega_id = ? AND resultado = 'retirado'",
                             (e["id"],)).fetchone()
        estado, motivos, quien = contrastar(
            {"valor_reportado": e["valor_reportado"], "prueba": retiro and retiro["prueba"]},
            {"recibio": datos.recibio, "valor_recibido": datos.valor_recibido,
             "le_cobraron": datos.le_cobraron})
        if estado == "por_aclarar":
            return {"estado": estado, "caso": None, "mensaje": "No le entendimos. Elija una opción."}
        if estado == "confirmada" and e["estado"] == "confirmada":
            return {"estado": estado, "caso": None, "mensaje": "Ya teníamos su respuesta. Gracias."}
        con.execute(
            "INSERT INTO testimonio (entrega_id, fecha, canal, recibio, valor_recibido, le_cobraron, "
            "valor_cobrado) VALUES (?,?,?,?,?,?,?)",
            (e["id"], ahora(), datos.canal, datos.recibio, datos.valor_recibido,
             int(datos.le_cobraron), datos.valor_cobrado))
        con.execute("UPDATE entrega SET estado = ? WHERE id = ?", (estado, e["id"]))
        anotar(con, "comerciante", "testimonio", "entrega:%d" % e["id"], ", ".join(motivos) or None)
        if estado == "confirmada":
            return {"estado": estado, "caso": None, "mensaje": "Gracias. Su entrega quedó confirmada."}
        limite = (datetime.now(ZONA).date() + timedelta(days=DIAS_PARA_RESPONDER)).isoformat()
        caso_id = con.execute(
            "INSERT INTO caso (entrega_id, motivos, quien_prueba, responsable, fecha_limite, creado) "
            "VALUES (?,?,?,?,?,?)",
            (e["id"], json.dumps(motivos), quien, "Gestor de " + solicitud["ciudad"].capitalize(),
             limite, ahora())).lastrowid
        anotar(con, "sistema", "caso_abierto", "caso:%d" % caso_id)
    return {"estado": estado, "caso": caso_del_comerciante(con, e["id"]),
            "mensaje": "Abrimos un caso. Reclamar no le quita su apoyo."}


def caso_del_comerciante(con: sqlite3.Connection, entrega_id: int) -> Optional[Dict[str, Any]]:
    c = con.execute(CONSULTA + "WHERE c.entrega_id = ?", (entrega_id,)).fetchone()
    if c is None:
        return None
    visibles = ("id", "estado", "que_no_coincide", "quien_prueba", "responsable", "fecha_limite",
                "valor_reportado", "valor_confirmado", "prueba_que_falta", "respuesta", "prueba_aportada", "decision", "motivo_decision")
    completa = ficha(c)
    caso = {k: completa[k] for k in visibles}
    caso["puede_responder"] = c["estado"] == "respondido"
    return caso


@router.post("/mi-apoyo/caso")
def aceptar_o_escalar(datos: Aceptacion, con: sqlite3.Connection = Depends(obtener_conexion),
                      solicitud: sqlite3.Row = Depends(solicitud_actual)) -> Dict[str, Any]:
    escalar_vencidos(con)
    with transaccion(con):
        c = con.execute("SELECT c.* FROM caso c JOIN entrega e ON e.id = c.entrega_id "
                        "WHERE e.solicitud_id = ?", (solicitud["id"],)).fetchone()
        if c is None or c["estado"] != "respondido":
            raise ErrorApp("sin_respuesta_entidad", "Todavía no hay una respuesta para revisar.", 409)
        if datos.acepta:
            con.execute("UPDATE caso SET estado = 'resuelto', decision = 'acuerdo', "
                        "decidido_por = 'ambas partes', resuelto = ? WHERE id = ?", (ahora(), c["id"]))
            con.execute("UPDATE entrega SET estado = 'confirmada' WHERE id = ?", (c["entrega_id"],))
            mensaje = "El caso quedó cerrado por acuerdo."
        else:
            con.execute("UPDATE caso SET estado = 'escalado' WHERE id = ?", (c["id"],))
            mensaje = "Un tercero revisará las pruebas de ambos."
        anotar(con, "comerciante", "caso_acuerdo" if datos.acepta else "caso_escalado", "caso:%d" % c["id"])
    return {"estado": "resuelto" if datos.acepta else "escalado", "mensaje": mensaje}


@router.get("/gestor/casos")
def casos_gestor(con: sqlite3.Connection = Depends(obtener_conexion),
                 _: Dict[str, Any] = Depends(requiere_rol("gestor"))) -> List[Dict[str, Any]]:
    escalar_vencidos(con)
    return [ficha(c) for c in con.execute(CONSULTA + "ORDER BY c.estado = 'resuelto', c.id DESC")]


@router.post("/gestor/casos/{caso_id}/responder")
def responder(caso_id: int, datos: Respuesta, con: sqlite3.Connection = Depends(obtener_conexion),
              usuario: Dict[str, Any] = Depends(requiere_rol("gestor"))) -> Dict[str, Any]:
    if not datos.respuesta.strip():
        raise ErrorApp("falta_respuesta", "Escriba la respuesta de la entidad.", 422)
    escalar_vencidos(con)
    with transaccion(con):
        if buscar_caso(con, caso_id)["estado"] not in ("abierto", "en_revision"):
            raise ErrorApp("caso_cerrado", "Este caso ya no espera su respuesta.", 409)
        con.execute("UPDATE caso SET estado = 'respondido', respuesta = ?, prueba_aportada = ? WHERE id = ?",
                    (datos.respuesta.strip(), (datos.prueba or "").strip() or None, caso_id))
        anotar(con, usuario["usuario"], "caso_respondido", "caso:%d" % caso_id)
    return ficha(buscar_caso(con, caso_id))


@router.get("/tercero/casos")
def casos_tercero(con: sqlite3.Connection = Depends(obtener_conexion),
                  _: Dict[str, Any] = Depends(requiere_rol("tercero"))) -> List[Dict[str, Any]]:
    actualizar_plazos(con)
    escalar_vencidos(con)
    return [ficha(c) for c in con.execute(CONSULTA + "WHERE c.estado = 'escalado' ORDER BY c.id DESC")]


@router.post("/tercero/casos/{caso_id}/decidir")
def decidir(caso_id: int, datos: Decision, con: sqlite3.Connection = Depends(obtener_conexion),
            usuario: Dict[str, Any] = Depends(requiere_rol("tercero"))) -> Dict[str, Any]:
    if not datos.motivo.strip():
        raise ErrorApp("falta_motivo", "Escriba el motivo de la decisión.", 422)
    escalar_vencidos(con)
    with transaccion(con):
        c = buscar_caso(con, caso_id)
        if c["estado"] != "escalado":
            raise ErrorApp("caso_no_escalado", "Este caso no está para decisión de un tercero.", 409)
        con.execute("UPDATE caso SET estado = 'resuelto', decision = ?, motivo_decision = ?, "
                    "decidido_por = ?, resuelto = ? WHERE id = ?",
                    (datos.decision, datos.motivo.strip(), usuario["usuario"], ahora(), caso_id))
        con.execute("UPDATE entrega SET estado = ? WHERE id = ?", (datos.decision, c["entrega_id"]))
        anotar(con, usuario["usuario"], "caso_decidido", "caso:%d" % caso_id, datos.decision)
    return ficha(buscar_caso(con, caso_id))
