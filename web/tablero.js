/* TestimonioCo: primero la respuesta, después el detalle. Los reales y la demostración nunca se mezclan. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, formatoCifraPublica, etiquetaCiudad, aviso, millones } = window.TC;
  const API = window.API;
  const vista = document.getElementById("vista");
  const bDemo = document.getElementById("v-demo"), bReal = document.getElementById("v-real"), dlg = document.getElementById("dlg");
  const SEM = [["confirmados", "Confirmó que le llegó", "c-bien"], ["pendientes", "Falta que responda", "c-pend"], ["en_disputa", "En disputa", "c-disp"], ["resueltos", "Caso cerrado", "c-res"]];
  const DIN = [["retirado", "Entregado, según la entidad", "c-ret"], ["aprobado_sin_retirar", "Aprobado, sin retirar", "c-apr"], ["reserva", "Reserva para reclamos", "c-rsv"], ["sin_asignar", "Sin asignar", "c-sin"]];
  let modo = location.hash === "#reales" ? "real" : "demo", reales = null, ciudad = "", texto = "", cuantos = 10, huella = "";

  function boton(t, f, clase) { const b = el("button", { type: "button", className: "b " + (clase || "") }, t); b.addEventListener("click", f); return b; }
  function tira(partes, etiqueta) {
    const nums = partes.map((p) => (typeof p[0] === "number" ? p[0] : 0));
    return el("div", { className: "tira", role: "img", "aria-label": etiqueta }, partes.map((p, i) => (nums[i] ? el("span", { className: p[1], style: "flex:" + nums[i] + " 1 0" }) : null)));
  }
  const leyenda = (filas) => el("ul", { className: "ley" }, filas.map((f) => el("li", {}, [el("i", { className: f[2] }), f[0], el("b", { className: "num" }, f[1])])));

  function cambiar(m) {
    modo = m; huella = "";
    bDemo.setAttribute("aria-pressed", String(m === "demo")); bReal.setAttribute("aria-pressed", String(m === "real"));
    history.replaceState(null, "", m === "real" ? "#reales" : "#demostracion");
    limpiar(vista); vista.appendChild(el("p", { className: "vacio" }, "Cargando…"));
    if (m === "demo") demo(); else real();
  }
  const falla = (e, otra) => { limpiar(vista); vista.appendChild(el("div", { className: "caja" }, [el("p", {}, e.mensaje), boton("Intentar de nuevo", otra)])); };



  /* ---------- Google Maps: se usa si hay clave y carga; si no, queda el mapa SVG ---------- */
  const CENTROS = { cali: { lat: 3.4516, lng: -76.532 }, pereira: { lat: 4.8133, lng: -75.6961 }, manizales: { lat: 5.0703, lng: -75.5138 } };
  let promesaGoogle = null;
  function cargarGoogle() {
    if (promesaGoogle) return promesaGoogle;
    promesaGoogle = API.obtenerConfigPublica().then((c) => new Promise((ok, no) => {
      if (!c.google_maps_key) { no(new Error("sin clave")); return; }
      if (window.google && window.google.maps) { ok(window.google.maps); return; }
      window.__tcMapaListo = () => ok(window.google.maps);
      window.gm_authFailure = () => { no(new Error("clave rechazada")); window.dispatchEvent(new Event("tc-mapa-fallo")); };
      const t = document.createElement("script");
      t.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(c.google_maps_key) + "&callback=__tcMapaListo&loading=async&language=es&region=CO";
      t.async = true; t.onerror = () => no(new Error("sin conexión"));
      document.head.appendChild(t);
      setTimeout(() => no(new Error("tardó demasiado")), 8000);
    }));
    promesaGoogle.catch(() => { /* se queda en null solo si falla la carga; con la clave rechazada no se reintenta */ });
    return promesaGoogle;
  }
  function mapaGoogle(gm, contenedor, ciudades, elegir, pintarPanel) {
    const mapa = new gm.Map(contenedor, { center: { lat: 4.25, lng: -76.0 }, zoom: 8, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, gestureHandling: "cooperative" });
    ciudades.forEach((c) => {
      if (!CENTROS[c.ciudad]) return;
      const oculto = c.fuerza === null;
      const m = new gm.Marker({ map: mapa, position: CENTROS[c.ciudad], title: etiquetaCiudad(c.ciudad), label: { text: etiquetaCiudad(c.ciudad), color: "#13262b", fontWeight: "700", fontSize: "14px" },
        icon: { path: gm.SymbolPath.CIRCLE, scale: 11, labelOrigin: new gm.Point(c.ciudad === "manizales" ? 0 : 0, c.ciudad === "manizales" ? -2.6 : 2.6), fillColor: oculto ? "#ffffff" : "#c2500a", fillOpacity: oculto ? 1 : 0.25 + 0.75 * c.fuerza, strokeColor: oculto ? "#52666c" : "#c2500a", strokeWeight: 2 } });
      m.addListener("click", () => { elegir(c.ciudad); });
    });
    return mapa;
  }

  /* ---------- mapa esquemático (SVG, sin servicios externos) ---------- */
  const SVGNS = "http://www.w3.org/2000/svg", PUNTOS = { cali: [75, 295, "left"], pereira: [190, 105, "left"], manizales: [225, 55, "left"] };
  let elegida = "";
  function sv(tag, attrs, hijos) {
    const n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach((k) => n.setAttribute(k === "className" ? "class" : k, attrs[k]));
    (hijos || []).forEach((h) => n.appendChild(typeof h === "string" ? document.createTextNode(h) : h));
    return n;
  }
  /* ciudades: [{ciudad, fuerza (0 a 1 o null), lineas: [[etiqueta, valor]]}] */
  function mapa(titulo, nota, ciudades) {
    const panel = el("div", { className: "mapa-panel", "aria-live": "polite" });
    const dibujo = sv("svg", { viewBox: "0 0 300 360", role: "group", "aria-label": titulo, className: "mapa-svg" });
    function pintarPanel() {
      limpiar(panel);
      const c = ciudades.find((x) => x.ciudad === elegida);
      if (!c) { panel.appendChild(el("p", { className: "suave" }, "Toque una ciudad para ver sus cifras.")); return; }
      panel.appendChild(el("h3", {}, etiquetaCiudad(c.ciudad)));
      panel.appendChild(el("ul", { className: "ley" }, c.lineas.map((l) => el("li", {}, [l[0], el("b", { className: "num" }, l[1])]))));
    }
    function pintar() {
      while (dibujo.firstChild) dibujo.removeChild(dibujo.firstChild);
      dibujo.appendChild(sv("rect", { x: 4, y: 4, width: 292, height: 352, rx: 18, className: "mapa-fondo" }));
      ciudades.forEach((c) => {
        const p = PUNTOS[c.ciudad]; if (!p) return;
        const sel = c.ciudad === elegida, oculto = c.fuerza === null;
        const g = sv("g", { tabindex: "0", role: "button", "aria-pressed": String(sel), "aria-label": etiquetaCiudad(c.ciudad) + ". " + c.lineas.map((l) => l[0] + ": " + l[1]).join(". "), className: "mapa-ciudad" + (sel ? " sel" : "") }, [
          sv("circle", { cx: p[0], cy: p[1], r: sel ? 26 : 22, className: oculto ? "mapa-punto vacio" : "mapa-punto", "fill-opacity": oculto ? 1 : (0.25 + 0.75 * c.fuerza).toFixed(2) }),
          sv("text", { x: p[0] + (p[2] === "left" ? -32 : 32), y: p[1] + 5, "text-anchor": p[2] === "left" ? "end" : "start", className: "mapa-texto" }, [etiquetaCiudad(c.ciudad)])]);
        const elegir = () => { elegida = sel ? "" : c.ciudad; pintar(); pintarPanel(); };
        g.addEventListener("click", elegir);
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegir(); } });
        dibujo.appendChild(g);
      });
    }
    pintar(); pintarPanel();
    const cuerpo = el("div", { className: "mapa-cuerpo" }, [dibujo, panel]);
    const pie = el("p", { className: "suave chico" }, nota + " Mapa esquemático: no está a escala y no muestra personas ni barrios. Más oscuro, más atención.");
    cargarGoogle().then((gm) => {
      const caja = el("div", { className: "mapa-google", role: "region", "aria-label": titulo + ". Mapa de Google" });
      cuerpo.replaceChild(caja, dibujo);
      window.addEventListener("tc-mapa-fallo", () => {
        if (caja.parentNode === cuerpo) cuerpo.replaceChild(dibujo, caja);
        pie.textContent = nota + " Mapa esquemático: Google Maps no está disponible. No está a escala y no muestra personas ni barrios.";
      }, { once: true });
      mapaGoogle(gm, caja, ciudades, (ciudad) => { elegida = ciudad; pintarPanel(); }, pintarPanel);
      pie.textContent = nota + " Mapa de Google: solo marca las ciudades, no personas ni barrios. Más oscuro, más atención.";
    }).catch(() => {});
    return el("section", { className: "caja mapa" }, [el("h2", {}, titulo), cuerpo, pie]);
  }

  /* ---------- demostración ---------- */
  async function demo() {
    let d;
    try { d = await API.obtenerDemostracion(); } catch (e) { if (!huella && modo === "demo") falla(e, demo); return; }
    if (modo !== "demo") return;
    const h = JSON.stringify(d.ciudades);
    if (h === huella) return;
    huella = h;
    const suma = (k) => d.ciudades.reduce((a, c) => a + (typeof c.semaforo[k] === "number" ? c.semaforo[k] : NaN), 0);
    const rep = suma("reportados"), conf = suma("confirmados"), disp = suma("en_disputa");
    const abierta = vista.querySelector("details[open]") !== null;
    limpiar(vista);
    vista.appendChild(el("header", { className: "titular" }, [
      el("span", { className: "et et-ojo sello" }, "Datos ficticios, para mostrar cómo funciona"),
      el("h1", {}, isNaN(rep) || isNaN(conf) ? "¿Llegó la ayuda?" : "De " + rep + " entregas reportadas, " + conf + " personas confirman que les llegó."),
      el("p", { className: "suave" }, (isNaN(disp) ? "" : disp + " están en disputa. ") + "Actualizado: " + formatoFecha(d.actualizado_al))]));
    vista.appendChild(mapa("Mapa de entregas por revisar", "Datos ficticios. Color: parte de las entregas sin confirmar o en disputa.", d.ciudades.map((c) => {
      const s = c.semaforo, ok = ["reportados", "pendientes", "en_disputa"].every((k) => typeof s[k] === "number") && s.reportados > 0;
      return { ciudad: c.ciudad, fuerza: ok ? (s.pendientes + s.en_disputa) / s.reportados : null,
        lineas: [["Entregas reportadas", formatoCifraPublica(s.reportados)]].concat(SEM.map((x) => [x[1], formatoCifraPublica(s[x[0]])]), [["Dinero destinado", millones(c.dinero.destinado)]]) };
    })));
    vista.appendChild(el("div", { className: "cajas" }, d.ciudades.map((c) => el("article", { className: "caja", "data-ciudad": c.ciudad }, [
      el("div", { className: "cab" }, [el("h2", {}, etiquetaCiudad(c.ciudad)), el("span", { className: "suave" }, c.semaforo.reportados === null ? "Total oculto" : c.semaforo.reportados + " entregas")]),
      tira(SEM.map((s) => [c.semaforo[s[0]], s[2]]), "Respuestas en " + etiquetaCiudad(c.ciudad)),
      leyenda(SEM.map((s) => [s[1], formatoCifraPublica(c.semaforo[s[0]]), s[2]])),
      el("h3", { style: "margin-top:6px" }, "Dinero: " + millones(c.dinero.destinado)),
      tira(DIN.map((s) => [c.dinero[s[0]], s[2]]), "Dinero en " + etiquetaCiudad(c.ciudad)),
      leyenda(DIN.map((s) => [s[1], millones(c.dinero[s[0]]), s[2]])),
      el("p", { className: "suave chico" }, millones(c.para_informales) + " separados para informales.")]))));
    const cols = [["Reportados", (c) => formatoCifraPublica(c.semaforo.reportados)]].concat(SEM.map((s) => [s[1], (c) => formatoCifraPublica(c.semaforo[s[0]])]), [["Destinado", (c) => formatoPesos(c.dinero.destinado)]], DIN.map((s) => [s[1], (c) => formatoPesos(c.dinero[s[0]])]));
    const tabla = el("details", { className: "caja" }, [el("summary", {}, "Ver todo en una tabla"), el("div", { className: "tabla", tabindex: "0", role: "region", "aria-label": "Tabla de cifras" }, el("table", {}, [el("thead", {}, el("tr", {}, [el("th", { scope: "col" }, "Dato")].concat(d.ciudades.map((c) => el("th", { scope: "col" }, etiquetaCiudad(c.ciudad)))))), el("tbody", {}, cols.map((x) => el("tr", {}, [el("th", { scope: "row" }, x[0])].concat(d.ciudades.map((c) => el("td", { className: "num" }, x[1](c)))))))]))]);
    tabla.open = abierta;
    vista.appendChild(tabla);
    vista.appendChild(el("div", { className: "fila" }, [el("a", { className: "b", href: "/api/publico/demostracion.csv", download: "demostracion.csv" }, "Descargar CSV"), el("span", { className: "suave" }, "Los grupos de menos de 5 personas se ocultan.")]));
  }
  setInterval(() => { if (modo === "demo" && !document.hidden) demo(); }, 5000);

  /* ---------- datos reales ---------- */
  async function real() {
    if (!reales) { try { reales = await API.obtenerContratosReales(); } catch (e) { if (modo === "real") falla(e, real); return; } }
    if (modo !== "real") return;
    limpiar(vista);
    const todos = reales.contratos, plano = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (!todos.length) { vista.appendChild(el("p", { className: "vacio" }, "Aún no hay una copia de los contratos.")); return; }
    const monto = (c) => (c.valor_del_contrato == null ? null : Number(c.valor_del_contrato));
    const total = reales.resumen.reduce((a, r) => a + r.valor, 0), max = Math.max(...reales.resumen.map((r) => r.valor));
    const informales = todos.filter((c) => /vendedor\w* informal/.test(plano(c.objeto_del_contrato).replace(/\s+/g, " ")));
    vista.appendChild(el("header", { className: "titular" }, [
      el("span", { className: "et et-bien sello" }, reales.origen === "croma" ? "Datos reales vía API de Croma" : "Contratos reales de SECOP II (datos.gov.co)"),
      el("h1", {}, todos.length + " contratos por el sismo. " + (informales.length === 1 ? "Uno menciona" : informales.length + " mencionan") + " a los vendedores informales."),
      el("p", { className: "suave" }, "Suman " + millones(Math.round(total / 1e6) * 1e6) + ". Incluyen escombros, taludes y alimentos. Es una cifra parcial."),
      el("p", { className: "suave" }, Object.keys(reales.por_plataforma || {}).map((k) => reales.por_plataforma[k] + " de " + k).join(" · "))]));
    if (informales.length) vista.appendChild(el("section", { className: "destacado" }, [el("p", {}, "Ese contrato aparece en datos abiertos con un valor de"), el("p", { className: "grande num" }, formatoPesos(monto(informales[0]))), el("p", {}, "Eso no prueba que no se pagó. Con ese dato no se puede saber cuánto llegó."), el("p", { className: "suave" }, informales[0].nombre_entidad + " · " + informales[0].id_contrato)]));
    vista.appendChild(mapa("Mapa de contratos", "Datos reales (" + reales.fuente + "). Color: valor contratado.", reales.resumen.map((r) => ({ ciudad: r.ciudad, fuerza: max ? r.valor / max : 0,
      lineas: [["Contratos", String(r.contratos)], ["Valor", millones(Math.round(r.valor / 1e6) * 1e6)]] }))));
    const lista = el("div", { className: "contratos" });
    const barras = el("div", { className: "barras" });
    function pintarBarras() {
      limpiar(barras);
      reales.resumen.slice().sort((a, b) => b.valor - a.valor).forEach((r) => {
        const b = el("button", { type: "button", "aria-pressed": String(!ciudad || ciudad === r.ciudad) }, [el("span", {}, [el("b", {}, etiquetaCiudad(r.ciudad)), el("span", { className: "num" }, r.contratos + " contratos · " + millones(Math.round(r.valor / 1e6) * 1e6))]), el("span", { className: "pista" }, el("i", { style: "width:" + (100 * r.valor / max) + "%" }))]);
        b.addEventListener("click", () => { ciudad = ciudad === r.ciudad ? "" : r.ciudad; cuantos = 10; pintarBarras(); pintarLista(); });
        barras.appendChild(b);
      });
    }
    const tit = el("h2", {});
    function pintarLista() {
      const q = plano(texto);
      const f = todos.filter((c) => (!ciudad || plano(c.ciudad) === ciudad) && (!q || plano([c.objeto_del_contrato, c.nombre_entidad, c.id_contrato].join(" ")).includes(q))).sort((a, b) => (monto(b) || 0) - (monto(a) || 0));
      tit.textContent = f.length + " contratos" + (ciudad ? " en " + etiquetaCiudad(ciudad) : "");
      limpiar(lista);
      f.slice(0, cuantos).forEach((c) => {
        const o = String(c.objeto_del_contrato || "Sin descripción").replace(/\s+/g, " ").toLowerCase(), m = monto(c);
        const bonito = o.charAt(0).toUpperCase() + o.slice(1);
        lista.appendChild(el("article", { className: "contrato" }, [el("span", {}, [el("b", {}, c.nombre_entidad), el("b", { className: "num" }, m === null ? "Sin dato" : formatoPesos(m))]),
          bonito.length > 130 ? el("details", {}, [el("summary", { style: "font-weight:400;color:inherit" }, bonito.slice(0, 120) + "…"), el("p", {}, bonito)]) : el("p", {}, bonito),
          el("p", { className: "suave chico" }, [c.plataforma, etiquetaCiudad(c.ciudad), formatoFecha(String(c.fecha_de_firma || "").slice(0, 10)), c.estado_contrato, c.id_contrato].filter(Boolean).join(" · "))]));
      });
      if (f.length > cuantos) lista.appendChild(boton("Ver más", () => { cuantos += 20; pintarLista(); }));
    }
    const busca = el("input", { type: "search", id: "busca", value: texto, placeholder: "Alimentos, escombros, vendedores…" });
    busca.addEventListener("input", () => { texto = busca.value; cuantos = 10; pintarLista(); });
    vista.appendChild(el("section", { className: "caja" }, [el("h2", {}, "¿Dónde se contrató?"), barras, el("p", { className: "suave chico" }, "Toque una ciudad para filtrar. Es la ciudad de la entidad que contrata.")]));
    vista.appendChild(el("section", { className: "caja" }, [tit, el("div", { className: "campo" }, [el("label", { htmlFor: "busca" }, "Buscar en los contratos"), busca]), lista]));
    vista.appendChild(el("p", { className: "suave" }, "Fuente: " + reales.fuente + ". Actualizado: " + formatoFecha(reales.actualizado_al)));
    pintarBarras(); pintarLista();
  }

  /* ---------- reporte anónimo ---------- */
  function reporte() {
    limpiar(dlg);
    const tipos = [["cobro_indebido", "Cobraron por la ayuda"], ["entrega_incompleta", "Entregaron menos"], ["demora", "Demora sin explicación"], ["otro", "Otra cosa"]];
    let tipo = "";
    const ci = el("select", { id: "r-ciudad" }, ["pereira", "cali", "manizales"].map((c) => el("option", { value: c }, etiquetaCiudad(c))));
    const que = el("textarea", { id: "r-que", maxlength: "500" });
    const fichas = tipos.map((t) => { const b = el("button", { type: "button", className: "ficha", "aria-pressed": "false" }, t[1]); b.addEventListener("click", () => { tipo = t[0]; fichas.forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }); return b; });
    const f = el("form", { noValidate: true }, [el("h2", { id: "dlg-t" }, "Reportar algo irregular"), el("p", {}, "Es anónimo. No escriba nombres, cédulas ni teléfonos."),
      el("fieldset", { className: "campo", style: "border:0;padding:0;margin:0" }, [el("legend", { style: "margin-bottom:6px" }, "¿Qué pasó?"), el("div", { className: "fichas" }, fichas)]),
      el("div", { className: "campo" }, [el("label", { htmlFor: "r-ciudad" }, "¿En qué ciudad?"), ci]), el("div", { className: "campo" }, [el("label", { htmlFor: "r-que" }, "Cuéntenos un poco más"), que]),
      el("div", { className: "fila" }, [el("button", { type: "submit", className: "b b-si" }, "Enviar reporte"), boton("Cerrar", () => dlg.close())]), boton("Ya reporté. Quiero ver en qué va.", seguir, "b-texto")]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (!tipo || !que.value.trim()) { aviso(tipo ? "Cuéntenos un poco más." : "Elija qué pasó.", true); return; }
      try {
        const r = await API.crearReporteAnonimo({ ciudad: ci.value, tipo, descripcion: que.value.trim() });
        limpiar(dlg);
        dlg.appendChild(el("form", { method: "dialog" }, [el("h2", { id: "dlg-t" }, "Gracias. Lo recibimos."), el("p", {}, "Guarde este código para ver en qué va:"), el("p", { className: "codigo codigo-consulta" }, r.codigo), el("p", { className: "suave" }, "Nada se publica sin revisión de una persona."), el("button", { className: "b b-si" }, "Listo")]));
      } catch (e) { aviso(e.mensaje, true); }
    });
    dlg.appendChild(f);
    if (!dlg.open) dlg.showModal();
  }
  function seguir() {
    limpiar(dlg);
    const c = el("input", { id: "r-cod", type: "text", placeholder: "RP-XXXX-XXXX", autocomplete: "off" }), sale = el("div", { "aria-live": "polite" });
    const f = el("form", { noValidate: true }, [el("h2", { id: "dlg-t" }, "Ver mi reporte"), el("div", { className: "campo" }, [el("label", { htmlFor: "r-cod" }, "Código del reporte"), c]), sale, el("div", { className: "fila" }, [el("button", { type: "submit", className: "b b-si" }, "Consultar"), boton("Cerrar", () => dlg.close())])]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault(); limpiar(sale);
      try { const r = await API.consultarReporteAnonimo(c.value.trim()); sale.appendChild(el("p", { className: "nota nota-bien" }, r.estado === "recibido" ? "Recibido. Una persona lo va a revisar." : r.estado)); } catch (e) { sale.appendChild(el("p", { className: "nota nota-ojo" }, e.mensaje)); }
    });
    dlg.appendChild(f);
  }

  bDemo.addEventListener("click", () => cambiar("demo"));
  bReal.addEventListener("click", () => cambiar("real"));
  document.getElementById("reportar").addEventListener("click", reporte);
  cambiar(modo);
})();
