"""Consultas en vivo a datos.gov.co: se pide solo el resultado, no la base completa.

El portal (Socrata) hace el conteo y la suma del lado del servidor, en una consulta de
un segundo. La app guarda la respuesta 10 minutos y, si el portal no responde, lo dice
y sigue mostrando la copia local. Ninguna consulta pide datos de personas.
"""
import json
import time
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from fastapi import APIRouter

from app import datos_abiertos as da
from app.base import ahora

router = APIRouter()
ESPERA = 8          # segundos: si el portal tarda más, se usa la copia
VIGENCIA = 600      # segundos que se guarda una respuesta
UNGRD = "2343-nuqp"  # Emergencias UNGRD V2: reporte de emergencias y ayuda humanitaria entregada
_memoria: Dict[str, Any] = {}


def soql(dataset: str, **params: str) -> List[Dict[str, Any]]:
    consulta = urlencode({"$" + k: v for k, v in params.items()})
    req = Request(da.PORTAL + dataset + ".json?" + consulta, headers={"Accept": "application/json", "User-Agent": "yana"})
    with urlopen(req, timeout=ESPERA) as r:
        filas = json.loads(r.read().decode("utf-8"))
    if isinstance(filas, dict):
        raise ValueError(filas.get("message") or "datos.gov.co respondió un error")
    return filas


def _guardado(llave: str, calcular: Callable[[], Dict[str, Any]]) -> Dict[str, Any]:
    """Respuesta guardada 10 minutos. Si el portal falla, se dice y no se inventa nada."""
    previo = _memoria.get(llave)
    if previo and time.time() - previo[0] < VIGENCIA:
        return previo[1]
    try:
        inicio = time.time()
        datos = dict(calcular(), en_vivo=True, consultado=ahora(), segundos=round(time.time() - inicio, 1))
    except (OSError, ValueError, KeyError) as e:
        return {"en_vivo": False, "consultado": ahora(), "motivo": "datos.gov.co no respondió: " + str(e)[:120]}
    _memoria[llave] = (time.time(), datos)
    return datos


def _ciudad(filas: List[Dict[str, Any]], campo: str) -> Dict[str, Dict[str, Any]]:
    salida: Dict[str, Dict[str, Any]] = {}
    for f in filas:
        c = da.ciudad(f.get(campo))
        if not c:
            continue
        actual = salida.setdefault(c, {"contratos": 0, "ultima_firma": ""})
        actual["contratos"] += int(f.get("n") or 0)
        actual["ultima_firma"] = max(actual["ultima_firma"], (f.get("ultima") or "")[:10])
    return salida


def contar_contratos() -> Dict[str, Any]:
    """Cuántos contratos distintos reporta hoy cada portal, por ciudad (sin bajar las filas)."""
    variantes = ",".join("'%s'" % v for v in da._VARIANTES)
    ii = soql(da.SECOP_II, select="ciudad,count(distinct id_contrato) as n,max(fecha_de_firma) as ultima",
              where="fecha_de_firma >= '%sT00:00:00' AND %s AND ciudad in(%s)" % (da.DESDE, da._like("objeto_del_contrato"), variantes),
              group="ciudad")
    i = soql(da.SECOP_I, select="municipio_entidad,count(distinct uid) as n,max(fecha_de_firma_del_contrato) as ultima",
             where="fecha_de_firma_del_contrato >= '%sT00:00:00' AND %s AND municipio_entidad in(%s)" % (da.DESDE, da._like("detalle_del_objeto_a_contratar"), variantes),
             group="municipio_entidad")
    por_ii, por_i = _ciudad(ii, "ciudad"), _ciudad(i, "municipio_entidad")
    ciudades = []
    for c in da.CIUDADES:
        a, b = por_ii.get(c, {}), por_i.get(c, {})
        ciudades.append({"ciudad": c, "secop_ii": a.get("contratos", 0), "secop_i": b.get("contratos", 0),
                         "ultima_firma": max(a.get("ultima_firma", ""), b.get("ultima_firma", "")) or None})
    return {"ciudades": ciudades, "total": sum(c["secop_ii"] + c["secop_i"] for c in ciudades),
            "fuente": "datos.gov.co: SECOP II (jbjy-vk9h) y SECOP I (f789-7hwg), conteo hecho por el portal"}


def _numero(v: Any) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def ayuda_ungrd() -> Dict[str, Any]:
    """Ayuda humanitaria que la UNGRD reporta por el sismo en las tres ciudades."""
    rango = soql(UNGRD, select="min(fecha) as desde,max(fecha) as hasta")[0]
    municipios = ",".join("'%s'" % m for m in ("CALI", "SANTIAGO DE CALI", "PEREIRA", "MANIZALES"))
    filas = soql(UNGRD, select=("upper(municipio) as municipio,count(*) as reportes,"
                                "sum(familias::number) as familias,sum(viv_aver::number) as viviendas_averiadas,"
                                "sum(viv_destru::number) as viviendas_destruidas,sum(kits_de_alimento::number) as kits_alimento,"
                                "sum(kits_de_aseo::number) as kits_aseo,sum(valor_asistencia_humanitaria::number) as valor"),
                 where="upper(evento) like '%%SISMO%%' AND fecha >= '%sT00:00:00' AND upper(municipio) in(%s)" % (da.DESDE, municipios),
                 group="upper(municipio)")
    ciudades = []
    for f in filas:
        c = da.ciudad(f.get("municipio"))
        if c:
            ciudades.append({"ciudad": c, "reportes": int(_numero(f.get("reportes"))), "familias": int(_numero(f.get("familias"))),
                             "viviendas_averiadas": int(_numero(f.get("viviendas_averiadas"))),
                             "viviendas_destruidas": int(_numero(f.get("viviendas_destruidas"))),
                             "kits_alimento": int(_numero(f.get("kits_alimento"))), "kits_aseo": int(_numero(f.get("kits_aseo"))),
                             "valor": int(_numero(f.get("valor")))})
    hasta = (rango.get("hasta") or "")[:10] or None
    return {"publicado": bool(ciudades), "ciudades": ciudades, "datos_desde": (rango.get("desde") or "")[:10] or None, "datos_hasta": hasta,
            "fuente": "UNGRD, Emergencias UNGRD V2 (datos.gov.co, %s)" % UNGRD,
            "enlace": "https://www.datos.gov.co/d/" + UNGRD}


@router.get("/publico/en-vivo/contratos")
def en_vivo_contratos() -> Dict[str, Any]:
    return _guardado("contratos", contar_contratos)


@router.get("/publico/en-vivo/ungrd")
def en_vivo_ungrd() -> Dict[str, Any]:
    return _guardado("ungrd", ayuda_ungrd)
