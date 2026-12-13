/* YANA: pantalla unificada de ingreso para comerciantes y funcionarios. */
(function () {
  "use strict";
  const { el, limpiar, aviso } = window.TC;
  const API = window.API;
  const { cifras, smsPrueba, quitarSms, rostro, qr } = window.INGRESO;
  const raiz = document.getElementById("login");
  const K_CODIGO = "tc_ultimo_codigo";
  const K_SESIONES = "tc_sesiones";
  const ROLES = [
    ["gestor", "Aprobar", "Gestor de la alcaldía"],
    ["operador", "Entregar", "Operador de entregas"],
    ["tercero", "Resolver", "Tercero independiente"]
  ];

  const leerLocal = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  const guardarLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const quitarLocal = (k) => { try { localStorage.removeItem(k); } catch (_) {} };
  const leerSesiones = () => { try { return JSON.parse(sessionStorage.getItem(K_SESIONES)) || {}; } catch (_) { return {}; } };
  const guardarSesiones = (s) => { try { sessionStorage.setItem(K_SESIONES, JSON.stringify(s)); } catch (_) {} };

  const hash = location.hash.slice(1);
  let modo = ["funcionarios", "gestor", "operador", "tercero"].includes(hash) ? "funcionarios" : "comerciante";
  let rol = ROLES.map((r) => r[0]).includes(hash) ? hash : "gestor";

  function boton(texto, alTocar, clase) {
    const b = el("button", { type: "button", className: "b " + (clase || "") }, texto);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { await alTocar(); } finally { b.disabled = false; }
    });
    return b;
  }

  function campo(id, texto, nodo, ayuda) {
    nodo.id = id;
    return el("div", { className: "campo" }, [
      el("label", { htmlFor: id }, texto),
      ayuda ? el("span", { className: "suave chico" }, ayuda) : null,
      nodo
    ]);
  }

  function selectorModo() {
    const grupo = el("div", { className: "roles", role: "group", "aria-label": "Tipo de ingreso" }, [
      ["comerciante", "Comerciante"],
      ["funcionarios", "Funcionarios"]
    ].map(([id, nombre]) => {
      const b = el("button", { type: "button", "aria-pressed": String(modo === id), style: "flex:1" }, nombre);
      b.addEventListener("click", () => {
        modo = id;
        history.replaceState(null, "", "#" + id);
        dibujar();
      });
      return b;
    }));
    return grupo;
  }

  function pintarTarjeta(contenido) {
    quitarSms();
    limpiar(raiz);
    raiz.appendChild(el("div", { style: "display:grid;gap:16px" }, [selectorModo(), contenido]));
  }

  /* ---------- ingreso comerciante ---------- */
  async function entrarComerciante(token) {
    quitarSms();
    guardarLocal(K_CODIGO, token);
    if (String(token).includes(".") && await rostro.ofrecer("comerciante")) {
      pintarTarjeta(el("div", { className: "hoja" }, [
        el("h1", { style: "font-size:1.55rem" }, "¿Entrar con cara o huella?"),
        el("p", {}, "La próxima vez entra con un toque, sin clave ni código."),
        el("p", { className: "nota nota-bien" }, "Su cara no sale de este equipo. YANA no la guarda."),
        boton("Sí, activar", async () => {
          try { await rostro.activar("comerciante", token); aviso("Activado."); } catch (e) { aviso(e.mensaje, true); }
          location.href = "./chat.html";
        }, "b-si ancho"),
        boton("Ahora no", () => { rostro.ahoraNo("comerciante"); location.href = "./chat.html"; }, "ancho")
      ]));
      return;
    }
    location.href = "./chat.html";
  }

  function pasoSmsComerciante(r, verificar, alVolver) {
    let reto = r.reto;
    const c = cifras({
      n: 6,
      etiqueta: "Código de 6 números",
      listo: async (v) => {
        try {
          await verificar(reto, v);
        } catch (e) {
          aviso(e.mensaje, true);
          c.vaciar();
          if (e.estado === 410 || e.estado === 429) alVolver();
        }
      }
    });
    const otro = boton("Pedir otro código", async () => {
      try {
        r = await API.reenviarCodigo(reto);
        reto = r.reto;
        smsPrueba(r.sms_prueba, c.llenar);
        c.vaciar();
        esperar();
      } catch (e) { aviso(e.mensaje, true); }
    }, "b-texto");
    function esperar() {
      let s = 30;
      const pinta = () => {
        otro.disabled = s > 0;
        otro.textContent = s > 0 ? "Pedir otro código en " + s + " s" : "Pedir otro código";
      };
      setTimeout(pinta);
      const t = setInterval(() => {
        s -= 1;
        pinta();
        if (s <= 0 || !otro.isConnected) clearInterval(t);
      }, 1000);
    }
    pintarTarjeta(el("div", { className: "hoja" }, [
      el("span", { className: "et sello" }, "Paso 2 de 2"),
      el("h1", { style: "font-size:1.55rem" }, "Confirme que es usted"),
      el("p", {}, "Escriba los 6 números enviados a su celular."),
      c,
      el("div", { className: "fila" }, [otro, boton("Volver", alVolver, "b-texto")])
    ]));
    esperar();
    smsPrueba(r.sms_prueba, c.llenar);
  }

  function vistaCodigoTc() {
    const cod = el("input", { type: "text", placeholder: "TC-XXXX-XXXX", autocomplete: "off" });
    const f = el("form", { noValidate: true }, [
      el("h1", { style: "font-size:1.55rem" }, "Entrar con código TC"),
      el("p", { className: "suave" }, "Escriba el código que recibió al registrarse."),
      campo("codigo-tc", "Código de consulta", cod),
      el("button", { type: "submit", className: "b b-si ancho" }, "Consultar mi apoyo"),
      boton("Volver", vistaComerciante, "b-texto")
    ]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const v = cod.value.trim().toUpperCase();
      if (v.length < 8) { aviso("Ese código está incompleto. Revíselo, por favor.", true); cod.focus(); return; }
      try {
        await API.consultarMiApoyo(v);
        guardarLocal(K_CODIGO, v);
        location.href = "./chat.html";
      } catch (e) { aviso(e.mensaje, true); cod.select(); }
    });
    pintarTarjeta(f);
    cod.focus();
  }

  function vistaOlvido(telInicial) {
    const tel = el("input", { type: "text", value: telInicial || "", placeholder: "FIC-3000001", autocomplete: "off" });
    const doc = el("input", { type: "text", placeholder: "FIC-000123", autocomplete: "off" });
    const cl1 = el("input", { type: "password", inputmode: "numeric", maxlength: "4", placeholder: "••••", autocomplete: "new-password" });
    const cl2 = el("input", { type: "password", inputmode: "numeric", maxlength: "4", placeholder: "••••", autocomplete: "new-password" });
    const f = el("form", { noValidate: true }, [
      el("h1", { style: "font-size:1.55rem" }, "Cambiar clave"),
      el("p", { className: "suave" }, "Confirme su celular, su documento y elija una nueva clave."),
      campo("ol-tel", "Celular registrado", tel),
      campo("ol-doc", "Documento ficticio", doc),
      campo("ol-c1", "Nueva clave de 4 números", cl1),
      campo("ol-c2", "Repita la nueva clave", cl2),
      el("button", { type: "submit", className: "b b-si ancho" }, "Continuar"),
      boton("Volver", vistaComerciante, "b-texto")
    ]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const tv = tel.value.trim().toUpperCase();
      const dv = doc.value.trim().toUpperCase();
      const v1 = cl1.value.replace(/\D/g, "");
      const v2 = cl2.value.replace(/\D/g, "");
      if (!/^FIC-\d{7}$/.test(tv)) { aviso("El celular debe ser como FIC-3000001.", true); tel.focus(); return; }
      if (!/^FIC-\d{6}$/.test(dv)) { aviso("El documento debe ser como FIC-000123.", true); doc.focus(); return; }
      if (v1.length !== 4) { aviso("La clave debe tener 4 números.", true); cl1.focus(); return; }
      const d = new Set([1, 2, 3].map((i) => v1[i] - v1[i - 1]));
      if (d.size === 1 && [0, 1, -1].includes([...d][0])) { aviso("Esa clave es fácil de adivinar. Elija otra.", true); cl1.select(); return; }
      if (v1 !== v2) { aviso("Las claves no son iguales.", true); cl2.select(); return; }
      try {
        const r = await API.olvideClave(tv, dv);
        pasoSmsComerciante(r, async (reto, cod) => {
          const res = await API.claveNueva(reto, cod, v1);
          await entrarComerciante(res.token);
        }, () => vistaOlvido(tv));
      } catch (e) { aviso(e.mensaje, true); }
    });
    pintarTarjeta(f);
    tel.focus();
  }

  function vistaComerciante() {
    const sesion = leerLocal(K_CODIGO);
    const conCara = rostro.guardado("comerciante") ? boton("Entrar con la cara o la huella", async () => {
      try { await entrarComerciante((await rostro.entrar("comerciante")).token); } catch (e) { aviso(e.mensaje, true); }
    }, "b-si ancho") : null;
    const tel = el("input", { type: "text", placeholder: "FIC-3000001", autocomplete: "username" });
    const clave = el("input", { type: "password", inputmode: "numeric", maxlength: "4", placeholder: "••••", autocomplete: "current-password" });
    const avisoSesion = typeof sesion === "string" ? el("div", { className: "nota nota-bien", style: "display:grid;gap:10px" }, [
      el("span", {}, "Ya tiene una sesión abierta en este equipo."),
      el("div", { className: "fila" }, [
        el("a", { className: "b b-si", href: "./chat.html" }, "Ir a mi apoyo"),
        boton("Cerrar sesión", () => { quitarLocal(K_CODIGO); vistaComerciante(); }, "b-texto")
      ])
    ]) : null;
    const f = el("form", { noValidate: true }, [
      el("h1", { style: "font-size:1.6rem" }, "Ingresar como comerciante"),
      el("p", { className: "suave" }, "Consulte su apoyo, su código de entrega y sus casos."),
      avisoSesion,
      conCara,
      campo("com-tel", conCara ? "O entre con su celular" : "Celular", tel, "Ejemplo: FIC-3000001"),
      campo("com-clave", "Clave de 4 números", clave),
      el("button", { type: "submit", className: "b ancho" + (conCara ? "" : " b-si") }, "Continuar"),
      el("div", { className: "fila" }, [
        boton("Tengo un código TC", vistaCodigoTc, "b-texto"),
        boton("Olvidé mi clave", () => vistaOlvido(tel.value.trim().toUpperCase()), "b-texto")
      ]),
      el("a", { className: "b ancho", href: "./chat.html?registro=1" }, "Crear cuenta o pedir un apoyo")
    ]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const tv = tel.value.trim().toUpperCase();
      const cv = clave.value.replace(/\D/g, "");
      if (!/^FIC-\d{7}$/.test(tv)) { aviso("Debe ser como FIC-3000001.", true); tel.focus(); return; }
      if (cv.length !== 4) { aviso("Escriba su clave de 4 números.", true); clave.focus(); return; }
      try {
        const r = await API.ingresar(tv, cv);
        pasoSmsComerciante(r, async (reto, cod) => {
          const res = await API.verificarIngreso(reto, cod);
          await entrarComerciante(res.token);
        }, vistaComerciante);
      } catch (e) { aviso(e.mensaje, true); clave.select(); }
    });
    pintarTarjeta(f);
    if (!conCara && !avisoSesion) tel.focus();
  }

  /* ---------- ingreso funcionarios ---------- */
  async function entrarFuncionario(quien, s) {
    quitarSms();
    const sesiones = leerSesiones();
    sesiones[quien] = s;
    guardarSesiones(sesiones);
    if (await rostro.ofrecer(quien)) {
      pintarTarjeta(el("div", { className: "hoja" }, [
        el("h1", { style: "font-size:1.55rem" }, "¿Entrar con cara o huella?"),
        el("p", {}, "La próxima vez entra con un toque, sin clave ni código."),
        el("p", { className: "nota nota-bien" }, "Su cara no sale de este equipo. YANA no la guarda."),
        boton("Sí, activar", async () => {
          try { await rostro.activar(quien, s.token); aviso("Activado."); } catch (e) { aviso(e.mensaje, true); }
          location.href = "./panel.html#" + quien;
        }, "b-si ancho"),
        boton("Ahora no", () => { rostro.ahoraNo(quien); location.href = "./panel.html#" + quien; }, "ancho")
      ]));
      return;
    }
    location.href = "./panel.html#" + quien;
  }

  function casillasFuncionario(quien, reto) {
    const c = cifras({
      n: 6,
      etiqueta: "Código de 6 números",
      listo: async (v) => {
        try {
          await entrarFuncionario(quien, await API.sesionVerificar(reto, v));
        } catch (e) {
          aviso(e.mensaje, true);
          c.vaciar();
          if (e.estado === 410) vistaFuncionarios();
        }
      }
    });
    return c;
  }

  async function pasoSmsFuncionario(quien, reto) {
    let r;
    try { r = await API.sesionSms(reto); } catch (e) { aviso(e.mensaje, true); if (e.estado === 410) vistaFuncionarios(); return; }
    const c = casillasFuncionario(quien, reto);
    pintarTarjeta(el("div", { className: "hoja" }, [
      el("span", { className: "et sello" }, "Paso 2 de 2"),
      el("h1", { style: "font-size:1.55rem" }, "Escriba el código"),
      el("p", {}, "Le enviamos 6 números. Sirven por 5 minutos."),
      c,
      el("div", { className: "fila" }, [
        boton("Pedir otro código", () => pasoSmsFuncionario(quien, reto), "b-texto"),
        boton("Volver", vistaFuncionarios, "b-texto")
      ])
    ]));
    c.enfocar();
    smsPrueba(r.sms_prueba, c.llenar);
  }

  async function pasoAppFuncionario(quien, reto) {
    let r;
    try { r = await API.sesionApp(reto); } catch (e) { aviso(e.mensaje, true); if (e.estado === 410) vistaFuncionarios(); return; }
    pintarTarjeta(el("div", { className: "hoja" }, [
      el("span", { className: "et sello" }, "Paso 2 de 2"),
      el("h1", { style: "font-size:1.55rem" }, "Conecte su app"),
      el("p", {}, "1. Escanee este cuadro con su app autenticadora."),
      qr(r.uri),
      el("details", {}, [
        el("summary", {}, "No puedo escanearlo"),
        el("p", {}, "Escriba esta llave en su app:"),
        el("p", { className: "llave" }, r.secreto.match(/.{4}/g).join(" ")),
        el("a", { href: r.uri }, "Abrir la app en este equipo")
      ]),
      el("p", {}, "2. Escriba los 6 números que le muestra."),
      casillasFuncionario(quien, reto),
      boton("Volver", vistaFuncionarios, "b-texto")
    ]));
  }

  function segundoPasoFuncionario(quien, p) {
    if (p.app_conectada) {
      pintarTarjeta(el("div", { className: "hoja" }, [
        el("span", { className: "et sello" }, "Paso 2 de 2"),
        el("h1", { style: "font-size:1.55rem" }, "Confirme que es usted"),
        el("p", {}, "Abra su app autenticadora y escriba los 6 números."),
        casillasFuncionario(quien, p.reto),
        boton("Volver", vistaFuncionarios, "b-texto")
      ]));
      return;
    }
    const opcion = (t, d, f) => {
      const b = boton("", f, "metodo ancho");
      b.append(el("b", {}, t), el("span", { className: "suave" }, d));
      return b;
    };
    pintarTarjeta(el("div", { className: "hoja" }, [
      el("span", { className: "et sello" }, "Paso 2 de 2"),
      el("h1", { style: "font-size:1.55rem" }, "¿Cómo quiere confirmar?"),
      p.metodos.includes("sms") ? opcion("Mensaje de texto", "Simulado: en esta prueba el código sale en pantalla.", () => pasoSmsFuncionario(quien, p.reto)) : null,
      opcion("App autenticadora", "Real. Google Authenticator, Microsoft Authenticator o Apple.", () => pasoAppFuncionario(quien, p.reto)),
      boton("Volver", vistaFuncionarios, "b-texto")
    ]));
  }

  function vistaFuncionarios() {
    const quien = rol;
    const info = ROLES.find((r) => r[0] === quien);
    const sesiones = leerSesiones();
    const activa = sesiones[quien];
    const selectorRol = el("div", { className: "roles", role: "group", "aria-label": "Papel" }, ROLES.map((r) => {
      const b = el("button", { type: "button", "aria-pressed": String(r[0] === quien), style: "flex:1" }, r[1]);
      b.addEventListener("click", () => {
        rol = r[0];
        history.replaceState(null, "", "#" + rol);
        vistaFuncionarios();
      });
      return b;
    }));
    const conCara = rostro.guardado(quien) ? boton("Entrar con la cara o la huella", async () => {
      try { await entrarFuncionario(quien, await rostro.entrar(quien)); } catch (e) { aviso(e.mensaje, true); }
    }, "b-si ancho") : null;
    const avisoActiva = activa ? el("div", { className: "nota nota-bien", style: "display:grid;gap:10px" }, [
      el("span", {}, "Sesión activa como " + activa.nombre + "."),
      el("div", { className: "fila" }, [
        el("a", { className: "b b-si", href: "./panel.html#" + quien }, "Abrir panel"),
        boton("Cerrar sesión", () => { delete sesiones[quien]; guardarSesiones(sesiones); vistaFuncionarios(); }, "b-texto")
      ])
    ]) : null;
    const clave = el("input", { type: "password", autocomplete: "current-password" });
    const f = el("form", { noValidate: true }, [
      el("h1", { style: "font-size:1.6rem" }, "Ingresar como funcionario"),
      selectorRol,
      el("p", { className: "suave" }, info[2] + "."),
      avisoActiva,
      conCara,
      campo("fun-clave", conCara ? "O use su clave" : "Clave", clave),
      el("button", { type: "submit", className: "b ancho" + (conCara ? "" : " b-si") }, "Continuar"),
      el("p", { className: "suave chico" }, "Aquí no se crean cuentas: la entidad le da su clave.")
    ]);
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      try {
        const p = await API.iniciarSesion(quien, clave.value);
        segundoPasoFuncionario(quien, p);
      } catch (e) { aviso(e.mensaje, true); clave.select(); }
    });
    pintarTarjeta(f);
    if (!conCara && !avisoActiva) clave.focus();
  }

  function dibujar() {
    if (modo === "funcionarios") vistaFuncionarios();
    else vistaComerciante();
  }

  dibujar();
})();
