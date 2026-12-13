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

  function pasoRostro() {
    const video = el("video", { playsinline: "", "aria-label": "Imagen de su cámara", className: "oculto", style: "width:100%;max-width:360px;border-radius:12px;transform:scaleX(-1)" });
    video.muted = true;
    const estado = el("p", { className: "nota", role: "status" }, demo ? "Sin rostro por ahora." : "Póngase de frente, con buena luz y sin gafas oscuras.");
    const boton = el("button", { type: "button", className: "b", onclick: tocar }, "Usar mi cámara");
    const peso = el("p", { className: "suave chico" }, "La cámara descarga unos 8 MB la primera vez. Mejor con wifi.");
    /* Demostración: nunca se captura una cara real. El servidor da un rostro inventado para el celular de prueba. */
    const prueba = el("button", { type: "button", className: "b", onclick: async () => {
      const tel = leerCelular();
      if (!/^300000\d{4}$/.test(tel)) { aviso("Primero escriba un celular de prueba: 300 000 ####.", true); return; }
      try { rostro = (await API.rostroPrueba(tel)).rostro; estado.textContent = "✓ Rostro de prueba listo. No se usó la cámara."; }
      catch (e) { aviso(e.mensaje, true); }
    } }, "Usar rostro de prueba");
    const quitar = el("button", { type: "button", className: "b b-texto", onclick: () => {
      apagar(); video.classList.add("oculto"); rostro = null; boton.textContent = "Usar mi cámara";
      estado.textContent = "Sin rostro. Entrará con celular y contraseña.";
    } }, "Seguir sin rostro");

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
        boton.textContent = "Usar mi cámara";
        estado.textContent = "No pudimos usar la cámara. Revise el permiso e intente.";
      } finally { boton.disabled = false; }
    }
    return el("fieldset", { className: "campo" }, [el("legend", {}, "Verificación facial (opcional)"),
      el("p", { className: "suave chico" }, "Si no la usa, entra con su celular y su contraseña. Funciona igual."),
      estado, video,
      demo ? el("p", { className: "nota chico" }, "Demostración: no usamos caras reales. Toque «Usar rostro de prueba».") : null,
      el("div", { className: "fila botones" }, demo ? [prueba, quitar] : [boton, quitar]), demo ? null : peso]);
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
    const datos = casilla("Acepto los Términos de uso y autorizo el tratamiento de mis datos para mi cuenta, según la Política de tratamiento de datos (Ley 1581 de 2012).");
    const cara = casilla("Si uso mi rostro: autorizo usarlo, un dato sensible, solo para entrar. Puedo borrarlo.");
    leerCelular = () => celular.entrada.value.replace(/\D/g, "").replace(/^57(?=3\d{9}$)/, "");
    const enviar = el("button", { type: "submit", className: "b b-si" }, crear ? "Crear cuenta" : "Entrar");
    const f = el("form", { noValidate: true }, [
      crear ? nombre.nodo : null, celular.nodo, clave.nodo,
      crear ? datos.nodo : null, crear ? cara.nodo : null, crear ? window.TC.enlacesLegales() : null,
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
            : crear && !datos.entrada.checked ? "Marque la autorización de sus datos."
              : crear && rostro && !cara.entrada.checked ? "Marque la autorización del rostro, o toque «Seguir sin rostro»." : "";
      if (falla) { aviso(falla, true); return; }
      enviar.disabled = true;
      const envio = { telefono: tel, clave: clave.entrada.value, rostro: rostro };
      try {
        const r = crear
          ? await API.crearCuenta(Object.assign(envio, { nombre: nombre.entrada.value.trim(), autoriza: true, autoriza_rostro: !!rostro && cara.entrada.checked }))
          : await API.entrarCuenta(envio);
        sesion.poner(r.token);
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

  /* ¿Es la demostración? Si el servidor da rostro de prueba para un celular ficticio, sí. */
  async function arrancar() {
    try { await API.rostroPrueba("3000000000"); demo = true; } catch (_) { demo = false; }
    if (sesion.leer()) API.miCuenta(sesion.leer()).then((c) => { if (volver) location.href = volver; else dentro(c.nombre); }).catch(() => { sesion.quitar(); formulario(); });
    else formulario();
  }
  arrancar();
})();
