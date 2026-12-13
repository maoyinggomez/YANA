"""Cuenta del comerciante: celular, contraseña y rostro. Personas ficticias."""
import pytest

from app import seguridad

ROSTRO = [0.1] * 128
OTRO = [-0.1] * 128
DATOS = {"nombre": "Luz Marina Ospina", "telefono": "300 000 1234", "clave": "Prueba-2026",
         "rostro": ROSTRO, "autoriza": True, "autoriza_rostro": True}


@pytest.fixture(autouse=True)
def sin_intentos():
    seguridad._intentos.clear()
    yield
    seguridad._intentos.clear()


def crear(cliente, **cambios):
    return cliente.post("/api/cuentas", json=dict(DATOS, **cambios))


def entrar(cliente, **cambios):
    datos = {k: DATOS[k] for k in ("telefono", "clave", "rostro")}
    return cliente.post("/api/cuentas/entrar", json=dict(datos, **cambios))


def test_crear_y_entrar(cliente):
    r = crear(cliente)
    assert r.status_code == 201 and r.json()["nombre"] == "Luz Marina Ospina"
    r = entrar(cliente, rostro=[0.11] * 128)  # la misma cara nunca da números idénticos
    assert r.status_code == 200
    yo = cliente.get("/api/cuentas/yo", headers={"Authorization": "Bearer " + r.json()["token"]})
    assert yo.json() == {"nombre": "Luz Marina Ospina"}


@pytest.mark.parametrize("cambio", [{"rostro": OTRO}, {"clave": "otra-clave-9"}, {"telefono": "3000009999"}])
def test_no_entra_y_no_dice_que_fallo(cliente, cambio):
    crear(cliente)
    r = entrar(cliente, **cambio)
    assert r.status_code == 401 and r.json()["error"]["codigo"] == "ingreso_invalido"


def test_limite_de_intentos(cliente):
    crear(cliente)
    for _ in range(seguridad.MAX_INTENTOS_INGRESO):
        entrar(cliente, clave="mala-clave-1")
    assert entrar(cliente).status_code == 429


@pytest.mark.parametrize("cambio", [{"autoriza": False}, {"autoriza_rostro": False}, {"clave": "corta"},
                                    {"rostro": [0.1] * 5}, {"telefono": "123"}])
def test_datos_que_se_rechazan(cliente, cambio):
    assert crear(cliente, **cambio).status_code == 422


def test_un_celular_una_cuenta(cliente):
    crear(cliente)
    assert crear(cliente, telefono="3000001234").status_code == 409


def test_nada_queda_en_claro(cliente, con):
    crear(cliente)
    fila = " ".join(str(v) for v in con.execute("SELECT * FROM cuenta").fetchone())
    for secreto in ("Luz Marina", "3000001234", "Prueba-2026", "0.1, 0.1"):
        assert secreto not in fila


def test_borrar_la_cuenta_borra_el_rostro(cliente, con):
    token = crear(cliente).json()["token"]
    encabezado = {"Authorization": "Bearer " + token}
    assert cliente.delete("/api/cuentas/yo", headers=encabezado).status_code == 200
    assert con.execute("SELECT COUNT(*) FROM cuenta").fetchone()[0] == 0
    assert cliente.get("/api/cuentas/yo", headers=encabezado).status_code == 401


def test_la_sesion_de_comerciante_no_sirve_de_funcionario(cliente):
    token = crear(cliente).json()["token"]
    r = cliente.get("/api/gestor/programas", headers={"Authorization": "Bearer " + token})
    assert r.status_code == 401


def test_en_demostracion_solo_celulares_ficticios(cliente, monkeypatch):
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    assert crear(cliente, telefono="3101234567").status_code == 422


def test_el_rostro_es_opcional(cliente):
    """Ley 1581: nadie está obligado a dar un dato sensible. Sin rostro se entra con celular y contraseña."""
    r = crear(cliente, rostro=None, autoriza_rostro=False)
    assert r.status_code == 201
    assert entrar(cliente, rostro=None).status_code == 200


def test_si_guardo_rostro_lo_pide_al_entrar(cliente):
    crear(cliente)
    assert entrar(cliente, rostro=None).status_code == 401


def test_en_demostracion_no_se_guardan_caras_reales(cliente, monkeypatch):
    monkeypatch.setenv("DEMO_ABIERTA", "1")
    assert crear(cliente).status_code == 422  # un rostro cualquiera, como el de una cámara
    prueba = cliente.get("/api/cuentas/rostro-prueba", params={"telefono": "300 000 1234"}).json()["rostro"]
    assert crear(cliente, rostro=prueba).status_code == 201
    assert entrar(cliente, rostro=prueba).status_code == 200
    assert cliente.get("/api/cuentas/rostro-prueba", params={"telefono": "3101234567"}).status_code == 404


def test_rostro_de_prueba_no_existe_fuera_de_la_demostracion(cliente, monkeypatch):
    monkeypatch.delenv("DEMO_ABIERTA", raising=False)
    assert cliente.get("/api/cuentas/rostro-prueba", params={"telefono": "3000001234"}).status_code == 404


def test_recuperar_la_clave_con_el_rostro(cliente):
    crear(cliente)
    r = cliente.post("/api/cuentas/recuperar", json={"telefono": "3000001234", "rostro": [0.11] * 128, "clave_nueva": "Nueva-2026"})
    assert r.status_code == 200 and r.json()["nombre"] == "Luz Marina Ospina"
    assert entrar(cliente, clave="Nueva-2026").status_code == 200
    assert entrar(cliente).status_code == 401  # la vieja ya no sirve


@pytest.mark.parametrize("cambio", [{"rostro": OTRO}, {"telefono": "3000009999"}])
def test_recuperar_no_deja_con_otro_rostro_ni_otro_celular(cliente, cambio):
    crear(cliente)
    datos = dict({"telefono": "3000001234", "rostro": ROSTRO, "clave_nueva": "Nueva-2026"}, **cambio)
    assert cliente.post("/api/cuentas/recuperar", json=datos).status_code == 401
    assert entrar(cliente).status_code == 200  # la clave sigue igual


def test_sin_rostro_guardado_no_se_recupera_con_rostro(cliente):
    crear(cliente, rostro=None, autoriza_rostro=False)
    r = cliente.post("/api/cuentas/recuperar", json={"telefono": "3000001234", "rostro": ROSTRO, "clave_nueva": "Nueva-2026"})
    assert r.status_code == 401


def test_mis_solicitudes_guarda_el_codigo_en_la_cuenta(cliente):
    """Quien tiene cuenta ve sus solicitudes y sus códigos sin tener que recordarlos."""
    r = cliente.post("/api/cuentas", json={"nombre": "Persona Prueba", "telefono": "3000005551", "clave": "Prueba-2026", "autoriza": True})
    token = r.json()["token"]
    cab = {"Authorization": "Bearer " + token}
    assert cliente.get("/api/cuentas/solicitudes", headers=cab).json() == []
    assert cliente.post("/api/cuentas/solicitudes", headers=cab, json={"codigo": "TC-AAAA-BBBB"}).status_code == 404
    assert cliente.get("/api/cuentas/solicitudes").status_code == 401
    nueva = cliente.post("/api/solicitudes", json={"autoriza": True, "nombre": "Persona Prueba", "documento": "FIC-000551",
        "telefono": "FIC-3000551", "ciudad": "cali", "barrio": "Centro", "tipo_negocio": "comidas", "perdida": "puesto",
        "tipo_apoyo": "insumos", "clave_idempotencia": "mis-sol-1"})
    assert nueva.status_code == 201, nueva.text
    codigo = nueva.json()["codigo"]
    assert cliente.post("/api/cuentas/solicitudes", headers=cab, json={"codigo": codigo}).status_code == 200
    assert cliente.post("/api/cuentas/solicitudes", headers=cab, json={"codigo": codigo}).status_code == 200  # repetir no duplica
    mias = cliente.get("/api/cuentas/solicitudes", headers=cab).json()
    assert [m["codigo"] for m in mias] == [codigo] and mias[0]["tipo_apoyo"] == "insumos"
    assert cliente.delete("/api/cuentas/yo", headers=cab).status_code == 200
