/* YANA: solicitud de apoyo con formulario estándar en 3 pasos.
   El borrador vive solo en memoria: no se guardan datos personales en el celular. */
(function () {
  "use strict";
  const { el, limpiar, nuevaClaveIdempotencia, aviso } = window.TC;
  const API = window.API;
  const raiz = document.getElementById("registro");

  const TIPOS_DOC = [["CC", "Cédula de ciudadanía"], ["CE", "Cédula de extranjería"], ["PPT", "Permiso por Protección Temporal (PPT)"], ["TI", "Tarjeta de identidad"]];
  const CIUDADES = [["pereira", "Pereira"], ["cali", "Cali"], ["manizales", "Manizales"]];
  const NEGOCIOS = [["comidas", "Comidas"], ["bebidas", "Jugos o bebidas"], ["abarrotes", "Frutas o abarrotes"], ["ropa", "Ropa o calzado"], ["otro", "Otra cosa"]];
  const PERDIDAS = [["puesto", "El puesto"], ["inventario", "La mercancía"], ["herramientas", "Las herramientas"], ["varios", "Varias cosas"]];
  /* Enfoque diferencial: todo opcional; lo que no se responde se envía como «no_dice». */
  const ENFOQUE = [
    ["genero", "¿Usted es…?", [["mujer", "Mujer"], ["hombre", "Hombre"], ["otro", "Otra identidad"]]],
    ["edad", "¿Qué edad tiene?", [["joven", "De 18 a 28 años"], ["adulto", "De 29 a 59 años"], ["mayor", "60 años o más"]]],
    ["etnia", "¿Se reconoce como parte de una comunidad étnica?", [["indigena", "Indígena"], ["afro", "Negra, afrocolombiana, raizal o palenquera"], ["rrom", "Rrom (gitana)"], ["ninguna", "Ninguna"]]],
    ["discapacidad", "¿Tiene alguna discapacidad?", [["si", "Sí"], ["no", "No"]]],
    ["rural", "¿Vive o trabaja en zona rural?", [["si", "Sí"], ["no", "No"]]]];
  const FORMAS = [["ambulante", "Caminando, de un lado a otro"], ["estacionario", "En un puesto fijo en la calle"], ["tienda", "En una tienda o local pequeño"]];
  const HOGAR = [["1", "Solo yo"], ["2_3", "2 o 3 personas"], ["4_5", "4 o 5 personas"], ["6_mas", "6 o más"]];
  const APOYOS = [["capital_semilla", "Dinero para volver a empezar"], ["insumos", "Mercancía"], ["arriendo", "Pago del arriendo"]];

  /* Cada campo: id, etiqueta, tipo, ayuda y regla. La regla devuelve el error o "". */
  const PASOS = [
    { titulo: "Sus datos", campos: [
      { k: "tipo_documento", t: "Tipo de documento", lista: TIPOS_DOC, regla: (v) => (v ? "" : "Elija el tipo de documento.") },
      { k: "documento", t: "Número de documento", ayuda: "Solo números, sin puntos ni espacios.", modo: "numeric", largo: "16", arreglar: soloDigitos,
        regla: (v) => { const ti = borrador.datos.tipo_documento === "TI", r = ti ? [10, 11] : [6, 10];
          return esPrueba(v, 6) || (/^\d+$/.test(v) && v.length >= r[0] && v.length <= r[1]) ? "" : "Debe tener entre " + r[0] + " y " + r[1] + " dígitos."; } },
      { k: "nombres", t: "Nombres", voz: true, regla: (v) => (v.length > 1 ? "" : "Escriba sus nombres.") },
      { k: "apellidos", t: "Apellidos", voz: true, regla: (v) => (v.length > 1 ? "" : "Escriba sus apellidos.") },
      { k: "telefono", t: "Celular", ayuda: "10 dígitos. Le escribiremos solo sobre este trámite.", modo: "tel", auto: "tel-national", largo: "20",
        arreglar: (v) => soloDigitos(v).replace(/^57(?=3\d{9}$)/, ""),
        regla: (v) => (esPrueba(v, 7) || /^3\d{9}$/.test(v) ? "" : "Debe tener 10 dígitos y empezar por 3.") }] },
    { titulo: "Su negocio", campos: [
      { k: "ciudad", t: "¿En qué ciudad trabaja?", opciones: CIUDADES, regla: (v) => (v ? "" : "Elija la ciudad.") },
      { k: "barrio", t: "Barrio o sector donde trabaja", voz: true, regla: (v) => (v.length > 1 ? "" : "Escriba el barrio o sector.") },
      { k: "tipo_negocio", t: "¿Qué vende?", opciones: NEGOCIOS, regla: (v) => (v ? "" : "Elija qué vende.") },
      { k: "perdida", t: "¿Qué perdió con el sismo?", opciones: PERDIDAS, regla: (v) => (v ? "" : "Elija qué perdió.") },
      { k: "forma_venta", t: "¿Cómo vende?", opciones: FORMAS, regla: (v) => (v ? "" : "Elija cómo vende.") },
      { k: "personas_hogar", t: "¿Cuántas personas viven de este negocio, contándolo a usted?", opciones: HOGAR, regla: (v) => (v ? "" : "Elija cuántas personas.") }] },
    { titulo: "Sobre usted (opcional)", nota: "Puede dejar sin responder las que quiera. Estas preguntas no cambian la decisión sobre su apoyo: sirven para saber si las ayudas llegan a mujeres, jóvenes, comunidades étnicas, personas con discapacidad y zonas rurales. Se guardan protegidas y solo se publican totales de 5 personas o más.",
      campos: ENFOQUE.map((e) => ({ k: "enf_" + e[0], t: e[1], opciones: e[2], regla: () => "" })) },
    { titulo: "Apoyo y autorización", campos: [
      { k: "tipo_apoyo", t: "¿Qué necesita para volver a trabajar?", opciones: APOYOS, regla: (v) => (v ? "" : "Elija qué necesita.") },
      { k: "autoriza", t: "Autorizo el tratamiento de mis datos para este apoyo (Ley 1581 de 2012). Solo se usan para este trámite y nunca se publican.", casilla: true,
        regla: (v) => (v ? "" : "Sin su autorización no podemos recibir la solicitud.") }] }
  ];
  const TODOS = PASOS.reduce((a, p) => a.concat(p.campos), []);

  /* Quita puntos, espacios y guiones: 1.088.123 → 1088123. Los datos de prueba del equipo (FIC-…) se dejan igual. */
  function soloDigitos(v) { v = String(v).trim().toUpperCase(); return /^FIC-/.test(v) ? v : v.replace(/[^\d]/g, ""); }
  function esPrueba(v, n) { return new RegExp("^FIC-\\d{" + n + "}$").test(v); }
  let modoPrueba = null;  // el botón de prueba solo aparece si la app corre en modo de prueba (DEMO_ABIERTA)
  const borrador = { paso: 0, datos: { tipo_documento: "CC" }, clave: nuevaClaveIdempotencia("reg") };
  /* Lo que la persona ya le contó al asistente (chat.html) llega respondido. */
  try { Object.assign(borrador.datos, JSON.parse(sessionStorage.getItem("yana_borrador")) || {}); } catch (_) {}
  const guardar = () => {};
  /* Lo que ya dio al crear la cuenta (nombre y celular) no se vuelve a pedir. */
  const deCuenta = new Set();
  let cuentaVista = null;
  const visibles = (paso) => paso.campos.filter((c) => !deCuenta.has(c.k));
  const textoDe = (c, v) => { const l = c.lista || c.opciones; return l ? (l.find((x) => x[0] === v) || [v, v])[1] : v; };

  const Reconocer = window.SpeechRecognition || window.webkitSpeechRecognition;
  function dictar(campo) {
    if (!Reconocer) return null;
    const b = el("button", { type: "button", className: "b mic", "aria-label": "Dictar " + campo.getAttribute("data-titulo") + " con la voz" }, "🎤");
    b.addEventListener("click", () => {
      const rec = new Reconocer(); rec.lang = "es-CO"; rec.interimResults = false;
      b.disabled = true; b.textContent = "…";
      rec.onresult = (ev) => { campo.value = ev.results[0][0].transcript.trim(); campo.dispatchEvent(new Event("input")); };
      rec.onend = () => { b.disabled = false; b.textContent = "🎤"; };
      rec.onerror = () => aviso("No pude oírle. Intente de nuevo o escriba.", true);
      rec.start();
    });
    return b;
  }

  /* Un campo con su etiqueta, su ayuda y su error, todos enlazados para lectores de pantalla. */
  function campo(c) {
    const v = borrador.datos[c.k];
    const ids = { ayuda: "ay-" + c.k, error: "er-" + c.k };
    const error = el("p", { className: "error oculto", id: ids.error, role: "alert" });
    const ayuda = c.ayuda ? el("p", { className: "suave chico", id: ids.ayuda }, c.ayuda) : null;
    const describe = [c.ayuda ? ids.ayuda : null, ids.error].filter(Boolean).join(" ");
    const poner = (valor) => { borrador.datos[c.k] = valor; guardar(); };
    let nodo, foco;
    if (c.opciones) {
      foco = null;
      nodo = el("fieldset", { className: "campo", "aria-describedby": describe }, [el("legend", {}, c.t),
        el("div", { className: "opciones" }, c.opciones.map((o, i) => {
          const r = el("input", { type: "radio", name: c.k, value: o[0], checked: v === o[0], id: c.k + "-" + i });
          r.addEventListener("change", () => { poner(o[0]); marcar(""); });
          if (!foco) foco = r;
          return el("label", { className: "opcion", htmlFor: c.k + "-" + i }, [r, el("span", {}, o[1])]);
        })), error]);
    } else if (c.casilla) {
      foco = el("input", { type: "checkbox", id: c.k, checked: v === true, "aria-describedby": describe });
      foco.addEventListener("change", () => { poner(foco.checked); marcar(""); });
      nodo = el("div", { className: "campo" }, [el("label", { className: "acepto", htmlFor: c.k }, [foco, el("span", {}, c.t)]),
        c.k === "autoriza" ? window.TC.enlacesLegales() : null, error]);
    } else if (c.lista) {
      foco = el("select", { id: c.k, "aria-describedby": describe }, c.lista.map((o) => el("option", { value: o[0], selected: v === o[0] }, o[1])));
      foco.addEventListener("change", () => { poner(foco.value); marcar(""); });
      nodo = el("div", { className: "campo" }, [el("label", { htmlFor: c.k }, c.t), foco, error]);
    } else {
      foco = el("input", { type: c.modo === "tel" ? "tel" : "text", id: c.k, value: v || "", autocomplete: c.auto || "off", maxlength: c.largo || "40",
        inputmode: c.modo || "text", "data-titulo": c.t.toLowerCase(), "aria-describedby": describe,
        autocapitalize: c.modo ? "off" : "words" });
      foco.addEventListener("input", () => { poner(foco.value); marcar(""); });
      foco.addEventListener("blur", () => { if (c.arreglar && foco.value) { foco.value = c.arreglar(foco.value); poner(foco.value); } });
      nodo = el("div", { className: "campo" }, [el("label", { htmlFor: c.k }, c.t), ayuda, el("div", { className: "con-mic" }, [foco, c.voz ? dictar(foco) : null]), error]);
    }
    function marcar(texto) {
      error.textContent = texto; error.classList.toggle("oculto", !texto);
      nodo.classList.toggle("con-error", Boolean(texto));
      if (c.opciones) return;
      if (texto) foco.setAttribute("aria-invalid", "true"); else foco.removeAttribute("aria-invalid");
    }
    return { nodo, revisar() {
      let valor = borrador.datos[c.k];
      if (typeof valor === "string") { valor = c.arreglar ? c.arreglar(valor) : valor.trim(); poner(valor); if (!c.opciones && !c.lista) foco.value = valor; }
      const e = c.regla(valor === undefined ? "" : valor);
      marcar(e);
      return e ? (c.opciones ? nodo.querySelector("input") : foco) : null;
    } };
  }

  function pasos(actual) {
    const n = PASOS.length;
    return el("div", { className: "avance" }, [
      el("div", { className: "avance-barra", role: "progressbar", "aria-label": "Avance de la solicitud", "aria-valuemin": "1", "aria-valuemax": String(n),
        "aria-valuenow": String(actual + 1), "aria-valuetext": "Paso " + (actual + 1) + " de " + n }, el("span", { style: "width:" + Math.round((actual + 1) * 100 / n) + "%" })),
      el("p", { className: "suave chico" }, PASOS.map((p, i) => (i === actual ? "▸ " : "") + p.titulo).join("  ·  "))]);
  }

  function resumen() {
    const d = borrador.datos;
    const filas = [["Documento", textoDe(TODOS[0], d.tipo_documento) + " " + d.documento], ["Nombre", d.nombres + " " + d.apellidos], ["Celular", d.telefono],
      ["Ciudad", textoDe(PASOS[1].campos[0], d.ciudad)], ["Barrio", d.barrio], ["Vende", textoDe(PASOS[1].campos[2], d.tipo_negocio)], ["Perdió", textoDe(PASOS[1].campos[3], d.perdida)],
      ["Cómo vende", textoDe(PASOS[1].campos[4], d.forma_venta)], ["Viven del negocio", textoDe(PASOS[1].campos[5], d.personas_hogar)]];
    return el("section", { className: "resumen", "aria-label": "Revise sus datos" }, [el("h2", {}, "Revise sus datos"),
      el("dl", { className: "datos" }, filas.map((f) => el("div", {}, [el("dt", {}, f[0]), el("dd", {}, f[1] || "Sin dato")])))]);
  }

  function dibujar(enfocar) {
    const i = borrador.paso, paso = PASOS[i];
    limpiar(raiz);
    raiz.appendChild(el("h1", {}, "Solicitud de apoyo"));
    raiz.appendChild(el("p", { className: "suave" }, "Para comerciantes informales afectados por el sismo en Cali, Pereira y Manizales. Toma unos 3 minutos."));
    const piezas = visibles(paso).map(campo);
    const titulo = el("h2", { tabindex: "-1" }, "Paso " + (i + 1) + " de " + PASOS.length + ": " + paso.titulo);
    const botones = el("div", { className: "fila botones" }, [
      i > 0 ? el("button", { type: "button", className: "b", onclick: () => { borrador.paso -= 1; guardar(); dibujar(true); } }, "Anterior") : el("a", { className: "b", href: "./chat.html" }, "Cancelar"),
      el("button", { type: "submit", className: "b b-si" }, i === PASOS.length - 1 ? "Enviar solicitud" : "Siguiente")]);
    const f = el("form", { noValidate: true }, [titulo, paso.nota ? el("p", { className: "nota" }, paso.nota) : null, i === 0 && cuentaVista ? cuentaVista : null, i === 0 ? demo() : null].concat(piezas.map((p) => p.nodo), [i === PASOS.length - 1 ? resumen() : null, botones]));
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const malos = piezas.map((p) => p.revisar()).filter(Boolean);
      if (malos.length) { malos[0].focus(); aviso(malos.length === 1 ? "Revise el campo marcado." : "Revise los " + malos.length + " campos marcados.", true); return; }
      if (i < PASOS.length - 1) { borrador.paso += 1; guardar(); dibujar(true); return; }
      enviar(f.querySelector("[type=submit]"));
    });
    raiz.appendChild(pasos(i));
    raiz.appendChild(f);
    if (enfocar) { titulo.focus(); window.scrollTo({ top: 0 }); }
    const V = window.TC.voz;  // lector automático: dice en qué paso va y qué se le pregunta
    if (V && V.activo()) V.decir(titulo.textContent + ". " + (paso.nota || "") + " Preguntas: " + visibles(paso).map((c) => c.t.replace(/\.\s.*$/, "")).join(". ") + ".", true);
  }

  /* Para probar sin escribir: números que no existen (cédula que empieza en 0000, celular 300 000 …). */
  function demo() {
    const azar = (n) => String(Math.floor(Math.random() * Math.pow(10, n))).padStart(n, "0");
    const caja = el("div", { className: "fila" + (modoPrueba ? "" : " oculto") }, [
      el("button", { type: "button", className: "b b-texto", onclick: () => {
        Object.assign(borrador.datos, { tipo_documento: "CC", documento: "0000" + azar(6), telefono: deCuenta.has("telefono") ? borrador.datos.telefono : "300000" + azar(4),
          nombres: borrador.datos.nombres || "Luz Marina", apellidos: borrador.datos.apellidos || "Ospina" });
        guardar(); dibujar(); const n = document.getElementById("nombres") || document.getElementById("documento"); if (n) n.focus();
      } }, "Llenar con datos de prueba")]);
    if (modoPrueba === null) API.estadoDemo().then((d) => { modoPrueba = Boolean(d.abierta); caja.classList.toggle("oculto", !modoPrueba); }).catch(() => { modoPrueba = false; });
    return caja;
  }

  async function enviar(boton) {
    const d = borrador.datos;
    boton.disabled = true; boton.textContent = "Enviando…";
    try {
      const r = await API.crearSolicitud({ autoriza: true, tipo_documento: d.tipo_documento, documento: d.documento, telefono: d.telefono,
        nombre: (d.nombres + " " + d.apellidos).trim(), ciudad: d.ciudad, barrio: d.barrio, tipo_negocio: d.tipo_negocio,
        perdida: d.perdida, tipo_apoyo: d.tipo_apoyo, clave_idempotencia: borrador.clave,
        forma_venta: d.forma_venta, personas_hogar: d.personas_hogar,
        enfoque: ENFOQUE.reduce((o, e) => { o[e[0]] = d["enf_" + e[0]] || "no_dice"; return o; }, {}) });
      try { localStorage.setItem("tc_ultimo_codigo", JSON.stringify(r.codigo)); } catch (_) {}
      let t = null;  // queda guardada en su cuenta: no tiene que recordar el código
      try { t = sessionStorage.getItem("yana_cuenta"); } catch (_) {}
      if (t) { try { await API.guardarSolicitud(t, r.codigo); } catch (_) {} }
      listo(r.codigo);
    } catch (e) { aviso(e.mensaje, true); boton.disabled = false; boton.textContent = "Enviar solicitud"; }
  }

  function listo(codigo) {
    limpiar(raiz);
    const h = el("h1", { tabindex: "-1" }, "Solicitud recibida");
    raiz.appendChild(h);
    raiz.appendChild(el("section", { className: "tar tar-bien" }, [
      el("p", {}, [el("b", {}, "Ya quedó en el registro único de Cali, Pereira y Manizales. "), "No tiene que inscribirse en otra alcaldía."]),
      el("p", {}, "Guarde este código de consulta. Con él ve cómo va su apoyo desde cualquier celular."),
      el("p", { className: "codigo codigo-consulta", id: "codigo-consulta" }, codigo),
      el("div", { className: "fila botones" }, [
        el("button", { type: "button", className: "b", onclick: async () => {
          try { await navigator.clipboard.writeText(codigo); aviso("Código copiado."); } catch (_) { aviso("No se pudo copiar. Anótelo, por favor.", true); }
        } }, "Copiar código"),
        el("a", { className: "b", href: "https://wa.me/?text=" + encodeURIComponent("Mi código de YANA para consultar mi apoyo: " + codigo + " — " + location.origin + "/chat.html"), target: "_blank", rel: "noopener" }, "Guardarlo en mi WhatsApp"),
        el("a", { className: "b b-si", href: "./chat.html#" + codigo }, "Ver cómo va mi apoyo")]),
      el("p", { className: "suave chico" }, "En WhatsApp, envíeselo a usted mismo o a alguien de confianza. No lo publique: con él se ve su trámite.")]));
    /* Apropiación de TIC (MinTIC): una invitación, no un requisito. */
    const aprender = (tema) => el("a", { className: "b", href: window.TC.whatsapp("Hola, me registré en YANA y quiero aprender " + tema + ".", true), target: "_blank", rel: "noopener" }, "Quiero aprender " + tema);
    raiz.appendChild(el("section", { className: "tar", "aria-labelledby": "aprender-t" }, [
      el("h2", { id: "aprender-t" }, "¿Quiere aprender a usar el celular para su negocio?"),
      el("p", {}, "Es gratis y no cambia nada de su apoyo. Programas de formación digital del Ministerio TIC, en clases cortas y por voz."),
      el("div", { className: "fila botones" }, [aprender("a vender por WhatsApp"), aprender("a cobrar con el celular"), aprender("a llevar las cuentas en el celular")]),
      el("p", { className: "suave chico" }, "Le escribimos por WhatsApp para contarle horarios y lugares.")]));
    raiz.appendChild(el("p", {}, [el("a", { className: "b b-wa", href: window.TC.compartirRegistro(), target: "_blank", rel: "noopener" }, "Avisarle a otro comerciante por WhatsApp")]));
    h.focus();
    const V = window.TC.voz;
    if (V && V.activo()) V.decir("Solicitud recibida. Ya quedó en el registro único. Su código de consulta es: " + codigo.replace(/-/g, " ").split("").join(" ") + ". Guárdelo.", true);
  }

  /* Para pedir el apoyo se entra con la cuenta (celular y contraseña; el rostro es opcional).
     Quien no puede crearla tiene ayuda por WhatsApp. */
  function pedirCuenta() {
    limpiar(raiz);
    const h = el("h1", { tabindex: "-1" }, "Solicitud de apoyo");
    raiz.appendChild(h);
    raiz.appendChild(el("p", { className: "suave" }, "Para comerciantes informales afectados por el sismo en Cali, Pereira y Manizales."));
    raiz.appendChild(el("section", { className: "entrada-cuenta", "aria-labelledby": "entrada-t" }, [
      el("p", { className: "cejilla" }, "Antes de empezar"),
      el("h2", { id: "entrada-t" }, "Entre con su cuenta"),
      el("p", { className: "suave" }, "Así solo usted ve y sigue su solicitud. Crearla toma un minuto: celular y contraseña."),
      el("div", { className: "entrada-acciones" }, [
        el("a", { className: "b b-si", href: "./cuenta.html?volver=registro" }, "Crear mi cuenta"),
        el("a", { className: "b", href: "./cuenta.html?modo=entrar&volver=registro" }, "Ya tengo cuenta")]),
      el("p", { className: "entrada-ayuda chico" }, ["¿No puede crear la cuenta? ",
        el("a", { className: "enlace-wa", href: window.TC.whatsapp("Hola, quiero pedir el apoyo por el sismo y necesito ayuda para crear la cuenta.", true), target: "_blank", rel: "noopener" }, "Le ayudamos por WhatsApp")])]));
    h.focus();
    const V = window.TC.voz;
    if (V && V.activo()) V.decir("Para pedir el apoyo, primero entre a su cuenta o créela. Toma un minuto.", true);
  }
  function usarCuenta(nombre) {
    let guardados = {};
    try { guardados = JSON.parse(sessionStorage.getItem("yana_cuenta_datos")) || {}; } catch (_) {}
    nombre = (nombre || guardados.nombre || "").trim();
    if (nombre.length > 1) {
      const partes = nombre.split(/\s+/), mitad = Math.max(1, Math.floor(partes.length / 2));
      borrador.datos.nombres = partes.slice(0, mitad).join(" ");
      borrador.datos.apellidos = partes.slice(mitad).join(" ");
      deCuenta.add("nombres"); deCuenta.add("apellidos");
    }
    const tel = String(guardados.telefono || "");
    if (/^(3\d{9}|FIC-\d{7})$/.test(tel)) { borrador.datos.telefono = tel; deCuenta.add("telefono"); }
    if (!deCuenta.size) return;
    const celular = deCuenta.has("telefono") ? " · Celular terminado en " + tel.slice(-4) : "";
    cuentaVista = el("p", { className: "nota nota-bien" }, ["✓ Con su cuenta: ", el("b", {}, nombre), celular + ". No tiene que escribirlos otra vez."]);
  }
  async function empezar() {
    let token = null;
    try { token = sessionStorage.getItem("yana_cuenta"); } catch (_) {}
    if (token) {
      try { const c = await API.miCuenta(token); usarCuenta(c.nombre); dibujar(); return; }
      catch (_) { try { sessionStorage.removeItem("yana_cuenta"); } catch (_) {} }
    }
    pedirCuenta();
  }
  empezar();
})();
