/* YANA: el comerciante conversa. Una pregunta a la vez. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, etiquetaCiudad, nuevaClaveIdempotencia, aviso } = window.TC;
  const API = window.API;
  const hilo = document.getElementById("hilo");
  const pie = document.getElementById("pie");
  const sub = document.getElementById("sub");
  const cambiar = document.getElementById("cambiar");
  const K_CODIGO = "tc_ultimo_codigo";

  const guardado = {
    leer(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } },
    poner(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
    quitar(k) { try { localStorage.removeItem(k); } catch (_) {} }
  };

  /* ---------- piezas de la conversación ---------- */
  function alFinal() { requestAnimationFrame(() => { hilo.scrollTop = hilo.scrollHeight; }); }
  function poner(nodo) { nodo.classList.add("nuevo"); hilo.appendChild(nodo); alFinal(); return nodo; }
  /* Escuchar: lee en voz alta lo que dice el asistente. */
  /* Usa el lector de toda la app (api.js): lee por frases y sigue solo, mensaje tras mensaje. */
  const voz = window.speechSynthesis, botonVoz = document.getElementById("escuchar"), V = window.TC.voz;
  if (guardado.leer("tc_escuchar") === true) { V.activar(true); guardado.quitar("tc_escuchar"); }  // preferencia anterior
  function hablar(texto) { if (V.activo() && texto) V.decir(texto); }
  function marcarVoz() { const si = V.activo(); botonVoz.setAttribute("aria-pressed", String(si)); botonVoz.textContent = si ? "🔊 Leyendo en voz alta" : "🔊 Escuchar"; }
  if (!voz) botonVoz.classList.add("oculto");
  else {
    marcarVoz();
    botonVoz.addEventListener("click", () => {
      const si = !V.activo(); V.activar(si); marcarVoz();
      if (si) { V.decir("Le leo los mensajes en voz alta, uno tras otro.", true); const ult = hilo.lastElementChild; if (ult) hablar(ult.textContent); }
    });
  }
  /* Como en un chat: cada mensaje lleva la hora; los suyos, el doble visto. */
  const hora = () => new Date().toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
  const sello = (mio) => el("span", { className: "hora", "aria-hidden": "true" }, hora() + (mio ? " ✓✓" : ""));
  /* t puede ser texto o una lista de texto y nodos (por ejemplo, un monto en negrita). */
  const plano = (t) => [].concat(t).map((x) => (x && typeof x === "object" ? x.textContent : String(x == null ? "" : x))).join("");
  const bot = (t) => { const n = poner(el("p", { className: "glo" }, [].concat(t, sello(false)))); hablar(plano(t)); return n; };
  const yo = (t) => poner(el("p", { className: "glo yo" }, [].concat(t, sello(true))));
  const tarjeta = (hijos, clase) => { const n = poner(el("section", { className: "tar " + (clase || "") }, hijos)); hablar(n.innerText || n.textContent); return n; };

  function boton(texto, alTocar, clase) {
    const b = el("button", { type: "button", className: "b " + (clase || "") }, texto);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { await alTocar(); } finally { b.disabled = false; }
    });
    return b;
  }
  function acciones(...nodos) {
    limpiar(pie); nodos.filter(Boolean).forEach((n) => pie.appendChild(n)); alFinal();
    // Con el lector activo, también dice qué puede tocar.
    const textos = [...pie.querySelectorAll("button, a")].map((b) => b.textContent.replace(/[🔊🎤]/g, "").trim()).filter(Boolean);
    if (textos.length) hablar("Puede tocar: " + textos.join(". O, ") + ".");
  }
  function opciones(lista, unaColumna) {
    return el("div", { className: "ops" + (unaColumna ? " una" : "") }, lista);
  }
  let fallos = 0, ayudaOfrecida = false;
  function fallo(mensaje) {
    fallos += 1;
    bot(mensaje);
    if (fallos >= 2 && !ayudaOfrecida) { ayudaOfrecida = true; bot("Si prefiere, una persona le ayuda en el punto de atención. Es gratis."); }
  }
  /* Dictado por voz para cualquier campo de texto, si el celular lo permite. */
  const Reconocer = window.SpeechRecognition || window.webkitSpeechRecognition;
  function botonDictar(campo, alTerminar, etiqueta) {
    etiqueta = etiqueta || "🎤";
    if (!Reconocer) return null;
    const mic = el("button", { type: "button", className: "b mic", "aria-label": "Dictar con la voz" }, etiqueta);
    mic.addEventListener("click", () => {
      const rec = new Reconocer(); rec.lang = "es-CO"; rec.interimResults = false;
      mic.disabled = true; mic.textContent = "…";
      rec.onresult = (ev) => { campo.value = (campo.value + " " + ev.results[0][0].transcript).trim(); if (alTerminar) alTerminar(); };
      rec.onend = () => { mic.disabled = false; mic.textContent = etiqueta; };
      rec.onerror = () => { bot("No pude oírle. Intente de nuevo o escriba."); };
      rec.start();
    });
    return mic;
  }
  function entrada(o) {
    const campo = el("input", { type: "text", "aria-label": o.etiqueta, placeholder: o.ejemplo || "", autocomplete: "off", inputmode: o.numeros ? "numeric" : null, maxlength: "60" });
    const f = el("form", { className: "entrada", noValidate: true }, [campo, o.numeros ? null : botonDictar(campo), el("button", { type: "submit", className: "b b-si" }, "Enviar")]);
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const v = o.limpiar ? o.limpiar(campo.value) : campo.value.trim();
      const error = o.revisar(v);
      if (error) { fallo(error); campo.focus(); return; }
      fallos = 0;
      o.listo(v);
    });
    setTimeout(() => campo.focus({ preventScroll: true }), 60);
    return f;
  }

  /* ---------- inicio ---------- */
  function inicio() {
    detener();
    limpiar(hilo);
    cambiar.classList.add("oculto");
    sub.textContent = "en línea";
    bot("Hola. Le ayudo con su apoyo, paso a paso.");
    bot("¿Qué quiere hacer?");
    acciones(opciones([
      boton("Pedir un apoyo", necesidad, "b-si"),
      boton("Ver cómo va el mío", pedirCodigo)
    ], true));
  }

  /* ---------- pedir un apoyo: primero entender qué necesita; después, la cuenta ---------- */
  const PREGUNTAS = [
    ["ciudad", "¿En qué ciudad trabaja?", [["pereira", "Pereira"], ["cali", "Cali"], ["manizales", "Manizales"]]],
    ["tipo_negocio", "¿Qué vende?", [["comidas", "Comidas"], ["bebidas", "Jugos o bebidas"], ["abarrotes", "Frutas o abarrotes"], ["ropa", "Ropa o calzado"], ["otro", "Otra cosa"]]],
    ["perdida", "¿Qué perdió con el sismo?", [["puesto", "El puesto"], ["inventario", "La mercancía"], ["herramientas", "Las herramientas"], ["varios", "Varias cosas"]]],
    ["tipo_apoyo", "¿Qué necesita para volver a trabajar?", [["capital_semilla", "Dinero para volver a empezar"], ["insumos", "Mercancía"], ["arriendo", "Pago del arriendo"]]]];
  function necesidad() {
    detener();
    cambiar.classList.remove("oculto");
    sub.textContent = "Pedir un apoyo";
    const r = {}, textos = {};
    bot("Primero cuénteme qué necesita. Son 4 preguntas.");
    let i = 0;
    function siguiente() {
      if (i >= PREGUNTAS.length) return listo();
      const [k, pregunta, lista] = PREGUNTAS[i];
      bot(pregunta);
      acciones(opciones(lista.map((o) => boton(o[1], () => { yo(o[1]); r[k] = o[0]; textos[k] = o[1]; i += 1; siguiente(); })), lista.length < 4));
    }
    function listo() {
      try { sessionStorage.setItem("yana_borrador", JSON.stringify(r)); } catch (_) {}
      tarjeta([el("p", { className: "cejilla" }, "Lo que usted necesita"),
        el("p", {}, [el("b", {}, textos.tipo_apoyo), " para su negocio de " + textos.tipo_negocio.toLowerCase() + " en " + textos.ciudad + "."]),
        el("p", { className: "suave chico" }, "Perdió: " + textos.perdida.toLowerCase() + ".")]);
      let token = null;
      try { token = sessionStorage.getItem("yana_cuenta"); } catch (_) {}
      if (token) {
        bot("Ya entró a su cuenta. Sigamos con sus datos para enviar la solicitud.");
        acciones(opciones([boton("Seguir con la solicitud", () => { location.href = "./registro.html"; }, "b-si")], true));
        return;
      }
      bot("Listo. Para pedirlo necesita una cuenta: así solo usted ve y sigue su solicitud. Toma un minuto, con su celular y una contraseña.");
      acciones(opciones([
        boton("Crear mi cuenta", () => { location.href = "./cuenta.html?volver=registro"; }, "b-si"),
        boton("Ya tengo cuenta", () => { location.href = "./cuenta.html?modo=entrar&volver=registro"; })], true));
    }
    siguiente();
  }

  async function pedirCodigo() {
    yo("Ver cómo va el mío");
    let token = null, mias = [];
    try { token = sessionStorage.getItem("yana_cuenta"); } catch (_) {}
    if (token) { try { mias = await API.misSolicitudes(token); } catch (_) {} }
    if (mias.length) {
      bot(mias.length === 1 ? "Esta es su solicitud. Tóquela para ver cómo va." : "Estas son sus solicitudes. Toque una para ver cómo va.");
      acciones(opciones(mias.map((s) => { const t = window.TC.textoSolicitud(s);
        return boton(t.apoyo + " · " + t.estado, () => { yo(t.apoyo); abrirApoyo(s.codigo); }, "b-si"); }).concat([boton("Escribir otro código", escribirCodigo), boton("Volver", inicio, "b-texto")]), true));
      return;
    }
    escribirCodigo(true);
  }
  function escribirCodigo(sinEco) {
    bot("Escriba el código que le dimos. Empieza por TC.");
    acciones(
      entrada({ etiqueta: "Código de consulta", ejemplo: "TC-XXXX-XXXX", limpiar: (v) => v.trim().toUpperCase(),
        revisar: (v) => (v.length < 8 ? "Ese código está incompleto. Revíselo, por favor." : ""),
        listo: async (v) => {
          yo(v);
          try { await API.consultarMiApoyo(v); } catch (e) { fallo(e.mensaje); return; }
          abrirApoyo(v);
        } }),
      boton("Volver", inicio, "b-texto"));
  }


  /* ---------- mi apoyo: se actualiza solo ---------- */
  let codigo = null, reloj = null, huella = "", contando = false, actualizando = false;
  function detener() { clearInterval(reloj); reloj = null; codigo = null; huella = ""; contando = false; }
  function abrirApoyo(c) {
    detener();
    codigo = c;
    guardado.poner(K_CODIGO, c);
    cambiar.classList.remove("oculto");
    actualizar();
    reloj = setInterval(() => { if (!document.hidden) actualizar(); }, 4000);
  }
  async function actualizar() {
    if (!codigo || actualizando) return;
    actualizando = true;
    const pedido = codigo;
    try {
      let d;
      try { d = await API.consultarMiApoyo(pedido); } catch (e) {
        if (pedido !== codigo) return;
        if (e.estado === 404) { guardado.quitar(K_CODIGO); inicio(); bot(e.mensaje); return; }
        sub.textContent = "Sin conexión. Reintentando…";
        if (!huella) { limpiar(hilo); bot(e.mensaje); }
        return;
      }
      if (pedido !== codigo) return;
      sub.textContent = "Código " + codigo;
      const nueva = JSON.stringify(d);
      if (nueva === huella) return;
      if (contando && d.preguntar_llegada) return;
      contando = false;
      huella = nueva;
      pintar(d);
    } finally { actualizando = false; }
  }

  function pasos(d) {
    const e = d.estado_entrega, c = d.caso;
    const nombres = ["Solicitud", "Aprobación", "Entrega", "¿Llegó?"];
    let actual = 1, mal = false;
    if (d.estado === "aprobada") actual = 2;
    if (e && !["por_retirar", "vencida"].includes(e)) actual = 3;
    if (d.estado === "no_aprobada" || e === "vencida" || (c && c.estado !== "resuelto")) mal = true;
    const fin = e === "confirmada" || (c && c.estado === "resuelto");
    return el("ol", { className: "pasos", "aria-label": "Avance de su apoyo" }, nombres.map((n, i) =>
      el("li", { className: i < actual || fin ? "ya" : i === actual ? "va" + (mal ? " mal" : "") : "", "aria-current": i === actual && !fin ? "step" : null }, n)));
  }

  function pintar(d) {
    limpiar(hilo);
    limpiar(pie);
    const c = d.caso, e = d.estado_entrega;
    if (!d.preguntar_llegada) bot(d.mensaje);
    tarjeta([pasos(d), d.registro_unico_desde ? el("p", { className: "nota nota-bien chico" }, "✓ Usted está en el registro único de Cali, Pereira y Manizales. No tiene que inscribirse en otra alcaldía. Desde: " + formatoFecha(d.registro_unico_desde)) : null, d.actualizado ? el("p", { className: "suave chico" }, "Última actualización: " + formatoFecha(d.actualizado)) : null, historia(d)].filter(Boolean));
    if (d.estado === "recibida" || d.estado === "en_revision") {
      bot("Le avisamos aquí mismo. Esta pantalla se actualiza sola.");
    } else if (d.estado === "no_aprobada") {
      bot("El motivo fue: " + d.motivo);
      bot("Puede pedir que la revisen otra vez en el punto de atención.");
    } else if (e === "por_retirar") {
      porRetirar(d);
    } else if (d.preguntar_llegada) {
      preguntarLlegada(d);
    } else if (c) {
      caso(d, c);
    } else if (e === "confirmada") {
      bot("Gracias por contarnos. No tiene que hacer nada más.");
      acciones(boton("Tengo un problema con esta entrega", () => preguntarLlegada(d, true), "b-texto"));
    } else {
      bot(d.que_sigue);
    }
    alFinal();
  }

  function historia(d) {
    return el("details", {}, [el("summary", {}, "Ver fechas"),
      el("ol", { className: "historia" }, d.pasaporte.map((p) => el("li", {}, [el("b", {}, p.texto), el("span", { className: "suave" }, formatoFecha(p.fecha))])))]);
  }

  function porRetirar(d) {
    const prep = d.entrega_preparada;
    const numero = el("p", {}, ["En el punto, diga: ", el("b", {}, "entrega número " + d.numero_entrega), "."]);
    const cifra = el("p", { className: "codigo", id: "codigo-entrega" }, d.codigo_entrega);
    if (prep && prep.alerta) {
      tarjeta([el("h2", {}, "Alto. No dé su código."),
        el("div", { className: "versiones" }, [
          el("div", {}, ["Le aprobaron", el("b", { className: "num" }, formatoPesos(d.valor_aprobado))]),
          el("div", {}, ["Van a registrar", el("b", { className: "num" }, formatoPesos(prep.valor))])]),
        el("p", {}, "Falta dinero. Pida que lo corrijan antes de dar el código.")], "tar-ojo");
      acciones(boton("Ver mi código de todas formas", () => { tarjeta([cifra]); limpiar(pie); }, "b-texto"));
      return;
    }
    if (prep) {
      tarjeta([el("h2", {}, "Van a entregarle " + formatoPesos(prep.valor)),
        el("p", {}, "Es el valor completo. Cuente la ayuda y después dé este código:"), cifra, el("p", { className: "suave" }, "Lugar: " + prep.lugar)], "tar-bien");
      return;
    }
    tarjeta([el("p", {}, "Le aprobaron"), el("p", { className: "grande num" }, formatoPesos(d.valor_aprobado)), numero,
      el("p", { className: "suave" }, "Retire antes del " + formatoFecha(d.vence) + ".")]);
    tarjeta([el("h2", {}, "Su código de entrega"), cifra, el("p", {}, "No lo dé todavía. Primero verá aquí cuánto le van a entregar.")]);
  }

  /* ---------- ¿le llegó? ---------- */
  function preguntarLlegada(d, reclamo) {
    const r = { canal: "boton", recibio: null, valor_recibido: null, le_cobraron: false, valor_cobrado: null };
    const total = d.valor_reportado;
    if (reclamo) contando = true;
    bot(reclamo ? "Cuéntenos qué pasó. Reclamar no le quita su apoyo." : ["La entidad dice que ya le entregó ", el("b", {}, formatoPesos(total)), "."]);
    if (!reclamo) bot("¿Le llegó?");
    const tomar = (texto, f) => boton(texto, () => { contando = true; yo(texto); return f(); });
    function menu() {
      acciones(boton("🎤 Contarlo con mis palabras", () => { contando = true; return relatoLibre(); }, "b-si"),
        opciones([
          reclamo ? null : tomar("Sí, completo", () => { r.recibio = "si"; return enviar(); }),
          tomar("Solo una parte", () => { r.recibio = "parcial"; cuanto("¿Cuánto recibió?", [["La mitad: " + formatoPesos(total / 2), total / 2]], (v) => { r.valor_recibido = v; cobro(); }, total); }),
          tomar("No me llegó", () => { r.recibio = "no"; r.valor_recibido = 0; cobro(); }),
          tomar("Me cobraron", () => { r.le_cobraron = true; r.recibio = "si"; cuantoCobro(); })
        ]), reclamo ? boton("Volver", otraVez, "b-texto") : null);
    }
    menu();

    /* Relato libre: la IA lo entiende, la persona confirma, las reglas deciden. */
    function relatoLibre() {
      bot("Cuéntelo como se lo diría a un vecino. Puede escribir o hablar.");
      const caja = el("textarea", { "aria-label": "Cuente qué pasó", placeholder: "Ejemplo: me llegó la mitad y me cobraron 50 mil", maxlength: "600", rows: "3" });
      let dictado = false;
      const mic = botonDictar(caja, () => { dictado = true; }, "🎤 Hablar");
      const f = el("form", { className: "relato", noValidate: true }, [caja, el("div", { className: "fila" }, [mic, el("button", { type: "submit", className: "b b-si" }, "Enviar")])]);
      f.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const texto = caja.value.trim();
        if (texto.length < 3) { fallo("Cuénteme un poco más, por favor."); caja.focus(); return; }
        yo(texto); limpiar(pie);
        const espera = bot("Un momento, lo estoy leyendo…");
        let res;
        try { res = await API.interpretarRelato(codigo, texto); }
        catch (e) { espera.remove(); bot("Ahora no pude leerlo. Elija una de estas opciones."); menu(); return; }
        espera.remove();
        if (!res.entendido) { bot(res.mensaje); menu(); return; }
        Object.assign(r, res.propuesta, { canal: dictado ? "voz" : "texto" });
        bot(res.texto);
        confirmar();
      });
      acciones(f, boton("Mejor elegir una opción", () => menu(), "b-texto"));
      setTimeout(() => caja.focus({ preventScroll: true }), 60);
    }

    function otraVez() { contando = false; huella = ""; return actualizar(); }
    const deNuevo = () => boton("Empezar esta respuesta de nuevo", otraVez, "b-texto");
    function cuanto(pregunta, atajos, listo, maximo) {
      bot(pregunta);
      acciones(opciones(atajos.map((a) => boton(a[0], () => { yo(formatoPesos(a[1])); listo(a[1]); }))),
        entrada({ etiqueta: pregunta, ejemplo: "Otro valor", numeros: true, limpiar: (v) => v.replace(/\D/g, ""),
          revisar: (v) => (!v ? "Escriba el valor solo con números." : maximo && Number(v) >= maximo ? "Debe ser menos de " + formatoPesos(maximo) + "." : ""),
          listo: (v) => { yo(formatoPesos(Number(v))); listo(Number(v)); } }), deNuevo());
    }
    function cobro() {
      bot("¿Alguien le cobró por entregarle la ayuda?");
      acciones(opciones([
        boton("No", () => { yo("No"); confirmar(); }),
        boton("Sí, me cobraron", () => { yo("Sí, me cobraron"); r.le_cobraron = true; cuantoCobro(); })]), deNuevo());
    }
    function cuantoCobro() {
      cuanto("¿Cuánto le cobraron?", [20000, 50000, 100000].map((v) => [formatoPesos(v), v]), (v) => {
        r.valor_cobrado = v;
        if (r.recibio === "si") llegoConCobro(); else confirmar();
      });
    }
    function llegoConCobro() {
      bot("Y la ayuda, ¿le llegó?");
      acciones(opciones([
        boton("Sí, completa", () => { yo("Sí, completa"); confirmar(); }),
        boton("Solo una parte", () => { yo("Solo una parte"); r.recibio = "parcial"; cuanto("¿Cuánto recibió?", [["La mitad: " + formatoPesos(total / 2), total / 2]], (v) => { r.valor_recibido = v; confirmar(); }, total); }),
        boton("No me llegó", () => { yo("No me llegó"); r.recibio = "no"; r.valor_recibido = 0; confirmar(); })]), deNuevo());
    }
    function confirmar() {
      bot(r.canal === "boton" ? "Entendí esto. ¿Es correcto?" : "¿Es correcto? Nada se guarda hasta que usted diga que sí.");
      tarjeta([el("div", { className: "versiones" }, [
        el("div", {}, ["Recibió", el("b", { className: "num" }, r.recibio === "si" ? "Todo" : formatoPesos(r.valor_recibido))]),
        el("div", {}, ["Le cobraron", el("b", { className: "num" }, r.le_cobraron ? formatoPesos(r.valor_cobrado) : "Nada")])])]);
      acciones(opciones([boton("Sí, enviar", enviar, "b-si"), boton("Corregir", otraVez)]));
    }
    async function enviar() {
      try { await API.enviarTestimonio(codigo, r); } catch (e) { bot(e.mensaje); return; }
      await otraVez();
    }
  }

  /* ---------- caso ---------- */
  function caso(d, c) {
    const cerrado = c.estado === "resuelto";
    const dice = c.valor_confirmado === null ? "Sin dato" : formatoPesos(c.valor_confirmado);
    tarjeta([
      el("h2", {}, cerrado ? "Su caso se cerró" : "Su caso número " + c.id),
      el("div", { className: "versiones" }, [
        el("div", {}, ["La entidad dice", el("b", { className: "num" }, formatoPesos(c.valor_reportado))]),
        el("div", {}, ["Usted dice", el("b", { className: "num" }, dice)])]),
      c.que_no_coincide.includes("cobro_indebido") ? el("p", {}, "También contó que le cobraron.") : null,
      cerrado ? null : el("p", { className: "nota nota-disputa" }, el("b", {}, c.quien_prueba === "entidad" ? "La entidad debe probar la entrega." : "Se revisan las pruebas de ambos.")),
      c.estado === "abierto" ? el("p", {}, "Debe responderle antes del " + formatoFecha(c.fecha_limite) + ". Reclamar no le quita su apoyo.") : null
    ], cerrado ? "tar-bien" : "tar-disputa");
    if (c.respuesta) tarjeta([el("h3", {}, "La entidad respondió"), el("p", {}, c.respuesta), c.prueba_aportada ? el("p", { className: "suave" }, "Prueba: " + c.prueba_aportada) : null]);
    if (c.estado === "respondido") {
      bot("¿Está de acuerdo con esa respuesta?");
      const decidir = (si) => async () => {
        try { await API.responderCasoComerciante(codigo, si); } catch (e) { bot(e.mensaje); return; }
        huella = ""; await actualizar();
      };
      acciones(opciones([boton("Sí, cerrar el caso", decidir(true)), boton("No, que decida un tercero", decidir(false), "b-si")], true));
    } else if (c.estado === "escalado") {
      bot("Un tercero, que no es de la entidad, revisará las pruebas.");
    } else if (cerrado) {
      bot(c.decision === "acuerdo" ? "Se cerró porque hubo acuerdo." : "El tercero explicó: " + c.motivo_decision);
    }
  }

  cambiar.addEventListener("click", () => {
    if (codigo) guardado.quitar(K_CODIGO);
    inicio();
  });
  // Enlace directo desde la portada de la demostración: chat.html#TC-XXXX-XXXX
  const enlace = decodeURIComponent(location.hash.slice(1));
  if (/^TC-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(enlace)) { guardado.poner(K_CODIGO, enlace); history.replaceState(null, "", location.pathname); }
  const previo = guardado.leer(K_CODIGO);
  if (new URLSearchParams(location.search).get("pedir") === "1") { inicio(); yo("Pedir un apoyo"); necesidad(); }
  else if (typeof previo === "string") abrirApoyo(previo); else { guardado.quitar(K_CODIGO); inicio(); }
})();
