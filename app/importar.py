"""Archivos de ciudades y datos de ejemplo."""
import sqlite3

from fastapi import APIRouter

router = APIRouter()


def cargar_ejemplos(con: sqlite3.Connection) -> None:
    """main.py la llama al encender si no hay programas. La construye Codex."""
