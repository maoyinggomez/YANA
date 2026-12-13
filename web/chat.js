/* YANA: el comerciante conversa. Una pregunta a la vez. */
(function () {
  "use strict";
  const { el, limpiar, formatoPesos, formatoFecha, etiquetaCiudad, nuevaClaveIdempotencia, aviso } = window.TC;
  const API = window.API;
  const { cifras, smsPrueba, quitarSms, rostro } = window.INGRESO;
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
  const bot = (t) => poner(el("p", { className: "glo" }, t));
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
  let fallos = 0;
  function fallo(mensaje) {
    fallos += 1;
    bot(mensaje);
    if (fallos >= 2) bot("Si prefiere, una persona le ayuda en el punto de atención. Es gratis.");
  }
  function entrada(o) {
    const campo = el("input", { type: "text", "aria-label": o.etiqueta, placeholder: o.ejemplo || "", autocomplete: "off", inputmode: o.numeros ? "numeric" : null, maxlength: "60" });
    const f = el("form", { className: "entrada", noValidate: true }, [campo, el("button", { type: "submit", className: "b b-si" }, "Enviar")]);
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
    quitarSms();
    limpiar(hilo);
    cambiar.classList.add("oculto");
    sub.textContent = "Asistente del apoyo";
    bot("Hola. Le ayudo con su apoyo, paso a paso.");
    bot("Si es su primera vez, cree su cuenta. Ahí mismo pide el apoyo.");
    const b = guardado.leer(K_BORRADOR);
    const sigue = b && b.datos && Object.keys(b.datos).length > 0;
    acciones(opciones([
      rostro.guardado("comerciante") ? boton("Entrar con la cara o la huella", conRostro, "b-si") : null,
      boton(sigue ? "Seguir creando mi cuenta" : "Crear mi cuenta", () => registro(b), rostro.guardado("comerciante") ? "" : "b-si"),
      boton("Ya tengo cuenta", entrarCuenta)
    ].filter(Boolean), true));
  }

  /* ---------- entrar: celular, clave y código ---------- */
  const CEL = { etiqueta: "Su celular", ejemplo: "FIC-3000001", limpiar: (v) => v.trim().toUpperCase(),
    revisar: (v) => (/^FIC-\d{7}$/.test(v) ? "" : "Debe ser como FIC-3000001.") };
  const volver = () => boton("Volver", inicio, "b-texto");
  async function conRostro() {
    try { abrirApoyo((await rostro.entrar("comerciante")).token); } catch (e) { bot(e.mensaje); }
  }
  function entrarCuenta() {
    cambiar.classList.remove("oculto");
    sub.textContent = "Entrar · Paso 1 de 2";
    yo("Ya tengo cuenta");
    bot("¿Con qué celular se registró?");
    acciones(entrada(Object.assign({ listo: (v) => { yo(v); pedirClave(v); } }, CEL)),
      el("div", { className: "fila" }, [boton("No tengo cuenta, crearla", () => registro(guardado.leer(K_BORRADOR)), "b-texto"), boton("No tengo celular, tengo un código", pedirCodigo, "b-texto"), volver()]));
  }
  function pedirClave(tel) {
    bot("Escriba su clave de 4 números.");
    const c = cifras({ n: 4, secreto: true, etiqueta: "Clave de 4 números", listo: async (v) => {
      let r;
      try { r = await API.ingresar(tel, v); } catch (e) { fallo(e.mensaje); c.vaciar(); return; }
      yo("••••");
      pedirSms(r, async (reto, cod) => entro((await API.verificarIngreso(reto, cod)).token));
    } });
    acciones(c, el("div", { className: "fila" }, [boton("Olvidé mi clave", () => olvido(tel), "b-texto"), boton("Cambiar el celular", entrarCuenta, "b-texto"), volver()]));
  }
  /* Paso 2: el mismo para entrar, registrarse y cambiar la clave */
  function pedirSms(r, verificar) {
    sub.textContent = "Confirme que es usted";
    bot("Le enviamos un código de 6 números a su celular. Escríbalo aquí.");
    let reto = r.reto;
    const c = cifras({ n: 6, etiqueta: "Código de 6 números", listo: async (v) => {
      try { await verificar(reto, v); quitarSms(); } catch (e) {
        fallo(e.mensaje); c.vaciar();
        if (e.codigo === "cuenta_existe") acciones(opciones([boton("Entrar a mi cuenta", entrarCuenta, "b-si")], true));
        else if (e.estado === 410 || e.estado === 429) acciones(opciones([boton("Volver al inicio", inicio)], true));
      }
    } });
    const otro = boton("Pedir otro código", async () => {
      try { r = await API.reenviarCodigo(reto); reto = r.reto; smsPrueba(r.sms_prueba, c.llenar); c.vaciar(); esperar(); } catch (e) { fallo(e.mensaje); }
    }, "b-texto");
    function esperar() {
      let s = 30;
      const pinta = () => { otro.disabled = s > 0; otro.textContent = s > 0 ? "Pedir otro código en " + s + " s" : "Pedir otro código"; };
      setTimeout(pinta); // después de que el botón termine su propio toque
      const t = setInterval(() => { s -= 1; pinta(); if (s <= 0 || !otro.isConnected) clearInterval(t); }, 1000);
    }
    acciones(c, el("div", { className: "fila" }, [otro, volver()]));
    esperar();
    smsPrueba(r.sms_prueba, c.llenar);
  }
  function crearClave(listo) {
    bot("Cree una clave de 4 números. Con ella entra la próxima vez.");
    const una = cifras({ n: 4, secreto: true, nueva: true, etiqueta: "Clave nueva", listo: (v) => {
      const d = new Set([1, 2, 3].map((i) => v[i] - v[i - 1]));
      if (d.size === 1 && [0, 1, -1].includes([...d][0])) { fallo("Esa clave es fácil de adivinar. Elija otra."); una.vaciar(); return; }
      yo("••••");
      bot("Escríbala otra vez.");
      const dos = cifras({ n: 4, secreto: true, nueva: true, etiqueta: "Repita la clave", listo: (w) => {
        if (w !== v) { fallo("Las claves no son iguales. Empecemos de nuevo."); crearClave(listo); return null; }
        yo("••••");
        return listo(v);
      } });
      acciones(dos, volver());
    } });
    acciones(una, volver());
  }
  function olvido(tel) {
    yo("Olvidé mi clave");
    bot("No se preocupe. Escriba el documento con el que se registró.");
    acciones(entrada({ etiqueta: "Documento", ejemplo: "FIC-000123", limpiar: (v) => v.trim().toUpperCase(),
      revisar: (v) => (/^FIC-\d{6}$/.test(v) ? "" : "Debe ser como FIC-000123."),
      listo: (v) => { yo(v); crearClave(async (clave) => {
        try { pedirSms(await API.olvideClave(tel, v), async (reto, cod) => entro((await API.claveNueva(reto, cod, clave)).token)); } catch (e) { fallo(e.mensaje); olvido(tel); }
      }); } }), volver());
  }
  async function entro(token) {
    if (!(await rostro.ofrecer("comerciante"))) { abrirApoyo(token); return; }
    limpiar(hilo);
    sub.textContent = "Su cuenta";
    bot("¡Listo! Ya entró.");
    bot("¿Quiere entrar la próxima vez con la cara o la huella?");
    tarjeta([el("p", {}, [el("b", {}, "Su cara no sale de este equipo."), " YANA no la recibe ni la guarda."])]);
    acciones(opciones([
      boton("Sí, activar", async () => {
        try { await rostro.activar("comerciante", token); aviso("Activado. La próxima vez entra con la cara o la huella."); } catch (e) { aviso(e.mensaje, true); }
        abrirApoyo(token);
      }, "b-si"),
      boton("Ahora no", () => { rostro.ahoraNo("comerciante"); abrirApoyo(token); })], true));
  }

  function pedirCodigo() {
    yo("Tengo un código");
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
    bot("Vamos a crear su cuenta y pedir su apoyo. Toma unos dos minutos.");
    bot("Son 9 preguntas cortas. Al final crea su clave.");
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
      acciones(opciones([boton("Todo está bien", asegurar, "b-si")], true), atras);
    }
    function asegurar() {
      yo("Todo está bien");
      sub.textContent = "Último paso: su clave";
      crearClave(async (clave) => {
        try { pedirSms(await API.codigoRegistro(b.datos.telefono), (reto, cod) => enviar(clave, reto, cod)); } catch (e) { fallo(e.mensaje); }
      });
    }
    async function enviar(clave, reto, cod) {
      const r = await API.crearSolicitud(Object.assign({}, b.datos, { autoriza: true, clave_idempotencia: b.clave, clave, reto, codigo_sms: cod }));
      guardado.quitar(K_BORRADOR);
      if (r.token) await entro(r.token); else { inicio(); bot(r.mensaje + " Entre con su celular y su clave."); }
    }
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
      if (e.estado === 404 || e.estado === 401) { guardado.quitar(K_CODIGO); inicio(); bot(e.mensaje); return; }
      sub.textContent = "Sin conexión. Reintentando…";
      if (!huella) { limpiar(hilo); bot(e.mensaje); }
      return;
    }
    if (pedido !== codigo) return;
    sub.textContent = codigo.includes(".") ? "Su cuenta" : "Código " + codigo;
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
    acciones(opciones([
      reclamo ? null : tomar("Sí, completo", () => { r.recibio = "si"; return enviar(); }),
      tomar("Solo una parte", () => { r.recibio = "parcial"; cuanto("¿Cuánto recibió?", [["La mitad: " + formatoPesos(total / 2), total / 2]], (v) => { r.valor_recibido = v; cobro(); }, total); }),
      tomar("No me llegó", () => { r.recibio = "no"; r.valor_recibido = 0; cobro(); }),
      tomar("Me cobraron", () => { r.le_cobraron = true; r.recibio = "si"; cuantoCobro(); })
    ]), reclamo ? boton("Volver", otraVez, "b-texto") : null);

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
      bot("Entendí esto. ¿Es correcto?");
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
  const previo = guardado.leer(K_CODIGO);
  if (typeof previo === "string") abrirApoyo(previo);
  else if (new URLSearchParams(location.search).get("registro") === "1") { guardado.quitar(K_CODIGO); registro(guardado.leer(K_BORRADOR)); }
  else { guardado.quitar(K_CODIGO); inicio(); }
})();
