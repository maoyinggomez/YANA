"""Carga de archivos ficticios y siembra de demostración."""
import csv
import io
import json
import re
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Tuple

from fastapi import APIRouter, Depends, File, UploadFile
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
}


def _normalizar_fila(row: Dict[str, Any], fuente: str, numero: int) -> Dict[str, str]:
    if not isinstance(row, dict):
        raise ValueError("La fila debe ser un objeto")
    lowered = {str(k).strip().lower(): v for k, v in row.items() if k is not None}
    out = {}
    for destino, opciones in ALIASES.items():
        val = next((lowered[o] for o in opciones if o in lowered), None)
        out[destino] = str(val).strip() if val is not None else ""
    out["ciudad"] = out["ciudad"].lower()
    out["fuente"] = fuente
    out["referencia"] = "%s:%s" % (fuente, numero)
    obligatorios = ("documento", "nombre", "telefono", "ciudad", "tipo_negocio", "tipo_apoyo", "fecha_corte")
    if any(not out[x] for x in obligatorios):
        raise ValueError("Faltan campos obligatorios")
    out["documento"], out["telefono"] = _documento(out["documento"]), _celular(out["telefono"])
    if not out["documento"] or not out["telefono"]:
        raise ValueError("Documento o celular con formato inválido")
    if out["ciudad"] not in base.CIUDADES:
        raise ValueError("Ciudad no reconocida")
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


def anotar_carga(con: sqlite3.Connection, fuente: str, por: str, leidas: int, importadas: int,
                 errores: List[Dict[str, Any]]) -> None:
    con.execute("INSERT INTO carga_fuente (fuente, cargado, por, leidas, importadas, errores) VALUES (?,?,?,?,?,?)",
                (fuente, base.ahora(), por, leidas, importadas,
                 json.dumps([{"fila": e["fila"], "motivo": e["motivo"]} for e in errores], ensure_ascii=False)))


def _leer_contenido(contenido: bytes, fuente: str) -> Tuple[List[Dict[str, str]], List[Dict[str, Any]]]:
    filas: List[Dict[str, str]] = []
    errores: List[Dict[str, Any]] = []
    try:
        if Path(fuente).suffix.lower() == ".json":
            raw = json.loads(contenido.decode("utf-8-sig"))
            if not isinstance(raw, list):
                raw = raw.get("filas", []) if isinstance(raw, dict) else []
        else:
            texto = contenido.decode("utf-8-sig")
            dialecto = csv.Sniffer().sniff(texto[:2048], delimiters=";,")
            raw = list(csv.DictReader(io.StringIO(texto), dialect=dialecto))
        for n, row in enumerate(raw, 2):
            try:
                filas.append(_normalizar_fila(row, fuente, n))
            except (TypeError, ValueError) as exc:
                errores.append({"fila": n, "fuente": fuente, "motivo": str(exc)})
    except (OSError, ValueError, UnicodeDecodeError, json.JSONDecodeError, csv.Error) as exc:
        errores.append({"fila": None, "fuente": fuente, "motivo": "No se pudo leer el archivo: %s" % exc})
    return filas, errores


def cargar_archivo(ruta: str) -> Tuple[List[Dict[str, str]], List[Dict[str, Any]]]:
    path = Path(ruta)
    try:
        return _leer_contenido(path.read_bytes(), path.name)
    except OSError as exc:
        return [], [{"fila": None, "fuente": path.name, "motivo": "No se pudo leer el archivo: %s" % exc}]


def importar_filas(con: sqlite3.Connection, filas: List[Dict[str, str]]) -> int:
    cantidad = 0
    with base.transaccion(con):
        for f in filas:
            if con.execute("SELECT 1 FROM registro_fuente WHERE fuente=? AND referencia=?", (f["fuente"], f["referencia"])).fetchone():
                continue
            persona_id = con.execute("INSERT INTO persona (nombre_ficticio, documento_hmac, telefono_hmac, autorizacion_fecha) VALUES (?,?,?,?)",
                                     (f["nombre"], seguridad.huella("documento", f["documento"]), seguridad.huella("telefono", f["telefono"]), f["fecha_corte"])).lastrowid
            con.execute("INSERT INTO registro_fuente (persona_id, fuente, ciudad, tipo_negocio, tipo_apoyo, fecha_corte, referencia) VALUES (?,?,?,?,?,?,?)",
                        (persona_id, f["fuente"], f["ciudad"], f["tipo_negocio"], f["tipo_apoyo"], f["fecha_corte"], f["referencia"]))
            cantidad += 1
    return cantidad


@router.post("/gestor/fuentes")
async def cargar_fuente(archivo: UploadFile = File(...), usuario: Dict[str, Any] = Depends(seguridad.requiere_rol("gestor")), con: sqlite3.Connection = Depends(base.obtener_conexion)):
    nombre = Path(archivo.filename or "").name
    extension = Path(nombre).suffix.lower()
    if extension not in (".csv", ".json"):
        raise seguridad.ErrorApp("archivo_invalido", "Use un archivo CSV o JSON.", 400)
    contenido = await archivo.read(1024 * 1024 + 1)
    if len(contenido) > 1024 * 1024:
        raise seguridad.ErrorApp("archivo_grande", "El archivo supera 1 MB.", 400)
    filas, errores = _leer_contenido(contenido, nombre)
    importadas = importar_filas(con, filas)
    with base.transaccion(con):
        anotar_carga(con, nombre, usuario["usuario"], len(filas) + len(errores), importadas, errores)
        base.anotar(con, usuario["usuario"], "fuente_cargada", "fuente:%s" % nombre[:60])
    return {"filas": importadas, "errores": errores}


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
        carga = con.execute("SELECT cargado, por, leidas, importadas, errores FROM carga_fuente WHERE fuente = ? ORDER BY id DESC LIMIT 1",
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

    def registrar(ciudad: str, nombre: str, documento: str) -> int:
        solicitudes.registrar(solicitudes.Nueva(
            autoriza=True, nombre=nombre, documento=documento, telefono="FIC-%07d" % (5000000 + numero),
            ciudad=ciudad, barrio="Centro", tipo_negocio=("comidas", "ropa", "bebidas")[numero % 3],
            perdida="puesto", tipo_apoyo="capital_semilla", clave_idempotencia="ejemplo-%d" % numero,
            enfoque=_enfoque_ficticio(numero), forma_venta=("ambulante", "estacionario", "estacionario", "tienda")[numero % 4],
            personas_hogar=("1", "2_3", "2_3", "4_5", "4_5", "6_mas")[numero % 6]), con=con)
        return con.execute("SELECT MAX(id) FROM solicitud").fetchone()[0]

    with base.transaccion(con):
        for nombre in ("cali.csv", "pereira.csv", "manizales.json"):
            filas, errores = cargar_archivo(str(RAIZ / "datos" / nombre))
            anotar_carga(con, nombre, "carga de ejemplo", len(filas) + len(errores), importar_filas(con, filas), errores)
        for ciudad in base.CIUDADES:
            programa = con.execute(
                "INSERT INTO programa (ciudad, nombre, reglas, fecha_limite, para_informales, destinado, "
                "reserva, sin_asignar) VALUES (?, ?, 'Datos ficticios', ?, "
                "?, ?, ?, ?)", (ciudad, PROGRAMA[ciudad], limite, DESTINADO[ciudad] * 6 // 10, DESTINADO[ciudad],
                                DESTINADO[ciudad] // 10, DESTINADO[ciudad] * 9 // 10)).lastrowid
            grupos = [g for g, n in enumerate(TAMANOS[ciudad]) for _ in range(n)]
            for i, grupo in enumerate(grupos):
                numero += 1
                sid = registrar(ciudad, nombre_ficticio(numero), "FIC-%06d" % (500000 + numero))
                if grupo == 5:
                    continue  # sin decidir
                eid = solicitudes.decidir(sid, solicitudes.Decision(
                    decision="aprobada", motivo="Cumple las reglas publicadas.", programa_id=programa,
                    valor=millon), con=con, usuario=gestor)["entrega_id"]
                if grupo == 4:
                    continue  # por retirar
                entregas.registrar(eid, entregas.Registro(
                    prueba="firma_testigo", valor=millon, lugar="Punto Centro", recibo="ACTA-%04d" % numero,
                    clave_idempotencia="ejemplo-entrega-%d" % eid), con=con, usuario=operador)
                if grupo == 1:
                    continue  # pendiente de respuesta
                s = con.execute("SELECT * FROM solicitud WHERE id = ?", (sid,)).fetchone()
                datos = {"recibio": "si"} if grupo == 0 else {"recibio": "parcial", "valor_recibido": millon // 2}
                casos.guardar_testimonio(casos.Testimonio(canal="boton", **datos), con=con, solicitud=s)
                if grupo != 3:
                    continue
                caso = con.execute("SELECT id FROM caso WHERE entrega_id = ?", (eid,)).fetchone()[0]
                casos.responder(caso, casos.Respuesta(
                    respuesta="Hay un acta firmada con testigo.", prueba="ACTA-%04d" % numero),
                    con=con, usuario=gestor)
                acepta = i % 2 == 0
                casos.aceptar_o_escalar(casos.Aceptacion(acepta=acepta), con=con, solicitud=s)
                if not acepta:
                    casos.decidir(caso, casos.Decision(
                        decision="entrega_comprobada", motivo="El acta tiene firma y testigo."),
                        con=con, usuario=tercero)
        numero += 1
        registrar("pereira", "Alma Ríos", "FIC-000101")  # también está en el archivo de Cali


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
                prueba="ninguna", motivo_sin_codigo="No tenía el celular", valor=millon, lugar="Punto Centro",
                clave_idempotencia="personaje-entrega-rosa"), con=con, usuario=operador)
        else:
            entregas.preparar(eid, entregas.Preparacion(valor=millon, lugar="Punto Centro"), con=con, usuario=operador)
            cifrado = con.execute("SELECT codigo_cifrado FROM entrega WHERE id = ?", (eid,)).fetchone()[0]
            entregas.registrar(eid, entregas.Registro(
                prueba="codigo", codigo=seguridad.descifrar(cifrado), valor=millon, lugar="Punto Centro",
                recibo="R-0031", clave_idempotencia="personaje-entrega-carlos"), con=con, usuario=operador)
        PERSONAJES.append({"nombre": nombre, "ciudad": ciudad, "codigo": codigo})
