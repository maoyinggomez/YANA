"""Crea .env con claves locales aleatorias. Uso: python -m app.configurar"""
import os
import secrets
import sys

from cryptography.fernet import Fernet

from app.base import RAIZ


def desconectar_app(usuario: str) -> None:
    """Si alguien pierde el celular: python -m app.configurar desconectar gestor"""
    from app.base import anotar, conectar, crear_tablas
    from app.seguridad import cargar_env
    cargar_env()
    con = conectar()
    crear_tablas(con)
    hubo = con.execute("DELETE FROM app_autenticadora WHERE usuario = ?", (usuario,)).rowcount
    hubo += con.execute("DELETE FROM llave_acceso WHERE sujeto = ?", (usuario,)).rowcount
    if hubo:
        anotar(con, "administrador", "app_desconectada", "usuario:" + usuario)
    con.close()
    print("App, cara y huella desconectadas." if hubo else "Ese usuario no tenía nada conectado.")


def main() -> None:
    ruta = RAIZ / ".env"
    if ruta.exists():
        print("Ya existe .env; no se cambió nada.")
        return
    valores = {
        "HMAC_KEY": secrets.token_hex(32),
        "CIFRADO_KEY": Fernet.generate_key().decode(),
        "CLAVE_GESTOR": secrets.token_urlsafe(9),
        "CLAVE_OPERADOR": secrets.token_urlsafe(9),
        "CLAVE_TERCERO": secrets.token_urlsafe(9),
    }
    lineas = []
    for linea in (RAIZ / ".env.example").read_text(encoding="utf-8").splitlines():
        nombre = linea.partition("=")[0]
        lineas.append(nombre + "=" + valores.get(nombre, ""))
    descriptor = os.open(str(ruta), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as archivo:
        archivo.write("\n".join(lineas) + "\n")
    print("Se creó .env. Las claves de demostración están ahí.")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "desconectar":
        desconectar_app(sys.argv[2])
    else:
        main()
