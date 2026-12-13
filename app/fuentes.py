"""Descarga explícita y lectura local de contratos públicos SECOP II."""
import json
import sqlite3
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from fastapi import APIRouter, Depends

from app.base import RAIZ, ahora, obtener_conexion, transaccion

router = APIRouter()
COPIA = RAIZ / "datos" / "contratos_datos_gov.json"
FUENTE = "datos.gov.co: jbjy-vk9h"
COLUMNAS = ("id_contrato", "nombre_entidad", "ciudad", "fecha_de_firma", "valor_del_contrato", "estado_contrato", "objeto_del_contrato")


def descargar() -> List[Dict[str, Any]]:
    where = "fecha_de_firma >= '2026-08-10T00:00:00' AND (upper(objeto_del_contrato) like '%TERREMOTO%' OR upper(objeto_del_contrato) like '%SISMO%') AND ciudad in('Cali','Pereira','Manizales')"
    params = {"$select": ",".join(COLUMNAS), "$where": where, "$limit": "5000"}
    url = "https://www.datos.gov.co/resource/jbjy-vk9h.json?" + urlencode(params)
    req = Request(url, headers={"Accept": "application/json", "User-Agent": "python-urllib"})
    with urlopen(req, timeout=20) as respuesta:
        data = json.loads(respuesta.read().decode("utf-8"))
    return [{k: fila.get(k) for k in COLUMNAS} for fila in data]


def guardar_contratos(con: sqlite3.Connection, filas: List[Dict[str, Any]], fuente: str = FUENTE, fecha_consulta: str = None) -> int:
    if not filas:
        return 0  # una respuesta vacía no borra la copia anterior
    fecha = fecha_consulta or ahora()
    permitidas = []
    for fila in filas:
        valor = fila.get("valor_del_contrato")
        if valor is not None and str(valor).strip() != "":
            try:
                valor = int(float(valor))
            except (TypeError, ValueError):
                valor = None
        permitidas.append((str(fila.get("id_contrato") or ""), fila.get("nombre_entidad"), fila.get("ciudad"), fila.get("fecha_de_firma"), valor, fila.get("estado_contrato"), fila.get("objeto_del_contrato"), fuente, fecha))
    with transaccion(con):
        con.execute("DELETE FROM contrato_publico WHERE fuente=?", (fuente,))
        con.executemany("INSERT OR REPLACE INTO contrato_publico (id_contrato,entidad,ciudad,fecha_firma,valor,estado,objeto,fuente,fecha_consulta) VALUES (?,?,?,?,?,?,?,?,?)", permitidas)
    COPIA.parent.mkdir(exist_ok=True)
    COPIA.write_text(json.dumps({"fuente": fuente, "actualizado_al": fecha, "contratos": [{k: f.get(k) for k in COLUMNAS} for f in filas]}, ensure_ascii=False, indent=2), encoding="utf-8")
    return len(permitidas)


def actualizar_copia(con: sqlite3.Connection) -> int:
    filas = descargar()
    return guardar_contratos(con, filas)


def leer_copia(con: sqlite3.Connection) -> List[Dict[str, Any]]:
    if COPIA.exists():
        try:
            data = json.loads(COPIA.read_text(encoding="utf-8"))
            filas = data.get("contratos", [])
            if filas:
                return filas
        except (OSError, ValueError):
            pass
    return [dict(fila) for fila in con.execute("SELECT id_contrato,entidad AS nombre_entidad,ciudad,fecha_firma AS fecha_de_firma,valor AS valor_del_contrato,estado AS estado_contrato,objeto AS objeto_del_contrato FROM contrato_publico ORDER BY id_contrato")]



def main() -> None:
    from app.base import conectar, crear_tablas
    con = conectar()
    crear_tablas(con)
    count = actualizar_copia(con)
    print("Copia local actualizada: %d contratos." % count)
    con.close()


if __name__ == "__main__":
    main()
