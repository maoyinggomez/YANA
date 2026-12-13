import sqlite3

import pytest

from app import base, seguridad


def test_salud_y_pantallas(cliente):
    assert cliente.get("/api/salud").json() == {"estado": "bien"}
    assert cliente.get("/ejemplos.json").status_code == 200


def test_error_con_la_forma_del_contrato(cliente):
    for r in (cliente.get("/api/no-existe"), cliente.post("/api/sesion", json={}),
              cliente.post("/api/sesion", json={"usuario": "gestor", "clave": "mala"})):
        assert r.status_code in (401, 404, 422)
        assert set(r.json()["error"]) == {"codigo", "mensaje"}


@pytest.mark.parametrize("tabla", ["bitacora", "retiro"])
def test_historial_solo_insercion(con, tabla):
    con.execute("PRAGMA foreign_keys = OFF")
    base.anotar(con, "prueba", "crear", "x:1")
    con.execute("INSERT INTO retiro (entrega_id, fecha, operador_id, prueba, resultado) "
                "VALUES (1, 'x', 'o', 'codigo', 'retirado')")
    for orden in ("UPDATE %s SET fecha = 'y'", "DELETE FROM %s"):
        with pytest.raises(sqlite3.IntegrityError):
            con.execute(orden % tabla)


def test_la_base_rechaza_una_bolsa_que_no_cuadra(con):
    with pytest.raises(sqlite3.IntegrityError):
        con.execute("INSERT INTO programa (ciudad, nombre, fecha_limite, destinado, sin_asignar) "
                    "VALUES ('cali', 'x', '2026-12-31', 100, 99)")


def test_transaccion_todo_o_nada(con):
    with pytest.raises(ValueError):
        with base.transaccion(con):
            base.anotar(con, "prueba", "crear", "x:1")
            raise ValueError()
    assert con.execute("SELECT COUNT(*) FROM bitacora").fetchone()[0] == 0


def test_huella_cifrado_y_codigos():
    assert seguridad.huella("documento", "FIC-000123") == seguridad.huella("documento", "fic 000123")
    assert seguridad.huella("documento", "1") != seguridad.huella("telefono", "1")
    assert seguridad.huella_entrega(1, "482913") != seguridad.huella_entrega(2, "482913")
    assert seguridad.descifrar(seguridad.cifrar("FIC-3000001")) == "FIC-3000001"
    assert len(seguridad.nuevo_codigo_consulta()) == 12
    assert len(seguridad.nuevo_codigo_entrega()) == 6


def test_roles_y_token_alterado(cliente, sesion):
    revisar = seguridad.requiere_rol("gestor")
    assert revisar(sesion("gestor")["Authorization"])["rol"] == "gestor"
    with pytest.raises(seguridad.ErrorApp) as e:
        revisar(sesion("operador")["Authorization"])
    assert e.value.estado == 403
    for malo in ("", "Bearer x", "Bearer x.y", sesion("gestor")["Authorization"] + "0"):
        with pytest.raises(seguridad.ErrorApp) as e:
            revisar(malo)
        assert e.value.estado == 401


def test_token_malformado_firmado_se_rechaza_sin_excepcion(cliente):
    import base64
    for contenido in ("{", '{"u":[],"x":"nunca"}', '{"u":"gestor@demo.yana.co"}'):
        cuerpo = base64.urlsafe_b64encode(contenido.encode()).decode()
        token = cuerpo + "." + seguridad._firma(cuerpo)
        with pytest.raises(seguridad.ErrorApp) as error:
            seguridad.requiere_rol("gestor")("Bearer " + token)
        assert error.value.estado == 401


def test_inicio_de_sesion_limita_intentos(cliente):
    with seguridad._candado_intentos:
        seguridad._intentos.clear()
    respuestas = [cliente.post("/api/sesion", json={"usuario": "gestor@demo.yana.co", "clave": "mala"})
                  for _ in range(seguridad.MAX_INTENTOS_INGRESO)]
    assert all(r.status_code == 401 for r in respuestas)
    limitada = cliente.post("/api/sesion", json={"usuario": "gestor@demo.yana.co", "clave": "mala"})
    assert limitada.status_code == 429


def test_consulta_limita_codigos_incorrectos(cliente):
    with seguridad._candado_intentos:
        seguridad._intentos.clear()
    for _ in range(seguridad.MAX_INTENTOS_CODIGO_CONSULTA):
        r = cliente.get("/api/mi-apoyo", headers={"X-Codigo": "TC-AAAA-BBBB"})
        assert r.status_code == 404
    r = cliente.get("/api/mi-apoyo", headers={"X-Codigo": "TC-AAAA-BBBB"})
    assert r.status_code == 429
