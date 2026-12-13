/* YANA: portada. Muestra SECOP (datos.gov.co, 4 fuentes sin duplicados) y cifras oficiales del DANE; las entregas registradas en YANA son una capa aparte. */
(function () {
  "use strict";
  const { el, limpiar, etiquetaCiudad, formatoPesos } = window.TC;
  const API = window.API;
  const CENTROS = { cali: [3.4516, -76.532], pereira: [4.8133, -75.6961], manizales: [5.0703, -75.5138] };
  const CIUDADES = ["manizales", "pereira", "cali"];
  const pct = (v) => v.toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " %";
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const trimestre = (p) => { const m = Number(p.slice(5, 7)); return MESES[(m + 9) % 12] + "–" + MESES[m - 1] + " " + p.slice(0, 4); };
  const enMillones = (v) => "$" + Math.round(v / 1e6).toLocaleString("es-CO") + " millones";
  const plano = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const ficha = document.getElementById("ficha");
  let control = null, datos = {};

  function mostrarFicha(p) {
    limpiar(ficha);
    ficha.appendChild(window.YanaMapa.ficha(p));
    ficha.appendChild(el("button", { type: "button", className: "b b-texto chico", onclick: () => ficha.classList.add("oculto") }, "Cerrar"));
    ficha.classList.remove("oculto");
  }
  const base = (c) => ({ ciudad: c, lat: CENTROS[c][0], lng: CENTROS[c][1] });

  /* Capas: las tres primeras son datos reales. */
  const CAPAS = [
    { id: "contratos", nombre: "Contratos relacionados con el sismo", fuente: "Cuántos hay por ciudad · SECOP", real: true, puntos: () => {
      const r = datos.contratos; if (!r) return [];
      const max = Math.max.apply(null, r.resumen.map((x) => x.valor));
      return r.resumen.filter((x) => CENTROS[x.ciudad]).map((x) => {
        const inf = r.contratos.filter((c) => plano(c.ciudad) === x.ciudad && /vendedor\w* informal/.test(plano(c.objeto_del_contrato).replace(/\s+/g, " ")));
        return Object.assign(base(x.ciudad), { rotulo: String(x.contratos), tam: x.valor / max, color: "#b5432d",
          titulo: etiquetaCiudad(x.ciudad) + ": " + x.contratos + " contratos mencionan sismo o terremoto",
          lineas: ["Valor registrado en esas coincidencias: " + enMillones(x.valor) + ".", inf.length ? inf.length + " menciona a vendedores informales: " + formatoPesos(Number(inf[0].valor_del_contrato || 0)) + " en SECOP." : "Ninguno menciona a vendedores informales.", "Fuente: SECOP I y II en datos.gov.co, sin duplicados. Búsqueda parcial por palabras; no es el listado de ayudas entregadas."],
          enlace: "./apoyos.html?vista=contratos&ciudad=" + x.ciudad, textoEnlace: "Ver los contratos" });
      });
    } },
    { id: "informal", nombre: "Empleo informal", fuente: "Porcentaje de ocupados informales · DANE", real: true, puntos: () => {
      const d = datos.dane; if (!d) return [];
      return d.ciudades.filter((x) => CENTROS[x.ciudad]).map((x) => Object.assign(base(x.ciudad), {
        rotulo: Math.round(x.trabajo_informal.valor) + "%", tam: x.trabajo_informal.valor / 60, color: "#7a5600",
        titulo: x.trabajo_informal.territorio + ": " + pct(x.trabajo_informal.valor) + " de población ocupada informal",
        lineas: ["Proporción de la población ocupada con empleo informal.", x.trabajo_informal.fuente + "."], enlace: "./tablero.html#reales", textoEnlace: "Ver las cifras del DANE" }));
    } },
    { id: "desempleo", nombre: "Desempleo", fuente: "Cambio antes y después del sismo · DANE", real: true, puntos: () => {
      const d = datos.dane; if (!d) return [];
      return d.ciudades.filter((x) => CENTROS[x.ciudad]).map((x) => {
        const a = x.desempleo.antes, u = x.desempleo.ultimo, sube = u.valor > a.valor;
        return Object.assign(base(x.ciudad), { rotulo: (sube ? "↑" : "↓") + u.valor.toLocaleString("es-CO") + "%", tam: (u.valor - 6) / 5, color: sube ? "#9a3824" : "#2f6a4c",
          titulo: x.desempleo.territorio + ": desempleo " + (sube ? "subió" : "bajó") + " de " + pct(a.valor) + " a " + pct(u.valor),
          lineas: ["Antes: " + trimestre(a.periodo) + ". Después: " + trimestre(u.periodo) + ".", x.desempleo.fuente + ".", "El desempleo cambia por muchas causas, no solo por el sismo."],
          enlace: "./tablero.html#reales", textoEnlace: "Ver la serie completa" });
      });
    } },
    { id: "entregas", nombre: "Entregas reportadas", fuente: "Confirmadas o no por quien recibe · YANA (prueba)", real: false, puntos: () => {
      const d = datos.demo; if (!d) return [];
      return d.ciudades.filter((x) => CENTROS[x.ciudad]).map((x) => {
        const s = x.semaforo, n = (k) => (typeof s[k] === "number" ? s[k] : "menos de 5");
        return Object.assign(base(x.ciudad), { rotulo: s.reportados === null ? "—" : String(s.reportados), tam: (s.reportados || 0) / 35, color: "#3d4c57",
          titulo: etiquetaCiudad(x.ciudad) + ": entregas registradas en YANA (prueba)",
          lineas: ["Confirmó que le llegó: " + n("confirmados") + ".", "Falta que confirme: " + n("pendientes") + ".", "Versiones no coinciden: " + n("en_disputa") + ".", "Revisado por un tercero: " + n("resueltos") + "."],
          enlace: "./apoyos.html?vista=entregas&ciudad=" + x.ciudad, textoEnlace: "Ver las entregas" });
      });
    } }
  ];
  let capa = CAPAS[0];

  function leyenda() {
    const caja = document.getElementById("capas");
    limpiar(caja);
    CAPAS.forEach((c) => {
      const r = el("input", { type: "radio", name: "capa", id: "capa-" + c.id, checked: c === capa });
      r.addEventListener("change", () => { capa = c; ficha.classList.add("oculto"); control.poner(c.puntos()); nota(); });
      caja.appendChild(el("label", { className: "capa capa-radio", htmlFor: "capa-" + c.id }, [r, el("span", {}, [c.nombre, el("small", {}, c.fuente)])]));
    });
  }
  function nota() {
    const corte = capa.id === "contratos" && datos.contratos && datos.contratos.actualizado_al ? " Consultado: " + String(datos.contratos.actualizado_al).slice(0, 10) + "." : "";
    const ver = document.getElementById("capa-actual");
    if (ver) ver.textContent = capa.nombre + (capa.real ? "" : " (prueba)");
    document.getElementById("fuente-mapa").textContent = "Viendo: " + capa.nombre + " (" + (capa.real ? "dato oficial" : "registro de prueba") + ")." + corte;
  }

  function cifras() {
    const caja = document.getElementById("cifras");
    limpiar(caja);
    const r = datos.contratos, d = datos.dane;
    if (!r) return;
    const total = r.resumen.reduce((a, x) => a + x.valor, 0);
    const inf = r.contratos.filter((c) => /vendedor\w* informal/.test(plano(c.objeto_del_contrato).replace(/\s+/g, " ")));
    const valorInf = inf.length ? Number(inf[0].valor_del_contrato || 0) : null;
    [[String(r.contratos.length), "contratos que mencionan sismo/terremoto", "Búsqueda por palabras en el objeto del contrato. Puede faltar alguno."],
     [enMillones(total), "valor total de esos contratos", "No es lo que llegó a los comerciantes."],
     [valorInf === null ? "—" : formatoPesos(valorInf), "contrato para vendedores informales", valorInf === 0 ? "SECOP lo muestra en $0: el valor no está cargado. No quiere decir que no haya apoyo." : "Valor que reporta SECOP."]]
      .forEach((x) => caja.appendChild(el("div", { className: "cifra" }, [el("b", { className: "num" }, x[0]), el("span", {}, x[1]), el("small", { className: "cifra-nota" }, x[2])])));
    const viejo = document.getElementById("cifras-corte"); if (viejo) viejo.remove();
    caja.after(el("p", { id: "cifras-corte", className: "cifras-corte suave chico" }, "Fuente: SECOP I y II en datos.gov.co, sin duplicados." + (r.actualizado_al ? " Consultado: " + String(r.actualizado_al).slice(0, 10) + "." : "")));
    if (d) {
      const tasas = d.ciudades.map((x) => x.trabajo_informal.valor);
      document.getElementById("problema").textContent = "Empleo informal según el DANE: entre " + pct(Math.min.apply(null, tasas)) + " y " + pct(Math.max.apply(null, tasas)) + " en estas ciudades. Con los datos públicos de hoy no se sabe cuánta ayuda recibió cada comerciante: eso es lo que YANA registra.";
    }
  }

  async function iniciar() {
    const [contratos, dane, demo] = await Promise.all([
      API.obtenerContratosReales().catch(() => null), API.obtenerIndicadores().catch(() => null), API.obtenerDemostracion().catch(() => null)]);
    datos = { contratos, dane, demo };
    cifras();
    // La portada es el mapa de apoyos: abre en las entregas. Si no cargan, en los contratos o el DANE.
    capa = demo ? CAPAS[3] : contratos ? CAPAS[0] : dane ? CAPAS[1] : CAPAS[3];
    control = await window.YanaMapa.pintar(document.getElementById("mapa"), capa.puntos(), mostrarFicha);
    control.alCambiarFuente = nota;
    leyenda(); nota();
    if (window.matchMedia("(max-width: 960px)").matches) document.getElementById("leyenda-plegable").open = false;
  }

  /* Atajos de prueba: Rosa y Carlos, listos en «¿Le llegó?». */
  API.estadoDemo().then((d) => {
    if (!d.abierta || !d.personajes || !d.personajes.length) return;
    const caja = document.getElementById("personajes");
    const textos = { Rosa: ["Rosa, vendedora de arepas en Pereira", "Le reportaron $1.000.000 sin prueba. Diga cuánto le llegó."],
      Carlos: ["Carlos, vendedor de jugos en Cali", "Su código se usó y hay recibo. Diga «no me llegó» y vea quién decide."] };
    d.personajes.forEach((p) => {
      const t = textos[p.nombre] || [p.nombre, ""];
      caja.appendChild(el("a", { className: "atajo", href: "./chat.html#" + p.codigo }, [el("b", {}, t[0] + " →"), el("span", {}, t[1])]));
    });
    caja.classList.remove("oculto");
  }).catch(() => {});

  iniciar();
  /* Para quien no lee bien: un botón grande que lee en voz alta lo principal. */
  const escuchar = document.getElementById("hero-escuchar"), V = window.TC && window.TC.voz;
  if (escuchar) {
    if (!window.speechSynthesis || !V) escuchar.classList.add("oculto");
    else escuchar.addEventListener("click", () => {
      const h = document.querySelector(".inicio-hero");
      V.decir([...h.querySelectorAll("h1, .hero-gratis, .hero-pasos p")].map((n) => n.textContent).join(". ") + ". Para empezar, toque el botón rojo: Pedir mi apoyo.", true);
    });
  }
})();
