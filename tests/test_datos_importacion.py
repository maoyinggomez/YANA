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
    fila = {"documento":"FIC-000001", "nombre":"Persona Uno", "telefono":"FIC-3000001", "ciudad":"cali", "tipo_negocio":"ropa", "tipo_apoyo":"capital", "fecha_corte":"2026-12-01", "fuente":"fuente.csv", "referencia":"fuente.csv:2"}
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
    assert cali["ultima_carga"]["errores"] == [{"fila": 13, "motivo": "Documento o celular con formato inválido"}]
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
