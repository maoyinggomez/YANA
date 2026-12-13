"""Alertas orientativas. Nunca rechaza ni une personas."""
import json
import sqlite3
import unicodedata
from difflib import SequenceMatcher
from typing import Any, Dict, List

from fastapi import APIRouter

from app.seguridad import nombre_legible

router = APIRouter()


def buscar_alertas(conexion: sqlite3.Connection, solicitud_id: int) -> List[Dict[str, Any]]:
    actual = conexion.execute("SELECT s.*, p.documento_hmac, p.telefono_hmac, p.nombre_ficticio FROM solicitud s JOIN persona p ON p.id=s.persona_id WHERE s.id=?", (solicitud_id,)).fetchone()
    if actual is None:
        return []
    filas = conexion.execute("""SELECT p.id, p.documento_hmac, p.telefono_hmac, p.nombre_ficticio,
        rf.fuente, rf.ciudad, rf.tipo_negocio, rf.tipo_apoyo
        FROM persona p JOIN registro_fuente rf ON rf.persona_id=p.id WHERE p.id != ?
        UNION ALL
        SELECT p.id, p.documento_hmac, p.telefono_hmac, p.nombre_ficticio,
        'solicitud previa' AS fuente, s.ciudad, s.tipo_negocio, s.tipo_apoyo
        FROM solicitud s JOIN persona p ON p.id=s.persona_id
        WHERE p.id != ? AND s.id != ?""",
        (actual["persona_id"], actual["persona_id"], solicitud_id)).fetchall()
    def normalizar(texto):
        texto = unicodedata.normalize("NFD", str(texto or "").lower())
        return "".join(c for c in texto if unicodedata.category(c) != "Mn")
    alertas = []
    for row in filas:
        ciudad = str(row["ciudad"] or "").lower()
        ciudad_legible = ciudad.title()
        if row["documento_hmac"] and row["documento_hmac"] == actual["documento_hmac"] and actual["tipo_apoyo"] == row["tipo_apoyo"]:
            nivel, motivo = "alta", "Documento y tipo de apoyo coinciden con una fuente de %s." % ciudad_legible
        elif row["telefono_hmac"] and row["telefono_hmac"] == actual["telefono_hmac"] and row["documento_hmac"] != actual["documento_hmac"]:
            nivel, motivo = "media", "Coincide el teléfono con otro documento."
        elif ciudad == actual["ciudad"].lower() and normalizar(row["tipo_negocio"]) == normalizar(actual["tipo_negocio"]) and SequenceMatcher(None, normalizar(nombre_legible(actual["nombre_ficticio"])), normalizar(nombre_legible(row["nombre_ficticio"]))).ratio() >= 0.75:
            nivel, motivo = "baja", "Nombre parecido y misma ciudad y actividad en %s." % ciudad_legible
        else:
            continue
        fuente = ciudad_legible
        alerta = {"nivel": nivel, "motivo": motivo, "fuentes": [fuente]}
        if alerta not in alertas:
            alertas.append(alerta)
    prioridad = {"alta": 0, "media": 1, "baja": 2}
    return sorted(alertas, key=lambda x: prioridad[x["nivel"]])
