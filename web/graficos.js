/* YANA: «¿Cómo va la ayuda?». Tablero sencillo para la ciudadanía, solo con totales.
   Datos de prueba (personas inventadas) hasta que una alcaldía use la plataforma. Sin librerías. */
(function () {
  "use strict";
  const { el, limpiar, etiquetaCiudad, formatoFecha } = window.TC;
  const API = window.API;
  const caja = document.getElementById("graficos");
  const tip = document.getElementById("tip");
  const dlg = document.getElementById("dlg");
  const NS = "http://www.w3.org/2000/svg";
  const esNum = (x) => typeof x === "number";
  let datos = null, ciudad = "todas";

  document.getElementById("reportar").addEventListener("click", () => window.YanaReporte.abrir(dlg));

  /* $30,4 millones · $800 mil */
  function plata(v) {
    if (!esNum(v)) return "Oculto";
    if (v >= 1e6) return "$" + (Math.round(v / 1e5) / 10).toLocaleString("es-CO") + (v === 1e6 ? " millón" : " millones");
    return "$" + Math.round(v / 1e3).toLocaleString("es-CO") + " mil";
  }
  const pct = (a, b) => (b > 0 ? Math.round(100 * a / b) : 0);
  function sv(tag, a, hijos) { const n = document.createElementNS(NS, tag); Object.keys(a || {}).forEach((k) => n.setAttribute(k, a[k])); (hijos || []).forEach((h) => n.appendChild(typeof h === "string" ? document.createTextNode(h) : h)); return n; }

  /* Globo al pasar el dedo, el mouse o el teclado. El mismo dato está en «Ver los números». */
  function conTip(nodo, texto) {
    nodo.setAttribute("tabindex", "0");
    nodo.setAttribute("aria-label", texto);
    const ver = () => {
      tip.textContent = texto;
      tip.classList.remove("oculto");
      const r = nodo.getBoundingClientRect(), t = tip.getBoundingClientRect();
      tip.style.left = Math.max(8, Math.min(window.innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2)) + "px";
      tip.style.top = Math.max(8, r.top + window.scrollY - t.height - 8) + "px";
    };
    const ocultar = () => tip.classList.add("oculto");
    nodo.addEventListener("pointerenter", ver);
    nodo.addEventListener("pointerleave", ocultar);
    nodo.addEventListener("focus", ver);
    nodo.addEventListener("blur", ocultar);
    return nodo;
  }

  function tabla(titulo, cabeza, filas) {
    return el("details", { className: "gx-tabla" }, [
      el("summary", {}, "Ver los números"),
      el("div", { className: "tabla", tabindex: "0", role: "region", "aria-label": titulo }, el("table", {}, [
        el("thead", {}, el("tr", {}, cabeza.map((t) => el("th", { scope: "col" }, t)))),
        el("tbody", {}, filas.map((f) => el("tr", {}, f.map((c, i) => i === 0 ? el("th", { scope: "row" }, c) : el("td", { className: "num" }, c)))))]))]);
  }
  const tarjeta = (clase, titulo, sub, cuerpo, pie) => el("section", { className: "gx-tarjeta " + (clase || "") }, [
    el("header", {}, [el("h2", {}, titulo), sub ? el("p", {}, sub) : null]), cuerpo, pie]);

  /* Suma de las ciudades elegidas */
  function elegidas() { return datos.ciudades.filter((c) => ciudad === "todas" || c.ciudad === ciudad); }
  function sumaEtapas(cs) {
    const e = { destinado: 0, aprobado: 0, entregado: 0, confirmado: 0 };
    cs.forEach((c) => Object.keys(e).forEach((k) => { e[k] += c.etapas[k]; }));
    return e;
  }
  const RESP = [["confirmados", "Sí le llegó", "#2c8a5c"], ["pendientes", "Falta que responda", "#d9a514"],
    ["en_disputa", "No coincide", "#b44725"], ["resueltos", "Caso cerrado", "#5d7f86"]];
  function sumaResp(cs) {
    const r = {};
    RESP.forEach(([k]) => { const v = cs.map((c) => c.respuestas[k]); r[k] = v.every(esNum) ? v.reduce((a, b) => a + b, 0) : null; });
    return r;
  }
  const nombreSel = () => (ciudad === "todas" ? "las tres ciudades" : etiquetaCiudad(ciudad));

  /* ---------- Cifras grandes ---------- */
  function cifras() {
    const e = sumaEtapas(elegidas()), r = sumaResp(elegidas());
    const entregas = RESP.every(([k]) => esNum(r[k])) ? RESP.reduce((a, [k]) => a + r[k], 0) : null;
    const rep = datos.reportes || { recibidos: 0, con_respuesta: 0 };
    const tile = (etq, valor, nota, barra) => el("div", { className: "gx-cifra" }, [el("span", { className: "gx-cifra-etq" }, etq),
      el("b", { className: "num" }, valor), barra || null, el("small", {}, nota)]);
    const progreso = (p, color) => el("span", { className: "gx-prog", "aria-hidden": "true" }, el("span", { style: "width:" + p + "%;background:" + color }));
    return el("div", { className: "gx-cifras" }, [
      tile("Plata entregada", plata(e.entregado), "de " + plata(e.destinado) + " del programa", progreso(pct(e.entregado, e.destinado), "var(--marca)")),
      tile("Confirmada por quien recibe", pct(e.confirmado, e.entregado) + " %", plata(e.confirmado) + " de lo entregado", progreso(pct(e.confirmado, e.entregado), "#2c8a5c")),
      tile("Entregas registradas", entregas === null ? "Oculto" : String(entregas), esNum(r.en_disputa) ? r.en_disputa + " con versiones que no coinciden" : "Grupos pequeños ocultos"),
      tile("Reportes ciudadanos", String(rep.recibidos), rep.con_respuesta + " ya con respuesta o en revisión")]);
  }

  /* ---------- Filtro por ciudad ---------- */
  function filtro() {
    const op = [["todas", "Todas"]].concat(datos.ciudades.map((c) => [c.ciudad, etiquetaCiudad(c.ciudad)]));
    return el("div", { className: "gx-filtro", role: "group", "aria-label": "Ver por ciudad" }, op.map(([v, t]) =>
      el("button", { type: "button", "aria-pressed": String(v === ciudad), onclick: () => { ciudad = v; pintar(); } }, t)));
  }

  /* ---------- ¿Llegó la plata? Etapas como barras de avance sobre la plata del programa ---------- */
  const ETAPAS = [["aprobado", "Aprobada a comerciantes", "var(--marca)"], ["entregado", "Entregada, según la entidad", "var(--marca)"],
    ["confirmado", "Confirmada por quien la recibió", "#2c8a5c"]];
  function barraAvance(etq, valor, p, color, nota, texto) {
    return el("div", { className: "gx-etapa" }, [
      el("div", { className: "gx-etapa-cab" }, [el("span", {}, etq), el("b", { className: "num" }, valor)]),
      conTip(el("div", { className: "gx-pista" }, el("span", { style: "width:" + Math.max(p, 0.8) + "%;background:" + color })), texto),
      el("small", {}, nota)]);
  }
  function embudo() {
    const e = sumaEtapas(elegidas());
    const filas = ETAPAS.map(([k, t, color]) => {
      const p = pct(e[k], e.destinado);
      return barraAvance(t, plata(e[k]), p, color, p + " % de la plata del programa", t + ": " + plata(e[k]) + ", el " + p + " % de la plata del programa.");
    });
    return tarjeta("", "¿Llegó la plata?",
      "En " + nombreSel() + ", de cada $100 entregados, $" + pct(e.confirmado, e.entregado) + " ya los confirmó quien los recibió.",
      el("div", { className: "gx-etapas" }, [el("div", { className: "gx-total" }, [el("span", {}, "Plata del programa"), el("b", { className: "num" }, plata(e.destinado))])].concat(filas)),
      tabla("Plata por etapa", ["Ciudad", "Programa"].concat(ETAPAS.map((x) => x[1])), datos.ciudades.map((c) => [etiquetaCiudad(c.ciudad), plata(c.etapas.destinado)].concat(ETAPAS.map((x) => plata(c.etapas[x[0]]))))));
  }

  /* ---------- ¿Le llegó a la gente? Anillo con las respuestas ---------- */
  function anillo() {
    const r = sumaResp(elegidas());
    const ok = RESP.every(([k]) => esNum(r[k]));
    const total = ok ? RESP.reduce((a, [k]) => a + r[k], 0) : 0;
    let cuerpo;
    if (!ok || !total) {
      cuerpo = el("p", { className: "suave" }, "Hay grupos de menos de 5 entregas: no se dibuja para proteger a las personas.");
    } else {
      const R = 52, L = 2 * Math.PI * R, hueco = 2.5;
      const svg = sv("svg", { viewBox: "0 0 140 140", class: "gx-anillo", role: "img", "aria-label": RESP.map(([k, t]) => t + ": " + r[k]).join(". ") });
      svg.appendChild(sv("circle", { cx: 70, cy: 70, r: R, fill: "none", stroke: "#efe8de", "stroke-width": 18 }));
      let ac = 0;
      RESP.forEach(([k, t, color]) => {
        const largo = L * r[k] / total;
        if (largo <= 0) return;
        const arco = sv("circle", { cx: 70, cy: 70, r: R, fill: "none", stroke: color, "stroke-width": 18,
          "stroke-dasharray": Math.max(largo - hueco, 0.5) + " " + L, "stroke-dashoffset": -ac, transform: "rotate(-90 70 70)" });
        ac += largo;
        svg.appendChild(conTip(arco, t + ": " + r[k] + " de " + total + " entregas (" + pct(r[k], total) + " %)."));
      });
      svg.appendChild(sv("text", { x: 70, y: 70, "text-anchor": "middle", class: "gx-anillo-n" }, [pct(r.confirmados, total) + "%"]));
      svg.appendChild(sv("text", { x: 70, y: 88, "text-anchor": "middle", class: "gx-anillo-t" }, ["sí le llegó"]));
      cuerpo = el("div", { className: "gx-anillo-caja" }, [svg, el("ul", { className: "gx-leyenda" }, RESP.map(([k, t, color]) =>
        el("li", {}, [el("span", { className: "gx-punto", style: "background:" + color, "aria-hidden": "true" }), el("span", {}, t), el("b", { className: "num" }, r[k] + " · " + pct(r[k], total) + " %")])))]);
    }
    return tarjeta("", "¿Le llegó a la gente?", "Quien recibe dice si le llegó. Entregas en " + nombreSel() + ".", cuerpo,
      tabla("Respuestas por ciudad", ["Ciudad"].concat(RESP.map((x) => x[1])), datos.ciudades.map((c) => [etiquetaCiudad(c.ciudad)].concat(RESP.map((x) => esNum(c.respuestas[x[0]]) ? String(c.respuestas[x[0]]) : "menos de 5")))));
  }

  /* ---------- ¿Qué se entregó? ---------- */
  function porTipo() {
    const t = datos.por_tipo, total = t.reduce((a, x) => a + (x.valor || 0), 0) || 1;
    return tarjeta("", "¿Qué se entregó?", "Plata entregada en las tres ciudades, por tipo de apoyo.",
      el("div", { className: "gx-etapas" }, t.map((x) => {
        const p = pct(x.valor || 0, total), n = esNum(x.entregas) ? x.entregas : "menos de 5";
        return barraAvance(x.texto, plata(x.valor), p, "var(--marca)", p + " % de lo entregado · " + n + " entregas",
          x.texto + ": " + plata(x.valor) + " en " + n + " entregas.");
      })),
      tabla("Por tipo de apoyo", ["Tipo", "Entregas", "Plata"], t.map((x) => [x.texto, esNum(x.entregas) ? String(x.entregas) : "menos de 5", plata(x.valor)])));
  }

  /* ---------- ¿Cuándo se entregó? Columnas por semana con guías ---------- */
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const semana = (iso) => { const d = new Date(iso + "T12:00:00"); return d.getDate() + " " + MESES[d.getMonth()]; };
  function porSemana() {
    const s = datos.por_semana;
    const max = Math.max.apply(null, s.map((x) => esNum(x.entregas) ? x.entregas : 0)) || 1;
    const tope = Math.ceil(max / 10) * 10 || 10;
    const guias = el("div", { className: "gx-guias", "aria-hidden": "true" }, [tope, tope / 2, 0].map((v) => el("span", {}, String(v))));
    const cols = s.map((x) => {
      const oculto = !esNum(x.entregas), n = oculto ? 0 : x.entregas;
      return el("div", { className: "gx-col" }, [
        el("div", { className: "gx-col-pista" }, conTip(el("span", { className: "gx-col-barra" + (oculto ? " gx-oculto" : ""), style: "height:" + (oculto ? 4 : Math.max(1.5, 100 * n / tope)) + "%" }),
          "Semana del " + semana(x.semana) + ": " + (oculto ? "menos de 5 entregas" : n + " entregas, " + plata(x.valor)) + ".")),
        el("span", { className: "gx-col-etq" }, semana(x.semana))]);
    });
    const mejor = s.filter((x) => esNum(x.entregas)).sort((a, b) => b.entregas - a.entregas)[0];
    return tarjeta("gx-ancha", "¿Cuándo se entregó?", mejor ? "Entregas por semana, en las tres ciudades. La semana con más fue la del " + semana(mejor.semana) + ": " + mejor.entregas + "." : "Entregas por semana.",
      el("div", { className: "gx-semanas" }, [guias, el("div", { className: "gx-cols", role: "group", "aria-label": "Entregas por semana" }, cols)]),
      tabla("Entregas por semana", ["Semana del", "Entregas", "Plata"], s.map((x) => [semana(x.semana), esNum(x.entregas) ? String(x.entregas) : "menos de 5", plata(x.valor)])));
  }

  function pintar() {
    limpiar(caja);
    caja.appendChild(filtro());
    caja.appendChild(cifras());
    caja.appendChild(el("div", { className: "gx-rejilla" }, [embudo(), anillo(), porTipo(),
      el("section", { className: "gx-tarjeta gx-llamado" }, [el("h2", {}, "¿Vio algo raro?"),
        el("p", {}, "Si le cobraron, le dieron menos o la ayuda no llega, cuéntenos. Es anónimo y le damos un código para seguirlo."),
        el("button", { type: "button", className: "b b-si", onclick: () => window.YanaReporte.abrir(dlg) }, "Reportar un problema")]),
      datos.por_semana && datos.por_semana.length ? porSemana() : null]));
    caja.appendChild(el("p", { className: "gx-pie" }, ["Actualizado: " + formatoFecha(datos.actualizado_al) + " · " + datos.nota + " ",
      el("a", { href: "./tablero.html" }, "Ver las cuentas completas →")]));
  }

  async function iniciar() {
    try { datos = await API.obtenerGraficos(); } catch (e) {
      limpiar(caja);
      caja.appendChild(el("p", { className: "nota nota-ojo" }, "No pudimos cargar los gráficos. Revise su conexión e intente de nuevo."));
      return;
    }
    pintar();
  }
  iniciar();
})();
