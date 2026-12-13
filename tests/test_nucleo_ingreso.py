import re
import time

import pytest

from app import ingreso

TEL = "FIC-3000001"


def sms(r):
    assert r.status_code == 200, r.text
    return {"reto": r.json()["reto"], "codigo": re.search(r"\d{6}", r.json()["sms_prueba"]).group()}


def otro(codigo):
    return "%06d" % ((int(codigo) + 1) % 1000000)


@pytest.fixture
def post(cliente):
    return lambda ruta, **d: cliente.post("/api" + ruta, json=d)


def registrar(post, clave="2580", telefono=TEL, n=1, **cambios):
    s = sms(post("/ingreso/registro", telefono=telefono))
    d = dict(autoriza=True, nombre="Rosa", documento="FIC-00012%d" % n, telefono=telefono, ciudad="pereira",
             tipo_negocio="comidas", tipo_apoyo="capital_semilla", clave_idempotencia="registro-%d" % n,
             clave=clave, reto=s["reto"], codigo_sms=s["codigo"])
    d.update(cambios)
    return post("/solicitudes", **d)


def test_codigo_oficial_de_la_app():  # vectores de la RFC 6238
    secreto = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert ingreso.codigo_app(secreto, 59 // 30) == "287082"
    assert ingreso.codigo_app(secreto, 1111111109 // 30) == "081804"


def test_comerciante_necesita_los_dos_pasos(cliente, post):
    r = registrar(post).json()
    assert cliente.get("/api/mi-apoyo", headers={"Authorization": "Bearer " + r["token"]}).status_code == 200
    # El código TC solo ya no abre una cuenta con clave
    assert cliente.get("/api/mi-apoyo", headers={"X-Codigo": r["codigo"]}).json()["error"]["codigo"] == "pide_ingreso"
    paso1 = post("/ingreso", telefono=TEL, clave="2580")
    assert "token" not in paso1.json()
    s = sms(paso1)
    assert post("/ingreso/verificar", reto=s["reto"], codigo=otro(s["codigo"])).status_code == 422
    token = post("/ingreso/verificar", **s).json()["token"]
    persona = {"Authorization": "Bearer " + token}
    assert cliente.get("/api/mi-apoyo", headers=persona).status_code == 200
    assert cliente.get("/api/gestor/solicitudes", headers=persona).status_code == 403
    assert post("/ingreso/verificar", **s).status_code == 410  # un solo uso


def test_no_dice_si_el_celular_existe(post):
    registrar(post)
    a, b = post("/ingreso", telefono=TEL, clave="9999"), post("/ingreso", telefono="FIC-9999999", clave="9999")
    assert a.status_code == b.status_code == 401 and a.json() == b.json()


def test_se_bloquea_a_los_cinco_fallos(post, con):
    registrar(post)
    for _ in range(5):
        assert post("/ingreso", telefono=TEL, clave="9999").status_code == 401
    assert post("/ingreso", telefono=TEL, clave="2580").status_code == 429
    con.execute("UPDATE intento_ingreso SET bloqueado_hasta = ?", (time.time() - 1,))
    assert post("/ingreso", telefono=TEL, clave="2580").status_code == 200


def test_pedir_mas_codigos_no_da_mas_intentos(post):
    registrar(post)
    estados = []
    for _ in range(6):
        r = post("/ingreso", telefono=TEL, clave="2580")
        estados.append(r.status_code)
        if r.status_code == 200:
            s = sms(r)
            assert post("/ingreso/verificar", reto=s["reto"], codigo=otro(s["codigo"])).status_code == 422
    assert estados == [200] * 5 + [429]


def test_codigo_vencido_y_reenviado(post, con):
    registrar(post)
    viejo = sms(post("/ingreso", telefono=TEL, clave="2580"))
    nuevo = sms(post("/ingreso/reenviar", reto=viejo["reto"]))
    if nuevo["codigo"] != viejo["codigo"]:
        assert post("/ingreso/verificar", **viejo).status_code == 422
    con.execute("UPDATE reto SET vence = ?", (time.time() - 1,))
    assert post("/ingreso/verificar", **nuevo).status_code == 410


def test_registro_exige_celular_propio(post, con):
    assert registrar(post, clave="1234").json()["error"]["codigo"] == "clave_facil"
    assert registrar(post, clave="1111").json()["error"]["codigo"] == "clave_facil"
    assert registrar(post, reto=None).status_code == 410
    ajeno = sms(post("/ingreso/registro", telefono="FIC-7777777"))
    assert registrar(post, reto=ajeno["reto"], codigo_sms=ajeno["codigo"]).status_code == 410
    assert con.execute("SELECT COUNT(*) FROM solicitud").fetchone()[0] == 0
    assert registrar(post).status_code == 201
    assert registrar(post, n=2).json()["error"]["codigo"] == "cuenta_existe"
    repetida = registrar(post)  # reenvío: misma solicitud, sin regalar una sesión
    assert repetida.status_code == 201 and repetida.json()["token"] is None


def test_olvide_mi_clave(post, con):
    registrar(post)
    assert post("/ingreso/olvido", telefono=TEL, documento="FIC-999999").status_code == 401
    s = sms(post("/ingreso/olvido", telefono=TEL, documento="FIC-000121"))
    assert post("/ingreso/verificar", **s).status_code == 410  # no sirve para entrar sin cambiarla
    assert post("/ingreso/clave", clave="7391", **s).status_code == 200
    assert post("/ingreso", telefono=TEL, clave="2580").status_code == 401
    assert post("/ingreso", telefono=TEL, clave="7391").status_code == 200
    assert "7391" not in str([tuple(f) for f in con.execute("SELECT * FROM cuenta")])


def entrar(post, rol="gestor"):
    from app.seguridad import CUENTA
    return post("/sesion", usuario=CUENTA[rol], clave=rol[0]).json()


def test_funcionario_conecta_la_app(post, con):
    p = entrar(post)
    assert p["metodos"] == ["sms", "app"] and "token" not in p
    secreto = post("/sesion/app", reto=p["reto"]).json()["secreto"]
    codigo = ingreso.codigo_app(secreto, int(time.time()) // 30)
    assert post("/sesion/verificar", reto=p["reto"], codigo=codigo).json()["rol"] == "gestor"
    p = entrar(post)
    assert p["metodos"] == ["app"] and p["app_conectada"]
    assert post("/sesion/sms", reto=p["reto"]).status_code == 409  # el SMS ya no es un atajo
    assert post("/ingreso/reenviar", reto=p["reto"]).status_code == 409
    assert post("/sesion/app", reto=p["reto"]).status_code == 409
    assert post("/sesion/verificar", reto=p["reto"], codigo=codigo).status_code == 422  # repetido
    siguiente = ingreso.codigo_app(secreto, int(time.time()) // 30 + 1)
    assert post("/sesion/verificar", reto=p["reto"], codigo=siguiente).status_code == 200
    assert secreto not in str([tuple(f) for f in con.execute("SELECT * FROM app_autenticadora")])


def test_funcionario_sin_sms(post, monkeypatch):
    monkeypatch.setenv("SMS_PRUEBA", "0")
    p = entrar(post)
    assert p["metodos"] == ["app"]
    assert post("/sesion/sms", reto=p["reto"]).status_code == 503
    assert post("/sesion/verificar", reto=p["reto"], codigo="000000").status_code == 422


def test_un_reto_no_sirve_para_otro_uso(post):
    registrar(post)
    s = sms(post("/ingreso", telefono=TEL, clave="2580"))
    assert post("/sesion/verificar", **s).status_code == 410
    assert post("/sesion/app", reto=s["reto"]).status_code == 409


def test_token_de_un_solo_paso_no_sirve(cliente):
    import base64
    import json

    from app import seguridad
    cuerpo = base64.urlsafe_b64encode(json.dumps({"u": "gestor", "x": int(time.time()) + 99}).encode()).decode()
    viejo = cuerpo + "." + seguridad._firma(cuerpo)
    assert cliente.get("/api/gestor/casos", headers={"Authorization": "Bearer " + viejo}).status_code == 401


class Equipo:
    """Imita el lector de cara de un celular: guarda la llave y firma retos."""

    def __init__(self, sitio="testserver"):
        from cryptography.hazmat.primitives.asymmetric import ec
        self.sitio, self.clave, self.n = sitio, ec.generate_private_key(ec.SECP256R1()), 0

    def datos(self, tipo, reto, banderas=5):
        import base64
        import hashlib
        import json
        b = lambda x: base64.urlsafe_b64encode(x).decode()
        self.n += 1
        cliente = json.dumps({"type": tipo, "origin": "http://" + self.sitio,
                              "challenge": b(reto.encode()).rstrip("=")}).encode()
        datos = hashlib.sha256(self.sitio.encode()).digest() + bytes([banderas]) + self.n.to_bytes(4, "big")
        return b, cliente, datos

    def crear(self, reto, **k):
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        b, cliente, datos = self.datos("webauthn.create", reto, **k)
        publica = self.clave.public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)
        return dict(reto=reto, id="equipo", clave_publica=b(publica), datos=b(datos), cliente=b(cliente))

    def firmar(self, reto, **k):
        import hashlib

        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import ec
        b, cliente, datos = self.datos("webauthn.get", reto, **k)
        firma = self.clave.sign(datos + hashlib.sha256(cliente).digest(), ec.ECDSA(hashes.SHA256()))
        return dict(reto=reto, id="equipo", datos=b(datos), cliente=b(cliente), firma=b(firma))


def test_entrar_con_la_cara(cliente, post, sesion, con):
    e, gestor = Equipo(), sesion("gestor")
    assert post("/rostro/crear").status_code == 401  # solo quien ya entró puede activarla
    crear = lambda: cliente.post("/api/rostro/crear", headers=gestor).json()["reto"]
    guardar = lambda d, h=gestor: cliente.post("/api/rostro/guardar", json=d, headers=h).status_code
    assert guardar(e.crear(crear(), banderas=1)) == 401  # presente, pero sin reconocerla
    assert guardar(e.crear(crear()), sesion("tercero")) == 401
    assert guardar(Equipo("sitio-falso.com").crear(crear())) == 401
    assert guardar(e.crear(crear())) == 200

    reto = lambda: post("/rostro/entrar").json()["reto"]
    firma = e.firmar(reto())
    r = post("/rostro/verificar", **firma)
    assert r.status_code == 200 and r.json()["rol"] == "gestor"
    assert cliente.get("/api/gestor/casos", headers={"Authorization": "Bearer " + r.json()["token"]}).status_code == 200
    assert post("/rostro/verificar", **firma).status_code == 410  # no se repite
    assert post("/rostro/verificar", **Equipo().firmar(reto())).status_code == 401  # otro equipo
    assert post("/rostro/verificar", **e.firmar(reto(), banderas=1)).status_code == 401
    assert post("/rostro/verificar", **dict(e.firmar(reto()), reto=reto())).status_code == 401
    e.n = 0
    assert post("/rostro/verificar", **e.firmar(reto())).status_code == 401  # llave copiada


def test_cambiar_la_clave_quita_la_cara(cliente, post):
    e, r = Equipo(), registrar(post).json()
    persona = {"Authorization": "Bearer " + r["token"]}
    reto = cliente.post("/api/rostro/crear", headers=persona).json()["reto"]
    assert cliente.post("/api/rostro/guardar", json=e.crear(reto), headers=persona).status_code == 200
    r = post("/rostro/verificar", **e.firmar(post("/rostro/entrar").json()["reto"])).json()
    assert r["rol"] == "comerciante"
    post("/ingreso/clave", clave="7391", **sms(post("/ingreso/olvido", telefono=TEL, documento="FIC-000121")))
    assert post("/rostro/verificar", **e.firmar(post("/rostro/entrar").json()["reto"])).status_code == 401
