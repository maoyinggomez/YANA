import json
import io
from pathlib import Path
from fastapi import UploadFile

from app.importar import cargar_archivo


def test_tres_archivos_normalizan_y_reportan_filas_rotas():
    raiz = Path(__file__).resolve().parents[1] / "datos"
    total = 0
    errores = []
    fuentes = set()
    for nombre in ("cali.csv", "pereira.csv", "manizales.json"):
        filas, fallas = cargar_archivo(str(raiz / nombre))
        total += len(filas)
        errores.extend(fallas)
        fuentes.update(f["fuente"] for f in filas)
    assert total >= 6
    assert len(fuentes) == 3
    assert errores
    assert all({"documento", "nombre", "telefono", "ciudad", "tipo_negocio", "tipo_apoyo", "fuente", "fecha_corte"} <= set(f) for f in filas)


def test_respuestas_correctas_de_muestra_existen():
    ruta = Path(__file__).resolve().parents[1] / "datos" / "respuestas.json"
    respuestas = json.loads(ruta.read_text(encoding="utf-8"))
    assert respuestas["duplicados_documento"]
    assert respuestas["filas_danadas"]


def test_formato_fic_validado_y_fila_json_no_objeto_es_error(tmp_path):
    ruta = tmp_path / "errores.json"
    ruta.write_text(json.dumps([[], {"documento": "FIC-123", "telefono": "FIC-3000001"}]), encoding="utf-8")
    filas, errores = cargar_archivo(str(ruta))
    assert filas == []
    assert len(errores) == 2


def test_importar_mismo_archivo_dos_veces_no_crea_personas_ni_cuenta_repetidas(con):
    from app.importar import importar_filas
    fila = {"documento":"FIC-000001", "nombre":"Persona Uno", "telefono":"FIC-3000001", "ciudad":"cali", "tipo_negocio":"ropa", "tipo_apoyo":"capital", "fecha_corte":"2026-12-01", "fuente":"fuente.csv", "fila":"2"}
    assert importar_filas(con, [fila]) == 1
    antes = con.execute("SELECT COUNT(*) FROM persona").fetchone()[0]
    assert importar_filas(con, [fila]) == 0
    assert con.execute("SELECT COUNT(*) FROM persona").fetchone()[0] == antes


def test_carga_fuente_requiere_gestor_y_no_escribe_archivo(cliente, sesion, tmp_path, monkeypatch):
    from app import importar
    monkeypatch.setattr(importar, "RAIZ", tmp_path)
    contenido = b"documento,nombre,telefono,ciudad,actividad,ayuda,fecha\nFIC-000001,Persona Uno,FIC-3000001,cali,ropa,capital,2026-12-01\n"
    sin = cliente.post("/api/gestor/fuentes", files={"archivo": ("cali.csv", contenido)})
    operador = cliente.post("/api/gestor/fuentes", headers=sesion("operador"), files={"archivo": ("cali.csv", contenido)})
    assert sin.status_code == 401 and operador.status_code == 403
    ok = cliente.post("/api/gestor/fuentes", headers=sesion("gestor"), files={"archivo": ("carga.csv", contenido)})
    assert ok.status_code == 200
    assert not (tmp_path / "datos" / "carga.csv").exists()


def test_carga_fuente_rechaza_extension_y_limite(cliente, sesion, tmp_path, monkeypatch):
    from app import importar
    monkeypatch.setattr(importar, "RAIZ", tmp_path)
    headers = sesion("gestor")
    assert cliente.post("/api/gestor/fuentes", headers=headers, files={"archivo": ("carga.txt", b"x")}).status_code == 400
    assert cliente.post("/api/gestor/fuentes", headers=headers, files={"archivo": ("carga.csv", b"x" * (1024 * 1024 + 1))}).status_code == 400


def test_vista_consolidada_muestra_fuente_corte_y_filas_con_problemas(cliente, sesion, con):
    """RF-29 y HU-03: por fuente y ciudad, con fecha de corte, filas rechazadas y repetidos."""
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    assert cliente.get("/api/gestor/consolidado", headers=sesion("operador")).status_code == 403
    r = cliente.get("/api/gestor/consolidado", headers=sesion("gestor")).json()
    cali = next(f for f in r["fuentes"] if f["fuente"] == "cali.csv")
    assert cali["ciudad"] == "cali" and cali["corte_hasta"] and cali["registros"] > 0
    assert cali["ultima_carga"]["errores"] == [{"fila": 13, "motivo": "Documento o celular con formato inválido"},
                                               {"fila": 14, "motivo": "Registro repetido en el archivo (también en la fila 12)"}]
    assert any(f["repetidos_en_otras_fuentes"] for f in r["fuentes"] if f["repetidos_en_otras_fuentes"] is not None)
    assert any(f["fuente"].startswith("Registro por chat") for f in r["fuentes"])
    texto = str(r)
    assert "FIC-" not in texto and "nombre" not in texto


def test_importa_formato_real_y_rechaza_numeros_raros(tmp_path):
    ruta = tmp_path / "real.csv"
    ruta.write_text("documento,nombre,telefono,ciudad,actividad,ayuda,fecha\n"
                    "0000123456,Persona Uno,+57 300 000 0001,cali,ropa,capital,2026-12-01\n"
                    "12.3,Persona Dos,3000000002,cali,ropa,capital,2026-12-01\n", encoding="utf-8")
    filas, errores = cargar_archivo(str(ruta))
    assert [f["telefono"] for f in filas] == ["3000000001"] and filas[0]["documento"] == "0000123456"
    assert errores and errores[0]["fila"] == 3


CSV = ("id,documento,nombre,telefono,ciudad,actividad,ayuda,fecha\n"
       "A-1,FIC-000901,Persona Uno,FIC-3000901,cali,ropa,capital,2026-12-01\n"
       "A-2,FIC-000902,Persona Dos,FIC-3000902,cali,comidas,capital,2026-12-01\n")


def _subir(cliente, headers, nombre, contenido, confirmar=True, autoriza="Convenio 045-2026"):
    return cliente.post("/api/gestor/fuentes", headers=headers, files={"archivo": (nombre, contenido.encode())},
                        data={"confirmar": "true" if confirmar else "false", "autoriza_referencia": autoriza})


def test_carga_con_vista_previa_autorizacion_versiones_y_sin_duplicar(cliente, sesion, con):
    """Recomendaciones de calidad: vista previa sin escribir, autorización registrada, reenvío idéntico
    sin duplicar, corrección como nueva versión y mismo ID desde otro archivo."""
    g = sesion("gestor")
    antes = con.execute("SELECT COUNT(*) FROM persona").fetchone()[0]
    previa = _subir(cliente, g, "cali_dic.csv", CSV, confirmar=False).json()
    assert previa["vista_previa"] and previa["nuevas"] == 2
    assert con.execute("SELECT COUNT(*) FROM persona").fetchone()[0] == antes  # no escribió nada
    assert _subir(cliente, g, "cali_dic.csv", CSV, autoriza="").status_code == 422  # sin autorización no se confirma
    r = _subir(cliente, g, "cali_dic.csv", CSV).json()
    assert r["nuevas"] == 2 and not r["vista_previa"]
    carga = con.execute("SELECT autoriza_referencia, proposito, por FROM carga_fuente ORDER BY id DESC LIMIT 1").fetchone()
    assert carga["autoriza_referencia"] == "Convenio 045-2026" and carga["proposito"] and carga["por"]
    nombres = [f[0] for f in con.execute("SELECT nombre_ficticio FROM persona ORDER BY id DESC LIMIT 2")]
    assert all(n.startswith("gAAAA") for n in nombres)  # cifrados
    assert con.execute("SELECT COUNT(*) FROM persona WHERE autorizacion_fecha = '2026-12-01'").fetchone()[0] == 0
    # Reenvío idéntico: sin cambios
    otra = _subir(cliente, g, "cali_dic.csv", CSV).json()
    assert otra["nuevas"] == 0 and otra["sin_cambios"] == 2
    # Corrección desde otro archivo con el mismo ID: nueva versión, no persona nueva
    corregido = CSV.replace("Persona Dos,FIC-3000902,cali,comidas", "Persona Dos,FIC-3000903,cali,bebidas")
    total = con.execute("SELECT COUNT(*) FROM persona").fetchone()[0]
    c = _subir(cliente, g, "cali_correccion.csv", corregido).json()
    assert c["corregidas"] == 1 and c["sin_cambios"] == 1 and c["nuevas"] == 0
    assert con.execute("SELECT COUNT(*) FROM persona").fetchone()[0] == total
    reg = con.execute("SELECT id, version, tipo_negocio, fuente FROM registro_fuente WHERE referencia = 'cali:id:A-2'").fetchone()
    assert reg["version"] == 2 and reg["tipo_negocio"] == "bebidas" and reg["fuente"] == "cali_correccion.csv"
    cambios = json.loads(con.execute("SELECT cambios FROM registro_version WHERE registro_id = ? AND version = 2", (reg["id"],)).fetchone()[0])
    assert set(cambios) == {"tipo_negocio", "celular"}
    assert con.execute("SELECT COUNT(*) FROM bitacora WHERE accion = 'fuente_cargada'").fetchone()[0] == 3


def test_carga_valida_antes_de_escribir_y_no_expone_datos(cliente, sesion, con):
    g = sesion("gestor")
    vacio = _subir(cliente, g, "x.json", json.dumps({"otra_cosa": []})).json()
    assert vacio["errores"] and "lista" in vacio["errores"][0]["motivo"] and vacio["filas"] == 0
    malo = ("documento,nombre,telefono,ciudad,actividad,ayuda,fecha\n"
            "FIC-000911,Nombre Secreto,FIC-3000911,cali,ropa,capital,01/12/2026\n"
            "FIC-000912,Otro Secreto,FIC-3000912,bogota,ropa,capital,2026-12-01\n")
    r = _subir(cliente, g, "malo.csv", malo).json()
    assert r["filas"] == 0 and {e["fila"] for e in r["errores"]} == {2, 3}
    assert "Secreto" not in json.dumps(r) and "FIC-0009" not in json.dumps(r)


def test_en_demostracion_el_servidor_rechaza_datos_reales(cliente, sesion, monkeypatch):
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    g = sesion("gestor")
    real = ("documento,nombre,telefono,ciudad,actividad,ayuda,fecha\n"
            "1088123456,Persona Real,3104567890,cali,ropa,capital,2026-12-01\n"
            "0000123456,Persona Prueba,3000000001,cali,ropa,capital,2026-12-01\n")
    r = _subir(cliente, g, "real.csv", real).json()
    assert r["filas"] == 1 and r["errores"] == [{"fila": 2, "motivo": "En la demostración solo se aceptan datos ficticios"}]
    base = {"autoriza": True, "nombre": "Real", "ciudad": "cali", "tipo_negocio": "ropa", "tipo_apoyo": "insumos"}
    no = cliente.post("/api/solicitudes", json=dict(base, documento="1088123456", telefono="3104567890", clave_idempotencia="real-demo-1"))
    assert no.status_code == 422 and "ficticios" in no.json()["error"]["mensaje"]
    si = cliente.post("/api/solicitudes", json=dict(base, documento="0000765432", telefono="3000007654", clave_idempotencia="real-demo-2"))
    assert si.status_code == 201
