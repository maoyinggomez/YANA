def test_sin_demo_abierta_se_exige_clave(cliente):
    assert cliente.get("/api/demo").json() == {"abierta": False}
    assert cliente.post("/api/sesion", json={"usuario": "gestor", "clave": ""}).status_code == 401


def test_demo_abierta_entra_sin_clave_y_genera_claves(monkeypatch, cliente):
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    assert cliente.get("/api/demo").json() == {"abierta": True}
    r = cliente.post("/api/sesion", json={"usuario": "tercero", "clave": ""})
    assert r.status_code == 200 and r.json()["rol"] == "tercero"
    assert cliente.post("/api/sesion", json={"usuario": "otro", "clave": ""}).status_code == 401
    assert cliente.post("/api/sesion", json={"usuario": "gestor", "clave": "mala"}).status_code == 401


def test_demo_abierta_crea_claves_que_faltan(monkeypatch):
    import os
    from app import seguridad
    for n in ("HMAC_KEY", "CIFRADO_KEY", "CLAVE_GESTOR"):
        monkeypatch.delenv(n, raising=False)
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    monkeypatch.setattr(seguridad, "RAIZ", seguridad.RAIZ / "no-existe")
    seguridad.cargar_env()
    assert seguridad.descifrar(seguridad.cifrar("hola")) == "hola"
    assert os.environ["CLAVE_GESTOR"]
