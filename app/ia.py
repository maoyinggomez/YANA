"""Relato y resumen con IA. Por ahora SIN IA: botones y plantilla."""
import sqlite3
from typing import Any, Dict

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.base import obtener_conexion
from app.casos import buscar_caso, ficha
from app.seguridad import ErrorApp, requiere_rol, solicitud_actual

router = APIRouter()
NOMBRES = {"no_llego": "la persona dice que no le llegó", "llego_incompleto": "dice que llegó incompleto",
           "valor_menor": "dice que recibió un valor menor", "cobro_indebido": "dice que le cobraron"}


class Relato(BaseModel):
    relato: str = Field(min_length=1, max_length=2000)


def pesos(valor: Any) -> str:
    return "sin dato" if valor is None else "$" + format(valor, ",d").replace(",", ".")


def plantilla(f: Dict[str, Any]) -> str:
    return (
        "La entidad reportó una entrega de %s. No coincide: %s. La persona confirma %s. "
        "Prueba registrada: %s. Prueba que falta: %s. Responde: %s, antes del %s." % (
            pesos(f["valor_reportado"]), "; ".join(NOMBRES[m] for m in f["que_no_coincide"]),
            pesos(f["valor_confirmado"]),
            {"codigo": "código usado", "firma_testigo": "firma con testigo"}.get(f["prueba_entrega"], "ninguna"),
            f["prueba_que_falta"], f["responsable"], f["fecha_limite"]))


@router.post("/mi-apoyo/interpretar")
def interpretar(_: Relato, __: sqlite3.Row = Depends(solicitud_actual)) -> Dict[str, Any]:
    raise ErrorApp("ia_no_disponible", "Elija una de las opciones, por favor.", 503)


@router.post("/gestor/casos/{caso_id}/resumen")
def resumen(caso_id: int, con: sqlite3.Connection = Depends(obtener_conexion),
            _: Dict[str, Any] = Depends(requiere_rol("gestor"))) -> Dict[str, str]:
    return {"texto": plantilla(ficha(buscar_caso(con, caso_id))), "origen": "plantilla"}
