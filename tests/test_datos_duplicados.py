from app import seguridad


def crear(con, documento, telefono, ciudad, negocio, fuente, idpersona=None):
    if idpersona is None:
        idpersona = con.execute("INSERT INTO persona (nombre_ficticio, documento_hmac, telefono_hmac) VALUES (?,?,?)",
                                ("Persona de prueba", seguridad.huella("documento", documento), seguridad.huella("telefono", telefono))).lastrowid
    else:
        con.execute("INSERT INTO persona (nombre_ficticio, documento_hmac, telefono_hmac) VALUES (?,?,?)",
                    ("Otra persona", seguridad.huella("documento", documento), seguridad.huella("telefono", telefono)))
        idpersona = con.execute("SELECT MAX(id) FROM persona").fetchone()[0]
    con.execute("INSERT INTO registro_fuente (persona_id, fuente, ciudad, tipo_negocio, tipo_apoyo, fecha_corte, referencia) VALUES (?,?,?,?,?,?,?)",
                (idpersona, fuente, ciudad, negocio, "capital_semilla", "2026-12-01", fuente))
    sid = con.execute("INSERT INTO solicitud (persona_id,codigo_hash,codigo_cifrado,ciudad,tipo_negocio,tipo_apoyo,clave_idempotencia,creada) VALUES (?,?,?,?,?,?,?,?)",
                      (idpersona, "hash-%s" % fuente, "cifrado", ciudad, negocio, "capital_semilla", "idem-%s" % fuente, "2026-12-01")).lastrowid
    return sid


def test_alerta_documento_entre_fuentes_sin_unir_personas(con):
    a = crear(con, "FIC-000111", "FIC-3000011", "cali", "comidas", "Cali")
    b = crear(con, "FIC-000111", "FIC-3000022", "pereira", "ropa", "Pereira")
    from app.duplicados import buscar_alertas
    alertas = buscar_alertas(con, b)
    assert alertas and alertas[0]["nivel"] == "alta"
    assert "documento" in alertas[0]["motivo"].lower()
    assert "Cali" in str(alertas[0]["fuentes"])
    assert con.execute("SELECT COUNT(*) FROM persona").fetchone()[0] == 2
    assert a != b


def test_solo_nombre_no_alerta(con):
    crear(con, "FIC-000111", "FIC-3000011", "cali", "comidas", "A")
    b = crear(con, "FIC-000222", "FIC-3000022", "pereira", "ropa", "B")
    from app.duplicados import buscar_alertas
    assert buscar_alertas(con, b) == []


def test_solicitudes_previa_con_mismo_documento_y_apoyo_alertan_sin_registro_fuente(con):
    a = crear(con, "FIC-000111", "FIC-3000011", "cali", "comidas", "A")
    con.execute("DELETE FROM registro_fuente")
    b = crear(con, "FIC-000111", "FIC-3000022", "pereira", "ropa", "B")
    from app.duplicados import buscar_alertas
    alerta = buscar_alertas(con, b)[0]
    assert alerta["nivel"] == "alta"
    assert "cali" in alerta["motivo"].lower()
    assert "persona" not in alerta["motivo"].lower()
    inversa = buscar_alertas(con, a)[0]
    assert inversa["nivel"] == "alta" and "pereira" in inversa["motivo"].lower()


def test_alerta_baja_exige_nombre_similar_ciudad_negocio_y_sin_tildes(con):
    from app.duplicados import buscar_alertas
    a = crear(con, "FIC-000111", "FIC-3000011", "cali", "comidas", "A")
    con.execute("UPDATE persona SET nombre_ficticio='José Álvarez' WHERE id=(SELECT persona_id FROM solicitud WHERE id=?)", (a,))
    b = crear(con, "FIC-000222", "FIC-3000022", "cali", "comidas", "B")
    con.execute("UPDATE persona SET nombre_ficticio='Jose Alvarez' WHERE id=(SELECT persona_id FROM solicitud WHERE id=?)", (b,))
    assert buscar_alertas(con, b)[0]["nivel"] == "baja"


def test_la_revision_de_la_coincidencia_queda_registrada(cliente, sesion, con):
    """RF-14: la coincidencia no se borra; queda quién la revisó, cuándo y qué decidió."""
    import json
    from app.solicitudes import _guardar_alertas
    crear(con, "FIC-000111", "FIC-3000011", "cali", "comidas", "Cali")
    b = crear(con, "FIC-000111", "FIC-3000022", "pereira", "ropa", "Pereira")
    _guardar_alertas(con, b)
    con.commit()
    r = cliente.post("/api/gestor/solicitudes/%d/decision" % b, headers=sesion("gestor"),
                     json={"decision": "no_aprobada", "motivo": "Revisé la alerta: ya recibió apoyo en Cali."})
    assert r.status_code == 200
    revision = json.loads(con.execute("SELECT revision FROM alerta_duplicado WHERE solicitud_id=?", (b,)).fetchone()[0])
    assert revision["decision"] == "no_aprobada" and revision["por"] and revision["fecha"]
    assert con.execute("SELECT COUNT(*) FROM bitacora WHERE accion='duplicado_revisado'").fetchone()[0] == 1
