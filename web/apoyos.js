/* YANA: directorio público de apoyos entregados, con búsqueda y filtros. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, etiquetaCiudad } = window.TC;
  const API = window.API;
  const ESTADOS = [["", "Todos"], ["confirmados", "Confirmó que le llegó"], ["pendientes", "Falta que confirme"], ["en_disputa", "Versiones no coinciden"], ["resueltos", "Revisado por un tercero"]];
  const POR_PAGINA = 24;
  const url = new URLSearchParams(location.search);
  const f = { vista: url.get("vista") === "entregas" ? "entregas" : "contratos", ciudad: url.get("ciudad") || "", estado: url.get("estado") || "", q: url.get("q") || "", tipo: url.get("tipo") || "", fuente: url.get("fuente") || "", periodo: url.get("periodo") || "" };
  let contratos = null, fuenteContratos = "SECOP Integrado de datos.gov.co", actualizadoContratos = "";
  let desde = 0, total = 0, pedido = 0;
  const lista = document.getElementById("lista"), cuenta = document.getElementById("cuenta"), mas = document.getElementById("mas");
  const q = document.getElementById("q"), ciudad = document.getElementById("ciudad");
  q.value = f.q; ciudad.value = f.ciudad;

  function filtros(conteos) {
    const caja = document.getElementById("filtros");
    limpiar(caja);
    ESTADOS.forEach((e) => {
      const n = e[0] ? conteos[e[0]] : null;
      const b = el("button", { type: "button", className: "ficha", "aria-pressed": String(f.estado === e[0]) }, e[1] + (n !== null && n !== undefined ? " (" + n + ")" : ""));
      b.addEventListener("click", () => { f.estado = e[0]; cargar(true); });
      caja.appendChild(b);
    });
  }

  /* Filtros de las entregas: tipo de apoyo, fuente y periodo (RF-18, RF-22). */
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const extra = el("div", { id: "mas-filtros", className: "dir-buscar oculto", role: "group", "aria-label": "Más filtros" });
  document.getElementById("filtros").after(extra);
  function selector(id, texto, todos, opciones) {
    const s = el("select", { id }, [el("option", { value: "" }, todos)].concat(opciones.map((o) => el("option", { value: o[0] }, o[1]))));
    s.value = opciones.some((o) => o[0] === f[id]) ? f[id] : "";
    s.addEventListener("change", () => { f[id] = s.value; cargar(true); });
    return [el("label", { className: "solo-lector", htmlFor: id }, texto), s];
  }
  function masFiltros(op, r) {
    limpiar(extra);
    if (!op) return;
    const mes = (p) => { const [a, m] = p.split("-"); return MESES[Number(m) - 1] + " " + a; };
    [].concat(selector("tipo", "Tipo de apoyo", "Todos los tipos", op.tipos.map((t) => [t.valor, t.texto])),
      selector("fuente", "Fuente o programa", "Todas las fuentes", op.fuentes.map((x) => [x, x])),
      selector("periodo", "Periodo", "Todo el periodo", op.periodos.map((p) => [p, mes(p)]))).forEach((n) => extra.appendChild(n));
    const params = new URLSearchParams(["ciudad", "estado", "tipo", "fuente", "periodo"].filter((k) => f[k]).map((k) => [k, f[k]]));
    extra.appendChild(el("a", { className: "b b-texto", href: "/api/publico/apoyos.csv" + (params.toString() ? "?" + params : ""), download: "apoyos_publicos.csv" }, "Descargar estas entregas (CSV)"));
    extra.appendChild(el("p", { className: "suave chico", style: "margin:0;flex-basis:100%" }, "Origen: " + r.origen + ". Consultado: " + new Date(r.actualizado_al).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).replace(/\.$/, "") + "."));
  }

  function tarjeta(a) {
    return el("article", { className: "tarjeta-apoyo estado-" + a.estado }, [
      el("div", { className: "fila tarjeta-cab" }, [el("span", { className: "sello-estado" }, a.estado_texto), el("span", { className: "suave chico" }, "Entrega #" + a.numero)]),
      el("p", { className: "tarjeta-valor num" }, a.valor ? formatoPesos(a.valor) : "Sin valor reportado"),
      el("dl", { className: "tarjeta-datos" }, [
        ["Qué", a.que], ["Dónde", a.lugar + ", " + etiquetaCiudad(a.ciudad)], ["Cuándo", a.fecha ? new Date(a.fecha).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "Sin fecha"], ["Prueba", a.prueba_texto], ["Fuente", a.fuente],
        ["Lo da", a.quien_da || "Sin dato"], ["Cómo llega", a.como_llega || "Sin dato"]
      ].map((x) => el("div", {}, [el("dt", {}, x[0]), el("dd", {}, x[1])]))),
      el("a", { className: "chico", href: window.TC.whatsapp("Entrega #" + a.numero + " de YANA: " + a.que + " en " + etiquetaCiudad(a.ciudad) + ", " + a.estado_texto.toLowerCase() + ". Véala aquí: " + location.origin + "/apoyos.html?vista=entregas&q=" + a.numero), target: "_blank", rel: "noopener" }, "Compartir por WhatsApp")]);
  }

  /* Contratos reales de SECOP: se filtran en el navegador. */
  const plano = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
  const esInformal = (c) => /vendedor\w* informal/.test(plano(c.objeto_del_contrato));
  const corto = (t) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > 180 ? t.slice(0, 180).replace(/\s\S*$/, "") + "… (texto completo en SECOP)" : t; };
  function tarjetaContrato(c) {
    return el("article", { className: "tarjeta-apoyo estado-contrato" }, [
      el("div", { className: "fila tarjeta-cab" }, [el("span", { className: "sello-estado" }, c.estado_contrato || "Sin estado"), el("span", { className: "suave chico" }, c.id_contrato)]),
      el("p", { className: "tarjeta-valor num" }, formatoPesos(Number(c.valor_del_contrato || 0))),
      el("dl", { className: "tarjeta-datos" }, [
        ["Entidad", c.nombre_entidad], ["Fuentes", (c.fuentes || [c.plataforma || "SECOP"]).join(" · ") + (c.otros_valores ? ". Otra fuente reporta " + c.otros_valores.map((o) => formatoPesos(o.valor)).join(", ") : "")], ["Objeto", corto(c.objeto_del_contrato)], ["Ciudad", c.ciudad], ["Firma", c.fecha_de_firma ? new Date(c.fecha_de_firma).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "Sin fecha"]
      ].map((x) => el("div", {}, [el("dt", {}, x[0]), el("dd", {}, x[1] || "—")]))),
      c.enlace_oficial ? el("a", { className: "b chico enlace-oficial", href: c.enlace_oficial, target: "_blank", rel: "noopener noreferrer" }, ["Ver en " + (c.plataforma || "SECOP") + " (página oficial)", el("span", { className: "solo-lector" }, ", se abre en otra pestaña")]) : el("p", { className: "suave chico" }, "Sin enlace oficial disponible.")]);
  }
  async function cargarContratos(nuevo) {
    if (!contratos) {
      limpiar(lista); lista.appendChild(el("p", { className: "vacio" }, "Cargando…"));
      try {
        const r = await API.obtenerContratosReales();
        contratos = r.contratos; fuenteContratos = r.fuente || fuenteContratos;
        actualizadoContratos = r.actualizado_al ? formatoFecha(r.actualizado_al) : "";
        integracion(r.integracion);
        vistas();
      } catch (e) {
        limpiar(lista); lista.appendChild(el("div", { className: "vacio" }, [el("p", {}, e.mensaje), el("button", { type: "button", className: "b", onclick: () => cargar(true) }, "Intentar de nuevo")])); return;
      }
    }
    const qq = plano(f.q);
    const base = contratos.filter((c) => (!f.ciudad || plano(c.ciudad) === f.ciudad) && (!qq || plano(c.id_contrato + " " + c.nombre_entidad + " " + c.objeto_del_contrato).includes(qq)));
    const caja = document.getElementById("filtros"); limpiar(caja);
    [["", "Todos (" + base.length + ")"], ["informales", "Mencionan vendedores informales (" + base.filter(esInformal).length + ")"]].forEach((e) => {
      const b = el("button", { type: "button", className: "ficha", "aria-pressed": String(f.estado === e[0]) }, e[1]);
      b.addEventListener("click", () => { f.estado = e[0]; cargar(true); }); caja.appendChild(b);
    });
    const res = f.estado === "informales" ? base.filter(esInformal) : base;
    if (nuevo) { desde = 0; limpiar(lista); }
    res.slice(desde, desde + POR_PAGINA).forEach((c) => lista.appendChild(tarjetaContrato(c)));
    desde = Math.min(res.length, desde + POR_PAGINA); total = res.length;
    if (!total) lista.appendChild(el("p", { className: "vacio" }, "No hay contratos con esos filtros."));
    const suma = res.reduce((a, c) => a + Number(c.valor_del_contrato || 0), 0);
    cuenta.textContent = total ? "Mostrando 1–" + desde + " de " + total + (total === 1 ? " contrato" : " contratos") + (f.ciudad ? " en " + etiquetaCiudad(f.ciudad) : "") + " · $" + Math.round(suma / 1e6).toLocaleString("es-CO") + " millones" : "";
    mas.classList.toggle("oculto", desde >= total);
  }

  function integracion(inf) {
    const caja = document.getElementById("integracion");
    limpiar(caja);
    if (!inf) return;
    const repetidos = inf.repetidos_en_la_misma_fuente + inf.repetidos_entre_fuentes, n = (x) => Number(x).toLocaleString("es-CO");
    const leidas = Object.keys(inf.leidos_por_fuente || {});
    caja.appendChild(el("p", { className: "cejilla" }, "Un solo registro, sin duplicados"));
    caja.appendChild(el("ol", { className: "embudo" }, [
      el("li", {}, [el("b", { className: "num" }, n(inf.leidos)), " registros leídos de " + leidas.length + " fuentes de datos.gov.co"]),
      el("li", {}, [el("b", { className: "num" }, "− " + n(repetidos)), " repetidos: el mismo contrato en otra fuente (" + n(inf.repetidos_entre_fuentes) + ") o publicado dos veces (" + n(inf.repetidos_en_la_misma_fuente) + ")"]),
      el("li", {}, [el("b", { className: "num" }, "= " + n(inf.contratos_unicos)), " contratos únicos. " + n(inf.valores_distintos_entre_fuentes) + " tienen un valor distinto según la fuente: se muestran los dos."])]));
    const vivo = el("div", { className: "en-vivo", "aria-live": "polite" });
    const boton = el("button", { type: "button", className: "b chico" }, "Volver a comparar con datos.gov.co");
    boton.addEventListener("click", async () => {
      boton.disabled = true; limpiar(vivo); vivo.appendChild(el("p", { className: "suave" }, "Consultando al portal…"));
      let r;
      try { r = await API.contarContratosEnVivo(); } catch (e) { r = { en_vivo: false, motivo: e.mensaje }; }
      limpiar(vivo); boton.disabled = false;
      if (!r.en_vivo) { vivo.appendChild(el("p", { className: "aviso-vivo" }, "datos.gov.co no respondió ahora; se muestra la última copia. " + (r.motivo || ""))); return; }
      const copia = {}; (contratos || []).forEach((c) => { copia[c.ciudad] = (copia[c.ciudad] || 0) + 1; });
      vivo.appendChild(el("p", { className: "ok-vivo" }, ["● En vivo: datos.gov.co reporta hoy ", el("b", { className: "num" }, n(r.total)), " contratos distintos en SECOP I y II (respondió en " + String(r.segundos).replace(".", ",") + " s, sin descargar la base). YANA tiene " + n(inf.contratos_unicos) + " porque suma los que solo aparecen en SECOP Integrado."]));
      vivo.appendChild(el("ul", {}, r.ciudades.map((c) => el("li", {}, c.ciudad + ": " + n(c.secop_ii + c.secop_i) + " en el portal, " + n(copia[c.ciudad] || 0) + " en YANA" + (c.ultima_firma ? ". Última firma: " + c.ultima_firma : "") + "."))));
    });
    caja.appendChild(vivo);
    caja.appendChild(el("div", { className: "fila" }, [boton]));
    boton.click();  // se compara solo al abrir; el botón la repite
    caja.appendChild(el("details", {}, [el("summary", {}, "Ver las fuentes"), el("ul", {}, leidas.map((k) => el("li", {}, k + ": " + n(inf.leidos_por_fuente[k]) + " registros")))]));
  }

  function vistas() {
    const c = f.vista === "contratos";
    document.querySelectorAll("#vistas .vista").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.vista === "contratos") === c)));
    document.querySelector("h1").textContent = c ? "Contratos que mencionan sismo o terremoto" : "Apoyos entregados";
    document.querySelector(".dir-cab .suave").textContent = c ? "Resultados de una búsqueda parcial por palabras en los objetos de SECOP. No son el listado de ayudas ni de beneficiarios. Fuente: " + fuenteContratos + (actualizadoContratos ? ". Copia actualizada: " + actualizadoContratos.replace(/\.$/, "") : "") + "." : "Qué se entregó, cuánto, cuándo, dónde y con qué prueba. Sin nombres ni documentos.";
    q.placeholder = c ? "Buscar por entidad, objeto o número…" : "Buscar por número (#90) o lugar…";
    document.querySelector('label[for="q"]').textContent = c ? "Buscar por entidad, objeto o número de contrato" : "Buscar por número de entrega o lugar";
    document.getElementById("filtros").setAttribute("aria-label", c ? "Tipo de contrato" : "Estado del apoyo");
    document.getElementById("integracion").classList.toggle("oculto", !c);
    extra.classList.toggle("oculto", c);
    document.getElementById("nota-dir").firstChild.textContent = c ? "Coincidencias textuales en contratos públicos. No muestran por sí solas qué ayuda recibió cada persona. " : "Registros de prueba hasta que una alcaldía use YANA. Los grupos de menos de 5 se muestran como «menos de 5». ";
  }
  document.querySelectorAll("#vistas .vista").forEach((b) => b.addEventListener("click", () => {
    const v = b.dataset.vista === "contratos" ? "contratos" : "entregas";
    if (v === f.vista) return;
    f.vista = v; f.estado = ""; f.q = ""; f.tipo = ""; f.fuente = ""; f.periodo = ""; q.value = ""; vistas(); cargar(true);
  }));

  async function cargar(nuevo) {
    if (nuevo) history.replaceState(null, "", "?" + new URLSearchParams(Object.entries(f).filter((x) => x[1])).toString());
    if (f.vista === "contratos") { pedido++; return cargarContratos(nuevo); }
    if (nuevo) { desde = 0; }
    const yo = ++pedido;
    if (nuevo) { limpiar(lista); lista.appendChild(el("p", { className: "vacio" }, "Cargando…")); }
    let r;
    try { r = await API.listarApoyosPublicos(Object.assign({}, f, { vista: "", desde, cuantos: POR_PAGINA })); } catch (e) {
      if (yo !== pedido) return;
      limpiar(lista); lista.appendChild(el("div", { className: "vacio" }, [el("p", {}, e.mensaje), el("button", { type: "button", className: "b", onclick: () => cargar(true) }, "Intentar de nuevo")]));
      return;
    }
    if (yo !== pedido) return;
    if (nuevo) limpiar(lista);
    filtros(r.conteos);
    masFiltros(r.opciones, r);
    total = r.total;
    r.apoyos.forEach((a) => lista.appendChild(tarjeta(a)));
    desde += r.apoyos.length;
    if (!total) lista.appendChild(el("p", { className: "vacio" }, r.pocos ? r.nota : "No hay apoyos con esos filtros."));
    cuenta.textContent = total ? "Mostrando 1–" + desde + " de " + total + " apoyos" + (f.ciudad ? " en " + etiquetaCiudad(f.ciudad) : "") : "";
    mas.classList.toggle("oculto", desde >= total);
  }

  let espera = null;
  q.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(() => { f.q = q.value.trim(); cargar(true); }, 300); });
  document.getElementById("buscar").addEventListener("submit", (e) => { e.preventDefault(); f.q = q.value.trim(); cargar(true); });
  ciudad.addEventListener("change", () => { f.ciudad = ciudad.value; cargar(true); });
  mas.addEventListener("click", () => cargar(false));
  vistas();
  cargar(true);
})();
