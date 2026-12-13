def test_sin_demo_abierta_se_exige_clave(cliente):
    assert cliente.get("/api/demo").json() == {"abierta": False, "personajes": []}
    assert cliente.post("/api/sesion", json={"usuario": "gestor", "clave": ""}).status_code == 401


def test_demo_abierta_entra_sin_clave_y_genera_claves(monkeypatch, cliente):
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    assert cliente.get("/api/demo").json()["abierta"] is True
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


def test_rosa_y_carlos_listos_en_le_llego(monkeypatch, cliente, con, sesion):
    from app import importar
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    importar.cargar_ejemplos(con)
    importar.cargar_personajes(con)
    p = {x["nombre"]: x["codigo"] for x in cliente.get("/api/demo").json()["personajes"]}
    assert set(p) == {"Rosa", "Carlos"}
    for nombre in p:
        assert cliente.get("/api/mi-apoyo", headers={"X-Codigo": p[nombre]}).json()["preguntar_llegada"] is True
    rosa = cliente.post("/api/mi-apoyo/testimonio", headers={"X-Codigo": p["Rosa"]}, json={
        "canal": "boton", "recibio": "parcial", "valor_recibido": 500000, "le_cobraron": True, "valor_cobrado": 50000})
    carlos = cliente.post("/api/mi-apoyo/testimonio", headers={"X-Codigo": p["Carlos"]},
                          json={"canal": "boton", "recibio": "no"})
    assert rosa.json()["estado"] == carlos.json()["estado"] == "en_disputa"
    casos = {c["ciudad"]: c for c in cliente.get("/api/gestor/casos", headers=sesion("gestor")).json()
             if c["estado"] == "abierto" and c["valor_reportado"] == 1000000 and c["prueba_entrega"] in ("ninguna", "codigo")}
    assert casos["pereira"]["quien_prueba"] == "entidad"
    assert casos["cali"]["quien_prueba"] == "ambas" and casos["cali"]["recibo"] == "R-0031"
