/* YANA: mapa de apoyos por ciudad. Usa Google Maps si hay clave; si no, un mapa propio en SVG.
   puntos: [{ grupo, ciudad, lat, lng, n (número o texto), color, titulo, texto, enlace }] */
(function () {
  "use strict";
  const { el } = window.TC;
  const API = window.API;
  let promesa = null;

  function google() {
    if (promesa) return promesa;
    promesa = API.obtenerConfigPublica().then((c) => new Promise((ok, no) => {
      if (!c.google_maps_key) { no(new Error("sin clave")); return; }
      if (window.google && window.google.maps) { ok(window.google.maps); return; }
      window.__yanaMapa = () => ok(window.google.maps);
      window.gm_authFailure = () => { no(new Error("clave rechazada")); window.dispatchEvent(new Event("yana-mapa-fallo")); };
      const t = document.createElement("script");
      t.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(c.google_maps_key) + "&callback=__yanaMapa&loading=async&language=es&region=CO";
      t.async = true; t.onerror = () => no(new Error("sin conexión"));
      document.head.appendChild(t);
      setTimeout(() => no(new Error("tardó demasiado")), 8000);
    }));
    return promesa;
  }

  const tamano = (n) => (typeof n === "number" ? Math.min(30, 13 + Math.sqrt(n) * 3.2) : 13) * (window.innerWidth < 600 ? 0.72 : 1);
  const rotulo = (n) => (typeof n === "number" ? String(n) : "<5");

  /* Ficha que se abre al tocar un punto: igual en Google y en el mapa propio. */
  function ficha(p) {
    return el("div", { className: "ficha-mapa" }, [el("b", {}, p.titulo), el("span", {}, p.texto),
      p.enlace ? el("a", { href: p.enlace }, "Ver estos apoyos →") : null]);
  }

  /* En Google: un círculo por ciudad con el total de los estados visibles; al tocarlo, el detalle. */
  function enGoogle(gm, caja, puntos, centro) {
    const mapa = new gm.Map(caja, { center: centro.c, zoom: centro.z, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, gestureHandling: "cooperative" });
    const info = new gm.InfoWindow();
    const ocultos = new Set();
    const ciudades = {};
    puntos.forEach((p) => { (ciudades[p.ciudad] = ciudades[p.ciudad] || { nombre: p.nombreCiudad, lat: p.cLat, lng: p.cLng, items: [] }).items.push(p); });
    const detalle = (c, vis) => el("div", { className: "ficha-mapa" }, [el("b", {}, c.nombre)].concat(vis.map((p) =>
      el("a", { href: p.enlace, className: "ficha-linea" }, [el("i", { className: "punto", style: "background:" + p.color }), p.titulo.split(" · ")[1] + ": " + rotulo(p.n)]))));
    const marcas = Object.values(ciudades).map((c) => {
      const m = new gm.Marker({ map: mapa, position: { lat: c.lat, lng: c.lng } });
      const pintar = () => {
        const vis = c.items.filter((p) => !ocultos.has(p.grupo));
        const total = vis.reduce((a, p) => a + (typeof p.n === "number" ? p.n : 0), 0);
        const mayor = vis.slice().sort((x, y) => (typeof y.n === "number" ? y.n : 0) - (typeof x.n === "number" ? x.n : 0))[0];
        m.setVisible(vis.length > 0);
        if (!vis.length) return;
        m.setTitle(c.nombre + ": " + total + " apoyos");
        m.setLabel({ text: String(total), color: "#fffdf8", fontWeight: "700", fontSize: "15px" });
        m.setIcon({ path: gm.SymbolPath.CIRCLE, scale: Math.min(34, 14 + Math.sqrt(total) * 2.6), fillColor: mayor.color, fillOpacity: 0.95, strokeColor: "#fffdf8", strokeWeight: 4 });
        m.__vis = vis;
      };
      m.addListener("click", () => { info.setContent(detalle(c, m.__vis || [])); info.open({ map: mapa, anchor: m }); });
      pintar();
      return pintar;
    });
    const encuadre = new gm.LatLngBounds();
    Object.values(ciudades).forEach((c) => encuadre.extend({ lat: c.lat, lng: c.lng }));
    const encuadrar = () => mapa.fitBounds(encuadre, { top: 80, bottom: 80, left: 80, right: caja.clientWidth > 700 ? 360 : 80 });
    gm.event.addListenerOnce(mapa, "idle", encuadrar);
    if (window.ResizeObserver) new ResizeObserver(encuadrar).observe(caja);
    return { mostrar(grupo, v) { if (v) ocultos.delete(grupo); else ocultos.add(grupo); marcas.forEach((f) => f()); info.close(); } };
  }

  /* Mapa propio esquemático: no está a escala. Cada ciudad, un racimo de puntos por estado. */
  const NS = "http://www.w3.org/2000/svg";
  function sv(tag, a, hijos) { const n = document.createElementNS(NS, tag); Object.keys(a || {}).forEach((k) => n.setAttribute(k, a[k])); (hijos || []).forEach((h) => n.appendChild(typeof h === "string" ? document.createTextNode(h) : h)); return n; }
  const SITIOS = { manizales: [380, 140, "CALDAS"], pereira: [250, 320, "RISARALDA"], cali: [130, 510, "VALLE DEL CAUCA"] };
  const RACIMO = { confirmados: [-34, -34], pendientes: [34, -34], en_disputa: [34, 34], resueltos: [-34, 34] };
  function enSvg(caja, puntos, alElegir) {
    const W = 900, H = 640;
    const angosto = caja.clientWidth < 600;
    const svg = sv("svg", { viewBox: angosto ? "10 50 610 540" : "0 0 " + W + " " + H, class: "mapa-propio", role: "group", "aria-label": "Mapa esquemático de apoyos por ciudad", preserveAspectRatio: "xMidYMid meet" });
    svg.appendChild(sv("rect", { x: 0, y: 0, width: W, height: H, class: "mp-fondo" }));
    svg.appendChild(sv("path", { d: "M380 140 L250 320 L130 510", class: "mp-ruta" }));
    Object.keys(SITIOS).forEach((c) => {
      const s = SITIOS[c];
      svg.appendChild(sv("circle", { cx: s[0], cy: s[1], r: 92, class: "mp-zona" }));
      svg.appendChild(sv("text", { x: s[0] + 104, y: s[1] - 4, class: "mp-ciudad" }, [c.charAt(0).toUpperCase() + c.slice(1)]));
      svg.appendChild(sv("text", { x: s[0] + 104, y: s[1] + 18, class: "mp-depto" }, [s[2]]));
    });
    const marcas = puntos.map((p) => {
      const s = SITIOS[p.ciudad], d = RACIMO[p.grupo] || [0, 0];
      if (!s) return { p, mostrar: () => {} };
      const cx = s[0] + d[0], cy = s[1] + d[1], r = Math.min(tamano(p.n), 32);
      const g = sv("g", { tabindex: "0", role: "button", class: "mp-punto", "aria-label": p.titulo + ": " + p.texto }, [
        sv("circle", { cx, cy, r }), sv("text", { x: cx, y: cy + 5, "text-anchor": "middle", class: "mp-n" }, [rotulo(p.n)])]);
      g.firstChild.setAttribute("fill", p.color);
      const elegir = () => alElegir(p);
      g.addEventListener("click", elegir);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegir(); } });
      svg.appendChild(g);
      return { p, mostrar: (v) => { g.style.display = v ? "" : "none"; } };
    });
    svg.appendChild(sv("text", { x: 20, y: H - 20, class: "mp-nota" }, ["Esquema: no está a escala"]));
    caja.appendChild(svg);
    return marcas;
  }

  /* Pinta el mapa en `caja`. Devuelve una promesa con { mostrar(grupo, visible), fuente }. */
  function pintar(caja, puntos, centro, alElegir) {
    const controlar = (marcas, fuente) => ({ fuente, mostrar(grupo, v) { marcas.forEach((m) => { if (m.p.grupo === grupo) m.mostrar(v); }); } });
    return google().then((gm) => {
      caja.textContent = "";
      return Object.assign(enGoogle(gm, caja, puntos, centro), { fuente: "Google Maps" });
    }).catch(() => {
      caja.textContent = "";
      return controlar(enSvg(caja, puntos, alElegir), "Mapa esquemático propio");
    });
  }

  window.YanaMapa = { pintar, ficha };
})();
