/* TestimonioCo - Panel por rol: gestor, operador y tercero (sin innerHTML) */
(function () {
  "use strict";

  var CLAVE_SESION = "tc_sesion_panel";
  var el = window.TC.el;
  var limpiar = window.TC.limpiar;

  var mensajesPanel = document.getElementById("mensajes-panel");
  var seccionIngreso = document.getElementById("seccion-ingreso");
  var formIngreso = document.getElementById("form-ingreso");
  var selUsuario = document.getElementById("sel-usuario");
  var inpClave = document.getElementById("inp-clave");
  var btnIngresar = document.getElementById("btn-ingresar");

  var barraSesion = document.getElementById("barra-sesion");
  var sesionRol = document.getElementById("sesion-rol");
  var sesionNombre = document.getElementById("sesion-nombre");
  var btnRecargar = document.getElementById("btn-recargar");
  var btnSalir = document.getElementById("btn-salir");

  var vistaGestor = document.getElementById("vista-gestor");
  var vistaOperador = document.getElementById("vista-operador");
  var vistaTercero = document.getElementById("vista-tercero");

  var gTabSol = document.getElementById("g-tab-solicitudes");
  var gTabLotes = document.getElementById("g-tab-lotes");
  var gTabCasos = document.getElementById("g-tab-casos");
  var gTabFuentes = document.getElementById("g-tab-fuentes");
  var gPanelSol = document.getElementById("g-panel-solicitudes");
  var gPanelLotes = document.getElementById("g-panel-lotes");
  var gPanelCasos = document.getElementById("g-panel-casos");
  var gPanelFuentes = document.getElementById("g-panel-fuentes");

  var listaEntregasOperador = document.getElementById("lista-entregas-operador");
  var listaCasosTercero = document.getElementById("lista-casos-tercero");

  var sesion = null;
  var solicitudesCache = [];
  var programasCache = [];
  var pestanaGestor = "solicitudes";
  var clavesIdemEntregas = {};

  function mostrarMensaje(tipo, texto) {
    limpiar(mensajesPanel);
    if (!texto) return;
    var clase = tipo === "exito" ? "mensaje-exito" : "mensaje-error";
    mensajesPanel.appendChild(el("div", { className: clase, role: "alert" }, texto));
  }

  function manejarError(err) {
    if (err && err.estado === 401 && err.codigo === "sin_sesion") {
      cerrarSesion("Su sesión venció. Inicie sesión de nuevo.");
      return;
    }
    mostrarMensaje("error", (err && err.mensaje) || "No se pudo completar la acción.");
  }

  function guardarSesion(s) {
    sesion = s;
    try {
      sessionStorage.setItem(CLAVE_SESION, JSON.stringify(s));
    } catch (_) {}
  }

  function cargarSesion() {
    try {
      var raw = sessionStorage.getItem(CLAVE_SESION);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function cerrarSesion(mensaje) {
    sesion = null;
    solicitudesCache = [];
    programasCache = [];
    try {
      sessionStorage.removeItem(CLAVE_SESION);
    } catch (_) {}
    barraSesion.classList.add("oculto");
    vistaGestor.classList.add("oculto");
    vistaOperador.classList.add("oculto");
    vistaTercero.classList.add("oculto");
    seccionIngreso.classList.remove("oculto");
    inpClave.value = "";
    if (mensaje) mostrarMensaje("error", mensaje);
    else limpiar(mensajesPanel);
  }

  function datoFicha(titulo, valor) {
    return el("div", { className: "ficha-dato" }, [
      el("dt", {}, titulo),
      el("dd", {}, valor || "Sin dato")
    ]);
  }

  function mismaCiudad(a, b) {
    return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  }

  function textoPrograma(p, incluirCiudad) {
    var prefijo = incluirCiudad ? (window.TC.etiquetaCiudad(p.ciudad) + " · ") : "";
    return prefijo + (p.nombre || "Programa") + " — Sin asignar: " + window.TC.formatoPesos(p.sin_asignar);
  }

  function construirDatosPruebaCaso(c) {
    var items = [
      datoFicha("Prueba de entrega", window.TC.etiquetaPruebaEntrega(c.prueba_entrega)),
      datoFicha("Recibo o acta", c.recibo || "Ninguno"),
      datoFicha("Motivo sin código", c.motivo_sin_codigo || (c.prueba_entrega === "ninguna" ? "Sin dato" : "No aplica")),
      datoFicha("Lugar de entrega", c.lugar || "Sin dato"),
      datoFicha("Fecha de entrega", c.fecha_entrega ? window.TC.formatoFecha(c.fecha_entrega) : "Sin fecha")
    ];
    if (c.le_cobraron) {
      items.push(datoFicha(
        "Cobro reportado",
        c.valor_cobrado != null ? window.TC.formatoPesos(c.valor_cobrado) : "Sí, sin valor"
      ));
    }
    return items;
  }

  function abrirVistaDeRol() {
    if (!sesion) return;
    seccionIngreso.classList.add("oculto");
    barraSesion.classList.remove("oculto");
    sesionRol.textContent = "Rol: " + sesion.rol;
    sesionNombre.textContent = sesion.nombre || sesion.rol;

    vistaGestor.classList.toggle("oculto", sesion.rol !== "gestor");
    vistaOperador.classList.toggle("oculto", sesion.rol !== "operador");
    vistaTercero.classList.toggle("oculto", sesion.rol !== "tercero");

    cargarDatosDeRol();
  }

  function cargarDatosDeRol() {
    if (!sesion) return;
    if (sesion.rol === "gestor") {
      cargarGestor();
    } else if (sesion.rol === "operador") {
      cargarOperador();
    } else if (sesion.rol === "tercero") {
      cargarTercero();
    }
  }

  /* ===================== VISTA GESTOR ===================== */
  function cambiarPestanaGestor(cual) {
    pestanaGestor = cual;
    var tabs = [
      { id: "solicitudes", tab: gTabSol, panel: gPanelSol },
      { id: "lotes", tab: gTabLotes, panel: gPanelLotes },
      { id: "casos", tab: gTabCasos, panel: gPanelCasos },
      { id: "fuentes", tab: gTabFuentes, panel: gPanelFuentes }
    ];
    for (var i = 0; i < tabs.length; i++) {
      var activa = tabs[i].id === cual;
      tabs[i].tab.setAttribute("aria-selected", activa ? "true" : "false");
      tabs[i].panel.classList.toggle("oculto", !activa);
    }
  }

  async function cargarGestor() {
    limpiar(gPanelSol);
    limpiar(gPanelLotes);
    limpiar(gPanelCasos);
    gPanelSol.appendChild(el("p", {}, "Cargando solicitudes y programas..."));
    gPanelLotes.appendChild(el("p", {}, "Cargando programas..."));
    gPanelCasos.appendChild(el("p", {}, "Cargando casos..."));
    dibujarPanelFuentes();

    try {
      var resProgSol = await Promise.all([
        window.API.listarProgramasGestor(sesion.token),
        window.API.listarSolicitudesGestor(sesion.token)
      ]);
      programasCache = resProgSol[0];
      solicitudesCache = resProgSol[1];
      dibujarSolicitudesGestor(solicitudesCache, programasCache);
      dibujarLotesGestor(solicitudesCache, programasCache);
    } catch (err) {
      limpiar(gPanelSol);
      limpiar(gPanelLotes);
      manejarError(err);
    }

    try {
      var listaCasos = await window.API.listarCasosGestor(sesion.token);
      dibujarCasosGestor(listaCasos);
    } catch (err) {
      limpiar(gPanelCasos);
      manejarError(err);
    }
  }

  function dibujarSolicitudesGestor(lista, programas) {
    limpiar(gPanelSol);
    gPanelSol.appendChild(el("h2", {}, "Solicitudes registradas (" + lista.length + ")"));

    if (lista.length === 0) {
      gPanelSol.appendChild(el("div", { className: "tarjeta" }, "No hay solicitudes por revisar."));
      return;
    }

    var listaProgramas = Array.isArray(programas) ? programas : [];

    for (var i = 0; i < lista.length; i++) {
      (function (s) {
        var alertas = Array.isArray(s.alertas) ? s.alertas : [];
        var tieneAlertas = alertas.length > 0;
        var card = el("article", { className: tieneAlertas ? "tarjeta tarjeta-aviso" : "tarjeta" });

        card.appendChild(el("div", { className: "grupo-botones", style: "margin-top:0" }, [
          el("span", { className: "insignia insignia-primaria" }, "Solicitud #" + s.id),
          el("span", { className: s.estado === "aprobada" ? "insignia insignia-confirmada" : "insignia" }, window.TC.etiquetaEstado(s.estado)),
          s.apta_lote
            ? el("span", { className: "insignia insignia-confirmada" }, "Apta para lote")
            : el("span", { className: "insignia insignia-aviso" }, "Revisión individual")
        ]));

        card.appendChild(el("dl", { className: "ficha-datos" }, [
          datoFicha("Nombre", s.nombre || "Sin dato"),
          datoFicha("Ciudad", window.TC.etiquetaCiudad(s.ciudad)),
          datoFicha("Barrio", s.barrio || "Sin dato"),
          datoFicha("Negocio", s.tipo_negocio || "Sin dato"),
          datoFicha("Pérdida", s.perdida || "Sin dato"),
          datoFicha("Tipo de apoyo", s.tipo_apoyo || "Sin dato")
        ]));

        if (s.en_censo === false) {
          card.appendChild(el("p", { className: "aviso-inline", role: "note" },
            "No aparece en los registros. Esto no es motivo de rechazo."
          ));
        }

        if (tieneAlertas) {
          var cajaAlertas = el("div", { className: "tarjeta", style: "margin-top:0.5rem" }, [
            el("h3", {}, "Alertas de posible duplicado"),
            el("p", { className: "ayuda" }, "Una alerta no rechaza ni acusa. Revise antes de decidir.")
          ]);
          var ul = el("ul");
          for (var j = 0; j < alertas.length; j++) {
            var a = alertas[j];
            var fuentes = Array.isArray(a.fuentes) ? a.fuentes.join(", ") : (a.fuentes || "");
            ul.appendChild(el("li", {}, [
              el("strong", {}, "Nivel " + (a.nivel || "revisión") + ": "),
              a.motivo || "Coincidencia detectada.",
              fuentes ? " (Fuentes: " + fuentes + ")" : ""
            ]));
          }
          cajaAlertas.appendChild(ul);
          card.appendChild(cajaAlertas);
        }

        if (s.estado === "recibida" || s.estado === "en_revision") {
          var detalles = el("details", {}, [el("summary", {}, "Decidir esta solicitud")]);
          var form = el("form", { noValidate: true, style: "margin-top:0.75rem" });
          var selDec = el("select", { id: "dec-" + s.id }, [
            el("option", { value: "aprobada" }, "Aprobada"),
            el("option", { value: "en_revision" }, "En revisión"),
            el("option", { value: "no_aprobada" }, "No aprobada")
          ]);

          var progsCiudad = [];
          for (var pIdx = 0; pIdx < listaProgramas.length; pIdx++) {
            if (mismaCiudad(listaProgramas[pIdx].ciudad, s.ciudad)) {
              progsCiudad.push(listaProgramas[pIdx]);
            }
          }

          var selProg = el("select", { id: "prog-" + s.id });
          if (progsCiudad.length === 0) {
            selProg.appendChild(el("option", { value: "" }, "No hay programas en " + window.TC.etiquetaCiudad(s.ciudad)));
          } else {
            for (var k = 0; k < progsCiudad.length; k++) {
              var prog = progsCiudad[k];
              selProg.appendChild(el("option", {
                value: String(prog.id),
                selected: s.programa_id != null && String(prog.id) === String(s.programa_id)
              }, textoPrograma(prog, false)));
            }
          }

          var inpVal = el("input", { id: "val-" + s.id, type: "number", min: "0", step: "10000", value: "1000000" });
          var txtMotivo = el("textarea", { id: "mot-" + s.id, placeholder: "Explique el motivo de su decisión." });

          var campoProg = el("div", { className: "campo" }, [
            el("label", { htmlFor: "prog-" + s.id }, "Programa (" + window.TC.etiquetaCiudad(s.ciudad) + ")"),
            selProg
          ]);
          var campoVal = el("div", { className: "campo" }, [
            el("label", { htmlFor: "val-" + s.id }, "Valor aprobado (en pesos)"),
            inpVal
          ]);

          function actualizarVisibilidadAprobacion() {
            var aprueba = selDec.value === "aprobada";
            campoProg.classList.toggle("oculto", !aprueba);
            campoVal.classList.toggle("oculto", !aprueba);
          }
          selDec.addEventListener("change", actualizarVisibilidadAprobacion);
          actualizarVisibilidadAprobacion();

          form.appendChild(el("div", { className: "fila-campos" }, [
            el("div", { className: "campo" }, [el("label", { htmlFor: "dec-" + s.id }, "Decisión"), selDec]),
            campoProg
          ]));
          form.appendChild(campoVal);
          form.appendChild(el("div", { className: "campo" }, [
            el("label", { htmlFor: "mot-" + s.id }, "Motivo (obligatorio)"),
            txtMotivo
          ]));
          var btnGuardar = el("button", { type: "submit", className: "btn" }, "Guardar decisión");
          form.appendChild(btnGuardar);

          form.addEventListener("submit", async function (ev) {
            ev.preventDefault();
            var motivo = txtMotivo.value.trim();
            if (!motivo) {
              mostrarMensaje("error", "Escriba un motivo para decidir.");
              return;
            }
            var decision = selDec.value;
            var programaId = decision === "aprobada" ? parseInt(selProg.value, 10) : null;
            var valor = decision === "aprobada" ? parseInt(inpVal.value, 10) : null;
            if (decision === "aprobada" && (isNaN(programaId) || programaId <= 0)) {
              mostrarMensaje("error", "Seleccione un programa disponible para aprobar.");
              return;
            }
            if (decision === "aprobada" && (isNaN(valor) || valor <= 0)) {
              mostrarMensaje("error", "Escriba un valor mayor a cero para aprobar.");
              return;
            }
            btnGuardar.disabled = true;
            limpiar(mensajesPanel);
            try {
              await window.API.decidirSolicitud(sesion.token, s.id, {
                decision: decision,
                motivo: motivo,
                programa_id: programaId,
                valor: valor
              });
              mostrarMensaje("exito", "Decisión guardada para la solicitud #" + s.id + ".");
              await cargarGestor();
            } catch (err) {
              btnGuardar.disabled = false;
              manejarError(err);
            }
          });

          detalles.appendChild(form);
          card.appendChild(detalles);
        }

        gPanelSol.appendChild(card);
      })(lista[i]);
    }
  }

  function dibujarLotesGestor(lista, programas) {
    limpiar(gPanelLotes);
    gPanelLotes.appendChild(el("h2", {}, "Aprobación por lotes"));
    gPanelLotes.appendChild(el("p", {}, "Primero elija el programa. Solo entran solicitudes aptas de esa ciudad."));

    var listaProgramas = Array.isArray(programas) ? programas : [];
    if (listaProgramas.length === 0) {
      gPanelLotes.appendChild(el("div", { className: "tarjeta" }, "No hay programas disponibles para aprobar lotes."));
      return;
    }

    function aptasDeCiudad(ciudad) {
      var salida = [];
      for (var i = 0; i < lista.length; i++) {
        var s = lista[i];
        var sinAlertas = !Array.isArray(s.alertas) || s.alertas.length === 0;
        if (
          s.apta_lote &&
          sinAlertas &&
          (s.estado === "recibida" || s.estado === "en_revision") &&
          mismaCiudad(s.ciudad, ciudad)
        ) {
          salida.push(s);
        }
      }
      return salida;
    }

    var form = el("form", { className: "tarjeta", noValidate: true });

    /* 1. Elegir programa primero */
    var idInicial = listaProgramas[0].id;
    for (var p0 = 0; p0 < listaProgramas.length; p0++) {
      if (aptasDeCiudad(listaProgramas[p0].ciudad).length > 0) {
        idInicial = listaProgramas[p0].id;
        break;
      }
    }

    var selProg = el("select", { id: "lote-prog" });
    for (var p1 = 0; p1 < listaProgramas.length; p1++) {
      var pr = listaProgramas[p1];
      selProg.appendChild(el("option", {
        value: String(pr.id),
        selected: String(pr.id) === String(idInicial)
      }, textoPrograma(pr, true)));
    }

    var infoPrograma = el("p", { className: "ayuda", style: "margin-top:0.35rem" });
    form.appendChild(el("div", { className: "campo" }, [
      el("label", { htmlFor: "lote-prog" }, "1. Elija el programa"),
      selProg,
      infoPrograma
    ]));

    /* 2. Solicitudes aptas de la ciudad del programa */
    var zonaSolicitudesLote = el("div", { style: "margin-bottom:1rem" });
    form.appendChild(zonaSolicitudesLote);

    var inpVal = el("input", { id: "lote-val", type: "number", min: "1", step: "10000", value: "1000000" });
    var txtMot = el("textarea", { id: "lote-motivo", placeholder: "Ejemplo: Cumplen criterios y no tienen alertas." });

    form.appendChild(el("div", { className: "campo" }, [
      el("label", { htmlFor: "lote-val" }, "Valor por persona (pesos)"),
      inpVal
    ]));
    form.appendChild(el("div", { className: "campo" }, [
      el("label", { htmlFor: "lote-motivo" }, "Motivo del lote (obligatorio)"),
      txtMot
    ]));

    var zonaRes = el("div", { style: "margin-top:0.75rem" });
    var btnLote = el("button", { type: "submit", className: "btn" }, "Aprobar lote seleccionado");
    form.appendChild(btnLote);
    form.appendChild(zonaRes);

    var checks = [];

    function buscarProgramaPorId(idStr) {
      for (var i = 0; i < listaProgramas.length; i++) {
        if (String(listaProgramas[i].id) === String(idStr)) return listaProgramas[i];
      }
      return null;
    }

    function actualizarListaLote() {
      var prog = buscarProgramaPorId(selProg.value);
      limpiar(zonaSolicitudesLote);
      checks = [];

      if (!prog) {
        infoPrograma.textContent = "";
        btnLote.disabled = true;
        return;
      }

      var textoInfo = "Dinero sin asignar: " + window.TC.formatoPesos(prog.sin_asignar);
      if (prog.fecha_limite) {
        textoInfo += " · Fecha límite: " + window.TC.formatoFecha(prog.fecha_limite);
      }
      infoPrograma.textContent = textoInfo;

      var aptas = aptasDeCiudad(prog.ciudad);
      if (aptas.length === 0) {
        zonaSolicitudesLote.appendChild(el("div", { className: "tarjeta" },
          "No hay solicitudes aptas para lote en " + window.TC.etiquetaCiudad(prog.ciudad) + "."
        ));
        btnLote.disabled = true;
        return;
      }

      btnLote.disabled = false;

      var btnTodas = el("button", {
        type: "button",
        className: "btn btn-secundario",
        onClick: function () {
          var marcar = false;
          for (var k = 0; k < checks.length; k++) {
            if (!checks[k].checked) { marcar = true; break; }
          }
          for (var m = 0; m < checks.length; m++) {
            checks[m].checked = marcar;
          }
        }
      }, "Seleccionar todas (" + aptas.length + ")");

      zonaSolicitudesLote.appendChild(btnTodas);

      var fieldset = el("fieldset", { style: "margin-top:0.85rem" }, [
        el("legend", {}, "2. Solicitudes aptas en " + window.TC.etiquetaCiudad(prog.ciudad))
      ]);

      for (var j = 0; j < aptas.length; j++) {
        var item = aptas[j];
        var chk = el("input", { type: "checkbox", value: String(item.id), checked: true });
        checks.push(chk);
        var partes = ["#" + item.id];
        if (item.nombre) partes.push(item.nombre);
        if (item.barrio) partes.push(item.barrio);
        partes.push(item.tipo_negocio || "negocio");
        partes.push(item.tipo_apoyo || "apoyo");
        fieldset.appendChild(el("label", { className: "opcion-check" }, [
          chk,
          partes.join(" · ")
        ]));
      }
      zonaSolicitudesLote.appendChild(fieldset);
    }

    selProg.addEventListener("change", actualizarListaLote);
    actualizarListaLote();

    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var ids = [];
      for (var n = 0; n < checks.length; n++) {
        if (checks[n].checked) ids.push(parseInt(checks[n].value, 10));
      }
      var motivo = txtMot.value.trim();
      var programaId = parseInt(selProg.value, 10);
      var valor = parseInt(inpVal.value, 10);
      if (isNaN(programaId) || programaId <= 0) {
        mostrarMensaje("error", "Seleccione un programa.");
        return;
      }
      if (ids.length === 0) {
        mostrarMensaje("error", "Seleccione al menos una solicitud.");
        return;
      }
      if (!motivo) {
        mostrarMensaje("error", "Escriba un motivo para aprobar el lote.");
        return;
      }
      if (isNaN(valor) || valor <= 0) {
        mostrarMensaje("error", "Escriba un valor por persona mayor a cero.");
        return;
      }
      btnLote.disabled = true;
      limpiar(mensajesPanel);
      try {
        var res = await window.API.aprobarLote(sesion.token, {
          ids: ids,
          programa_id: programaId,
          valor: valor,
          motivo: motivo
        });
        var aprobadas = Array.isArray(res.aprobadas) ? res.aprobadas : [];
        var omitidas = Array.isArray(res.omitidas) ? res.omitidas : [];
        mostrarMensaje("exito", "Lote procesado: " + aprobadas.length + " aprobadas, " + omitidas.length + " omitidas.");
        limpiar(zonaRes);
        if (omitidas.length > 0) {
          var ul = el("ul");
          for (var p = 0; p < omitidas.length; p++) {
            ul.appendChild(el("li", {}, "Solicitud #" + omitidas[p].id + ": " + omitidas[p].motivo));
          }
          zonaRes.appendChild(el("div", { className: "tarjeta tarjeta-aviso" }, [
            el("h3", {}, "Solicitudes omitidas del lote"),
            ul
          ]));
        }
        await cargarGestor();
      } catch (err) {
        btnLote.disabled = false;
        manejarError(err);
      }
    });

    gPanelLotes.appendChild(form);
  }

  function dibujarCasosGestor(lista) {
    limpiar(gPanelCasos);
    gPanelCasos.appendChild(el("h2", {}, "Casos en disputa (" + lista.length + ")"));

    if (lista.length === 0) {
      gPanelCasos.appendChild(el("div", { className: "tarjeta" }, "No hay casos en disputa."));
      return;
    }

    for (var i = 0; i < lista.length; i++) {
      (function (c) {
        var resuelto = c.estado === "resuelto";
        var card = el("article", { className: resuelto ? "tarjeta tarjeta-confirmada" : "tarjeta tarjeta-disputa" });

        card.appendChild(el("div", { className: "grupo-botones", style: "margin-top:0" }, [
          el("span", { className: resuelto ? "insignia insignia-confirmada" : "insignia insignia-disputa" },
            "Caso #" + c.id + " · " + window.TC.etiquetaEstado(c.estado)
          )
        ]));

        /* Los 4 datos clave de la Ficha del caso (RF19) + datos de prueba de entrega */
        var motivos = Array.isArray(c.que_no_coincide) ? c.que_no_coincide : [];
        var textoMotivos = motivos.length > 0
          ? motivos.map(window.TC.etiquetaMotivo).join(" ")
          : "Diferencia reportada.";

        var quienPrueba = c.quien_prueba === "entidad"
          ? "La entidad debe probar la entrega."
          : "Se revisan pruebas de ambas partes.";

        var datosCaso = [
          datoFicha("1. Qué no coincide", textoMotivos + " Reportado: " + window.TC.formatoPesos(c.valor_reportado) + ". Confirmado: " + window.TC.formatoPesos(c.valor_confirmado) + "."),
          datoFicha("2. Qué prueba falta", (c.prueba_que_falta || "Soporte de entrega") + " (" + quienPrueba + ")"),
          datoFicha("3. Quién responde", c.responsable || "Gestor asignado"),
          datoFicha("4. Fecha límite", window.TC.formatoFecha(c.fecha_limite))
        ].concat(construirDatosPruebaCaso(c));

        card.appendChild(el("dl", { className: "ficha-datos" }, datosCaso));

        /* Resumen borrador con IA o plantilla (RF20) */
        var zonaResumen = el("div", { style: "margin-top:0.75rem" });
        var btnResumen = el("button", {
          type: "button",
          className: "btn btn-secundario",
          onClick: async function () {
            btnResumen.disabled = true;
            try {
              var res = await window.API.resumenCasoGestor(sesion.token, c.id);
              limpiar(zonaResumen);
              var origenTexto = res.origen === "ia" ? "Origen: IA (borrador editable)" : "Origen: Plantilla (borrador editable)";
              var txtResumen = el("textarea", { value: res.texto || "" });
              zonaResumen.appendChild(el("div", { className: "tarjeta", style: "margin-top:0.65rem" }, [
                el("span", { className: "insignia insignia-primaria" }, origenTexto),
                el("label", { style: "margin-top:0.5rem" }, "Borrador de resumen (puede corregirlo)"),
                txtResumen
              ]));
            } catch (err) {
              manejarError(err);
            } finally {
              btnResumen.disabled = false;
            }
          }
        }, "Generar borrador de resumen");
        card.appendChild(btnResumen);
        card.appendChild(zonaResumen);

        /* Formulario de respuesta de la entidad */
        if (c.estado === "abierto" || c.estado === "en_revision") {
          var form = el("form", { className: "tarjeta", style: "margin-top:0.85rem", noValidate: true });
          form.appendChild(el("h3", {}, "Responder al caso"));
          form.appendChild(el("p", { className: "ayuda" }, "Responder no cierra el caso. La persona acepta o decide un tercero."));

          var txtResp = el("textarea", { id: "resp-" + c.id, placeholder: "Explique qué ocurrió y qué soporte aporta." });
          var inpPrueba = el("input", { id: "pru-" + c.id, type: "text", placeholder: "Ejemplo: Recibo R-0031 o acta con testigo" });
          form.appendChild(el("div", { className: "campo" }, [
            el("label", { htmlFor: "resp-" + c.id }, "Respuesta de la entidad (obligatoria)"),
            txtResp
          ]));
          form.appendChild(el("div", { className: "campo" }, [
            el("label", { htmlFor: "pru-" + c.id }, "Prueba o soporte aportado"),
            inpPrueba
          ]));
          var btnResp = el("button", { type: "submit", className: "btn btn-disputa" }, "Enviar respuesta");
          form.appendChild(btnResp);

          form.addEventListener("submit", async function (ev) {
            ev.preventDefault();
            var respuesta = txtResp.value.trim();
            if (!respuesta) {
              mostrarMensaje("error", "Escriba una respuesta antes de enviar.");
              return;
            }
            btnResp.disabled = true;
            limpiar(mensajesPanel);
            try {
              await window.API.responderCasoGestor(sesion.token, c.id, {
                respuesta: respuesta,
                prueba: inpPrueba.value.trim() || null
              });
              mostrarMensaje("exito", "Respuesta enviada para el caso #" + c.id + ".");
              await cargarGestor();
            } catch (err) {
              btnResp.disabled = false;
              manejarError(err);
            }
          });
          card.appendChild(form);
        } else if (c.respuesta) {
          var pruebaResp = c.prueba_aportada || c.prueba;
          card.appendChild(el("div", { className: "tarjeta", style: "margin-top:0.75rem" }, [
            el("strong", {}, "Respuesta enviada: "),
            el("p", { style: "margin-bottom:0.25rem" }, c.respuesta),
            pruebaResp ? el("p", { style: "margin-bottom:0" }, [el("strong", {}, "Prueba aportada: "), pruebaResp]) : null
          ]));
        }

        gPanelCasos.appendChild(card);
      })(lista[i]);
    }
  }

  function dibujarPanelFuentes() {
    limpiar(gPanelFuentes);
    var form = el("form", { className: "tarjeta", noValidate: true });
    form.appendChild(el("h2", {}, "Cargar archivo de ciudad"));
    form.appendChild(el("p", {}, "Cargue archivos CSV o JSON con registros ficticios."));

    var inpArchivo = el("input", { id: "inp-fuente", type: "file", accept: ".csv,.json" });
    form.appendChild(el("div", { className: "campo" }, [
      el("label", { htmlFor: "inp-fuente" }, "Archivo de registros (.csv o .json)"),
      inpArchivo
    ]));

    var zonaSalida = el("div", { style: "margin-top:0.75rem" });
    var btnSubir = el("button", { type: "submit", className: "btn" }, "Cargar archivo");
    form.appendChild(btnSubir);
    form.appendChild(zonaSalida);

    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      if (!inpArchivo.files || inpArchivo.files.length === 0) {
        mostrarMensaje("error", "Seleccione un archivo primero.");
        return;
      }
      btnSubir.disabled = true;
      limpiar(mensajesPanel);
      try {
        var res = await window.API.cargarFuenteGestor(sesion.token, inpArchivo.files[0]);
        var filas = res && res.filas != null ? res.filas : (res && res.cargadas != null ? res.cargadas : 0);
        var errores = res && Array.isArray(res.errores) ? res.errores : [];
        mostrarMensaje("exito", "Archivo cargado: " + filas + " filas válidas, " + errores.length + " errores.");
        limpiar(zonaSalida);
        if (errores.length > 0) {
          var ul = el("ul");
          for (var i = 0; i < errores.length; i++) {
            var e = errores[i];
            if (typeof e === "string") {
              ul.appendChild(el("li", {}, e));
            } else {
              var partes = [];
              if (e.fuente) partes.push(e.fuente);
              partes.push("Fila " + (e.fila != null ? e.fila : "?"));
              ul.appendChild(el("li", {}, partes.join(" · ") + ": " + (e.motivo || e.error || "dato inválido")));
            }
          }
          zonaSalida.appendChild(el("div", { className: "tarjeta tarjeta-aviso" }, [
            el("h3", {}, "Filas con error (no detuvieron la carga)"),
            ul
          ]));
        }
      } catch (err) {
        manejarError(err);
      } finally {
        btnSubir.disabled = false;
      }
    });

    gPanelFuentes.appendChild(form);
  }

  /* ===================== VISTA OPERADOR ===================== */
  async function cargarOperador() {
    limpiar(listaEntregasOperador);
    listaEntregasOperador.appendChild(el("p", {}, "Cargando entregas por retirar..."));
    try {
      var lista = await window.API.listarEntregasOperador(sesion.token);
      dibujarEntregasOperador(lista);
    } catch (err) {
      limpiar(listaEntregasOperador);
      manejarError(err);
    }
  }

  function dibujarEntregasOperador(lista) {
    limpiar(listaEntregasOperador);
    if (lista.length === 0) {
      listaEntregasOperador.appendChild(el("div", { className: "tarjeta" }, "No hay entregas pendientes por retirar."));
      return;
    }

    for (var i = 0; i < lista.length; i++) {
      (function (ent) {
        if (!clavesIdemEntregas[ent.id]) {
          clavesIdemEntregas[ent.id] = window.TC.nuevaClaveIdempotencia("op-" + ent.id);
        }
        var card = el("article", { className: "tarjeta" });
        card.appendChild(el("div", { className: "grupo-botones", style: "margin-top:0" }, [
          el("span", { className: "insignia insignia-primaria" }, "Entrega #" + ent.id),
          el("span", { className: "insignia" }, window.TC.etiquetaEstado(ent.estado))
        ]));

        card.appendChild(el("dl", { className: "ficha-datos" }, [
          datoFicha("Valor aprobado", window.TC.formatoPesos(ent.valor_aprobado)),
          datoFicha("Vence", window.TC.formatoFecha(ent.vence)),
          ent.ciudad ? datoFicha("Ciudad", window.TC.etiquetaCiudad(ent.ciudad)) : null,
          ent.programa ? datoFicha("Programa", ent.programa) : null
        ]));

        if (ent.entrega_preparada) {
          card.appendChild(el("div", { className: "tarjeta tarjeta-primaria" }, [
            el("strong", {}, "Entrega preparada: "),
            window.TC.formatoPesos(ent.entrega_preparada.valor) + " en " + (ent.entrega_preparada.lugar || "punto de entrega") + "."
          ]));
        }

        if (ent.estado === "por_retirar") {
          /* Paso A: Preparar entrega (RF16) */
          var detPrep = el("details", {}, [el("summary", {}, "1. Preparar entrega (mostrar valor antes del código)")]);
          var formPrep = el("form", { noValidate: true, style: "margin-top:0.75rem" });
          var inpPrepVal = el("input", {
            id: "prep-val-" + ent.id,
            type: "number",
            min: "1",
            step: "10000",
            value: String(ent.entrega_preparada ? ent.entrega_preparada.valor : (ent.valor_aprobado || ""))
          });
          var inpPrepLug = el("input", {
            id: "prep-lug-" + ent.id,
            type: "text",
            value: (ent.entrega_preparada && ent.entrega_preparada.lugar) || "Punto Centro",
            placeholder: "Punto Centro"
          });
          formPrep.appendChild(el("p", { className: "ayuda" }, "La persona verá este valor antes de dar su código."));
          formPrep.appendChild(el("div", { className: "fila-campos" }, [
            el("div", { className: "campo" }, [el("label", { htmlFor: "prep-val-" + ent.id }, "Valor a entregar (pesos)"), inpPrepVal]),
            el("div", { className: "campo" }, [el("label", { htmlFor: "prep-lug-" + ent.id }, "Lugar"), inpPrepLug])
          ]));
          var btnPrep = el("button", { type: "submit", className: "btn btn-secundario" }, "Preparar entrega");
          formPrep.appendChild(btnPrep);

          formPrep.addEventListener("submit", async function (ev) {
            ev.preventDefault();
            var valor = parseInt(inpPrepVal.value, 10);
            var lugar = inpPrepLug.value.trim();
            if (isNaN(valor) || valor <= 0 || !lugar) {
              mostrarMensaje("error", "Escriba valor y lugar para preparar la entrega.");
              return;
            }
            btnPrep.disabled = true;
            limpiar(mensajesPanel);
            try {
              var res = await window.API.prepararEntrega(sesion.token, ent.id, { valor: valor, lugar: lugar });
              mostrarMensaje(
                res && res.alerta ? "error" : "exito",
                (res && res.alerta) ? ("Entrega preparada con aviso: " + res.alerta) : "Entrega preparada. La persona ya puede ver el valor."
              );
              await cargarOperador();
            } catch (err) {
              btnPrep.disabled = false;
              manejarError(err);
            }
          });
          detPrep.appendChild(formPrep);
          card.appendChild(detPrep);

          /* Paso B: Registrar entrega (RF6, RF7) */
          var detReg = el("details", {}, [el("summary", {}, "2. Registrar entrega")]);
          var formReg = el("form", { noValidate: true, style: "margin-top:0.75rem" });
          var selPrueba = el("select", { id: "reg-pru-" + ent.id }, [
            el("option", { value: "codigo" }, "Con código de la persona"),
            el("option", { value: "firma_testigo" }, "Con firma ante testigo"),
            el("option", { value: "ninguna" }, "Sin código ni testigo (queda sin verificar)")
          ]);

          var avisoSinPreparar = !ent.entrega_preparada
            ? el("p", { className: "aviso-inline", role: "note" },
                "Primero debe preparar la entrega. Así la persona ve el valor antes de dar su código."
              )
            : null;

          var inpCod = el("input", { id: "reg-cod-" + ent.id, type: "text", autocomplete: "off", placeholder: "482913" });
          var campoCod = el("div", { className: "campo" }, [
            avisoSinPreparar,
            el("label", { htmlFor: "reg-cod-" + ent.id }, "Código de entrega (6 dígitos)"),
            inpCod
          ]);
          var inpMotivoSin = el("input", { id: "reg-mot-" + ent.id, type: "text", placeholder: "Ejemplo: La persona no tenía celular" });
          var campoMotivoSin = el("div", { className: "campo oculto" }, [
            el("label", { htmlFor: "reg-mot-" + ent.id }, "Motivo por el que no hubo código (obligatorio)"),
            el("p", { className: "ayuda" }, "Sin prueba, la entrega queda marcada como sin verificar."),
            inpMotivoSin
          ]);

          var valorDefectoReg = ent.entrega_preparada && ent.entrega_preparada.valor != null
            ? ent.entrega_preparada.valor
            : (ent.valor_aprobado || "");

          var inpRegVal = el("input", {
            id: "reg-val-" + ent.id,
            type: "number",
            min: "1",
            step: "10000",
            value: String(valorDefectoReg)
          });
          var inpRegLug = el("input", {
            id: "reg-lug-" + ent.id,
            type: "text",
            value: (ent.entrega_preparada && ent.entrega_preparada.lugar) || "Punto Centro"
          });
          var lblRecibo = el("label", { htmlFor: "reg-rec-" + ent.id }, "Número de recibo (opcional)");
          var inpRecibo = el("input", { id: "reg-rec-" + ent.id, type: "text", placeholder: "Ejemplo: R-0031 (opcional)" });

          function actualizarCamposPrueba() {
            var p = selPrueba.value;
            campoCod.classList.toggle("oculto", p !== "codigo");
            campoMotivoSin.classList.toggle("oculto", p !== "ninguna");
            if (p === "firma_testigo") {
              lblRecibo.textContent = "Número del acta firmada (obligatorio)";
              inpRecibo.placeholder = "Ejemplo: ACTA-0031";
              inpRecibo.required = true;
            } else {
              lblRecibo.textContent = "Número de recibo (opcional)";
              inpRecibo.placeholder = "Ejemplo: R-0031 (opcional)";
              inpRecibo.required = false;
            }
          }

          selPrueba.addEventListener("change", actualizarCamposPrueba);
          actualizarCamposPrueba();

          formReg.appendChild(el("div", { className: "campo" }, [
            el("label", { htmlFor: "reg-pru-" + ent.id }, "Tipo de prueba"),
            selPrueba
          ]));
          formReg.appendChild(campoCod);
          formReg.appendChild(campoMotivoSin);
          formReg.appendChild(el("div", { className: "fila-campos" }, [
            el("div", { className: "campo" }, [el("label", { htmlFor: "reg-val-" + ent.id }, "Valor entregado (pesos)"), inpRegVal]),
            el("div", { className: "campo" }, [el("label", { htmlFor: "reg-lug-" + ent.id }, "Lugar"), inpRegLug])
          ]));
          formReg.appendChild(el("div", { className: "campo" }, [
            lblRecibo,
            inpRecibo
          ]));

          var btnReg = el("button", { type: "submit", className: "btn" }, "Registrar entrega");
          formReg.appendChild(btnReg);

          formReg.addEventListener("submit", async function (ev) {
            ev.preventDefault();
            var prueba = selPrueba.value;
            var codigo = prueba === "codigo" ? inpCod.value.trim() : null;
            var motivoSin = prueba === "ninguna" ? inpMotivoSin.value.trim() : null;
            var valor = parseInt(inpRegVal.value, 10);
            var lugar = inpRegLug.value.trim();
            var recibo = inpRecibo.value.trim() || null;

            if (prueba === "codigo" && !ent.entrega_preparada) {
              mostrarMensaje("error", "Primero debe preparar la entrega antes de registrar con código.");
              return;
            }
            if (prueba === "codigo" && !codigo) {
              mostrarMensaje("error", "Escriba el código entregado por la persona.");
              return;
            }
            if (prueba === "firma_testigo" && !recibo) {
              mostrarMensaje("error", "Escriba el número del acta firmada.");
              return;
            }
            if (prueba === "ninguna" && !motivoSin) {
              mostrarMensaje("error", "Explique por qué registra la entrega sin código.");
              return;
            }
            if (isNaN(valor) || valor <= 0 || !lugar) {
              mostrarMensaje("error", "Revise el valor y el lugar.");
              return;
            }
            btnReg.disabled = true;
            limpiar(mensajesPanel);
            try {
              var res = await window.API.registrarEntrega(sesion.token, ent.id, {
                prueba: prueba,
                codigo: codigo,
                motivo_sin_codigo: motivoSin,
                valor: valor,
                lugar: lugar,
                recibo: recibo,
                clave_idempotencia: clavesIdemEntregas[ent.id]
              });
              delete clavesIdemEntregas[ent.id];
              mostrarMensaje("exito", (res && res.mensaje) || "Entrega #" + ent.id + " registrada.");
              await cargarOperador();
            } catch (err) {
              btnReg.disabled = false;
              manejarError(err);
            }
          });
          detReg.appendChild(formReg);
          card.appendChild(detReg);
        }

        listaEntregasOperador.appendChild(card);
      })(lista[i]);
    }
  }

  /* ===================== VISTA TERCERO ===================== */
  async function cargarTercero() {
    limpiar(listaCasosTercero);
    listaCasosTercero.appendChild(el("p", {}, "Cargando casos escalados..."));
    try {
      var lista = await window.API.listarCasosTercero(sesion.token);
      dibujarCasosTercero(lista);
    } catch (err) {
      limpiar(listaCasosTercero);
      manejarError(err);
    }
  }

  function dibujarCasosTercero(lista) {
    limpiar(listaCasosTercero);
    if (lista.length === 0) {
      listaCasosTercero.appendChild(el("div", { className: "tarjeta" }, "No hay casos escalados por decidir."));
      return;
    }

    for (var i = 0; i < lista.length; i++) {
      (function (c) {
        var resuelto = c.estado === "resuelto";
        var card = el("article", { className: resuelto ? "tarjeta tarjeta-confirmada" : "tarjeta tarjeta-disputa" });

        card.appendChild(el("span", { className: resuelto ? "insignia insignia-confirmada" : "insignia insignia-disputa" },
          "Caso #" + c.id + " · " + window.TC.etiquetaEstado(c.estado)
        ));

        var motivos = Array.isArray(c.que_no_coincide) ? c.que_no_coincide : [];
        var datosTercero = [
          datoFicha("Qué no coincide", motivos.map(window.TC.etiquetaMotivo).join(" ") || "Diferencia reportada."),
          datoFicha("Valor reportado", window.TC.formatoPesos(c.valor_reportado)),
          datoFicha("Valor confirmado", window.TC.formatoPesos(c.valor_confirmado)),
          datoFicha("Quién aporta pruebas", c.quien_prueba === "entidad" ? "La entidad" : "Ambas partes"),
          datoFicha("Prueba solicitada", c.prueba_que_falta || "Sin dato"),
          datoFicha("Fecha límite", window.TC.formatoFecha(c.fecha_limite))
        ].concat(construirDatosPruebaCaso(c));

        card.appendChild(el("dl", { className: "ficha-datos" }, datosTercero));

        if (c.respuesta) {
          var pruebaAportada = c.prueba_aportada || c.prueba;
          card.appendChild(el("div", { className: "tarjeta" }, [
            el("h3", {}, "Respuesta de la entidad"),
            el("p", {}, c.respuesta),
            pruebaAportada ? el("p", {}, [el("strong", {}, "Prueba aportada: "), pruebaAportada]) : null
          ]));
        }

        if (!resuelto) {
          var form = el("form", { className: "tarjeta", style: "margin-top:0.75rem", noValidate: true });
          form.appendChild(el("h3", {}, "Decisión del tercero"));

          var radComp = el("input", { type: "radio", name: "dec-ter-" + c.id, value: "entrega_comprobada", checked: true });
          var radNoComp = el("input", { type: "radio", name: "dec-ter-" + c.id, value: "entrega_no_comprobada" });

          form.appendChild(el("fieldset", {}, [
            el("legend", {}, "Conclusión basada en las pruebas"),
            el("label", { className: "opcion-check" }, [radComp, "Entrega comprobada"]),
            el("label", { className: "opcion-check" }, [radNoComp, "Entrega no comprobada"])
          ]));

          var txtMot = el("textarea", { id: "ter-mot-" + c.id, placeholder: "Explique qué pruebas sustentan esta conclusión." });
          form.appendChild(el("div", { className: "campo" }, [
            el("label", { htmlFor: "ter-mot-" + c.id }, "Motivo de la decisión (obligatorio)"),
            txtMot
          ]));

          var btnDecidir = el("button", { type: "submit", className: "btn btn-disputa" }, "Guardar decisión");
          form.appendChild(btnDecidir);

          form.addEventListener("submit", async function (ev) {
            ev.preventDefault();
            var motivo = txtMot.value.trim();
            if (!motivo) {
              mostrarMensaje("error", "Escriba el motivo de la decisión.");
              return;
            }
            var decision = radNoComp.checked ? "entrega_no_comprobada" : "entrega_comprobada";
            btnDecidir.disabled = true;
            limpiar(mensajesPanel);
            try {
              await window.API.decidirCasoTercero(sesion.token, c.id, {
                decision: decision,
                motivo: motivo
              });
              mostrarMensaje("exito", "Caso #" + c.id + " cerrado como " + window.TC.etiquetaEstado(decision) + ".");
              await cargarTercero();
            } catch (err) {
              btnDecidir.disabled = false;
              manejarError(err);
            }
          });

          card.appendChild(form);
        } else if (c.decision) {
          card.appendChild(el("p", {}, [
            el("strong", {}, "Decisión final: "),
            window.TC.etiquetaEstado(c.decision),
            c.motivo_decision ? " — " + c.motivo_decision : ""
          ]));
        }

        listaCasosTercero.appendChild(card);
      })(lista[i]);
    }
  }

  /* Eventos */
  formIngreso.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var usuario = selUsuario.value;
    var clave = inpClave.value;
    if (!clave) {
      mostrarMensaje("error", "Escriba su clave para ingresar.");
      return;
    }
    btnIngresar.disabled = true;
    limpiar(mensajesPanel);
    try {
      var res = await window.API.iniciarSesion(usuario, clave);
      guardarSesion(res);
      abrirVistaDeRol();
    } catch (err) {
      manejarError(err);
    } finally {
      btnIngresar.disabled = false;
    }
  });

  btnSalir.addEventListener("click", function () { cerrarSesion(); });
  btnRecargar.addEventListener("click", function () {
    limpiar(mensajesPanel);
    cargarDatosDeRol();
  });

  gTabSol.addEventListener("click", function () { cambiarPestanaGestor("solicitudes"); });
  gTabLotes.addEventListener("click", function () { cambiarPestanaGestor("lotes"); });
  gTabCasos.addEventListener("click", function () { cambiarPestanaGestor("casos"); });
  gTabFuentes.addEventListener("click", function () { cambiarPestanaGestor("fuentes"); });

  var previa = cargarSesion();
  if (previa && previa.token && previa.rol) {
    sesion = previa;
    abrirVistaDeRol();
  }
})();
