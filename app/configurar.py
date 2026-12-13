"""Crea .env con claves locales aleatorias. Uso: python -m app.configurar"""
import os
import secrets

from cryptography.fernet import Fernet

from app.base import RAIZ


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
    main()
