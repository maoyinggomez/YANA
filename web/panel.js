/* YANA: bandeja de trabajo. Lista a la izquierda, una sola tarea a la derecha. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, etiquetaCiudad, nuevaClaveIdempotencia, aviso, millones } = window.TC;
  const API = window.API;
  const { cifras, smsPrueba, quitarSms, rostro } = window.INGRESO;
  const raiz = document.getElementById("panel");
  const K = "tc_sesion";
  const ROLES = { gestor: "Gestión de la alcaldía", operador: "Punto de entrega", tercero: "Tercero independiente" };
  const PALABRAS = { comidas: "Comidas", bebidas: "Bebidas", abarrotes: "Abarrotes", ropa: "Ropa", otro: "Otro negocio", puesto: "El puesto", inventario: "La mercancía", herramientas: "Las herramientas", varios: "Varias cosas", capital_semilla: "Capital semilla", insumos: "Mercancía", arriendo: "Arriendo" };
  const decir = (x) => PALABRAS[x] || x || "Sin dato";
  const PRUEBAS = { codigo: "Usaron el código de la persona", firma_testigo: "Firma con testigo", ninguna: "Ninguna" };
  const DIFERENCIAS = { no_llego: "No le llegó", llego_incompleto: "Llegó incompleto", valor_menor: "Recibió menos", cobro_indebido: "Le cobraron" };

  /* Una sola sesión. El rol lo da la cuenta, no la pantalla. */
  let sesion = null;
  try { sesion = JSON.parse(sessionStorage.getItem(K)); } catch (_) {}
  if (!sesion || !ROLES[sesion.rol]) sesion = null;
  let rol = sesion ? sesion.rol : null;
  const guardar = () => { try { if (sesion) sessionStorage.setItem(K, JSON.stringify(sesion)); else sessionStorage.removeItem(K); } catch (_) {} };
  const cerrar = () => { sesion = null; rol = null; seccion = "solicitudes"; ciudad = ""; guardar(); dibujar(); };
  let seccion = "solicitudes", ciudad = "", elegido = null, datos = {}, huella = "";
  const token = () => sesion.token;

  function boton(texto, alTocar, clase) {
    const b = el("button", { type: "button", className: "b " + (clase || "") }, texto);
    b.addEventListener("click", async () => { b.disabled = true; try { await alTocar(); } finally { b.disabled = false; } });
    return b;
  }
  async function intentar(f, exito) {
    try { const r = await f(); if (exito) aviso(typeof exito === "function" ? exito(r) : exito); return r || true; } catch (e) {
      if (e.estado === 401) { cerrar(); aviso("Su sesión venció. Entre de nuevo.", true); } else aviso(e.mensaje, true);
      return null;
    }
  }
  const campo = (id, texto, nodo, ayuda) => { nodo.id = id; return el("div", { className: "campo" }, [el("label", { htmlFor: id }, texto), ayuda ? el("span", { className: "suave chico" }, ayuda) : null, nodo]); };
  const dinero = (v) => el("input", { type: "text", inputmode: "numeric", autocomplete: "off", value: Number(v).toLocaleString("es-CO") });
  const leer = (n) => Number(n.value.replace(/\D/g, ""));
  function conPuntos(n, alCambiar) { n.addEventListener("input", () => { const v = leer(n); n.value = v ? v.toLocaleString("es-CO") : ""; if (alCambiar) alCambiar(v); }); return n; }
  /* Motivo: se toca una frase o se escribe */
  function motivo(id, titulo, frases) {
    const t = el("textarea", { placeholder: "Toque una frase o escriba la suya." });
    const fichas = el("div", { className: "fichas" }, frases.map((f) => { const b = el("button", { type: "button", className: "ficha" }, f); b.addEventListener("click", () => { t.value = f; t.focus(); }); return b; }));
    const nodo = campo(id, titulo, t); nodo.insertBefore(fichas, t);
    return { nodo, valor() { const v = t.value.trim(); if (!v) { aviso("Falta explicar el motivo.", true); t.focus(); } return v; } };
  }

  /* ---------- armazón ---------- */
  function dibujar() {
    limpiar(raiz); huella = ""; elegido = null;
    if (!sesion) { ingreso(); return; }
    raiz.appendChild(el("div", { className: "mesa", style: "padding-bottom:0" }, el("div", { className: "cab" }, [
      el("div", {}, [el("p", { style: "margin:0;font-weight:700" }, ROLES[rol]), el("p", { className: "suave chico", style: "margin:0" }, sesion.usuario || sesion.nombre)]),
      boton("Cerrar sesión", cerrar, "b-texto")])));
    raiz.appendChild(el("div", { className: "mesa", id: "zona" }, el("p", { className: "vacio" }, "Cargando…")));
    refrescar();
  }
  const marco = (hijos) => { const v = raiz.querySelector(".ingreso"); if (v) v.remove(); raiz.appendChild(el("div", { className: "ingreso" }, hijos)); };
  async function entrarCon(quien, s) {
    quitarSms();
    sesion = Object.assign({ usuario: quien }, s); rol = sesion.rol; guardar(); dibujar();
    try { localStorage.setItem(K_ULTIMO, quien); } catch (_) {}
    if (await rostro.ofrecer(quien)) dialogo("¿Entrar con la cara o la huella?", (cerrar) => [
      el("p", {}, "La próxima vez entra con un toque, sin clave ni código."),
      el("p", { className: "nota nota-bien" }, "Su cara no sale de este equipo. YANA no la recibe ni la guarda."),
      el("div", { className: "fila" }, [boton("Sí, activar", async () => {
        try { await rostro.activar(quien, s.token); aviso("Activado."); cerrar(); } catch (e) { aviso(e.mensaje, true); }
      }, "b-si"), boton("Ahora no", () => { rostro.ahoraNo(quien); cerrar(); })])]);
  }
  const cabezaPaso2 = (t) => [el("span", { className: "et sello" }, "Paso 2 de 2"), el("h1", { style: "font-size:1.6rem" }, t)];
  const atras = () => boton("Volver", ingreso, "b-texto");
  function casillas(quien, reto) {
    const c = cifras({ n: 6, etiqueta: "Código de 6 números", listo: async (v) => {
      try { await entrarCon(quien, await API.sesionVerificar(reto, v)); } catch (e) { aviso(e.mensaje, true); c.vaciar(); if (e.estado === 410) ingreso(); }
    } });
    return c;
  }
  function segundoPaso(quien, p) {
    if (p.app_conectada) {
      marco(el("div", { className: "hoja" }, cabezaPaso2("Confirme que es usted").concat([el("p", {}, "Abra su app autenticadora. Escriba el código de YANA."), casillas(quien, p.reto), atras()])));
      raiz.querySelector(".digitos").focus();
      return;
    }
    const opcion = (t, d, f) => { const b = boton("", f, "metodo"); b.append(el("b", {}, t), el("span", { className: "suave" }, d)); return b; };
    marco(el("div", { className: "hoja" }, cabezaPaso2("¿Cómo quiere confirmar que es usted?").concat([
      p.metodos.includes("sms") ? opcion("Mensaje de texto", "Simulado: en esta prueba el código sale en pantalla.", () => porSms(quien, p.reto)) : null,
      opcion("App autenticadora", "Real. Google Authenticator, Microsoft Authenticator o Contraseñas de Apple.", () => porApp(quien, p.reto)), atras()])));
  }
  async function porSms(quien, reto) {
    let r;
    try { r = await API.sesionSms(reto); } catch (e) { aviso(e.mensaje, true); if (e.estado === 410) ingreso(); return; }
    const c = casillas(quien, reto);
    marco(el("div", { className: "hoja" }, cabezaPaso2("Escriba el código").concat([el("p", {}, "Le enviamos 6 números. Sirven por 5 minutos."), c, el("div", { className: "fila" }, [boton("Pedir otro código", () => porSms(quien, reto), "b-texto"), atras()])])));
    c.enfocar();
    smsPrueba(r.sms_prueba, c.llenar);
  }
  async function porApp(quien, reto) {
    let r;
    try { r = await API.sesionApp(reto); } catch (e) { aviso(e.mensaje, true); if (e.estado === 410) ingreso(); return; }
    marco(el("div", { className: "hoja" }, cabezaPaso2("Conecte su app").concat([
      el("p", {}, "1. Escanee este cuadro con su app autenticadora."), window.INGRESO.qr(r.uri),
      el("details", {}, [el("summary", {}, "No puedo escanearlo"), el("p", {}, "Escriba esta llave en su app:"), el("p", { className: "llave" }, r.secreto.match(/.{4}/g).join(" ")), el("a", { href: r.uri }, "Abrir la app en este equipo")]),
      el("p", {}, "2. Escriba los 6 números que le muestra."), casillas(quien, reto),
      el("p", { className: "suave" }, "Desde hoy, este papel solo entrará con esta app."), atras()])));
  }
  /* Paso 1: correo institucional y contraseña. Paso 2: código (SMS de prueba) o app autenticadora. O la cara, en un toque. */
  const K_ULTIMO = "yana_ultimo_funcionario";
  const ultimo = () => { try { return localStorage.getItem(K_ULTIMO) || ""; } catch (_) { return ""; } };
  function ingreso() {
    quitarSms();
    const correo = el("input", { type: "email", autocomplete: "username", inputmode: "email", autocapitalize: "none", spellcheck: "false", placeholder: "nombre@entidad.gov.co" });
    const clave = el("input", { type: "password", autocomplete: "current-password" });
    const ver = el("button", { type: "button", className: "b b-texto chico", "aria-pressed": "false" }, "Mostrar contraseña");
    ver.addEventListener("click", () => { const v = clave.type === "password"; clave.type = v ? "text" : "password"; ver.textContent = v ? "Ocultar contraseña" : "Mostrar contraseña"; ver.setAttribute("aria-pressed", String(v)); });
    const entrar = el("button", { type: "submit", className: "b b-si ancho" }, "Iniciar sesión");
    const f = el("form", { noValidate: true }, [el("h1", { style: "font-size:1.6rem" }, "Ingreso de funcionarios"),
      el("p", { className: "suave" }, "Para la alcaldía, los puntos de entrega y el tercero que resuelve disputas."),
      campo("correo", "Correo institucional", correo), campo("clave", "Contraseña", clave), ver, entrar]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (!correo.value.trim() || !clave.value) { aviso("Escriba su correo y su contraseña.", true); (correo.value.trim() ? clave : correo).focus(); return; }
      entrar.disabled = true;
      const quien = correo.value.trim().toLowerCase();
      try { segundoPaso(quien, await API.iniciarSesion(quien, clave.value)); }
      catch (e) { aviso(e.mensaje, true); clave.select(); } finally { entrar.disabled = false; }
    });
    const previo = ultimo();
    if (previo && rostro.guardado(previo)) {
      f.insertBefore(boton("Entrar con la cara o la huella", async () => {
        try { await entrarCon(previo, await rostro.entrar(previo)); } catch (e) { aviso(e.mensaje, true); }
      }, "b-si ancho"), f.children[2]);
      correo.value = previo;
    }
    marco(f);
    (previo ? clave : correo).focus();
    API.estadoDemo().then((d) => {
      if (!d.abierta || sesion || !d.cuentas || !d.cuentas.length) return;
      f.appendChild(el("section", { className: "cuentas", "aria-labelledby": "cuentas-t" }, [
        el("h2", { id: "cuentas-t", style: "font-size:1.1rem;margin:8px 0 0" }, "Cuentas de prueba"),
        el("p", { className: "nota nota-ojo", style: "margin:0" }, "Demostración con datos ficticios. Elija una cuenta y toque «Iniciar sesión»."),
        ...d.cuentas.map((c) => el("div", { className: "cuenta" }, [el("b", {}, ROLES[c.rol]), el("span", { className: "suave chico" }, c.que_hace),
          el("span", { className: "chico" }, ["Correo: ", el("code", {}, c.usuario), " · Contraseña: ", el("code", {}, c.clave)]),
          el("button", { type: "button", className: "b", onclick: () => { correo.value = c.usuario; clave.value = c.clave; entrar.focus(); } }, "Usar esta cuenta")]))]));
    }).catch(() => {});
  }
  async function traer() {
    if (rol === "gestor") {
      const [solicitudes, casos, programas, reportes, consolidado] = await Promise.all([API.listarSolicitudesGestor(token()), API.listarCasosGestor(token()), API.listarProgramasGestor(token()), API.listarReportesGestor(token()), API.consolidadoGestor(token())]);
      return { solicitudes, casos, programas, reportes, consolidado };
    }
    return rol === "operador" ? { entregas: await API.listarEntregasOperador(token()) } : { casos: await API.listarCasosTercero(token()) };
  }
  let refrescando = false;
  async function refrescar() {
    if (refrescando) return;
    refrescando = true;
    try {
      const de = rol;
      const d = await intentar(traer);
      if (!d || de !== rol || !sesion) return;
      const h = JSON.stringify(d);
      if (h === huella) return;
      huella = h; datos = d; pintar();
    } finally { refrescando = false; }
  }
  setInterval(() => { if (!document.hidden && sesion && document.getElementById("zona")) refrescar(); }, 5000);

  /* Dibuja lista y tarea. La tarea abierta no se borra mientras alguien escribe. */
  function pintar(forzar) {
    const zona = document.getElementById("zona");
    if (!zona) return;
    const v = rol === "gestor" ? vistaGestor() : rol === "operador" ? vistaOperador() : vistaTercero();
    if (elegido !== null && !v.items.some((i) => i.id === elegido)) { elegido = null; forzar = true; }
    const viejo = zona.querySelector(".detalle");
    const conservar = !forzar && viejo && viejo.dataset.id === String(elegido) && viejo.dataset.huella === huellaDe(v);
    const lista = el("div", { className: "lista", id: "lista" }, v.items.length ? v.items.map((i) => {
      const b = el("button", { type: "button", className: "item", "data-id": i.id, "aria-current": String(i.id === elegido) }, [el("span", {}, [el("b", {}, i.titulo), i.et || null]), el("span", { className: "suave" }, i.sub)]);
      b.addEventListener("click", () => { elegido = i.id; pintar(true); window.scrollTo({ top: 0 }); });
      return b;
    }) : el("p", { className: "vacio" }, v.vacio));
    const altura = (document.getElementById("lista") || {}).scrollTop || 0;
    let tarea = viejo;
    if (!conservar) {
      const sel = v.items.find((i) => i.id === elegido);
      tarea = el("section", { className: "detalle", "data-id": String(elegido), "data-huella": huellaDe(v), "aria-label": "Tarea" },
        sel ? [boton("← Volver a la lista", () => { elegido = null; filtroEntrega = ""; pintar(true); }, "b-texto volver")].concat(v.detalle(sel.dato)) : el("p", { className: "vacio" }, v.items.length ? v.invita : "Todo al día."));
    }
    const foco = document.activeElement, enZona = zona.contains(foco) && foco.id ? foco : null;
    const cursor = enZona && enZona.type === "text" ? enZona.selectionStart : null;
    limpiar(zona);
    (v.arriba || []).filter(Boolean).forEach((n) => zona.appendChild(n));
    zona.appendChild(el("div", { className: "dos" + (elegido !== null ? " abierto" : "") }, [el("div", { className: "col" }, [v.antes || null, lista]), tarea]));
    lista.scrollTop = altura;
    if (enZona) { const n = document.getElementById(enZona.id); if (n) { n.focus({ preventScroll: true }); if (cursor !== null && n.setSelectionRange) n.setSelectionRange(cursor, cursor); } }
  }
  const huellaDe = (v) => { const s = v.items.find((i) => i.id === elegido); return s ? JSON.stringify(s.dato) : "vacio" + v.items.length; };
  async function hecho(f, exito) { if (await intentar(f, exito)) { elegido = null; huella = ""; await refrescar(); } }

  /* ---------- gestor ---------- */
  function vistaGestor() {
    const pend = datos.solicitudes.filter((s) => s.estado === "recibida" || s.estado === "en_revision");
    const porResponder = datos.casos.filter((c) => c.estado === "abierto" || c.estado === "en_revision");
    const reportesAbiertos = datos.reportes.filter((r) => r.estado === "recibido" || r.estado === "en_revision");
    const tab = (k, t) => { const b = el("button", { type: "button", "aria-pressed": String(seccion === k) }, t); b.addEventListener("click", () => { seccion = k; elegido = null; pintar(true); }); return b; };
    const filtros = el("div", { className: "fichas", role: "group", "aria-label": "Ciudad", style: "margin-bottom:12px" }, [["", "Todas"], ["pereira", "Pereira"], ["cali", "Cali"], ["manizales", "Manizales"]].map((c) => {
      const b = el("button", { type: "button", className: "ficha", "aria-pressed": String(ciudad === c[0]) }, c[1]); b.addEventListener("click", () => { ciudad = c[0]; elegido = null; pintar(true); }); return b; }));
    const cab = el("div", { className: "cab" }, [el("div", { className: "roles", role: "group", "aria-label": "Trabajo pendiente", style: "background:#dde7e8" }, [tab("solicitudes", "Solicitudes (" + pend.length + ")"), tab("casos", "Reclamos (" + porResponder.length + ")"), tab("reportes", "Reportes ciudadanos (" + reportesAbiertos.length + ")"), tab("consolidado", "Registro consolidado")]), boton("Cargar registros", cargarArchivo, "b-texto")]);
    const aqui = (x) => !ciudad || x.ciudad === ciudad;
    if (seccion === "casos") {
      const orden = porResponder.concat(datos.casos.filter((c) => !porResponder.includes(c)));
      return { arriba: [cab], antes: filtros, vacio: "No hay casos aquí.", invita: "Elija un caso para ver qué no coincide.",
        items: orden.filter(aqui).map((c) => itemCaso(c)), detalle: casoGestor };
    }
    if (seccion === "consolidado") {
      const c = datos.consolidado, conProblemas = (x) => (x.ultima_carga && x.ultima_carga.errores.length) || x.incompletos || x.repetidos_en_la_misma_fuente || x.repetidos_en_otras_fuentes;
      const resumen = el("p", { className: "nota" + (c.alertas_sin_revisar ? " nota-ojo" : " nota-bien") }, c.alertas_sin_revisar ? c.alertas_sin_revisar + " posibles duplicados esperan revisión en Solicitudes." : "No hay posibles duplicados sin revisar.");
      return { arriba: [cab, resumen], antes: filtros, vacio: "No hay fuentes cargadas aquí.", invita: "Elija una fuente para ver su fecha de corte y las filas con problemas.",
        items: c.fuentes.filter(aqui).map((x, i) => ({ id: "f" + i, dato: x, titulo: x.fuente, sub: etiquetaCiudad(x.ciudad) + " · " + x.registros + " registros · corte " + (x.corte_hasta || "sin fecha"), et: conProblemas(x) ? el("span", { className: "et et-ojo" }, "Revisar") : el("span", { className: "et et-bien" }, "Completa") })),
        detalle: fuenteConsolidada };
    }
    if (seccion === "reportes") {
      return { arriba: [cab, el("p", { className: "suave" }, "Reportes anónimos del tablero público. Solo los ve el personal autorizado.")], antes: filtros, vacio: "No hay reportes aquí.", invita: "Elija un reporte para revisarlo.",
        items: datos.reportes.filter(aqui).map(itemReporte), detalle: reporteGestor };
    }
    const aptas = pend.filter((s) => s.apta_lote && aqui(s));
    const lote = aptas.length > 1 ? el("div", { className: "lote" }, [el("div", {}, [el("b", {}, aptas.length + " solicitudes no tienen alertas."), el("p", { className: "suave" }, "Puede aprobarlas juntas.")]), boton("Aprobar juntas", () => aprobarJuntas(aptas))]) : null;
    return { arriba: [cab, lote], antes: filtros, vacio: "No hay solicitudes pendientes aquí.", invita: "Elija una solicitud para decidir.",
      items: pend.filter(aqui).map((s) => ({ id: s.id, dato: s, titulo: s.nombre, sub: decir(s.tipo_negocio) + " · " + etiquetaCiudad(s.ciudad), et: s.alertas.length ? el("span", { className: "et et-ojo" }, "Revisar") : null })),
      detalle: solicitud };
  }
  function solicitud(s) {
    const programas = datos.programas.filter((p) => p.ciudad === s.ciudad);
    const sel = el("select", {}, programas.map((p) => el("option", { value: String(p.id) }, p.nombre)));
    const programa = () => programas.find((p) => String(p.id) === sel.value);
    const si = boton("", () => decidir("aprobada"), "b-si");
    const valor = conPuntos(dinero(1000000), () => rotulo());
    const rotulo = () => { si.textContent = "Aprobar " + formatoPesos(leer(valor)); };
    rotulo();
    const m = motivo("motivo", "¿Por qué?", s.alertas.length ? ["Revisé la alerta y son apoyos distintos.", "Ya recibió este apoyo en otra ciudad."] : ["Cumple las reglas publicadas.", "Falta información para decidir."]);
    function decidir(d) {
      const texto = m.valor();
      if (!texto) return null;
      if (d === "aprobada" && !leer(valor)) { aviso("Escriba el valor del apoyo.", true); return null; }
      return hecho(() => API.decidirSolicitud(token(), s.id, { decision: d, motivo: texto, programa_id: d === "aprobada" ? Number(sel.value) : null, valor: d === "aprobada" ? leer(valor) : null }),
        d === "aprobada" ? "Aprobado. " + s.nombre + " ya tiene su código." : "Guardado. " + s.nombre + " verá el motivo.");
    }
    return [
      el("div", {}, [el("h2", {}, s.nombre), el("p", { className: "suave" }, "Solicitud " + s.id + " · " + formatoFecha(s.creada))]),
      s.alertas.length ? el("div", { className: "nota nota-ojo" }, [el("b", {}, "Puede ser un duplicado. Revise antes de decidir."), el("ul", { style: "padding-left:20px" }, s.alertas.map((a) => el("li", {}, a.motivo)))]) : el("p", { className: "nota nota-bien" }, "No encontramos duplicados en las tres ciudades."),
      el("dl", { className: "datos" }, [["Vende", decir(s.tipo_negocio)], ["Perdió", decir(s.perdida)], ["Necesita", decir(s.tipo_apoyo)], ["Lugar", (s.barrio ? s.barrio + ", " : "") + etiquetaCiudad(s.ciudad)]].map((x) => el("div", {}, [el("dt", {}, x[0]), el("dd", {}, x[1])]))),
      s.en_censo ? null : el("p", { className: "suave" }, "No está en los registros de la ciudad. Eso no es motivo de rechazo."),
      el("div", { className: "paso" }, [
        programas.length > 1 ? campo("programa", "Programa", sel) : null,
        campo("valor", "Valor del apoyo", valor, programa() ? "Quedan " + millones(programa().sin_asignar) + " por asignar en " + etiquetaCiudad(s.ciudad) + "." : "No hay programa en esta ciudad."),
        m.nodo, el("div", { className: "fila" }, [si, boton("No aprobar", () => decidir("no_aprobada"))])])
    ];
  }
  function dialogo(titulo, hijos) {
    const d = el("dialog", { "aria-label": titulo });
    const cerrar = () => { d.close(); d.remove(); };
    d.addEventListener("cancel", () => setTimeout(() => d.remove()));
    document.body.appendChild(d);
    d.appendChild(el("form", { noValidate: true, onSubmit: (e) => e.preventDefault() }, [el("h2", {}, titulo)].concat(hijos(cerrar))));
    d.showModal();
  }
  function aprobarJuntas(aptas) {
    dialogo("Aprobar solicitudes juntas", (cerrar) => {
      const valor = conPuntos(dinero(1000000), () => total());
      const caja = el("p", { className: "nota" });
      const porCiudad = ["pereira", "cali", "manizales"].map((c) => [c, aptas.filter((s) => s.ciudad === c)]).filter((x) => x[1].length);
      const total = () => { caja.textContent = porCiudad.map((x) => etiquetaCiudad(x[0]) + ": " + x[1].length).join(" · ") + ". Total: " + formatoPesos(aptas.length * leer(valor)) + "."; };
      total();
      const m = motivo("motivo-lote", "¿Por qué?", ["Cumplen las reglas y no tienen alertas."]);
      return [caja, campo("valor-lote", "Valor para cada persona", valor), m.nodo, el("div", { className: "fila" }, [boton("Aprobar " + aptas.length, async () => {
        const texto = m.valor();
        if (!texto || !leer(valor)) return;
        let si = 0, no = [];
        for (const [c, lista] of porCiudad) {
          const p = datos.programas.find((x) => x.ciudad === c);
          const r = p && await intentar(() => API.aprobarLote(token(), { ids: lista.map((s) => s.id), programa_id: p.id, valor: leer(valor), motivo: texto }));
          if (r) { si += r.aprobadas.length; no = no.concat(r.omitidas); } else no = no.concat(lista.map(() => ({ motivo: "No se pudo aprobar." })));
        }
        cerrar();
        aviso(si + " aprobadas." + (no.length ? " " + no.length + " quedaron sin aprobar: " + no[0].motivo : ""), no.length > 0);
        huella = ""; await refrescar();
      }, "b-si"), boton("Cancelar", cerrar)])];
    });
  }
  function cargarArchivo() {
    dialogo("Cargar registros de una ciudad", (cerrar) => {
      const a = el("input", { type: "file", accept: ".csv,.json" });
      const salida = el("div", {});
      return [campo("archivo", "Archivo CSV o JSON", a, "Sirve para encontrar duplicados. Use solo datos ficticios."), salida, el("div", { className: "fila" }, [boton("Cargar", async () => {
        if (!a.files[0]) { aviso("Elija un archivo.", true); return; }
        const r = await intentar(() => API.cargarFuenteGestor(token(), a.files[0]));
        if (!r) return;
        limpiar(salida);
        salida.appendChild(el("p", { className: "nota" }, r.filas + " registros nuevos. " + r.errores.length + " filas con error."));
        salida.appendChild(el("ul", {}, r.errores.slice(0, 5).map((e) => el("li", {}, (e.fila ? "Fila " + e.fila + ": " : "") + e.motivo))));
      }, "b-si"), boton("Cerrar", cerrar)])];
    });
  }

  /* ---------- registro consolidado (RF-29, HU-03) ---------- */
  function fuenteConsolidada(x) {
    const u = x.ultima_carga, filas = [["Ciudad", etiquetaCiudad(x.ciudad)], ["Registros", String(x.registros)],
      ["Fecha de corte", x.corte_desde === x.corte_hasta ? (x.corte_hasta || "Sin fecha") : x.corte_desde + " a " + x.corte_hasta],
      ["Incompletos (sin negocio o sin apoyo)", String(x.incompletos)]];
    if (x.repetidos_en_otras_fuentes !== null) filas.push(["Documentos que también están en otra fuente", String(x.repetidos_en_otras_fuentes)], ["Repetidos dentro de esta fuente", String(x.repetidos_en_la_misma_fuente)]);
    if (u) filas.push(["Última carga", formatoFecha(u.cargado) + " · " + u.por], ["Filas leídas / cargadas", u.leidas + " / " + u.importadas]);
    const n = [el("h2", {}, x.fuente), el("dl", { className: "datos" }, filas.map((f) => el("div", {}, [el("dt", {}, f[0]), el("dd", {}, f[1])])))];
    if (u && u.errores.length) n.push(el("div", { className: "nota nota-ojo" }, [el("b", {}, "Filas que no se cargaron"), el("ul", {}, u.errores.map((e) => el("li", {}, (e.fila ? "Fila " + e.fila + ": " : "") + e.motivo)))]), el("p", { className: "suave" }, "Corrija esas filas en el archivo de origen y cárguelo de nuevo. Las filas ya cargadas no se repiten."));
    if (x.repetidos_en_otras_fuentes) n.push(el("p", { className: "nota" }, "Las personas repetidas no se unen solas: aparecen como alerta en Solicitudes para que alguien decida."));
    return n;
  }

  /* ---------- reportes ciudadanos (RF-26, HU-08) ---------- */
  const TIPOS_REPORTE = { cobro_indebido: "Cobraron por la ayuda", entrega_incompleta: "Entregaron menos", demora: "Demora sin explicación", otro: "Otra cosa" };
  const ESTADO_REPORTE = { recibido: ["Nuevo", "et-disputa"], en_revision: ["En revisión", "et-ojo"], atendido: ["Atendido", "et-bien"], cerrado: ["Cerrado", ""] };
  function itemReporte(r) {
    const et = ESTADO_REPORTE[r.estado] || [r.estado, ""];
    return { id: r.id, dato: r, titulo: "Reporte " + r.id, et: el("span", { className: "et " + et[1] }, et[0]), sub: (TIPOS_REPORTE[r.tipo] || r.tipo) + " · " + etiquetaCiudad(r.ciudad) + " · " + formatoFecha(r.creado) };
  }
  function reporteGestor(r) {
    const n = [el("div", {}, [el("h2", {}, "Reporte " + r.id + ": " + (TIPOS_REPORTE[r.tipo] || r.tipo).toLowerCase()), el("p", { className: "suave" }, etiquetaCiudad(r.ciudad) + " · Recibido el " + formatoFecha(r.creado) + (r.actualizado ? " · Último cambio: " + formatoFecha(r.actualizado) : ""))]),
      el("div", { className: "nota" }, [el("b", {}, "Lo que contó la persona"), el("p", {}, r.descripcion)])];
    if (r.respuesta) n.push(el("div", { className: "nota" }, [el("b", {}, "Respuesta registrada"), el("p", {}, r.respuesta)]));
    const m = motivo("respuesta-reporte", "Qué se hizo (la persona lo verá con su código)", ["Revisamos el caso con el punto de entrega.", "Trasladamos el reporte a control interno.", "No encontramos pruebas suficientes."]);
    const enviar = (estado, texto) => {
      const v = estado === "en_revision" ? null : m.valor();
      if (estado !== "en_revision" && !v) return null;
      return hecho(() => API.revisarReporteGestor(token(), r.id, { estado, respuesta: v }), texto);
    };
    const botones = [];
    if (r.estado === "recibido") botones.push(boton("Empezar revisión", () => enviar("en_revision", "Quedó en revisión."), "b-texto"));
    botones.push(boton("Marcar atendido", () => enviar("atendido", "Quedó atendido."), "b-si"), boton("Cerrar sin acción", () => enviar("cerrado", "Quedó cerrado."), "b-texto"));
    n.push(el("div", { className: "paso" }, [m.nodo, el("div", { className: "fila" }, botones), el("p", { className: "suave" }, "Cada cambio queda en la bitácora con su fecha.")]));
    return n;
  }

  /* ---------- casos: gestor y tercero ---------- */
  function itemCaso(c) {
    const et = { abierto: ["Por responder", "et-disputa"], en_revision: ["Por responder", "et-disputa"], respondido: ["Espera a la persona", ""], escalado: ["Lo decide un tercero", ""], resuelto: ["Cerrado", "et-bien"] }[c.estado];
    return { id: c.id, dato: c, titulo: "Caso " + c.id, et: el("span", { className: "et " + et[1] }, et[0]), sub: c.que_no_coincide.map((x) => DIFERENCIAS[x]).join(" y ") + " · " + etiquetaCiudad(c.ciudad) };
  }
  function comparar(c) {
    return [
      el("div", {}, [el("h2", {}, "Caso " + c.id + ": " + c.que_no_coincide.map((x) => DIFERENCIAS[x].toLowerCase()).join(" y ")), el("p", { className: "suave" }, etiquetaCiudad(c.ciudad) + " · Entrega del " + formatoFecha(c.fecha_entrega))]),
      el("div", { className: "versiones" }, [
        el("div", {}, ["La entidad reportó", el("b", { className: "num" }, formatoPesos(c.valor_reportado))]),
        el("div", {}, ["La persona dice", el("b", { className: "num" }, c.valor_confirmado === null ? "Sin dato" : formatoPesos(c.valor_confirmado)), c.le_cobraron ? "y que le cobraron " + formatoPesos(c.valor_cobrado) : null])]),
      el("dl", { className: "datos" }, [["Prueba de la entrega", PRUEBAS[c.prueba_entrega] || "Ninguna"], ["Recibo o acta", c.recibo || "No hay"], ["Lugar", c.lugar || "Sin dato"], c.motivo_sin_codigo ? ["Por qué no hubo código", c.motivo_sin_codigo] : null].filter(Boolean).map((x) => el("div", {}, [el("dt", {}, x[0]), el("dd", {}, x[1])])))
    ];
  }
  function casoGestor(c) {
    const n = comparar(c);
    if (c.estado === "abierto" || c.estado === "en_revision") {
      n.push(el("p", { className: "nota nota-disputa" }, [el("b", {}, c.quien_prueba === "entidad" ? "La entidad debe probar esta entrega. " : "Se revisan las pruebas de ambos. "), "Responda antes del " + formatoFecha(c.fecha_limite) + "."]));
      const r = motivo("respuesta", "Su respuesta a la persona", ["Revisamos la entrega y hay prueba.", "Hubo un error. Vamos a completar el valor."]);
      const p = el("input", { type: "text", placeholder: c.recibo || "Recibo R-0031", value: c.recibo || "" });
      n.push(el("div", { className: "paso" }, [r.nodo, campo("prueba", "Prueba que aporta, si la tiene", p), el("div", { className: "fila" }, [boton("Enviar respuesta", () => { const t = r.valor(); return t ? hecho(() => API.responderCasoGestor(token(), c.id, { respuesta: t, prueba: p.value.trim() || null }), "Enviada. Ahora la persona decide si acepta.") : null; }, "b-si"), boton("Ver resumen", () => resumen(c), "b-texto")]), el("p", { className: "suave" }, "Responder no cierra el caso. La persona acepta o pide un tercero.")]));
    } else {
      if (c.respuesta) n.push(el("div", { className: "nota" }, [el("b", {}, "La entidad respondió"), el("p", {}, c.respuesta)]));
      n.push(el("p", { className: "nota" + (c.estado === "resuelto" ? " nota-bien" : "") }, c.estado === "respondido" ? "Falta que la persona diga si está de acuerdo." : c.estado === "escalado" ? "Lo está revisando un tercero." : c.decision === "acuerdo" ? "Cerrado por acuerdo de ambas partes." : (c.decision === "entrega_comprobada" ? "Entrega comprobada. " : "Entrega no comprobada. ") + c.motivo_decision));
    }
    return n;
  }
  async function resumen(c) {
    const r = await intentar(() => API.resumenCasoGestor(token(), c.id));
    if (r) dialogo("Resumen del caso " + c.id, (cerrar) => [campo("resumen", r.origen === "ia" ? "Borrador hecho con IA. Revíselo." : "Borrador automático, sin IA. Puede corregirlo.", el("textarea", { value: r.texto, style: "min-height:190px" })), boton("Cerrar", cerrar)]);
  }
  function vistaTercero() {
    return { items: datos.casos.map((c) => Object.assign(itemCaso(c), { et: null })), vacio: "No hay casos por decidir.", invita: "Elija un caso. Verá las dos versiones y las pruebas.",
      arriba: [el("h1", { style: "font-size:1.6rem" }, datos.casos.length === 1 ? "1 caso espera su decisión" : datos.casos.length + " casos esperan su decisión")],
      detalle(c) {
        const m = motivo("motivo", "Explique su decisión", c.prueba_entrega === "ninguna" ? ["No hay código, firma ni recibo.", "La entidad aportó una prueba suficiente."] : ["El código se usó y hay recibo.", "Las pruebas no muestran el valor completo."]);
        const d = (x, t) => () => { const v = m.valor(); return v ? hecho(() => API.decidirCasoTercero(token(), c.id, { decision: x, motivo: v }), t) : null; };
        return comparar(c).concat([
          el("div", { className: "nota" }, [el("b", {}, "La entidad respondió"), el("p", {}, c.respuesta || "No respondió a tiempo."), c.prueba_aportada ? el("p", {}, "Prueba: " + c.prueba_aportada) : null]),
          el("div", { className: "paso" }, [m.nodo, el("div", { className: "fila" }, [boton("Entrega comprobada", d("entrega_comprobada", "Caso cerrado: entrega comprobada."), "b-si"), boton("Entrega no comprobada", d("entrega_no_comprobada", "Caso cerrado: entrega no comprobada."))])])]);
      } };
  }

  /* ---------- operador ---------- */
  let filtroEntrega = "";
  const claves = {};
  function vistaOperador() {
    const todas = datos.entregas;
    if (elegido === null && filtroEntrega) { const j = todas.find((e) => String(e.id) === filtroEntrega); if (j) elegido = j.id; }
    const busca = el("input", { type: "text", inputmode: "numeric", value: filtroEntrega, placeholder: "Ejemplo: 91", autocomplete: "off" });
    busca.addEventListener("input", () => {
      filtroEntrega = busca.value.replace(/\D/g, "");
      const justa = todas.find((e) => String(e.id) === filtroEntrega);
      elegido = justa ? justa.id : null;
      pintar(true);
      if (!justa && filtroEntrega) refrescar(); // puede ser una entrega recién aprobada
    });
    return { arriba: [el("h1", { style: "font-size:1.6rem" }, "Entregar un apoyo")], antes: el("div", { style: "margin-bottom:14px" }, campo("buscar", "¿Qué número de entrega le dijo la persona?", busca)),
      vacio: filtroEntrega ? "No hay una entrega por retirar con ese número." : "No hay entregas por retirar.", invita: "Escriba el número o elija una entrega.",
      items: todas.filter((e) => String(e.id).startsWith(filtroEntrega) || e.id === elegido).map((e) => ({ id: e.id, dato: e, titulo: "Entrega " + e.id, sub: formatoPesos(e.valor_aprobado) + " · " + etiquetaCiudad(e.ciudad), et: e.entrega_preparada ? el("span", { className: "et et-bien" }, "Valor mostrado") : null })),
      detalle: entrega };
  }
  function entrega(e) {
    const prep = e.entrega_preparada;
    const valor = conPuntos(dinero(prep ? prep.valor : e.valor_aprobado));
    const lugar = el("input", { type: "text", value: prep ? prep.lugar : "Punto Centro" });
    const n = [el("div", {}, [el("h2", {}, "Entrega " + e.id), el("p", { className: "suave" }, "Aprobado: " + formatoPesos(e.valor_aprobado) + " · " + etiquetaCiudad(e.ciudad) + " · Hasta el " + formatoFecha(e.vence))]),
      el("div", { className: "paso" }, [el("h3", {}, "1. Muéstrele a la persona cuánto le entrega"), el("div", { className: "datos" }, [campo("valor", "Valor a entregar", valor), campo("lugar", "Lugar", lugar)]),
        el("div", {}, boton(prep ? "Cambiar el valor" : "Mostrar el valor a la persona", async () => {
          if (await intentar(() => API.prepararEntrega(token(), e.id, { valor: leer(valor), lugar: lugar.value.trim() }), "La persona ya ve el valor en su celular.")) { huella = ""; await refrescar(); }
        }, prep ? "" : "b-si")),
        prep ? el("p", { className: "nota " + (prep.valor < e.valor_aprobado ? "nota-ojo" : "nota-bien") }, prep.valor < e.valor_aprobado ? "La persona ve " + formatoPesos(prep.valor) + ". Es menos de lo aprobado y se le avisó." : "La persona ve " + formatoPesos(prep.valor) + ". Es el valor completo.") : null])];
    const zona = el("div", { style: "display:grid;gap:14px" });
    let modo = prep ? "codigo" : "";
    const fichas = [["codigo", "Me dio el código"], ["firma_testigo", "Firmó con un testigo"], ["ninguna", "No hay prueba"]].map((x) => { const b = el("button", { type: "button", className: "ficha", "data-modo": x[0] }, x[1]); b.addEventListener("click", () => { modo = x[0]; forma(); }); return b; });
    function forma() {
      fichas.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.modo === modo)));
      limpiar(zona);
      if (!modo) return;
      const otro = conPuntos(dinero(e.valor_aprobado));
      const recibo = el("input", { type: "text", autocomplete: "off" });
      const codigo = el("input", { type: "text", inputmode: "numeric", maxlength: "6", autocomplete: "off", className: "digitos" });
      const m = motivo("sin-codigo", "¿Por qué no hay prueba?", ["La persona no tenía el celular.", "No había señal en el punto."]);
      const pon = (x) => x && zona.appendChild(x);
      if (modo === "codigo") {
        if (!prep) { pon(el("p", { className: "nota nota-ojo" }, "Primero muestre el valor, en el paso 1.")); return; }
        if (e.codigo_bloqueado) { pon(el("p", { className: "nota nota-ojo" }, "El código se bloqueó por varios intentos. Use la firma con testigo.")); return; }
        pon(campo("codigo", "Código de 6 números", codigo)); pon(campo("recibo", "Recibo, si lo hay", recibo));
      } else {
        pon(campo("valor-real", "Valor entregado", otro));
        if (modo === "firma_testigo") pon(campo("recibo", "Número del acta firmada", recibo)); else { pon(el("p", { className: "nota nota-ojo" }, "Quedará «sin verificar». Si la persona reclama, la entidad debe probarlo.")); pon(m.nodo); }
      }
      pon(el("div", {}, boton("Registrar la entrega", () => {
        const mot = modo === "ninguna" ? m.valor() : null;
        if (modo === "ninguna" && !mot) return null;
        if (modo === "codigo" && codigo.value.trim().length !== 6) { aviso("El código tiene 6 números.", true); codigo.focus(); return null; }
        if (modo === "firma_testigo" && !recibo.value.trim()) { aviso("Escriba el número del acta.", true); recibo.focus(); return null; }
        claves[e.id] = claves[e.id] || nuevaClaveIdempotencia("op-" + e.id);
        return intentar(() => API.registrarEntrega(token(), e.id, { prueba: modo, codigo: modo === "codigo" ? codigo.value.trim() : null, motivo_sin_codigo: mot, valor: modo === "codigo" ? prep.valor : leer(otro), lugar: lugar.value.trim() || "Punto Centro", recibo: recibo.value.trim() || null, clave_idempotencia: claves[e.id] }),
          "Entrega " + e.id + " registrada. Le preguntaremos a la persona.").then((ok) => { if (ok) { filtroEntrega = ""; elegido = null; huella = ""; return refrescar(); } return null; });
      }, "b-si")));
    }
    n.push(el("div", { className: "paso" }, [el("h3", {}, "2. Entregue la ayuda y registre la prueba"), el("div", { className: "fichas" }, fichas), zona]));
    forma();
    return n;
  }

  dibujar();
})();
