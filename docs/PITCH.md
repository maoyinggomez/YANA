# Cómo explicar YANA en 1 minuto

## La idea en una frase

**Cada apoyo, con prueba de que llegó.** La alcaldía puede demostrar que entregó; el comerciante confirma «sí, me llegó».

Esto le conviene al gobierno: el funcionario honesto tiene pruebas. El reclamo es la excepción, no el centro.

Si alguien recuerda una sola cosa, que sea esa.

## En tres frases (para cualquier persona)

1. El vendedor informal pide el apoyo desde el celular con un formulario corto de 3 pasos, sin cuenta bancaria ni matrícula.
2. Cuando recibe la plata, entrega un código y la app le pregunta: **«¿Le llegó?»**.
3. Si las dos versiones no coinciden, se abre un caso que no cierra ni la alcaldía ni el vendedor: decide un tercero. La ciudadanía ve los totales, sin nombres.

## Lo que NO hay que explicar en el pitch

HMAC, SQLite, idempotencia, bolsas, estados, la vista del semáforo, Croma. Eso va al repositorio. En el video solo cabe una historia.

## Guion del video (75 a 90 segundos)

| Seg. | Pantalla | Se dice |
|---|---|---|
| 0–12 | Tablero → **Datos reales** (el $0 grande y el DANE) | «En Pereira, siete de cada diez personas están en hogares con trabajo informal, y el desempleo subió de 7,5 a 9,6 % tras el sismo. Revisamos 833 contratos por el sismo, sin repetidos; solo uno es para vendedores informales, y en SECOP figura con valor, facturado y pagado en cero pesos. ¿Cuánto les llegó? Nadie lo puede saber.» |
| 12–30 | **Comerciante** → «Pedir un apoyo» (formulario de 3 pasos) | «Rosa vende arepas en Pereira. Pide su apoyo desde el celular en tres pasos, y puede dictar. Recibe un código para ver en qué va.» |
| 30–40 | **Panel** (gestor): la alerta de duplicado | «La app cruza Cali, Pereira y Manizales y avisa si alguien ya recibió. Decide una persona, nunca la máquina.» |
| 40–60 | **Chat** → «¿Le llegó?» → «🎤 Contarlo con mis palabras» | «Rosa no tiene que leer menús. Lo dice con su voz: me llegó la mitad y me cobraron 50 mil. La IA lo entiende y ella confirma. La IA no decide: unas reglas fijas abren el caso y la alcaldía debe probar la entrega.» |
| 60–72 | **Panel** (tercero): «Entrega comprobada» | «Carlos dice que no le llegó, pero su código se usó y hay recibo. Un tercero revisa: entrega comprobada. La app es justa con los dos.» |
| 72–90 | **Tablero** → Demostración | «La ciudadanía ve cuánto se destinó, cuánto llegó y cuánto está en disputa, sin nombres. No basta con entregar la ayuda: hay que demostrar que llegó. YANA.» |

Consejos: graben cada tramo por separado y únanlos. Si un tramo falla, se quita del video. Que se vea la app real, no diapositivas.

## Cómo responde a cada criterio del jurado

| Criterio | Qué mostrar (una línea) |
|---|---|
| Impacto 30 % | Rosa no estaba en ningún registro; ahora tiene código y sabe en qué va |
| Técnica 25 % | Tres archivos de ciudad distintos → un registro; alerta de duplicado; contratos reales de SECOP en un solo registro sin duplicados (4 fuentes de datos.gov.co) |
| Innovación 20 % | La prueba de entrega la tiene el comerciante, no la entidad |
| Viabilidad 15 % | Página liviana, botones grandes, cero datos reales, sin librerías pesadas |
| Pitch 10 % | Una historia: Rosa. Un giro: Carlos |

## Preguntas probables del jurado

- **¿Y si el comerciante miente?** Reclamar no da otro pago. Si su código se usó, hay prueba: el caso de Carlos.
- **¿Y si la alcaldía miente?** Sin código ni firma con testigo, la alcaldía debe probar la entrega. Es el caso de Rosa.
- **¿Qué hace la IA?** Tres cosas, y ninguna decide: (1) entiende lo que el comerciante dice o escribe y él confirma; (2) le resume cada caso al funcionario; (3) explica las cifras públicas en palabras sencillas, con botón para escucharlas. Claude nunca recibe nombres, documentos ni teléfonos. Si falla, quedan los botones.
- **¿Accesibilidad?** Dictar por voz, escuchar los mensajes en voz alta, botones grandes y frases cortas.
- **¿Datos personales?** Son ficticios (`FIC-000123`). Los documentos se guardan como huella, no tal cual. El tablero oculta los grupos de menos de 5.
- **¿Por qué no WhatsApp?** El chat web funciona igual en un celular sencillo. WhatsApp es el siguiente paso, con el mismo flujo.
- **¿Cómo lo adopta el Estado?** Piloto en una ciudad y un programa. La alcaldía opera y la personería hace de tercero.

## Datos reales que pueden citar (todos en la app, con fuente)

- Trabajo informal (DANE, IPM, censo 2018): Pereira 75,4 %, Cali 75,3 %, Manizales 70,4 %.
- Desempleo (DANE, GEIH, área metropolitana), may–jul → ago–oct 2026: Pereira 7,5 → 9,6 %; Cali 8,9 → 9,8 %; Manizales 8,3 → 8,1 %.
- Contrato `CO1.PCCNTR.9915421` (SECOP II, vía Croma): urgencia manifiesta, estado «modificado», valor, facturado y pagado en $0.
- 833 contratos del sismo por $203.704 millones: 1.650 registros de cuatro fuentes de datos.gov.co, 817 repetidos quitados. Cifra parcial.

No digan que el sismo causó todo el desempleo: decir «subió tras el sismo».

## Palabras que NO decir

«Detecta fraude», «somos los únicos», «no les pagaron», «conectado con la alcaldía». Decir mejor: «en disputa», «no encontramos otra plataforma que haga esto», «en datos abiertos aparece en $0», «lista para recibir los datos reales».
