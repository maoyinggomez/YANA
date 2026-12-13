"""Datos abiertos del sismo, en un solo lugar, ordenados y sin duplicados.

Fuentes (datos.gov.co, sin clave):
- SECOP II, contratos electrónicos (jbjy-vk9h).
- SECOP I, procesos de compra pública (f789-7hwg).
- SECOP Integrado (rpmr-utcd): repite I y II, y a veces trae contratos que faltan en los otros dos.
- Tienda Virtual del Estado (rgxm-mmea): órdenes de compra, que no pasan por SECOP I ni II.
- Croma (opcional, con CROMA_API_KEY): otra copia de SECOP I y II.

Cada contrato queda una sola vez, con una llave estable:
- SECOP II: secop_ii:CO1.PCCNTR.<n>
- SECOP I:  secop_i:<constancia>-<adjudicación> (o secop_i:<constancia> si solo lo trae el Integrado)
- Tienda Virtual: tvec:<orden>
y la lista de fuentes donde apareció. Si dos fuentes no coinciden en el valor, se anota.

Nunca se piden datos del contratista (nombre, documento): no hacen falta para seguir el dinero.
"""
import json
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
import os
import re
import unicodedata
from typing import Any, Callable, Dict, Iterator, List, Optional, Tuple
from urllib.parse import urlencode
from urllib.request import Request, urlopen

PORTAL = "https://www.datos.gov.co/resource/"
SECOP_II, SECOP_I, INTEGRADO, TIENDA = "jbjy-vk9h", "f789-7hwg", "rpmr-utcd", "rgxm-mmea"
NOMBRE_FUENTE = {SECOP_II: "SECOP II (datos.gov.co)", SECOP_I: "SECOP I (datos.gov.co)", INTEGRADO: "SECOP Integrado (datos.gov.co)",
                 TIENDA: "Tienda Virtual del Estado (datos.gov.co)", "croma": "Croma"}
CIUDADES = ("Cali", "Pereira", "Manizales")
DESDE = "2026-08-10"     # fecha del sismo
POR_PAGINA = 1000
MAXIMO = 20000           # tope: nunca se queda paginando sin fin
URL_SECOP_I = "https://www.contratos.gov.co/consultas/detalleProceso.do?numConstancia="


def plano(texto: Any) -> str:
    t = unicodedata.normalize("NFD", str(texto or ""))
    return re.sub(r"\s+", " ", "".join(c for c in t if unicodedata.category(c) != "Mn")).upper().strip()


def ciudad(texto: Any) -> Optional[str]:
    """«CALI», «Santiago de Cali», «SANTIAGO DE CALI DISTRITO ESPECIAL» → «Cali»."""
    t = plano(texto)
    for c in CIUDADES:
        if t == c.upper() or t.startswith(c.upper() + " ") or (c == "Cali" and t.startswith("SANTIAGO DE CALI")):
            return c
    return None


# «Sismo» o «terremoto», aunque SECOP los pegue a otra palabra («POS TERREMOTOPROMOVIENDO»). «Sismorresistente» o «sismo resistente» hablan
# de la norma de construcción, no del sismo: no cuentan.
_PALABRA = re.compile(r"(SISMO|TERREMOTO)(?!S?\s*-?\s*R?RESISTENT)")


def es_del_sismo(*textos: Any) -> bool:
    return any(_PALABRA.search(plano(t)) for t in textos)


def entero(v: Any) -> Optional[int]:
    """Pesos enteros sin pasar por float (los valores grandes perdían precisión). El 0 es un valor válido."""
    if v is None or isinstance(v, bool) or str(v).strip() == "":
        return None
    try:
        d = Decimal(str(v).strip())
    except InvalidOperation:
        return None
    if not d.is_finite():
        return None
    return int(d.to_integral_value(rounding=ROUND_HALF_UP))


INCOMPLETAS = set()  # type: set  # consultas que llegaron al tope de páginas: la copia queda parcial


def _url(v: Any) -> str:
    u = v.get("url", "") if isinstance(v, dict) else str(v or "")
    return u.replace("&isModal=true&asPopupView=true", "")


def consultar(dataset: str, select: str, where: str, order: str, timeout: int = 90) -> Iterator[Dict[str, Any]]:
    """Recorre todas las páginas de una consulta SoQL a datos.gov.co."""
    desde = 0
    while desde < MAXIMO:
        params = {"$select": select, "$where": where, "$order": order, "$limit": POR_PAGINA, "$offset": desde}
        req = Request(PORTAL + dataset + ".json?" + urlencode(params), headers={"Accept": "application/json", "User-Agent": "yana"})
        with urlopen(req, timeout=timeout) as r:
            filas = json.loads(r.read().decode("utf-8"))
        if isinstance(filas, dict):
            raise ValueError(filas.get("message") or "datos.gov.co respondió un error")
        yield from filas
        if len(filas) < POR_PAGINA:
            return
        desde += POR_PAGINA
    INCOMPLETAS.add(dataset)  # no se oculta el tope: se avisa que la descarga quedó parcial


def _like(*campos: str) -> str:
    return "(" + " OR ".join("upper(%s) like '%%%s%%'" % (c, p) for c in campos for p in ("SISMO", "TERREMOTO")) + ")"


def _en(campo: str, valores: List[str]) -> str:
    return "%s in(%s)" % (campo, ",".join("'%s'" % v.replace("'", "") for v in valores))


# Variantes con que los portales escriben las ciudades.
_VARIANTES = ["Cali", "CALI", "cali", "Santiago de Cali", "SANTIAGO DE CALI", "santiago de cali",
              "Pereira", "PEREIRA", "pereira", "Manizales", "MANIZALES", "manizales"]


def _registro(llave: str, fuente: str, **campos: Any) -> Dict[str, Any]:
    return dict(campos, id_contrato=llave, fuente_dato=fuente)


def leer_secop_ii() -> List[Dict[str, Any]]:
    select = "id_contrato,nombre_entidad,ciudad,fecha_de_firma,valor_del_contrato,estado_contrato,objeto_del_contrato,urlproceso"
    where = "fecha_de_firma >= '%sT00:00:00' AND %s AND %s" % (DESDE, _like("objeto_del_contrato"), _en("ciudad", _VARIANTES))
    return [_registro("secop_ii:" + f["id_contrato"], SECOP_II, nombre_entidad=f.get("nombre_entidad"), ciudad=ciudad(f.get("ciudad")),
                      fecha_de_firma=(f.get("fecha_de_firma") or "")[:10], valor_del_contrato=entero(f.get("valor_del_contrato")),
                      estado_contrato=f.get("estado_contrato"), objeto_del_contrato=f.get("objeto_del_contrato"), enlace_oficial=_url(f.get("urlproceso")))
            for f in consultar(SECOP_II, select, where, "id_contrato") if f.get("id_contrato")]


def _primero(*valores: Optional[int]) -> Optional[int]:
    """El primer valor presente. Un 0 cuenta como dato: no se reemplaza por otro campo."""
    return next((v for v in valores if v is not None), None)


def leer_secop_i() -> List[Dict[str, Any]]:
    select = ("uid,numero_de_constancia,nombre_entidad,municipio_entidad,fecha_de_firma_del_contrato,"
              "valor_contrato_con_adiciones,cuantia_contrato,estado_del_proceso,detalle_del_objeto_a_contratar")
    where = "fecha_de_firma_del_contrato >= '%sT00:00:00' AND %s AND %s" % (DESDE, _like("detalle_del_objeto_a_contratar"), _en("municipio_entidad", _VARIANTES))
    salida = []
    for f in consultar(SECOP_I, select, where, "uid"):
        constancia = f.get("numero_de_constancia") or ""
        salida.append(_registro("secop_i:" + f["uid"], SECOP_I, constancia=constancia, nombre_entidad=f.get("nombre_entidad"),
                                ciudad=ciudad(f.get("municipio_entidad")), fecha_de_firma=(f.get("fecha_de_firma_del_contrato") or "")[:10],
                                valor_del_contrato=_primero(entero(f.get("valor_contrato_con_adiciones")), entero(f.get("cuantia_contrato"))),
                                estado_contrato=f.get("estado_del_proceso"), objeto_del_contrato=f.get("detalle_del_objeto_a_contratar"),
                                enlace_oficial=URL_SECOP_I + constancia if constancia else ""))
    return salida


def leer_integrado() -> List[Dict[str, Any]]:
    select = ("origen,numero_del_contrato,nombre_de_la_entidad,municipio_entidad,fecha_de_firma_del_contrato,valor_contrato,"
              "estado_del_proceso,objeto_a_contratar,objeto_del_proceso,url_contrato")
    where = "fecha_de_firma_del_contrato >= '%s' AND %s AND %s" % (DESDE, _like("objeto_a_contratar", "objeto_del_proceso"), _en("municipio_entidad", _VARIANTES))
    salida = []
    for f in consultar(INTEGRADO, select, where, "numero_del_contrato"):
        numero = f.get("numero_del_contrato") or ""
        if not numero:
            continue
        secop_ii = f.get("origen") == "SECOPII"
        objeto = f.get("objeto_del_proceso") or f.get("objeto_a_contratar")
        salida.append(_registro(("secop_ii:" if secop_ii else "secop_i:") + numero, INTEGRADO, constancia="" if secop_ii else numero,
                                nombre_entidad=f.get("nombre_de_la_entidad"), ciudad=ciudad(f.get("municipio_entidad")),
                                fecha_de_firma=(f.get("fecha_de_firma_del_contrato") or "")[:10], valor_del_contrato=entero(f.get("valor_contrato")),
                                estado_contrato=f.get("estado_del_proceso"), objeto_del_contrato=objeto, enlace_oficial=_url(f.get("url_contrato")),
                                otro_objeto=f.get("objeto_a_contratar")))
    return salida


def leer_tienda() -> List[Dict[str, Any]]:
    select = "identificador_de_la_orden,entidad,ciudad,fecha,total,estado,items"
    where = "fecha >= '%s' AND %s AND %s" % (DESDE, _like("items"), _en("ciudad", _VARIANTES))
    return [_registro("tvec:" + f["identificador_de_la_orden"], TIENDA, nombre_entidad=f.get("entidad"), ciudad=ciudad(f.get("ciudad")),
                      fecha_de_firma=(f.get("fecha") or "")[:10], valor_del_contrato=entero(f.get("total")), estado_contrato=f.get("estado"),
                      objeto_del_contrato=f.get("items"), enlace_oficial="")
            for f in consultar(TIENDA, select, where, "identificador_de_la_orden") if f.get("identificador_de_la_orden")]


def leer_croma(clave: str) -> List[Dict[str, Any]]:
    """Croma pagina de a 100: se piden todas las páginas, no solo la primera."""
    url = "https://api.croma.run/co/secop/contracts-search/v1"
    salida = []
    for depto in ("Valle del Cauca", "Risaralda", "Caldas"):
        for palabra in ("sismo", "terremoto"):
            for pagina in range(1, 51):
                cuerpo = {"query": palabra, "department": depto, "from_date": DESDE, "per_page": 100, "page": pagina}
                req = Request(url, data=json.dumps(cuerpo).encode("utf-8"), headers={
                    "Authorization": "Bearer " + clave, "Content-Type": "application/json", "User-Agent": "yana"})
                with urlopen(req, timeout=60) as r:
                    filas = json.loads(r.read().decode("utf-8")).get("data", {}).get("results", [])
                for f in filas:
                    salida.append(_registro(f["id"], "croma", nombre_entidad=f.get("entity"), ciudad=ciudad(f.get("entity_city")),
                                            fecha_de_firma=(f.get("sign_date") or "")[:10], valor_del_contrato=entero(f.get("value")),
                                            estado_contrato=f.get("status"), objeto_del_contrato=f.get("object"), enlace_oficial=""))
                if len(filas) < 100:
                    break
    return salida


# Orden de preferencia: la fuente de arriba manda; las demás solo llenan huecos.
PREFERENCIA = {SECOP_II: 0, SECOP_I: 0, INTEGRADO: 1, TIENDA: 0, "croma": 2}
CAMPOS = ("nombre_entidad", "ciudad", "fecha_de_firma", "valor_del_contrato", "estado_contrato", "objeto_del_contrato", "enlace_oficial")


def unir(registros: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Deja cada contrato una sola vez. Devuelve los contratos y el informe de la limpieza."""
    informe = {"leidos": len(registros), "fuera_de_las_tres_ciudades": 0, "no_son_del_sismo": 0,
               "repetidos_en_la_misma_fuente": 0, "repetidos_entre_fuentes": 0, "valores_distintos_entre_fuentes": 0}
    # SECOP I: el Integrado usa la constancia; SECOP I usa constancia-adjudicación. Se unen por la constancia.
    por_constancia = {}
    for r in registros:
        if r["fuente_dato"] == SECOP_I and r.get("constancia"):
            por_constancia.setdefault(r["constancia"], {})[r["id_contrato"]] = r.get("valor_del_contrato")
    vistos: Dict[str, Dict[str, Any]] = {}
    fuentes_vistas: Dict[str, set] = {}
    for r in sorted(registros, key=lambda x: PREFERENCIA.get(x["fuente_dato"], 9)):
        if not r.get("ciudad"):
            informe["fuera_de_las_tres_ciudades"] += 1
            continue
        if not es_del_sismo(r.get("objeto_del_contrato"), r.get("otro_objeto")):
            informe["no_son_del_sismo"] += 1
            continue
        llave = r["id_contrato"]
        if r["fuente_dato"] == INTEGRADO and llave.startswith("secop_i:"):
            iguales = por_constancia.get(r.get("constancia") or "", {})
            if len(iguales) > 1:  # varias adjudicaciones en una constancia: se une solo si el valor coincide con una
                iguales = {k: v for k, v in iguales.items() if v == r.get("valor_del_contrato")}
            if len(iguales) == 1:
                llave = next(iter(iguales))
        fuente = NOMBRE_FUENTE.get(r["fuente_dato"], r["fuente_dato"])
        if llave not in vistos:
            vistos[llave] = dict({k: r.get(k) for k in CAMPOS}, id_contrato=llave, fuentes=[fuente])
            fuentes_vistas[llave] = {r["fuente_dato"]}
            continue
        actual = vistos[llave]
        if r["fuente_dato"] in fuentes_vistas[llave]:
            informe["repetidos_en_la_misma_fuente"] += 1
            continue
        informe["repetidos_entre_fuentes"] += 1
        fuentes_vistas[llave].add(r["fuente_dato"])
        actual["fuentes"].append(fuente)
        for k in CAMPOS:
            if actual.get(k) in (None, "") and r.get(k) not in (None, ""):
                actual[k] = r[k]
        if r.get("valor_del_contrato") is not None and actual.get("valor_del_contrato") is not None and r["valor_del_contrato"] != actual["valor_del_contrato"]:
            informe["valores_distintos_entre_fuentes"] += 1
            actual.setdefault("otros_valores", []).append({"fuente": fuente, "valor": r["valor_del_contrato"]})
    contratos = sorted(vistos.values(), key=lambda c: (c["ciudad"], c.get("fecha_de_firma") or "", c["id_contrato"]))
    for c in contratos:
        c["plataforma"] = "SECOP II" if c["id_contrato"].startswith("secop_ii:") else "SECOP I" if c["id_contrato"].startswith("secop_i:") else "Tienda Virtual"
    informe["contratos_unicos"] = len(contratos)
    return contratos, informe


def integrar(clave_croma: Optional[str] = None, lectores: Optional[Dict[str, Callable[[], List[Dict[str, Any]]]]] = None) -> Dict[str, Any]:
    """Lee todas las fuentes y las une. Si SECOP I o II fallan, se levanta el error: nunca media copia."""
    lectores = lectores or {SECOP_II: leer_secop_ii, SECOP_I: leer_secop_i, INTEGRADO: leer_integrado, TIENDA: leer_tienda}
    clave = clave_croma if clave_croma is not None else os.environ.get("CROMA_API_KEY")
    registros, por_fuente, fallas, estado = [], {}, {}, {}
    INCOMPLETAS.clear()
    for dataset, leer in lectores.items():
        try:
            filas = leer()
        except (OSError, ValueError, KeyError) as e:
            if dataset in (SECOP_II, SECOP_I):
                raise
            fallas[NOMBRE_FUENTE[dataset]] = str(e)[:200]
            estado[NOMBRE_FUENTE[dataset]] = "falló: se usa la copia anterior"
            continue
        por_fuente[NOMBRE_FUENTE[dataset]] = len(filas)
        estado[NOMBRE_FUENTE[dataset]] = ("parcial: llegó al tope de %d filas" % MAXIMO) if dataset in INCOMPLETAS else "completa"
        registros += filas
    if clave:
        try:
            filas = leer_croma(clave)
            por_fuente[NOMBRE_FUENTE["croma"]] = len(filas)
            registros += filas
        except (OSError, ValueError, KeyError) as e:
            fallas[NOMBRE_FUENTE["croma"]] = str(e)[:200]
    contratos, informe = unir(registros)
    informe.update(leidos_por_fuente=por_fuente, fuentes_que_fallaron=fallas, estado_por_fuente=estado,
                   completa=all(v == "completa" for v in estado.values()))
    return {"contratos": contratos, "informe": informe}


def resumen(contratos: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    salida = []
    for c in CIUDADES:
        aqui = [f for f in contratos if f.get("ciudad") == c]
        salida.append({"ciudad": c, "contratos": len(aqui), "valor": sum(f.get("valor_del_contrato") or 0 for f in aqui),
                       "por_plataforma": {p: sum(1 for f in aqui if f.get("plataforma") == p) for p in ("SECOP II", "SECOP I", "Tienda Virtual")}})
    return salida
