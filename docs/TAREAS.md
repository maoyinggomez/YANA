# Tareas pendientes: funciones, ingreso y pantallas

Rama de trabajo: `claude/eloquent-goodall-74wyeq` (ya tiene todo lo de main). **Nadie sube a main todavía.**

```bash
git fetch origin
git checkout -b marcos-pantallas origin/claude/eloquent-goodall-74wyeq
```

Cada tarea termina cuando pasan las pruebas (`.venv/bin/python -m pytest`) y se probó en el celular (390 px de ancho).
Para no chocar, **cada uno toca solo sus archivos**.

| Quién | Archivos |
|---|---|
| Marcos | `web/tablero.js`, `web/tablero.html`, y en `web/estilos.css` **solo al final del archivo** |
| Claude | `app/`, `tests/`, `web/api.js`, `web/registro.js`, `web/chat.js`, `web/panel.js`, `web/mapa.js`, `web/inicio.js`, `web/apoyos.js`, los demás `.html` |

Si alguien necesita un cambio en un archivo del otro, lo pide por el chat del equipo.

---

## Marcos: pantallas estandarizadas

### M1. ✅ Hecho por Claude: cabecera estándar en todas las páginas
Menú «Mapa · Apoyos · Cuentas · Mi apoyo · Funcionarios», botón «Pedir apoyo» y enlace «Saltar al contenido». Falta el pie común (Marcos).

### M1 (antes). Una sola cabecera y un solo pie en todas las páginas
- Hoy el chat no tiene el menú «Comerciante · Funcionarios · Cuentas» y las demás páginas sí.
- Cabecera idéntica en `index`, `registro`, `chat`, `panel` y `tablero`: franja, logo YANA, menú y la página actual marcada.
- Pie idéntico en todas: «Demostración. Las personas y entregas son ficticias. Los contratos y las cifras del DANE son reales.»
- Primer elemento de cada página: un enlace «Saltar al contenido» (accesibilidad).

### M2. Tipografía y títulos iguales
- Un solo estilo por nivel: `h1` (título de página), `h2` (sección), `h3` (tarjeta).
- Hoy hay títulos en Georgia negrita y otros en Georgia normal, por ejemplo «1. Muéstrele a la persona…» en el panel de entrega.
- Cada página tiene **un** `h1` que dice dónde está la persona: «Solicitud de apoyo», «Mi apoyo», «Ingreso de funcionarios», «Cuentas públicas».

### M3. Botones con el mismo nombre para la misma acción
| Acción | Texto único |
|---|---|
| Ir al paso anterior | «Anterior» |
| Salir de un detalle a la lista | «← Volver a la lista» |
| Abandonar un trámite | «Cancelar» |
| Terminar la sesión | «Cerrar sesión» (panel) / «Usar otro código» (chat; hoy dice «Salir») |
- Botón principal (rojo) a la derecha y secundario a la izquierda, también en el panel.

### M4. Estados vacíos, de carga y de error iguales
- Un mismo bloque para «Cargando…», «No hay nada aquí» y «No hay conexión · Intentar de nuevo».
- Corregir el plural: hoy dice «0 casos esperan su decisión». Debe decir «No hay casos por decidir» (0), «1 caso espera…» (1) y «3 casos esperan…» (más de 1).

### M5. Cabecera del panel según el rol
- Hoy «Cerrar sesión» cae en otra línea según el largo del correo.
- Debe quedar en una fila: rol en negrita y correo debajo a la izquierda, «Cerrar sesión» a la derecha.

### M6. ✅ Hecho por Claude: mapa
Portada nueva con mapa al frente (`web/mapa.js` + `web/inicio.js`): Google con un círculo por ciudad y detalle por estado, o mapa esquemático propio si no hay clave. Capas por estado. Pendiente para Marcos: usar `YanaMapa` también en el tablero, para que haya un solo mapa.

### M6 (antes). Mapa
- Cada ciudad aparece escrita dos veces (Google y la nuestra). En `mapaGoogle` quitar `label` y dejar el punto y `title`.
- El mapa esquemático (sin clave) es un rectángulo. Mejorarlo con la silueta de Valle, Risaralda y Caldas en SVG, sin librerías.

### M7. Revisar al terminar
- Revisión de accesibilidad (axe, WCAG 2 AA) sin errores en las 6 páginas. Ojo: el rojo de marca ya se oscureció a `#b5432d` para llegar a 4,5:1. No volver a `#c94e36`.
- Capturas en celular de cada pantalla para comparar.

---

## Claude: funciones e ingreso

### C0. ✅ Directorio público de apoyos (`apoyos.html`)
Buscador por número o lugar, filtro por ciudad y estado con conteos, tarjetas con qué, cuánto, cuándo, dónde y prueba. Sin nombres ni documentos.

### C1. Ingreso de funcionarios más seguro y estándar
- Bloqueo temporal tras 5 intentos fallidos (mismo mensaje genérico: «Correo o contraseña incorrectos»).
- Aviso antes de que venza la sesión y regreso al mismo lugar después de entrar.
- Enlace «¿Olvidó su contraseña?» con el texto: «Pídala al administrador de su entidad».

### C2. «Consultar mi apoyo» como formulario estándar
- Hoy se escribe el código en una burbuja de chat, con micrófono (no sirve para un código).
- Formulario: código de consulta y los últimos 4 dígitos del celular registrado, con errores junto al campo.
- El código también se puede recuperar con tipo y número de documento más el celular.

### C3. Datos de ejemplo completos para cada rol
- Hoy el tercero entra y no tiene casos. Sembrar un caso ya escalado para que cada rol tenga algo que hacer.

### C4. Comprobante de la solicitud
- Después de enviar: resumen con fecha, código y «Descargar comprobante» (página imprimible, sin documento completo).
