"""Rutas públicas con agregados, copia de contratos y reportes anónimos."""
import csv
import io
import os
import sqlite3
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, Header
from fastapi.responses import Response
from pydantic import BaseModel, field_validator

from app import seguridad
from app.base import CIUDADES, ahora, obtener_conexion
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
        ciudades.append({"ciudad": ciudad, "dinero": dinero, "para_informales": int(programas[5]), "semaforo": semaforo})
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
                           "fuentes": ["Archivo de Cali", "Archivo de Pereira", "Archivo de Manizales", "Registro por chat"]},
        "apoyos": {"reportados": _privado(e[0]), "consultables": _privado(e[1] or 0),
                   "confirmados_por_quien_recibe": _privado(e[2] or 0)},
    }


ESTADOS_APOYO = {"confirmados": "Confirmó que le llegó", "pendientes": "Falta que la persona confirme",
                 "en_disputa": "Las versiones no coinciden", "resueltos": "Revisado por un tercero"}
PRUEBAS = {"codigo": "Código de la persona", "firma_testigo": "Firma con testigo", "ninguna": "Sin prueba"}
APOYOS = {"capital_semilla": "Capital semilla", "insumos": "Mercancía", "arriendo": "Arriendo"}


@router.get("/publico/apoyos")
def apoyos_publicos(ciudad: str = "", estado: str = "", q: str = "", desde: int = 0, cuantos: int = 24,
                    con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    """Cada apoyo entregado: qué, cuánto, cuándo, dónde y con qué prueba. Sin nombre, documento, barrio ni negocio."""
    filas = con.execute(
        "SELECT v.entrega_id, v.ciudad, v.grupo, s.tipo_apoyo, e.valor_reportado, r.fecha, r.lugar, r.prueba "
        "FROM semaforo_entrega v JOIN entrega e ON e.id = v.entrega_id JOIN solicitud s ON s.id = e.solicitud_id "
        "LEFT JOIN retiro r ON r.entrega_id = e.id AND r.resultado = 'retirado' ORDER BY r.fecha DESC, v.entrega_id DESC").fetchall()
    todos = [{"numero": f[0], "ciudad": f[1], "estado": f[2], "estado_texto": ESTADOS_APOYO[f[2]],
              "que": APOYOS.get(f[3], "Otro apoyo"), "valor": f[4], "fecha": f[5], "lugar": f[6] or "Sin dato",
              "prueba": f[7] or "ninguna", "prueba_texto": PRUEBAS.get(f[7] or "ninguna")} for f in filas]
    q = q.strip().lower().lstrip("#")
    en_ciudad = [a for a in todos if (not ciudad or a["ciudad"] == ciudad)
                 and (not q or q == str(a["numero"]) or q in a["lugar"].lower())]
    conteos = {g: _privado(sum(1 for a in en_ciudad if a["estado"] == g)) for g in ESTADOS_APOYO}
    elegidos = [a for a in en_ciudad if not estado or a["estado"] == estado]
    cuantos = max(1, min(cuantos, 60))
    return {"total": len(elegidos), "desde": desde, "conteos": conteos, "apoyos": elegidos[desde:desde + cuantos],
            "nota": "Sin nombres ni documentos. Cada fila es una entrega reportada por la entidad."}


@router.get("/publico/config")
def config_publica() -> Dict[str, Any]:
    """Solo la clave del mapa: va al navegador, por eso se restringe por dominio en Google."""
    return {"google_maps_key": os.environ.get("GOOGLE_MAPS_KEY") or None}


@router.get("/publico/demostracion")
def demostracion(con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, Any]:
    return _datos(con)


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
    codigo = seguridad.nuevo_codigo_consulta("RP")
    con.execute("INSERT INTO reporte_ciudadano (codigo_hash,ciudad,tipo,descripcion,creado) VALUES (?,?,?,?,?)",
                (seguridad.huella("reporte", codigo), reporte.ciudad.lower(), reporte.tipo[:80], reporte.descripcion[:2000], ahora()))
    return {"codigo": codigo}


@router.get("/publico/reporte")
def estado_reporte(x_codigo: str = Header(default=""), con: sqlite3.Connection = Depends(obtener_conexion)) -> Dict[str, str]:
    row = con.execute("SELECT estado FROM reporte_ciudadano WHERE codigo_hash=?", (seguridad.huella("reporte", x_codigo),)).fetchone() if x_codigo else None
    if row is None:
        raise seguridad.ErrorApp("reporte_no_encontrado", "No encontramos ese reporte.", 404)
    return {"estado": row["estado"]}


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
