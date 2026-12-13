"""Carga de archivos ficticios y siembra de demostración."""
import csv
import io
import json
import re
import sqlite3
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Tuple

from fastapi import APIRouter, Depends, File, UploadFile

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
    if not re.fullmatch(r"FIC-\d{6}", out["documento"], flags=re.IGNORECASE) or not re.fullmatch(r"FIC-\d{7}", out["telefono"], flags=re.IGNORECASE):
        raise ValueError("Documento o teléfono ficticio inválido")
    out["documento"] = out["documento"].upper()
    out["telefono"] = out["telefono"].upper()
    if out["ciudad"] not in base.CIUDADES:
        raise ValueError("Ciudad no reconocida")
    return out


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
    return {"filas": importadas, "errores": errores}


def cargar_ejemplos(con: sqlite3.Connection) -> None:
    """Siembra datos ficticios coherentes para el tablero y las pruebas de flujo."""
    if con.execute("SELECT 1 FROM programa LIMIT 1").fetchone():
        return
    # Conserva los registros de origen además de sembrar el tablero ficticio.
    for nombre in ("cali.csv", "pereira.csv", "manizales.json"):
        filas, _ = cargar_archivo(str(RAIZ / "datos" / nombre))
        importar_filas(con, filas)
    grupos = (("reportadas", "reportada"), ("confirmados", "confirmada"),
              ("en_disputa", "en_disputa"), ("resueltos", "entrega_comprobada"))
    nombres = ["Ágata Quintero", "Baltasar Cifuentes", "Candelaria Urrutia", "Dámaso Echeverri", "Esmeralda Buitrago", "Froilán Santacruz", "Genoveva Patiño", "Hermenegildo Zuluaga", "Isolda Benavides", "Jovita Salamanca", "Kendry Murillo", "Leocadia Villamil", "Melquíades Ospina", "Nicanora Fajardo", "Octavio Londoño", "Priscila Arboleda", "Quirino Tovar", "Remedios Góngora", "Salvador Mazuera", "Teodora Villota", "Ubaldo Cárdenas", "Valeriana Porras", "Wenceslao Burbano", "Ximena Santamaría", "Ysidro Castañeda", "Zoraida Pemberthy", "Aureliano Mosquera", "Beatriz Ceballos", "Crispín Arango", "Domitila Lizarazo", "Eulalia Poveda", "Fabio Chaves", "Griselda Ocampo", "Horacio Tafur", "Iluminada Rosero", "Jacinto Olaya", "Katherine Caicedo", "Lisandro Hoyos", "Marcelina Daza", "Norberto Perea", "Ofelia Tascón", "Pánfilo Valderrama", "Querubín Cárdenas", "Ruperta Noguera", "Simeón Lemos", "Trinidad Quiceno", "Urbano Neira", "Violeta Lizarazo", "Wilmer Palacios", "Xóchitl Mondragón", "Yolanda Ceballos", "Zenón Pardo", "Amparo Burbano", "Braulio Fontalvo", "Celestino Patiño", "Delfina Perea", "Evaristo Naranjo", "Filomena Amaya", "Gustavo Pabón", "Hortensia Cuellar", "Ismael Córdoba", "Josefina Téllez", "Leandro Mena", "Margarita Cobo", "Néstor Carvajal", "Orfelina Moya", "Pascual Saavedra", "Quiteria Belalcázar", "Rafael Cifuentes", "Soledad Charry", "Tiberio Bolaños", "Úrsula Cuéllar", "Virgilio Erazo", "Wanda Hurtado", "Xavier Zúñiga", "Yolima Fandiño", "Zacarías Pardo", "Adelaida Becerra", "Baldomero Galindo", "Clementina Rosas", "Dionisio Borrero", "Elvira Fontalvo", "Florentino Jaramillo", "Gertrudis Urbina", "Heliodoro Caro", "Inocencia Erazo", "Justino Barrios", "Ludovico Narváez", "Macaria Potes", "Nazario Villada"]
    ahora = base.ahora()
    fecha_limite = (datetime.now(base.ZONA).date() + timedelta(days=45)).isoformat()
    persona_indice = 0
    solicitud_alerta_id = None
    with base.transaccion(con):
        for ciudad in base.CIUDADES:
            programa_id = con.execute("INSERT INTO programa (ciudad,nombre,reglas,fecha_limite,para_informales,destinado,retirado,aprobado_sin_retirar,reserva,sin_asignar) VALUES (?,?,?,?,?,?,?,?,?,?)",
                       (ciudad, "Programa de demostración", "Datos ficticios", fecha_limite, 60000000, 100000000, 6000000, 6000000, 10000000, 78000000)).lastrowid
            for grupo_indice, (grupo, estado) in enumerate(grupos):
                for i in range(6):
                    n = persona_indice
                    persona_indice += 1
                    doc = "FIC-%06d" % (500000 + n)
                    tel = "FIC-%07d" % (3000000 + n)
                    # La solicitud Pereira 1 coincide deliberadamente con un registro ficticio de Cali.
                    if ciudad == "pereira" and grupo == "reportadas" and i == 0:
                        doc = "FIC-000101"
                    nombre = nombres[n]
                    pid = con.execute("INSERT INTO persona (nombre_ficticio,documento_hmac,telefono_hmac) VALUES (?,?,?)",
                           (nombre, seguridad.huella("documento", doc), seguridad.huella("telefono", tel))).lastrowid
                    codigo = seguridad.nuevo_codigo_consulta()
                    sid = con.execute("INSERT INTO solicitud (persona_id,codigo_hash,codigo_cifrado,ciudad,tipo_negocio,tipo_apoyo,programa_id,estado,clave_idempotencia,creada) VALUES (?,?,?,?,?,?,?,?,?,?)",
                           (pid, seguridad.huella("consulta", codigo), seguridad.cifrar(codigo), ciudad, "comidas", "capital_semilla", programa_id, "aprobada", "demo-idem-%s-%s" % (ciudad, n), ahora)).lastrowid
                    if ciudad == "pereira" and grupo == "reportadas" and i == 0:
                        solicitud_alerta_id = sid
                    codigo_entrega = seguridad.nuevo_codigo_entrega()
                    reportada = grupo == "reportadas"
                    entrega_id = con.execute("INSERT INTO entrega (solicitud_id,valor_aprobado,valor_reportado,codigo_hash,codigo_cifrado,vence,estado,creada,reportada) VALUES (?,?,?,?,?,?,?,?,?)",
                           (sid, 1000000, 1000000 if reportada else None, "pendiente", seguridad.cifrar(codigo_entrega), fecha_limite, estado, ahora, ahora if reportada else None)).lastrowid
                    con.execute("UPDATE entrega SET codigo_hash=? WHERE id=?", (seguridad.huella_entrega(entrega_id, codigo_entrega), entrega_id))
                    if reportada:
                        con.execute("INSERT INTO retiro (entrega_id,fecha,valor,lugar,operador_id,prueba,resultado) VALUES (?,?,?,?,?,?,?)", (entrega_id, ahora, 1000000, "Punto de demostración", "operador-demo", "ninguna", "retirado"))
                    if grupo_indice in (1, 2, 3):
                        con.execute("INSERT INTO testimonio (entrega_id,fecha,canal,recibio,valor_recibido,le_cobraron,valor_cobrado) VALUES (?,?,?,?,?,?,?)", (entrega_id, ahora, "boton", "si" if grupo_indice != 2 else "parcial", 1000000 if grupo_indice != 2 else 500000, 0, None))
                    if grupo_indice in (2, 3):
                        resuelto = grupo_indice == 3
                        con.execute("INSERT INTO caso (entrega_id,estado,motivos,quien_prueba,responsable,fecha_limite,creado,decision,motivo_decision,decidido_por,resuelto) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                            (entrega_id, "resuelto" if resuelto else "abierto", json.dumps(["entrega_incompleta"]), "entidad", "Gestor de " + ciudad.title(), fecha_limite, ahora, "entrega_comprobada" if resuelto else None, "Se revisaron las pruebas." if resuelto else None, "Tercero de demostración" if resuelto else None, ahora if resuelto else None))
            # Seis solicitudes sin alertas por ciudad; una queda por retirar para cuadrar la bolsa.
            for i in range(6):
                n = persona_indice
                persona_indice += 1
                pid = con.execute("INSERT INTO persona (nombre_ficticio,documento_hmac,telefono_hmac) VALUES (?,?,?)", (nombres[n], seguridad.huella("documento", "FIC-%06d" % (500000+n)), seguridad.huella("telefono", "FIC-%07d" % (3000000+n)))).lastrowid
                codigo = seguridad.nuevo_codigo_consulta()
                sid = con.execute("INSERT INTO solicitud (persona_id,codigo_hash,codigo_cifrado,ciudad,tipo_negocio,tipo_apoyo,programa_id,estado,clave_idempotencia,creada) VALUES (?,?,?,?,?,?,?,?,?,?)", (pid, seguridad.huella("consulta", codigo), seguridad.cifrar(codigo), ciudad, "artesanias", "capital_semilla", programa_id, "recibida", "demo-pendiente-%s-%s" % (ciudad, i), ahora)).lastrowid
                codigo_entrega = seguridad.nuevo_codigo_entrega()
                eid = con.execute("INSERT INTO entrega (solicitud_id,valor_aprobado,codigo_hash,codigo_cifrado,vence,estado,creada) VALUES (?,?,?,?,?,?,?)", (sid, 1000000, "pendiente", seguridad.cifrar(codigo_entrega), fecha_limite, "por_retirar", ahora)).lastrowid
                con.execute("UPDATE entrega SET codigo_hash=? WHERE id=?", (seguridad.huella_entrega(eid, codigo_entrega), eid))
        if solicitud_alerta_id is not None:
            from app.duplicados import buscar_alertas
            for alerta in buscar_alertas(con, solicitud_alerta_id):
                con.execute("INSERT INTO alerta_duplicado (solicitud_id,nivel,motivo,fuentes) VALUES (?,?,?,?)", (solicitud_alerta_id, alerta["nivel"], alerta["motivo"], json.dumps(alerta["fuentes"], ensure_ascii=False)))
