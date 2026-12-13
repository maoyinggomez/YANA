# YANA

**Cada apoyo, con prueba de que llegó.**

GovTech Hackathon 2026 · Track Transparencia · Reto [«Apoyos que se pueden seguir»](https://hack.usecroma.com/retos/apoyos-que-se-pueden-seguir) (MinTIC)

> **Demostración:** las personas, solicitudes y entregas son ficticias (Ley 1581). Los contratos de SECOP y las cifras del DANE son reales.

## El problema, con datos reales

- La GEIH del DANE estimó empleo informal en **44,9 % en Cali A.M., 37,9 % en Pereira A.M. y 34,0 % en Manizales A.M.** para agosto-octubre de 2026. Es contexto laboral de las áreas metropolitanas, no un conteo de vendedores afectados.
- Tras el sismo, el desempleo subió en Pereira de **7,5 % a 9,6 %** y en Cali de **8,9 % a 9,8 %** (DANE, GEIH).
- Unimos en un solo registro, sin duplicados, los contratos que mencionan sismo o terremoto desde el 10 de agosto en las tres ciudades: leímos **1.650 registros** de cuatro fuentes de la API de datos.gov.co (SECOP II, SECOP I, SECOP Integrado y Tienda Virtual), quitamos 817 repetidos y quedan **833 contratos** (656 SECOP II y 177 SECOP I) por $203.704 millones. Es una búsqueda parcial por palabras, no la lista de ayudas entregadas. Un contrato de Pereira para ayudas a vendedores informales registra **$0** en SECOP; no prueba que no se pagó, muestra que el registro público no permite verificar cuánto llegó.

## La solución

1. **El comerciante pide el apoyo** con un formulario estándar de 3 pasos: tipo y número de documento, nombres, apellidos, celular, negocio y autorización de datos (Ley 1581). Puede dictar por voz. No necesita matrícula mercantil ni cuenta bancaria.
2. **Registro único de las tres ciudades:** cruza los archivos de Cali, Pereira y Manizales y avisa de posibles duplicados **antes** de aprobar. Una persona decide, siempre con motivo.
3. **La entrega deja una prueba:** un código de un solo uso que el comerciante da cuando tiene la ayuda en la mano, o una firma con testigo.
4. **«¿Le llegó?»:** el comerciante confirma. Si las versiones no coinciden, se abre un caso. Ni la alcaldía ni el comerciante lo cierran solos: si no hay acuerdo, decide un tercero.
5. **Mapa y directorio públicos:** la portada muestra en un mapa los apoyos de cada ciudad por estado, y «Apoyos» lista cada entrega (qué, cuánto, cuándo, dónde y con qué prueba) con buscador y filtros.
6. **Tablero público** con cifras por ciudad, sin nombres, con descarga en CSV y reporte anónimo de irregularidades.

**Para el gobierno:** el funcionario honesto puede demostrar que entregó. Para la ciudadanía: cuentas que cuadran.

## Inteligencia artificial (Claude), siempre con respaldo

| Dónde | Qué hace | Si falla |
|---|---|---|
| Chat | Entiende «me llegó la mitad y me cobraron 50 mil», escrito o dictado. La persona confirma antes de guardar | Botones |
| Panel | Resume cada caso para el funcionario | Plantilla |
| Tablero | Explica las cifras públicas en palabras sencillas | Cifras en frases cortas |

La IA **no decide nada**: unas reglas fijas contrastan las versiones. Nunca recibe nombres, documentos ni teléfonos, y la frase que cita debe existir en el relato.

## Accesible y liviana

- Dictar por voz y escuchar los mensajes en voz alta.
- Botones grandes, frases cortas y sin errores en la revisión automática de accesibilidad (axe, WCAG 2 AA).
- En 3G simulado: máximo **60 KB** y **3,3 s** por página.

## Métricas del reto (en el tablero)

1. Comerciantes en un registro único de las tres ciudades.
2. Apoyos que cualquiera puede consultar: qué, cuánto, cuándo y dónde, y cuántos confirmó quien recibió.

## Probarla

En la demostración publicada, la portada tiene atajos: **«Sea Rosa»** (entrega sin prueba) y **«Sea Carlos»** (código usado y recibo). Los funcionarios entran con correo y contraseña; la pantalla de ingreso muestra tres cuentas de prueba (alcaldía, punto de entrega y tercero), cada una con su rol.

En su computador (Python 3.9 o más reciente):

```bash
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m app.configurar          # crea .env con claves locales
.venv/bin/uvicorn app.main:app --port 8000  # abra http://localhost:8000
```

- Para la IA, agregue `ANTHROPIC_API_KEY` en `.env`.
- **Los contratos se actualizan solos**: al arrancar y cada 6 horas, la app vuelve a unir las fuentes de datos.gov.co y guarda `datos/vivo/contratos.json` (no va al repositorio). Si el portal falla, sigue con la última copia. Para apagarlo: `ACTUALIZAR_DATOS=0`.
- Para actualizar contratos desde la API oficial de datos.gov.co, ejecute `.venv/bin/python -m app.fuentes --solo-datos-abiertos` (sin clave). Une las cuatro fuentes y quita duplicados (`app/datos_abiertos.py`); cada contrato guarda las fuentes donde aparece y su enlace oficial. La tasa GEIH de informalidad se toma del boletín oficial DANE; desempleo y el detalle del contrato de Pereira se refrescan vía Croma con `.venv/bin/python -m app.croma` y `CROMA_API_KEY`.
- Pruebas: `.venv/bin/python -m pytest`. Resultados de aceptación en [`docs/ACEPTACION.md`](docs/ACEPTACION.md).
- Publicación: `render.yaml` (Render, plan gratuito, con `DEMO_ABIERTA=1`).

## Datos y fuentes

| Fuente | Uso |
|---|---|
| datos.gov.co (API Socrata): SECOP II `jbjy-vk9h`, SECOP I `f789-7hwg`, SECOP Integrado `rpmr-utcd`, Tienda Virtual `rgxm-mmea` | Contratos posteriores al sismo en un solo registro: cada contrato una vez, con sus fuentes y su enlace oficial. Sin datos de contratistas; los objetos se resumen por tema |
| datos.gov.co, en vivo (`app/en_vivo.py`) | Sin descargar las bases: el portal cuenta los contratos por ciudad (SECOP I y II) y suma la ayuda humanitaria de la UNGRD (`2343-nuqp`). Responde en 1 o 2 segundos; se guarda 10 minutos y, si el portal no responde, se sigue con la copia |
| DANE, boletín GEIH ago-oct 2026 | Informalidad laboral actual de las tres áreas metropolitanas |
| Croma: DANE GEIH y SECOP II | Desempleo por ciudad y detalle de un contrato, guardados en una copia con fecha. Respaldo de contratos |

El tablero lee siempre una copia local con su fecha, así que funciona aunque las fuentes no respondan.

### Cómo consolidamos archivos de muestra

La [herramienta OpenRefine](https://openrefine.org/docs) ayuda a normalizar ciudad, fechas y categorías en archivos CSV/JSON, y a revisar posibles duplicados antes de exportar una copia limpia. Las coincidencias se revisan manualmente; la herramienta no verifica quién recibió un apoyo ni crea acceso a registros municipales. Para SECOP, YANA consulta directamente la API de datos.gov.co. Los padrones reales de beneficiarios no están publicados; el prototipo usa archivos ficticios/anonimizados. El [portal de datos abiertos](https://www.datos.gov.co/stories/s/rkeb-yz5f) la presenta como una herramienta de calidad de datos.

## Privacidad

- Documentos y teléfonos guardados como huella (HMAC-SHA256) y cifrados, nunca tal cual.
- Grupos de menos de 5 personas se muestran como «menos de 5», también en el CSV.
- Roles separados: quien entrega no aprueba.
- No se consultan cédulas, antecedentes ni Sisbén, aunque las fuentes lo permitan.

## Límites

- Los registros de ciudad son ficticios: no hay integraciones institucionales en el evento.
- El código reduce el engaño, pero no lo elimina si alguien presiona al comerciante.
- La app muestra lo que reporta la entidad y lo que cuenta la persona; no rastrea el dinero en los bancos.
- WhatsApp sería el siguiente canal; hoy es un chat web que funciona en celulares sencillos.

Documentos: [`docs/PITCH.md`](docs/PITCH.md) (guion del video) · [`docs/REQUERIMIENTOS.md`](docs/REQUERIMIENTOS.md) (diseño completo) · [`docs/CUMPLIMIENTO_RETO.md`](docs/CUMPLIMIENTO_RETO.md) (cada requisito del reto y dónde se cumple) · [`docs/APROPIACION_TIC.md`](docs/APROPIACION_TIC.md) (accesibilidad, enfoque diferencial y propuesta de formación).
