/* YANA: primero la respuesta, después el detalle. Datos oficiales y registros de YANA nunca se mezclan. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, formatoCifraPublica, etiquetaCiudad, aviso, millones, nuevaClaveIdempotencia } = window.TC;
  const API = window.API;
  const vista = document.getElementById("vista");
  const bDemo = document.getElementById("v-demo"), bReal = document.getElementById("v-real"), dlg = document.getElementById("dlg");
  const SEM = [["confirmados", "Confirmó que le llegó", "c-bien"], ["pendientes", "Falta que responda", "c-pend"], ["en_disputa", "En disputa", "c-disp"], ["resueltos", "Caso cerrado", "c-res"]];
  const DIN = [["retirado", "Entregado, según la entidad", "c-ret"], ["aprobado_sin_retirar", "Aprobado, sin retirar", "c-apr"], ["reserva", "Reserva para reclamos", "c-rsv"], ["sin_asignar", "Sin asignar", "c-sin"]];
  let modo = /^#(entregas|demostracion)$/.test(location.hash) ? "demo" : "real", reales = null, dane = null, ciudad = "", texto = "", cuantos = 10, huella = "";

  function boton(t, f, clase) { const b = el("button", { type: "button", className: "b " + (clase || "") }, t); b.addEventListener("click", f); return b; }
  function tira(partes, etiqueta) {
    const nums = partes.map((p) => (typeof p[0] === "number" ? p[0] : 0));
    return el("div", { className: "tira", role: "img", "aria-label": etiqueta }, partes.map((p, i) => (nums[i] ? el("span", { className: p[1], style: "flex:" + nums[i] + " 1 0" }) : null)));
  }
  const leyenda = (filas) => el("ul", { className: "ley" }, filas.map((f) => el("li", {}, [el("i", { className: f[2] }), f[0], el("b", { className: "num" }, f[1])])));

  function cambiar(m) {
    modo = m; huella = "";
    bDemo.setAttribute("aria-pressed", String(m === "demo")); bReal.setAttribute("aria-pressed", String(m === "real"));
    history.replaceState(null, "", m === "real" ? "#reales" : "#entregas");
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

  /* ---------- entregas registradas en YANA ---------- */
  let demoEnCurso = false;
  async function demo() {
    if (demoEnCurso) return;
    demoEnCurso = true;
    try { await cargarDemo(); } finally { demoEnCurso = false; }
  }
  async function cargarDemo() {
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
      el("span", { className: "et et-ojo sello" }, "Registros de prueba: aún ninguna alcaldía carga entregas reales"),
      el("h1", {}, isNaN(rep) || isNaN(conf) ? "¿Llegó la ayuda?" : "De " + rep + " entregas reportadas, " + conf + " personas confirman que les llegó."),
      el("p", { className: "suave" }, (isNaN(disp) ? "" : disp + " están en disputa. ") + "Actualizado: " + formatoFecha(d.actualizado_al))]));
    if (d.metricas) vista.appendChild(metas(d.metricas));
    if (d.metricas && d.metricas.a_quien_llega) vista.appendChild(aQuien(d.metricas.a_quien_llega));
    if (d.metricas && d.metricas.enfoque_diferencial) vista.appendChild(enfoque(d.metricas.enfoque_diferencial));
    vista.appendChild(mapa("Mapa de entregas por revisar", "Registros de prueba. Color: parte de las entregas sin confirmar o en disputa.", d.ciudades.map((c) => {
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
      el("p", { className: "suave chico" }, millones(c.para_informales) + " separados para informales."),
      (c.programas || []).length ? el("dl", { className: "datos programa-origen" }, c.programas.map((p) => el("div", {}, [
        el("dt", {}, p.programa), el("dd", {}, [el("b", {}, "Lo da: "), p.quien_da_texto, el("br"), el("b", {}, "Cómo llega: "), p.como_llega_texto])]))) : null]))));
    const cols = [["Reportados", (c) => formatoCifraPublica(c.semaforo.reportados)]].concat(SEM.map((s) => [s[1], (c) => formatoCifraPublica(c.semaforo[s[0]])]), [["Destinado", (c) => formatoPesos(c.dinero.destinado)]], DIN.map((s) => [s[1], (c) => formatoPesos(c.dinero[s[0]])]));
    const tabla = el("details", { className: "caja" }, [el("summary", {}, "Ver todo en una tabla"), el("div", { className: "tabla", tabindex: "0", role: "region", "aria-label": "Tabla de cifras" }, el("table", {}, [el("thead", {}, el("tr", {}, [el("th", { scope: "col" }, "Dato")].concat(d.ciudades.map((c) => el("th", { scope: "col" }, etiquetaCiudad(c.ciudad)))))), el("tbody", {}, cols.map((x) => el("tr", {}, [el("th", { scope: "row" }, x[0])].concat(d.ciudades.map((c) => el("td", { className: "num" }, x[1](c)))))))]))]);
    tabla.open = abierta;
    vista.appendChild(tabla);
    vista.appendChild(el("div", { className: "fila" }, [el("a", { className: "b", href: "/api/publico/demostracion.csv", download: "demostracion.csv" }, "Descargar CSV"), el("span", { className: "suave" }, "Los grupos de menos de 5 personas se ocultan.")]));
  }
  setInterval(() => { if (modo === "demo" && !document.hidden) demo(); }, 5000);

  /* Una persona en dos ciudades cuenta en cada ciudad, pero una sola vez en el total. */
  function sumaCiudades(r) {
    const suma = r.por_ciudad.reduce((a, c) => a + (typeof c.personas === "number" ? c.personas : NaN), 0);
    if (isNaN(suma) || typeof r.personas_unicas !== "number" || suma <= r.personas_unicas) return null;
    return el("p", { className: "suave chico" }, "Por ciudad suman " + formatoCifraPublica(suma) + ": quien está en dos ciudades cuenta en ambas. En el total, una sola vez.");
  }
  /* Duplicados: alertas antes de entregar, revisadas por una persona. */
  function duplicados(c) {
    if (!c || typeof c.duplicados_detectados !== "number" || !c.duplicados_detectados) return null;
    const abiertas = c.duplicados_detectados - c.duplicados_revisados, validas = c.duplicados_revisados - (c.duplicados_frenados || 0);
    return el("div", { className: "nota" }, [
      el("p", {}, [el("b", {}, formatoCifraPublica(c.duplicados_detectados) + " posibles duplicados"), " detectados antes de entregar."]),
      el("p", { className: "chico" }, formatoCifraPublica(c.duplicados_frenados || 0) + " no recibieron un segundo apoyo. " +
        (validas > 0 ? validas + (validas === 1 ? " se revisó y sí podía recibir. " : " se revisaron y sí podían recibir. ") : "") +
        (abiertas > 0 ? abiertas + " siguen en revisión." : "Todos revisados.")),
      el("p", { className: "suave chico" }, "Ejemplo: alguien en el archivo de Cali pide otra vez en Pereira. YANA avisa; una persona decide.")]);
  }

  /* Las dos métricas de éxito del reto */
  function porcentaje(a, b) { return typeof a === "number" && typeof b === "number" && b > 0 ? Math.round(100 * a / b) + " %" : "—"; }
  function metas(m) {
    const r = m.registro_unico, a = m.apoyos;
    return el("section", { className: "caja" }, [
      el("h2", {}, "Las dos metas del reto"),
      el("div", { className: "cajas" }, [
        el("div", { className: "meta" }, [
          el("p", { className: "suave" }, "1. Comerciantes en un registro único de las tres ciudades"),
          el("p", { className: "grande num" }, formatoCifraPublica(r.personas_unicas)),
          r.nuevas_fuera_de_archivos !== undefined ? el("p", { className: "chico" }, [el("b", {}, formatoCifraPublica(r.nuevas_fuera_de_archivos)), " no estaban en ningún archivo de las alcaldías y ahora están identificadas."]) : null,
          el("p", { className: "chico" }, r.por_ciudad.map((c) => etiquetaCiudad(c.ciudad) + ": " + formatoCifraPublica(c.personas)).join(" · ")),
          sumaCiudades(r),
          el("p", { className: "suave chico" }, "Cruza los archivos de Cali, Pereira y Manizales con el registro por chat. Repetidas entre fuentes: " + formatoCifraPublica(r.repetidas_entre_fuentes) + ". Una persona revisa cada alerta."),
          duplicados(m.complementarios),
          el("p", { className: "chico" }, "Cada persona queda caracterizada: qué vende, cómo vende (ambulante, puesto fijo o tienda), qué perdió, cuántas personas viven del negocio y, si quiere, el enfoque diferencial."),
          el("p", { className: "chico" }, [el("b", {}, "Meta: por definir con las alcaldías. "), "Referencia del reto: en Cali hay 7.263 unidades productivas afectadas."])]),
        el("div", { className: "meta" }, [
          el("p", { className: "suave" }, "2. Apoyos que cualquiera puede consultar"),
          el("p", { className: "grande num" }, porcentaje(a.consultables, a.reportados)),
          el("p", { className: "chico" }, "Tienen qué, cuánto, cuándo y dónde."),
          el("p", { className: "chico" }, [el("b", {}, porcentaje(a.confirmados_por_quien_recibe, a.reportados)), " además tienen la confirmación de quien lo recibió."]),
          el("p", { className: "chico" }, [el("b", {}, "Meta: por definir. "), "No inventamos metas: se comparan cuando la entidad las publique."]),
          el("p", { className: "chico" }, [el("b", {}, "Línea base: "), "hoy no hay medición. Se fija con la primera carga real de entregas de cada alcaldía y desde ahí YANA la mide todos los días."]),
          el("p", { className: "chico" }, el("a", { href: "/api/publico/apoyos.csv", download: "apoyos_publicos.csv" }, "Descargar todas las entregas (CSV)"))])]),
      m.complementarios ? el("p", { className: "chico" }, [el("b", {}, "Reportes ciudadanos: "), formatoCifraPublica(m.complementarios.reportes_recibidos) + " recibidos. " + formatoCifraPublica(m.complementarios.reportes_con_estado_actualizado) + " ya tienen respuesta o están en revisión. ", el("button", { type: "button", className: "b b-texto chico", onclick: () => reporte() }, "Reportar algo irregular")]) : null,
      el("p", { className: "suave chico" }, "Lo observado sale de los registros de YANA, que aún son de prueba.")]);
  }

  /* A quién afecta: ambulantes, puestos fijos, tenderos y sus familias. Solo totales. */
  function aQuien(q) {
    const celda = (g, k) => el("td", { className: "num" }, formatoCifraPublica(g[k]));
    const f = q.familias;
    return el("section", { className: "caja", id: "a-quien" }, [
      el("h2", {}, "¿A quién le llega?"),
      el("p", { className: "suave" }, "Comerciantes registrados según cómo venden, y las familias que viven de esos negocios."),
      el("div", { className: "tabla", tabindex: "0", role: "region", "aria-label": "Comerciantes según cómo venden" }, el("table", {}, [
        el("thead", {}, el("tr", {}, ["Cómo vende", "Solicitudes", "Aprobadas", "Confirmaron que les llegó"].map((t) => el("th", { scope: "col" }, t)))),
        el("tbody", {}, q.formas.map((g) => el("tr", {}, [el("th", { scope: "row" }, g.grupo), celda(g, "solicitudes"), celda(g, "aprobadas"), celda(g, "confirmadas")])))])),
      el("p", {}, [el("b", { className: "num" }, typeof f.personas_que_dependen_al_menos === "number" ? "Al menos " + formatoCifraPublica(f.personas_que_dependen_al_menos) : "Sin dato suficiente"),
        " personas viven de los negocios registrados. ", el("b", {}, formatoCifraPublica(f.negocios_de_4_o_mas_personas)), " negocios sostienen a 4 personas o más."]),
      el("p", { className: "suave chico" }, "Lo dice cada comerciante al registrarse. Grupos de menos de 5 se ocultan. Con datos de prueba.")]);
  }

  /* Enfoque diferencial: ¿llegan los apoyos a quienes más lo necesitan? Solo totales. */
  function enfoque(e) {
    const fila = (nombre, g, cab) => el("tr", {}, [el("th", { scope: "row" }, cab ? el("b", {}, nombre) : nombre),
      el("td", { className: "num" }, formatoCifraPublica(g.solicitudes)),
      el("td", { className: "num" }, formatoCifraPublica(g.aprobadas) + (typeof g.aprobadas === "number" && typeof g.solicitudes === "number" && g.solicitudes > 0 ? " (" + porcentaje(g.aprobadas, g.solicitudes) + ")" : "")),
      el("td", { className: "num" }, formatoCifraPublica(g.confirmadas))]);
    return el("section", { className: "caja", id: "enfoque" }, [
      el("h2", {}, "¿Los apoyos llegan a quienes más lo necesitan?"),
      el("p", { className: "suave" }, "Enfoque diferencial: compara cada grupo con el total. Si un grupo tiene un porcentaje de aprobación mucho menor, vale la pena revisar por qué."),
      el("div", { className: "tabla", tabindex: "0", role: "region", "aria-label": "Apoyos por grupo de población" }, el("table", {}, [
        el("thead", {}, el("tr", {}, ["Grupo", "Solicitudes", "Aprobadas", "Confirmaron que les llegó"].map((t) => el("th", { scope: "col" }, t)))),
        el("tbody", {}, [fila("Todas las solicitudes", e.total, true)].concat(e.grupos.map((g) => fila(g.grupo, g))))])),
      el("p", { className: "suave chico" }, "Respondieron las preguntas opcionales: " + formatoCifraPublica(e.respondieron) + ". " + e.nota + " Con datos de prueba.")]);
  }

  /* ---------- Indicadores DANE y detalle complementario vía Croma ---------- */
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function trimestre(p) { const [a, m] = p.split("-").map(Number); return MESES[(m + 9) % 12] + "–" + MESES[m - 1] + " " + a; }
  function pct(v) { return String(v).replace(".", ",") + " %"; }
  let explicacion = null;
  function pintarExplicacion() {
    const zona = el("section", { className: "explica", "aria-live": "polite" });
    function mostrar(r) {
      limpiar(zona);
      const voz = window.speechSynthesis;
      zona.appendChild(el("span", { className: "et sello " + (r.origen === "ia" ? "et-bien" : "") }, r.origen === "ia" ? "Explicado con IA (Claude). Las cifras de abajo son la fuente." : "Las cifras, en frases cortas"));
      r.texto.split("\n").filter(Boolean).forEach((t) => zona.appendChild(el("p", {}, t)));
      if (voz) zona.appendChild(boton("🔊 Escuchar", () => { voz.cancel(); const u = new SpeechSynthesisUtterance(r.texto); u.lang = "es-CO"; u.rate = 0.95; voz.speak(u); }));
    }
    if (explicacion) mostrar(explicacion);
    else zona.appendChild(boton("💬 Explíqueme estas cifras en palabras sencillas", async () => {
      limpiar(zona); zona.appendChild(el("p", { className: "suave" }, "Un momento…"));
      try { explicacion = await API.explicarCifras(); mostrar(explicacion); }
      catch (e) { limpiar(zona); zona.appendChild(el("p", {}, "Ahora no se pudo. Las cifras están abajo.")); }
    }, "b-si"));
    vista.appendChild(zona);
  }
  function titularDane() {
    const suben = dane.ciudades.filter((x) => x.desempleo.antes && x.desempleo.ultimo.valor > x.desempleo.antes.valor).map((x) => etiquetaCiudad(x.ciudad));
    const lista = suben.length > 1 ? suben.slice(0, -1).join(", ") + " y " + suben[suben.length - 1] : suben.join("");
    const tasas = dane.ciudades.map((x) => x.trabajo_informal.valor);
    const contexto = "La GEIH estima empleo informal entre " + pct(Math.min.apply(null, tasas)) + " y " + pct(Math.max.apply(null, tasas)) + " en estas áreas metropolitanas.";
    return contexto + (suben.length ? " En " + lista + " subió el desempleo tras el sismo." : "");
  }
  function pintarDane() {
    const c = dane.contrato_pereira;
    const informalidad = dane.ciudades[0].trabajo_informal;
    if (c) vista.appendChild(el("section", { className: "caja" }, [
      el("span", { className: "et et-bien sello" }, "Expediente en SECOP II, vía Croma"),
      el("h2", {}, "Ese contrato, por dentro"),
      el("p", {}, "Contratación directa por " + String(c.modality_justification || "").toLowerCase() + ". Estado: " + String(c.status || "").toLowerCase() + "."),
      el("p", {}, "Valor: " + formatoPesos(c.value) + " · Facturado: " + formatoPesos(c.invoiced_value) + " · Pagado: " + formatoPesos(c.paid_value) + "."),
      el("p", { className: "suave chico" }, "Operador: " + c.provider + " · " + c.contract_id),
      el("p", { className: "suave chico" }, "La Alcaldía informó que inició los pagos. El sistema público no permite verificar cuánto llegó.")]));
    const tarjetas = dane.ciudades.map((x) => {
      const d = x.desempleo, sube = d.antes ? Math.round((d.ultimo.valor - d.antes.valor) * 10) / 10 : null;
      return el("div", { className: "caja" }, [
        el("h3", {}, etiquetaCiudad(x.ciudad)),
        el("p", {}, [el("b", { className: "grande num" }, pct(x.trabajo_informal.valor)), el("br"), "de la población ocupada tiene empleo informal (GEIH, " + x.trabajo_informal.periodo + ")."]),
        d.antes ? el("p", {}, ["Desempleo en " + d.territorio + ": ", el("b", { className: "num" }, pct(d.antes.valor)), " en " + trimestre(d.antes.periodo) + ", antes del sismo; ", el("b", { className: "num" }, pct(d.ultimo.valor)), " en " + trimestre(d.ultimo.periodo) + (sube > 0 ? " (sube " + pct(sube).replace(" %", " puntos") + ")." : ".")]) : null]);
    });
    vista.appendChild(el("section", { className: "caja" }, [
      el("span", { className: "et et-bien sello" }, "DANE GEIH · fuente oficial"),
      el("h2", {}, titularDane()),
      el("div", { className: "cajas" }, tarjetas),
      el("p", { className: "suave chico" }, ["Informalidad laboral: ", el("a", { href: informalidad.enlace, target: "_blank", rel: "noopener noreferrer" }, informalidad.fuente), ". Desempleo: " + dane.ciudades[0].desempleo.fuente + ", área metropolitana. Última consulta de datos: " + formatoFecha(dane.consultado) + ". El desempleo sube por muchas causas, no solo por el sismo."])]));
  }

  /* ---------- datos reales ---------- */
  // Solo para leer mejor: los datos guardados no cambian.
  /* UNGRD en vivo: se le pide al portal solo el total del sismo, no la base completa. */
  function pintarUngrd() {
    const cuerpo = el("div", { "aria-live": "polite" }, el("p", { className: "suave" }, "Consultando a la UNGRD en datos.gov.co…"));
    vista.appendChild(el("section", { className: "caja" }, [
      el("span", { className: "et et-bien sello" }, "UNGRD · consulta en vivo"),
      el("h2", {}, "Ayuda humanitaria que reporta la UNGRD"), cuerpo]));
    const fecha = (t) => t ? new Date(t + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" }) : "";
    API.obtenerAyudaUngrd().then((u) => {
      limpiar(cuerpo);
      if (!u.en_vivo) { cuerpo.appendChild(el("p", {}, "No se pudo consultar ahora a la UNGRD. " + (u.motivo || ""))); return; }
      if (!u.publicado) {
        cuerpo.appendChild(el("p", {}, ["La UNGRD todavía no publica datos del sismo de 2026: su reporte de emergencias llega hasta el ", el("b", {}, fecha(u.datos_hasta)), "."]));
        cuerpo.appendChild(el("p", { className: "suave" }, "Cuando lo publique, aquí aparecerán por ciudad las familias atendidas, los kits entregados y el valor de la ayuda, sin hacer nada más. YANA podrá cruzar lo que reporta la UNGRD con lo que confirma quien recibe."));
      } else {
        cuerpo.appendChild(el("div", { className: "cajas" }, u.ciudades.map((c) => el("div", { className: "caja" }, [
          el("h3", {}, c.ciudad), el("p", {}, [el("b", { className: "grande num" }, formatoPesos(c.valor)), el("br"), "en ayuda humanitaria reportada"]),
          el("p", { className: "chico" }, c.familias.toLocaleString("es-CO") + " familias · " + c.kits_alimento.toLocaleString("es-CO") + " kits de alimento · " + c.kits_aseo.toLocaleString("es-CO") + " kits de aseo")]))));
      }
      cuerpo.appendChild(el("p", { className: "suave chico" }, [el("a", { href: u.enlace, target: "_blank", rel: "noopener noreferrer" }, u.fuente), ". Consultado en vivo en " + String(u.segundos).replace(".", ",") + " s, sin descargar la base."]));
    }).catch((e) => { limpiar(cuerpo); cuerpo.appendChild(el("p", {}, "No se pudo consultar ahora a la UNGRD. " + (e.mensaje || ""))); });
  }

  function firmaContrato(c) {
    const entidad = String(c.nombre_entidad || "").replace(/\s*-\s*oficial\s*$/i, "").toLowerCase()
      .split(/\s+/).map((p, i) => (i && /^(de|del|la|las|los|el|y)$/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
    return entidad + " · " + c.plataforma + ", contrato " + String(c.id_contrato).split(":").pop() + (c.fuente ? " · Fuente: " + c.fuente.split(":")[0] : "");
  }

  async function real() {
    if (!reales) { try { reales = await API.obtenerContratosReales(); } catch (e) { if (modo === "real") falla(e, real); return; } }
    if (!dane) { try { dane = await API.obtenerIndicadores(); } catch (e) { dane = false; } }
    if (modo !== "real") return;
    limpiar(vista);
    const todos = reales.contratos, plano = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (!todos.length) { vista.appendChild(el("p", { className: "vacio" }, "Aún no hay una copia de los contratos.")); return; }
    const monto = (c) => (c.valor_del_contrato == null ? null : Number(c.valor_del_contrato));
    const total = reales.resumen.reduce((a, r) => a + r.valor, 0), max = Math.max(...reales.resumen.map((r) => r.valor));
    const otras = todos.filter((c) => c.fuente && c.fuente !== reales.fuente).length;
    const informales = todos.filter((c) => /vendedor\w* informal/.test(plano(c.objeto_del_contrato).replace(/\s+/g, " ")));
    vista.appendChild(el("header", { className: "titular" }, [
      el("span", { className: "et et-bien sello" }, reales.origen === "integrado" ? "SECOP I y II · datos.gov.co, 4 fuentes sin duplicados" : reales.origen === "croma" ? "SECOP · datos consultados vía Croma" : "SECOP Integrado · datos.gov.co"),
      el("h1", {}, todos.length + " contratos mencionan sismo o terremoto. " + (informales.length === 1 ? "Uno menciona" : informales.length + " mencionan") + " a vendedores informales."),
      el("p", { className: "suave" }, "Valor registrado en estas coincidencias: " + millones(Math.round(total / 1e6) * 1e6) + ". Hay obras, suministros y otros objetos. La búsqueda por palabras es parcial y no equivale a la lista de ayudas entregadas."),
      el("p", { className: "suave" }, Object.keys(reales.por_plataforma || {}).map((k) => reales.por_plataforma[k] + " de " + k).join(" · ")),
      reales.integracion ? el("p", { className: "suave" }, "Leímos " + reales.integracion.leidos.toLocaleString("es-CO") + " registros de datos.gov.co y quitamos " + (reales.integracion.repetidos_en_la_misma_fuente + reales.integracion.repetidos_entre_fuentes).toLocaleString("es-CO") + " repetidos.") : null,
      otras ? el("p", { className: "suave" }, otras === 1 ? "Uno de estos contratos viene de datos.gov.co." : otras + " de estos contratos vienen de datos.gov.co.") : null]));
    if (informales.length) vista.appendChild(el("section", { className: "destacado" }, [el("p", {}, "Ese contrato aparece en datos abiertos con un valor de"), el("p", { className: "grande num" }, formatoPesos(monto(informales[0]))), el("p", {}, "Eso no prueba que no se pagó. Con ese dato no se puede saber cuánto llegó."), el("p", { className: "suave" }, firmaContrato(informales[0]))]));
    if (dane) pintarExplicacion();
    if (dane) pintarDane();
    pintarUngrd();
    vista.appendChild(mapa("Mapa de contratos", "Datos reales (" + reales.fuente + (otras ? "; y datos.gov.co" : "") + "). Color: valor contratado.", reales.resumen.map((r) => ({ ciudad: r.ciudad, fuerza: max ? r.valor / max : 0,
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
    const envio = nuevaClaveIdempotencia("rep");  // si la red falla y se envía otra vez, no se duplica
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
        const r = await API.crearReporteAnonimo({ ciudad: ci.value, tipo, descripcion: que.value.trim(), clave_idempotencia: envio });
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
      try { const r = await API.consultarReporteAnonimo(c.value.trim()); sale.appendChild(el("p", { className: "nota nota-bien" }, r.explicacion || r.estado)); if (r.respuesta) sale.appendChild(el("p", { className: "nota" }, [el("b", {}, "Respuesta de la alcaldía: "), r.respuesta])); } catch (e) { sale.appendChild(el("p", { className: "nota nota-ojo" }, e.mensaje)); }
    });
    dlg.appendChild(f);
  }

  bDemo.addEventListener("click", () => cambiar("demo"));
  bReal.addEventListener("click", () => cambiar("real"));
  document.getElementById("reportar").addEventListener("click", reporte);
  if (location.hash === "#reportar") reporte();  // desde el botón de ayuda
  window.addEventListener("hashchange", () => { if (location.hash === "#reportar") reporte(); });
  cambiar(modo);
})();
