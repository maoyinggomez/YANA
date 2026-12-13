"""Compara la versión de la entidad con la del comerciante. Reglas fijas, sin IA."""
from fastapi import APIRouter

router = APIRouter()
PRUEBAS_FUERTES = ("codigo", "firma_testigo")


def contrastar(entrega, testimonio):
    """Compara las dos versiones. Devuelve (estado, motivos, quien_aporta_pruebas)."""
    if testimonio is None:
        return "sin_respuesta", [], None

    recibio = testimonio.get("recibio")
    cobro = bool(testimonio.get("le_cobraron"))
    if recibio not in ("si", "parcial", "no") and not cobro:
        return "por_aclarar", [], None  # no se entendió: el chat vuelve a preguntar

    motivos = []
    valor = testimonio.get("valor_recibido")
    if recibio == "no":
        motivos.append("no_llego")
    elif recibio == "parcial":
        motivos.append("llego_incompleto")
    elif recibio == "si" and valor is not None and valor < entrega["valor_reportado"]:
        motivos.append("valor_menor")
    if cobro:
        motivos.append("cobro_indebido")

    if not motivos:
        return "confirmada", [], None
    quien = "ambas" if entrega.get("prueba") in PRUEBAS_FUERTES else "entidad"
    return "en_disputa", motivos, quien
