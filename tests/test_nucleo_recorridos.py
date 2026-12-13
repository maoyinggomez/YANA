from concurrent.futures import ThreadPoolExecutor

import pytest

from app import bolsas, duplicados
from app.contraste import contrastar

MILLON = 1000000


@pytest.fixture
def app_(cliente, con, sesion):
    return Ayudante(cliente, con, sesion)


class Ayudante:
    def __init__(self, cliente, con, sesion):
        self.c, self.con, self.n = cliente, con, 0
        self.rol = {r: sesion(r) for r in ("gestor", "operador", "tercero")}
        for ciudad in ("pereira", "cali"):
            con.execute("INSERT INTO programa (ciudad, nombre, fecha_limite, destinado, reserva, sin_asignar) "
                        "VALUES (?, 'Apoyo', '2099-12-31', 3000000, 500000, 2500000)", (ciudad,))
        self.programa = {f["ciudad"]: f["id"] for f in con.execute("SELECT * FROM programa")}

    def post(self, rol, ruta, **datos):
        return self.c.post("/api" + ruta, json=datos, headers=self.rol[rol])

    def registrar(self, nombre="Rosa", ciudad="pereira", **cambios):
        self.n += 1
        datos = {"autoriza": True, "nombre": nombre, "documento": "FIC-%06d" % self.n,
                 "telefono": "FIC-%07d" % self.n, "ciudad": ciudad, "barrio": "Centro",
                 "tipo_negocio": "comidas", "perdida": "puesto", "tipo_apoyo": "capital_semilla",
                 "clave_idempotencia": "registro-%d" % self.n}
        datos.update(cambios)
        return self.c.post("/api/solicitudes", json=datos)

    def ultima(self):
        return self.con.execute("SELECT MAX(id) FROM solicitud").fetchone()[0]

    def aprobada(self, ciudad="pereira", valor=MILLON):
        persona = {"X-Codigo": self.registrar(ciudad=ciudad).json()["codigo"]}
        r = self.post("gestor", "/gestor/solicitudes/%d/decision" % self.ultima(), decision="aprobada",
                      motivo="Cumple", programa_id=self.programa[ciudad], valor=valor)
        assert r.status_code == 200, r.text
        return persona, r.json()["entrega_id"]

    def mio(self, persona):
        return self.c.get("/api/mi-apoyo", headers=persona).json()

    def testimonio(self, persona, **datos):
        return self.c.post("/api/mi-apoyo/testimonio", json=dict(canal="boton", **datos), headers=persona)

    def entregar(self, entrega, prueba="ninguna", valor=MILLON, **datos):
        datos.setdefault("clave_idempotencia", "entrega-clave-%d" % entrega)
        if prueba == "ninguna":
            datos.setdefault("motivo_sin_codigo", "No tenía el celular")
        return self.post("operador", "/operador/entregas/%d/registrar" % entrega, prueba=prueba,
                         valor=valor, lugar="Punto Centro", **datos)

    def preparar(self, entrega, valor=MILLON):
        return self.post("operador", "/operador/entregas/%d/preparar" % entrega, valor=valor, lugar="Punto Centro")

    def cuenta(self):
        filas = self.con.execute("SELECT * FROM programa").fetchall()
        assert all(bolsas.cuadra(f) for f in filas)
        return {f["ciudad"]: dict(f) for f in filas}

    def grupos(self):
        return [f["grupo"] for f in self.con.execute("SELECT grupo FROM semaforo_entrega")]


def test_rosa_la_entidad_debe_probar(app_):
    rosa, entrega = app_.aprobada()
    r = app_.entregar(entrega)
    assert r.json()["verificacion"] == "sin verificar"
    assert app_.grupos() == ["pendientes"]
    assert app_.mio(rosa)["preguntar_llegada"] is True
    r = app_.testimonio(rosa, recibio="parcial", valor_recibido=500000, le_cobraron=True, valor_cobrado=50000)
    assert r.json()["estado"] == "en_disputa"
    assert app_.grupos() == ["en_disputa"]
    caso = app_.c.get("/api/gestor/casos", headers=app_.rol["gestor"]).json()[0]
    assert caso["quien_prueba"] == "entidad"
    assert caso["que_no_coincide"] == ["llego_incompleto", "cobro_indebido"]
    assert (caso["valor_reportado"], caso["valor_confirmado"], caso["valor_cobrado"]) == (MILLON, 500000, 50000)
    assert caso["responsable"] == "Gestor de Pereira" and caso["fecha_limite"]
    assert app_.post("gestor", "/gestor/casos/%d/resumen" % caso["id"]).json()["origen"] == "plantilla"
    # la entidad responde, pero no cierra; si Rosa acepta, hay acuerdo
    assert app_.post("gestor", "/gestor/casos/%d/responder" % caso["id"], respuesta="Le completamos").status_code == 200
    assert app_.mio(rosa)["caso"]["estado"] == "respondido"
    assert app_.c.post("/api/mi-apoyo/caso", json={"acepta": True}, headers=rosa).json()["estado"] == "resuelto"
    assert app_.grupos() == ["resueltos"]
    assert [p["paso"] for p in app_.mio(rosa)["pasaporte"]] == [
        "solicitud", "decision", "entrega", "confirmacion", "cierre"]


def test_carlos_el_tercero_decide(app_):
    carlos, entrega = app_.aprobada("cali")
    app_.preparar(entrega)
    codigo = app_.mio(carlos)["codigo_entrega"]
    assert app_.entregar(entrega, "codigo", codigo=codigo, recibo="R-0031").status_code == 200
    antes = app_.cuenta()
    assert app_.testimonio(carlos, recibio="no").json()["caso"]["quien_prueba"] == "ambas"
    caso = app_.mio(carlos)["caso"]["id"]
    decidir = dict(decision="entrega_comprobada", motivo="Código usado y recibo")
    assert app_.post("tercero", "/tercero/casos/%d/decidir" % caso, **decidir).status_code == 409
    app_.post("gestor", "/gestor/casos/%d/responder" % caso, respuesta="Hay recibo", prueba="Recibo R-0031")
    app_.c.post("/api/mi-apoyo/caso", json={"acepta": False}, headers=carlos)
    assert len(app_.c.get("/api/tercero/casos", headers=app_.rol["tercero"]).json()) == 1
    assert app_.post("tercero", "/tercero/casos/%d/decidir" % caso, decision="entrega_comprobada", motivo=" ").status_code == 422
    assert app_.post("tercero", "/tercero/casos/%d/decidir" % caso, **decidir).json()["estado"] == "resuelto"
    assert app_.mio(carlos)["estado_entrega"] == "entrega_comprobada"
    # reclamar no movió dinero ni creó otra entrega
    assert app_.cuenta() == antes
    assert app_.con.execute("SELECT COUNT(*) FROM entrega").fetchone()[0] == 1
    assert app_.testimonio(carlos, recibio="no").status_code == 409


def test_confirmada_y_reclamo_posterior(app_):
    persona, entrega = app_.aprobada()
    assert app_.testimonio(persona, recibio="si").status_code == 409  # aún no hay entrega
    app_.entregar(entrega)
    assert app_.testimonio(persona, recibio=None).json()["estado"] == "por_aclarar"
    assert app_.con.execute("SELECT COUNT(*) FROM testimonio").fetchone()[0] == 0
    assert app_.testimonio(persona, recibio="si").json()["estado"] == "confirmada"
    assert app_.mio(persona)["caso"] is None
    assert app_.testimonio(persona, recibio="si", le_cobraron=True).json()["estado"] == "en_disputa"


def test_prevencion_antes_de_dar_el_codigo(app_):
    persona, entrega = app_.aprobada()
    codigo = app_.mio(persona)["codigo_entrega"]
    assert app_.entregar(entrega, "codigo", codigo=codigo).json()["error"]["codigo"] == "sin_preparar"
    app_.preparar(entrega, 600000)
    vista = app_.mio(persona)["entrega_preparada"]
    assert vista["valor"] == 600000 and "No dé el código" in vista["alerta"]
    # no sirve mostrar un valor y registrar otro
    assert app_.entregar(entrega, "codigo", codigo=codigo).json()["error"]["codigo"] == "sin_preparar"
    app_.preparar(entrega)
    assert app_.mio(persona)["entrega_preparada"]["alerta"] is None
    fila = app_.c.get("/api/operador/entregas", headers=app_.rol["operador"]).json()[0]
    assert fila["estado"] == "por_retirar"
    assert fila["entrega_preparada"] == {"valor": MILLON, "lugar": "Punto Centro"}
    assert app_.preparar(entrega, MILLON + 1).status_code == 409


def test_codigo_un_solo_uso_e_historial(app_):
    persona, entrega = app_.aprobada()
    app_.preparar(entrega)
    codigo = app_.mio(persona)["codigo_entrega"]
    assert app_.entregar(entrega, "codigo", codigo=codigo).status_code == 200
    assert app_.entregar(entrega, "codigo", codigo=codigo).status_code == 200  # reenvío idéntico
    assert app_.entregar(entrega, "codigo", codigo=codigo, clave_idempotencia="otra-clave").status_code == 409
    filas = [f["resultado"] for f in app_.con.execute("SELECT resultado FROM retiro ORDER BY id")]
    assert filas == ["retirado", "rechazado"]
    assert app_.mio(persona)["codigo_entrega"] is None
    assert app_.cuenta()["pereira"]["retirado"] == MILLON


def test_idempotencia_entrega_rechaza_payload_distinto(app_):
    _, entrega = app_.aprobada()
    r = app_.entregar(entrega, clave_idempotencia="clave-unica-123")
    assert r.status_code == 200
    otro = app_.entregar(entrega, clave_idempotencia="clave-unica-123", valor=500000)
    assert otro.status_code == 409
    assert otro.json()["error"]["codigo"] == "clave_repetida"


@pytest.mark.parametrize("campo", ["nombre", "tipo_negocio", "tipo_apoyo"])
def test_registro_rechaza_texto_vacio_o_solo_espacios(app_, campo):
    assert app_.registrar(**{campo: "   "}).status_code == 422


def test_bloqueo_tras_cinco_intentos(app_):
    persona, entrega = app_.aprobada()
    app_.preparar(entrega)
    codigo = app_.mio(persona)["codigo_entrega"]
    malo = "%06d" % ((int(codigo) + 1) % MILLON)
    for _ in range(5):
        assert app_.entregar(entrega, "codigo", codigo=malo).json()["error"]["codigo"] == "codigo_incorrecto"
    assert app_.entregar(entrega, "codigo", codigo=codigo).json()["error"]["codigo"] == "codigo_bloqueado"
    assert app_.con.execute("SELECT COUNT(*) FROM retiro WHERE resultado='rechazado'").fetchone()[0] == 6


def test_envios_simultaneos_guardan_uno(app_):
    _, entrega = app_.aprobada()
    with ThreadPoolExecutor(8) as hilos:
        estados = list(hilos.map(
            lambda i: app_.entregar(entrega, clave_idempotencia="simultanea-%d" % i).status_code, range(8)))
    assert sorted(estados) == [200] + [409] * 7
    assert app_.cuenta()["pereira"]["retirado"] == MILLON


def test_entrega_sin_codigo_exige_motivo_y_firma_exige_acta(app_):
    _, entrega = app_.aprobada()
    assert app_.entregar(entrega, motivo_sin_codigo=" ").status_code == 422
    assert app_.entregar(entrega, "firma_testigo").status_code == 422


def test_entregar_menos_devuelve_el_resto(app_):
    _, entrega = app_.aprobada()
    app_.entregar(entrega, valor=600000)
    p = app_.cuenta()["pereira"]
    assert (p["retirado"], p["aprobado_sin_retirar"], p["sin_asignar"]) == (600000, 0, 1900000)


def test_vencimiento_devuelve_el_dinero(app_):
    persona, entrega = app_.aprobada()
    app_.con.execute("UPDATE entrega SET vence = '2020-01-01'")
    vista = app_.mio(persona)
    assert vista["estado_entrega"] == "vencida" and vista["codigo_entrega"] is None
    assert app_.entregar(entrega).status_code == 409
    assert app_.cuenta()["pereira"]["sin_asignar"] == 2500000


def test_no_aprueba_mas_dinero_del_disponible(app_):
    app_.aprobada(valor=2000000)
    app_.registrar()
    ruta = "/gestor/solicitudes/%d/decision" % app_.ultima()
    datos = dict(decision="aprobada", programa_id=app_.programa["pereira"], valor=MILLON)
    r = app_.post("gestor", ruta, motivo="x", **datos)
    assert r.status_code == 409 and r.json()["error"]["codigo"] == "sin_fondos"
    assert app_.con.execute("SELECT estado FROM solicitud WHERE id=?", (app_.ultima(),)).fetchone()[0] == "en_revision"
    assert app_.post("gestor", ruta, motivo="  ", **datos).status_code == 422
    assert app_.post("gestor", ruta, motivo="x", decision="aprobada", programa_id=app_.programa["cali"],
                     valor=1).status_code == 409
    app_.cuenta()


def test_registro_repetido_y_autorizacion(app_):
    a = app_.registrar(clave_idempotencia="misma-clave", documento="FIC-000777").json()
    b = app_.registrar(clave_idempotencia="misma-clave", documento="FIC-000777").json()
    assert a["codigo"] == b["codigo"]
    assert app_.con.execute("SELECT COUNT(*) FROM solicitud").fetchone()[0] == 1
    assert app_.registrar(clave_idempotencia="misma-clave", documento="FIC-000778").status_code == 409
    assert app_.registrar(autoriza=False).status_code == 422
    assert app_.registrar(documento="00012").status_code == 422  # muy corto


def test_lote_omite_alertas_y_falta_de_fondos(app_, monkeypatch):
    ids = []
    for _ in range(4):
        app_.registrar()
        ids.append(app_.ultima())
    monkeypatch.setattr(duplicados, "buscar_alertas", lambda con, i: (
        [{"nivel": "alta", "motivo": "Mismo documento", "fuentes": ["Cali"]}] if i == ids[0] else []))
    lista = app_.c.get("/api/gestor/solicitudes", headers=app_.rol["gestor"]).json()
    assert [s["id"] for s in lista if not s["apta_lote"]] == [ids[0]]
    r = app_.post("gestor", "/gestor/lotes", ids=ids, programa_id=app_.programa["pereira"],
                  valor=MILLON, motivo="Sin alertas").json()
    assert r["aprobadas"] == ids[1:3]
    assert [o["id"] for o in r["omitidas"]] == [ids[0], ids[3]]
    app_.cuenta()


def test_roles_separados(app_):
    persona, entrega = app_.aprobada()
    ruta = "/gestor/solicitudes/%d/decision" % app_.ultima()
    for rol in ("operador", "tercero"):
        assert app_.post(rol, ruta, decision="no_aprobada", motivo="x").status_code == 403
        assert app_.c.get("/api/gestor/casos", headers=app_.rol[rol]).status_code == 403
    assert app_.post("gestor", "/operador/entregas/%d/registrar" % entrega).status_code == 403
    assert app_.post("gestor", "/tercero/casos/1/decidir").status_code == 403
    texto = app_.c.get("/api/operador/entregas", headers=app_.rol["operador"]).text
    assert "Rosa" not in texto and app_.mio(persona)["codigo_entrega"] not in texto
    app_.entregar(entrega)
    app_.testimonio(persona, recibio="no")
    assert app_.c.get("/api/operador/entregas", headers=app_.rol["operador"]).json() == []


def test_caso_vencido_pasa_al_tercero(app_):
    persona, entrega = app_.aprobada()
    app_.entregar(entrega)
    app_.testimonio(persona, recibio="no")
    app_.con.execute("UPDATE caso SET fecha_limite = '2020-01-01'")
    assert app_.mio(persona)["caso"]["estado"] == "escalado"


@pytest.mark.parametrize("prueba,testimonio,esperado", [
    ("codigo", None, ("sin_respuesta", [], None)),
    ("codigo", {"recibio": "si"}, ("confirmada", [], None)),
    ("codigo", {"recibio": "no"}, ("en_disputa", ["no_llego"], "ambas")),
    ("firma_testigo", {"recibio": "si", "valor_recibido": 5}, ("en_disputa", ["valor_menor"], "ambas")),
    ("ninguna", {"recibio": None, "le_cobraron": True}, ("en_disputa", ["cobro_indebido"], "entidad")),
    ("ninguna", {"recibio": "quizás"}, ("por_aclarar", [], None)),
])
def test_contraste(prueba, testimonio, esperado):
    assert contrastar({"valor_reportado": 10, "prueba": prueba}, testimonio) == esperado
