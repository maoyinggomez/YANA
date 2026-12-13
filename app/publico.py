"""Rutas públicas con agregados, copia de contratos y reportes anónimos."""
import csv
import io
import json
import os
import sqlite3
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator

from app import base, seguridad
from app.base import CIUDADES, ahora, anotar, obtener_conexion, transaccion
from app.fuentes import leer_copia

router = APIRouter()
GRUPOS = ("confirmados", "pendientes", "en_disputa", "resueltos")


def _privado(numero: int):
    return numero if numero == 0 or numero >= 5 else "menos de 5"


def _datos(con: sqlite3.Connection) -> Dict[str, Any]:
    ciudades = []
    for ciudad in CIUDADES:
        programas = con.execute("SELECT COALESCE(SUM(destinado),0),COALESCE(SUM(retirado),0),COALESCE(SUM(aprobado_sin_retirar),0),COALESCE(SUM(reserva),0),COALESCE(SUM(sin_asignar),0),COALESCE(SUM(para_informales),0) FROM programa WHERE ciudad=?", (ciudad,)).fetchone()
        conteo = {g: con.execute("SELECT COUNT(*) FROM semaforo_entrega WHERE ciudad=? AND grupo=?", (ciudad, g)).fetchone()[0] for g in GRUPOS}
        reportados = sum(conteo.values())
        semaforo = {g: _privado(conteo[g]) for g in GRUPOS}
        semaforo["reportados"] = None if any(0 < n < 5 for n in conteo.values()) else reportados
        dinero = {"destinado": int(programas[0]), "retirado": int(programas[1]), "aprobado_sin_retirar": int(programas[2]), "reserva": int(programas[3]), "sin_asignar": int(programas[4])}
        lista = [{"programa": f[0], "quien_da": f[1], "quien_da_texto": base.QUIEN_DA.get(f[1] or "", "Sin dato"),
                  "como_llega": f[2], "como_llega_texto": base.COMO_LLEGA.get(f[2] or "", "Sin dato"), "destinado": int(f[3])}
                 for f in con.execute("SELECT nombre, quien_da, como_llega, destinado FROM programa WHERE ciudad=? ORDER BY id", (ciudad,))]
        ciudades.append({"ciudad": ciudad, "dinero": dinero, "para_informales": int(programas[5]), "semaforo": semaforo, "programas": lista})
    return {"demostracion": True, "actualizado_al": ahora(), "ciudades": ciudades, "metricas": metricas(con)}


def metricas(con: sqlite3.Connection) -> Dict[str, Any]:
    """Las dos métricas de éxito del reto, solo con conteos."""
    origen = ("WITH reg AS (SELECT p.documento_hmac AS d, rf.ciudad AS c, 'archivo' AS o FROM registro_fuente rf "
              "JOIN persona p ON p.id = rf.persona_id UNION ALL SELECT p.documento_hmac, s.ciudad, 'chat' "
              "FROM solicitud s JOIN persona p ON p.id = s.persona_id) ")
    # Solo totales: un desglose que se pueda restar revelaría grupos de menos de 5.
    por_ciudad = [{"ciudad": c, "personas": _privado(con.execute(
        origen + "SELECT COUNT(DISTINCT d) FROM reg WHERE c = ?", (c,)).fetchone()[0])} for c in CIUDADES]
    filas, unicas = con.execute(origen + "SELECT COUNT(*), COUNT(DISTINCT d) FROM reg").fetchone()
    # Comerciantes que no estaban en ningún archivo de las alcaldías y quedaron identificados por el chat.
    nuevas = con.execute("SELECT COUNT(DISTINCT p.documento_hmac) FROM solicitud s JOIN persona p ON p.id = s.persona_id "
                         "WHERE NOT EXISTS (SELECT 1 FROM persona o JOIN registro_fuente f ON f.persona_id = o.id "
                         "WHERE o.documento_hmac = p.documento_hmac)").fetchone()[0]
    repetidas = filas - unicas
    e = con.execute(
        "SELECT COUNT(*), SUM(CASE WHEN e.valor_reportado IS NOT NULL AND v.programa_id IS NOT NULL "
        "AND r.fecha IS NOT NULL AND r.lugar IS NOT NULL THEN 1 ELSE 0 END), "
        "SUM(CASE WHEN v.grupo = 'confirmados' THEN 1 ELSE 0 END) "
        "FROM semaforo_entrega v JOIN entrega e ON e.id = v.entrega_id "
        "LEFT JOIN retiro r ON r.entrega_id = e.id AND r.resultado = 'retirado'").fetchone()
    return {
        "registro_unico": {"personas_unicas": unicas if repetidas == 0 or repetidas >= 5 else "más de " + str(unicas // 10 * 10),
                           "repetidas_entre_fuentes": _privado(repetidas), "por_ciudad": por_ciudad,
                           "nuevas_fuera_de_archivos": _privado(nuevas),
                           "fuentes": ["Archivo de Cali", "Archivo de Pereira", "Archivo de Manizales", "Registro por chat"]},
        "apoyos": {"reportados": _privado(e[0]), "consultables": _privado(e[1] or 0),
                   "confirmados_por_quien_recibe": _privado(e[2] or 0)},
        # Indicadores complementarios que sugiere el reto (no son metas oficiales).
        "enfoque_diferencial": enfoque_diferencial(con),
        "a_quien_llega": a_quien_llega(con),
        "complementarios": {
            "duplicados_detectados": con.execute("SELECT COUNT(DISTINCT solicitud_id) FROM alerta_duplicado").fetchone()[0],
            "duplicados_revisados": con.execute("SELECT COUNT(DISTINCT solicitud_id) FROM alerta_duplicado WHERE revision IS NOT NULL").fetchone()[0],
            # Alertas revisadas por una persona que terminaron sin aprobar: no se entregó un segundo apoyo.
            "duplicados_frenados": con.execute("SELECT COUNT(DISTINCT a.solicitud_id) FROM alerta_duplicado a JOIN solicitud s "
                                               "ON s.id = a.solicitud_id WHERE a.revision IS NOT NULL AND s.estado = 'no_aprobada'").fetchone()[0],
            "reportes_recibidos": con.execute("SELECT COUNT(*) FROM reporte_ciudadano").fetchone()[0],
            "reportes_con_estado_actualizado": con.execute("SELECT COUNT(*) FROM reporte_ciudadano WHERE estado != 'recibido'").fetchone()[0],
        },
    }


FORMAS_VENTA = (("ambulante", "Vendedores ambulantes (caminando)"), ("estacionario", "Puesto fijo en la calle"),
                ("tienda", "Tiendas y locales pequeños"))
MINIMO_HOGAR = {"1": 1, "2_3": 2, "4_5": 4, "6_mas": 6}


def a_quien_llega(con: sqlite3.Connection) -> Dict[str, Any]:
    """Comerciantes por forma de venta y cuántas personas viven de esos negocios. Solo totales."""
    def fila(donde: str, *args: Any) -> Dict[str, Any]:
        r = con.execute(
            "SELECT COUNT(*), SUM(CASE WHEN s.estado = 'aprobada' THEN 1 ELSE 0 END), "
            "SUM(CASE WHEN EXISTS (SELECT 1 FROM entrega e JOIN semaforo_entrega v ON v.entrega_id = e.id "
            "WHERE e.solicitud_id = s.id AND v.grupo = 'confirmados') THEN 1 ELSE 0 END) "
            "FROM solicitud s WHERE " + donde, args).fetchone()
        return {"solicitudes": _privado(r[0] or 0), "aprobadas": _privado(r[1] or 0), "confirmadas": _privado(r[2] or 0)}
    hogares = con.execute("SELECT personas_hogar, COUNT(*) FROM solicitud WHERE personas_hogar IS NOT NULL "
                          "GROUP BY personas_hogar").fetchall()
    con_dato = sum(n for _, n in hogares)
    minimo = sum(MINIMO_HOGAR.get(k, 0) * n for k, n in hogares)
    grandes = sum(n for k, n in hogares if k in ("4_5", "6_mas"))
    return {"formas": [dict(clave=k, grupo=n, **fila("s.forma_venta = ?", k)) for k, n in FORMAS_VENTA],
            "sin_dato": fila("s.forma_venta IS NULL"),
            "familias": {"negocios_con_dato": _privado(con_dato),
                         "personas_que_dependen_al_menos": minimo if con_dato >= 5 else "sin dato suficiente",
                         "negocios_de_4_o_mas_personas": _privado(grandes)}}


GRUPOS_ENFOQUE = (("mujeres", "Mujeres", lambda e: e.get("genero") == "mujer"),
                  ("jovenes", "Jóvenes (18 a 28 años)", lambda e: e.get("edad") == "joven"),
                  ("mayores", "Personas mayores (60 años o más)", lambda e: e.get("edad") == "mayor"),
                  ("etnicas", "Comunidades étnicas", lambda e: e.get("etnia") in ("indigena", "afro", "rrom")),
                  ("discapacidad", "Personas con discapacidad", lambda e: e.get("discapacidad") == "si"),
                  ("rurales", "Zona rural", lambda e: e.get("rural") == "si"))


def enfoque_diferencial(con: sqlite3.Connection) -> Dict[str, Any]:
    """¿Llegan los apoyos a quienes más lo necesitan? Solo totales por grupo, nunca personas.

    Las respuestas son opcionales y van cifradas; se descifran aquí solo para contar.
    Cualquier cifra de 1 a 4 se muestra como «menos de 5».
    """
    filas = con.execute(
        "SELECT s.enfoque_cifrado, s.estado, EXISTS (SELECT 1 FROM entrega e JOIN semaforo_entrega v "
        "ON v.entrega_id = e.id WHERE e.solicitud_id = s.id AND v.grupo = 'confirmados') FROM solicitud s").fetchall()
    respuestas = []
    for cifrado, estado, confirmada in filas:
        datos = {}  # type: Dict[str, Any]
        if cifrado:
            try:
                datos = json.loads(seguridad.descifrar(cifrado))
            except (ValueError, TypeError):
                datos = {}
        respuestas.append((datos, estado == "aprobada", bool(confirmada)))

    def cuenta(elegidas: List[Any]) -> Dict[str, Any]:
        return {"solicitudes": _privado(len(elegidas)), "aprobadas": _privado(sum(1 for r in elegidas if r[1])),
                "confirmadas": _privado(sum(1 for r in elegidas if r[2]))}

    return {"total": cuenta(respuestas),
            "respondieron": _privado(sum(1 for r in respuestas if r[0])),
            "grupos": [dict(clave=k, grupo=n, **cuenta([r for r in respuestas if regla(r[0])]))
                       for k, n, regla in GRUPOS_ENFOQUE],
            "nota": "Preguntas opcionales del registro. No cambian la decisión. Grupos de menos de 5 personas se ocultan."}


ESTADOS_APOYO = {"confirmados": "Confirmó que le llegó", "pendientes": "Falta que la persona confirme",
                 "en_disputa": "Las versiones no coinciden", "resueltos": "Revisado por un tercero"}
PRUEBAS = {"codigo": "Código de la persona", "firma_testigo": "Firma con testigo", "ninguna": "Sin prueba"}
APOYOS = {"capital_semilla": "Capital semilla", "insumos": "Mercancía", "arriendo": "Arriendo"}


@router.get("/publico/apoyos")
def apoyos_publicos(ciudad: str = "", estado: str = "", q: str = "", tipo: str = "", fuente: str = "", periodo: str = "",
                    desde: int = 0, cuantos: int = 24,
                    con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    """Cada apoyo entregado: qué, cuánto, cuándo, dónde, de qué fuente y con qué prueba. Sin nombre, documento, barrio ni negocio.

    Filtros (RF-18, RF-22): ciudad, estado, tipo de apoyo, fuente (programa) y periodo (AAAA-MM).
    """
    filas = con.execute(
        "SELECT v.entrega_id, v.ciudad, v.grupo, s.tipo_apoyo, e.valor_reportado, r.fecha, r.lugar, r.prueba, p.nombre, p.quien_da, p.como_llega "
        "FROM semaforo_entrega v JOIN entrega e ON e.id = v.entrega_id JOIN solicitud s ON s.id = e.solicitud_id "
        "LEFT JOIN programa p ON p.id = s.programa_id "
        "LEFT JOIN retiro r ON r.entrega_id = e.id AND r.resultado = 'retirado' ORDER BY r.fecha DESC, v.entrega_id DESC").fetchall()
    todos = [{"numero": f[0], "ciudad": f[1], "estado": f[2], "estado_texto": ESTADOS_APOYO[f[2]], "tipo": f[3],
              "que": APOYOS.get(f[3], "Otro apoyo"), "valor": f[4], "fecha": f[5], "lugar": f[6] or "Sin dato",
              "prueba": f[7] or "ninguna", "prueba_texto": PRUEBAS.get(f[7] or "ninguna"), "fuente": f[8] or "Sin fuente",
              "quien_da": base.QUIEN_DA.get(f[9] or "", "Sin dato"), "como_llega": base.COMO_LLEGA.get(f[10] or "", "Sin dato")} for f in filas]
    opciones = {"tipos": [{"valor": k, "texto": v} for k, v in APOYOS.items()],
                "fuentes": sorted({a["fuente"] for a in todos if not ciudad or a["ciudad"] == ciudad}),
                "periodos": sorted({a["fecha"][:7] for a in todos if a["fecha"]}, reverse=True)}
    q = q.strip().lower().lstrip("#")
    en_ciudad = [a for a in todos if (not ciudad or a["ciudad"] == ciudad)
                 and (not tipo or a["tipo"] == tipo) and (not fuente or a["fuente"] == fuente)
                 and (not periodo or (a["fecha"] or "").startswith(periodo))
                 and (not q or q == str(a["numero"]) or q in a["lugar"].lower())]
    conteos = {g: _privado(sum(1 for a in en_ciudad if a["estado"] == g)) for g in ESTADOS_APOYO}
    elegidos = [a for a in en_ciudad if not estado or a["estado"] == estado]
    cuantos = max(1, min(cuantos, 60))
    # NEG-07: si un filtro deja menos de 5 entregas, no se muestran una por una (buscar por número sí, es la propia)
    estrecho = tipo or fuente or periodo or (q and not q.isdigit())
    if estrecho and 0 < len(elegidos) < 5:
        return {"total": 0, "desde": 0, "conteos": conteos, "opciones": opciones, "apoyos": [], "pocos": "menos de 5",
                "actualizado_al": ahora(), "origen": "Registros de YANA",
                "nota": "Con esos filtros quedan menos de 5 entregas. Para proteger a las personas no se muestran una por una."}
    return {"total": len(elegidos), "desde": desde, "conteos": conteos, "opciones": opciones, "apoyos": elegidos[desde:desde + cuantos],
            "actualizado_al": ahora(), "origen": "Registros de YANA (entregas que reporta cada punto y confirmación de quien recibe)",
            "nota": "Sin nombres ni documentos. Cada fila es una entrega reportada por la entidad."}


@router.get("/publico/apoyos.csv")
def apoyos_publicos_csv(ciudad: str = "", estado: str = "", tipo: str = "", fuente: str = "", periodo: str = "",
                        con: sqlite3.Connection = Depends(obtener_conexion)) -> Response:
    """Las mismas entregas públicas en CSV (Ley 1712): qué, cuánto, cuándo, dónde, fuente y prueba. Sin datos personales."""
    salida = io.StringIO()
    campos = ["numero", "ciudad", "estado_texto", "que", "valor", "fecha", "lugar", "fuente", "quien_da", "como_llega", "prueba_texto"]
    writer = csv.DictWriter(salida, fieldnames=campos, extrasaction="ignore")
    writer.writeheader()
    desde = 0
    while True:  # mismas reglas que la consulta en pantalla, incluida la de grupos de menos de 5
        pagina = apoyos_publicos(ciudad=ciudad, estado=estado, tipo=tipo, fuente=fuente, periodo=periodo,
                                 desde=desde, cuantos=60, con=con)
        for fila in pagina["apoyos"]:
            writer.writerow(fila)
        desde += 60
        if desde >= pagina["total"]:
            break
    return Response(salida.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": "attachment; filename=apoyos_publicos.csv"})


WHATSAPP = "573197239643"  # línea de atención de YANA (se cambia con WHATSAPP_NUMERO en .env)


@router.get("/publico/config")
def config_publica() -> Dict[str, Any]:
    """Solo la clave del mapa: va al navegador, por eso se restringe por dominio en Google."""
    return {"google_maps_key": os.environ.get("GOOGLE_MAPS_KEY") or None,
            "whatsapp": os.environ.get("WHATSAPP_NUMERO") or WHATSAPP}


@router.get("/publico/demostracion")
def demostracion(con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    return _datos(con)


@router.get("/publico/graficos")
def graficos(con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    """Pestaña de gráficos para la ciudadanía. Solo totales; los grupos de menos de 5 entregas se ocultan."""
    from datetime import date, timedelta
    ciudades = []
    for ciudad in CIUDADES:
        destinado = con.execute("SELECT COALESCE(SUM(destinado), 0) FROM programa WHERE ciudad = ?", (ciudad,)).fetchone()[0]
        aprobado = con.execute("SELECT COALESCE(SUM(e.valor_aprobado), 0) FROM entrega e JOIN solicitud s ON s.id = e.solicitud_id "
                               "WHERE s.ciudad = ? AND e.estado != 'vencida'", (ciudad,)).fetchone()[0]
        entregado, confirmado = con.execute(
            "SELECT COALESCE(SUM(e.valor_reportado), 0), COALESCE(SUM(CASE WHEN v.grupo = 'confirmados' THEN e.valor_reportado END), 0) "
            "FROM semaforo_entrega v JOIN entrega e ON e.id = v.entrega_id WHERE v.ciudad = ?", (ciudad,)).fetchone()
        respuestas = {g: _privado(con.execute("SELECT COUNT(*) FROM semaforo_entrega WHERE ciudad = ? AND grupo = ?",
                                              (ciudad, g)).fetchone()[0]) for g in GRUPOS}
        ciudades.append({"ciudad": ciudad, "respuestas": respuestas,
                         "etapas": {"destinado": int(destinado), "aprobado": int(aprobado),
                                    "entregado": int(entregado), "confirmado": int(confirmado)}})
    semanas: Dict[str, List[int]] = {}
    for fecha, valor in con.execute("SELECT r.fecha, r.valor FROM retiro r WHERE r.resultado = 'retirado'"):
        d = date.fromisoformat(fecha[:10])
        lunes = (d - timedelta(days=d.weekday())).isoformat()
        semanas.setdefault(lunes, [0, 0])
        semanas[lunes][0] += 1
        semanas[lunes][1] += int(valor or 0)
    if semanas:  # semanas sin entregas también se muestran, en cero
        d, fin = date.fromisoformat(min(semanas)), date.fromisoformat(max(semanas))
        while d <= fin:
            semanas.setdefault(d.isoformat(), [0, 0])
            d += timedelta(days=7)
    por_semana = [{"semana": k, "entregas": _privado(n), "valor": v if n == 0 or n >= 5 else None}
                  for k, (n, v) in sorted(semanas.items())]
    por_tipo = []
    for tipo, texto in APOYOS.items():
        n, v = con.execute("SELECT COUNT(*), COALESCE(SUM(e.valor_reportado), 0) FROM semaforo_entrega x JOIN entrega e "
                           "ON e.id = x.entrega_id JOIN solicitud s ON s.id = e.solicitud_id WHERE s.tipo_apoyo = ?", (tipo,)).fetchone()
        por_tipo.append({"tipo": tipo, "texto": texto, "entregas": _privado(n), "valor": int(v) if n == 0 or n >= 5 else None})
    recibidos, con_respuesta = con.execute("SELECT COUNT(*), SUM(CASE WHEN estado != 'recibido' THEN 1 ELSE 0 END) "
                                           "FROM reporte_ciudadano").fetchone()
    reportes = {"recibidos": recibidos, "con_respuesta": con_respuesta or 0}
    return {"demostracion": True, "actualizado_al": ahora(), "ciudades": ciudades, "por_semana": por_semana, "por_tipo": por_tipo,
            "reportes": reportes,
            "nota": "Registros de prueba con personas inventadas. Grupos de menos de 5 entregas se ocultan."}


@router.get("/publico/demostracion.csv")
def demostracion_csv(con: sqlite3.Connection = Depends(obtener_conexion)) -> Response:
    data = _datos(con)
    salida = io.StringIO()
    campos = ["ciudad", "destinado", "retirado", "aprobado_sin_retirar", "reserva", "sin_asignar", "para_informales"] + ["semaforo_" + k for k in ("reportados",) + GRUPOS] + ["actualizado_al"]
    writer = csv.DictWriter(salida, fieldnames=campos)
    writer.writeheader()
    for ciudad in data["ciudades"]:
        row = {"ciudad": ciudad["ciudad"], "actualizado_al": data["actualizado_al"], "para_informales": ciudad["para_informales"]}
        row.update(ciudad["dinero"])
        row.update({"semaforo_" + k: v for k, v in ciudad["semaforo"].items()})
        writer.writerow(row)
    return Response(salida.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": "attachment; filename=demostracion.csv"})


class Reporte(BaseModel):
    ciudad: str
    tipo: str
    descripcion: str
    clave_idempotencia: Optional[str] = Field(default=None, max_length=100)

    @field_validator("tipo", "descripcion")
    @classmethod
    def requerido(cls, valor):
        if not valor.strip():
            raise ValueError("Este campo es obligatorio")
        return valor


@router.post("/publico/reportes")
def crear_reporte(reporte: Reporte, con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    if reporte.ciudad.lower() not in CIUDADES:
        raise seguridad.ErrorApp("ciudad_invalida", "Seleccione una ciudad disponible.")
    clave = (reporte.clave_idempotencia or "").strip() or None
    with transaccion(con):
        if clave:
            previo = con.execute("SELECT codigo_cifrado FROM reporte_ciudadano WHERE clave_idempotencia = ?",
                                 (seguridad.huella("reporte_envio", clave),)).fetchone()
            if previo and previo["codigo_cifrado"]:
                return {"codigo": seguridad.descifrar(previo["codigo_cifrado"]), "repetido": "si"}
        codigo = seguridad.nuevo_codigo_consulta("RP")
        con.execute("INSERT INTO reporte_ciudadano (codigo_hash,ciudad,tipo,descripcion,creado,clave_idempotencia,codigo_cifrado) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (seguridad.huella("reporte", codigo), reporte.ciudad.lower(), reporte.tipo[:80], reporte.descripcion[:2000], ahora(),
                     seguridad.huella("reporte_envio", clave) if clave else None, seguridad.cifrar(codigo) if clave else None))
    return {"codigo": codigo}


ESTADOS_REPORTE = {"recibido": "Recibido. Una persona lo va a revisar.",
                   "en_revision": "Una persona de la alcaldía lo está revisando.",
                   "atendido": "Lo revisaron y tomaron una acción.",
                   "cerrado": "Lo revisaron y lo cerraron."}


@router.get("/publico/reporte")
def estado_reporte(x_codigo: str = Header(default=""), con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    row = con.execute("SELECT estado, respuesta, actualizado FROM reporte_ciudadano WHERE codigo_hash=?",
                      (seguridad.huella("reporte", x_codigo),)).fetchone() if x_codigo else None
    if row is None:
        raise seguridad.ErrorApp("reporte_no_encontrado", "No encontramos ese reporte.", 404)
    return {"estado": row["estado"], "explicacion": ESTADOS_REPORTE.get(row["estado"], row["estado"]),
            "respuesta": row["respuesta"], "actualizado": row["actualizado"]}


@router.get("/gestor/reportes")
def reportes_gestor(con: sqlite3.Connection = Depends(obtener_conexion),
                    _: Dict[str, Any] = Depends(seguridad.requiere_rol("gestor"))) -> List[Dict[str, Any]]:
    """Solo personal autorizado (HU-08). El código del reporte nunca se guarda: solo su huella."""
    filas = con.execute("SELECT id, ciudad, tipo, descripcion, estado, creado, respuesta, actualizado FROM reporte_ciudadano "
                        "ORDER BY estado IN ('atendido','cerrado'), id DESC")
    return [dict(f) for f in filas]


class Revision(BaseModel):
    estado: str
    respuesta: Optional[str] = None


@router.post("/gestor/reportes/{reporte_id}")
def revisar_reporte(reporte_id: int, datos: Revision, con: sqlite3.Connection = Depends(obtener_conexion),
                    usuario: Dict[str, Any] = Depends(seguridad.requiere_rol("gestor"))) -> Dict[str, Any]:
    if datos.estado not in ESTADOS_REPORTE or datos.estado == "recibido":
        raise seguridad.ErrorApp("estado_invalido", "Elija en revisión, atendido o cerrado.", 422)
    respuesta = (datos.respuesta or "").strip()[:1000] or None
    if datos.estado in ("atendido", "cerrado") and not respuesta:
        raise seguridad.ErrorApp("falta_respuesta", "Explique qué se hizo. La persona lo verá con su código.", 422)
    with transaccion(con):
        if con.execute("SELECT 1 FROM reporte_ciudadano WHERE id=?", (reporte_id,)).fetchone() is None:
            raise seguridad.ErrorApp("reporte_no_encontrado", "No encontramos ese reporte.", 404)
        con.execute("UPDATE reporte_ciudadano SET estado=?, respuesta=COALESCE(?, respuesta), actualizado=? WHERE id=?",
                    (datos.estado, respuesta, ahora(), reporte_id))
        anotar(con, usuario["usuario"], "reporte_" + datos.estado, "reporte:%d" % reporte_id, respuesta)
    return dict(con.execute("SELECT id, ciudad, tipo, descripcion, estado, creado, respuesta, actualizado FROM reporte_ciudadano WHERE id=?", (reporte_id,)).fetchone())


@router.get("/publico/contratos")
def contratos_publicos(con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    from app import fuentes
    filas = fuentes.leer_copia(con)
    metadata = {}
    copia = fuentes.copia_vigente()
    if copia.exists():
        try:
            import json
            metadata = json.loads(copia.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
    fecha = metadata.get("actualizado_al") or con.execute("SELECT MAX(fecha_consulta) FROM contrato_publico").fetchone()[0]
    resumen = []
    for ciudad in CIUDADES:
        coincidencias = [f for f in filas if str(f.get("ciudad") or "").lower() == ciudad]
        resumen.append({"ciudad": ciudad, "contratos": len(coincidencias), "valor": sum(int(float(f.get("valor_del_contrato") or 0)) for f in coincidencias)})
    por_plataforma: Dict[str, int] = {}
    enlaces = fuentes.leer_enlaces()
    for f in filas:
        f["enlace_oficial"] = f.get("enlace_oficial") or fuentes.enlace_oficial(f.get("id_contrato"), enlaces)
        if not f.get("plataforma"):
            f["plataforma"] = "SECOP I" if str(f.get("id_contrato") or "").startswith("secop_i:") else "SECOP II"
        por_plataforma[f["plataforma"]] = por_plataforma.get(f["plataforma"], 0) + 1
    fuente = metadata.get("fuente") or fuentes.FUENTE
    return {"contratos": filas, "resumen": resumen, "fuente": fuente, "origen": "integrado" if fuente == fuentes.FUENTE_INTEGRADA else "croma" if "Croma" in fuente else "datos_gov",
            "por_plataforma": por_plataforma, "actualizado_al": fecha, "cifra_parcial": True,
            "integracion": metadata.get("informe")}
