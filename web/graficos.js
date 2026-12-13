/* YANA: «¿Cómo va la ayuda?». Gráficos sencillos para la ciudadanía, solo con totales.
   Datos de prueba (personas inventadas) hasta que una alcaldía use la plataforma. Sin librerías. */
(function () {
  "use strict";
  const { el, limpiar, etiquetaCiudad, formatoFecha } = window.TC;
  const API = window.API;
  const caja = document.getElementById("graficos");
  const tip = document.getElementById("tip");

  /* $30,4 millones · $800 mil */
  function plata(v) {
    if (typeof v !== "number") return "Oculto";
    if (v >= 1e6) return "$" + (Math.round(v / 1e5) / 10).toLocaleString("es-CO") + (v === 1e6 ? " millón" : " millones");
    return "$" + Math.round(v / 1e3).toLocaleString("es-CO") + " mil";
  }
  const esNum = (x) => typeof x === "number";

  /* Globo al pasar el dedo, el mouse o el teclado. El texto también está en la tabla. */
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
    return el("details", { className: "g-tabla" }, [
      el("summary", {}, "Ver los números"),
      el("div", { className: "tabla", tabindex: "0", role: "region", "aria-label": titulo }, el("table", {}, [
        el("thead", {}, el("tr", {}, cabeza.map((t) => el("th", { scope: "col" }, t)))),
        el("tbody", {}, filas.map((f) => el("tr", {}, f.map((c, i) => i === 0 ? el("th", { scope: "row" }, c) : el("td", { className: "num" }, c)))))]))]);
  }

  function seccion(titulo, frase, cuerpo, numeros) {
    return el("section", { className: "caja g-caja" }, [el("h2", {}, titulo), frase ? el("p", { className: "g-frase" }, frase) : null, cuerpo, numeros]);
  }

  /* 1. ¿Llegó la plata? Cuatro etapas por ciudad, una barra cada una, en la misma escala. */
  const ETAPAS = [["destinado", "Plata del programa"], ["aprobado", "Aprobada a comerciantes"],
    ["entregado", "Entregada, según la entidad"], ["confirmado", "Confirmada por quien la recibió"]];
  function embudo(ciudades) {
    const max = Math.max.apply(null, ciudades.map((c) => c.etapas.destinado)) || 1;
    const bloques = ciudades.map((c) => {
      const e = c.etapas, nombre = etiquetaCiudad(c.ciudad);
      return el("div", { className: "g-ciudad" }, [el("h3", {}, nombre),
        el("div", { className: "g-barras" }, ETAPAS.map(([k, t], i) => {
          const barra = el("span", { className: "g-barra g-etapa-" + i, style: "width:calc((100% - 150px) * " + Math.max(0.006, e[k] / max).toFixed(4) + ")" });
          return el("div", { className: "g-fila" }, [el("span", { className: "g-etq" }, t),
            el("span", { className: "g-pista" }, [conTip(barra, nombre + ". " + t + ": " + plata(e[k]) + "."), el("b", { className: "g-valor num" }, plata(e[k]))])]);
        }))]);
    });
    const frases = ciudades.filter((c) => c.etapas.entregado > 0).map((c) =>
      etiquetaCiudad(c.ciudad) + ": de cada $100 entregados, $" + Math.round(100 * c.etapas.confirmado / c.etapas.entregado) + " ya los confirmó quien los recibió.");
    return seccion("¿Llegó la plata?", frases.join(" "), el("div", { className: "g-ciudades" }, bloques),
      tabla("Plata por etapa", ["Ciudad"].concat(ETAPAS.map((x) => x[1])), ciudades.map((c) => [etiquetaCiudad(c.ciudad)].concat(ETAPAS.map((x) => plata(c.etapas[x[0]]))))));
  }

  /* 2. De cada 10 entregas: diez puntos por ciudad, con color y palabra. */
  const RESP = [["confirmados", "Sí le llegó", "g-si"], ["pendientes", "Falta que responda", "g-falta"],
    ["en_disputa", "No coincide", "g-no"], ["resueltos", "Caso cerrado", "g-cerrado"]];
  function deDiez(r) {
    const n = RESP.map(([k]) => r[k]);
    if (!n.every(esNum)) return null;
    const total = n.reduce((a, b) => a + b, 0);
    if (!total) return null;
    // Reparto en 10 con el mayor resto: los puntos siempre suman 10.
    const crudo = n.map((x) => 10 * x / total), base = crudo.map(Math.floor);
    let falta = 10 - base.reduce((a, b) => a + b, 0);
    crudo.map((x, i) => [x - base[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (falta > 0) { base[i]++; falta--; } });
    return base;
  }
  function deCadaDiez(ciudades) {
    const leyenda = el("ul", { className: "g-leyenda" }, RESP.map(([, t, c]) => el("li", {}, [el("span", { className: "g-punto " + c, "aria-hidden": "true" }), t])));
    const bloques = ciudades.map((c) => {
      const nombre = etiquetaCiudad(c.ciudad), diez = deDiez(c.respuestas);
      if (!diez) return el("div", { className: "g-ciudad" }, [el("h3", {}, nombre), el("p", { className: "suave chico" }, "Hay grupos de menos de 5: no se dibuja.")]);
      const puntos = [];
      RESP.forEach(([, t, cl], i) => { for (let j = 0; j < diez[i]; j++) puntos.push(el("span", { className: "g-punto g-grande " + cl, "aria-hidden": "true" })); });
      const resumen = RESP.map(([, t], i) => diez[i] + " " + t.toLowerCase()).join(", ");
      return el("div", { className: "g-ciudad" }, [el("h3", {}, nombre),
        conTip(el("div", { className: "g-diez", role: "img" }, puntos), nombre + ", de cada 10 entregas: " + resumen + "."),
        el("p", { className: "chico" }, [el("b", {}, diez[0] + " de cada 10"), " dicen que sí les llegó."])]);
    });
    return seccion("De cada 10 entregas, ¿a cuántas personas les llegó?", "Cada punto es una de cada 10 entregas. La persona dice si le llegó.",
      el("div", {}, [leyenda, el("div", { className: "g-ciudades" }, bloques)]),
      tabla("Respuestas por ciudad", ["Ciudad"].concat(RESP.map((x) => x[1])), ciudades.map((c) => [etiquetaCiudad(c.ciudad)].concat(RESP.map((x) => esNum(c.respuestas[x[0]]) ? String(c.respuestas[x[0]]) : "menos de 5")))));
  }

  /* 3. ¿Cuándo se entregó? Entregas por semana. */
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const semana = (iso) => { const d = new Date(iso + "T12:00:00"); return d.getDate() + " " + MESES[d.getMonth()]; };
  function porSemana(semanas) {
    const max = Math.max.apply(null, semanas.map((s) => esNum(s.entregas) ? s.entregas : 0)) || 1;
    const cols = semanas.map((s) => {
      const oculto = !esNum(s.entregas), n = oculto ? 0 : s.entregas;
      const texto = "Semana del " + semana(s.semana) + ": " + (oculto ? "menos de 5 entregas" : n + " entregas, " + plata(s.valor)) + ".";
      return el("div", { className: "g-col" }, [
        el("span", { className: "g-col-valor num" }, oculto ? "<5" : String(n)),
        el("span", { className: "g-col-pista" }, conTip(el("span", { className: "g-col-barra" + (oculto ? " g-oculto" : ""), style: "height:" + (oculto ? 8 : Math.max(2, 100 * n / max)) + "%" }), texto)),
        el("span", { className: "g-col-etq" }, semana(s.semana))]);
    });
    const mejor = semanas.filter((s) => esNum(s.entregas)).sort((a, b) => b.entregas - a.entregas)[0];
    return seccion("¿Cuándo se entregó?", mejor ? "La semana con más entregas fue la del " + semana(mejor.semana) + ": " + mejor.entregas + " entregas." : "",
      el("div", { className: "g-columnas", role: "group", "aria-label": "Entregas por semana" }, cols),
      tabla("Entregas por semana", ["Semana del", "Entregas", "Plata"], semanas.map((s) => [semana(s.semana), esNum(s.entregas) ? String(s.entregas) : "menos de 5", plata(s.valor)])));
  }

  /* 4. ¿Qué se entregó? Por tipo de apoyo. */
  function porTipo(tipos) {
    const max = Math.max.apply(null, tipos.map((t) => t.valor || 0)) || 1;
    return seccion("¿Qué se entregó?", "Plata entregada según el tipo de apoyo.",
      el("div", { className: "g-barras" }, tipos.map((t) => el("div", { className: "g-fila" }, [
        el("span", { className: "g-etq" }, t.texto + " · " + (esNum(t.entregas) ? t.entregas : "menos de 5") + " entregas"),
        el("span", { className: "g-pista" }, [conTip(el("span", { className: "g-barra g-etapa-2", style: "width:calc((100% - 150px) * " + Math.max(0.006, (t.valor || 0) / max).toFixed(4) + ")" }),
          t.texto + ": " + plata(t.valor) + " en " + (esNum(t.entregas) ? t.entregas : "menos de 5") + " entregas."),
          el("b", { className: "g-valor num" }, plata(t.valor))])]))),
      tabla("Por tipo de apoyo", ["Tipo", "Entregas", "Plata"], tipos.map((t) => [t.texto, esNum(t.entregas) ? String(t.entregas) : "menos de 5", plata(t.valor)])));
  }

  async function iniciar() {
    let g;
    try { g = await API.obtenerGraficos(); } catch (e) {
      limpiar(caja);
      caja.appendChild(el("p", { className: "nota nota-ojo" }, "No pudimos cargar los gráficos. Revise su conexión e intente de nuevo."));
      return;
    }
    limpiar(caja);
    caja.appendChild(embudo(g.ciudades));
    caja.appendChild(deCadaDiez(g.ciudades));
    if (g.por_semana && g.por_semana.length) caja.appendChild(porSemana(g.por_semana));
    caja.appendChild(porTipo(g.por_tipo));
    caja.appendChild(el("p", { className: "suave chico" }, "Actualizado: " + formatoFecha(g.actualizado_al) + " · " + g.nota));
  }
  iniciar();
})();
