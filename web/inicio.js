/* YANA: portada con mapa de apoyos, capas por estado y cifras. */
(function () {
  "use strict";
  const { el, limpiar, etiquetaCiudad, millones } = window.TC;
  const API = window.API;
  const CENTROS = { cali: [3.4516, -76.532], pereira: [4.8133, -75.6961], manizales: [5.0703, -75.5138] };
  /* grupo, nombre, color, desplazamiento alrededor de la ciudad (lat, lng) */
  const GRUPOS = [
    ["confirmados", "Confirmó que le llegó", "#2f6a4c", [0.055, -0.06]],
    ["pendientes", "Falta que confirme", "#7a5600", [0.055, 0.06]],
    ["en_disputa", "Versiones no coinciden", "#b5432d", [-0.055, 0.06]],
    ["resueltos", "Revisado por un tercero", "#3d4c57", [-0.055, -0.06]]
  ];
  /* Pereira y Manizales están cerca: sus grupos se corren un poco para no taparse. */
  const SEPARAR = { manizales: [0.05, 0.13], pereira: [-0.04, -0.13], cali: [0, 0] };
  const cifra = (v) => (typeof v === "number" ? v.toLocaleString("es-CO") : v || "—");
  const ficha = document.getElementById("ficha");

  function mostrarFicha(p) {
    limpiar(ficha);
    ficha.appendChild(window.YanaMapa.ficha(p));
    ficha.appendChild(el("button", { type: "button", className: "b b-texto chico", onclick: () => ficha.classList.add("oculto") }, "Cerrar"));
    ficha.classList.remove("oculto");
  }

  function puntos(d) {
    const lista = [];
    d.ciudades.forEach((c) => {
      const centro = CENTROS[c.ciudad];
      if (!centro) return;
      GRUPOS.forEach((g) => {
        const n = c.semaforo[g[0]];
        if (n === 0) return;
        lista.push({ grupo: g[0], ciudad: c.ciudad, nombreCiudad: etiquetaCiudad(c.ciudad), cLat: centro[0], cLng: centro[1],
          lat: centro[0] + g[3][0] + SEPARAR[c.ciudad][0], lng: centro[1] + g[3][1] + SEPARAR[c.ciudad][1], n, color: g[2],
          titulo: etiquetaCiudad(c.ciudad) + " · " + g[1], texto: cifra(n) + (n === 1 ? " apoyo" : " apoyos"),
          enlace: "./apoyos.html?ciudad=" + c.ciudad + "&estado=" + g[0] });
      });
    });
    return lista;
  }

  function capas(control, d) {
    const caja = document.getElementById("capas");
    limpiar(caja);
    GRUPOS.forEach((g) => {
      const total = d.ciudades.reduce((a, c) => a + (typeof c.semaforo[g[0]] === "number" ? c.semaforo[g[0]] : 0), 0);
      const casilla = el("input", { type: "checkbox", checked: true, id: "capa-" + g[0] });
      casilla.addEventListener("change", () => control.mostrar(g[0], casilla.checked));
      caja.appendChild(el("label", { className: "capa", htmlFor: "capa-" + g[0] }, [casilla,
        el("i", { className: "punto", style: "background:" + g[2], "aria-hidden": "true" }), el("span", {}, g[1]), el("b", { className: "num" }, cifra(total))]));
    });
  }

  function cifras(d) {
    const caja = document.getElementById("cifras");
    const m = d.metricas && d.metricas.apoyos;
    const destinado = d.ciudades.reduce((a, c) => a + c.dinero.destinado, 0);
    limpiar(caja);
    [[m ? cifra(m.reportados) : "—", "apoyos entregados"], [m ? cifra(m.confirmados_por_quien_recibe) : "—", "confirmados por quien recibió"], [millones(destinado), "destinados en 3 ciudades"]]
      .forEach((x) => caja.appendChild(el("div", { className: "cifra" }, [el("b", { className: "num" }, x[0]), el("span", {}, x[1])])));
  }

  async function iniciar() {
    let d;
    try { d = await API.obtenerDemostracion(); } catch (e) {
      limpiar(document.getElementById("mapa"));
      document.getElementById("mapa").appendChild(el("p", { className: "vacio" }, "No se pudo cargar el mapa. " + (e.mensaje || "")));
      return;
    }
    cifras(d);
    const control = await window.YanaMapa.pintar(document.getElementById("mapa"), puntos(d), { c: { lat: 4.3, lng: -75.95 }, z: 8 }, mostrarFicha);
    capas(control, d);
    document.getElementById("fuente-mapa").textContent = "Entregas de la demostración (ficticias), por ciudad. " + control.fuente + ". No muestra personas ni barrios.";
  }

  /* Atajos de la demostración: Rosa y Carlos, listos en «¿Le llegó?». */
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
})();
