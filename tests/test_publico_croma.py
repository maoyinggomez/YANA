import json


def test_indicadores_leen_la_copia_sin_datos_de_personas(cliente):
    r = cliente.get("/api/publico/indicadores")
    assert r.status_code == 200
    d = r.json()
    assert [c["ciudad"] for c in d["ciudades"]] == ["cali", "pereira", "manizales"]
    for c in d["ciudades"]:
        assert 0 < c["trabajo_informal"]["valor"] < 100
        assert c["desempleo"]["ultimo"]["valor"] > 0
        assert "DANE" in c["trabajo_informal"]["fuente"] and "DANE" in c["desempleo"]["fuente"]
    assert d["contrato_pereira"]["value"] == 0
    serial = json.dumps(d).lower()
    for prohibido in ("legal_rep", "document", "domicile", "gender"):
        assert prohibido not in serial


def test_sin_copia_avisa_sin_romper(cliente, monkeypatch, tmp_path):
    from app import croma
    monkeypatch.setattr(croma, "COPIA", tmp_path / "no_existe.json")
    r = cliente.get("/api/publico/indicadores")
    assert r.status_code == 404 and r.json()["error"]["codigo"] == "sin_copia"


def test_contrato_guarda_solo_campos_permitidos(monkeypatch):
    from app import croma
    falso = {"found": True, "as_of": "x", "contract": {
        "contract_id": "C1", "value": 0, "legal_rep_name": "PERSONA", "legal_rep_domicile": "Calle 1"}}
    monkeypatch.setattr(croma, "_pedir", lambda ruta, cuerpo: falso)
    c = croma._contrato()
    assert c["contract_id"] == "C1" and "legal_rep_name" not in c and "PERSONA" not in json.dumps(c)
