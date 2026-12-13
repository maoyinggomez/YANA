import re

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app.seguridad import CUENTA


@pytest.fixture(autouse=True)
def entorno(monkeypatch, tmp_path):
    """Claves y base propias de cada prueba; nunca usa el .env real."""
    valores = {
        "HMAC_KEY": "solo-para-pruebas", "CIFRADO_KEY": Fernet.generate_key().decode(),
        "CLAVE_GESTOR": "g", "CLAVE_OPERADOR": "o", "CLAVE_TERCERO": "t",
        "DB_PATH": str(tmp_path / "prueba.db"), "CARGAR_EJEMPLOS": "0",
        "ANTHROPIC_API_KEY": "", "CROMA_API_KEY": "", "GOOGLE_MAPS_KEY": "", "ACTUALIZAR_DATOS": "0", "SMS_PRUEBA": "1",
    }
    for nombre, valor in valores.items():
        monkeypatch.setenv(nombre, valor)
    from app import fuentes
    monkeypatch.setattr(fuentes, "COPIA", tmp_path / "contratos.json")  # nunca la copia real
    monkeypatch.setattr(fuentes, "COPIA_VIVA", tmp_path / "vivo" / "contratos.json")


@pytest.fixture
def con(entorno):
    from app.base import conectar, crear_tablas
    conexion = conectar()
    crear_tablas(conexion)
    yield conexion
    conexion.close()


@pytest.fixture
def cliente(entorno):
    from app.main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def sesion(cliente):
    """sesion('gestor') devuelve los encabezados de ese rol."""
    def abrir(rol):
        r = cliente.post("/api/sesion", json={"usuario": CUENTA[rol], "clave": rol[0]})
        assert r.status_code == 200 and "token" not in r.json()
        sms = cliente.post("/api/sesion/sms", json={"reto": r.json()["reto"]}).json()
        codigo = re.search(r"\d{6}", sms["sms_prueba"]).group()
        r = cliente.post("/api/sesion/verificar", json={"reto": sms["reto"], "codigo": codigo})
        assert r.status_code == 200
        return {"Authorization": "Bearer " + r.json()["token"]}
    return abrir
