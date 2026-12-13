"""La IA propone; la persona confirma; las reglas fijas deciden. Sin IA, todo sigue."""
from app import ia
from tests.test_nucleo_recorridos import MILLON, Ayudante  # noqa: F401
from tests.test_nucleo_recorridos import app_  # noqa: F401  (fixture)


def _rosa_con_entrega(app_):
    rosa, entrega = app_.aprobada()
    app_.entregar(entrega)
    return rosa


def _falsa(respuesta, visto=None):
    def llamar(instruccion, contenido, formato=None):
        if visto is not None:
            visto.append(contenido)
        return formato(**respuesta) if formato and isinstance(respuesta, dict) else respuesta
    return llamar


def test_relato_de_rosa_propone_sin_guardar(app_, monkeypatch):
    rosa = _rosa_con_entrega(app_)
    visto = []
    monkeypatch.setattr(ia, "_llamar", _falsa({
        "recibio": "parcial", "valor_recibido": 500000, "le_cobraron": True, "valor_cobrado": 50000,
        "frase_de_respaldo": "me llegó solo la mitad y me cobró 50 mil"}, visto))
    relato = "Soy Rosa, mi cel 3001234567. Me llegó solo la mitad y me cobró 50 mil"
    r = app_.c.post("/api/mi-apoyo/interpretar", json={"relato": relato}, headers=rosa).json()
    assert r["entendido"] is True
    assert r["propuesta"] == {"canal": "texto", "recibio": "parcial", "valor_recibido": 500000,
                              "le_cobraron": True, "valor_cobrado": 50000}
    assert "$500.000" in r["texto"] and "$50.000" in r["texto"]
    # a Claude no le llegan nombre ni teléfono
    assert "3001234567" not in visto[0] and "Rosa" not in visto[0]
    # no guardó nada: la persona confirma con la propuesta y se abre el caso
    assert app_.grupos() == ["pendientes"]
    assert app_.testimonio(rosa, **{k: v for k, v in r["propuesta"].items() if k != "canal"}).json()["estado"] == "en_disputa"


def test_frase_inventada_no_sirve(app_, monkeypatch):
    rosa = _rosa_con_entrega(app_)
    monkeypatch.setattr(ia, "_llamar", _falsa({
        "recibio": "no", "valor_recibido": None, "le_cobraron": False, "valor_cobrado": None,
        "frase_de_respaldo": "no me llegó nada"}))
    r = app_.c.post("/api/mi-apoyo/interpretar", json={"relato": "todo bien, gracias"}, headers=rosa).json()
    assert r["entendido"] is False and app_.grupos() == ["pendientes"]


def test_relato_confuso_vuelve_a_preguntar(app_, monkeypatch):
    rosa = _rosa_con_entrega(app_)
    monkeypatch.setattr(ia, "_llamar", _falsa({
        "recibio": None, "valor_recibido": None, "le_cobraron": None, "valor_cobrado": None,
        "frase_de_respaldo": "pues no sé"}))
    r = app_.c.post("/api/mi-apoyo/interpretar", json={"relato": "pues no sé"}, headers=rosa).json()
    assert r["entendido"] is False


def test_parcial_mayor_a_lo_reportado_no_sirve(app_, monkeypatch):
    rosa = _rosa_con_entrega(app_)
    monkeypatch.setattr(ia, "_llamar", _falsa({
        "recibio": "parcial", "valor_recibido": 2 * MILLON, "le_cobraron": False, "valor_cobrado": None,
        "frase_de_respaldo": "me llegó una parte"}))
    r = app_.c.post("/api/mi-apoyo/interpretar", json={"relato": "me llegó una parte"}, headers=rosa).json()
    assert r["entendido"] is False


def test_sin_ia_los_botones_siguen(app_):
    rosa = _rosa_con_entrega(app_)
    r = app_.c.post("/api/mi-apoyo/interpretar", json={"relato": "me llegó la mitad"}, headers=rosa)
    assert r.status_code == 503 and r.json()["error"]["codigo"] == "ia_no_disponible"
    assert app_.testimonio(rosa, recibio="si").json()["estado"] == "confirmada"


def test_resumen_del_caso_con_ia_y_sin_ia(app_, monkeypatch):
    rosa = _rosa_con_entrega(app_)
    app_.testimonio(rosa, recibio="no")
    caso = app_.c.get("/api/gestor/casos", headers=app_.rol["gestor"]).json()[0]
    ruta = "/gestor/casos/%d/resumen" % caso["id"]
    assert app_.post("gestor", ruta).json()["origen"] == "plantilla"
    visto = []
    monkeypatch.setattr(ia, "_llamar", _falsa("La entidad reportó un millón. La persona dice que no llegó.", visto))
    r = app_.post("gestor", ruta).json()
    assert r["origen"] == "ia" and "no llegó" in r["texto"]
    assert "Rosa" not in visto[0] and "FIC-" not in visto[0]


def test_explicar_cifras_con_y_sin_ia(cliente, monkeypatch):
    monkeypatch.setattr(ia, "_memoria", {})
    r = cliente.post("/api/publico/explicar").json()
    assert r["origen"] == "datos" and "Pereira" in r["texto"] and "DANE" in r["texto"]
    monkeypatch.setattr(ia, "_llamar", _falsa("Siete de cada diez personas trabajan en la informalidad."))
    assert cliente.post("/api/publico/explicar").json()["origen"] == "ia"


def test_proteger_quita_datos_personales():
    t = ia.proteger("Soy Rosa Pérez, FIC-000123, 310 555 1234, rosa@x.co. Me cobraron 50000", ["Rosa Pérez"])
    for dato in ("Rosa", "Pérez", "FIC-000123", "310 555 1234", "rosa@x.co"):
        assert dato not in t
    assert "50000" in t
