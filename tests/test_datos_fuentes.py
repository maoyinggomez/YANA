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


def test_guardar_vacio_no_reemplaza_copia_y_reemplaza_filas_de_la_fuente(monkeypatch, tmp_path, con):
    from app import fuentes
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "contratos.json")
    fila = {"id_contrato":"A", "valor_del_contrato":"10"}
    fuentes.guardar_contratos(con, [fila], fuente="fuente-a")
    copia = fuentes.COPIA.read_text(encoding="utf-8")
    fuentes.guardar_contratos(con, [], fuente="fuente-a")
    assert fuentes.COPIA.read_text(encoding="utf-8") == copia
    assert con.execute("SELECT COUNT(*) FROM contrato_publico WHERE fuente='fuente-a'").fetchone()[0] == 0
    fuentes.guardar_contratos(con, [fila], fuente="fuente-b")
    assert con.execute("SELECT COUNT(*) FROM contrato_publico").fetchone()[0] == 1


def test_valor_contractual_ausente_se_guarda_como_null(con):
    from app.fuentes import guardar_contratos
    guardar_contratos(con, [{"id_contrato":"sin-valor"}], fuente="fuente")
    assert con.execute("SELECT valor FROM contrato_publico WHERE id_contrato='sin-valor'").fetchone()[0] is None
