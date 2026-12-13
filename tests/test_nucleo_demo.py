def test_sin_demo_no_hay_cuentas_publicas(cliente):
    assert cliente.get("/api/demo").json() == {"abierta": False, "personajes": [], "cuentas": []}
    correo = "gestor@demo.yana.co"
    assert cliente.post("/api/sesion", json={"usuario": correo, "clave": ""}).status_code == 401
    r = cliente.post("/api/sesion", json={"usuario": " Gestor@Demo.Yana.co ", "clave": "g"})
    assert r.status_code == 200 and r.json()["reto"] and "token" not in r.json()  # falta el paso 2


def test_demo_muestra_cuentas_y_exige_contrasena(monkeypatch, cliente):
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    d = cliente.get("/api/demo").json()
    assert d["abierta"] is True and [c["rol"] for c in d["cuentas"]] == ["gestor", "operador", "tercero"]
    tercero = d["cuentas"][2]
    assert cliente.post("/api/sesion", json={"usuario": tercero["usuario"], "clave": ""}).status_code == 401
    r = cliente.post("/api/sesion", json={"usuario": tercero["usuario"], "clave": tercero["clave"]})
    sms = cliente.post("/api/sesion/sms", json={"reto": r.json()["reto"]}).json()
    import re
    r = cliente.post("/api/sesion/verificar", json={"reto": sms["reto"], "codigo": re.search(r"\d{6}", sms["sms_prueba"]).group()})
    assert r.status_code == 200 and r.json()["rol"] == "tercero" and r.json()["usuario"] == tercero["usuario"]
    assert cliente.post("/api/sesion", json={"usuario": "gestor", "clave": "g"}).status_code == 401


def test_demo_abierta_crea_claves_que_faltan(monkeypatch):
    import os
    from app import seguridad
    for n in ("HMAC_KEY", "CIFRADO_KEY", "CLAVE_GESTOR"):
        monkeypatch.delenv(n, raising=False)
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    monkeypatch.setattr(seguridad, "RAIZ", seguridad.RAIZ / "no-existe")
    seguridad.cargar_env()
    assert seguridad.descifrar(seguridad.cifrar("hola")) == "hola"
    assert os.environ["CLAVE_GESTOR"] == seguridad.CLAVE_DEMO


def test_rosa_y_carlos_listos_en_le_llego(monkeypatch, cliente, con, sesion):
    from app import importar
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    importar.cargar_ejemplos(con)
    importar.cargar_personajes(con)
    p = {x["nombre"]: x["codigo"] for x in cliente.get("/api/demo").json()["personajes"]}
    assert set(p) == {"Rosa", "Carlos"}
    for nombre in p:
        d = cliente.get("/api/mi-apoyo", headers={"X-Codigo": p[nombre]}).json()
        assert d["preguntar_llegada"] is True
        assert d["actualizado"] == max(x["fecha"] for x in d["pasaporte"])  # HU-02: cuándo se actualizó
    rosa = cliente.post("/api/mi-apoyo/testimonio", headers={"X-Codigo": p["Rosa"]}, json={
        "canal": "boton", "recibio": "parcial", "valor_recibido": 500000, "le_cobraron": True, "valor_cobrado": 50000})
    carlos = cliente.post("/api/mi-apoyo/testimonio", headers={"X-Codigo": p["Carlos"]},
                          json={"canal": "boton", "recibio": "no"})
    assert rosa.json()["estado"] == carlos.json()["estado"] == "en_disputa"
    casos = {c["ciudad"]: c for c in cliente.get("/api/gestor/casos", headers=sesion("gestor")).json()
             if c["estado"] == "abierto" and c["valor_reportado"] == 1000000 and c["prueba_entrega"] in ("ninguna", "codigo")}
    assert casos["pereira"]["quien_prueba"] == "entidad"
    assert casos["cali"]["quien_prueba"] == "ambas" and casos["cali"]["recibo"] == "R-0031"


def test_registro_estandar_guarda_tipo_de_documento(cliente, con):
    base = {"autoriza": True, "nombre": "  Luz   Marina  Pérez ", "documento": "FIC-000789", "telefono": "FIC-3000789",
            "ciudad": "cali", "barrio": "Centro", "tipo_negocio": "comidas", "perdida": "puesto",
            "tipo_apoyo": "insumos", "clave_idempotencia": "registro-estandar-1"}
    assert cliente.post("/api/solicitudes", json=dict(base, tipo_documento="XX")).status_code == 422
    r = cliente.post("/api/solicitudes", json=dict(base, tipo_documento="PPT"))
    assert r.status_code in (200, 201) and r.json()["codigo"].startswith("TC-")
    fila = con.execute("SELECT tipo_documento, nombre_ficticio FROM persona ORDER BY id DESC").fetchone()
    from app.seguridad import nombre_legible
    assert fila["tipo_documento"] == "PPT" and "Luz" not in fila["nombre_ficticio"]  # el nombre se guarda cifrado
    assert nombre_legible(fila["nombre_ficticio"]) == "Luz Marina Pérez"


def test_registro_acepta_formato_real_y_lo_protege(cliente, con):
    """Cédula y celular como en cualquier trámite. Números de prueba que no existen (empiezan en 000 / 300 000)."""
    base = {"autoriza": True, "nombre": "Ana Prueba", "ciudad": "cali", "barrio": "Centro", "tipo_negocio": "comidas",
            "perdida": "puesto", "tipo_apoyo": "insumos", "tipo_documento": "CC"}
    r = cliente.post("/api/solicitudes", json=dict(base, documento="0.000.123.456", telefono="+57 300 000 0001", clave_idempotencia="formato-real-1"))
    assert r.status_code == 201, r.text
    fila = con.execute("SELECT documento_hmac, telefono_cifrado, nombre_ficticio FROM persona ORDER BY id DESC").fetchone()
    texto = " ".join(str(x) for x in tuple(fila))
    assert "0000123456" not in texto and "3000000001" not in texto and "Ana" not in texto  # nada en claro
    from app.seguridad import descifrar, huella
    assert fila["documento_hmac"] == huella("documento", "0000123456") and descifrar(fila["telefono_cifrado"]) == "3000000001"
    malos = [dict(documento="12345", telefono="3000000002"), dict(documento="0000123457", telefono="2000000002"),
             dict(documento="00001234AB", telefono="3000000002"), dict(tipo_documento="TI", documento="000012345", telefono="3000000002")]
    for i, m in enumerate(malos):
        assert cliente.post("/api/solicitudes", json=dict(base, clave_idempotencia="formato-malo-%d" % i, **m)).status_code == 422, m
