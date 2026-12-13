# Cumplimiento del reto «Apoyos que se pueden seguir»

Revisión, línea por línea, de los requisitos del reto (MinTIC, GovTech 2026) contra lo que hace YANA hoy.
Estado: ✅ cumple · 🟡 cumple en parte (se explica qué falta) · ⛔ no aplica en el hackathon.

Cómo se verificó: 143 pruebas automáticas (Python 3.11 y 3.9), revisión de accesibilidad WCAG 2 A/AA sin fallas en todas las páginas y en el panel, recorrido completo en el navegador con base nueva y prueba sin conexión.

## Requerimientos funcionales

| Req. | Qué pide | Estado | Dónde está |
|---|---|---|---|
| RF-01 | Registro por canal sencillo (web liviana o mensajería) | 🟡 | Web liviana (`registro.html`) y chat (`chat.html`), con nota de voz. WhatsApp sin integración (enlaces wa.me): línea de atención, «avisarle a otro comerciante», compartir una entrega, aviso del gestor a la persona y guardar el código. No hay bot porque el reto dice que no hay integraciones habilitadas. |
| RF-02 | Celular de gama baja y conectividad limitada | ✅ | Sin librerías ni frameworks (≈216 KB todo el frontend). Las páginas abren sin señal y avisan; el formulario conserva lo escrito y no duplica si se envía otra vez (clave de idempotencia). |
| RF-03 | Asociar a Manizales, Pereira o Cali | ✅ | Campo ciudad obligatorio; la base solo acepta esas tres. |
| RF-04 | Información mínima; datos ficticios | ✅ | Documento, celular, nombre, ciudad, barrio, negocio, pérdida y apoyo. Acepta formato real y lo protege: documento solo como huella HMAC; nombre y celular cifrados. Demo con números que no existen (`0000…`, `300 000 …`, `FIC-…`). |
| RF-05 | Identificador de seguimiento sin publicar identidad | ✅ | Código `TC-XXXX-XXXX`; se guarda solo su huella. |
| RF-06 | Consultar el estado | ✅ | `chat.html` con el código. |
| RF-07 | Cambios de estado y motivo | ✅ | Pasos (solicitud, aprobación, entrega, «¿llegó?»), motivo de la decisión, fecha de cada paso y **última actualización**. |
| RF-08 | Consolidar las tres ciudades en un registro interoperable | ✅ | Tablas `persona` + `registro_fuente`; carga CSV o JSON; exporta CSV. |
| RF-09 | Incorporar fuentes públicas, municipales, nacionales | ✅ | Archivos de cada ciudad, SECOP I y II, SECOP Integrado, Tienda Virtual, UNGRD, DANE GEIH. |
| RF-10 | Contemplar Formulario Único, Tablero Unificado, Fondo Solidario de Cali, paquetes de Manizales y Pereira | 🟡 | Los programas de ejemplo se llaman Fondo Solidario de Cali y paquetes de Pereira y Manizales (con la etiqueta «ejemplo»). El Formulario Único y el Tablero Unificado no son públicos: se cargan como archivo cuando la entidad los entregue. |
| RF-11 | datos.gov.co (Socrata, CSV, JSON) y DANE GEIH | ✅ | `app/datos_abiertos.py`, consultas en vivo (`app/en_vivo.py`), informalidad GEIH en `app/croma.py`. |
| RF-12 | Procedencia y fecha de cada conjunto | ✅ | Cada contrato trae fuente(s), enlace oficial y fecha de copia; cada archivo cargado guarda quién, cuándo, filas leídas y cargadas (`carga_fuente`). |
| RF-13 | Detectar posibles duplicidades antes de la entrega | ✅ | `app/duplicados.py`: alertas alta, media y baja entre archivos y solicitudes. |
| RF-14 | Revisar y resolver coincidencias | ✅ | La solicitud con alerta no entra a lotes; una persona decide con motivo. La alerta guarda quién la revisó, cuándo y qué decidió, y queda en la bitácora. |
| RF-15 | Apoyo con tipo, monto, fecha y lugar | ✅ | `entrega` + `retiro`. |
| RF-16 | Vínculo apoyo–solicitud por identificador no público | ✅ | `entrega.solicitud_id` interno; el público ve solo el número de entrega. |
| RF-17 | Estado e hitos del ciclo | ✅ | Pasaporte de fechas y bitácora que no se edita ni se borra. |
| RF-18 | Trazabilidad por ciudad, fuente, tipo y periodo | ✅ | Directorio público con filtros de ciudad, estado, tipo de apoyo, fuente (programa) y mes. |
| RF-19 | Distinguir solicitado, aprobado y entregado | ✅ | Estados separados; el tablero solo cuenta como confirmado lo que confirma quien recibe. |
| RF-20 | Tablero público agregado por ciudad | ✅ | `tablero.html`; grupos de menos de 5 se ocultan. |
| RF-21 | Qué, cuánto, cuándo y dónde | ✅ | Tarjetas del directorio y cifras del tablero. |
| RF-22 | Filtros por ciudad, periodo, tipo y fuente | ✅ | Ver RF-18. |
| RF-23 | Fecha de actualización y origen | ✅ | En contratos, UNGRD, DANE y en el directorio de entregas. |
| RF-24 | Reporte ciudadano por canal sencillo | ✅ | Botón «Reportar algo irregular» en el tablero. |
| RF-25 | Confirmación con identificador, sin exponer a quien reporta | ✅ | Código `RP-…`; no se piden datos personales. |
| RF-26 | Personal autorizado revisa y gestiona reportes | ✅ | Panel → «Reportes ciudadanos»: recibido → en revisión → atendido o cerrado, con respuesta. La persona ve el avance con su código. Cada cambio queda en la bitácora. |
| RF-27 | Separar lo público de lo interno | ✅ | Rutas `/publico/*` sin sesión; `/gestor`, `/operador` y `/tercero` exigen rol. |
| RF-28 | Personal actualiza estados, entregas y reportes | ✅ | Gestor (solicitudes, reclamos, reportes, cargas), operador (entregas), tercero (casos). |
| RF-29 | Consolidado entre ciudades y fuentes, con incompletos e inconsistentes | ✅ | Panel → «Registro consolidado»: por fuente y ciudad, fecha de corte, filas rechazadas con su motivo, incompletos, repetidos dentro de la fuente y en otras fuentes, alertas sin revisar. |
| RF-30 | Recorrido completo | ✅ | Registro → consolidado → alerta → entrega → consulta → tablero y reporte. Probado de punta a punta. |

## Requerimientos no funcionales

| Req. | Estado | Cómo |
|---|---|---|
| RNF-01 Sin datos reales en la demo | ✅ | Personas ficticias; números que no existen. |
| RNF-02 Publicación agregada | ✅ | Grupos de menos de 5 ocultos; sin nombres, documentos, barrios ni negocios en lo público (lo verifican pruebas). Nombres de personas en SECOP se reemplazan por «Entidad contratante». |
| RNF-03 Ley 1581 | ✅ | Autorización explícita, mínimo de datos, cifrado, huellas HMAC. |
| RNF-04 Ley 1712 | ✅ | Datos públicos abiertos con fuente y enlace oficial. CSV descargable de las cifras por ciudad y de cada entrega (qué, cuánto, cuándo, dónde, fuente y prueba), con los mismos filtros de pantalla. |
| RNF-05 Gama baja | ✅ | Ver RF-02. |
| RNF-06 Conectividad limitada | 🟡 | Las páginas abren sin señal (se pide primero la versión nueva, así no queda la vieja) y se avisa. Enviar sin señal y sincronizar después queda por definir, como dice el reto. |
| RNF-07 Lenguaje sencillo | ✅ | Frases cortas, voz, botones grandes. Botón «Ayuda» en todas las páginas: letra grande, alto contraste, subrayar enlaces, texto espaciado, escuchar la página y preguntas frecuentes. |
| A quién afecta (reto) | ✅ | El registro pregunta cómo vende (ambulante, puesto fijo o tienda) y cuántas personas viven del negocio. «Cuentas» muestra la tabla «¿A quién le llega?» y cuántas personas dependen de los negocios registrados (solo totales de 5 o más). |
| Meta 1: registro único e interoperable | ✅ | Cruce de las tres ciudades y del chat; cada persona caracterizada. El gestor descarga el registro único en CSV, una fila por persona con un identificador seudónimo, sin nombre, documento ni celular; la descarga queda en la bitácora. Meta numérica por definir con la entidad. |
| Meta 2: apoyos consultables públicamente | ✅ | Porcentaje de entregas con qué, cuánto, cuándo y dónde, y de las confirmadas por quien recibe. Línea base: se fija con la primera carga real de cada alcaldía. Meta por definir con la entidad. |
| Enfoque diferencial (MinTIC) | ✅ | Paso opcional en el registro (género, edad, etnia, discapacidad, zona rural), cifrado y sin efecto en la decisión; tabla por grupo en «Cuentas», solo totales de 5 o más. Ver [`APROPIACION_TIC.md`](APROPIACION_TIC.md). |
| RNF-08 Canal familiar | ✅ | Web liviana y chat; WhatsApp como puerta de entrada y para avisar y compartir (ver RF-01). |
| RNF-09 Interoperabilidad CSV y JSON | ✅ | Carga de CSV (`;` o `,`) y JSON con columnas distintas por ciudad. |
| RNF-10 Calidad de datos | ✅ | Filas rechazadas, incompletos, repetidos y fechas de corte a la vista (RF-29); comparación en vivo con datos.gov.co. |
| RNF-11 Acceso interno restringido | ✅ | Sesión con rol; un rol no hereda de otro. |
| RNF-12 Mantenibilidad | ✅ | Fuentes y programas nuevos se cargan como archivo; nombres de columnas flexibles. |
| RNF-13 Sin compra | ✅ | Software libre; no requiere contratación. |
| RNF-14 IA responsable | ✅ | La IA sugiere y resume; siempre decide una persona; no recibe datos personales. |

## Historias de usuario

| HU | Estado | Nota |
|---|---|---|
| HU-01 Registrar | ✅ | Tres ciudades, campos mínimos, código al final. |
| HU-02 Consultar | ✅ | Estado más reciente y «última actualización»; solo con el código. |
| HU-03 Consolidar | ✅ | «Registro consolidado» del panel. |
| HU-04 Duplicados | ✅ | Se presentan como posibles; las ve solo el gestor. |
| HU-05 Entrega | ✅ | Tipo, valor, fecha y lugar; confirmada aparte de aprobada. |
| HU-06 Tablero | ✅ | Por ciudad, con fecha y fuente. |
| HU-07 Reportar | ✅ | Tres toques y un texto; código de seguimiento. |
| HU-08 Gestionar reportes | ✅ | Solo personal autorizado; recepción y estado de revisión. |
| HU-09 Cobertura y resultados | ✅ | Por ciudad y fuente; lo observado separado de las metas, que dicen «por definir». Se cita la cifra del reto (7.263 unidades productivas en Cali) solo como referencia. |

## Lo que no depende del equipo

- Bot real de WhatsApp: requiere la cuenta de la entidad (regla 8 del reto: no hay integraciones habilitadas).
- Formulario Único de Afectación Económica y Tablero Unificado de Afectaciones: no están publicados; YANA los recibe como archivo.
- La UNGRD publica su reporte solo hasta el 31-12-2025; YANA lo dice en pantalla en vez de inventar cifras de 2026.

## Análisis de la historia «seguimiento de una solicitud de apoyo»

| Escenario | Estado | Cómo |
|---|---|---|
| POS-01 a POS-03 | ✅ | Registro con código, consulta con estado y última actualización, consolidado por ciudad, fuente y fecha de corte. |
| POS-04, NEG-05, EDGE-01 | ✅ | La coincidencia es una alerta para revisión; nunca rechaza ni une personas sola, y no se publica. |
| POS-05, NEG-08, RN-04, RN-05 | ✅ | Solicitud, aprobación y entrega son estados distintos; el tablero solo cuenta entregas reportadas y confirmadas. |
| POS-06, POS-07 | ✅ | Tablero con fecha y fuente; el reporte recibe código y solo lo ve el personal autorizado. |
| POS-08, EDGE-12 | ✅ | Páginas livianas que abren sin señal; el formulario no se duplica al reenviar. |
| NEG-01 a NEG-03 | ✅ | Mensajes de qué corregir; código inexistente con respuesta neutral; sin código no se ve ningún caso. |
| NEG-04, EDGE-11 | ✅ | Las filas con errores no se cargan y quedan anotadas con su motivo; cargar dos veces el mismo archivo no repite registros. |
| NEG-06 | ✅ | Un cambio sin permiso se rechaza y el intento queda en la bitácora (quién y qué ruta). |
| NEG-07, EDGE-10 | ✅ | Grupos de menos de 5 se ocultan, también cuando un filtro del directorio deja menos de 5 entregas. |
| NEG-09 | ✅ | Reenviar el formulario o un reporte por falla de red no crea otro: devuelve el mismo código. |
| NEG-10 | ✅ | Sin bot de WhatsApp: web liviana y chat; el código se guarda en WhatsApp con un toque. |
| EDGE-08 | ✅ | Un valor desconocido se muestra como «Sin valor reportado», nunca como 0. |
| EDGE-02, 03, 07, 09, 13, 14 | 🟡 | Dependen de reglas que el reto deja por definir (unidad de elegibilidad, compatibilidad entre programas, entregas por partes, reversiones, traslados, cierre de programas). |

## Agregado el 13-12-2026

| Tema | Estado | Cómo |
|---|---|---|
| Quién da el apoyo y cómo llega | ✅ | Cada programa dice quién lo da (alcaldía, gobernación, nación, privado) y cómo llega (billetera digital sin cuenta bancaria, efectivo, transferencia, en especie). En Cuentas, en cada entrega pública y en el CSV. |
| Formación TIC (MinTIC) | ✅ | Al terminar el registro, invitación opcional a aprender a vender por WhatsApp, cobrar con el celular o llevar las cuentas. |
| Cuenta con rostro sin datos reales | ✅ | El rostro es opcional (Ley 1581). En la demostración el servidor rechaza caras reales y solo acepta un «rostro de prueba» inventado a partir del celular ficticio; no se descarga la librería facial. Fuera de la demo, la cámara solo se descarga (8 MB) si la persona la elige. |
| Cuenta para pedir el apoyo | ✅ | «Pedir apoyo» pide entrar o crear la cuenta (celular y contraseña; rostro opcional) y vuelve al formulario. Quien no puede crearla recibe ayuda por WhatsApp. Consultar con el código no exige cuenta. |
