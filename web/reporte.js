/* YANA: reporte anónimo de algo irregular. Lo usan el tablero y la pestaña de gráficos.
   Uso: window.YanaReporte.abrir(dialogo). */
(function () {
  "use strict";
  const { el, limpiar, etiquetaCiudad, aviso, nuevaClaveIdempotencia } = window.TC;
  const API = window.API;
  function boton(t, f, clase) { const b = el("button", { type: "button", className: "b " + (clase || "") }, t); b.addEventListener("click", f); return b; }
  let dlg = null;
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

  window.YanaReporte = { abrir: (d) => { dlg = d; reporte(); } };
})();
