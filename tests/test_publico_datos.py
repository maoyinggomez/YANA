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
    assert resumen[0] == {"ciudad": "cali", "contratos": 2, "valor": 40}


def test_reporte_requiere_tipo_y_descripcion(cliente):
    for body in ({"ciudad":"cali", "tipo":"", "descripcion":"texto"}, {"ciudad":"cali", "tipo":"otro", "descripcion":"  "}):
        assert cliente.post("/api/publico/reportes", json=body).status_code == 422


def test_ejemplos_coherentes(cliente, con, sesion):
    from app import seguridad
    from app.importar import TAMANOS, cargar_ejemplos
    cargar_ejemplos(con)
    for ciudad in ("cali", "pereira", "manizales"):
        t = TAMANOS[ciudad]
        p = con.execute("SELECT * FROM programa WHERE ciudad=?", (ciudad,)).fetchone()
        # TODAS las entregas reportadas, no solo las pendientes de respuesta
        retirado, reportadas = con.execute(
            "SELECT SUM(e.valor_reportado), COUNT(*) FROM semaforo_entrega v JOIN entrega e ON e.id=v.entrega_id "
            "WHERE v.ciudad=?", (ciudad,)).fetchone()
        aprobado = con.execute(
            "SELECT SUM(e.valor_aprobado) FROM entrega e JOIN solicitud s ON s.id=e.solicitud_id "
            "WHERE s.ciudad=? AND e.estado='por_retirar'", (ciudad,)).fetchone()[0]
        assert (p["retirado"], p["aprobado_sin_retirar"], reportadas) == (retirado, aprobado, sum(t[:4]))
        grupos = dict(con.execute("SELECT grupo, COUNT(*) FROM semaforo_entrega WHERE ciudad=? GROUP BY grupo",
                                  (ciudad,)).fetchall())
        assert grupos == dict(zip(("confirmados", "pendientes", "en_disputa", "resueltos"), t))
    assert con.execute("SELECT COUNT(*) FROM retiro WHERE resultado='retirado'").fetchone()[0] == \
        sum(sum(t[:4]) for t in TAMANOS.values())
    # ninguna solicitud sin decidir tiene entrega
    assert con.execute("SELECT COUNT(*) FROM entrega e JOIN solicitud s ON s.id=e.solicitud_id "
                       "WHERE s.estado!='aprobada'").fetchone()[0] == 0
    for tabla in ("solicitud", "entrega"):
        for fila in con.execute("SELECT codigo_cifrado FROM " + tabla):
            assert seguridad.descifrar(fila[0])
    lista = cliente.get("/api/gestor/solicitudes", headers=sesion("gestor")).json()
    pendientes = [s for s in lista if s["estado"] in ("recibida", "en_revision")]
    assert sum(s["apta_lote"] for s in pendientes) == 18
    con_alerta = [s for s in pendientes if not s["apta_lote"]]
    # Alma Ríos y los duplicados de ejemplo que siguen sin revisar
    from app.importar import DUPLICADOS_EJEMPLO
    abiertos = sorted(["pereira"] + [c for _, _, c, revisar in DUPLICADOS_EJEMPLO if not revisar])
    assert sorted(s["ciudad"] for s in con_alerta) == abiertos
    assert con_alerta[0]["alertas"][0]["nivel"] == "alta"
    for caso in cliente.get("/api/gestor/casos", headers=sesion("gestor")).json():
        assert cliente.post("/api/gestor/casos/%d/resumen" % caso["id"], headers=sesion("gestor")).status_code == 200


def test_misma_persona_en_dos_ciudades_alerta_en_ambas(cliente, sesion):
    for n, ciudad in enumerate(("cali", "pereira")):
        cliente.post("/api/solicitudes", json={
            "autoriza": True, "nombre": "Alba", "documento": "FIC-000900", "telefono": "FIC-900000%d" % n,
            "ciudad": ciudad, "tipo_negocio": "ropa", "tipo_apoyo": "capital_semilla",
            "clave_idempotencia": "doble-%s" % ciudad})
    lista = cliente.get("/api/gestor/solicitudes", headers=sesion("gestor")).json()
    assert [s["alertas"][0]["nivel"] for s in lista] == ["alta", "alta"]


def test_rosa_no_esta_en_ningun_registro(cliente, con, sesion):
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    cliente.post("/api/solicitudes", json={
        "autoriza": True, "nombre": "Rosa", "documento": "FIC-000123", "telefono": "FIC-3000001",
        "ciudad": "pereira", "tipo_negocio": "comidas", "tipo_apoyo": "capital_semilla",
        "clave_idempotencia": "registro-rosa"})
    lista = cliente.get("/api/gestor/solicitudes", headers=sesion("gestor")).json()
    rosa = [s for s in lista if s["nombre"] == "Rosa"][0]
    assert rosa["alertas"] == [] and rosa["en_censo"] is False and rosa["apta_lote"]


def test_metricas_del_reto_sin_reconstruir_grupos_pequenos(cliente, con):
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    m = cliente.get("/api/publico/demostracion").json()["metricas"]
    r, a = m["registro_unico"], m["apoyos"]
    assert [c["ciudad"] for c in r["por_ciudad"]] == ["cali", "pereira", "manizales"]
    # Alma Ríos y otras cinco personas están en un archivo y piden por chat en otra ciudad: 5 o más, se publica exacto
    assert isinstance(r["repetidas_entre_fuentes"], int) and r["repetidas_entre_fuentes"] >= 5
    assert isinstance(r["personas_unicas"], int) and "registros" not in r
    c = m["complementarios"]
    # Duplicados: los revisados que no se aprobaron se frenaron antes de entregar; los demás siguen en revisión
    assert c["duplicados_detectados"] >= 5 and c["duplicados_frenados"] >= 3
    assert c["duplicados_revisados"] < c["duplicados_detectados"]
    # Reportes ciudadanos de ejemplo, algunos ya con respuesta
    assert c["reportes_recibidos"] >= 5 and 0 < c["reportes_con_estado_actualizado"] < c["reportes_recibidos"]
    # Una persona en dos ciudades cuenta en ambas: la suma por ciudad supera el total
    assert sum(c["personas"] for c in r["por_ciudad"]) > r["personas_unicas"]
    assert a["reportados"] == a["consultables"] and 0 < a["confirmados_por_quien_recibe"] < a["reportados"]


def test_contratos_dicen_su_plataforma_y_si_vienen_de_croma(cliente, con, monkeypatch, tmp_path):
    from app import fuentes
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "no.json")
    filas = [{"id_contrato": "secop_i:1", "ciudad": "Cali"}, {"id_contrato": "secop_ii:2", "ciudad": "Cali"},
             {"id_contrato": "CO1.PCCNTR.3", "ciudad": "Cali"}]
    fuentes.guardar_contratos(con, filas, fuente=fuentes.FUENTE_CROMA)
    d = cliente.get("/api/publico/contratos").json()
    assert d["origen"] == "croma"
    assert sorted(c["plataforma"] for c in d["contratos"]) == ["SECOP I", "SECOP II", "SECOP II"]
    assert d["por_plataforma"] == {"SECOP I": 1, "SECOP II": 2}


def test_config_publica_entrega_solo_la_clave_del_mapa(cliente, monkeypatch):
    monkeypatch.setenv("GOOGLE_MAPS_KEY", "clave-mapa")
    monkeypatch.setenv("CROMA_API_KEY", "secreta-croma")
    r = cliente.get("/api/publico/config")
    assert r.json() == {"google_maps_key": "clave-mapa", "whatsapp": "573197239643"}
    assert "secreta-croma" not in r.text
    monkeypatch.setenv("GOOGLE_MAPS_KEY", "")
    assert cliente.get("/api/publico/config").json()["google_maps_key"] is None


def test_directorio_de_apoyos_sin_datos_personales(cliente, con):
    from app import importar
    importar.cargar_ejemplos(con)
    r = cliente.get("/api/publico/apoyos").json()
    assert r["total"] > 20 and len(r["apoyos"]) == 24
    texto = str(r["apoyos"])
    for prohibido in ("FIC-", "nombre", "documento", "barrio", "telefono"):
        assert prohibido not in texto
    a = r["apoyos"][0]
    assert set(a) == {"numero", "ciudad", "estado", "estado_texto", "que", "valor", "fecha", "lugar", "prueba", "prueba_texto", "tipo", "fuente", "quien_da", "como_llega"}
    cali = cliente.get("/api/publico/apoyos", params={"ciudad": "cali", "estado": "en_disputa"}).json()
    assert cali["apoyos"] and all(x["ciudad"] == "cali" and x["estado"] == "en_disputa" for x in cali["apoyos"])
    uno = cliente.get("/api/publico/apoyos", params={"q": "#%d" % a["numero"]}).json()
    assert [x["numero"] for x in uno["apoyos"]] == [a["numero"]]


def test_cada_contrato_lleva_a_su_pagina_oficial_de_secop(cliente):
    from app import fuentes
    assert fuentes.enlace_oficial("secop_i:26-4-14862015-13783721", {}) == "https://www.contratos.gov.co/consultas/detalleProceso.do?numConstancia=26-4-14862015"
    assert fuentes.enlace_oficial("secop_ii:CO1.PCCNTR.1", {"CO1.PCCNTR.1": "https://community.secop.gov.co/x"}) == "https://community.secop.gov.co/x"
    assert fuentes.enlace_oficial("otro:1", {}) == ""
    r = cliente.get("/api/publico/contratos").json()
    for c in r["contratos"]:
        assert c["enlace_oficial"].startswith(("https://www.contratos.gov.co/", "https://community.secop.gov.co/")), c["id_contrato"]


def test_personal_gestiona_reportes_y_la_persona_ve_el_avance(cliente, sesion, con):
    """RF-26 y HU-08: solo el personal autorizado ve y cambia el reporte; queda en la bitácora."""
    codigo = cliente.post("/api/publico/reportes", json={"ciudad": "pereira", "tipo": "demora", "descripcion": "Caso ficticio"}).json()["codigo"]
    assert cliente.get("/api/gestor/reportes").status_code == 401
    assert cliente.get("/api/gestor/reportes", headers=sesion("operador")).status_code == 403
    gestor = sesion("gestor")
    lista = cliente.get("/api/gestor/reportes", headers=gestor).json()
    rid = lista[0]["id"]
    assert lista[0]["estado"] == "recibido" and codigo not in json.dumps(lista)
    assert cliente.post("/api/gestor/reportes/%d" % rid, json={"estado": "en_revision"}, headers=gestor).status_code == 200
    assert cliente.get("/api/publico/reporte", headers={"X-Codigo": codigo}).json()["estado"] == "en_revision"
    assert cliente.post("/api/gestor/reportes/%d" % rid, json={"estado": "atendido"}, headers=gestor).status_code == 422
    r = cliente.post("/api/gestor/reportes/%d" % rid, json={"estado": "atendido", "respuesta": "Revisamos el punto de entrega."}, headers=gestor)
    assert r.status_code == 200 and r.json()["actualizado"]
    publico = cliente.get("/api/publico/reporte", headers={"X-Codigo": codigo}).json()
    assert publico["estado"] == "atendido" and publico["respuesta"] == "Revisamos el punto de entrega."
    c = cliente.get("/api/publico/demostracion").json()["metricas"]["complementarios"]
    assert c["reportes_recibidos"] == 1 and c["reportes_con_estado_actualizado"] == 1
    acciones = [f[0] for f in con.execute("SELECT accion FROM bitacora WHERE referencia = ?", ("reporte:%d" % rid,))]
    assert acciones == ["reporte_en_revision", "reporte_atendido"]


def test_directorio_filtra_por_tipo_fuente_y_periodo(cliente, con):
    """RF-18 y RF-22: filtros por ciudad, tipo de apoyo, fuente y periodo, con fecha y origen."""
    from app import importar
    importar.cargar_ejemplos(con)
    r = cliente.get("/api/publico/apoyos?ciudad=cali").json()
    assert r["actualizado_al"] and r["origen"]
    assert r["opciones"]["fuentes"] == ["Fondo Solidario de Cali (ejemplo)"]
    from collections import Counter
    todos = cliente.get("/api/publico/apoyos", params={"ciudad": "cali", "cuantos": 60}).json()["apoyos"]
    meses = Counter(a["fecha"][:7] for a in todos if a["tipo"] == "capital_semilla")
    periodo = max(meses, key=meses.get)  # con 5 o más: menos se ocultan (NEG-07)
    f = cliente.get("/api/publico/apoyos", params={"ciudad": "cali", "fuente": "Fondo Solidario de Cali (ejemplo)",
                                                   "tipo": "capital_semilla", "periodo": periodo, "cuantos": 60}).json()
    assert f["total"] > 0 and all(a["fecha"].startswith(periodo) and a["tipo"] == "capital_semilla" for a in f["apoyos"])
    assert cliente.get("/api/publico/apoyos", params={"tipo": "arriendo"}).json()["total"] > 0  # los ejemplos varían el tipo
    assert cliente.get("/api/publico/apoyos", params={"tipo": "otro"}).json()["total"] == 0
    assert cliente.get("/api/publico/apoyos", params={"fuente": "Otra"}).json()["total"] == 0


def test_analisis_neg09_reenviar_un_reporte_no_lo_duplica(cliente, con):
    cuerpo = {"ciudad": "cali", "tipo": "demora", "descripcion": "Caso ficticio", "clave_idempotencia": "rep-prueba-1"}
    a = cliente.post("/api/publico/reportes", json=cuerpo).json()
    b = cliente.post("/api/publico/reportes", json=cuerpo).json()
    assert a["codigo"] == b["codigo"]
    assert con.execute("SELECT COUNT(*) FROM reporte_ciudadano").fetchone()[0] == 1


def test_analisis_neg06_intento_sin_permiso_queda_en_bitacora(cliente, sesion, con):
    assert cliente.get("/api/gestor/reportes", headers=sesion("operador")).status_code == 403
    fila = con.execute("SELECT actor, referencia FROM bitacora WHERE accion='intento_sin_permiso'").fetchone()
    assert fila and fila[0] == "operador@demo.yana.co" and "/api/gestor/reportes" in fila[1]


def test_analisis_neg07_filtro_con_menos_de_5_no_muestra_filas(cliente, con):
    from app import importar
    importar.cargar_ejemplos(con)
    todas = cliente.get("/api/publico/apoyos", params={"ciudad": "cali", "cuantos": 60}).json()
    dos = [a["numero"] for a in todas["apoyos"][:2]]
    otro = con.execute("INSERT INTO programa (ciudad, nombre, fecha_limite, destinado) VALUES ('cali','Programa pequeño','2099-01-01',0)").lastrowid
    con.execute("UPDATE solicitud SET programa_id=? WHERE id IN (SELECT solicitud_id FROM entrega WHERE id IN (?,?))", (otro, dos[0], dos[1]))
    r = cliente.get("/api/publico/apoyos", params={"fuente": "Programa pequeño"}).json()
    assert r["apoyos"] == [] and r["pocos"] == "menos de 5"
    assert cliente.get("/api/publico/apoyos", params={"q": str(dos[0])}).json()["apoyos"][0]["numero"] == dos[0]  # la propia sí


def test_enfoque_diferencial_opcional_cifrado_y_solo_en_totales(cliente, con):
    """Las preguntas de enfoque diferencial son opcionales, se guardan cifradas y solo salen en totales."""
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    base = {"autoriza": True, "nombre": "Luz Prueba", "telefono": "FIC-3000777", "ciudad": "cali",
            "tipo_negocio": "comidas", "tipo_apoyo": "insumos"}
    sin = cliente.post("/api/solicitudes", json=dict(base, documento="FIC-000777", clave_idempotencia="enfoque-sin-1"))
    assert sin.status_code == 201  # sin responder nada
    con_enf = cliente.post("/api/solicitudes", json=dict(
        base, documento="FIC-000778", telefono="FIC-3000778", clave_idempotencia="enfoque-con-1",
        enfoque={"genero": "mujer", "etnia": "indigena", "rural": "si"}))
    assert con_enf.status_code == 201
    malo = cliente.post("/api/solicitudes", json=dict(
        base, documento="FIC-000779", telefono="FIC-3000779", clave_idempotencia="enfoque-malo-1", enfoque={"genero": "x"}))
    assert malo.status_code == 422
    guardado = con.execute("SELECT enfoque_cifrado FROM solicitud ORDER BY id DESC LIMIT 1").fetchone()[0]
    assert guardado and "mujer" not in guardado and "indigena" not in guardado  # cifrado
    assert con.execute("SELECT enfoque_cifrado FROM solicitud WHERE clave_idempotencia = 'enfoque-sin-1'").fetchone()[0] is None
    e = cliente.get("/api/publico/demostracion").json()["metricas"]["enfoque_diferencial"]
    assert [g["clave"] for g in e["grupos"]] == ["mujeres", "jovenes", "mayores", "etnicas", "discapacidad", "rurales"]
    for g in e["grupos"] + [e["total"]]:
        for k in ("solicitudes", "aprobadas", "confirmadas"):
            assert g[k] == 0 or g[k] == "menos de 5" or g[k] >= 5
    mujeres = e["grupos"][0]
    assert isinstance(mujeres["solicitudes"], int) and mujeres["solicitudes"] >= 5
    assert "fic-" not in json.dumps(e).lower()


def test_comerciante_fuera_de_registros_queda_identificado(cliente, con):
    """Criterio de impacto: quien no estaba en ningún archivo queda en el registro único y lo ve al consultar."""
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    antes = cliente.get("/api/publico/demostracion").json()["metricas"]["registro_unico"]["nuevas_fuera_de_archivos"]
    r = cliente.post("/api/solicitudes", json={"autoriza": True, "nombre": "Nueva Prueba", "documento": "FIC-000901",
                                                "telefono": "FIC-3000901", "ciudad": "pereira", "tipo_negocio": "comidas",
                                                "tipo_apoyo": "insumos", "clave_idempotencia": "fuera-archivos-1"})
    assert r.status_code == 201 and r.json()["estado"] == "en_revision"  # la mira una persona, no se rechaza
    mio = cliente.get("/api/mi-apoyo", headers={"X-Codigo": r.json()["codigo"]}).json()
    assert mio["registro_unico_desde"] and "registro único" in mio["pasaporte"][0]["texto"]
    despues = cliente.get("/api/publico/demostracion").json()["metricas"]["registro_unico"]["nuevas_fuera_de_archivos"]
    assert isinstance(despues, int) and despues >= 5 and (not isinstance(antes, int) or despues == antes + 1)


def test_a_quien_llega_forma_de_venta_y_familias(cliente, con):
    """A quién afecta: ambulantes, puestos fijos y tenderos, y cuántas personas viven del negocio."""
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    base = {"autoriza": True, "nombre": "Vende Prueba", "ciudad": "manizales", "tipo_negocio": "comidas",
            "tipo_apoyo": "insumos"}
    ok = cliente.post("/api/solicitudes", json=dict(base, documento="FIC-000951", telefono="FIC-3000951",
                                                     clave_idempotencia="forma-venta-1", forma_venta="ambulante", personas_hogar="6_mas"))
    assert ok.status_code == 201, ok.text
    assert cliente.post("/api/solicitudes", json=dict(base, documento="FIC-000952", telefono="FIC-3000952",
                                                       clave_idempotencia="forma-venta-2", forma_venta="otra")).status_code == 422
    fila = con.execute("SELECT forma_venta, personas_hogar FROM solicitud WHERE clave_idempotencia = 'forma-venta-1'").fetchone()
    assert tuple(fila) == ("ambulante", "6_mas")
    q = cliente.get("/api/publico/demostracion").json()["metricas"]["a_quien_llega"]
    assert [g["clave"] for g in q["formas"]] == ["ambulante", "estacionario", "tienda"]
    for g in q["formas"]:
        for k in ("solicitudes", "aprobadas", "confirmadas"):
            assert g[k] == 0 or g[k] == "menos de 5" or g[k] >= 5
    assert isinstance(q["familias"]["personas_que_dependen_al_menos"], int) and q["familias"]["personas_que_dependen_al_menos"] >= 6


def test_descargas_csv_publica_y_registro_unico_sin_datos_personales(cliente, con, sesion):
    """Metas del reto: entregas consultables en CSV y un registro único interoperable, sin datos personales."""
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    pub = cliente.get("/api/publico/apoyos.csv?ciudad=cali")
    assert pub.status_code == 200 and pub.text.splitlines()[0].startswith("numero,ciudad,estado_texto,que,valor,fecha,lugar")
    filas = pub.text.strip().splitlines()[1:]
    assert len(filas) == cliente.get("/api/publico/apoyos?ciudad=cali").json()["total"] and all(",cali," in f for f in filas)
    assert cliente.get("/api/gestor/registro-unico.csv").status_code in (401, 403)
    assert cliente.get("/api/gestor/registro-unico.csv", headers=sesion("operador")).status_code == 403
    reg = cliente.get("/api/gestor/registro-unico.csv", headers=sesion("gestor"))
    assert reg.status_code == 200
    lineas = reg.text.strip().splitlines()
    assert lineas[0].startswith("id_seudonimo,ciudades,fuentes") and len(lineas) > 100
    assert any(",si" in l for l in lineas[1:])  # personas en más de una fuente
    for texto in (pub.text, reg.text):
        assert "FIC-" not in texto and "Alma" not in texto and "Luz" not in texto
    assert con.execute("SELECT 1 FROM bitacora WHERE accion = 'registro_unico_descargado'").fetchone()


def test_cada_programa_dice_quien_da_y_como_llega(cliente, con):
    """Quién pone la plata y cómo le llega a la persona, sin exigir cuenta bancaria."""
    from app import importar
    importar.cargar_ejemplos(con)
    d = cliente.get("/api/publico/demostracion").json()
    for c in d["ciudades"]:
        assert c["programas"] and all(p["quien_da_texto"] != "Sin dato" and p["como_llega_texto"] != "Sin dato" for p in c["programas"])
    cali = next(c for c in d["ciudades"] if c["ciudad"] == "cali")
    assert "no necesita cuenta bancaria" in cali["programas"][0]["como_llega_texto"]
    a = cliente.get("/api/publico/apoyos").json()["apoyos"][0]
    assert a["quien_da"] == "Alcaldía" and a["como_llega"] != "Sin dato"
    assert "quien_da" in cliente.get("/api/publico/apoyos.csv").text.splitlines()[0]


def test_graficos_para_la_ciudadania_solo_totales(cliente, con):
    """Pestaña de gráficos: dinero por etapa, respuestas por ciudad, entregas por semana y por tipo. Solo totales."""
    from app.importar import cargar_ejemplos
    cargar_ejemplos(con)
    g = cliente.get("/api/publico/graficos").json()
    assert g["demostracion"] is True and g["actualizado_al"]
    assert [c["ciudad"] for c in g["ciudades"]] == ["cali", "pereira", "manizales"]
    for c in g["ciudades"]:
        e = c["etapas"]  # cada etapa cabe en la anterior
        assert e["destinado"] >= e["aprobado"] >= e["entregado"] >= e["confirmado"] > 0
        assert set(c["respuestas"]) == {"confirmados", "pendientes", "en_disputa", "resueltos"}
    semanas = g["por_semana"]
    assert semanas == sorted(semanas, key=lambda s: s["semana"]) and len(semanas) >= 3
    total = con.execute("SELECT COUNT(*) FROM retiro WHERE resultado = 'retirado'").fetchone()[0]
    assert sum(s["entregas"] for s in semanas if isinstance(s["entregas"], int)) <= total
    assert all(s["entregas"] == "menos de 5" or s["entregas"] == 0 or s["entregas"] >= 5 for s in semanas)
    assert {t["tipo"] for t in g["por_tipo"]} == {"capital_semilla", "insumos", "arriendo"}
    rep = g["reportes"]  # reportes ciudadanos: solo totales
    assert rep["recibidos"] >= 5 and 0 < rep["con_respuesta"] <= rep["recibidos"]
    texto = cliente.get("/api/publico/graficos").text
    assert "FIC-" not in texto and "nombre" not in texto
