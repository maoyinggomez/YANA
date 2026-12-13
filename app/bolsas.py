"""Cuentas del dinero. Ningún movimiento crea ni pierde un peso."""
import sqlite3
from typing import Any, Dict, List

from fastapi import APIRouter, Depends

from app.base import obtener_conexion
from app.seguridad import ErrorApp, requiere_rol

router = APIRouter()
PARTES = ("retirado", "aprobado_sin_retirar", "reserva", "sin_asignar")


def cuadra(bolsa: Any) -> bool:
    return all(bolsa[p] >= 0 for p in PARTES) and bolsa["destinado"] == sum(bolsa[p] for p in PARTES)


def mover(bolsa: Any, origen: str, destino: str, valor: int) -> Dict[str, Any]:
    """Pasa dinero de una parte a otra sin crear ni perder un peso."""
    if origen not in PARTES or destino not in PARTES or origen == destino:
        raise ValueError("Movimiento desconocido")
    if valor <= 0 or bolsa[origen] < valor:
        raise ValueError("No hay dinero disponible para este movimiento")
    nueva = dict(bolsa)
    nueva[origen] -= valor
    nueva[destino] += valor
    return nueva


def aplicar(con: sqlite3.Connection, programa_id: int, origen: str, destino: str, valor: int) -> None:
    """Mueve dinero en la base. Llámala siempre dentro de transaccion()."""
    if not con.in_transaction:
        raise RuntimeError("bolsas.aplicar necesita una transacción")
    bolsa = con.execute("SELECT * FROM programa WHERE id = ?", (programa_id,)).fetchone()
    try:
        nueva = mover(bolsa, origen, destino, valor)
    except ValueError:
        raise ErrorApp("sin_fondos", "La bolsa no tiene dinero suficiente.", 409)
    con.execute(
        "UPDATE programa SET retirado = ?, aprobado_sin_retirar = ?, reserva = ?, sin_asignar = ? "
        "WHERE id = ?", [nueva[p] for p in PARTES] + [programa_id])


@router.get("/gestor/programas")
def programas(con: sqlite3.Connection = Depends(obtener_conexion),
              _: Dict[str, Any] = Depends(requiere_rol("gestor"))) -> List[Dict[str, Any]]:
    return [dict(f) for f in con.execute("SELECT * FROM programa ORDER BY ciudad, id")]
