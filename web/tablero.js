/* YANA: primero la respuesta, después el detalle. Los reales y la demostración nunca se mezclan. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, formatoCifraPublica, etiquetaCiudad, aviso, millones } = window.TC;
  const API = window.API;
  const vista = document.getElementById("vista");
  const bDemo = document.getElementById("v-demo"), bReal = document.getElementById("v-real"), dlg = document.getElementById("dlg");
  const SEM = [["confirmados", "Confirmó que le llegó", "c-bien"], ["pendientes", "Falta que responda", "c-pend"], ["en_disputa", "En disputa", "c-disp"], ["resueltos", "Caso cerrado", "c-res"]];
  const DIN = [["retirado", "Entregado, según la entidad", "c-ret"], ["aprobado_sin_retirar", "Aprobado, sin retirar", "c-apr"], ["reserva", "Reserva para reclamos", "c-rsv"], ["sin_asignar", "Sin asignar", "c-sin"]];
  let modo = location.hash === "#reales" ? "real" : "demo", reales = null, dane = null, ciudad = "", texto = "", cuantos = 10, huella = "";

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

  /* ---------- demostración ---------- */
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
      el("span", { className: "et et-ojo sello" }, "Datos ficticios, para mostrar cómo funciona"),
      el("h1", {}, isNaN(rep) || isNaN(conf) ? "¿Llegó la ayuda?" : "De " + rep + " entregas reportadas, " + conf + " personas confirman que les llegó."),
      el("p", { className: "suave" }, (isNaN(disp) ? "" : disp + " están en disputa. ") + "Actualizado: " + formatoFecha(d.actualizado_al))]));
    if (d.metricas) vista.appendChild(metas(d.metricas));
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

  /* Las dos métricas de éxito del reto */
  function pct(a, b) { return typeof a === "number" && typeof b === "number" && b > 0 ? Math.round(100 * a / b) + " %" : "—"; }
  function metas(m) {
    const r = m.registro_unico, a = m.apoyos;
    return el("section", { className: "caja" }, [
      el("h2", {}, "Las dos metas del reto"),
      el("div", { className: "cajas" }, [
        el("div", { className: "meta" }, [
          el("p", { className: "suave" }, "1. Comerciantes en un registro único de las tres ciudades"),
          el("p", { className: "grande num" }, formatoCifraPublica(r.personas_unicas)),
          el("p", { className: "chico" }, r.por_ciudad.map((c) => etiquetaCiudad(c.ciudad) + ": " + formatoCifraPublica(c.personas)).join(" · ")),
          el("p", { className: "suave chico" }, "Cruza los archivos de Cali, Pereira y Manizales con el registro por chat. Repetidas entre fuentes: " + formatoCifraPublica(r.repetidas_entre_fuentes) + ". Una persona revisa cada alerta.")]),
        el("div", { className: "meta" }, [
          el("p", { className: "suave" }, "2. Apoyos que cualquiera puede consultar"),
          el("p", { className: "grande num" }, pct(a.consultables, a.reportados)),
          el("p", { className: "chico" }, "Tienen qué, cuánto, cuándo y dónde."),
          el("p", { className: "chico" }, [el("b", {}, pct(a.confirmados_por_quien_recibe, a.reportados)), " además tienen la confirmación de quien lo recibió."])])])]);
  }

  /* ---------- DANE y SECOP vía Croma ---------- */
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
    return "Siete de cada diez personas están en hogares con trabajo informal." + (suben.length ? " En " + lista + " subió el desempleo tras el sismo." : "");
  }
  function pintarDane() {
    const c = dane.contrato_pereira;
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
        el("p", {}, [el("b", { className: "grande num" }, pct(x.trabajo_informal.valor)), el("br"), "de las personas en hogares con trabajo informal (censo " + x.trabajo_informal.anio + ")."]),
        d.antes ? el("p", {}, ["Desempleo en " + d.territorio + ": ", el("b", { className: "num" }, pct(d.antes.valor)), " en " + trimestre(d.antes.periodo) + ", antes del sismo; ", el("b", { className: "num" }, pct(d.ultimo.valor)), " en " + trimestre(d.ultimo.periodo) + (sube > 0 ? " (sube " + pct(sube).replace(" %", " puntos") + ")." : ".")]) : null]);
    });
    vista.appendChild(el("section", { className: "caja" }, [
      el("span", { className: "et et-bien sello" }, "Cifras oficiales del DANE, vía Croma"),
      el("h2", {}, titularDane()),
      el("div", { className: "cajas" }, tarjetas),
      el("p", { className: "suave chico" }, "Informalidad: " + dane.ciudades[0].trabajo_informal.fuente + ". Desempleo: " + dane.ciudades[0].desempleo.fuente + ", área metropolitana. Consultado: " + formatoFecha(dane.consultado) + ". El desempleo sube por muchas causas, no solo por el sismo.")]));
  }

  /* ---------- datos reales ---------- */
  async function real() {
    if (!reales) { try { reales = await API.obtenerContratosReales(); } catch (e) { if (modo === "real") falla(e, real); return; } }
    if (!dane) { try { dane = await API.obtenerIndicadores(); } catch (e) { dane = false; } }
    if (modo !== "real") return;
    limpiar(vista);
    const todos = reales.contratos, plano = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (!todos.length) { vista.appendChild(el("p", { className: "vacio" }, "Aún no hay una copia de los contratos.")); return; }
    const monto = (c) => (c.valor_del_contrato == null ? null : Number(c.valor_del_contrato));
    const total = reales.resumen.reduce((a, r) => a + r.valor, 0), max = Math.max(...reales.resumen.map((r) => r.valor));
    const informales = todos.filter((c) => /vendedor\w* informal/.test(plano(c.objeto_del_contrato).replace(/\s+/g, " ")));
    vista.appendChild(el("header", { className: "titular" }, [
      el("span", { className: "et et-bien sello" }, "Contratos reales de SECOP II"),
      el("h1", {}, todos.length + " contratos por el sismo. " + (informales.length === 1 ? "Uno menciona" : informales.length + " mencionan") + " a los vendedores informales."),
      el("p", { className: "suave" }, "Suman " + millones(Math.round(total / 1e6) * 1e6) + ". Incluyen escombros, taludes y alimentos. Es una cifra parcial.")]));
    if (informales.length) vista.appendChild(el("section", { className: "destacado" }, [el("p", {}, "Ese contrato aparece en datos abiertos con un valor de"), el("p", { className: "grande num" }, formatoPesos(monto(informales[0]))), el("p", {}, "Eso no prueba que no se pagó. Con ese dato no se puede saber cuánto llegó."), el("p", { className: "suave" }, informales[0].nombre_entidad + " · " + informales[0].id_contrato)]));
    if (dane) pintarExplicacion();
    if (dane) pintarDane();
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
          el("p", { className: "suave chico" }, [etiquetaCiudad(c.ciudad), formatoFecha(String(c.fecha_de_firma || "").slice(0, 10)), c.estado_contrato, c.id_contrato].filter(Boolean).join(" · "))]));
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
