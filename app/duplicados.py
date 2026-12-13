"""Alertas de posible duplicado. Nunca rechaza ni une personas."""
import sqlite3
from typing import Any, Dict, List

from fastapi import APIRouter

router = APIRouter()


def buscar_alertas(conexion: sqlite3.Connection, solicitud_id: int) -> List[Dict[str, Any]]:
    """Devuelve [{"nivel", "motivo", "fuentes"}]. PENDIENTE: la construye Codex."""
    return []
