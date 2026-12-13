/* YANA: cuenta del comerciante con verificación facial.
   El rostro se procesa en este aparato: al servidor solo llegan 128 números, nunca la foto. */
(function () {
  "use strict";
  const { el, limpiar, aviso } = window.TC;
  const API = window.API;
  const raiz = document.getElementById("cuenta");
  const K_SESION = "yana_cuenta";
  const MODELOS = "./vendor/face/model";

  const parametros = new URLSearchParams(location.search);
  const volver = parametros.get("volver") === "registro" ? "./registro.html" : "";
  let modo = parametros.get("modo") === "entrar" ? "entrar" : "crear", rostro = null, camara = null, libreria = null, demo = false;
  let leerCelular = () => "";

  const sesion = {
    leer() { try { return sessionStorage.getItem(K_SESION); } catch (_) { return null; } },
    poner(t) { try { sessionStorage.setItem(K_SESION, t); } catch (_) {} },
    quitar() { try { sessionStorage.removeItem(K_SESION); } catch (_) {} }
  };

  /* La librería pesa varios MB: solo se baja cuando la persona abre la cámara. */
  function cargarLibreria() {
    if (!libreria) {
      libreria = new Promise((si, no) => {
        const s = el("script", { src: "./vendor/face/face-api.js" });
        s.onload = si; s.onerror = no;
        document.head.appendChild(s);
      }).then(() => Promise.all([
        window.faceapi.nets.tinyFaceDetector.loadFromUri(MODELOS),
        window.faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODELOS),
        window.faceapi.nets.faceRecognitionNet.loadFromUri(MODELOS)
      ])).catch((e) => { libreria = null; throw e; });
    }
    return libreria;
  }

  function apagar() {
    if (camara) camara.getTracks().forEach((t) => t.stop());
    camara = null;
  }
  window.addEventListener("pagehide", apagar);

  function pasoRostro(paraRecuperar) {
    const video = el("video", { playsinline: "", "aria-label": "Imagen de su cámara", className: "oculto", style: "width:100%;max-width:360px;border-radius:12px;transform:scaleX(-1)" });
    video.muted = true;
    const estado = el("p", { className: "nota", role: "status" }, demo ? "Demostración: no usamos caras reales." : "Póngase de frente, con buena luz y sin gafas oscuras.");
    const ACTIVAR = "Activar verificación facial";
    const boton = el("button", { type: "button", className: "b", onclick: tocar }, ACTIVAR);
    /* Demostración: nunca se captura una cara real. El servidor da un rostro inventado para el celular de prueba. */
    const prueba = el("button", { type: "button", className: "b", onclick: async () => {
      const tel = leerCelular();
      if (!/^300000\d{4}$/.test(tel)) { aviso("Primero escriba un celular de prueba: 300 000 ####.", true); return; }
      try { rostro = (await API.rostroPrueba(tel)).rostro; estado.textContent = "✓ Rostro de prueba listo."; }
      catch (e) { aviso(e.mensaje, true); }
    } }, "Usar rostro de prueba");

    async function tocar() {
      boton.disabled = true;
      try {
        if (!camara) {
          rostro = null;
          estado.textContent = "Preparando la cámara. Puede tardar un poco.";
          await cargarLibreria();
          camara = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
          if (!video.isConnected) { apagar(); return; }
          video.srcObject = camara; video.classList.remove("oculto"); await video.play();
          boton.textContent = "Verificar mi rostro";
          estado.textContent = "Mire a la cámara y toque el botón.";
        } else {
          estado.textContent = "Revisando su rostro…";
          const caras = await window.faceapi.detectAllFaces(video, new window.faceapi.TinyFaceDetectorOptions())
            .withFaceLandmarks(true).withFaceDescriptors();
          if (caras.length !== 1) {
            estado.textContent = caras.length ? "Hay varias caras. Debe salir solo usted." : "No vemos su cara. Acérquese e intente otra vez.";
          } else {
            rostro = Array.from(caras[0].descriptor);
            apagar(); video.classList.add("oculto");
            boton.textContent = "Volver a capturar";
            estado.textContent = "✓ Rostro capturado.";
          }
        }
      } catch (_) {
        apagar(); video.classList.add("oculto");
        boton.textContent = ACTIVAR;
        estado.textContent = "No pudimos usar la cámara. Revise el permiso e intente.";
      } finally { boton.disabled = false; }
    }
    return el("fieldset", { className: "campo rostro-paso" }, [el("legend", {}, paraRecuperar ? "Verifique que es usted" : "Verificación facial (opcional)"),
      el("p", { className: "suave chico" }, paraRecuperar ? "Mire a la cámara. Lo comparamos con el rostro que guardó." : "Si no la usa, entra con su celular y su contraseña."),
      estado, video, demo ? prueba : boton]);
  }

  function campo(id, texto, extra) {
    const entrada = el("input", Object.assign({ id: id, name: id }, extra));
    return { entrada: entrada, nodo: el("div", { className: "campo" }, [el("label", { for: id }, texto), entrada]) };
  }
  /* Casilla con enlaces dentro del texto (abren aparte para no perder lo escrito). */
  function casilla(partes) {
    const entrada = el("input", { type: "checkbox" });
    const texto = (Array.isArray(partes) ? partes : [partes]).map((x) => typeof x === "string" ? x
      : el("a", { className: "enlace-info", href: x[1], target: "_blank", rel: "noopener" }, x[0]));
    return { entrada: entrada, nodo: el("label", { className: "acepto" }, [entrada, el("span", {}, texto)]) };
  }

  /* Olvidó la contraseña: celular + su rostro → contraseña nueva. Solo si guardó su rostro. */
  function recuperar() {
    apagar(); rostro = null;
    const celular = campo("telefono", "Celular", { type: "tel", autocomplete: "tel-national", maxlength: "20" });
    const clave = campo("clave", "Contraseña nueva (mínimo 8 letras o números)", { type: "password", autocomplete: "new-password", maxlength: "100" });
    leerCelular = () => celular.entrada.value.replace(/\D/g, "").replace(/^57(?=3\d{9}$)/, "");
    const enviar = el("button", { type: "submit", className: "b b-si" }, "Cambiar contraseña");
    const f = el("form", { noValidate: true }, [celular.nodo, pasoRostro(true), clave.nodo,
      el("div", { className: "fila botones" }, [
        el("button", { type: "button", className: "b b-texto", onclick: () => { modo = "entrar"; formulario(); } }, "Volver"), enviar])]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const tel = leerCelular();
      const falla = !/^3\d{9}$/.test(tel) ? "El celular tiene 10 dígitos y empieza por 3."
        : !rostro ? "Primero verifique su rostro." : clave.entrada.value.length < 8 ? "La contraseña nueva necesita al menos 8 caracteres." : "";
      if (falla) { aviso(falla, true); return; }
      enviar.disabled = true;
      try {
        const r = await API.recuperarCuenta({ telefono: tel, rostro: rostro, clave_nueva: clave.entrada.value });
        sesion.poner(r.token); try { sessionStorage.setItem("yana_cuenta_datos", JSON.stringify({ nombre: r.nombre, telefono: tel })); } catch (_) {} aviso("Listo. Cambiamos su contraseña.");
        if (volver) { location.href = volver; return; }
        dentro(r.nombre);
      } catch (e) { aviso(e.mensaje, true); enviar.disabled = false; }
    });
    pintar("Recuperar mi contraseña", [
      el("p", { className: "suave" }, "Con su rostro, si lo guardó al crear la cuenta. Si no lo guardó, le ayudamos por WhatsApp."), f]);
  }

  function formulario() {
    if (modo === "recuperar") { recuperar(); return; }
    apagar(); rostro = null;
    const crear = modo === "crear";
    const nombre = campo("nombre", "Nombre y apellidos", { autocomplete: "name", maxlength: "80" });
    const celular = campo("telefono", "Celular", { type: "tel", autocomplete: "tel-national", maxlength: "20" });
    const clave = campo("clave", "Contraseña (mínimo 8 letras o números)", { type: "password", autocomplete: crear ? "new-password" : "current-password", maxlength: "100" });
    const datos = casilla(["Acepto los ", ["Términos de uso", "./terminos.html"], " y autorizo el tratamiento de mis datos según la ", ["Política de datos", "./privacidad.html"], " (Ley 1581 de 2012)."]);
    const cara = casilla(["Si uso mi rostro, autorizo usarlo solo para entrar. Es un dato sensible y puedo borrarlo. ", ["Más información", "./privacidad.html#sensibles"]]);
    leerCelular = () => celular.entrada.value.replace(/\D/g, "").replace(/^57(?=3\d{9}$)/, "");
    const enviar = el("button", { type: "submit", className: "b b-si" }, crear ? "Crear cuenta" : "Entrar");
    const f = el("form", { noValidate: true }, [
      crear ? nombre.nodo : null, celular.nodo, clave.nodo,
      crear ? datos.nodo : null, crear ? cara.nodo : null,
      pasoRostro(),
      el("div", { className: "fila botones" }, [
        el("button", { type: "button", className: "b b-texto", onclick: () => { modo = crear ? "entrar" : "crear"; formulario(); } },
          crear ? "Ya tengo cuenta" : "Quiero crear una cuenta"),
        enviar]),
      crear ? null : el("p", { className: "olvido" }, el("button", { type: "button", className: "enlace-info boton-enlace", onclick: () => { modo = "recuperar"; formulario(); } }, "¿Olvidó su contraseña? Recupérela con su rostro")),
      crear ? null : el("p", { className: "acceso-funcionarios chico" }, ["¿Trabaja en la alcaldía? ", el("a", { className: "enlace-info", href: "./panel.html" }, "Entrada para funcionarios")])]);

    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const tel = celular.entrada.value.replace(/\D/g, "").replace(/^57(?=3\d{9}$)/, "");
      const falla = crear && nombre.entrada.value.trim().length < 2 ? "Escriba su nombre."
        : !/^3\d{9}$/.test(tel) ? "El celular tiene 10 dígitos y empieza por 3."
          : clave.entrada.value.length < 8 ? "La contraseña necesita al menos 8 caracteres."
            : crear && !datos.entrada.checked ? "Marque la autorización de sus datos."
              : "";
      if (falla) { aviso(falla, true); return; }
      enviar.disabled = true;
      // Sin la autorización del rostro, la cuenta se crea solo con celular y contraseña.
      const usarRostro = rostro && (!crear || cara.entrada.checked);
      const envio = { telefono: tel, clave: clave.entrada.value, rostro: usarRostro ? rostro : null };
      try {
        const r = crear
          ? await API.crearCuenta(Object.assign(envio, { nombre: nombre.entrada.value.trim(), autoriza: true, autoriza_rostro: !!usarRostro }))
          : await API.entrarCuenta(envio);
        sesion.poner(r.token); try { sessionStorage.setItem("yana_cuenta_datos", JSON.stringify({ nombre: r.nombre, telefono: tel })); } catch (_) {} 
        if (volver) { aviso("Listo. Ahora pida su apoyo."); location.href = volver; return; }
        dentro(r.nombre);
      } catch (e) { aviso(e.mensaje, true); enviar.disabled = false; }
    });

    pintar(crear ? "Crear cuenta" : "Entrar a mi cuenta", [
      el("p", { className: "suave" }, "Con su celular y una contraseña. El rostro es opcional."),
      el("p", { className: "nota" }, "La cuenta se necesita para pedir el apoyo: así solo usted ve y sigue su solicitud. Para consultar con su código no hace falta."), f]);
  }

  function dentro(nombre) {
    apagar();
    pintar("Hola, " + nombre, [
      el("p", {}, "Entró a su cuenta."),
      misSolicitudes(),
      el("div", { className: "fila botones" }, [
        el("a", { className: "b b-si", href: "./chat.html?pedir=1" }, "Pedir apoyo")]),
      el("div", { className: "fila botones" }, [
        el("button", { type: "button", className: "b b-texto", onclick: () => { sesion.quitar(); modo = "entrar"; formulario(); } }, "Cerrar sesión"),
        el("button", { type: "button", className: "b b-texto", onclick: borrar }, "Borrar mi cuenta y mi rostro")])]);
  }

  /* Sus solicitudes y cómo van, sin tener que recordar el código. */
  function misSolicitudes() {
    const lista = el("div", { className: "mis-solicitudes", "aria-live": "polite" });
    const boton = el("button", { type: "button", className: "b b-grande", "aria-expanded": "false" }, "📋 Mis solicitudes y cómo van");
    boton.addEventListener("click", async () => {
      if (boton.getAttribute("aria-expanded") === "true") { boton.setAttribute("aria-expanded", "false"); limpiar(lista); return; }
      boton.setAttribute("aria-expanded", "true");
      lista.textContent = "Buscando sus solicitudes…";
      try {
        const filas = await API.misSolicitudes(sesion.leer());
        limpiar(lista);
        if (!filas.length) { lista.appendChild(el("p", { className: "suave" }, "Todavía no tiene solicitudes en esta cuenta.")); return; }
        filas.forEach((s) => {
          const t = window.TC.textoSolicitud(s);
          lista.appendChild(el("article", { className: "solicitud-item" }, [
            el("p", { className: "sol-estado sol-" + s.estado }, t.estado),
            el("h3", {}, t.apoyo),
            el("p", { className: "suave chico" }, t.ciudad + " · pedida el " + t.fecha),
            el("p", { className: "chico" }, ["Código: ", el("b", {}, s.codigo)]),
            el("a", { className: "b b-si", href: "./chat.html#" + s.codigo }, "Ver cómo va")]));
        });
      } catch (e) { lista.textContent = e.mensaje || "No pudimos traer sus solicitudes."; }
    });
    return el("section", { className: "mis-sol-caja", "aria-label": "Mis solicitudes" }, [boton, lista]);
  }

  async function borrar(ev) {
    const boton = ev.currentTarget;
    if (boton.dataset.seguro !== "si") { boton.dataset.seguro = "si"; boton.textContent = "Toque otra vez para borrar"; return; }
    try {
      await API.borrarCuenta(sesion.leer());
      sesion.quitar(); modo = "crear"; formulario();
      aviso("Borramos su cuenta y su rostro.");
    } catch (e) { aviso(e.mensaje, true); }
  }

  function pintar(titulo, nodos) {
    limpiar(raiz);
    const h = el("h1", { tabindex: "-1" }, titulo);
    [h].concat(nodos).forEach((n) => raiz.appendChild(n));
  }

  /* ¿Es la demostración? Si el servidor da rostro de prueba para un celular ficticio, sí. */
  async function arrancar() {
    try { await API.rostroPrueba("3000000000"); demo = true; } catch (_) { demo = false; }
    if (sesion.leer()) API.miCuenta(sesion.leer()).then((c) => { if (volver) location.href = volver; else dentro(c.nombre); }).catch(() => { sesion.quitar(); formulario(); });
    else formulario();
  }
  arrancar();
})();
