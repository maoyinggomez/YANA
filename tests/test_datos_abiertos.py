"""Integración de datos abiertos: un solo registro por contrato, con trazabilidad de fuentes."""
import json

from app import datos_abiertos as d


def _r(llave, fuente, **c):
    base = {"nombre_entidad": "Entidad", "ciudad": "Pereira", "fecha_de_firma": "2026-09-01", "valor_del_contrato": 100,
            "estado_contrato": "Celebrado", "objeto_del_contrato": "Atención a afectados por el sismo", "enlace_oficial": ""}
    base.update(c)
    return d._registro(llave, fuente, **base)


def test_ciudades_escritas_de_varias_formas_quedan_iguales():
    assert d.ciudad("SANTIAGO DE CALI") == d.ciudad("cali") == d.ciudad("Santiago de Cali Distrito Especial") == "Cali"
    assert d.ciudad("PEREIRA") == "Pereira" and d.ciudad("Dosquebradas") is None


def test_solo_cuentan_los_contratos_del_sismo():
    assert d.es_del_sismo("AYUDAS POR EL SISMO") and d.es_del_sismo("situación social pos terremotopromoviendo")
    assert not d.es_del_sismo("obras sismorresistentes") and not d.es_del_sismo("norma sismo resistente NSR-10")


def test_un_contrato_en_varias_fuentes_queda_una_vez_con_sus_fuentes():
    registros = [
        _r("secop_ii:CO1.PCCNTR.1", d.SECOP_II, enlace_oficial="https://community.secop.gov.co/a"),
        _r("secop_ii:CO1.PCCNTR.1", d.INTEGRADO, valor_del_contrato=80),           # misma llave, otra fuente, otro valor
        _r("secop_ii:CO1.PCCNTR.1", d.SECOP_II),                                    # repetido en la misma fuente
        _r("secop_i:26-4-1-77", d.SECOP_I, constancia="26-4-1"),
        _r("secop_i:26-4-1-77", d.SECOP_I, constancia="26-4-1"),                    # SECOP I lo publica dos veces
        _r("secop_i:26-4-1", d.INTEGRADO, constancia="26-4-1"),                     # el Integrado usa solo la constancia
        _r("secop_ii:CO1.PCCNTR.2", d.INTEGRADO, ciudad="Bogotá"),                  # otra ciudad
        _r("secop_ii:CO1.PCCNTR.3", d.SECOP_II, objeto_del_contrato="Obras sismorresistentes"),
    ]
    registros[-2]["ciudad"] = d.ciudad("Bogotá")
    contratos, informe = d.unir(registros)
    contratos = sorted(contratos, key=lambda c: c["id_contrato"], reverse=True)
    assert [c["id_contrato"] for c in contratos] == ["secop_ii:CO1.PCCNTR.1", "secop_i:26-4-1-77"]
    uno = contratos[0]
    assert uno["fuentes"] == ["SECOP II (datos.gov.co)", "SECOP Integrado (datos.gov.co)"]
    assert uno["valor_del_contrato"] == 100 and uno["otros_valores"] == [{"fuente": "SECOP Integrado (datos.gov.co)", "valor": 80}]
    assert uno["enlace_oficial"] == "https://community.secop.gov.co/a"
    assert contratos[1]["plataforma"] == "SECOP I" and len(contratos[1]["fuentes"]) == 2
    assert informe["repetidos_en_la_misma_fuente"] == 2 and informe["repetidos_entre_fuentes"] == 2
    assert informe["fuera_de_las_tres_ciudades"] == 1 and informe["no_son_del_sismo"] == 1
    assert informe["valores_distintos_entre_fuentes"] == 1 and informe["contratos_unicos"] == 2


def test_constancia_con_varias_adjudicaciones_se_une_por_valor():
    registros = [_r("secop_i:26-4-9-1", d.SECOP_I, constancia="26-4-9", valor_del_contrato=5),
                 _r("secop_i:26-4-9-2", d.SECOP_I, constancia="26-4-9", valor_del_contrato=7),
                 _r("secop_i:26-4-9", d.INTEGRADO, constancia="26-4-9", valor_del_contrato=7)]
    contratos, _ = d.unir(registros)
    assert sorted(c["id_contrato"] for c in contratos) == ["secop_i:26-4-9-1", "secop_i:26-4-9-2"]


def test_si_secop_falla_no_se_guarda_media_copia_pero_una_fuente_extra_si_puede_fallar():
    import pytest
    def caido():
        raise OSError("sin red")
    bien = lambda: [_r("secop_ii:CO1.PCCNTR.1", d.SECOP_II)]
    with pytest.raises(OSError):
        d.integrar(clave_croma="", lectores={d.SECOP_II: caido, d.SECOP_I: bien})
    r = d.integrar(clave_croma="", lectores={d.SECOP_II: bien, d.TIENDA: caido})
    assert r["informe"]["contratos_unicos"] == 1
    assert "Tienda Virtual del Estado (datos.gov.co)" in r["informe"]["fuentes_que_fallaron"]


def test_la_consulta_pagina_hasta_el_final(monkeypatch):
    paginas = []
    class Resp:
        def __init__(self, n): self.n = n
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def read(self): return json.dumps([{"i": k} for k in range(self.n)]).encode()
    def abrir(req, timeout):
        paginas.append(req.full_url)
        return Resp(d.POR_PAGINA if len(paginas) < 3 else 5)
    monkeypatch.setattr(d, "urlopen", abrir)
    assert len(list(d.consultar("x", "a", "b", "c"))) == 2 * d.POR_PAGINA + 5
    assert "%24offset=2000" in paginas[2] and paginas[0].startswith("https://www.datos.gov.co/resource/x.json?")


def test_la_copia_publicada_es_la_integrada_y_sin_duplicados():
    from app.base import RAIZ
    copia = json.loads((RAIZ / "datos" / "contratos_datos_gov.json").read_text(encoding="utf-8"))
    llaves = [c["id_contrato"] for c in copia["contratos"]]
    assert len(llaves) == len(set(llaves))
    assert copia["informe"]["contratos_unicos"] <= len(llaves)
    assert all(c.get("fuentes") for c in copia["contratos"] if not c.get("conservar"))


class _Resp:
    def __init__(self, datos): self.datos = datos
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def read(self): return json.dumps(self.datos).encode()


def test_en_vivo_pide_solo_conteos_y_suma_por_ciudad(monkeypatch, cliente):
    from app import en_vivo
    en_vivo._memoria.clear()
    pedidas = []
    def abrir(req, timeout):
        pedidas.append(req.full_url)
        if d.SECOP_II in req.full_url:
            return _Resp([{"ciudad": "CALI", "n": "10", "ultima": "2026-12-01T00:00:00"}, {"ciudad": "Santiago de Cali", "n": "2"}, {"ciudad": "Pereira", "n": "5"}])
        return _Resp([{"municipio_entidad": "Pereira", "n": "3", "ultima": "2026-12-05T00:00:00"}])
    monkeypatch.setattr(en_vivo, "urlopen", abrir)
    r = cliente.get("/api/publico/en-vivo/contratos").json()
    assert r["en_vivo"] and r["total"] == 20
    assert r["ciudades"][0] == {"ciudad": "Cali", "secop_ii": 12, "secop_i": 0, "ultima_firma": "2026-12-01"}
    assert all("count%28distinct" in u and "%24group=" in u for u in pedidas)  # el portal cuenta: no se baja la base
    cliente.get("/api/publico/en-vivo/contratos")
    assert len(pedidas) == 2  # la segunda vez sale de la memoria


def test_en_vivo_dice_cuando_el_portal_no_responde(monkeypatch, cliente):
    from app import en_vivo
    en_vivo._memoria.clear()
    monkeypatch.setattr(en_vivo, "urlopen", lambda req, timeout: (_ for _ in ()).throw(OSError("sin red")))
    r = cliente.get("/api/publico/en-vivo/ungrd").json()
    assert r["en_vivo"] is False and "no respondió" in r["motivo"]
    assert "ungrd" not in en_vivo._memoria  # una falla no se guarda


def test_ungrd_sin_datos_del_sismo_lo_dice(monkeypatch, cliente):
    from app import en_vivo
    en_vivo._memoria.clear()
    def abrir(req, timeout):
        if "min%28fecha%29" in req.full_url:
            return _Resp([{"desde": "2025-01-01T00:00:00.000", "hasta": "2025-12-31T00:00:00.000"}])
        return _Resp([])
    monkeypatch.setattr(en_vivo, "urlopen", abrir)
    r = cliente.get("/api/publico/en-vivo/ungrd").json()
    assert r["publicado"] is False and r["datos_hasta"] == "2025-12-31"


def test_ungrd_con_datos_suma_por_ciudad(monkeypatch, cliente):
    from app import en_vivo
    en_vivo._memoria.clear()
    def abrir(req, timeout):
        if "min%28fecha%29" in req.full_url:
            return _Resp([{"desde": "2026-01-01T00:00:00.000", "hasta": "2026-12-01T00:00:00.000"}])
        return _Resp([{"municipio": "PEREIRA", "reportes": "2", "familias": "40", "kits_alimento": "100", "kits_aseo": "50", "valor": "2500000.5"}])
    monkeypatch.setattr(en_vivo, "urlopen", abrir)
    r = cliente.get("/api/publico/en-vivo/ungrd").json()
    assert r["publicado"] and r["ciudades"][0]["ciudad"] == "Pereira" and r["ciudades"][0]["valor"] == 2500000


def test_la_app_se_actualiza_sola_en_una_copia_aparte(monkeypatch, con, cliente):
    from app import fuentes
    base = [{"id_contrato": "secop_ii:VIEJO", "ciudad": "Pereira", "valor_del_contrato": 1, "objeto_del_contrato": "sismo"}]
    fuentes.guardar_contratos(con, base)
    assert fuentes.copia_vigente() == fuentes.COPIA
    nuevo = [dict(_r("secop_ii:NUEVO", d.SECOP_II), fuentes=["SECOP II (datos.gov.co)"], plataforma="SECOP II")]
    monkeypatch.setattr(d, "integrar", lambda clave_croma=None: {"contratos": nuevo, "informe": {"contratos_unicos": 1}})
    assert fuentes.refrescar(con) == 1
    assert fuentes.copia_vigente() == fuentes.COPIA_VIVA
    r = cliente.get("/api/publico/contratos").json()
    assert [c["id_contrato"] for c in r["contratos"]][0] == "secop_ii:NUEVO" and r["integracion"]["contratos_unicos"] == 1
    assert json.loads(fuentes.COPIA.read_text(encoding="utf-8"))["contratos"][0]["id_contrato"] == "secop_ii:VIEJO"  # la del repositorio no se toca


def test_si_el_portal_falla_la_copia_viva_no_se_toca(monkeypatch, con):
    import pytest
    from app import fuentes
    def caido(clave_croma=None):
        raise OSError("sin red")
    monkeypatch.setattr(d, "integrar", caido)
    with pytest.raises(OSError):
        fuentes.refrescar(con)
    assert not fuentes.COPIA_VIVA.exists()


def test_las_consultas_https_usan_certificados_de_certifi():
    import ssl
    import certifi
    import app.base
    contexto = ssl._create_default_https_context()
    assert contexto.verify_mode == ssl.CERT_REQUIRED and contexto.check_hostname
    assert len(contexto.get_ca_certs()) >= len(ssl.create_default_context(cafile=certifi.where()).get_ca_certs())


def test_valores_en_pesos_enteros_cero_valido_y_tope_de_paginas(monkeypatch):
    """Integridad de contratos: sin float, el 0 no se reemplaza y el tope de páginas no se oculta."""
    from app import datos_abiertos as d
    assert d.entero("12345678901234567") == 12345678901234567  # con float se perdía precisión
    assert d.entero("0") == 0 and d.entero("") is None and d.entero("abc") is None and d.entero("1500.00") == 1500
    assert d._primero(0, 900) == 0 and d._primero(None, 900) == 900

    r = d.integrar(clave_croma="", lectores={d.SECOP_II: lambda: (d.INCOMPLETAS.add(d.SECOP_II), [])[1],
                                              d.SECOP_I: lambda: [], d.TIENDA: lambda: (_ for _ in ()).throw(OSError("caído"))})
    est = r["informe"]["estado_por_fuente"]
    assert est[d.NOMBRE_FUENTE[d.SECOP_II]].startswith("parcial") and est[d.NOMBRE_FUENTE[d.SECOP_I]] == "completa"
    assert est[d.NOMBRE_FUENTE[d.TIENDA]].startswith("falló") and r["informe"]["completa"] is False


def test_consultar_marca_incompleta_al_llegar_al_tope(monkeypatch):
    from app import datos_abiertos as d
    import io, json as _json
    monkeypatch.setattr(d, "MAXIMO", 4)
    monkeypatch.setattr(d, "POR_PAGINA", 2)
    monkeypatch.setattr(d, "urlopen", lambda req, timeout=0: io.BytesIO(_json.dumps([{"a": 1}, {"a": 2}]).encode()))
    d.INCOMPLETAS.clear()
    assert len(list(d.consultar("x", "a", "1=1", "a"))) == 4
    assert "x" in d.INCOMPLETAS
