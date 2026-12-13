/* YANA: directorio público de apoyos entregados, con búsqueda y filtros. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, etiquetaCiudad } = window.TC;
  const API = window.API;
  const ESTADOS = [["", "Todos"], ["confirmados", "Confirmó que le llegó"], ["pendientes", "Falta que confirme"], ["en_disputa", "Versiones no coinciden"], ["resueltos", "Revisado por un tercero"]];
  const POR_PAGINA = 24;
  const url = new URLSearchParams(location.search);
  const f = { ciudad: url.get("ciudad") || "", estado: url.get("estado") || "", q: url.get("q") || "" };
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

  function tarjeta(a) {
    return el("article", { className: "tarjeta-apoyo estado-" + a.estado }, [
      el("div", { className: "fila tarjeta-cab" }, [el("span", { className: "sello-estado" }, a.estado_texto), el("span", { className: "suave chico" }, "Entrega #" + a.numero)]),
      el("p", { className: "tarjeta-valor num" }, a.valor ? formatoPesos(a.valor) : "Sin valor reportado"),
      el("dl", { className: "tarjeta-datos" }, [
        ["Qué", a.que], ["Dónde", a.lugar + ", " + etiquetaCiudad(a.ciudad)], ["Cuándo", a.fecha ? new Date(a.fecha).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "Sin fecha"], ["Prueba", a.prueba_texto]
      ].map((x) => el("div", {}, [el("dt", {}, x[0]), el("dd", {}, x[1])])))]);
  }

  async function cargar(nuevo) {
    if (nuevo) { desde = 0; history.replaceState(null, "", "?" + new URLSearchParams(Object.entries(f).filter((x) => x[1])).toString()); }
    const yo = ++pedido;
    if (nuevo) { limpiar(lista); lista.appendChild(el("p", { className: "vacio" }, "Cargando…")); }
    let r;
    try { r = await API.listarApoyosPublicos(Object.assign({}, f, { desde, cuantos: POR_PAGINA })); } catch (e) {
      if (yo !== pedido) return;
      limpiar(lista); lista.appendChild(el("div", { className: "vacio" }, [el("p", {}, e.mensaje), el("button", { type: "button", className: "b", onclick: () => cargar(true) }, "Intentar de nuevo")]));
      return;
    }
    if (yo !== pedido) return;
    if (nuevo) limpiar(lista);
    filtros(r.conteos);
    total = r.total;
    r.apoyos.forEach((a) => lista.appendChild(tarjeta(a)));
    desde += r.apoyos.length;
    if (!total) lista.appendChild(el("p", { className: "vacio" }, "No hay apoyos con esos filtros."));
    cuenta.textContent = total ? "Mostrando 1–" + desde + " de " + total + " apoyos" + (f.ciudad ? " en " + etiquetaCiudad(f.ciudad) : "") : "";
    mas.classList.toggle("oculto", desde >= total);
  }

  let espera = null;
  q.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(() => { f.q = q.value.trim(); cargar(true); }, 300); });
  document.getElementById("buscar").addEventListener("submit", (e) => { e.preventDefault(); f.q = q.value.trim(); cargar(true); });
  ciudad.addEventListener("change", () => { f.ciudad = ciudad.value; cargar(true); });
  mas.addEventListener("click", () => cargar(false));
  cargar(true);
})();
