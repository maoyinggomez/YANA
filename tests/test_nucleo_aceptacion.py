"""Pruebas de aceptación del README (sección 14) que no tenían una prueba propia."""
from tests.test_nucleo_recorridos import MILLON, Ayudante  # noqa: F401
from tests.test_nucleo_recorridos import app_  # noqa: F401  (fixture)


def test_no_se_puede_decidir_sin_motivo(app_):
    app_.registrar()
    for motivo in ("", "   "):
        r = app_.post("gestor", "/gestor/solicitudes/%d/decision" % app_.ultima(), decision="aprobada",
                      motivo=motivo, programa_id=app_.programa["pereira"], valor=MILLON)
        assert r.status_code in (400, 422)
    assert app_.con.execute("SELECT estado FROM solicitud").fetchone()[0] != "aprobada"


def test_la_respuesta_de_rosa_cambia_la_demo_y_no_los_datos_reales(app_):
    rosa, entrega = app_.aprobada()
    app_.entregar(entrega)
    antes = {r: app_.c.get("/api/publico/" + r).json() for r in ("contratos", "indicadores", "demostracion")}
    app_.testimonio(rosa, recibio="parcial", valor_recibido=500000, le_cobraron=True, valor_cobrado=50000)
    despues = {r: app_.c.get("/api/publico/" + r).json() for r in ("contratos", "indicadores", "demostracion")}
    assert despues["contratos"] == antes["contratos"]
    assert despues["indicadores"] == antes["indicadores"]
    assert despues["demostracion"]["demostracion"] is True
    quitar = lambda d: {k: v for k, v in d.items() if k != "actualizado_al"}  # noqa: E731
    assert quitar(despues["demostracion"]) != quitar(antes["demostracion"])


def test_un_reclamo_no_crea_otro_pago_ni_quita_el_apoyo(app_):
    rosa, entrega = app_.aprobada()
    app_.entregar(entrega)
    antes = app_.cuenta()["pereira"]
    app_.testimonio(rosa, recibio="no")
    despues = app_.cuenta()["pereira"]
    assert (despues["retirado"], despues["aprobado_sin_retirar"]) == (antes["retirado"], antes["aprobado_sin_retirar"])
    assert app_.con.execute("SELECT COUNT(*) FROM entrega").fetchone()[0] == 1
    assert app_.mio(rosa)["estado"] == "aprobada"
