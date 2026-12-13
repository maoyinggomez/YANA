"""Descarga explícita y lectura local de contratos públicos SECOP II."""
import json
import os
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
FUENTE_CROMA = "Croma: SECOP I y II"
FUENTE_INTEGRADA = "datos.gov.co: SECOP II, SECOP I, SECOP Integrado y Tienda Virtual, sin duplicados"
EXTRA = ("plataforma", "fuentes", "enlace_oficial", "otros_valores")  # trazabilidad de la integración
URL_CROMA = "https://api.croma.run/co/secop/contracts-search/v1"
DEPARTAMENTOS = {"Cali": "Valle del Cauca", "Pereira": "Risaralda", "Manizales": "Caldas"}
ENLACES = RAIZ / "datos" / "enlaces_secop.json"
URL_SECOP_I = "https://www.contratos.gov.co/consultas/detalleProceso.do?numConstancia="
URL_SECOP_II_DATOS = "https://www.datos.gov.co/resource/jbjy-vk9h.json"
COLUMNAS = ("id_contrato", "nombre_entidad", "ciudad", "fecha_de_firma", "valor_del_contrato", "estado_contrato", "objeto_del_contrato")


def descargar() -> List[Dict[str, Any]]:
    where = "fecha_de_firma >= '2026-08-10T00:00:00' AND (upper(objeto_del_contrato) like '%TERREMOTO%' OR upper(objeto_del_contrato) like '%SISMO%') AND ciudad in('Cali','Pereira','Manizales')"
    params = {"$select": ",".join(COLUMNAS), "$where": where, "$limit": "5000"}
    url = "https://www.datos.gov.co/resource/jbjy-vk9h.json?" + urlencode(params)
    req = Request(url, headers={"Accept": "application/json", "User-Agent": "python-urllib"})
    with urlopen(req, timeout=20) as respuesta:
        data = json.loads(respuesta.read().decode("utf-8"))
    return [{k: fila.get(k) for k in COLUMNAS} for fila in data]


def descargar_croma(clave: str) -> List[Dict[str, Any]]:
    """Contratos de SECOP I y II por Croma. Son consultas de copia: 1 crédito cada una."""
    salida: Dict[str, Dict[str, Any]] = {}
    for departamento in DEPARTAMENTOS.values():
        for palabra in ("sismo", "terremoto"):
            for pagina in range(1, 51):  # Croma entrega de a 100: se piden todas las páginas
                cuerpo = {"query": palabra, "department": departamento, "from_date": "2026-08-10", "per_page": 100, "page": pagina}
                req = Request(URL_CROMA, data=json.dumps(cuerpo).encode("utf-8"), headers={
                    "Authorization": "Bearer " + clave, "Content-Type": "application/json", "User-Agent": "python-urllib"})
                with urlopen(req, timeout=30) as respuesta:
                    filas = json.loads(respuesta.read().decode("utf-8")).get("data", {}).get("results", [])
                for f in filas:
                    if f.get("entity_city") not in DEPARTAMENTOS:
                        continue
                    salida[f["id"]] = {"id_contrato": f["id"], "nombre_entidad": f.get("entity"), "ciudad": f.get("entity_city"),
                                       "fecha_de_firma": f.get("sign_date"), "valor_del_contrato": f.get("value"),
                                       "estado_contrato": f.get("status"), "objeto_del_contrato": (f.get("object") or "")[:300]}
                if len(filas) < 100:
                    break
    return list(salida.values())


def _numero(id_contrato: Any) -> str:
    return str(id_contrato or "").split(":")[-1]  # Croma antepone "secop_ii:"


def conservar(filas: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Suma a la descarga los contratos de la copia marcados para conservar."""
    try:
        previas = json.loads(COPIA.read_text(encoding="utf-8")).get("contratos", [])
    except (OSError, ValueError):
        return filas
    fijas = {_numero(f.get("id_contrato")): f for f in previas if f.get("conservar")}
    salida = []
    for fila in filas:
        if fijas.pop(_numero(fila.get("id_contrato")), None):
            fila = dict(fila, conservar=True)
        salida.append(fila)
    return salida + list(fijas.values())


def guardar_contratos(con: sqlite3.Connection, filas: List[Dict[str, Any]], fuente: str = FUENTE, fecha_consulta: str = None,
                      informe: Dict[str, Any] = None) -> int:
    if not filas:
        return 0  # una respuesta vacía no borra la copia anterior
    fecha = fecha_consulta or ahora()
    filas = conservar(filas)
    permitidas = []
    for fila in filas:
        valor = fila.get("valor_del_contrato")
        if valor is not None and str(valor).strip() != "":
            try:
                valor = int(float(valor))
            except (TypeError, ValueError):
                valor = None
        permitidas.append((str(fila.get("id_contrato") or ""), fila.get("nombre_entidad"), fila.get("ciudad"), fila.get("fecha_de_firma"), valor, fila.get("estado_contrato"), fila.get("objeto_del_contrato"), fila.get("fuente") or fuente, fecha))
    with transaccion(con):
        con.execute("DELETE FROM contrato_publico WHERE fuente=?", (fuente,))
        con.executemany("INSERT OR REPLACE INTO contrato_publico (id_contrato,entidad,ciudad,fecha_firma,valor,estado,objeto,fuente,fecha_consulta) VALUES (?,?,?,?,?,?,?,?,?)", permitidas)
    COPIA.parent.mkdir(exist_ok=True)
    copia = {"fuente": fuente, "actualizado_al": fecha}
    if informe:
        copia["informe"] = informe
    copia["contratos"] = [{k: f.get(k) for k in COLUMNAS + EXTRA + ("fuente", "conservar") if k in COLUMNAS or k in f} for f in filas]
    COPIA.write_text(json.dumps(copia, ensure_ascii=False, indent=2), encoding="utf-8")
    return len(permitidas)


def actualizar_copia(con: sqlite3.Connection) -> int:
    """Primero la integración de datos abiertos (todas las fuentes, sin duplicados).
    Si datos.gov.co no responde: Croma si hay clave, y si no, la consulta simple de SECOP II."""
    from app import datos_abiertos
    try:
        r = datos_abiertos.integrar()
        if r["contratos"]:
            return guardar_contratos(con, r["contratos"], fuente=FUENTE_INTEGRADA, informe=r["informe"])
    except (OSError, ValueError, KeyError):
        pass
    clave = os.environ.get("CROMA_API_KEY")
    if clave:
        try:
            filas = descargar_croma(clave)
            if filas:
                return guardar_contratos(con, filas, fuente=FUENTE_CROMA)
        except (OSError, ValueError, KeyError):
            pass
    return guardar_contratos(con, descargar())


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



def enlace_oficial(id_contrato: Any, enlaces: Dict[str, str]) -> str:
    """Página oficial del contrato. SECOP I: sale del número de constancia. SECOP II: de la copia de enlaces."""
    texto = str(id_contrato or "")
    plataforma, _, numero = texto.partition(":")
    if plataforma == "secop_i":
        constancia = "-".join(numero.split("-")[:3])
        return URL_SECOP_I + constancia if constancia.count("-") == 2 else ""
    if plataforma == "secop_ii":
        return enlaces.get(numero, "")
    return ""


def leer_enlaces() -> Dict[str, str]:
    try:
        return json.loads(ENLACES.read_text(encoding="utf-8")).get("enlaces", {})
    except (OSError, ValueError):
        return {}


def actualizar_enlaces(filas: List[Dict[str, Any]]) -> int:
    """Pide a datos.gov.co la página oficial de cada contrato de SECOP II y la guarda aparte."""
    enlaces = leer_enlaces()
    faltan = [str(f["id_contrato"]).split(":", 1)[1] for f in filas if str(f.get("id_contrato") or "").startswith("secop_ii:")]
    faltan = [n for n in faltan if n not in enlaces]
    for i in range(0, len(faltan), 50):
        grupo = faltan[i:i + 50]
        consulta = urlencode({"$select": "id_contrato,urlproceso", "$where": "id_contrato in(%s)" % ",".join("'%s'" % n.replace("'", "") for n in grupo), "$limit": 1000})
        with urlopen(Request(URL_SECOP_II_DATOS + "?" + consulta, headers={"User-Agent": "yana"}), timeout=60) as r:
            for fila in json.loads(r.read().decode("utf-8")):
                url = (fila.get("urlproceso") or {}).get("url", "")
                if url.startswith("https://community.secop.gov.co/"):
                    enlaces[fila["id_contrato"]] = url.replace("&isModal=true&asPopupView=true", "")
    ENLACES.write_text(json.dumps({"fuente": "datos.gov.co: jbjy-vk9h (urlproceso)", "actualizado_al": ahora(), "enlaces": enlaces}, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
    return len(enlaces)


def main() -> None:
    from app import seguridad
    from app.base import conectar, crear_tablas
    seguridad.cargar_env()
    con = conectar()
    crear_tablas(con)
    count = actualizar_copia(con)
    print("Copia local actualizada: %d contratos." % count)
    try:
        print("Enlaces oficiales de SECOP II: %d." % actualizar_enlaces(leer_copia(con)))
    except (OSError, ValueError, KeyError) as e:
        print("No se pudieron traer los enlaces de SECOP II:", e)
    con.close()


if __name__ == "__main__":
    main()
