/* TestimonioCo - Tablero publico y reporte anonimo (sin innerHTML) */
(function () {
  "use strict";

  var el = window.TC.el;
  var limpiar = window.TC.limpiar;

  var mensajesTablero = document.getElementById("mensajes-tablero");
  var tabReales = document.getElementById("tab-reales");
  var tabDemo = document.getElementById("tab-demo");
  var panelReales = document.getElementById("panel-reales");
  var panelDemo = document.getElementById("panel-demo");

  var realesFuente = document.getElementById("reales-fuente");
  var realesFecha = document.getElementById("reales-fecha");
  var realesResumen = document.getElementById("reales-resumen");
  var filtroCiudadReales = document.getElementById("filtro-ciudad-reales");
  var tablaRealesCont = document.getElementById("tabla-reales-contenedor");

  var demoFecha = document.getElementById("demo-fecha");
  var filtroCiudadDemo = document.getElementById("filtro-ciudad-demo");
  var btnRefrescarDemo = document.getElementById("btn-refrescar-demo");
  var btnDescargarCsv = document.getElementById("btn-descargar-csv");
  var demoCiudades = document.getElementById("demo-ciudades");
  var tablaDemoCont = document.getElementById("tabla-demo-contenedor");

  var mensajesReporte = document.getElementById("mensajes-reporte");
  var formReporte = document.getElementById("form-reporte");
  var repCiudad = document.getElementById("rep-ciudad");
  var repTipo = document.getElementById("rep-tipo");
  var repDesc = document.getElementById("rep-desc");
  var btnEnviarReporte = document.getElementById("btn-enviar-reporte");
  var salidaReporte = document.getElementById("salida-reporte");

  var formConsultarReporte = document.getElementById("form-consultar-reporte");
  var repCodigo = document.getElementById("rep-codigo");
  var btnConsultarReporte = document.getElementById("btn-consultar-reporte");
  var salidaConsultaReporte = document.getElementById("salida-consulta-reporte");

  var datosRealesCache = null;
  var datosDemoCache = null;
  var contratosVisibles = 20;

  function mostrarMensaje(contenedor, tipo, texto) {
    limpiar(contenedor);
    if (!texto) return;
    var clase = tipo === "exito" ? "mensaje-exito" : "mensaje-error";
    contenedor.appendChild(el("div", { className: clase, role: "alert" }, texto));
  }

  function cambiarPestana(cual) {
    var esReales = cual === "reales";
    tabReales.setAttribute("aria-selected", esReales ? "true" : "false");
    tabDemo.setAttribute("aria-selected", esReales ? "false" : "true");
    panelReales.classList.toggle("oculto", !esReales);
    panelDemo.classList.toggle("oculto", esReales);
  }

  /* ===================== DATOS REALES ===================== */
  async function cargarDatosReales() {
    limpiar(tablaRealesCont);
    tablaRealesCont.appendChild(el("p", { style: "padding:1rem" }, "Cargando contratos reales..."));
    try {
      var data = await window.API.obtenerContratosReales();
      datosRealesCache = data;
      dibujarDatosReales();
    } catch (err) {
      limpiar(tablaRealesCont);
      realesFuente.textContent = "Fuente: sin dato";
      realesFecha.textContent = "Actualizado al: Sin dato";
      mostrarMensaje(mensajesTablero, "error", err.mensaje || "No se pudieron cargar los contratos reales.");
    }
  }

  function dibujarDatosReales() {
    if (!datosRealesCache) return;
    var data = datosRealesCache;
    var contratos = Array.isArray(data) ? data : (data.contratos || data.items || []);

    realesFuente.textContent = "Fuente: " + (data.fuente || "datos.gov.co (SECOP II)");
    realesFecha.textContent = "Actualizado al: " + window.TC.formatoFecha(data.actualizado_al || data.fecha_consulta);

    /* Resumen por ciudad */
    limpiar(realesResumen);
    var resumen = Array.isArray(data.resumen)
      ? data.resumen
      : (Array.isArray(data.resumen_ciudades) ? data.resumen_ciudades : calcularResumenReales(contratos));
    for (var i = 0; i < resumen.length; i++) {
      var r = resumen[i];
      var valorResumen = r.valor !== undefined ? r.valor : r.valor_total;
      realesResumen.appendChild(el("article", { className: "tarjeta" }, [
        el("h3", {}, window.TC.etiquetaCiudad(r.ciudad)),
        el("p", { style: "margin-bottom:0.25rem" }, [
          el("strong", {}, "Contratos: "),
          window.TC.formatoCifraPublica(r.contratos)
        ]),
        el("p", { style: "margin-bottom:0" }, [
          el("strong", {}, "Valor registrado: "),
          window.TC.formatoPesos(valorResumen)
        ])
      ]));
    }

    /* Tabla filtrada */
    var filtro = filtroCiudadReales.value;
    var filtrados = [];
    for (var j = 0; j < contratos.length; j++) {
      var c = contratos[j];
      var ciu = String(c.ciudad || "").toLowerCase();
      if (filtro === "todas" || ciu.indexOf(filtro) !== -1) {
        filtrados.push(c);
      }
    }

    limpiar(tablaRealesCont);
    if (filtrados.length === 0) {
      tablaRealesCont.appendChild(el("p", { style: "padding:1rem" }, "No hay contratos para este filtro."));
      return;
    }

    var tbody = el("tbody");
    var limite = Math.min(filtrados.length, contratosVisibles);
    for (var k = 0; k < limite; k++) {
      var item = filtrados[k];
      var valorItem = item.valor !== undefined ? item.valor : item.valor_del_contrato;
      tbody.appendChild(el("tr", {}, [
        el("td", {}, item.id_contrato || "Sin dato"),
        el("td", {}, item.entidad || item.nombre_entidad || "Sin dato"),
        el("td", {}, window.TC.etiquetaCiudad(item.ciudad)),
        el("td", {}, window.TC.formatoFecha(item.fecha_firma || item.fecha_de_firma)),
        el("td", {}, window.TC.formatoPesos(valorItem)),
        el("td", {}, item.estado || item.estado_contrato || "Sin dato"),
        el("td", {}, celdaObjeto(item.objeto || item.objeto_del_contrato))
      ]));
    }

    var tabla = el("table", {}, [
      el("caption", { className: "solo-lector" }, "Contratos públicos reales por ciudad"),
      el("thead", {}, el("tr", {}, [
        el("th", { scope: "col" }, "Contrato"),
        el("th", { scope: "col" }, "Entidad"),
        el("th", { scope: "col" }, "Ciudad"),
        el("th", { scope: "col" }, "Fecha"),
        el("th", { scope: "col" }, "Valor"),
        el("th", { scope: "col" }, "Estado"),
        el("th", { scope: "col" }, "Objeto")
      ])),
      tbody
    ]);
    tablaRealesCont.appendChild(tabla);

    if (filtrados.length > limite) {
      tablaRealesCont.appendChild(el("p", { className: "ayuda", style: "padding:0.75rem" }, [
        "Mostrando " + limite + " de " + filtrados.length + " contratos. ",
        el("button", {
          type: "button",
          className: "btn btn-secundario",
          onClick: function () { contratosVisibles += 20; dibujarDatosReales(); }
        }, "Ver 20 más")
      ]));
    }
  }

  /* Texto corto; el objeto completo se abre al tocarlo */
  function celdaObjeto(texto) {
    var limpio = String(texto || "Sin dato").replace(/\s+/g, " ").trim();
    if (limpio.length <= 110) return limpio;
    return el("details", {}, [
      el("summary", {}, limpio.slice(0, 100) + "…"),
      el("p", {}, limpio)
    ]);
  }

  function calcularResumenReales(contratos) {
    var mapa = {};
    for (var i = 0; i < contratos.length; i++) {
      var c = contratos[i];
      var ciu = String(c.ciudad || "otra").toLowerCase();
      if (!mapa[ciu]) mapa[ciu] = { ciudad: ciu, contratos: 0, valor: 0, tieneValor: false };
      mapa[ciu].contratos += 1;
      var raw = c.valor !== undefined ? c.valor : c.valor_del_contrato;
      if (raw !== null && raw !== undefined && raw !== "") {
        var v = Number(raw);
        if (!isNaN(v)) {
          mapa[ciu].valor += v;
          mapa[ciu].tieneValor = true;
        }
      }
    }
    var salida = [];
    var claves = Object.keys(mapa);
    for (var j = 0; j < claves.length; j++) {
      var item = mapa[claves[j]];
      salida.push({
        ciudad: item.ciudad,
        contratos: item.contratos,
        valor: item.tieneValor ? item.valor : null
      });
    }
    return salida;
  }

  /* ===================== DEMOSTRACION ===================== */
  async function cargarDemostracion() {
    limpiar(demoCiudades);
    demoCiudades.appendChild(el("p", {}, "Cargando cifras de demostración..."));
    try {
      var data = await window.API.obtenerDemostracion();
      datosDemoCache = data;
      poblarFiltroCiudadesDemo(data.ciudades || []);
      dibujarDemostracion();
    } catch (err) {
      limpiar(demoCiudades);
      demoFecha.textContent = "Actualizado al: Sin dato";
      mostrarMensaje(mensajesTablero, "error", err.mensaje || "No se pudieron cargar los datos de demostración.");
    }
  }

  function poblarFiltroCiudadesDemo(ciudades) {
    var previo = filtroCiudadDemo.value || "todas";
    limpiar(filtroCiudadDemo);
    filtroCiudadDemo.appendChild(el("option", { value: "todas" }, "Todas las ciudades"));
    for (var i = 0; i < ciudades.length; i++) {
      var c = ciudades[i].ciudad;
      filtroCiudadDemo.appendChild(el("option", { value: c, selected: c === previo }, window.TC.etiquetaCiudad(c)));
    }
  }

  function dibujarDemostracion() {
    if (!datosDemoCache) return;
    var data = datosDemoCache;
    var ciudades = Array.isArray(data.ciudades) ? data.ciudades : [];

    demoFecha.textContent = "Fuente: Demostración (datos ficticios) · Actualizado al: " + window.TC.formatoFecha(data.actualizado_al);

    var filtro = filtroCiudadDemo.value;
    var visibles = [];
    for (var i = 0; i < ciudades.length; i++) {
      if (filtro === "todas" || ciudades[i].ciudad === filtro) {
        visibles.push(ciudades[i]);
      }
    }

    limpiar(demoCiudades);
    if (visibles.length === 0) {
      demoCiudades.appendChild(el("div", { className: "tarjeta" }, "No hay ciudades para mostrar."));
    } else {
      for (var j = 0; j < visibles.length; j++) {
        demoCiudades.appendChild(construirTarjetaCiudadDemo(visibles[j]));
      }
    }

    dibujarTablaDemo(ciudades);
  }

  function construirTarjetaCiudadDemo(c) {
    var din = c.dinero || {};
    var sem = c.semaforo || {};
    var dest = Number(din.destinado) || 0;

    function pct(val) {
      var n = Number(val) || 0;
      if (dest <= 0 || n <= 0) return "0%";
      return ((n / dest) * 100).toFixed(1) + "%";
    }

    var barra = el("div", { className: "barra-dinero", role: "img", "aria-label": "Reparto del dinero en " + window.TC.etiquetaCiudad(c.ciudad) }, [
      el("div", { className: "barra-retirado", style: "width:" + pct(din.retirado), title: "Retirado" }),
      el("div", { className: "barra-aprobado", style: "width:" + pct(din.aprobado_sin_retirar), title: "Aprobado sin retirar" }),
      el("div", { className: "barra-reserva", style: "width:" + pct(din.reserva), title: "Reserva" }),
      el("div", { className: "barra-sin-asignar", style: "width:" + pct(din.sin_asignar), title: "Sin asignar" })
    ]);

    var cajaSemaforo = el("div", { className: "cuadricula-cifras" }, [
      cajaCifra("Reportados", window.TC.formatoCifraPublica(sem.reportados), ""),
      cajaCifra("Confirmados", window.TC.formatoCifraPublica(sem.confirmados), "cifra-confirmada"),
      cajaCifra("Pendientes", window.TC.formatoCifraPublica(sem.pendientes), "cifra-pendiente"),
      cajaCifra("En disputa", window.TC.formatoCifraPublica(sem.en_disputa), "cifra-disputa"),
      cajaCifra("Resueltos", window.TC.formatoCifraPublica(sem.resueltos), "cifra-resuelta")
    ]);

    var datosDinero = el("dl", { className: "ficha-datos" }, [
      datoSimple("Destinado total", window.TC.formatoPesos(din.destinado)),
      datoSimple("Separado para informales", window.TC.formatoPesos(c.para_informales)),
      datoSimple("Retirado (reportado)", window.TC.formatoPesos(din.retirado)),
      datoSimple("Aprobado sin retirar", window.TC.formatoPesos(din.aprobado_sin_retirar)),
      datoSimple("Reserva para reclamos", window.TC.formatoPesos(din.reserva)),
      datoSimple("Sin asignar", window.TC.formatoPesos(din.sin_asignar))
    ]);

    return el("article", { className: "tarjeta" }, [
      el("h3", {}, window.TC.etiquetaCiudad(c.ciudad)),
      el("p", { className: "ayuda", style: "margin-bottom:0.25rem" }, "Semáforo de entregas"),
      cajaSemaforo,
      el("p", { className: "ayuda", style: "margin-top:0.75rem;margin-bottom:0.25rem" }, "Dinero por ciudad"),
      barra,
      datosDinero
    ]);
  }

  function cajaCifra(etiqueta, valor, claseExtra) {
    return el("div", { className: "cifra-caja " + (claseExtra || "") }, [
      el("span", { className: "cifra-etiqueta" }, etiqueta),
      el("span", { className: "cifra-valor" }, valor)
    ]);
  }

  function datoSimple(titulo, valor) {
    return el("div", { className: "ficha-dato" }, [
      el("dt", {}, titulo),
      el("dd", {}, valor)
    ]);
  }

  function dibujarTablaDemo(ciudades) {
    limpiar(tablaDemoCont);
    if (ciudades.length === 0) {
      tablaDemoCont.appendChild(el("p", { style: "padding:1rem" }, "Sin datos para mostrar."));
      return;
    }

    var tbody = el("tbody");
    for (var i = 0; i < ciudades.length; i++) {
      var c = ciudades[i];
      var d = c.dinero || {};
      var s = c.semaforo || {};
      tbody.appendChild(el("tr", {}, [
        el("td", {}, el("strong", {}, window.TC.etiquetaCiudad(c.ciudad))),
        el("td", {}, window.TC.formatoPesos(d.destinado)),
        el("td", {}, window.TC.formatoPesos(c.para_informales)),
        el("td", {}, window.TC.formatoPesos(d.retirado)),
        el("td", {}, window.TC.formatoPesos(d.aprobado_sin_retirar)),
        el("td", {}, window.TC.formatoPesos(d.reserva)),
        el("td", {}, window.TC.formatoPesos(d.sin_asignar)),
        el("td", {}, window.TC.formatoCifraPublica(s.reportados)),
        el("td", {}, window.TC.formatoCifraPublica(s.confirmados)),
        el("td", {}, window.TC.formatoCifraPublica(s.pendientes)),
        el("td", { className: "celda-disputa" }, window.TC.formatoCifraPublica(s.en_disputa)),
        el("td", {}, window.TC.formatoCifraPublica(s.resueltos))
      ]));
    }

    tablaDemoCont.appendChild(el("table", {}, [
      el("caption", { className: "solo-lector" }, "Totales de dinero y semáforo por ciudad en demostración"),
      el("thead", {}, el("tr", {}, [
        el("th", { scope: "col" }, "Ciudad"),
        el("th", { scope: "col" }, "Destinado"),
        el("th", { scope: "col" }, "Para informales"),
        el("th", { scope: "col" }, "Retirado"),
        el("th", { scope: "col" }, "Sin retirar"),
        el("th", { scope: "col" }, "Reserva"),
        el("th", { scope: "col" }, "Sin asignar"),
        el("th", { scope: "col" }, "Reportados"),
        el("th", { scope: "col" }, "Confirmados"),
        el("th", { scope: "col" }, "Pendientes"),
        el("th", { scope: "col" }, "En disputa"),
        el("th", { scope: "col" }, "Resueltos")
      ])),
      tbody
    ]));
  }

  async function descargarCsv() {
    btnDescargarCsv.disabled = true;
    limpiar(mensajesTablero);
    try {
      var csv = await window.API.obtenerCsvDemostracion();
      var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      var url = URL.createObjectURL(blob);
      var enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = "testimonioco-demostracion.csv";
      document.body.appendChild(enlace);
      enlace.click();
      document.body.removeChild(enlace);
      URL.revokeObjectURL(url);
      mostrarMensaje(mensajesTablero, "exito", "Descarga de CSV iniciada.");
    } catch (err) {
      mostrarMensaje(mensajesTablero, "error", err.mensaje || "No se pudo descargar el CSV.");
    } finally {
      btnDescargarCsv.disabled = false;
    }
  }

  /* ===================== REPORTE ANONIMO ===================== */
  formReporte.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var desc = repDesc.value.trim();
    if (desc.length < 10) {
      mostrarMensaje(mensajesReporte, "error", "Escriba una descripción más clara (mínimo 10 caracteres).");
      return;
    }
    btnEnviarReporte.disabled = true;
    limpiar(mensajesReporte);
    limpiar(salidaReporte);
    try {
      var res = await window.API.crearReporteAnonimo({
        ciudad: repCiudad.value,
        tipo: repTipo.value,
        descripcion: desc
      });
      repDesc.value = "";
      repCodigo.value = res.codigo || "";
      salidaReporte.appendChild(el("div", { className: "tarjeta tarjeta-confirmada" }, [
        el("strong", {}, "Reporte recibido"),
        el("div", { className: "codigo-caja" }, res.codigo || "—"),
        el("p", { style: "margin-bottom:0" }, "Guarde este código para consultar el estado.")
      ]));
    } catch (err) {
      mostrarMensaje(mensajesReporte, "error", err.mensaje || "No se pudo enviar el reporte.");
    } finally {
      btnEnviarReporte.disabled = false;
    }
  });

  formConsultarReporte.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var codigo = repCodigo.value.trim();
    if (!codigo) {
      mostrarMensaje(mensajesReporte, "error", "Escriba el código de su reporte.");
      return;
    }
    btnConsultarReporte.disabled = true;
    limpiar(mensajesReporte);
    limpiar(salidaConsultaReporte);
    try {
      var res = await window.API.consultarReporteAnonimo(codigo);
      salidaConsultaReporte.appendChild(el("div", { className: "tarjeta tarjeta-primaria" }, [
        el("span", { className: "insignia insignia-primaria" }, "Estado: " + window.TC.etiquetaEstado(res.estado)),
        res.ciudad ? el("p", { style: "margin-top:0.5rem;margin-bottom:0.25rem" }, "Ciudad: " + window.TC.etiquetaCiudad(res.ciudad)) : null,
        el("p", { style: "margin-top:0.5rem;margin-bottom:0" }, res.mensaje || "Su reporte está registrado para revisión humana.")
      ]));
    } catch (err) {
      mostrarMensaje(mensajesReporte, "error", err.mensaje || "No encontramos un reporte con ese código.");
    } finally {
      btnConsultarReporte.disabled = false;
    }
  });

  /* Eventos iniciales */
  tabReales.addEventListener("click", function () { cambiarPestana("reales"); });
  tabDemo.addEventListener("click", function () { cambiarPestana("demo"); });
  filtroCiudadReales.addEventListener("change", function () {
    contratosVisibles = 20;
    dibujarDatosReales();
  });
  filtroCiudadDemo.addEventListener("change", dibujarDemostracion);
  btnRefrescarDemo.addEventListener("click", cargarDemostracion);
  btnDescargarCsv.addEventListener("click", descargarCsv);

  cargarDatosReales();
  cargarDemostracion();
})();
