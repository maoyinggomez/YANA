"""Datos reales de Croma: DANE por ciudad y el contrato de Pereira en SECOP II.

Se descargan a mano (python -m app.croma) y se guardan en datos/indicadores_croma.json.
El tablero lee siempre esa copia, así no depende de que Croma responda.
Solo se guardan cifras agregadas y datos de la entidad, nunca datos de personas.
"""
import json
import os
from typing import Any, Dict, List, Optional
from urllib.request import Request, urlopen

from fastapi import APIRouter

from app.base import RAIZ, ahora
from app.seguridad import ErrorApp

router = APIRouter()
COPIA = RAIZ / "datos" / "indicadores_croma.json"
API = "https://api.croma.run"
CIUDADES = {"cali": "76001", "pereira": "66001", "manizales": "17001"}
CONTRATO_PEREIRA = "secop_ii:CO1.PCCNTR.9915421"
ANTES = "2026-07"  # trimestre móvil mayo a julio: termina antes del sismo del 10 de agosto
# Solo estos campos del contrato. El registro trae también nombre y datos del representante legal.
CAMPOS_CONTRATO = ("contract_id", "entity", "entity_city", "provider", "object", "contract_type", "modality",
                   "modality_justification", "status", "value", "invoiced_value", "paid_value")


def _pedir(ruta: str, cuerpo: Dict[str, Any]) -> Dict[str, Any]:
    clave = os.environ.get("CROMA_API_KEY", "")
    req = Request(API + ruta, data=json.dumps(cuerpo).encode("utf-8"), method="POST",
                  headers={"Content-Type": "application/json", "Authorization": "Bearer " + clave})
    with urlopen(req, timeout=90) as r:
        return json.loads(r.read().decode("utf-8"))["data"]


def _informalidad(codigo: str) -> Dict[str, Any]:
    d = _pedir("/co/dane/municipal-ipm/v1", {"territory_code": codigo})
    r = d["results"][0]
    valor = next(x["total"] for x in r["deprivations"] if x["indicator"] == "Trabajo informal")
    return {"valor": valor, "anio": r["year"], "as_of": d["as_of"],
            "fuente": "DANE, Índice de Pobreza Multidimensional municipal (censo 2018), vía Croma"}


def _desempleo(codigo: str) -> Dict[str, Any]:
    d = _pedir("/co/dane/labour-market/v1", {
        "territory_code": codigo, "indicator_code": "unemployment_rate", "period_type": "rolling_quarter",
        "domain": "total", "from_date": "2026-01-01", "per_page": 24})
    serie = sorted(d["results"], key=lambda x: x["period"])
    ultimo = serie[-1]
    antes = next((x for x in serie if x["period"] == ANTES), None)
    return {
        "territorio": ultimo["territory_name"],
        "antes": None if antes is None else {"periodo": antes["period"], "valor": round(antes["value"], 1)},
        "ultimo": {"periodo": ultimo["period"], "valor": round(ultimo["value"], 1)},
        "serie": [{"periodo": x["period"], "valor": round(x["value"], 1)} for x in serie],
        "as_of": d["as_of"],
        "fuente": "DANE, Gran Encuesta Integrada de Hogares (GEIH), trimestre móvil, vía Croma",
    }


def _contrato() -> Optional[Dict[str, Any]]:
    d = _pedir("/co/secop/contract-record/v1", {"record_id": CONTRATO_PEREIRA})
    if not d.get("found"):
        return None
    c = d["contract"]
    datos = {k: c.get(k) for k in CAMPOS_CONTRATO}
    datos.update({"as_of": d["as_of"], "fuente": "SECOP II, vía Croma"})
    return datos


def descargar() -> Dict[str, Any]:
    ciudades: List[Dict[str, Any]] = []
    for ciudad, codigo in CIUDADES.items():
        ciudades.append({"ciudad": ciudad, "divipola": codigo,
                         "trabajo_informal": _informalidad(codigo), "desempleo": _desempleo(codigo)})
    return {"fuente": "Croma (api.croma.run)", "consultado": ahora(), "ciudades": ciudades,
            "contrato_pereira": _contrato()}


def guardar(datos: Dict[str, Any]) -> None:
    COPIA.parent.mkdir(exist_ok=True)
    COPIA.write_text(json.dumps(datos, ensure_ascii=False, indent=2), encoding="utf-8")


def leer() -> Dict[str, Any]:
    try:
        return json.loads(COPIA.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise ErrorApp("sin_copia", "Aún no hay una copia de los datos del DANE.", 404)


@router.get("/publico/indicadores")
def indicadores() -> Dict[str, Any]:
    return leer()


def main() -> None:
    from app.seguridad import cargar_env
    cargar_env()
    guardar(descargar())
    print("Copia actualizada: " + str(COPIA))


if __name__ == "__main__":
    main()
