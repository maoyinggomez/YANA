"""Descarga explícita y lectura local de contratos públicos SECOP II."""
import json
import re
import os
import sqlite3
import unicodedata
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from app.datos_abiertos import entero

from fastapi import APIRouter, Depends

from app.base import RAIZ, ZONA, ahora, obtener_conexion, transaccion

router = APIRouter()
COPIA = RAIZ / "datos" / "contratos_datos_gov.json"  # copia de base, va en el repositorio
COPIA_VIVA = RAIZ / "datos" / "vivo" / "contratos.json"  # la que la app actualiza sola; no va al repositorio
FUENTE = "datos.gov.co: rpmr-utcd (SECOP Integrado)"
FUENTE_SECOP_II = "datos.gov.co: jbjy-vk9h (SECOP II)"
FUENTE_CROMA = "Croma: SECOP I y II"
FUENTE_INTEGRADA = "datos.gov.co: SECOP II, SECOP I, SECOP Integrado y Tienda Virtual, sin duplicados"
EXTRA = ("plataforma", "fuentes", "enlace_oficial", "otros_valores")  # trazabilidad de la integración
URL_CROMA = "https://api.croma.run/co/secop/contracts-search/v1"
URL_SECOP_INTEGRADO = "https://www.datos.gov.co/resource/rpmr-utcd.json"
DEPARTAMENTOS = {"Cali": "Valle del Cauca", "Pereira": "Risaralda", "Manizales": "Caldas"}
ENLACES = RAIZ / "datos" / "enlaces_secop.json"
URL_SECOP_I = "https://www.contratos.gov.co/consultas/detalleProceso.do?numConstancia="
URL_SECOP_II_DATOS = "https://www.datos.gov.co/resource/jbjy-vk9h.json"
COLUMNAS = ("id_contrato", "nombre_entidad", "ciudad", "fecha_de_firma", "valor_del_contrato", "estado_contrato", "objeto_del_contrato")
COLUMNAS_JSON = COLUMNAS + ("enlace_oficial", "fuente", "conservar")
MARCAS_ENTIDAD = ("ALCALD", "MUNICIP", "GOBERN", "DEPARTAMENTO", "SECRETAR", "INSTITUTO", "UNIVERSIDAD",
                  "EMPRESA", "HOSPITAL", "CAMARA", "FONDO", "AGENCIA", "MINISTER", "CORPORACION",
                  "CONCEJO", "ASOCIACION", "JUNTA", "ESTABLECIMIENTO", "UNIDAD", "CENTRO", "COLEGIO",
                  "PATRIMONIO", "FIDUCIARIA", "POLICIA", "PERSONERIA", "CONTRALORIA", "PROCURADURIA",
                  "FISCALIA", "ADMINISTR", "GOBIERNO", "SERVICIO", "FUNDACION", "COMITE", "DIRECCION",
                  "S.A.", "SAS", "E.S.E.", "UNGRD")


def entidad_publica(nombre: Any) -> str:
    """Conserva nombres de entidades reconocibles; oculta etiquetas que puedan ser nombres personales."""
    original = str(nombre or "").strip()
    normalizado = unicodedata.normalize("NFD", original.upper())
    normalizado = "".join(c for c in normalizado if unicodedata.category(c) != "Mn")
    return original[:180] if any(marca in normalizado for marca in MARCAS_ENTIDAD) else "Entidad contratante"


def resumir_objeto(objeto: Any) -> str:
    """Conserva el tema contractual, no texto libre que pueda contener nombres personales."""
    texto = unicodedata.normalize("NFD", str(objeto or "").lower())
    texto = "".join(c for c in texto if unicodedata.category(c) != "Mn")
    categorias = (
        ("ayudas a vendedores informales", ("vendedor informal",)),
        ("apoyos económicos", ("ayuda economica", "apoyo economico", "subsidio", "capital semilla")),
        ("alimentos", ("alimento", "alimentacion", "raciones", "refrigerios")),
        ("escombros", ("escombro", "demolicion", "retiro de material")),
        ("taludes y terrenos", ("talud", "estabilizacion", "remocion en masa")),
        ("infraestructura", ("infraestructura", "reparacion", "reconstruccion", "rehabilitacion")),
        ("atención humanitaria", ("humanitaria", "albergue", "emergencia")),
    )
    texto = " ".join(texto.split())
    if texto.startswith("contrato relacionado con "):
        return str(objeto)  # ya está resumido
    # Raíces, no palabras exactas: «vendedores informales» debe contar como «vendedor informal».
    temas = [etiqueta for etiqueta, claves in categorias
             if any(re.search(r"\b" + r"\w*\s+".join(clave.split()) + r"\w*", texto) for clave in claves)]
    if not temas:
        temas.append("atención de emergencia")
    return "Contrato relacionado con " + ", ".join(temas) + ". Consulte el objeto completo en el expediente oficial de SECOP."


def descargar() -> List[Dict[str, Any]]:
    """Extrae SECOP I y II desde la API abierta oficial, sin datos de proveedores."""
    campos = ("numero_del_contrato", "origen", "nombre_de_la_entidad", "municipio_entidad",
              "fecha_de_firma_del_contrato", "valor_contrato", "estado_del_proceso",
              "objeto_a_contratar", "objeto_del_proceso", "url_contrato")
    inicio = date(2026, 8, 10)
    fin_total = datetime.now(ZONA).date() + timedelta(days=1)
    datos = []
    while inicio < fin_total:
        if inicio.month == 12:
            siguiente_mes = date(inicio.year + 1, 1, 1)
        else:
            siguiente_mes = date(inicio.year, inicio.month + 1, 1)
        fin = min(siguiente_mes, fin_total)
        where = (
            "fecha_de_firma_del_contrato >= '%sT00:00:00' AND " % inicio.isoformat() +
            "fecha_de_firma_del_contrato < '%sT00:00:00' AND " % fin.isoformat() +
            "municipio_entidad in('Cali','Pereira','Manizales') AND "
            "(upper(objeto_a_contratar) like '%TERREMOTO%' OR upper(objeto_a_contratar) like '%SISMO%' "
            "OR upper(objeto_del_proceso) like '%TERREMOTO%' OR upper(objeto_del_proceso) like '%SISMO%')"
        )
        offset = 0
        while True:
            params = {"$select": ",".join(campos), "$where": where,
                      "$limit": "5000", "$offset": str(offset)}
            url = URL_SECOP_INTEGRADO + "?" + urlencode(params)
            req = Request(url, headers={"Accept": "application/json", "User-Agent": "python-urllib"})
            with urlopen(req, timeout=30) as respuesta:
                pagina = json.loads(respuesta.read().decode("utf-8"))
            datos.extend(pagina)
            if len(pagina) < 5000:
                break
            offset += len(pagina)
        inicio = fin
    ciudades = {"cali": "Cali", "pereira": "Pereira", "manizales": "Manizales"}
    salida: Dict[str, Dict[str, Any]] = {}
    largos: Dict[str, int] = {}
    for fila in datos:
        origen = str(fila.get("origen") or "").lower().replace(" ", "")
        plataforma = "secop_i" if origen in ("secopi", "secop1") else "secop_ii"
        numero = str(fila.get("numero_del_contrato") or "").strip()
        ciudad = ciudades.get(str(fila.get("municipio_entidad") or "").strip().lower())
        if not numero or not ciudad:
            continue
        id_contrato = plataforma + ":" + numero
        objeto = fila.get("objeto_a_contratar") or fila.get("objeto_del_proceso") or ""
        enlace = str(fila.get("url_contrato") or "")
        if not (enlace.startswith("https://community.secop.gov.co/") or
                enlace.startswith("https://www.contratos.gov.co/")):
            enlace = ""
        normalizada = {
            "id_contrato": id_contrato,
            "nombre_entidad": entidad_publica(fila.get("nombre_de_la_entidad")),
            "ciudad": ciudad,
            "fecha_de_firma": fila.get("fecha_de_firma_del_contrato"),
            "valor_del_contrato": fila.get("valor_contrato"),
            "estado_contrato": fila.get("estado_del_proceso"),
            "objeto_del_contrato": resumir_objeto(objeto),
            "enlace_oficial": enlace,
        }
        largo = len(str(objeto))
        if id_contrato not in salida or largo > largos[id_contrato]:
            salida[id_contrato] = normalizada
            largos[id_contrato] = largo
    return list(salida.values())


def descargar_secop_ii() -> List[Dict[str, Any]]:
    """Respaldo anterior: SECOP II en datos.gov.co, si SECOP Integrado no responde."""
    campos = ("id_contrato", "nombre_entidad", "ciudad", "fecha_de_firma", "valor_del_contrato",
              "estado_contrato", "objeto_del_contrato", "urlproceso")
    where = "fecha_de_firma >= '2026-08-10T00:00:00' AND (upper(objeto_del_contrato) like '%TERREMOTO%' OR upper(objeto_del_contrato) like '%SISMO%') AND ciudad in('Cali','Pereira','Manizales')"
    params = {"$select": ",".join(campos), "$where": where, "$limit": "5000"}
    url = URL_SECOP_II_DATOS + "?" + urlencode(params)
    req = Request(url, headers={"Accept": "application/json", "User-Agent": "python-urllib"})
    with urlopen(req, timeout=20) as respuesta:
        data = json.loads(respuesta.read().decode("utf-8"))
    salida = {}
    for fila in data:
        numero = str(fila.get("id_contrato") or "").strip()
        if not numero:
            continue
        enlace = (fila.get("urlproceso") or {}).get("url", "") if isinstance(fila.get("urlproceso"), dict) else ""
        salida["secop_ii:" + numero] = {**{k: fila.get(k) for k in COLUMNAS if k not in ("objeto_del_contrato", "nombre_entidad")},
                                        "id_contrato": "secop_ii:" + numero,
                                        "nombre_entidad": entidad_publica(fila.get("nombre_entidad")),
                                        "objeto_del_contrato": resumir_objeto(fila.get("objeto_del_contrato")),
                                        "enlace_oficial": enlace if enlace.startswith("https://community.secop.gov.co/") else ""}
    return list(salida.values())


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
                    salida[f["id"]] = {"id_contrato": f["id"], "nombre_entidad": entidad_publica(f.get("entity")), "ciudad": f.get("entity_city"),
                                       "fecha_de_firma": f.get("sign_date"), "valor_del_contrato": f.get("value"),
                                       "estado_contrato": f.get("status"), "objeto_del_contrato": resumir_objeto(f.get("object"))}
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
                      informe: Dict[str, Any] = None, destino: Path = None) -> int:
    if not filas:
        return 0  # una respuesta vacía no borra la copia anterior
    fecha = fecha_consulta or ahora()
    filas = conservar(filas)
    filas = [dict(f, nombre_entidad=entidad_publica(f.get("nombre_entidad")),
                  objeto_del_contrato=resumir_objeto(f.get("objeto_del_contrato"))) for f in filas]
    permitidas = []
    for fila in filas:
        valor = entero(fila.get("valor_del_contrato"))  # pesos enteros, sin float; 0 es válido
        fila["valor_del_contrato"] = valor
        permitidas.append((str(fila.get("id_contrato") or ""), fila.get("nombre_entidad"), fila.get("ciudad"), fila.get("fecha_de_firma"), valor, fila.get("estado_contrato"), fila.get("objeto_del_contrato"), fila.get("fuente") or fuente, fecha))
    destino = destino or COPIA
    destino.parent.mkdir(parents=True, exist_ok=True)
    copia_filas = []
    for fila in filas:
        copia = {k: fila.get(k) for k in COLUMNAS_JSON + EXTRA if k in COLUMNAS or k in fila}
        copia["fuente"] = fila.get("fuente") or fuente
        copia_filas.append(copia)
    copia = {"fuente": fuente, "actualizado_al": fecha}
    if informe:
        copia["informe"] = informe
    copia["contratos"] = copia_filas
    # La base manda: la copia JSON sale del mismo lote y solo se publica si la base confirmó. Así no quedan distintas.
    temporal = destino.with_suffix(".tmp")  # se escribe aparte y se cambia de una vez: nunca se lee a medias
    temporal.write_text(json.dumps(copia, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        with transaccion(con):
            con.execute("DELETE FROM contrato_publico WHERE fuente=?", (fuente,))
            con.executemany("INSERT OR REPLACE INTO contrato_publico (id_contrato,entidad,ciudad,fecha_firma,valor,estado,objeto,fuente,fecha_consulta) VALUES (?,?,?,?,?,?,?,?,?)", permitidas)
    except BaseException:
        temporal.unlink(missing_ok=True)
        raise
    temporal.replace(destino)
    return len(permitidas)


def actualizar_copia(con: sqlite3.Connection, solo_datos_abiertos: bool = False) -> int:
    """Primero la integración de datos abiertos: SECOP II, SECOP I, SECOP Integrado y Tienda Virtual, sin duplicados.
    Si datos.gov.co no responde: Croma (si hay clave), SECOP Integrado solo y, por último, SECOP II solo."""
    from app import datos_abiertos
    try:
        r = datos_abiertos.integrar(clave_croma="" if solo_datos_abiertos else None)
        if r["contratos"]:
            return guardar_contratos(con, r["contratos"], fuente=FUENTE_INTEGRADA, informe=r["informe"])
    except (OSError, ValueError, KeyError):
        pass
    clave = os.environ.get("CROMA_API_KEY")
    if clave and not solo_datos_abiertos:
        try:
            filas = descargar_croma(clave)
            if filas:
                return guardar_contratos(con, filas, fuente=FUENTE_CROMA)
        except (OSError, ValueError, KeyError):
            pass
    try:
        filas = descargar()
        if filas:
            return guardar_contratos(con, filas, fuente=FUENTE)
    except (OSError, ValueError, KeyError):
        pass
    try:
        filas = descargar_secop_ii()
        if filas:
            return guardar_contratos(con, filas, fuente=FUENTE_SECOP_II)
    except (OSError, ValueError, KeyError):
        pass
    return 0


def copia_vigente() -> Path:
    """La copia que la app actualizó sola, si existe y se puede leer; si no, la del repositorio."""
    try:
        if json.loads(COPIA_VIVA.read_text(encoding="utf-8")).get("contratos"):
            return COPIA_VIVA
    except (OSError, ValueError):
        pass
    return COPIA


def leer_copia(con: sqlite3.Connection) -> List[Dict[str, Any]]:
    copia = copia_vigente()
    if copia.exists():
        try:
            data = json.loads(copia.read_text(encoding="utf-8"))
            filas = data.get("contratos", [])
            if filas:
                return filas
        except (OSError, ValueError):
            pass
    return [dict(fila) for fila in con.execute("SELECT id_contrato,entidad AS nombre_entidad,ciudad,fecha_firma AS fecha_de_firma,valor AS valor_del_contrato,estado AS estado_contrato,objeto AS objeto_del_contrato FROM contrato_publico ORDER BY id_contrato")]


def refrescar(con: sqlite3.Connection) -> int:
    """Lo que hace la app sola: vuelve a unir las fuentes de datos.gov.co y guarda la copia viva.
    Si el portal falla, no toca nada y se sigue con la copia anterior."""
    from app import datos_abiertos
    r = datos_abiertos.integrar(clave_croma="")
    if not r["contratos"]:
        return 0
    return guardar_contratos(con, r["contratos"], fuente=FUENTE_INTEGRADA, informe=r["informe"], destino=COPIA_VIVA)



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
    for fila in filas:
        contrato = str(fila.get("id_contrato") or "")
        enlace = str(fila.get("enlace_oficial") or "")
        if contrato.startswith("secop_ii:") and enlace.startswith("https://community.secop.gov.co/"):
            enlaces[contrato.split(":", 1)[1]] = enlace.replace("&isModal=true&asPopupView=true", "")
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
    import argparse
    from app import seguridad
    from app.base import conectar, crear_tablas
    parser = argparse.ArgumentParser(description="Actualiza la copia local de contratos públicos SECOP.")
    parser.add_argument("--solo-datos-abiertos", action="store_true",
                        help="Usa SECOP Integrado de datos.gov.co sin consultar Croma.")
    args = parser.parse_args()
    seguridad.cargar_env()
    con = conectar()
    crear_tablas(con)
    count = actualizar_copia(con, solo_datos_abiertos=args.solo_datos_abiertos)
    print("Copia local actualizada: %d contratos." % count)
    try:
        print("Enlaces oficiales de SECOP II: %d." % actualizar_enlaces(leer_copia(con)))
    except (OSError, ValueError, KeyError) as e:
        print("No se pudieron traer los enlaces de SECOP II:", e)
    con.close()


if __name__ == "__main__":
    main()
