import json


def test_demo_publica_agregados_y_oculta_grupos_pequenos(cliente, con):
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    r = cliente.get("/api/publico/demostracion")
    assert r.status_code == 200
    data = r.json()
    assert data["demostracion"] is True
    assert len(data["ciudades"]) == 3
    for ciudad in data["ciudades"]:
        s = ciudad["semaforo"]
        assert s["reportados"] == sum(s[k] for k in ("confirmados", "pendientes", "en_disputa", "resueltos"))
        assert all(s[k] >= 6 for k in ("confirmados", "pendientes", "en_disputa", "resueltos"))
        d = ciudad["dinero"]
        assert d["destinado"] == sum(d[k] for k in ("retirado", "aprobado_sin_retirar", "reserva", "sin_asignar"))
    serial = json.dumps(data).lower()
    for forbidden in ("fic-", "código", "nombre", "teléfono", "documento"):
        assert forbidden not in serial


def test_rutas_publicas_no_incluyen_datos_personales(cliente, con):
    r = cliente.get("/api/publico/contratos")
    assert r.status_code == 200
    assert "FIC-" not in r.text and "telefono" not in r.text.lower()
    csv = cliente.get("/api/publico/demostracion.csv")
    assert csv.status_code == 200 and "ciudad" in csv.text


def test_reporte_publico_devuelve_codigo_sin_exponerlo_en_estado(cliente):
    r = cliente.post("/api/publico/reportes", json={"ciudad": "cali", "tipo": "otro", "descripcion": "Puesto ficticio"})
    assert r.status_code == 200
    codigo = r.json()["codigo"]
    estado = cliente.get("/api/publico/reporte", headers={"X-Codigo": codigo})
    assert estado.status_code == 200
    assert codigo not in estado.text
    assert "Puesto ficticio" not in estado.text


def test_cifras_de_grupo_pequeno_no_permiten_reconstruccion(cliente, con):
    con.execute("INSERT INTO programa (ciudad,nombre,fecha_limite,destinado,sin_asignar) VALUES ('cali','P','2027-01-01',0,0)")
    # Sin entregas, los grupos quedan en cero. La regla de privacidad se prueba
    # también para el helper con conteos pequeños, sin crear datos identificables.
    from app.publico import _privado
    assert [_privado(n) for n in (0, 1, 4, 5, 6)] == [0, "menos de 5", "menos de 5", 5, 6]


def test_reportados_nulo_si_hay_grupo_pequeno(cliente, con):
    pid = con.execute("INSERT INTO persona (nombre_ficticio) VALUES ('Ficticia Uno')").lastrowid
    programa = con.execute("INSERT INTO programa (ciudad,nombre,fecha_limite,destinado,sin_asignar) VALUES ('cali','P','2027-01-01',0,0)").lastrowid
    for i in range(2):
        sid = con.execute("INSERT INTO solicitud (persona_id,codigo_hash,codigo_cifrado,ciudad,tipo_negocio,tipo_apoyo,programa_id,clave_idempotencia,creada) VALUES (?,?,?,?,?,?,?,?,?)", (pid, "hash-%d" % i, "cifrado", "cali", "ropa", "capital", programa, "idem-%d" % i, "2026-12-01")).lastrowid
        con.execute("INSERT INTO entrega (solicitud_id,valor_aprobado,codigo_hash,codigo_cifrado,vence,estado,creada) VALUES (?,?,?,?,?,?,?)", (sid, 1000000, "hash", "cifrado", "2027-01-01", "reportada", "2026-12-01"))
    data = cliente.get("/api/publico/demostracion").json()
    assert data["ciudades"][0]["semaforo"]["reportados"] is None
    assert cliente.get("/api/publico/demostracion.csv").text.splitlines()[1].split(",")[7] == ""


def test_contratos_resumen_por_ciudad(cliente, con, monkeypatch, tmp_path):
    from app import fuentes
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "no.json")
    fuentes.guardar_contratos(con, [{"id_contrato":"1", "ciudad":"Cali", "valor_del_contrato":"15"}, {"id_contrato":"2", "ciudad":"Cali", "valor_del_contrato":"25"}], fuente="fuente")
    resumen = cliente.get("/api/publico/contratos").json()["resumen"]
    assert resumen["cali"] == {"contratos": 2, "valor": 40}


def test_reporte_requiere_tipo_y_descripcion(cliente):
    for body in ({"ciudad":"cali", "tipo":"", "descripcion":"texto"}, {"ciudad":"cali", "tipo":"otro", "descripcion":"  "}):
        assert cliente.post("/api/publico/reportes", json=body).status_code == 422


def test_ejemplos_coherentes_y_codigos_descifrables(con):
    from app import seguridad
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    for ciudad in ("cali", "pereira", "manizales"):
        p = con.execute("SELECT * FROM programa WHERE ciudad=?", (ciudad,)).fetchone()
        assert p["para_informales"] == 60000000
        retirado = con.execute("SELECT COALESCE(SUM(valor_reportado),0) FROM entrega e JOIN solicitud s ON s.id=e.solicitud_id WHERE s.programa_id=? AND e.estado='reportada'", (p["id"],)).fetchone()[0]
        aprobado = con.execute("SELECT COALESCE(SUM(valor_aprobado),0) FROM entrega e JOIN solicitud s ON s.id=e.solicitud_id WHERE s.programa_id=? AND e.estado='por_retirar'", (p["id"],)).fetchone()[0]
        assert p["retirado"] == retirado and p["aprobado_sin_retirar"] == aprobado
    assert seguridad.descifrar(con.execute("SELECT codigo_cifrado FROM solicitud LIMIT 1").fetchone()[0])
    assert seguridad.descifrar(con.execute("SELECT codigo_cifrado FROM entrega LIMIT 1").fetchone()[0])
    assert con.execute("SELECT COUNT(*) FROM retiro r JOIN entrega e ON e.id=r.entrega_id WHERE e.estado='reportada' AND r.resultado='retirado'").fetchone()[0] == 18
    assert con.execute("SELECT COUNT(*) FROM testimonio t JOIN entrega e ON e.id=t.entrega_id WHERE e.estado IN ('confirmada','en_disputa','entrega_comprobada')").fetchone()[0] == 54
    assert con.execute("SELECT COUNT(*) FROM caso WHERE estado='resuelto' AND decision IS NOT NULL AND motivo_decision IS NOT NULL AND decidido_por IS NOT NULL AND resuelto IS NOT NULL").fetchone()[0] == 18
    alertas = con.execute("SELECT COUNT(*) FROM alerta_duplicado WHERE nivel='alta'").fetchone()[0]
    assert alertas >= 1
    for ciudad in ("cali", "pereira", "manizales"):
        assert con.execute("SELECT COUNT(*) FROM solicitud s LEFT JOIN alerta_duplicado a ON a.solicitud_id=s.id WHERE s.ciudad=? AND s.estado='recibida' AND a.id IS NULL", (ciudad,)).fetchone()[0] == 6
