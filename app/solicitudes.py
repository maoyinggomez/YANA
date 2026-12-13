"""Registro, consulta del comerciante, decisión del gestor y lotes."""
import json
import sqlite3
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends
import re

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator
from typing_extensions import Literal

from app import duplicados
from app.base import ZONA, ahora, anotar, obtener_conexion, transaccion
from app.casos import caso_del_comerciante, escalar_vencidos
from app.entregas import MAXIMO, actualizar_plazos, crear_entrega
from app.seguridad import (ErrorApp, cifrar, demo_abierta, descifrar, es_ficticio, huella, nombre_legible,
                           nuevo_codigo_consulta, requiere_rol, solicitud_actual)

router = APIRouter()


class Enfoque(BaseModel):
    """Preguntas opcionales de enfoque diferencial. No cambian la decisión: solo sirven para
    saber, en totales, si los apoyos llegan a mujeres, jóvenes, comunidades étnicas,
    personas con discapacidad y zonas rurales. Son datos sensibles: se guardan cifrados."""
    genero: Literal["mujer", "hombre", "otro", "no_dice"] = "no_dice"
    edad: Literal["joven", "adulto", "mayor", "no_dice"] = "no_dice"
    etnia: Literal["indigena", "afro", "rrom", "ninguna", "no_dice"] = "no_dice"
    discapacidad: Literal["si", "no", "no_dice"] = "no_dice"
    rural: Literal["si", "no", "no_dice"] = "no_dice"


class Nueva(BaseModel):
    autoriza: bool
    tipo_documento: Literal["CC", "CE", "PPT", "TI"] = "CC"
    nombre: str = Field(min_length=1, max_length=80)
    documento: str = Field(min_length=5, max_length=20)
    telefono: str = Field(min_length=7, max_length=20)
    ciudad: Literal["cali", "pereira", "manizales"]
    barrio: Optional[str] = Field(default=None, max_length=80)
    tipo_negocio: str = Field(min_length=1, max_length=60)
    perdida: Optional[str] = Field(default=None, max_length=60)
    tipo_apoyo: str = Field(min_length=1, max_length=60)
    clave_idempotencia: str = Field(min_length=8, max_length=100)
    enfoque: Optional[Enfoque] = None
    # A quién afecta: cómo vende y cuántas personas viven del negocio (no son datos sensibles).
    forma_venta: Optional[Literal["ambulante", "estacionario", "tienda"]] = None
    personas_hogar: Optional[Literal["1", "2_3", "4_5", "6_mas"]] = None

    @field_validator("telefono")
    @classmethod
    def _celular(cls, v: str) -> str:
        """Celular colombiano: 10 dígitos que empiezan en 3 (se aceptan espacios, guiones y +57)."""
        if re.fullmatch(r"FIC-\d{7}", v.strip().upper()):
            return v.strip().upper()  # datos de prueba del equipo
        n = re.sub(r"[\s\-().]", "", v)
        n = re.sub(r"^(\+?57)(?=3\d{9}$)", "", n)
        if not re.fullmatch(r"3\d{9}", n):
            raise ValueError("El celular debe tener 10 dígitos y empezar por 3.")
        return n

    @field_validator("nombre", "tipo_negocio", "tipo_apoyo", "barrio", "perdida")
    @classmethod
    def _texto_recortado(cls, v: Optional[str], info: ValidationInfo) -> Optional[str]:
        if v is None:
            return None
        texto = " ".join(v.split())
        if not texto:
            if info.field_name in ("barrio", "perdida"):
                return None
            raise ValueError("Este campo no puede estar vacío.")
        return texto

    @model_validator(mode="after")
    def _documento(self) -> "Nueva":
        """Cédula, CE o PPT: 6 a 10 dígitos. Tarjeta de identidad: 10 u 11. Sin puntos ni espacios."""
        v = self.documento.strip().upper()
        if re.fullmatch(r"FIC-\d{6}", v):
            self.documento = v  # datos de prueba del equipo
            return self
        n = re.sub(r"[\s.\-]", "", v)
        rango = (10, 11) if self.tipo_documento == "TI" else (6, 10)
        if not (n.isdigit() and rango[0] <= len(n) <= rango[1]):
            raise ValueError("El número de documento debe tener entre %d y %d dígitos." % rango)
        self.documento = n
        return self


class Decision(BaseModel):
    decision: Literal["aprobada", "no_aprobada", "en_revision"]
    motivo: str = Field(max_length=1000)
    programa_id: Optional[int] = None
    valor: Optional[int] = Field(default=None, gt=0, le=MAXIMO)


class Lote(BaseModel):
    ids: List[int] = Field(min_length=1, max_length=200)
    programa_id: int
    valor: int = Field(gt=0, le=MAXIMO)
    motivo: str = Field(max_length=1000)


def _guardar_alertas(con: sqlite3.Connection, solicitud_id: int) -> List[Dict[str, Any]]:
    alertas = duplicados.buscar_alertas(con, solicitud_id)
    for a in alertas:
        if not con.execute("SELECT 1 FROM alerta_duplicado WHERE solicitud_id = ? AND nivel = ? AND motivo = ?",
                           (solicitud_id, a["nivel"], a["motivo"])).fetchone():
            con.execute("INSERT INTO alerta_duplicado (solicitud_id, nivel, motivo, fuentes) VALUES (?,?,?,?)",
                        (solicitud_id, a["nivel"], a["motivo"], json.dumps(a["fuentes"], ensure_ascii=False)))
    return alertas


def _enfoque_cifrado(enfoque: Optional[Enfoque]) -> Optional[str]:
    """Solo guarda algo si la persona respondió al menos una pregunta."""
    if enfoque is None:
        return None
    respuestas = {k: v for k, v in enfoque.model_dump().items() if v != "no_dice"}
    return cifrar(json.dumps(respuestas, sort_keys=True)) if respuestas else None


EN_CENSO = ("EXISTS (SELECT 1 FROM persona o JOIN registro_fuente f ON f.persona_id = o.id "
            "WHERE o.documento_hmac = p.documento_hmac)")


@router.post("/solicitudes", status_code=201)
def registrar(datos: Nueva, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    if not datos.autoriza:
        raise ErrorApp("sin_autorizacion", "Necesitamos su autorización para guardar sus datos.", 422)
    if demo_abierta() and not es_ficticio(datos.documento, datos.telefono):
        raise ErrorApp("solo_ficticios", "En la demostración solo se aceptan datos ficticios: documento que empiece por 0000 "
                       "y celular 300 000 ####. No escriba sus datos reales.", 422)
    documento = huella("documento", datos.documento)
    with transaccion(con):
        previa = con.execute("SELECT s.*, p.documento_hmac FROM solicitud s JOIN persona p ON p.id = s.persona_id "
                             "WHERE s.clave_idempotencia = ?", (datos.clave_idempotencia,)).fetchone()
        if previa is not None:
            if previa["documento_hmac"] != documento:
                raise ErrorApp("clave_repetida", "Ese envío pertenece a otra solicitud.", 409)
            return {"codigo": descifrar(previa["codigo_cifrado"]), "estado": previa["estado"],
                    "mensaje": "Ya teníamos su solicitud. Este es su código."}
        persona_id = con.execute(
            "INSERT INTO persona (documento_hmac, telefono_hmac, telefono_cifrado, nombre_ficticio, "
            "autorizacion_fecha, tipo_documento) VALUES (?,?,?,?,?,?)",
            (documento, huella("telefono", datos.telefono), cifrar(datos.telefono),
             cifrar(" ".join(datos.nombre.split())), ahora(), datos.tipo_documento)).lastrowid
        codigo = nuevo_codigo_consulta()
        solicitud_id = con.execute(
            "INSERT INTO solicitud (persona_id, codigo_hash, codigo_cifrado, ciudad, barrio, tipo_negocio, "
            "perdida, tipo_apoyo, clave_idempotencia, creada, enfoque_cifrado, forma_venta, personas_hogar) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (persona_id, huella("consulta", codigo), cifrar(codigo), datos.ciudad, datos.barrio,
             datos.tipo_negocio, datos.perdida, datos.tipo_apoyo, datos.clave_idempotencia, ahora(),
             _enfoque_cifrado(datos.enfoque), datos.forma_venta, datos.personas_hogar)).lastrowid
        alertas = _guardar_alertas(con, solicitud_id)
        en_censo = con.execute("SELECT %s FROM persona p WHERE p.id = ?" % EN_CENSO, (persona_id,)).fetchone()[0]
        # Con alerta o fuera del censo, la mira una persona. Nunca se rechaza aquí.
        estado = "en_revision" if alertas or not en_censo else "recibida"
        con.execute("UPDATE solicitud SET estado = ? WHERE id = ?", (estado, solicitud_id))
        anotar(con, "comerciante", "solicitud_creada", "solicitud:%d" % solicitud_id)
    return {"codigo": codigo, "estado": estado, "mensaje": "Recibimos su solicitud. Guarde este código."}


TEXTOS = {
    "recibida": ("Recibimos su solicitud.", "Una persona la va a revisar."),
    "en_revision": ("Una persona está revisando su solicitud.", "Vuelva a consultar con su código."),
    "no_aprobada": ("Su solicitud no fue aprobada.", "Puede pedir que la revisen otra vez."),
    "por_retirar": ("Su apoyo fue aprobado.", "Dé este código solo cuando tenga la ayuda en la mano."),
    "vencida": ("Se venció el plazo para retirar.", "Hable con la entidad para revisar su caso."),
    "reportada": ("La entidad dice que ya le entregó.", "Cuéntenos si le llegó."),
    "sin_respuesta": ("La entidad dice que ya le entregó.", "Cuéntenos si le llegó."),
    "confirmada": ("Su entrega quedó confirmada.", "No tiene que hacer nada más."),
    "en_disputa": ("Su caso está en revisión.", "La entidad debe responder antes de la fecha límite."),
    "entrega_comprobada": ("Un tercero decidió: entrega comprobada.", "El caso quedó cerrado."),
    "entrega_no_comprobada": ("Un tercero decidió: entrega no comprobada.",
                              "Una persona revisará si corresponde un nuevo pago."),
}


@router.get("/mi-apoyo")
def mi_apoyo(con: sqlite3.Connection = Depends(obtener_conexion),
             s: sqlite3.Row = Depends(solicitud_actual)) -> Dict[str, Any]:
    actualizar_plazos(con)
    escalar_vencidos(con)
    e = con.execute("SELECT * FROM entrega WHERE solicitud_id = ?", (s["id"],)).fetchone()
    caso = caso_del_comerciante(con, e["id"]) if e else None
    mensaje, que_sigue = TEXTOS[e["estado"] if e else s["estado"]]
    if caso and caso["puede_responder"]:
        que_sigue = "La entidad respondió. Díganos si está de acuerdo."
    elif caso and caso["estado"] == "escalado":
        que_sigue = "Un tercero revisará las pruebas de ambos."
    por_retirar = bool(e) and e["estado"] == "por_retirar"
    preparada = None
    if por_retirar and e["valor_preparado"] is not None:
        menor = e["valor_preparado"] < e["valor_aprobado"]
        preparada = {"valor": e["valor_preparado"], "lugar": e["lugar_preparado"],
                     "alerta": "Es menos de lo aprobado. No dé el código todavía." if menor else None}
    pasaporte = _pasaporte(con, s, e)
    return {
        "estado": s["estado"], "estado_entrega": e["estado"] if e else None,
        "mensaje": mensaje, "que_sigue": que_sigue, "motivo": s["motivo"],
        "valor_aprobado": e["valor_aprobado"] if e else None,
        "valor_reportado": e["valor_reportado"] if e else None,
        "numero_entrega": e["id"] if e else None,  # la persona lo dice en el punto
        "vence": e["vence"] if por_retirar else None,
        "codigo_entrega": descifrar(e["codigo_cifrado"]) if por_retirar else None,
        "entrega_preparada": preparada,
        "preguntar_llegada": bool(e) and e["estado"] in ("reportada", "sin_respuesta"),
        "pasaporte": pasaporte, "caso": caso,
        "registro_unico_desde": s["creada"],  # quedó identificado, esté o no en los archivos de la alcaldía
        "actualizado": max((p["fecha"] for p in pasaporte if p.get("fecha")), default=s["creada"]),  # HU-02
    }


def _pasaporte(con: sqlite3.Connection, s: sqlite3.Row, e: Optional[sqlite3.Row]) -> List[Dict[str, str]]:
    pasos = [("solicitud", s["creada"], "Recibimos su solicitud. Quedó en el registro único de Cali, Pereira y Manizales.")]
    if s["decidida"]:
        pasos.append(("decision", s["decidida"],
                      "Fue aprobada." if s["estado"] == "aprobada" else "No fue aprobada."))
    if e and e["reportada"]:
        pasos.append(("entrega", e["reportada"], "La entidad reportó la entrega."))
        for t in con.execute("SELECT * FROM testimonio WHERE entrega_id = ? ORDER BY id", (e["id"],)):
            bien = t["recibio"] == "si" and not t["le_cobraron"] and (
                t["valor_recibido"] is None or t["valor_recibido"] >= e["valor_reportado"])
            pasos.append(("confirmacion", t["fecha"],
                          "Usted confirmó que le llegó." if bien else "Usted contó que algo no coincide."))
        c = con.execute("SELECT * FROM caso WHERE entrega_id = ? AND resuelto IS NOT NULL", (e["id"],)).fetchone()
        if c:
            pasos.append(("cierre", c["resuelto"], {
                "acuerdo": "El caso se cerró por acuerdo.",
                "entrega_comprobada": "Un tercero decidió: entrega comprobada.",
                "entrega_no_comprobada": "Un tercero decidió: entrega no comprobada.",
            }[c["decision"]]))
    return [{"paso": p, "fecha": f, "texto": t} for p, f, t in pasos]


@router.get("/gestor/solicitudes")
def lista(con: sqlite3.Connection = Depends(obtener_conexion),
          _: Dict[str, Any] = Depends(requiere_rol("gestor"))) -> List[Dict[str, Any]]:
    filas = con.execute(
        "SELECT s.id, p.nombre_ficticio AS nombre, s.ciudad, s.barrio, s.tipo_negocio, s.perdida, "
        "s.forma_venta, s.personas_hogar, "
        "s.tipo_apoyo, s.estado, s.motivo, s.creada, %s AS en_censo "
        "FROM solicitud s JOIN persona p ON p.id = s.persona_id "
        "ORDER BY s.estado IN ('aprobada','no_aprobada'), s.id DESC" % EN_CENSO).fetchall()
    salida = []
    for f in filas:
        d = dict(f, en_censo=bool(f["en_censo"]), nombre=nombre_legible(f["nombre"]))
        pendiente = f["estado"] in ("recibida", "en_revision")
        d["alertas"] = duplicados.buscar_alertas(con, f["id"]) if pendiente else []
        d["apta_lote"] = pendiente and not d["alertas"]
        salida.append(d)
    return salida


def _aprobar(con: sqlite3.Connection, solicitud_id: int, programa_id: Optional[int], valor: Optional[int],
             motivo: str, actor: str, en_lote: bool) -> int:
    """Aprobar, separar el dinero y crear el código: todo o nada."""
    with transaccion(con):
        s = _pendiente(con, solicitud_id)
        if _guardar_alertas(con, solicitud_id) and en_lote:
            raise ErrorApp("tiene_alerta", "Tiene una alerta. Debe revisarla una persona.", 409)
        programa = con.execute("SELECT * FROM programa WHERE id = ?", (programa_id,)).fetchone()
        if programa is None or valor is None:
            raise ErrorApp("falta_programa", "Elija el programa y el valor.", 422)
        if programa["ciudad"] != s["ciudad"]:
            raise ErrorApp("otra_ciudad", "El programa es de otra ciudad.", 409)
        if programa["fecha_limite"] < datetime.now(ZONA).date().isoformat():
            raise ErrorApp("programa_vencido", "El programa ya cerró.", 409)
        con.execute("UPDATE solicitud SET estado = 'aprobada', motivo = ?, programa_id = ?, decidida = ?, "
                    "decidida_por = ? WHERE id = ?", (motivo, programa_id, ahora(), actor, solicitud_id))
        entrega_id = crear_entrega(con, solicitud_id, programa, valor)
        _cerrar_alertas(con, solicitud_id, "aprobada", motivo, actor)
        anotar(con, actor, "aprobada_en_lote" if en_lote else "aprobada", "solicitud:%d" % solicitud_id, motivo)
    return entrega_id


def _cerrar_alertas(con: sqlite3.Connection, solicitud_id: int, decision: str, motivo: str, actor: str) -> None:
    """RF-14: cada coincidencia queda con quién la revisó, cuándo y qué se decidió."""
    revision = json.dumps({"por": actor, "fecha": ahora(), "decision": decision, "motivo": motivo}, ensure_ascii=False)
    abiertas = con.execute("UPDATE alerta_duplicado SET revision = ? WHERE solicitud_id = ? AND revision IS NULL",
                           (revision, solicitud_id)).rowcount
    if abiertas:
        anotar(con, actor, "duplicado_revisado", "solicitud:%d" % solicitud_id, motivo)


def _pendiente(con: sqlite3.Connection, solicitud_id: int, reabrir: bool = False) -> sqlite3.Row:
    s = con.execute("SELECT * FROM solicitud WHERE id = ?", (solicitud_id,)).fetchone()
    if s is None:
        raise ErrorApp("no_existe", "No encontramos esa solicitud.", 404)
    if s["estado"] not in ("recibida", "en_revision") and not (reabrir and s["estado"] == "no_aprobada"):
        raise ErrorApp("ya_decidida", "Esta solicitud ya tiene una decisión.", 409)
    return s


def _motivo(texto: str) -> str:
    if not texto.strip():
        raise ErrorApp("falta_motivo", "Escriba el motivo de la decisión.", 422)
    return texto.strip()


@router.post("/gestor/solicitudes/{solicitud_id}/decision")
def decidir(solicitud_id: int, datos: Decision, con: sqlite3.Connection = Depends(obtener_conexion),
            usuario: Dict[str, Any] = Depends(requiere_rol("gestor"))) -> Dict[str, Any]:
    motivo = _motivo(datos.motivo)
    if datos.decision == "aprobada":
        entrega_id = _aprobar(con, solicitud_id, datos.programa_id, datos.valor, motivo, usuario["usuario"], False)
        return {"id": solicitud_id, "estado": "aprobada", "entrega_id": entrega_id}
    with transaccion(con):
        _pendiente(con, solicitud_id, reabrir=datos.decision == "en_revision")
        final = datos.decision == "no_aprobada"
        con.execute("UPDATE solicitud SET estado = ?, motivo = ?, decidida = ?, decidida_por = ? WHERE id = ?",
                    (datos.decision, motivo, ahora() if final else None,
                     usuario["usuario"] if final else None, solicitud_id))
        if final:
            _cerrar_alertas(con, solicitud_id, "no_aprobada", motivo, usuario["usuario"])
        anotar(con, usuario["usuario"], datos.decision, "solicitud:%d" % solicitud_id, motivo)
    return {"id": solicitud_id, "estado": datos.decision}


@router.post("/gestor/lotes")
def aprobar_lote(datos: Lote, con: sqlite3.Connection = Depends(obtener_conexion),
                 usuario: Dict[str, Any] = Depends(requiere_rol("gestor"))) -> Dict[str, Any]:
    motivo = _motivo(datos.motivo)
    aprobadas, omitidas = [], []
    for i in dict.fromkeys(datos.ids):
        try:
            _aprobar(con, i, datos.programa_id, datos.valor, motivo, usuario["usuario"], True)
            aprobadas.append(i)
        except ErrorApp as e:
            omitidas.append({"id": i, "motivo": e.mensaje})
    return {"aprobadas": aprobadas, "omitidas": omitidas}
