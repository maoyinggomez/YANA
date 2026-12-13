import json
import pytest


@pytest.fixture(autouse=True)
def _sin_portal(monkeypatch):
    """Estas pruebas cubren el respaldo: la integración de datos abiertos «no responde»."""
    from app import datos_abiertos
    def caido(*a, **k):
        raise OSError("sin red")
    monkeypatch.setattr(datos_abiertos, "integrar", caido)

def test_consulta_descarga_y_guarda_solo_columnas_permitidas(monkeypatch, tmp_path, con):
    from app import fuentes
    respuesta = [{"id_contrato": "X", "nombre_entidad": "Entidad", "ciudad": "Cali", "fecha_de_firma": "2026-08-11",
                  "valor_del_contrato": "0", "estado_contrato": "Publicado", "objeto_del_contrato": "SISMO",
                  "documento_proveedor": "FIC-000999", "telefono": "FIC-3000999"}]
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "contratos.json")
    monkeypatch.setattr(fuentes, "descargar", lambda: respuesta)
    fuentes.actualizar_copia(con)
    row = con.execute("SELECT * FROM contrato_publico").fetchone()
    assert row["id_contrato"] == "X"
    assert "FIC-000999" not in str(dict(row))
    monkeypatch.setattr(fuentes, "descargar", lambda: (_ for _ in ()).throw(OSError("sin red")))
    assert fuentes.leer_copia(con)[0]["id_contrato"] == "X"
    assert con.execute("SELECT valor FROM contrato_publico").fetchone()[0] == 0


def test_descarga_usa_user_agent_generico(monkeypatch):
    from app import fuentes
    class Resp:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self): return b"[]"
    def abrir(req, timeout):
        assert req.get_header("User-agent") == "python-urllib"
        return Resp()
    monkeypatch.setattr(fuentes, "urlopen", abrir)
    assert fuentes.descargar() == []


def test_guardar_vacio_no_reemplaza_copia_ni_borra_la_tabla(monkeypatch, tmp_path, con):
    from app import fuentes
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "contratos.json")
    fila = {"id_contrato":"A", "valor_del_contrato":"10"}
    fuentes.guardar_contratos(con, [fila], fuente="fuente-a")
    copia = fuentes.COPIA.read_text(encoding="utf-8")
    fuentes.guardar_contratos(con, [], fuente="fuente-a")
    assert fuentes.COPIA.read_text(encoding="utf-8") == copia
    assert con.execute("SELECT COUNT(*) FROM contrato_publico WHERE fuente='fuente-a'").fetchone()[0] == 1
    fuentes.guardar_contratos(con, [fila], fuente="fuente-b")
    assert con.execute("SELECT COUNT(*) FROM contrato_publico").fetchone()[0] == 2


def test_valor_contractual_ausente_se_guarda_como_null(con):
    from app.fuentes import guardar_contratos
    guardar_contratos(con, [{"id_contrato":"sin-valor"}], fuente="fuente")
    assert con.execute("SELECT valor FROM contrato_publico WHERE id_contrato='sin-valor'").fetchone()[0] is None


def _croma_falso(monkeypatch, fuentes, filas_por_depto, visto=None):
    import json
    class Resp:
        def __init__(self, data): self.data = data
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self): return json.dumps({"data": {"results": self.data}}).encode()
    def abrir(req, timeout):
        cuerpo = json.loads(req.data.decode())
        if visto is not None:
            visto.append((req.full_url, req.get_header("Authorization"), cuerpo))
        return Resp(filas_por_depto.get(cuerpo["department"], []))
    monkeypatch.setattr(fuentes, "urlopen", abrir)


FILA_CROMA = {"id": "secop_ii:1", "entity": "Alcaldía", "entity_city": "Pereira", "sign_date": "2026-09-01",
              "value": 500, "status": "Celebrado", "object": "Apoyo sismo", "provider": "Persona X",
              "provider_document": "123"}


def test_croma_se_convierte_a_columnas_permitidas_y_usa_la_clave(monkeypatch):
    from app import fuentes
    visto = []
    _croma_falso(monkeypatch, fuentes, {"Risaralda": [FILA_CROMA, dict(FILA_CROMA, entity_city="Dosquebradas", id="x")]}, visto)
    filas = fuentes.descargar_croma("clave-de-prueba")
    assert [f["id_contrato"] for f in filas] == ["secop_ii:1"]  # solo las tres ciudades, sin repetidos
    assert filas[0]["valor_del_contrato"] == 500 and filas[0]["ciudad"] == "Pereira"
    assert "provider" not in filas[0] and "123" not in str(filas)
    assert visto[0][0] == "https://api.croma.run/co/secop/contracts-search/v1"
    assert visto[0][1] == "Bearer clave-de-prueba"
    assert visto[0][2]["from_date"] == "2026-08-10"


def test_actualizar_usa_croma_si_hay_clave(monkeypatch, tmp_path, con):
    from app import fuentes
    monkeypatch.setenv("CROMA_API_KEY", "k")
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "c.json")
    _croma_falso(monkeypatch, fuentes, {"Risaralda": [FILA_CROMA]})
    assert fuentes.actualizar_copia(con) == 1
    assert con.execute("SELECT fuente FROM contrato_publico").fetchone()[0] == fuentes.FUENTE_CROMA


def test_si_croma_falla_se_usa_datos_gov(monkeypatch, tmp_path, con):
    from app import fuentes
    monkeypatch.setenv("CROMA_API_KEY", "k")
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "c.json")
    def mal(*a): raise OSError("sin red")
    monkeypatch.setattr(fuentes, "descargar_croma", mal)
    monkeypatch.setattr(fuentes, "descargar", lambda: [{"id_contrato": "D", "valor_del_contrato": "5"}])
    assert fuentes.actualizar_copia(con) == 1
    assert con.execute("SELECT fuente FROM contrato_publico").fetchone()[0] == fuentes.FUENTE


def test_sin_clave_no_se_llama_a_croma(monkeypatch, tmp_path, con):
    from app import fuentes
    monkeypatch.delenv("CROMA_API_KEY", raising=False)
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "c.json")
    monkeypatch.setattr(fuentes, "descargar_croma", lambda k: (_ for _ in ()).throw(AssertionError("no debe llamarse")))
    monkeypatch.setattr(fuentes, "descargar", lambda: [{"id_contrato": "D"}])
    assert fuentes.actualizar_copia(con) == 1


def test_la_copia_incluye_el_contrato_de_vendedores_informales():
    from app import fuentes
    from app.base import RAIZ
    filas = json.loads((RAIZ / "datos" / "contratos_datos_gov.json").read_text(encoding="utf-8"))["contratos"]
    [fila] = [f for f in filas if f["id_contrato"].endswith("CO1.PCCNTR.9915421")]
    assert "vendedores informales" in fila["objeto_del_contrato"].lower()
    assert fila["conservar"] is True and fila["enlace_oficial"].startswith("https://community.secop.gov.co/")


def test_actualizar_no_borra_los_contratos_conservados(monkeypatch, tmp_path, con):
    from app import fuentes
    copia = tmp_path / "c.json"
    monkeypatch.setattr(fuentes, "COPIA", copia)
    fijo = {"id_contrato": "secop_ii:F", "ciudad": "Pereira", "fuente": fuentes.FUENTE, "conservar": True}
    copia.write_text(json.dumps({"contratos": [fijo, {"id_contrato": "viejo"}]}), encoding="utf-8")
    for _ in range(2):
        fuentes.guardar_contratos(con, [{"id_contrato": "secop_ii:N"}], fuente=fuentes.FUENTE_CROMA)
    filas = json.loads(copia.read_text(encoding="utf-8"))["contratos"]
    assert [f["id_contrato"] for f in filas] == ["secop_ii:N", "secop_ii:F"]
    assert filas[1]["fuente"] == fuentes.FUENTE
    assert con.execute("SELECT fuente FROM contrato_publico WHERE id_contrato='secop_ii:F'").fetchone()[0] == fuentes.FUENTE
    # si la descarga nueva ya lo trae, no se repite y sigue marcado
    fuentes.guardar_contratos(con, [{"id_contrato": "F"}])
    filas = json.loads(copia.read_text(encoding="utf-8"))["contratos"]
    assert [(f["id_contrato"], f["conservar"]) for f in filas] == [("F", True)]


def test_el_resumen_reconoce_plurales_y_no_deja_nombres():
    from app.fuentes import resumir_objeto, entidad_publica
    texto = "ENTREGA DE LAS AYUDAS ECONÓMICAS DESTINADAS A LOS VENDEDORES INFORMALES. Beneficiaria: FLOR DE MARÍA FICTICIA"
    resumen = resumir_objeto(texto)
    assert "vendedores informales" in resumen and "FLOR" not in resumen.upper()
    assert resumir_objeto(resumen) == resumen  # volver a resumir no cambia nada
    otro = resumir_objeto("mantenimiento")
    assert resumir_objeto(otro) == otro
    assert entidad_publica("JUAN PÉREZ FICTICIO") == "Entidad contratante"
    assert entidad_publica("MUNICIPIO DE PEREIRA") == "MUNICIPIO DE PEREIRA"
