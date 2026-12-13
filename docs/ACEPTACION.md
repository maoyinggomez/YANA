# Pruebas de aceptación: resultados

Revisado el 13 de diciembre de 2026. **71 pruebas automáticas pasan** (`python -m pytest`), y los recorridos se probaron en el navegador.

| Prueba (README, sección 14) | Resultado | Cómo se comprobó |
|---|---|---|
| El comerciante se registra con un formulario estándar y recibe su código | ✅ 3 pasos con barra de avance: tipo de documento (CC, CE, PPT, TI), número, nombres, apellidos, celular; ciudad, barrio, negocio y pérdida; apoyo y autorización Ley 1581. Errores junto a cada campo. Nombres, apellidos y barrio se pueden dictar | Navegador y `test_registro_estandar_guarda_tipo_de_documento` |
| Funcionarios entran con correo y contraseña; el rol sale de la cuenta | ✅ Sin contraseña no se entra, tampoco en la demostración. La demostración muestra tres cuentas de prueba | `test_demo_muestra_cuentas_y_exige_contrasena` |
| Los tres archivos de ciudad cargan al formato común | ✅ | `test_tres_archivos_normalizan_y_reportan_filas_rotas` |
| Mismo documento en Cali y Pereira genera alerta; nadie pierde su registro | ✅ | `test_misma_persona_en_dos_ciudades_alerta_en_ambas` |
| Nombre parecido y nada más en común: sin alerta | ✅ | `test_solo_nombre_no_alerta` |
| No se puede decidir sin motivo | ✅ | `test_no_se_puede_decidir_sin_motivo` |
| No se aprueba más dinero del disponible; la cuenta cuadra | ✅ | `test_no_aprueba_mas_dinero_del_disponible`, `test_la_base_rechaza_una_bolsa_que_no_cuadra` |
| Un código usado no sirve otra vez | ✅ | `test_codigo_un_solo_uso_e_historial`, `test_bloqueo_tras_cinco_intentos` |
| La misma entrega enviada dos veces se guarda una sola | ✅ | `test_envios_simultaneos_guardan_uno` |
| «Sí, completo» → confirmada, sin caso | ✅ | `test_confirmada_y_reclamo_posterior` |
| Rosa: sin código, llegó la mitad y hubo cobro → la entidad debe probar | ✅ | `test_rosa_la_entidad_debe_probar` |
| Carlos: código usado, dice que no llegó → el tercero concluye «entrega comprobada» | ✅ | `test_carlos_el_tercero_decide` |
| Rosa y Carlos listos con un clic desde la portada (modo demostración) | ✅ Historia completa de Carlos recorrida en el navegador | `test_rosa_y_carlos_listos_en_le_llego` |
| Relato que no se entiende → vuelve a preguntar | ✅ | `test_relato_confuso_vuelve_a_preguntar`, `test_frase_inventada_no_sirve` |
| Un reclamo no crea otro pago ni quita el apoyo | ✅ | `test_un_reclamo_no_crea_otro_pago_ni_quita_el_apoyo` |
| La entidad no cierra sola un caso; el operador no ve quién reclamó | ✅ | `test_roles_separados` |
| Grupo de 4 → «menos de 5» en tablero y CSV | ✅ (no hay mapa) | `test_demo_publica_agregados_y_oculta_grupos_pequenos`, `test_cifras_de_grupo_pequeno_no_permiten_reconstruccion`, `test_metricas_del_reto_sin_reconstruir_grupos_pequenos` |
| La respuesta de Rosa cambia la demostración y no los datos reales | ✅ | `test_la_respuesta_de_rosa_cambia_la_demo_y_no_los_datos_reales` |
| Sin conexión a las fuentes, el tablero muestra la copia con su fecha | ✅ | Copias en `datos/`; `test_indicadores_leen_la_copia_sin_datos_de_personas` |
| Si la IA falla, los botones funcionan | ✅ | `test_sin_ia_los_botones_siguen` y navegador |
| Ninguna ruta pública devuelve nombres, documentos, teléfonos ni códigos | ✅ | `test_rutas_publicas_no_incluyen_datos_personales` |
| Peso y carga en 3G simulado (400 kbps, 400 ms) | ✅ Máximo **60 KB** y **3,3 s** (meta: 150 KB y 5 s) | Medido con Chromium |
| Prueba con 3 a 5 vendedores | ⏳ Pendiente: la hace el equipo | — |

## Medición en 3G simulado

| Página | KB transferidos | Carga | Con datos |
|---|---|---|---|
| Inicio | 6 | 0,9 s | 1,4 s |
| Chat | 17 | 1,2 s | 1,7 s |
| Tablero, demostración | 16 | 1,2 s | 2,1 s |
| Tablero, datos reales | 60 | 1,1 s | 3,3 s |
| Panel | 18 | 1,2 s | 2,1 s |

## Métricas de éxito del reto (en el tablero)

1. **Comerciantes en un registro único de las tres ciudades:** personas únicas por documento, por ciudad, y repetidas entre fuentes.
2. **Apoyos que cualquiera puede consultar:** % de entregas con qué, cuánto, cuándo y dónde, y % con confirmación de quien recibió.

## Lo que es simulado

- Personas, solicitudes, entregas y archivos de ciudad: ficticios (Ley 1581).
- WhatsApp: no está; el chat web hace lo mismo en un celular sencillo.
- La IA necesita `ANTHROPIC_API_KEY`. Sin clave, la app usa botones y plantillas.
