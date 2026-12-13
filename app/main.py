"""Enciende la app: rutas en /api y pantallas de web/ en la raíz."""
import logging
import os
import threading
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from app import (bolsas, casos, contraste, croma, cuentas, duplicados, en_vivo, entregas, fuentes, ia,
                 importar, publico, seguridad, solicitudes)
from app.base import RAIZ, conectar, crear_tablas

seguridad.cargar_env()
registro = logging.getLogger("uvicorn.error")  # sale en la misma consola del servidor


@asynccontextmanager
async def ciclo(_: FastAPI):
    con = conectar()
    try:
        crear_tablas(con)
        protegidos = importar.proteger_nombres(con)  # nombres de cargas viejas que quedaron en claro
        if protegidos:
            registro.info("Se cifraron %d nombres que estaban sin cifrar.", protegidos)
        vacia = con.execute("SELECT 1 FROM programa LIMIT 1").fetchone() is None
        if vacia and os.environ.get("CARGAR_EJEMPLOS") != "0":
            importar.cargar_ejemplos(con)
            if seguridad.demo_abierta():
                importar.cargar_personajes(con)
    finally:
        con.close()
    if os.environ.get("ACTUALIZAR_DATOS", "1") != "0":
        threading.Thread(target=_actualizar_siempre, name="yana-datos", daemon=True).start()
    yield


CADA = 6 * 3600  # segundos entre actualizaciones de los contratos


def _actualizar_siempre() -> None:
    """Al arrancar y cada 6 horas: contratos al día desde datos.gov.co. Si el portal falla, se sigue con la copia."""
    while True:
        con = conectar()
        try:
            n = fuentes.refrescar(con)
            registro.info("Contratos actualizados desde datos.gov.co: %d", n)
        except Exception as e:  # una falla del portal nunca tumba la app
            registro.warning("No se pudieron actualizar los contratos: %s", e)
        finally:
            con.close()
        time.sleep(CADA)


app = FastAPI(title="YANA", lifespan=ciclo)
app.add_middleware(GZipMiddleware, minimum_size=1000)  # los contratos pesan 430 KB sin comprimir


def _error(codigo: str, mensaje: str, estado: int) -> JSONResponse:
    return JSONResponse({"error": {"codigo": codigo, "mensaje": mensaje}}, status_code=estado)


@app.exception_handler(seguridad.ErrorApp)
async def error_app(_: Request, e: seguridad.ErrorApp) -> JSONResponse:
    return _error(e.codigo, e.mensaje, e.estado)


@app.exception_handler(RequestValidationError)
async def error_datos(_: Request, e: RequestValidationError) -> JSONResponse:
    campos = sorted({str(x["loc"][-1]) for x in e.errors()})
    return _error("datos_invalidos", "Revise estos datos: " + ", ".join(campos) + ".", 422)


@app.exception_handler(HTTPException)
async def error_http(_: Request, e: HTTPException) -> JSONResponse:
    mensaje = "No encontramos esa página." if e.status_code == 404 else "No se pudo completar."
    return _error("http_%d" % e.status_code, mensaje, e.status_code)


@app.get("/api/salud")
def salud() -> dict:
    return {"estado": "bien"}


for modulo in (seguridad, solicitudes, entregas, contraste, bolsas, casos, ia,
               importar, duplicados, publico, fuentes, croma, en_vivo, cuentas):
    app.include_router(modulo.router, prefix="/api")

app.mount("/", StaticFiles(directory=str(RAIZ / "web"), html=True), name="web")
