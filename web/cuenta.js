/* YANA: cuenta del comerciante con verificación facial.
   El rostro se procesa en este aparato: al servidor solo llegan 128 números, nunca la foto. */
(function () {
  "use strict";
  const { el, limpiar, aviso } = window.TC;
  const API = window.API;
  const raiz = document.getElementById("cuenta");
  const K_SESION = "yana_cuenta";
  const MODELOS = "./vendor/face/model";

  let modo = "crear", rostro = null, camara = null, libreria = null;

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

  function pasoRostro() {
    const video = el("video", { playsinline: "", "aria-label": "Imagen de su cámara", className: "oculto", style: "width:100%;max-width:360px;border-radius:12px;transform:scaleX(-1)" });
    video.muted = true;
    const estado = el("p", { className: "nota", role: "status" }, "Póngase de frente, con buena luz y sin gafas oscuras.");
    const boton = el("button", { type: "button", className: "b", onclick: tocar }, "Abrir la cámara");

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
            boton.textContent = "Repetir";
            estado.textContent = "✓ Rostro capturado. La foto no se guarda.";
          }
        }
      } catch (_) {
        apagar(); video.classList.add("oculto");
        boton.textContent = "Abrir la cámara";
        estado.textContent = "No pudimos usar la cámara. Revise el permiso e intente.";
      } finally { boton.disabled = false; }
    }
    return el("fieldset", { className: "campo" }, [el("legend", {}, "Verificación facial"), estado, video, boton]);
  }

  function campo(id, texto, extra) {
    const entrada = el("input", Object.assign({ id: id, name: id }, extra));
    return { entrada: entrada, nodo: el("div", { className: "campo" }, [el("label", { for: id }, texto), entrada]) };
  }
  function casilla(texto) {
    const entrada = el("input", { type: "checkbox" });
    return { entrada: entrada, nodo: el("label", { className: "acepto" }, [entrada, el("span", {}, texto)]) };
  }

  function formulario() {
    apagar(); rostro = null;
    const crear = modo === "crear";
    const nombre = campo("nombre", "Nombre y apellidos", { autocomplete: "name", maxlength: "80" });
    const celular = campo("telefono", "Celular", { type: "tel", autocomplete: "tel-national", maxlength: "20" });
    const clave = campo("clave", "Contraseña (mínimo 8 letras o números)", { type: "password", autocomplete: crear ? "new-password" : "current-password", maxlength: "100" });
    const datos = casilla("Autorizo el tratamiento de mis datos para mi cuenta (Ley 1581).");
    const cara = casilla("Autorizo usar mi rostro, un dato sensible, solo para entrar. Puedo borrarlo.");
    const enviar = el("button", { type: "submit", className: "b b-si" }, crear ? "Crear cuenta" : "Entrar");
    const f = el("form", { noValidate: true }, [
      crear ? nombre.nodo : null, celular.nodo, clave.nodo,
      crear ? datos.nodo : null, crear ? cara.nodo : null,
      pasoRostro(),
      el("div", { className: "fila botones" }, [
        el("button", { type: "button", className: "b b-texto", onclick: () => { modo = crear ? "entrar" : "crear"; formulario(); } },
          crear ? "Ya tengo cuenta" : "Quiero crear una cuenta"),
        enviar])]);

    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const tel = celular.entrada.value.replace(/\D/g, "").replace(/^57(?=3\d{9}$)/, "");
      const falla = crear && nombre.entrada.value.trim().length < 2 ? "Escriba su nombre."
        : !/^3\d{9}$/.test(tel) ? "El celular tiene 10 dígitos y empieza por 3."
          : clave.entrada.value.length < 8 ? "La contraseña necesita al menos 8 caracteres."
            : crear && !(datos.entrada.checked && cara.entrada.checked) ? "Marque las dos autorizaciones."
              : !rostro ? "Falta verificar su rostro." : "";
      if (falla) { aviso(falla, true); return; }
      enviar.disabled = true;
      const envio = { telefono: tel, clave: clave.entrada.value, rostro: rostro };
      try {
        const r = crear
          ? await API.crearCuenta(Object.assign(envio, { nombre: nombre.entrada.value.trim(), autoriza: true, autoriza_rostro: true }))
          : await API.entrarCuenta(envio);
        sesion.poner(r.token);
        dentro(r.nombre);
      } catch (e) { aviso(e.mensaje, true); enviar.disabled = false; }
    });

    pintar(crear ? "Crear cuenta" : "Entrar a mi cuenta", [
      el("p", { className: "suave" }, "Con su celular, una contraseña y su rostro."),
      el("p", { className: "nota" }, "La cuenta es opcional. Puede pedir el apoyo sin ella."), f]);
  }

  function dentro(nombre) {
    apagar();
    pintar("Hola, " + nombre, [
      el("p", {}, "Entró a su cuenta."),
      el("div", { className: "fila botones" }, [
        el("a", { className: "b b-si", href: "./registro.html" }, "Pedir apoyo"),
        el("a", { className: "b", href: "./chat.html" }, "Ver mi apoyo")]),
      el("div", { className: "fila botones" }, [
        el("button", { type: "button", className: "b b-texto", onclick: () => { sesion.quitar(); modo = "entrar"; formulario(); } }, "Cerrar sesión"),
        el("button", { type: "button", className: "b b-texto", onclick: borrar }, "Borrar mi cuenta y mi rostro")])]);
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

  if (sesion.leer()) API.miCuenta(sesion.leer()).then((c) => dentro(c.nombre)).catch(() => { sesion.quitar(); formulario(); });
  else formulario();
})();
