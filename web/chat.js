/* TestimonioCo: el comerciante conversa. Una pregunta a la vez. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, etiquetaCiudad, nuevaClaveIdempotencia, aviso } = window.TC;
  const API = window.API;
  const hilo = document.getElementById("hilo");
  const pie = document.getElementById("pie");
  const sub = document.getElementById("sub");
  const cambiar = document.getElementById("cambiar");
  const K_BORRADOR = "tc_registro";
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
  const voz = window.speechSynthesis, botonVoz = document.getElementById("escuchar");
  let leer = guardado.leer("tc_escuchar") === true;
  function hablar(texto) {
    if (!leer || !voz || !texto) return;
    const u = new SpeechSynthesisUtterance(texto); u.lang = "es-CO"; u.rate = 0.95; voz.speak(u);
  }
  function marcarVoz() { botonVoz.setAttribute("aria-pressed", String(leer)); botonVoz.textContent = leer ? "🔊 Leyendo en voz alta" : "🔊 Escuchar"; }
  if (!voz) botonVoz.classList.add("oculto");
  else {
    marcarVoz();
    botonVoz.addEventListener("click", () => { leer = !leer; guardado.poner("tc_escuchar", leer); voz.cancel(); marcarVoz(); if (leer) hablar("Le leo los mensajes en voz alta."); });
  }
  const bot = (t) => { const n = poner(el("p", { className: "glo" }, t)); hablar(n.textContent); return n; };
  const yo = (t) => poner(el("p", { className: "glo yo" }, t));
  const tarjeta = (hijos, clase) => poner(el("section", { className: "tar " + (clase || "") }, hijos));

  function boton(texto, alTocar, clase) {
    const b = el("button", { type: "button", className: "b " + (clase || "") }, texto);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { await alTocar(); } finally { b.disabled = false; }
    });
    return b;
  }
  function acciones(...nodos) { limpiar(pie); nodos.filter(Boolean).forEach((n) => pie.appendChild(n)); alFinal(); }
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
    sub.textContent = "Asistente del apoyo";
    bot("Hola. Le ayudo con su apoyo, paso a paso.");
    bot("¿Qué quiere hacer?");
    const b = guardado.leer(K_BORRADOR);
    const sigue = b && b.datos && Object.keys(b.datos).length > 0;
    acciones(opciones([
      boton(sigue ? "Seguir mi solicitud" : "Pedir un apoyo", () => registro(b), "b-si"),
      boton("Ver cómo va el mío", pedirCodigo)
    ], true));
  }

  function pedirCodigo() {
    yo("Ver cómo va el mío");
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

  /* ---------- registro ---------- */
  const azar = (n) => String(Math.floor(Math.random() * Math.pow(10, n))).padStart(n, "0");
  const PASOS = [
    { k: "autoriza", p: "Para ayudarle necesito guardar sus datos. Solo se usan para este apoyo y nunca se publican. ¿Está de acuerdo?", o: [["si", "Sí, de acuerdo"], ["no", "No"]] },
    { k: "ciudad", p: "¿En qué ciudad trabaja?", o: [["pereira", "Pereira"], ["cali", "Cali"], ["manizales", "Manizales"]] },
    { k: "tipo_negocio", p: "¿Qué vende?", o: [["comidas", "Comidas"], ["bebidas", "Jugos o bebidas"], ["abarrotes", "Frutas o abarrotes"], ["ropa", "Ropa o calzado"], ["otro", "Otra cosa"]] },
    { k: "perdida", p: "¿Qué perdió con el terremoto?", o: [["puesto", "El puesto"], ["inventario", "La mercancía"], ["herramientas", "Las herramientas"], ["varios", "Varias cosas"]] },
    { k: "tipo_apoyo", p: "¿Qué necesita para volver a trabajar?", o: [["capital_semilla", "Dinero para empezar"], ["insumos", "Mercancía"], ["arriendo", "Pagar el arriendo"]] },
    { k: "nombre", p: "¿Cómo se llama?", ej: "Su nombre", ok: (v) => v.length > 1 || "Escriba su nombre, por favor." },
    { k: "barrio", p: "¿En qué barrio trabaja?", ej: "Centro", ok: (v) => v.length > 1 || "Escriba el barrio, por favor." },
    { k: "documento", p: "Ahora su documento. Esta es una prueba: no use su cédula real.", ej: "FIC-000123", ok: (v) => /^FIC-\d{6}$/.test(v) || "Debe ser como FIC-000123. O toque «Usar uno de prueba».", prueba: () => "FIC-" + azar(6) },
    { k: "telefono", p: "Por último, un teléfono de prueba.", ej: "FIC-3000001", ok: (v) => /^FIC-\d{7}$/.test(v) || "Debe ser como FIC-3000001. O toque «Usar uno de prueba».", prueba: () => "FIC-" + azar(7) }
  ];
  const textoDe = (paso, v) => (paso.o ? (paso.o.find((x) => x[0] === v) || [v, v])[1] : v);

  function registro(previo) {
    const b = previo && previo.datos ? previo : { datos: {}, clave: nuevaClaveIdempotencia("reg") };
    limpiar(hilo);
    cambiar.classList.remove("oculto");
    bot("Vamos a pedir su apoyo. Toma unos dos minutos.");
    const hechos = PASOS.filter((x) => x.k in b.datos);
    hechos.forEach((x) => { bot(x.p); yo(textoDe(x, b.datos[x.k])); });
    preguntar();

    function corregir() {
      const ultimo = PASOS.filter((x) => x.k in b.datos).pop();
      if (!ultimo) { inicio(); return; }
      delete b.datos[ultimo.k];
      b.clave = nuevaClaveIdempotencia("reg");
      guardado.poner(K_BORRADOR, b);
      registro(b);
    }
    function responder(paso, v) {
      yo(textoDe(paso, v));
      if (paso.k === "autoriza" && v === "no") {
        bot("Está bien. No guardamos nada. Puede volver cuando quiera.");
        guardado.quitar(K_BORRADOR);
        acciones(opciones([boton("Volver al inicio", inicio)], true));
        return;
      }
      b.datos[paso.k] = v;
      guardado.poner(K_BORRADOR, b);
      preguntar();
    }
    function preguntar() {
      const i = PASOS.findIndex((x) => !(x.k in b.datos));
      sub.textContent = i < 0 ? "Revise y envíe" : "Pregunta " + (i + 1) + " de " + PASOS.length;
      const atras = boton(i === 0 ? "Volver" : "Corregir lo anterior", corregir, "b-texto");
      if (i < 0) { revisar(atras); return; }
      const paso = PASOS[i];
      bot(paso.p);
      if (paso.o) {
        acciones(opciones(paso.o.map((x) => boton(x[1], () => responder(paso, x[0])))), atras);
        return;
      }
      acciones(
        entrada({ etiqueta: paso.p, ejemplo: paso.ej,
          limpiar: (v) => (paso.prueba ? v.trim().toUpperCase() : v.trim()),
          revisar: (v) => { const r = paso.ok(v); return r === true ? "" : r; },
          listo: (v) => responder(paso, v) }),
        el("div", { className: "fila" }, [paso.prueba ? boton("Usar uno de prueba", () => responder(paso, paso.prueba())) : null, atras]));
    }
    function revisar(atras) {
      bot("Listo, " + b.datos.nombre + ". Revise que todo esté bien:");
      tarjeta([el("dl", { className: "datos" }, PASOS.slice(1).map((x) =>
        el("div", {}, [el("dt", {}, { ciudad: "Ciudad", tipo_negocio: "Vende", perdida: "Perdió", tipo_apoyo: "Necesita", nombre: "Nombre", barrio: "Barrio", documento: "Documento", telefono: "Teléfono" }[x.k]), el("dd", {}, textoDe(x, b.datos[x.k]))])))]);
      acciones(opciones([boton("Enviar mi solicitud", enviar, "b-si")], true), atras);
    }
    async function enviar() {
      try {
        const r = await API.crearSolicitud(Object.assign({}, b.datos, { autoriza: true, clave_idempotencia: b.clave }));
        guardado.quitar(K_BORRADOR);
        guardado.poner(K_CODIGO, r.codigo);
        limpiar(hilo);
        sub.textContent = "Solicitud enviada";
        bot("¡Listo! Recibimos su solicitud.");
        tarjeta([el("h2", {}, "Guarde este código"), el("p", { className: "codigo codigo-consulta", id: "codigo-consulta" }, r.codigo),
          el("p", {}, "Con él consulta su apoyo desde cualquier celular.")], "tar-bien");
        acciones(opciones([boton("Ver cómo va", () => abrirApoyo(r.codigo), "b-si"), boton("Copiar código", () => copiar(r.codigo))]));
      } catch (e) { bot(e.mensaje); }
    }
  }
  async function copiar(t) {
    try { await navigator.clipboard.writeText(t); aviso("Código copiado."); } catch (_) { aviso("No se pudo copiar. Anótelo, por favor.", true); }
  }

  /* ---------- mi apoyo: se actualiza solo ---------- */
  let codigo = null, reloj = null, huella = "", contando = false;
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
    const pedido = codigo;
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
    if (contando && d.preguntar_llegada) return; // no interrumpir a quien está respondiendo
    contando = false;
    huella = nueva;
    pintar(d);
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
    tarjeta([pasos(d), historia(d)]);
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
  if (typeof previo === "string") abrirApoyo(previo); else { guardado.quitar(K_CODIGO); inicio(); }
})();
