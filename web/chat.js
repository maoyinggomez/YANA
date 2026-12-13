/* YANA para quien pide la ayuda. Pensado para personas que no saben leer:
   una cosa por pantalla, dibujos grandes, voz y números. Las letras solo acompañan. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, nuevaClaveIdempotencia } = window.TC;
  const API = window.API;
  const { cifras, smsPrueba, quitarSms, rostro } = window.INGRESO;
  const app = document.getElementById("app"), bVoz = document.getElementById("voz"), bSalir = document.getElementById("salir");
  const K_BORRADOR = "tc_registro", K_CODIGO = "tc_ultimo_codigo", K_CEL = "yana_celular", K_VOZ = "yana_voz";
  const guardado = {
    leer(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } },
    poner(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
    quitar(k) { try { localStorage.removeItem(k); } catch (_) {} }
  };

  /* ---------- voz ---------- */
  const sintesis = window.speechSynthesis;
  let conVoz = Boolean(sintesis) && guardado.leer(K_VOZ) !== false, turno = 0;
  function vozEspanola() {
    const es = sintesis.getVoices().filter((v) => /^es/i.test(v.lang));
    const nota = (v) => (v.localService ? 4 : 0) + (/CO/i.test(v.lang) ? 3 : /(MX|US|419)/i.test(v.lang) ? 2 : 0); // primero las del equipo
    return es.sort((a, b) => nota(b) - nota(a))[0];
  }
  function callar() { turno += 1; if (sintesis) sintesis.cancel(); document.querySelectorAll(".sonando").forEach((n) => n.classList.remove("sonando")); }
  /* partes: textos, o [texto, nodo] para iluminar el dibujo mientras lo nombra */
  function hablar(partes, aunque) {
    if (!sintesis) return;
    callar();
    if (!conVoz && !aunque) return;
    const mio = turno, voz = vozEspanola();
    partes.filter(Boolean).forEach((p) => {
      const [t, nodo] = Array.isArray(p) ? p : [p];
      // "$1.000.000" se lee "1000000 pesos"
      const u = new SpeechSynthesisUtterance(t.replace(/\$([\d.]+)/g, (_, n) => n.replace(/\./g, "") + " pesos"));
      u.lang = voz ? voz.lang : "es-CO"; if (voz) u.voice = voz; u.rate = 0.92;
      if (nodo) { u.onstart = () => { if (mio === turno) nodo.classList.add("sonando"); }; u.onend = () => nodo.classList.remove("sonando"); }
      sintesis.speak(u);
    });
  }
  function pintarVoz() { bVoz.textContent = conVoz ? "🔊 Voz" : "🔇 Sin voz"; bVoz.setAttribute("aria-pressed", String(conVoz)); }
  bVoz.classList.toggle("oculto", !sintesis);
  bVoz.addEventListener("click", () => { conVoz = !conVoz; guardado.poner(K_VOZ, conVoz); pintarVoz(); if (conVoz) repetir(); else callar(); });
  pintarVoz();

  /* ---------- una pantalla, una cosa ---------- */
  let repetir = () => {};
  function tocar(nodo, f) {
    nodo.addEventListener("click", async () => {
      if (nodo.disabled) return;
      nodo.disabled = true;
      try { await f(); } finally { nodo.disabled = false; }
    });
    return nodo;
  }
  /* i: dibujo, t: nombre corto, c: color ("si", "no", "sol") */
  const opcion = (o) => tocar(el("button", { type: "button", className: "dib " + (o.c ? "dib-" + o.c : "") }, [el("span", { className: "fig", "aria-hidden": "true" }, o.i), el("b", {}, o.t)]), o.f);
  const enlace = (t, f) => tocar(el("button", { type: "button", className: "b" }, t), f);

  function ver(p) {
    quitarSms();
    limpiar(app);
    const ops = (p.ops || []).filter(Boolean), nodos = ops.map(opcion);
    const partes = (p.voz ? [p.voz] : [p.t, p.d]).concat(p.callado ? [] : ops.map((o, i) => [o.voz || o.t, nodos[i]]));
    repetir = () => hablar(partes, true);
    const titulo = el("h1", { tabindex: "-1" }, p.t);
    const esc = el("section", { className: "esc " + (p.tono ? "esc-" + p.tono : "") }, [
      p.paso ? el("div", { className: "avance", role: "img", "aria-label": "Paso " + p.paso[0] + " de " + p.paso[1] }, Array.from({ length: p.paso[1] }, (_, i) => el("i", { className: i < p.paso[0] ? "ya" : "" }))) : null,
      p.i ? el("div", { className: "dibujo", "aria-hidden": "true" }, p.i) : null,
      el("div", { className: "pregunta" }, [titulo, sintesis ? tocar(el("button", { type: "button", className: "oir", "aria-label": "Escuchar" }, "🔊"), () => repetir()) : null]),
      p.d ? el("p", { className: "dice" }, p.d) : null,
      el("div", { id: "error", role: "alert" })
    ].concat(p.mas || [], nodos.length ? [el("div", { className: "dibs dibs-" + (p.col || (nodos.length === 2 || nodos.length > 3 ? 2 : 1)) }, nodos)] : []));
    app.appendChild(esc);
    app.appendChild(el("div", { className: "abajo" }, [p.atras ? enlace("⬅️ Volver", p.atras) : null].concat(p.abajo || [], p.sinAyuda ? [] : [enlace("🙋 Ayúdenme", () => ayuda(p))])));
    window.scrollTo(0, 0);
    if (!p.sinFoco) titulo.focus({ preventScroll: true });
    hablar(partes);
    return esc;
  }
  function malo(mensaje) {
    const e = document.getElementById("error");
    if (!e) return;
    limpiar(e);
    e.appendChild(el("p", { className: "error" }, "⚠️ " + mensaje));
    hablar([mensaje]);
  }
  function ayuda(desde) {
    ver({ i: "🙋", t: "Pida ayuda a alguien de confianza", d: "También puede ir al punto de atención. Es gratis. Nunca diga su clave.", atras: () => ver(desde), sinAyuda: true,
      abajo: [codigo ? null : enlace("Tengo un código TC", conCodigo)] });
  }

  /* ---------- inicio ---------- */
  function inicio(mensaje) {
    detener();
    bSalir.classList.add("oculto");
    const b = guardado.leer(K_BORRADOR), sigue = b && b.datos && Object.keys(b.datos).length > 0;
    ver({ t: "Hola. ¿Qué necesita?", i: null, col: 1, sinFoco: true, voz: "Hola. Soy Yana. Le ayudo con su negocio después del terremoto. Es gratis. ¿Qué necesita?", ops: [
      { i: "🤲", t: sigue ? "Seguir pidiendo ayuda" : "Pedir ayuda", voz: "Si es su primera vez, toque las manos.", c: "sol", f: () => registro(b) },
      { i: "🔎", t: "Ya pedí ayuda", voz: "Si ya pidió ayuda, toque la lupa.", f: () => entrar() }
    ] });
    app.appendChild(el("footer", { className: "otros" }, [el("a", { href: "./panel.html" }, "Soy funcionario"), el("a", { href: "./tablero.html" }, "Ver las cuentas"), el("p", {}, "Demostración con personas ficticias.")]));
    if (typeof mensaje === "string") malo(mensaje);
  }

  /* ---------- pedir ayuda ---------- */
  const azar = (n) => String(Math.floor(Math.random() * Math.pow(10, n))).padStart(n, "0");
  const PASOS = [
    { k: "autoriza", i: "🔒", t: "¿Podemos guardar sus datos?", d: "Son solo para darle la ayuda. No se los mostramos a nadie.", o: [["si", "👍", "Sí", "si"], ["no", "👎", "No", "no"]] },
    { k: "ciudad", i: "📍", t: "¿Dónde trabaja?", o: [["pereira", "🌉", "Pereira"], ["cali", "💃", "Cali"], ["manizales", "🚡", "Manizales"]] },
    { k: "tipo_negocio", t: "¿Qué vende?", o: [["comidas", "🍲", "Comida"], ["bebidas", "🥤", "Jugos"], ["abarrotes", "🍌", "Frutas y mercado"], ["ropa", "👕", "Ropa"], ["otro", "🧺", "Otra cosa"]] },
    { k: "perdida", t: "¿Qué perdió?", o: [["puesto", "🏪", "El puesto"], ["inventario", "📦", "La mercancía"], ["herramientas", "🔧", "Las herramientas"], ["varios", "💔", "Varias cosas"]] },
    { k: "tipo_apoyo", t: "¿Qué necesita más?", o: [["capital_semilla", "💵", "Plata para empezar"], ["insumos", "📦", "Mercancía"], ["arriendo", "🔑", "Pagar el arriendo"]] },
    { k: "nombre", i: "🙂", t: "¿Cómo se llama?", nombre: true },
    { k: "documento", i: "🪪", t: "Los números de su documento", d: "Es una prueba. No use su cédula real.", n: 6 },
    { k: "telefono", i: "📱", t: "Los números de su celular", d: "Es una prueba. No use su número real.", n: 7 }
  ];
  const TOTAL = PASOS.length + 2; // más la clave y el mensaje
  const deFrente = (n) => Array.from({ length: n - 1 }); // evita claves como 1234 o 1111
  const facil = (v) => { const d = new Set(deFrente(v.length).map((_, i) => v[i + 1] - v[i])); return d.size === 1 && [0, 1, -1].includes([...d][0]); };

  function registro(previo) {
    const b = previo && previo.datos ? previo : { datos: {}, clave: nuevaClaveIdempotencia("reg") };
    bSalir.classList.remove("oculto");
    const poner = (k, v) => { b.datos[k] = v; guardado.poner(K_BORRADOR, b); seguir(); };
    function atras() {
      const ultimo = PASOS.filter((x) => x.k in b.datos).pop();
      if (!ultimo) { guardado.quitar(K_BORRADOR); inicio(); return; }
      delete b.datos[ultimo.k];
      b.clave = nuevaClaveIdempotencia("reg");
      guardado.poner(K_BORRADOR, b);
      seguir();
    }
    function seguir() {
      const n = PASOS.findIndex((x) => !(x.k in b.datos));
      if (n < 0) { clave(); return; }
      const s = PASOS[n], base = { i: s.i, t: s.t, d: s.d, paso: [n + 1, TOTAL], atras };
      if (s.o) {
        ver(Object.assign(base, { ops: s.o.map((x) => ({ i: x[1], t: x[2], c: x[3], f: () => (x[0] === "no" ? noQuiso() : poner(s.k, x[0])) })) }));
      } else if (s.nombre) {
        pedirNombre(base, (v) => poner("nombre", v));
      } else {
        const c = cifras({ n: s.n, teclado: true, etiqueta: s.t, listo: (v) => poner(s.k, "FIC-" + v) });
        ver(Object.assign(base, { sinFoco: true, mas: [c, el("div", { className: "centro" }, enlace("🎲 Usar números de prueba", () => poner(s.k, "FIC-" + azar(s.n))))] }));
      }
    }
    function noQuiso() {
      guardado.quitar(K_BORRADOR);
      ver({ i: "👌", t: "Está bien. No guardamos nada.", ops: [{ i: "🏠", t: "Volver al inicio", f: () => inicio() }] });
    }
    function clave() {
      crearClave([PASOS.length + 1, TOTAL], atras, async (v) => {
        try {
          const r = await API.codigoRegistro(b.datos.telefono);
          mensaje(r, [TOTAL, TOTAL], async (reto, cod) => {
            const s = await API.crearSolicitud(Object.assign({}, b.datos, { autoriza: true, clave_idempotencia: b.clave, clave: v, reto, codigo_sms: cod }));
            guardado.quitar(K_BORRADOR);
            guardado.poner(K_CEL, b.datos.telefono);
            if (s.token) entro(s.token); else inicio("Ya teníamos su pedido. Toque «Ya pedí ayuda».");
          });
        } catch (e) { clave(); malo(e.mensaje); }
      });
    }
    seguir();
  }

  function pedirNombre(base, listo) {
    const campo = el("input", { type: "text", maxlength: "60", autocomplete: "off", "aria-label": "Su nombre", className: "nombre" });
    const f = el("form", { className: "nombre-f", noValidate: true }, [campo, el("button", { type: "submit", className: "b b-si" }, "Seguir ➡️")]);
    f.addEventListener("submit", (ev) => { ev.preventDefault(); if (campo.value.trim().length > 1) listo(campo.value.trim()); else malo("Escriba su nombre o toque otro dibujo."); });
    const Oido = window.SpeechRecognition || window.webkitSpeechRecognition;
    ver(Object.assign(base, { sinFoco: true, mas: [f], col: 2, ops: [
      Oido ? { i: "🎤", t: "Decirlo", voz: "Toque el micrófono y diga su nombre.", f: () => {
        callar();
        const o = new Oido(); o.lang = "es-CO"; o.maxAlternatives = 1;
        o.onresult = (e) => { campo.value = e.results[0][0].transcript.slice(0, 60); hablar(["Entendí: " + campo.value + ". Si está bien, toque seguir."]); f.classList.add("listo"); };
        o.onerror = () => malo("No le escuché bien. Intente otra vez.");
        o.start();
        campo.placeholder = "Hable ahora…";
      } } : null,
      { i: "⏭️", t: "No sé escribirlo", voz: "Si no lo sabe escribir, toque aquí. Después le ayudamos.", f: () => listo("Por completar") }
    ] }));
    if (Oido) f.after(el("p", { className: "suave chico centro" }, "Al usar el micrófono, su navegador convierte la voz en letras."));
  }

  function crearClave(paso, atras, listo) {
    const pedir = (t, d, f, error) => {
      const c = cifras({ n: 4, teclado: true, secreto: true, nueva: true, etiqueta: t, listo: f });
      ver({ i: "🔑", t, d, paso, atras, sinFoco: true, mas: [c] });
      if (error) malo(error);
      return c;
    };
    const una = (error) => pedir("Invente una clave de 4 números", "Es su llave para volver a entrar. No se la diga a nadie.", (v) => {
      if (facil(v)) { una("Esa clave es muy fácil. Invente otra."); return; }
      pedir("Marque la misma clave otra vez", null, (w) => (w === v ? listo(v) : una("No son iguales. Empecemos otra vez.")));
    }, error);
    una();
  }

  /* El mensaje con el código: se toca y se llena solo */
  function mensaje(r, paso, verificar) {
    let reto = r.reto;
    const c = cifras({ n: 6, teclado: true, etiqueta: "Código de 6 números", listo: async (v) => {
      try { await verificar(reto, v); } catch (e) {
        if (e.codigo === "cuenta_existe" || e.estado === 410 || e.estado === 429) inicio(e.mensaje); else { malo(e.mensaje); c.vaciar(); }
      }
    } });
    const otro = enlace("📩 Mandar otro", async () => {
      try { r = await API.reenviarCodigo(reto); reto = r.reto; c.vaciar(); smsPrueba(r.sms_prueba, c.llenar); } catch (e) { malo(e.mensaje); }
    });
    ver({ i: "💬", t: "Le llegó un mensaje", d: "Toque el mensaje de arriba. O marque los 6 números.", paso, atras: () => inicio(), sinFoco: true, mas: [c], abajo: [otro] });
    smsPrueba(r.sms_prueba, c.llenar);
  }

  /* ---------- volver a entrar ---------- */
  function entrar(tel) {
    const cel = tel || guardado.leer(K_CEL);
    if (rostro.guardado("comerciante") && !tel) {
      ver({ t: "¿Cómo quiere entrar?", atras: () => inicio(), ops: [
        { i: "👤", t: "Con la cara o la huella", c: "sol", f: async () => { try { abrir((await rostro.entrar("comerciante")).token); } catch (e) { malo(e.mensaje); } } },
        { i: "🔢", t: "Con mi clave", f: () => (cel ? pedirClave(cel) : pedirCelular()) }] });
    } else if (cel) pedirClave(cel); else pedirCelular();
  }
  function pedirCelular() {
    ver({ i: "📱", t: "Marque su celular", d: "El que usó para pedir la ayuda.", atras: () => inicio(), sinFoco: true,
      mas: [cifras({ n: 7, teclado: true, etiqueta: "Su celular", listo: (v) => pedirClave("FIC-" + v) })] });
  }
  function pedirClave(tel) {
    const c = cifras({ n: 4, teclado: true, secreto: true, etiqueta: "Clave de 4 números", listo: async (v) => {
      try {
        mensaje(await API.ingresar(tel, v), null, async (reto, cod) => { const t = (await API.verificarIngreso(reto, cod)).token; guardado.poner(K_CEL, tel); await entro(t); });
      } catch (e) { malo(e.mensaje); c.vaciar(); }
    } });
    ver({ i: "🔑", t: "Marque su clave", d: "Celular terminado en " + tel.slice(-3) + ".", voz: "Marque su clave de 4 números.", atras: () => inicio(), sinFoco: true, mas: [c],
      abajo: [enlace("❓ La olvidé", () => olvido(tel)), enlace("📱 Otro celular", pedirCelular)] });
  }
  function olvido(tel) {
    ver({ i: "🪪", t: "Los números de su documento", d: "El que usó para pedir la ayuda.", atras: () => pedirClave(tel), sinFoco: true, mas: [
      cifras({ n: 6, teclado: true, etiqueta: "Los números de su documento", listo: (doc) => crearClave(null, () => pedirClave(tel), async (v) => {
        try { mensaje(await API.olvideClave(tel, "FIC-" + doc), null, async (reto, cod) => entro((await API.claveNueva(reto, cod, v)).token)); } catch (e) { olvido(tel); malo(e.mensaje); }
      }) })] });
  }
  function conCodigo() {
    const campo = el("input", { type: "text", "aria-label": "Código TC", placeholder: "TC-XXXX-XXXX", autocomplete: "off", className: "nombre" });
    const f = el("form", { className: "nombre-f", noValidate: true }, [campo, el("button", { type: "submit", className: "b b-si" }, "Seguir ➡️")]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const v = campo.value.trim().toUpperCase();
      try { await API.consultarMiApoyo(v); abrir(v); } catch (e) { malo(e.mensaje); }
    });
    ver({ i: "🎫", t: "Escriba su código", d: "Se lo dieron en el punto de atención.", atras: () => inicio(), sinFoco: true, mas: [f] });
  }
  async function entro(token) {
    if (!(await rostro.ofrecer("comerciante"))) { abrir(token); return; }
    ver({ i: "👤", t: "¿Quiere entrar con la cara o la huella?", d: "Así no tiene que recordar la clave. Su cara no sale de este celular.", sinAyuda: true, ops: [
      { i: "👍", t: "Sí", c: "si", f: async () => { try { await rostro.activar("comerciante", token); } catch (e) { malo(e.mensaje); return; } abrir(token); } },
      { i: "👎", t: "Ahora no", c: "no", f: () => { rostro.ahoraNo("comerciante"); abrir(token); } }] });
  }

  /* ---------- mi ayuda: se actualiza sola ---------- */
  let codigo = null, reloj = null, huella = "", contando = false;
  function detener() { clearInterval(reloj); reloj = null; codigo = null; huella = ""; contando = false; }
  function abrir(c) {
    detener();
    codigo = c;
    guardado.poner(K_CODIGO, c);
    bSalir.classList.remove("oculto");
    actualizar();
    reloj = setInterval(() => { if (!document.hidden) actualizar(); }, 4000);
  }
  let sinRed = false;
  async function actualizar() {
    const pedido = codigo;
    let d;
    try { d = await API.consultarMiApoyo(pedido); } catch (e) {
      if (pedido !== codigo) return;
      if (e.estado === 404 || e.estado === 401) { guardado.quitar(K_CODIGO); inicio(e.mensaje); return; }
      if (!huella) ver({ i: "📡", t: "No hay internet", d: "Seguimos intentando. Espere un momento." });
      else if (!sinRed) malo("No hay internet. Seguimos intentando.");
      sinRed = true;
      return;
    }
    if (pedido !== codigo) return;
    if (sinRed) { sinRed = false; const e = document.getElementById("error"); if (e) limpiar(e); }
    const nueva = JSON.stringify(d);
    if (nueva === huella) return;
    if (contando && d.preguntar_llegada) return; // no interrumpir a quien está respondiendo
    contando = false;
    huella = nueva;
    pintar(d);
  }
  const otraVez = () => { contando = false; huella = ""; return actualizar(); };

  function camino(n, mal) {
    const pasos = [["📝", "Pedida"], ["👀", "Revisión"], ["💵", "Entrega"], ["👍", "Le llegó"]];
    return el("ol", { className: "camino", "aria-label": "Cómo va su ayuda" }, pasos.map((p, i) => el("li", { className: i < n ? "ya" : i === n ? "va" + (mal ? " mal" : "") : "", "aria-current": i === n ? "step" : null }, [el("span", { "aria-hidden": "true" }, p[0]), p[1]])));
  }
  /* Diez billetes: se ve cuánto falta sin saber leer */
  function billetes(valor, total, texto) {
    const n = Math.max(0, Math.min(10, valor >= total ? 10 : Math.min(9, Math.round(10 * valor / total))));
    return el("div", { className: "billetes" }, [el("span", {}, texto), el("div", { role: "img", "aria-label": n + " de 10 partes" }, Array.from({ length: 10 }, (_, i) => el("i", { className: i < n ? "" : "falta" }, "💵"))), el("b", { className: "num" }, formatoPesos(valor))]);
  }
  const fechas = (d) => el("details", { className: "fechas" }, [el("summary", {}, "📅 Ver las fechas"), el("ol", {}, d.pasaporte.map((p) => el("li", {}, [el("b", {}, p.texto), " ", formatoFecha(p.fecha)])))]);

  function pintar(d) {
    const e = d.estado_entrega, c = d.caso;
    const p = (o) => ver(Object.assign({}, o, { mas: (o.mas || []).concat(o.ops ? [] : fechas(d)) }));
    if (d.estado === "recibida" || d.estado === "en_revision") {
      p({ i: "⏳", t: "Estamos revisando su pedido", d: "No tiene que hacer nada. Le avisamos aquí.", mas: [camino(1)] });
    } else if (d.estado === "no_aprobada") {
      p({ i: "😔", t: "Esta vez no fue aprobada", d: "El motivo fue: " + d.motivo + " Puede pedir que la revisen otra vez en el punto de atención.", mas: [camino(1, true)] });
    } else if (e === "por_retirar") porRetirar(d, p);
    else if (d.preguntar_llegada) llego(d);
    else if (c) reclamo(c, p);
    else if (e === "confirmada") {
      p({ i: "🎉", t: "¡Gracias por contarnos!", d: "Su ayuda quedó confirmada.", tono: "bien", mas: [camino(4)], abajo: [enlace("⚠️ Tengo un problema", () => { contando = true; llego(d); })] });
    } else p({ i: "📅", t: d.mensaje, d: d.que_sigue, mas: [camino(2, true)] });
  }

  function porRetirar(d, p) {
    const prep = d.entrega_preparada;
    const cifra = el("p", { className: "codigo", id: "codigo-entrega" }, d.codigo_entrega);
    if (!prep) {
      p({ i: "🎉", t: "¡Le aprobaron la ayuda!", tono: "bien", voz: "¡Buenas noticias! Le aprobaron " + formatoPesos(d.valor_aprobado) + ". Vaya al punto de entrega y muestre este número: " + d.numero_entrega + ". Vaya antes del " + formatoFecha(d.vence) + ".",
        mas: [el("p", { className: "plata num" }, formatoPesos(d.valor_aprobado)), el("div", { className: "muestre" }, [el("span", {}, "📍 Vaya al punto y muestre este número"), el("b", { id: "numero-entrega" }, String(d.numero_entrega))]), el("p", { className: "centro" }, "Antes del " + formatoFecha(d.vence) + "."), camino(2)] });
    } else if (prep.alerta) {
      p({ i: "✋", t: "¡Alto! Falta plata", tono: "mal", voz: "¡Alto! Falta plata. Le aprobaron " + formatoPesos(d.valor_aprobado) + ", pero le van a dar " + formatoPesos(prep.valor) + ". No reciba todavía. Pida que lo corrijan.",
        d: "No reciba todavía. Pida que lo corrijan.", mas: [billetes(d.valor_aprobado, d.valor_aprobado, "Le aprobaron"), billetes(prep.valor, d.valor_aprobado, "Le van a dar")],
        abajo: [enlace("Ver mi código de todas formas", () => p({ i: "🔢", t: "Su código", d: "Si lo muestra, acepta " + formatoPesos(prep.valor) + ".", mas: [cifra], atras: otraVez }))] });
    } else {
      p({ i: "🤲", t: "Cuente la plata", tono: "bien", d: "Si está completa, muestre esta pantalla.", voz: "Le van a dar " + formatoPesos(prep.valor) + ". Cuente la plata primero. Si está completa, muestre esta pantalla.",
        mas: [el("p", { className: "plata num" }, formatoPesos(prep.valor)), cifra] });
    }
  }

  /* ---------- ¿le llegó? ---------- */
  function llego(d) {
    const r = { canal: "boton", recibio: null, valor_recibido: null, le_cobraron: false, valor_cobrado: null }, total = d.valor_reportado;
    const ir = (f) => () => { contando = true; return f(); };
    ver({ i: "💵", t: "¿Le llegó la plata?", d: "Nos dijeron que le entregaron " + formatoPesos(total) + ".", col: 1, voz: "Nos dijeron que le entregaron " + formatoPesos(total) + ". ¿Le llegó la plata?", ops: [
      { i: "👍", t: "Sí, completa", c: "si", f: ir(() => { r.recibio = "si"; cobro(); }) },
      { i: "🤏", t: "Solo una parte", c: "sol", f: ir(() => { r.recibio = "parcial"; parte(); }) },
      { i: "👎", t: "No me llegó", c: "no", f: ir(() => { r.recibio = "no"; r.valor_recibido = 0; cobro(); }) }] });
    function parte() {
      ver({ t: "¿Cuánto le llegó?", atras: otraVez, col: 1, ops: [[3, "Casi toda", 0.75], [2, "La mitad", 0.5], [1, "Poquita", 0.25]].map((x) => (
        { i: el("span", { className: "cuatro" }, [0, 1, 2, 3].map((n) => el("i", { className: n < x[0] ? "" : "falta" }, "💵"))), t: x[1] + ": " + formatoPesos(Math.round(total * x[2])), f: () => { r.valor_recibido = Math.round(total * x[2]); cobro(); } })),
      abajo: [enlace("🔢 Otro valor", () => otro("¿Cuánto le llegó?", parte, total, (v) => { r.valor_recibido = v; cobro(); }))] });
    }
    function cobro() {
      ver({ i: "🚫", t: "¿Alguien le pidió plata por dársela?", d: "La ayuda es gratis.", atras: otraVez, ops: [
        { i: "👌", t: "No, nadie", c: "si", f: () => { r.le_cobraron = false; r.valor_cobrado = null; revisar(); } },
        { i: "💸", t: "Sí, me cobraron", c: "no", f: () => { r.le_cobraron = true; cuanto(); } }] });
    }
    function cuanto() {
      ver({ i: "💸", t: "¿Cuánto le cobraron?", atras: cobro, col: 1, ops: [20000, 50000, 100000].map((v) => ({ i: "💵", t: formatoPesos(v), f: () => { r.valor_cobrado = v; revisar(); } })),
        abajo: [enlace("🔢 Otro valor", () => otro("¿Cuánto le cobraron?", cuanto, null, (v) => { r.valor_cobrado = v; revisar(); }))] });
    }
    function otro(t, atras, maximo, listo) {
      const c = cifras({ n: 9, teclado: true, pesos: true, etiqueta: t, listo: (x) => {
        const v = Number(x);
        if (!v || (maximo && v >= maximo)) { malo(v ? "Debe ser menos de " + formatoPesos(maximo) + "." : "Marque cuánto fue."); c.vaciar(); return; }
        listo(v);
      } });
      ver({ t, atras, sinFoco: true, mas: [c] });
    }
    function revisar() {
      const recibido = r.recibio === "si" ? total : r.valor_recibido;
      ver({ t: "¿Está bien así?", voz: (recibido ? "Le llegaron " + formatoPesos(recibido) : "No le llegó nada") + ". " + (r.le_cobraron ? "Le cobraron " + formatoPesos(r.valor_cobrado) : "Nadie le cobró") + ". ¿Está bien así?",
        mas: [billetes(recibido, total, "Le llegó"), el("p", { className: "resumen" }, r.le_cobraron ? "💸 Le cobraron " + formatoPesos(r.valor_cobrado) : "👌 Nadie le cobró")],
        ops: [{ i: "👍", t: "Sí", c: "si", f: async () => { try { await API.enviarTestimonio(codigo, r); } catch (e) { malo(e.mensaje); return; } await otraVez(); } }, { i: "✏️", t: "Corregir", f: otraVez }] });
    }
  }

  /* ---------- reclamo ---------- */
  function reclamo(c, p) {
    const dice = c.valor_confirmado === null ? c.valor_reportado : c.valor_confirmado;
    const dos = [billetes(c.valor_reportado, c.valor_reportado, "Ellos dicen"), billetes(dice, c.valor_reportado, "Usted dice")];
    if (c.estado === "resuelto") {
      const fin = c.decision === "acuerdo" ? "Quedaron de acuerdo." : c.decision === "entrega_comprobada" ? "Una persona de afuera revisó. La entrega quedó comprobada." : "Una persona de afuera revisó. La entrega no quedó comprobada.";
      p({ i: "🤝", t: "Su reclamo terminó", d: fin + (c.motivo_decision ? " Explicó: " + c.motivo_decision : ""), tono: "bien", mas: dos });
    } else if (c.estado === "respondido") {
      const decidir = (si) => async () => { try { await API.responderCasoComerciante(codigo, si); } catch (e) { malo(e.mensaje); return; } await otraVez(); };
      p({ i: "💬", t: "Le respondieron", d: "Dicen: " + c.respuesta + " ¿Está de acuerdo?", mas: dos, ops: [{ i: "👍", t: "Sí", c: "si", voz: "Sí, estoy de acuerdo.", f: decidir(true) }, { i: "👎", t: "No", c: "no", voz: "No. Que lo revise otra persona.", f: decidir(false) }] });
    } else if (c.estado === "escalado") {
      p({ i: "⚖️", t: "Otra persona lo va a decidir", d: "No trabaja con quienes entregan la ayuda. Le avisamos aquí.", mas: dos });
    } else {
      p({ i: "📣", t: "Recibimos su reclamo", d: (c.quien_prueba === "entidad" ? "Ellos deben probar que le entregaron. " : "Vamos a revisar las pruebas. ") + "Le responden antes del " + formatoFecha(c.fecha_limite) + ". Reclamar no le quita la ayuda.", mas: dos });
    }
  }

  bSalir.addEventListener("click", () => { guardado.quitar(K_CODIGO); inicio(); });
  window.addEventListener("pagehide", callar);
  const previo = guardado.leer(K_CODIGO);
  if (typeof previo === "string") abrir(previo); else inicio();
})();
