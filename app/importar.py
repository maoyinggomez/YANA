"""Carga de archivos ficticios y siembra de demostración."""
import csv
import io
import json
import re
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Tuple

from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import Response

from app import base, seguridad

router = APIRouter()
RAIZ = Path(__file__).resolve().parent.parent
ALIASES = {
    "documento": ("documento", "id ciudadano", "doc", "identificacion"),
    "nombre": ("nombre completo", "comerciante", "titular", "nombre"),
    "telefono": ("celular", "contacto", "movil", "telefono"),
    "ciudad": ("municipio", "ciudad"),
    "tipo_negocio": ("actividad", "negocio", "actividad_comercial", "actividad comercial", "tipo negocio"),
    "tipo_apoyo": ("ayuda", "programa", "linea", "tipo apoyo"),
    "fecha_corte": ("corte", "fecha registro", "fecha_corte", "fecha corte", "fecha"),
    "id_origen": ("id", "id_registro", "id registro", "id fuente", "id_fuente", "consecutivo", "radicado"),
}
PROPOSITO = "Registro único y seguimiento de apoyos tras el sismo"


def _normalizar_fila(row: Dict[str, Any], fuente: str, numero: int) -> Dict[str, str]:
    """Valida una fila. Los motivos de error nunca repiten el valor recibido (puede ser un dato personal)."""
    if not isinstance(row, dict):
        raise ValueError("La fila debe ser un objeto")
    lowered = {str(k).strip().lower(): v for k, v in row.items() if k is not None}
    out = {}
    for destino, opciones in ALIASES.items():
        val = next((lowered[o] for o in opciones if o in lowered), None)
        out[destino] = str(val).strip() if val is not None else ""
    out["ciudad"] = out["ciudad"].lower()
    out["fuente"] = fuente
    out["fila"] = str(numero)
    obligatorios = ("documento", "nombre", "telefono", "ciudad", "tipo_negocio", "tipo_apoyo", "fecha_corte")
    if any(not out[x] for x in obligatorios):
        raise ValueError("Faltan campos obligatorios")
    out["documento"], out["telefono"] = _documento(out["documento"]), _celular(out["telefono"])
    if not out["documento"] or not out["telefono"]:
        raise ValueError("Documento o celular con formato inválido")
    if seguridad.demo_abierta() and not seguridad.es_ficticio(out["documento"], out["telefono"]):
        raise ValueError("En la demostración solo se aceptan datos ficticios")
    if out["ciudad"] not in base.CIUDADES:
        raise ValueError("Ciudad no reconocida")
    try:
        datetime.strptime(out["fecha_corte"][:10], "%Y-%m-%d")
    except ValueError:
        raise ValueError("Fecha de corte inválida: use AAAA-MM-DD")
    out["fecha_corte"] = out["fecha_corte"][:10]
    out["id_origen"] = re.sub(r"[^\w\-]", "", out.get("id_origen", ""))[:60]
    return out


def _documento(valor: str) -> str:
    """Igual que el registro: ficticio FIC-000123 o real de 6 a 11 dígitos."""
    if re.fullmatch(r"FIC-\d{6}", valor, flags=re.IGNORECASE):
        return valor.upper()
    limpio = re.sub(r"[\s.\-]", "", valor)
    return limpio if re.fullmatch(r"\d{6,11}", limpio) else ""


def _celular(valor: str) -> str:
    """Ficticio FIC-3000001 o celular colombiano de 10 dígitos que empieza en 3."""
    if re.fullmatch(r"FIC-\d{7}", valor, flags=re.IGNORECASE):
        return valor.upper()
    limpio = re.sub(r"[\s\-().]", "", valor)
    limpio = re.sub(r"^\+?57(?=3\d{9}$)", "", limpio)
    return limpio if re.fullmatch(r"3\d{9}", limpio) else ""


def _leer_contenido(contenido: bytes, fuente: str) -> Tuple[List[Dict[str, str]], List[Dict[str, Any]]]:
    filas: List[Dict[str, str]] = []
    errores: List[Dict[str, Any]] = []
    try:
        if Path(fuente).suffix.lower() == ".json":
            raw = json.loads(contenido.decode("utf-8-sig"))
            if isinstance(raw, dict) and isinstance(raw.get("filas"), list):
                raw = raw["filas"]
            elif not isinstance(raw, list):  # antes se volvía una carga vacía sin avisar
                raise ValueError("el JSON debe ser una lista de filas o un objeto con la lista «filas»")
        else:
            texto = contenido.decode("utf-8-sig")
            dialecto = csv.Sniffer().sniff(texto[:2048], delimiters=";,")
            raw = list(csv.DictReader(io.StringIO(texto), dialect=dialecto))
        for n, row in enumerate(raw, 2):
            try:
                filas.append(_normalizar_fila(row, fuente, n))
            except (TypeError, ValueError) as exc:
                errores.append({"fila": n, "fuente": fuente, "motivo": str(exc)})
    except json.JSONDecodeError as exc:
        errores.append({"fila": None, "fuente": fuente, "motivo": "No se pudo leer el archivo: JSON mal formado (línea %d)" % exc.lineno})
    except UnicodeDecodeError:
        errores.append({"fila": None, "fuente": fuente, "motivo": "No se pudo leer el archivo: guárdelo en UTF-8"})
    except (OSError, ValueError, csv.Error) as exc:
        errores.append({"fila": None, "fuente": fuente, "motivo": "No se pudo leer el archivo: %s" % exc})
    return filas, errores


def cargar_archivo(ruta: str) -> Tuple[List[Dict[str, str]], List[Dict[str, Any]]]:
    path = Path(ruta)
    try:
        return _leer_contenido(path.read_bytes(), path.name)
    except OSError as exc:
        return [], [{"fila": None, "fuente": path.name, "motivo": "No se pudo leer el archivo: %s" % exc}]


CAMPOS_PUBLICOS = ("ciudad", "tipo_negocio", "tipo_apoyo", "fecha_corte")


def _referencia(f: Dict[str, str]) -> str:
    """ID estable del registro de origen. Con ID propio de la fuente, ese; si no, la huella del documento.
    No depende del nombre del archivo ni del número de fila: reenviar o corregir no duplica."""
    if f.get("id_origen"):
        return "%s:id:%s" % (f["ciudad"], f["id_origen"])
    return "%s:doc:%s" % (f["ciudad"], seguridad.huella("documento", f["documento"])[:24])


def _huella_fila(f: Dict[str, str]) -> str:
    cuerpo = {k: f[k] for k in ("documento", "nombre", "telefono") + CAMPOS_PUBLICOS}
    return seguridad.huella_exacta("fila_fuente", json.dumps(cuerpo, sort_keys=True, ensure_ascii=False))


def analizar(con: sqlite3.Connection, filas: List[Dict[str, str]],
             errores: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Primer paso de la carga: clasifica cada fila sin escribir nada.

    nueva: el registro de origen no existía. sin_cambios: mismo ID y mismo contenido.
    corregida: mismo ID y contenido distinto (queda como nueva versión). Un ID repetido
    dentro del mismo archivo es un error: no se elige una fila a ciegas.
    """
    errores = list(errores)
    vistos: Dict[str, str] = {}
    plan: List[Dict[str, Any]] = []
    for f in filas:
        ref = _referencia(f)
        if ref in vistos:
            errores.append({"fila": int(f["fila"]), "fuente": f["fuente"],
                            "motivo": "Registro repetido en el archivo (también en la fila %s)" % vistos[ref]})
            continue
        vistos[ref] = f["fila"]
        previo = con.execute("SELECT id, persona_id, huella_contenido, version, " + ", ".join(CAMPOS_PUBLICOS) +
                             " FROM registro_fuente WHERE referencia = ? ORDER BY id LIMIT 1", (ref,)).fetchone()
        huella_fila = _huella_fila(f)
        if previo is None:
            accion = "nueva"
        elif previo["huella_contenido"] == huella_fila:
            accion = "sin_cambios"
        elif previo["huella_contenido"] is None and all((previo[c] or "") == f[c] for c in CAMPOS_PUBLICOS):
            accion = "sin_cambios"  # registro de antes del versionado: solo se le completa la huella
        else:
            accion = "corregida"
        plan.append({"accion": accion, "fila": f, "referencia": ref, "huella": huella_fila, "previo": previo})
    errores.sort(key=lambda e: (e["fila"] is not None, e["fila"] or 0))
    cuenta = {k: sum(1 for p in plan if p["accion"] == k) for k in ("nueva", "sin_cambios", "corregida")}
    return {"plan": plan, "errores": errores, "nuevas": cuenta["nueva"], "sin_cambios": cuenta["sin_cambios"],
            "corregidas": cuenta["corregida"], "leidas": len(filas) + len(errores) - sum(1 for e in errores if e["fila"] is None)}


def aplicar(con: sqlite3.Connection, analisis: Dict[str, Any], fuente: str, por: str,
            autoriza_referencia: str, proposito: str) -> Dict[str, Any]:
    """Escribe la carga: personas, registros, versiones, resumen y bitácora, todo en una sola transacción."""
    ahora = base.ahora()
    with base.transaccion(con):
        carga_id = con.execute(
            "INSERT INTO carga_fuente (fuente, cargado, por, leidas, importadas, errores, nuevas, sin_cambios, corregidas, "
            "autoriza_referencia, proposito) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (fuente, ahora, por, analisis["leidas"], analisis["nuevas"] + analisis["corregidas"],
             json.dumps([{"fila": e["fila"], "motivo": e["motivo"]} for e in analisis["errores"]], ensure_ascii=False),
             analisis["nuevas"], analisis["sin_cambios"], analisis["corregidas"], autoriza_referencia, proposito)).lastrowid
        for p in analisis["plan"]:
            f = p["fila"]
            if p["accion"] == "sin_cambios":
                if p["previo"]["huella_contenido"] is None:
                    con.execute("UPDATE registro_fuente SET huella_contenido = ? WHERE id = ?", (p["huella"], p["previo"]["id"]))
                continue
            datos_persona = (seguridad.cifrar(f["nombre"]), seguridad.huella("documento", f["documento"]),
                             seguridad.huella("telefono", f["telefono"]))
            if p["accion"] == "nueva":
                # El nombre va cifrado; documento y celular, solo como huella. La autorización está en la carga.
                persona_id = con.execute("INSERT INTO persona (nombre_ficticio, documento_hmac, telefono_hmac, autorizacion_fecha) "
                                         "VALUES (?,?,?,NULL)", datos_persona).lastrowid
                registro_id = con.execute(
                    "INSERT INTO registro_fuente (persona_id, fuente, ciudad, tipo_negocio, tipo_apoyo, fecha_corte, referencia, "
                    "huella_contenido, version, carga_id, actualizado) VALUES (?,?,?,?,?,?,?,?,1,?,?)",
                    (persona_id, fuente, f["ciudad"], f["tipo_negocio"], f["tipo_apoyo"], f["fecha_corte"], p["referencia"],
                     p["huella"], carga_id, ahora)).lastrowid
                version, cambios = 1, ["registro nuevo"]
            else:
                previo = p["previo"]
                persona = con.execute("SELECT documento_hmac, telefono_hmac, nombre_ficticio FROM persona WHERE id = ?",
                                      (previo["persona_id"],)).fetchone()
                cambios = [c for c in CAMPOS_PUBLICOS if (previo[c] or "") != f[c]]
                if persona["documento_hmac"] != datos_persona[1]:
                    cambios.append("documento")
                if persona["telefono_hmac"] != datos_persona[2]:
                    cambios.append("celular")
                if seguridad.nombre_legible(persona["nombre_ficticio"]) != f["nombre"]:
                    cambios.append("nombre")
                con.execute("UPDATE persona SET nombre_ficticio = ?, documento_hmac = ?, telefono_hmac = ? WHERE id = ?",
                            datos_persona + (previo["persona_id"],))
                version = (previo["version"] or 1) + 1
                con.execute("UPDATE registro_fuente SET fuente = ?, ciudad = ?, tipo_negocio = ?, tipo_apoyo = ?, fecha_corte = ?, "
                            "huella_contenido = ?, version = ?, carga_id = ?, actualizado = ? WHERE id = ?",
                            (fuente, f["ciudad"], f["tipo_negocio"], f["tipo_apoyo"], f["fecha_corte"], p["huella"], version,
                             carga_id, ahora, previo["id"]))
                registro_id = previo["id"]
            con.execute("INSERT INTO registro_version (registro_id, version, huella_contenido, carga_id, fecha, cambios) "
                        "VALUES (?,?,?,?,?,?)", (registro_id, version, p["huella"], carga_id, ahora,
                                                 json.dumps(cambios or ["formato"], ensure_ascii=False)))
        base.anotar(con, por, "fuente_cargada", "carga:%d" % carga_id,
                    "%d nuevas, %d corregidas, %d sin cambios, %d con error" % (
                        analisis["nuevas"], analisis["corregidas"], analisis["sin_cambios"], len(analisis["errores"])))
    return {"carga_id": carga_id}


def resumen_carga(analisis: Dict[str, Any]) -> Dict[str, Any]:
    return {"leidas": analisis["leidas"], "nuevas": analisis["nuevas"], "sin_cambios": analisis["sin_cambios"],
            "corregidas": analisis["corregidas"], "filas": analisis["nuevas"] + analisis["corregidas"],
            "errores": [{"fila": e["fila"], "motivo": e["motivo"]} for e in analisis["errores"]]}


def importar_filas(con: sqlite3.Connection, filas: List[Dict[str, str]], fuente: str = "", por: str = "sistema",
                   autoriza_referencia: str = "Datos ficticios de prueba", proposito: str = PROPOSITO) -> int:
    """Atajo para pruebas y ejemplos: analiza y aplica. Devuelve cuántos registros nuevos o corregidos quedaron."""
    analisis = analizar(con, filas, [])
    aplicar(con, analisis, fuente or (filas[0]["fuente"] if filas else "sin_fuente"), por, autoriza_referencia, proposito)
    return analisis["nuevas"] + analisis["corregidas"]


def proteger_nombres(con: sqlite3.Connection) -> int:
    """Bases creadas antes de cifrar las cargas: cifra los nombres que quedaron en claro."""
    filas = con.execute("SELECT id, nombre_ficticio FROM persona WHERE nombre_ficticio NOT LIKE 'gAAAA%'").fetchall()
    with base.transaccion(con):
        for f in filas:
            con.execute("UPDATE persona SET nombre_ficticio = ? WHERE id = ?", (seguridad.cifrar(f["nombre_ficticio"]), f["id"]))
    return len(filas)


@router.post("/gestor/fuentes")
async def cargar_fuente(archivo: UploadFile = File(...), confirmar: bool = Form(False),
                        autoriza_referencia: str = Form(""), proposito: str = Form(PROPOSITO),
                        usuario: Dict[str, Any] = Depends(seguridad.requiere_rol("gestor")),
                        con: sqlite3.Connection = Depends(base.obtener_conexion)):
    """Analizar → vista previa → confirmar. Sin confirmar no se escribe nada.

    Para confirmar hay que decir qué autoriza el uso de los datos (convenio, acta o resolución) y para qué.
    """
    nombre = Path(archivo.filename or "").name
    extension = Path(nombre).suffix.lower()
    if extension not in (".csv", ".json"):
        raise seguridad.ErrorApp("archivo_invalido", "Use un archivo CSV o JSON.", 400)
    contenido = await archivo.read(1024 * 1024 + 1)
    if len(contenido) > 1024 * 1024:
        raise seguridad.ErrorApp("archivo_grande", "El archivo supera 1 MB.", 400)
    filas, errores = _leer_contenido(contenido, nombre)
    analisis = analizar(con, filas, errores)
    salida = resumen_carga(analisis)
    if not confirmar:
        return dict(salida, vista_previa=True)
    autoriza_referencia, proposito = autoriza_referencia.strip()[:120], (proposito.strip() or PROPOSITO)[:200]
    if len(autoriza_referencia) < 3:
        raise seguridad.ErrorApp("sin_autorizacion", "Escriba qué autoriza usar estos datos: convenio, acta o resolución.", 422)
    aplicar(con, analisis, nombre, usuario["usuario"], autoriza_referencia, proposito)
    return dict(salida, vista_previa=False)


@router.get("/gestor/registro-unico.csv")
def registro_unico_csv(usuario: Dict[str, Any] = Depends(seguridad.requiere_rol("gestor")),
                       con: sqlite3.Connection = Depends(base.obtener_conexion)) -> Response:
    """Registro único de las tres ciudades para compartir con otras entidades (interoperable).

    Una fila por persona, con un identificador seudónimo (parte de su huella HMAC):
    sin nombre, documento ni celular. Dice de qué fuentes viene y cómo es su negocio.
    """
    filas = con.execute(
        "WITH reg AS (SELECT p.documento_hmac AS d, rf.ciudad AS ciudad, rf.fuente AS fuente, rf.tipo_negocio AS negocio, "
        "NULL AS forma, NULL AS hogar, NULL AS estado FROM registro_fuente rf JOIN persona p ON p.id = rf.persona_id "
        "UNION ALL SELECT p.documento_hmac, s.ciudad, 'registro por chat', s.tipo_negocio, s.forma_venta, s.personas_hogar, s.estado "
        "FROM solicitud s JOIN persona p ON p.id = s.persona_id) "
        "SELECT d, GROUP_CONCAT(DISTINCT ciudad), GROUP_CONCAT(DISTINCT fuente), MAX(negocio), MAX(forma), MAX(hogar), MAX(estado) "
        "FROM reg GROUP BY d ORDER BY d").fetchall()
    salida = io.StringIO()
    w = csv.writer(salida)
    w.writerow(["id_seudonimo", "ciudades", "fuentes", "actividad", "forma_venta", "personas_hogar", "estado_solicitud", "en_varias_fuentes"])
    for f in filas:
        fuentes = sorted(set((f[2] or "").split(",")))
        w.writerow(["YN-" + f[0][:10].upper(), f[1], " | ".join(fuentes), f[3] or "", f[4] or "", f[5] or "", f[6] or "sin solicitud",
                    "si" if len(fuentes) > 1 else "no"])
    with base.transaccion(con):
        base.anotar(con, usuario["usuario"], "registro_unico_descargado", "registro_unico", "%d personas" % len(filas))
    return Response(salida.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": "attachment; filename=registro_unico.csv"})


@router.get("/gestor/consolidado")
def consolidado(_: Dict[str, Any] = Depends(seguridad.requiere_rol("gestor")),
                con: sqlite3.Connection = Depends(base.obtener_conexion)) -> Dict[str, Any]:
    """Vista consolidada (RF-29, HU-03): por fuente, ciudad y fecha de corte, con lo incompleto o inconsistente."""
    fuentes = []
    for f in con.execute("SELECT fuente, ciudad, COUNT(*) AS registros, MIN(fecha_corte) AS corte_desde, MAX(fecha_corte) AS corte_hasta, "
                         "SUM(CASE WHEN tipo_negocio IS NULL OR tipo_negocio = '' OR tipo_apoyo IS NULL OR tipo_apoyo = '' THEN 1 ELSE 0 END) AS incompletos "
                         "FROM registro_fuente GROUP BY fuente, ciudad ORDER BY ciudad, fuente"):
        d = dict(f)
        d["repetidos_en_otras_fuentes"] = con.execute(
            "SELECT COUNT(DISTINCT p.documento_hmac) FROM registro_fuente rf JOIN persona p ON p.id = rf.persona_id "
            "WHERE rf.fuente = ? AND rf.ciudad = ? AND EXISTS (SELECT 1 FROM registro_fuente o JOIN persona q ON q.id = o.persona_id "
            "WHERE q.documento_hmac = p.documento_hmac AND o.fuente != rf.fuente)", (f["fuente"], f["ciudad"])).fetchone()[0]
        d["repetidos_en_la_misma_fuente"] = con.execute(
            "SELECT COALESCE(SUM(n - 1), 0) FROM (SELECT COUNT(*) AS n FROM registro_fuente rf JOIN persona p ON p.id = rf.persona_id "
            "WHERE rf.fuente = ? AND rf.ciudad = ? GROUP BY p.documento_hmac HAVING n > 1)", (f["fuente"], f["ciudad"])).fetchone()[0]
        carga = con.execute("SELECT cargado, por, leidas, importadas, errores, nuevas, corregidas, sin_cambios, autoriza_referencia, proposito "
                            "FROM carga_fuente WHERE fuente = ? ORDER BY id DESC LIMIT 1",
                            (f["fuente"],)).fetchone()
        d["ultima_carga"] = dict(carga, errores=json.loads(carga["errores"])) if carga else None
        fuentes.append(d)
    chat = con.execute("SELECT ciudad, COUNT(*) AS registros, MIN(substr(creada,1,10)) AS corte_desde, MAX(substr(creada,1,10)) AS corte_hasta "
                       "FROM solicitud GROUP BY ciudad ORDER BY ciudad").fetchall()
    fuentes += [dict(c, fuente="Registro por chat y web de YANA", incompletos=0, repetidos_en_otras_fuentes=None,
                     repetidos_en_la_misma_fuente=None, ultima_carga=None) for c in chat]
    sin_revisar = con.execute("SELECT COUNT(*) FROM alerta_duplicado a JOIN solicitud s ON s.id = a.solicitud_id "
                              "WHERE a.revision IS NULL AND s.estado IN ('recibida','en_revision')").fetchone()[0]
    return {"fuentes": fuentes, "alertas_sin_revisar": sin_revisar, "actualizado_al": base.ahora()}


PILA = (
    "Ágata", "Baltasar", "Candelaria", "Dámaso", "Esmeralda", "Froilán", "Genoveva", "Hermenegildo",
    "Isolda", "Jovita", "Kendry", "Leocadia", "Melquíades", "Nicanora", "Octavio", "Priscila",
    "Quirino", "Remedios", "Salvador", "Teodora", "Ubaldo", "Valeriana", "Wenceslao", "Ximena",
    "Ysidro", "Zoraida", "Aureliano", "Beatriz", "Crispín", "Domitila", "Eulalia", "Fabio",
    "Griselda", "Horacio", "Iluminada", "Jacinto",
)
APELLIDOS = (
    "Quintero", "Cifuentes", "Urrutia", "Echeverri", "Buitrago", "Santacruz", "Patiño", "Zuluaga",
    "Benavides", "Salamanca", "Murillo", "Villamil", "Ospina", "Fajardo", "Londoño", "Arboleda",
    "Tovar", "Góngora", "Mazuera", "Villota", "Cárdenas", "Porras", "Burbano", "Santamaría",
    "Castañeda", "Pemberthy", "Mosquera", "Ceballos", "Arango", "Lizarazo", "Poveda", "Chaves",
    "Ocampo", "Tafur", "Rosero", "Olaya",
)


def nombre_ficticio(k: int) -> str:
    """Nombre distinto para cada k menor que 36 * 36: nadie se repite entre ciudades."""
    return "%s %s" % (PILA[k % 36], APELLIDOS[(5 * k + k // 36) % 36])




# Por ciudad: (confirmadas, pendientes, en disputa, resueltas, por retirar, sin decidir)
# y dinero destinado. Cantidades distintas para que el tablero no parezca copiado.
TAMANOS = {
    "cali": (9, 6, 7, 6, 2, 6),
    "pereira": (6, 7, 10, 6, 1, 6),
    "manizales": (11, 6, 6, 6, 1, 6),
}
DESTINADO = {"cali": 150000000, "pereira": 100000000, "manizales": 60000000}
# Nombres de las fuentes que cita el reto; los montos y las personas son ficticios.
PROGRAMA = {"cali": "Fondo Solidario de Cali (ejemplo)", "pereira": "Paquete de reactivación de Pereira (ejemplo)",
            "manizales": "Paquete de reactivación de Manizales (ejemplo)"}
# Variedad para que las entregas de prueba no se vean todas iguales: tipo, monto, lugar y fecha cambian.
TIPOS_EJEMPLO = ("capital_semilla", "insumos", "arriendo")
VALORES_EJEMPLO = {"capital_semilla": (1000000, 1500000, 1200000), "insumos": (800000, 600000, 900000),
                   "arriendo": (700000, 500000, 600000)}
LUGARES_EJEMPLO = {
    "cali": ("Punto Galería Alameda", "Punto Siloé", "Punto Galería Santa Elena", "Punto El Calvario"),
    "pereira": ("Punto Galería Central", "Punto Plaza de Bolívar", "Punto Cuba", "Punto Parque Olaya"),
    "manizales": ("Punto Galería de Manizales", "Punto Chipre", "Punto Parque Caldas", "Punto La Enea"),
}
# Personas que ya estaban en el archivo de una alcaldía y piden otra vez por el chat en otra ciudad.
# (documento, nombre, ciudad donde piden, se revisa ya o queda la alerta abierta)
DUPLICADOS_EJEMPLO = (
    ("FIC-000103", "Cata Sol", "pereira", True), ("FIC-000105", "Eli Luz", "manizales", True),
    ("FIC-000203", "Ciro Sol", "cali", True), ("FIC-000303", "Cami Rey", "pereira", False),
    ("FIC-000205", "Ema Rey", "manizales", False),
)
# Reportes ciudadanos anónimos de ejemplo: (ciudad, tipo, qué pasó, estado, respuesta de la alcaldía, días atrás)
REPORTES_EJEMPLO = (
    ("cali", "Cobraron por la ayuda", "En el punto un señor pedía 50 mil para anotar en la lista.", "atendido",
     "Se avisó a la Personería y se puso un aviso de «es gratis» en el punto.", 9),
    ("pereira", "Demora sin explicación", "Me aprobaron hace dos semanas y no me han llamado.", "en_revision", None, 4),
    ("manizales", "Entregaron menos", "Me dijeron un millón y me dieron 600 mil.", "en_revision", None, 3),
    ("cali", "Otra cosa", "El punto de entrega estaba cerrado el día que dijeron.", "cerrado",
     "Ese día se cambió de lugar. Se publicó el nuevo horario.", 12),
    ("pereira", "Cobraron por la ayuda", "Alguien ofrece «agilizar» el apoyo por WhatsApp.", "recibido", None, 1),
)


def _enfoque_ficticio(n: int) -> Any:
    """Respuestas ficticias y variadas para la demostración; una de cada cinco no responde."""
    from app.solicitudes import Enfoque  # aquí para evitar un ciclo
    if n % 5 == 0:
        return None
    return Enfoque(genero="mujer" if n % 9 in (0, 1, 3, 5, 7) else "hombre",
                   edad=("joven", "adulto", "adulto", "mayor")[n % 4],
                   etnia="afro" if n % 6 == 0 else "indigena" if n % 13 == 0 else "ninguna",
                   discapacidad="si" if n % 8 == 0 else "no", rural="si" if n % 7 == 0 else "no")


def cargar_ejemplos(con: sqlite3.Connection) -> None:
    """Siembra personas ficticias pasando por las reglas reales de la app.

    Las cantidades por grupo salen de TAMANOS. En Pereira, una más con alerta.
    """
    from app import casos, entregas, solicitudes  # aquí para evitar un ciclo

    if con.execute("SELECT 1 FROM programa LIMIT 1").fetchone():
        return
    gestor, operador, tercero = ({"usuario": seguridad.CUENTA[r]} for r in ("gestor", "operador", "tercero"))
    millon = 1000000
    limite = (datetime.now(base.ZONA).date() + timedelta(days=45)).isoformat()
    numero = 0

    def registrar(ciudad: str, nombre: str, documento: str, tipo: str = "capital_semilla") -> int:
        solicitudes.registrar(solicitudes.Nueva(
            autoriza=True, nombre=nombre, documento=documento, telefono="FIC-%07d" % (5000000 + numero),
            ciudad=ciudad, barrio="Centro", tipo_negocio=("comidas", "ropa", "bebidas")[numero % 3],
            perdida=("puesto", "mercancia", "herramientas", "varias")[numero % 4], tipo_apoyo=tipo,
            clave_idempotencia="ejemplo-%d" % numero,
            enfoque=_enfoque_ficticio(numero), forma_venta=("ambulante", "estacionario", "estacionario", "tienda")[numero % 4],
            personas_hogar=("1", "2_3", "2_3", "4_5", "4_5", "6_mas")[numero % 6]), con=con)
        return con.execute("SELECT MAX(id) FROM solicitud").fetchone()[0]

    with base.transaccion(con):
        for nombre in ("cali.csv", "pereira.csv", "manizales.json"):
            filas, errores = cargar_archivo(str(RAIZ / "datos" / nombre))
            aplicar(con, analizar(con, filas, errores), nombre, "carga de ejemplo", "Datos ficticios de prueba", PROPOSITO)
        for ciudad in base.CIUDADES:
            programa = con.execute(
                "INSERT INTO programa (ciudad, nombre, reglas, fecha_limite, para_informales, destinado, "
                "reserva, sin_asignar, quien_da, como_llega) VALUES (?, ?, 'Datos ficticios', ?, "
                "?, ?, ?, ?, ?, ?)", (ciudad, PROGRAMA[ciudad], limite, DESTINADO[ciudad] * 6 // 10, DESTINADO[ciudad],
                                DESTINADO[ciudad] // 10, DESTINADO[ciudad] * 9 // 10) + base.PROGRAMA_ORIGEN[ciudad]).lastrowid
            grupos = [g for g, n in enumerate(TAMANOS[ciudad]) for _ in range(n)]
            for i, grupo in enumerate(grupos):
                numero += 1
                # Las entregas ya respondidas ocurrieron hace días o semanas; las pendientes, hoy.
                atras = 0.0 if grupo in (1, 4, 5) else (3 + (numero * 7) % 34) * 24 + (numero * 5) % 9
                with base.reloj_de_ejemplo(atras):
                    tipo = TIPOS_EJEMPLO[numero % 3]
                    valor = VALORES_EJEMPLO[tipo][(numero // 3) % 3]
                    lugar = LUGARES_EJEMPLO[ciudad][(numero // 2) % 4]
                    sid = registrar(ciudad, nombre_ficticio(numero), "FIC-%06d" % (500000 + numero), tipo)
                    if grupo == 5:
                        continue  # sin decidir
                    eid = solicitudes.decidir(sid, solicitudes.Decision(
                        decision="aprobada", motivo="Cumple las reglas publicadas.", programa_id=programa,
                        valor=valor), con=con, usuario=gestor)["entrega_id"]
                    if grupo == 4:
                        continue  # por retirar
                    if numero % 3 == 0:  # con el código de la persona
                        entregas.preparar(eid, entregas.Preparacion(valor=valor, lugar=lugar), con=con, usuario=operador)
                        cifrado = con.execute("SELECT codigo_cifrado FROM entrega WHERE id = ?", (eid,)).fetchone()[0]
                        entregas.registrar(eid, entregas.Registro(
                            prueba="codigo", codigo=seguridad.descifrar(cifrado), valor=valor, lugar=lugar,
                            clave_idempotencia="ejemplo-entrega-%d" % eid), con=con, usuario=operador)
                    else:
                        entregas.registrar(eid, entregas.Registro(
                            prueba="firma_testigo", valor=valor, lugar=lugar, recibo="ACTA-%04d" % numero,
                            clave_idempotencia="ejemplo-entrega-%d" % eid), con=con, usuario=operador)
                if grupo == 1:
                    continue  # pendiente de respuesta: entrega reciente, dentro del plazo de 3 días
                s = con.execute("SELECT * FROM solicitud WHERE id = ?", (sid,)).fetchone()
                datos = {"recibio": "si"} if grupo == 0 else {"recibio": "parcial", "valor_recibido": valor // 2}
                casos.guardar_testimonio(casos.Testimonio(canal="boton", **datos), con=con, solicitud=s)
                if grupo != 3:
                    continue
                caso = con.execute("SELECT id FROM caso WHERE entrega_id = ?", (eid,)).fetchone()[0]
                prueba = "ACTA-%04d" % numero if numero % 3 else "Código usado en el punto"
                casos.responder(caso, casos.Respuesta(
                    respuesta="Hay un acta firmada con testigo." if numero % 3 else "La persona dio su código en el punto.",
                    prueba=prueba), con=con, usuario=gestor)
                acepta = i % 2 == 0
                casos.aceptar_o_escalar(casos.Aceptacion(acepta=acepta), con=con, solicitud=s)
                if not acepta:
                    casos.decidir(caso, casos.Decision(
                        decision="entrega_comprobada", motivo="El acta tiene firma y testigo." if numero % 3
                        else "El código solo lo tenía la persona."),
                        con=con, usuario=tercero)
        numero += 1
        registrar("pereira", "Alma Ríos", "FIC-000101")  # también está en el archivo de Cali
        # Más personas que ya estaban en un archivo y vuelven a pedir en otra ciudad: YANA alerta antes de aprobar.
        for documento, nombre, ciudad, revisar in DUPLICADOS_EJEMPLO:
            numero += 1
            sid = registrar(ciudad, nombre, documento)
            if revisar:
                solicitudes.decidir(sid, solicitudes.Decision(
                    decision="no_aprobada", motivo="Ya está en el programa de otra ciudad. Es un apoyo por persona."),
                    con=con, usuario=gestor)
        _sembrar_reportes(con, gestor)


def _sembrar_reportes(con: sqlite3.Connection, gestor: Dict[str, Any]) -> None:
    """Reportes ciudadanos de ejemplo, anónimos, con la respuesta de la alcaldía cuando ya la hay."""
    for k, (ciudad, tipo, descripcion, estado, respuesta, dias) in enumerate(REPORTES_EJEMPLO):
        creado = (datetime.now(base.ZONA) - timedelta(days=dias)).isoformat(timespec="seconds")
        actualizado = None if estado == "recibido" else (datetime.now(base.ZONA) - timedelta(days=max(dias - 2, 0))).isoformat(timespec="seconds")
        codigo = seguridad.nuevo_codigo_consulta("RP")
        rid = con.execute("INSERT INTO reporte_ciudadano (codigo_hash, ciudad, tipo, descripcion, estado, creado, respuesta, actualizado) "
                          "VALUES (?,?,?,?,?,?,?,?)", (seguridad.huella("reporte", codigo), ciudad, tipo, descripcion, estado,
                                                     creado, respuesta, actualizado)).lastrowid
        if estado != "recibido":
            base.anotar(con, gestor["usuario"], "reporte_" + estado, "reporte:%d" % rid, respuesta)


PERSONAJES = []  # type: List[Dict[str, str]]


def cargar_personajes(con: sqlite3.Connection) -> None:
    """Solo en el servidor de demostración: Rosa y Carlos quedan listos en «¿Le llegó?».

    Rosa (Pereira): la entidad reporta $1.000.000 sin código de entrega.
    Carlos (Cali): la entidad reporta $1.000.000 con su código y el recibo R-0031.
    """
    from app import entregas, seguridad, solicitudes  # aquí para evitar un ciclo

    del PERSONAJES[:]
    with base.transaccion(con):
        _crear_personajes(con, entregas, seguridad, solicitudes)


def _crear_personajes(con: sqlite3.Connection, entregas: Any, seguridad: Any, solicitudes: Any) -> None:
    gestor, operador = {"usuario": seguridad.CUENTA["gestor"]}, {"usuario": seguridad.CUENTA["operador"]}
    millon = 1000000
    for nombre, ciudad, doc, negocio in (("Rosa", "pereira", "FIC-000123", "comidas"),
                                          ("Carlos", "cali", "FIC-000456", "bebidas")):
        programa = con.execute("SELECT id FROM programa WHERE ciudad = ? ORDER BY id LIMIT 1", (ciudad,)).fetchone()
        if programa is None:
            return
        codigo = solicitudes.registrar(solicitudes.Nueva(
            autoriza=True, nombre=nombre, documento=doc, telefono="FIC-3" + doc[-6:], ciudad=ciudad,
            barrio="Centro", tipo_negocio=negocio, perdida="puesto", tipo_apoyo="capital_semilla",
            forma_venta="estacionario" if nombre == "Rosa" else "ambulante", personas_hogar="4_5",
            clave_idempotencia="personaje-" + nombre.lower()), con=con)["codigo"]
        sid = con.execute("SELECT MAX(id) FROM solicitud").fetchone()[0]
        eid = solicitudes.decidir(sid, solicitudes.Decision(
            decision="aprobada", motivo="Cumple las reglas publicadas.", programa_id=programa["id"], valor=millon),
            con=con, usuario=gestor)["entrega_id"]
        if nombre == "Rosa":
            entregas.registrar(eid, entregas.Registro(
                prueba="ninguna", motivo_sin_codigo="No tenía el celular", valor=millon, lugar="Punto Galería Central",
                clave_idempotencia="personaje-entrega-rosa"), con=con, usuario=operador)
        else:
            entregas.preparar(eid, entregas.Preparacion(valor=millon, lugar="Punto Galería Alameda"), con=con, usuario=operador)
            cifrado = con.execute("SELECT codigo_cifrado FROM entrega WHERE id = ?", (eid,)).fetchone()[0]
            entregas.registrar(eid, entregas.Registro(
                prueba="codigo", codigo=seguridad.descifrar(cifrado), valor=millon, lugar="Punto Galería Alameda",
                recibo="R-0031", clave_idempotencia="personaje-entrega-carlos"), con=con, usuario=operador)
        PERSONAJES.append({"nombre": nombre, "ciudad": ciudad, "codigo": codigo})
