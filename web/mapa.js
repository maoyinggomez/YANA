/* YANA: mapa por ciudad. Google Maps si hay clave válida; si no, o si Google la rechaza, un mapa propio en SVG.
   punto: { ciudad, lat, lng, rotulo, tam (0 a 1), color, titulo, lineas: [texto], enlace, textoEnlace } */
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

  /* Corrimiento del círculo respecto a la ciudad (en radios): Manizales arriba a la derecha, Pereira abajo a la izquierda. */
  const DESPLAZA = { manizales: [-0.75, 0.75], pereira: [0.75, -0.75] };
  const radio = (p, escala) => (16 + 18 * Math.max(0, Math.min(1, p.tam))) * escala;

  function ficha(p) {
    return el("div", { className: "ficha-mapa" }, [el("b", {}, p.titulo)].concat(
      p.lineas.map((l) => el("span", {}, l)),
      p.enlace ? [el("a", { href: p.enlace }, (p.textoEnlace || "Ver detalle") + " →")] : []));
  }

  /* ---------- Google ---------- */
  function enGoogle(gm, caja, inicial) {
    const mapa = new gm.Map(caja, { center: { lat: 4.3, lng: -75.95 }, zoom: 8, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, gestureHandling: "cooperative" });
    const info = new gm.InfoWindow();
    const marcas = {};
    let actuales = inicial;
    function poner(puntos) {
      actuales = puntos; info.close();
      Object.values(marcas).forEach((m) => m.setVisible(false));
      puntos.forEach((p) => {
        let m = marcas[p.ciudad];
        if (!m) {
          m = marcas[p.ciudad] = new gm.Marker({ map: mapa, position: { lat: p.lat, lng: p.lng } });
          m.addListener("click", () => { const q = actuales.find((x) => x.ciudad === p.ciudad); if (q) { info.setContent(ficha(q)); info.open({ map: mapa, anchor: m }); } });
        }
        m.setTitle(p.titulo);
        m.setLabel({ text: p.rotulo, color: "#fffdf8", fontWeight: "700", fontSize: "14px" });
        const r = radio(p, caja.clientWidth < 600 ? 0.8 : 1), a = DESPLAZA[p.ciudad] || [0, 0];
        // Pereira y Manizales quedan a 30 km: sin correrlos, un círculo tapa al otro. El punto exacto no importa:
        // cada círculo es la ciudad entera.
        m.setIcon({ path: gm.SymbolPath.CIRCLE, scale: r, fillColor: p.color, fillOpacity: 0.95, strokeColor: "#fffdf8", strokeWeight: 4,
          anchor: new gm.Point(a[0], a[1]), labelOrigin: new gm.Point(0, 0) });
        m.setZIndex(Math.round(100 - r));
        m.setVisible(true);
      });
    }
    poner(inicial);
    const encuadre = new gm.LatLngBounds();
    inicial.forEach((p) => encuadre.extend({ lat: p.lat, lng: p.lng }));
    const encuadrar = () => mapa.fitBounds(encuadre, { top: 90, bottom: 90, left: 90, right: caja.clientWidth > 700 ? 380 : 90 });
    gm.event.addListenerOnce(mapa, "idle", encuadrar);
    if (window.ResizeObserver) new ResizeObserver(encuadrar).observe(caja);
    return poner;
  }

  /* ---------- Mapa propio (esquema, no a escala) ---------- */
  const NS = "http://www.w3.org/2000/svg";
  function sv(tag, a, hijos) { const n = document.createElementNS(NS, tag); Object.keys(a || {}).forEach((k) => n.setAttribute(k, a[k])); (hijos || []).forEach((h) => n.appendChild(typeof h === "string" ? document.createTextNode(h) : h)); return n; }
  const SITIOS = { manizales: [380, 140, "CALDAS"], pereira: [250, 320, "RISARALDA"], cali: [130, 510, "VALLE DEL CAUCA"] };
  function enSvg(caja, inicial, alElegir) {
    const angosto = caja.clientWidth < 600;
    const svg = sv("svg", { viewBox: angosto ? "10 50 610 540" : "0 0 900 640", class: "mapa-propio", role: "group", "aria-label": "Mapa esquemático por ciudad", preserveAspectRatio: "xMidYMid meet" });
    svg.appendChild(sv("rect", { x: 0, y: 0, width: 900, height: 640, class: "mp-fondo" }));
    svg.appendChild(sv("path", { d: "M380 140 L250 320 L130 510", class: "mp-ruta" }));
    Object.keys(SITIOS).forEach((c) => {
      const s = SITIOS[c];
      svg.appendChild(sv("circle", { cx: s[0], cy: s[1], r: 80, class: "mp-zona" }));
      svg.appendChild(sv("text", { x: s[0] + 92, y: s[1] - 4, class: "mp-ciudad" }, [c.charAt(0).toUpperCase() + c.slice(1)]));
      svg.appendChild(sv("text", { x: s[0] + 92, y: s[1] + 18, class: "mp-depto" }, [s[2]]));
    });
    svg.appendChild(sv("text", { x: 20, y: 620, class: "mp-nota" }, ["Esquema: no está a escala"]));
    const capa = sv("g", {});
    svg.appendChild(capa);
    caja.appendChild(svg);
    function poner(puntos) {
      while (capa.firstChild) capa.removeChild(capa.firstChild);
      puntos.forEach((p) => {
        const s = SITIOS[p.ciudad]; if (!s) return;
        const g = sv("g", { tabindex: "0", role: "button", class: "mp-punto", "aria-label": p.titulo + ". " + p.lineas.join(". ") }, [
          sv("circle", { cx: s[0], cy: s[1], r: radio(p, 1.6), fill: p.color }),
          sv("text", { x: s[0], y: s[1] + 7, "text-anchor": "middle", class: "mp-n" }, [p.rotulo])]);
        const elegir = () => alElegir(p);
        g.addEventListener("click", elegir);
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegir(); } });
        capa.appendChild(g);
      });
    }
    poner(inicial);
    return poner;
  }

  /* Devuelve una promesa con el control { poner(puntos), fuente }.
     Si Google rechaza la clave después de cargar (por ejemplo, otro dominio o puerto), cambia solo al mapa propio. */
  function pintar(caja, puntos, alElegir) {
    const control = { actuales: puntos, fuente: "", alCambiarFuente: null };
    control.poner = (p) => { control.actuales = p; };
    const aSvg = () => {
      caja.textContent = "";
      const poner = enSvg(caja, control.actuales, alElegir);
      control.fuente = "Mapa esquemático propio";
      control.poner = (p) => { control.actuales = p; poner(p); };
      if (control.alCambiarFuente) control.alCambiarFuente(control.fuente);
    };
    window.addEventListener("yana-mapa-fallo", aSvg, { once: true });
    return google().then((gm) => {
      caja.textContent = "";
      const poner = enGoogle(gm, caja, puntos);
      control.fuente = "Google Maps";
      control.poner = (p) => { control.actuales = p; poner(p); };
      return control;
    }).catch(() => { if (!control.fuente) aSvg(); return control; });
  }

  window.YanaMapa = { pintar, ficha };
})();
