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
