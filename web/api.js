/* YANA - Cliente unico de API y utilidades seguras (sin innerHTML) */
(function () {
  "use strict";

  var BASE_API = "/api";
  var MENSAJE_SIN_CONEXION = "No hay conexión. Su avance sigue guardado. Intente de nuevo.";

  /* Construye error uniforme desde el contrato */
  function crearErrorApi(codigo, mensaje, estado) {
    var err = new Error(mensaje || "No se pudo completar la solicitud.");
    err.codigo = codigo || "error_servidor";
    err.mensaje = err.message;
    err.estado = estado || 500;
    return err;
  }

  /* Peticion central al servidor real, sin respaldos ni datos inventados */
  async function pedir(ruta, opciones) {
    var opts = opciones || {};
    var headers = Object.assign({}, opts.headers || {});
    if (opts.cuerpoJson !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    var config = {
      method: opts.method || "GET",
      headers: headers
    };
    if (opts.cuerpoJson !== undefined) {
      config.body = JSON.stringify(opts.cuerpoJson);
    } else if (opts.body !== undefined) {
      config.body = opts.body;
    }

    var res;
    try {
      res = await fetch(BASE_API + ruta, config);
    } catch (_) {
      throw crearErrorApi("sin_conexion", MENSAJE_SIN_CONEXION, 0);
    }

    var tipo = (res.headers.get("content-type") || "").toLowerCase();
    var datos = null;
    if (opts.comoTexto) {
      datos = await res.text();
      if (res.ok) return datos;
      try {
        datos = JSON.parse(datos);
      } catch (_) {}
    } else if (tipo.indexOf("application/json") !== -1) {
      try {
        datos = await res.json();
      } catch (_) {
        datos = null;
      }
    }

    if (res.ok) {
      return datos;
    }

    var errObj = datos && datos.error ? datos.error : null;
    var codigoErr = errObj && errObj.codigo ? errObj.codigo : "http_" + res.status;
    var mensajeErr = errObj && errObj.mensaje ? errObj.mensaje : "No se pudo completar la acción.";
    throw crearErrorApi(codigoErr, mensajeErr, res.status);
  }

  function headersAuth(token) {
    return token ? { Authorization: "Bearer " + token } : {};
  }

  /* Metodos del contrato (Seccion 7 de INSTRUCTIVO.md + Aclaraciones) */
  var api = {
    /* Cuenta del comerciante */
    crearCuenta: function (datos) { return pedir("/cuentas", { method: "POST", cuerpoJson: datos }); },
    entrarCuenta: function (datos) { return pedir("/cuentas/entrar", { method: "POST", cuerpoJson: datos }); },
    recuperarCuenta: function (datos) { return pedir("/cuentas/recuperar", { method: "POST", cuerpoJson: datos }); },
    rostroPrueba: function (telefono) { return pedir("/cuentas/rostro-prueba?telefono=" + encodeURIComponent(telefono), { method: "GET" }); },
    miCuenta: function (token) { return pedir("/cuentas/yo", { headers: headersAuth(token) }); },
    misSolicitudes: function (token) { return pedir("/cuentas/solicitudes", { headers: headersAuth(token) }); },
    guardarSolicitud: function (token, codigo) { return pedir("/cuentas/solicitudes", { method: "POST", headers: headersAuth(token), cuerpoJson: { codigo: codigo } }); },
    borrarCuenta: function (token) { return pedir("/cuentas/yo", { method: "DELETE", headers: headersAuth(token) }); },

    /* Sesion */
    iniciarSesion: function (usuario, clave) {
      return pedir("/sesion", {
        method: "POST",
        cuerpoJson: { usuario: usuario, clave: clave }
      });
    },

    /* Comerciante */
    crearSolicitud: function (datos) {
      return pedir("/solicitudes", {
        method: "POST",
        cuerpoJson: datos
      });
    },

    consultarMiApoyo: function (codigo) {
      return pedir("/mi-apoyo", {
        method: "GET",
        headers: { "X-Codigo": codigo }
      });
    },

    interpretarRelato: function (codigo, relato) {
      return pedir("/mi-apoyo/interpretar", {
        method: "POST",
        headers: { "X-Codigo": codigo },
        cuerpoJson: { relato: relato }
      });
    },

    enviarTestimonio: function (codigo, datos) {
      return pedir("/mi-apoyo/testimonio", {
        method: "POST",
        headers: { "X-Codigo": codigo },
        cuerpoJson: datos
      });
    },

    responderCasoComerciante: function (codigo, acepta) {
      return pedir("/mi-apoyo/caso", {
        method: "POST",
        headers: { "X-Codigo": codigo },
        cuerpoJson: { acepta: Boolean(acepta) }
      });
    },

    /* Gestor */
    listarProgramasGestor: function (token) {
      return pedir("/gestor/programas", {
        method: "GET",
        headers: headersAuth(token)
      }).then(function (res) {
        if (Array.isArray(res)) return res;
        return (res && (res.programas || res.items)) || [];
      });
    },

    listarSolicitudesGestor: function (token) {
      return pedir("/gestor/solicitudes", {
        method: "GET",
        headers: headersAuth(token)
      }).then(function (res) {
        if (Array.isArray(res)) return res;
        return (res && (res.solicitudes || res.items)) || [];
      });
    },

    decidirSolicitud: function (token, id, datos) {
      return pedir("/gestor/solicitudes/" + encodeURIComponent(id) + "/decision", {
        method: "POST",
        headers: headersAuth(token),
        cuerpoJson: datos
      });
    },

    aprobarLote: function (token, datos) {
      return pedir("/gestor/lotes", {
        method: "POST",
        headers: headersAuth(token),
        cuerpoJson: datos
      });
    },

    listarCasosGestor: function (token) {
      return pedir("/gestor/casos", {
        method: "GET",
        headers: headersAuth(token)
      }).then(function (res) {
        if (Array.isArray(res)) return res;
        return (res && (res.casos || res.items)) || [];
      });
    },

    /* Registro único en CSV, sin nombres ni documentos: para compartir con otras entidades. */
    descargarRegistroUnico: function (token) {
      return fetch(BASE_API + "/gestor/registro-unico.csv", { headers: headersAuth(token) }).then(function (res) {
        if (!res.ok) throw crearErrorApi("http_" + res.status, "No se pudo descargar el registro.", res.status);
        return res.blob();
      }).then(function (blob) {
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "registro_unico.csv";
        document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      });
    },

    consolidadoGestor: function (token) {
      return pedir("/gestor/consolidado", { method: "GET", headers: headersAuth(token) });
    },

    listarReportesGestor: function (token) {
      return pedir("/gestor/reportes", { method: "GET", headers: headersAuth(token) });
    },

    revisarReporteGestor: function (token, id, datos) {
      return pedir("/gestor/reportes/" + encodeURIComponent(id), {
        method: "POST",
        headers: headersAuth(token),
        cuerpoJson: datos
      });
    },

    responderCasoGestor: function (token, id, datos) {
      return pedir("/gestor/casos/" + encodeURIComponent(id) + "/responder", {
        method: "POST",
        headers: headersAuth(token),
        cuerpoJson: datos
      });
    },

    resumenCasoGestor: function (token, id) {
      return pedir("/gestor/casos/" + encodeURIComponent(id) + "/resumen", {
        method: "POST",
        headers: headersAuth(token)
      });
    },

    /* Sin «confirmar» solo devuelve la vista previa; para guardar hay que decir qué autoriza usar los datos. */
    cargarFuenteGestor: function (token, archivo, confirmar, autoriza, proposito) {
      var form = new FormData();
      form.append("archivo", archivo);
      form.append("confirmar", confirmar ? "true" : "false");
      if (autoriza) form.append("autoriza_referencia", autoriza);
      if (proposito) form.append("proposito", proposito);
      return pedir("/gestor/fuentes", {
        method: "POST",
        headers: headersAuth(token),
        body: form
      });
    },

    /* Operador */
    listarEntregasOperador: function (token) {
      return pedir("/operador/entregas", {
        method: "GET",
        headers: headersAuth(token)
      }).then(function (res) {
        if (Array.isArray(res)) return res;
        return (res && (res.entregas || res.items)) || [];
      });
    },

    prepararEntrega: function (token, id, datos) {
      return pedir("/operador/entregas/" + encodeURIComponent(id) + "/preparar", {
        method: "POST",
        headers: headersAuth(token),
        cuerpoJson: datos
      });
    },

    registrarEntrega: function (token, id, datos) {
      return pedir("/operador/entregas/" + encodeURIComponent(id) + "/registrar", {
        method: "POST",
        headers: headersAuth(token),
        cuerpoJson: datos
      });
    },

    /* Tercero */
    listarCasosTercero: function (token) {
      return pedir("/tercero/casos", {
        method: "GET",
        headers: headersAuth(token)
      }).then(function (res) {
        if (Array.isArray(res)) return res;
        return (res && (res.casos || res.items)) || [];
      });
    },

    decidirCasoTercero: function (token, id, datos) {
      return pedir("/tercero/casos/" + encodeURIComponent(id) + "/decidir", {
        method: "POST",
        headers: headersAuth(token),
        cuerpoJson: datos
      });
    },

    /* Publico */
    obtenerContratosReales: function () {
      return pedir("/publico/contratos", { method: "GET" });
    },

    estadoDemo: function () {
      return pedir("/demo", { method: "GET" });
    },

    explicarCifras: function () {
      return pedir("/publico/explicar", { method: "POST" });
    },

    obtenerIndicadores: function () {
      return pedir("/publico/indicadores", { method: "GET" });
    },

    contarContratosEnVivo: function () {
      return pedir("/publico/en-vivo/contratos", { method: "GET" });
    },

    obtenerAyudaUngrd: function () {
      return pedir("/publico/en-vivo/ungrd", { method: "GET" });
    },

    obtenerConfigPublica: function () {
      return pedir("/publico/config", { method: "GET" });
    },

    listarApoyosPublicos: function (filtro) {
      var q = new URLSearchParams();
      Object.keys(filtro || {}).forEach(function (k) { if (filtro[k] !== "" && filtro[k] !== undefined && filtro[k] !== null) q.set(k, filtro[k]); });
      return pedir("/publico/apoyos?" + q.toString(), { method: "GET" });
    },

    obtenerDemostracion: function () {
      return pedir("/publico/demostracion", { method: "GET" });
    },

    obtenerGraficos: function () {
      return pedir("/publico/graficos", { method: "GET" });
    },

    obtenerCsvDemostracion: function () {
      return pedir("/publico/demostracion.csv", { method: "GET", comoTexto: true });
    },

    crearReporteAnonimo: function (datos) {
      return pedir("/publico/reportes", {
        method: "POST",
        cuerpoJson: datos
      });
    },

    consultarReporteAnonimo: function (codigo) {
      return pedir("/publico/reporte", {
        method: "GET",
        headers: { "X-Codigo": codigo }
      });
    }
  };

  /* Utilidades DOM seguras (nunca innerHTML) y formato */
  function el(tag, attrs, hijos) {
    var nodo = document.createElement(tag);
    if (attrs) {
      var claves = Object.keys(attrs);
      for (var i = 0; i < claves.length; i++) {
        var k = claves[i];
        var v = attrs[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === "className") nodo.className = v;
        else if (k === "textContent") nodo.textContent = String(v);
        else if (k === "htmlFor") nodo.htmlFor = v;
        else if (k === "disabled") nodo.disabled = Boolean(v);
        else if (k === "checked") nodo.checked = Boolean(v);
        else if (k === "selected") nodo.selected = Boolean(v);
        else if (k === "required") nodo.required = Boolean(v);
        else if (k === "value") nodo.value = String(v);
        else if (k.indexOf("on") === 0 && typeof v === "function") {
          nodo.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          nodo.setAttribute(k, String(v));
        }
      }
    }
    if (hijos !== undefined && hijos !== null) {
      var lista = Array.isArray(hijos) ? hijos : [hijos];
      for (var j = 0; j < lista.length; j++) {
        var h = lista[j];
        if (h === undefined || h === null || h === false) continue;
        if (typeof h === "string" || typeof h === "number") {
          nodo.appendChild(document.createTextNode(String(h)));
        } else {
          nodo.appendChild(h);
        }
      }
    }
    return nodo;
  }

  function limpiar(nodo) {
    if (!nodo) return;
    while (nodo.firstChild) {
      nodo.removeChild(nodo.firstChild);
    }
  }

  function formatoPesos(valor) {
    if (valor === null || valor === undefined || valor === "") return "Sin dato";
    if (typeof valor === "string" && isNaN(Number(valor))) return valor;
    var num = Math.round(Number(valor));
    if (isNaN(num)) return "Sin dato";
    var signo = num < 0 ? "-" : "";
    var texto = String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return signo + "$" + texto;
  }

  function formatoCifraPublica(valor) {
    if (valor === null || valor === undefined) return "Oculto (< 5)";
    if (typeof valor === "string") return valor;
    return String(valor).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function formatoFecha(iso) {
    if (!iso) return "Sin fecha";
    /* Una fecha sin hora se lee en hora local; si no, se corre un día */
    var d = new Date(String(iso).length === 10 ? iso + "T00:00:00" : iso);
    if (isNaN(d.getTime())) return String(iso);
    var meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    var dia = d.getDate();
    var mes = meses[d.getMonth()];
    var anio = d.getFullYear();
    if (String(iso).length <= 10) {
      return dia + " " + mes + " " + anio;
    }
    var horas = d.getHours();
    var min = String(d.getMinutes()).padStart(2, "0");
    var sufijo = horas >= 12 ? "p. m." : "a. m.";
    var h12 = horas % 12;
    if (h12 === 0) h12 = 12;
    return dia + " " + mes + " " + anio + ", " + h12 + ":" + min + " " + sufijo;
  }

  function etiquetaCiudad(c) {
    var mapa = { pereira: "Pereira", cali: "Cali", manizales: "Manizales" };
    return mapa[String(c || "").toLowerCase()] || String(c || "Sin dato");
  }

  function etiquetaEstado(e) {
    var mapa = {
      recibida: "Recibida",
      en_revision: "En revisión",
      aprobada: "Aprobada",
      no_aprobada: "No aprobada",
      por_retirar: "Por retirar",
      reportada: "Reportada",
      confirmada: "Confirmada",
      en_disputa: "En disputa",
      sin_respuesta: "Sin respuesta",
      vencida: "Vencida",
      entrega_comprobada: "Entrega comprobada",
      entrega_no_comprobada: "Entrega no comprobada",
      acuerdo: "Cerrado por acuerdo",
      abierto: "Abierto",
      respondido: "Respondido",
      escalado: "En revisión de tercero",
      resuelto: "Resuelto",
      recibido: "Recibido"
    };
    return mapa[e] || String(e || "Sin dato");
  }

  function etiquetaPruebaEntrega(p) {
    var mapa = {
      codigo: "Código usado",
      firma_testigo: "Firma con testigo",
      ninguna: "Ninguna"
    };
    return mapa[p] || (p ? String(p) : "Sin dato");
  }

  function etiquetaMotivo(m) {
    var mapa = {
      no_llego: "La persona indica que no llegó.",
      llego_incompleto: "Llegó solo una parte del valor.",
      valor_menor: "El valor recibido es menor al reportado.",
      cobro_indebido: "Se reportó un cobro al entregar."
    };
    return mapa[m] || String(m || "");
  }

  function nuevaClaveIdempotencia(prefijo) {
    var azar = Math.random().toString(36).slice(2, 10);
    return (prefijo || "tc") + "-" + Date.now().toString(36) + "-" + azar;
  }

  window.API = api;
  /* $99.075 millones: más fácil de leer que once cifras */
  function millones(valor) {
    var n = Number(valor);
    if (valor === null || valor === undefined || isNaN(n)) return "Sin dato";
    if (n === 1000000) return "$1 millón";
    return n >= 1000000 && n % 1000000 === 0 ? formatoPesos(n / 1000000) + " millones" : formatoPesos(n);
  }

  /* Mensaje breve abajo de la pantalla */
  var relojAviso = null;
  function aviso(texto, malo) {
    var previo = document.querySelector(".aviso");
    if (previo) previo.remove();
    clearTimeout(relojAviso);
    var nodo = el("div", { className: "aviso" + (malo ? " aviso-mal" : ""), role: malo ? "alert" : "status" }, texto);
    (document.querySelector("dialog[open]") || document.body).appendChild(nodo);
    relojAviso = setTimeout(function () { nodo.remove(); }, malo ? 7000 : 4500);
    if (lectorActivo()) decir(texto);
  }

  /* WhatsApp sin integración: enlaces que abren el chat con el mensaje ya escrito.
     «linea» es la línea de atención de YANA; sin número, WhatsApp deja elegir a quién mandarlo. */
  var LINEA_WHATSAPP = "573197239643";
  var COMPARTIR = "Si su negocio se afectó por el sismo en Cali, Pereira o Manizales, puede pedir apoyo gratis en YANA. No necesita RUT ni cuenta bancaria: ";
  function whatsapp(texto, aLinea) {
    return "https://wa.me/" + (aLinea ? LINEA_WHATSAPP : "") + "?text=" + encodeURIComponent(texto);
  }
  function enlacesWhatsapp() {
    var nodos = document.querySelectorAll("[data-wa]");
    for (var i = 0; i < nodos.length; i++) {
      var n = nodos[i], tipo = n.getAttribute("data-wa");
      n.href = tipo === "linea" ? whatsapp("Hola, escribo desde YANA. Necesito ayuda con el apoyo por el sismo.", true)
        : whatsapp(COMPARTIR + location.origin + "/chat.html?pedir=1");
      n.target = "_blank"; n.rel = "noopener";
    }
  }
  pedir("/publico/config", {}).then(function (c) {
    if (c && c.whatsapp) { LINEA_WHATSAPP = String(c.whatsapp).replace(/\D/g, ""); enlacesWhatsapp(); }
  }).catch(function () {});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enlacesWhatsapp); else enlacesWhatsapp();
  /* Barra: «Entrar» si no hay sesión; «Mi cuenta» si ya entró. «Pedir apoyo» se encarga de crearla. */
  function enlaceCuenta() {
    var a = document.getElementById("enlace-cuenta"), t = null;
    try { t = sessionStorage.getItem("yana_cuenta"); } catch (_) {}
    if (a && t) { a.textContent = "Mi cuenta"; a.href = "./cuenta.html"; }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enlaceCuenta); else enlaceCuenta();

  /* Política y términos: se abren aparte para no perder lo escrito en el formulario. */
  function enlacesLegales() {
    var a = function (href, texto) { return el("a", { href: href, target: "_blank", rel: "noopener" }, texto); };
    return el("p", { className: "suave chico legal-enlaces" }, ["Lea la ", a("./privacidad.html", "Política de tratamiento de datos"),
      " y los ", a("./terminos.html", "Términos de uso"), " (se abren en otra pestaña)."]);
  }

  window.TC = {
    enlacesLegales: enlacesLegales,
    whatsapp: whatsapp,
    /* «Mis solicitudes»: textos sencillos para cada solicitud guardada en la cuenta. */
    textoSolicitud: function (s) {
      var apoyo = { capital_semilla: "Dinero para volver a empezar", insumos: "Mercancía", arriendo: "Pago del arriendo" }[s.tipo_apoyo] || s.tipo_apoyo;
      var estado = { recibida: "Recibida", en_revision: "En revisión", aprobada: "Aprobada", no_aprobada: "No aprobada" }[s.estado] || s.estado;
      var ciudad = { cali: "Cali", pereira: "Pereira", manizales: "Manizales" }[s.ciudad] || s.ciudad;
      return { apoyo: apoyo, estado: estado, ciudad: ciudad, fecha: String(s.creada || "").slice(0, 10) };
    },
    compartirRegistro: function () { return whatsapp(COMPARTIR + location.origin + "/chat.html?pedir=1"); },
    millones: millones,
    aviso: aviso,
    el: el,
    limpiar: limpiar,
    formatoPesos: formatoPesos,
    formatoCifraPublica: formatoCifraPublica,
    formatoFecha: formatoFecha,
    etiquetaCiudad: etiquetaCiudad,
    etiquetaEstado: etiquetaEstado,
    etiquetaPruebaEntrega: etiquetaPruebaEntrega,
    etiquetaMotivo: etiquetaMotivo,
    nuevaClaveIdempotencia: nuevaClaveIdempotencia
  };
  window.TC.voz = { decir: function (t, i) { decir(t, i); }, callar: function () { callar(); },
    activo: function () { return lectorActivo(); }, activar: function (si) { activarLector(si); } };

  /* Conectividad limitada (RNF-06): las páginas abren sin señal y se avisa cuando no hay conexión. */
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); });
  }
  function senal() {
    var b = document.getElementById("sin-senal");
    if (navigator.onLine) { if (b) b.remove(); return; }
    if (b || !document.body) return;
    b = el("p", { id: "sin-senal", className: "sin-senal", role: "status" }, "Sin conexión. Puede seguir leyendo. Lo que escribió no se pierde: cuando vuelva la señal, toque Enviar otra vez.");
    document.body.insertBefore(b, document.body.firstChild);
  }
  /* ---------- Ayuda y accesibilidad: botón visible en todas las páginas ----------
     Preferencias de visualización en el celular (no son datos personales). */
  var CLAVE_ACC = "tc_accesible";
  var TAMANOS = [["normal", "A", "Letra normal"], ["grande", "A+", "Letra grande"], ["muy_grande", "A++", "Letra muy grande"]];
  var AJUSTES = [["contraste", "Alto contraste"], ["subrayar", "Subrayar enlaces"], ["espaciado", "Texto más espaciado"]];
  function prefs() { try { return JSON.parse(localStorage.getItem(CLAVE_ACC)) || {}; } catch (_) { return {}; } }
  function aplicar(p) {
    var h = document.documentElement;
    h.setAttribute("data-letra", p.letra || "normal");
    AJUSTES.forEach(function (a) { h.classList.toggle("acc-" + a[0], Boolean(p[a[0]])); });
  }
  function guardarPrefs(p) { try { localStorage.setItem(CLAVE_ACC, JSON.stringify(p)); } catch (_) {} aplicar(p); }
  aplicar(prefs());

  /* ---------- Lector de voz automático ----------
     Lee por frases (Chrome corta los textos largos), elige una voz en español y, si el navegador
     no deja hablar hasta que la persona toque algo, guarda lo pendiente y lo lee al primer toque. */
  var sintesis = window.speechSynthesis || null, cola = [], hablando = false, desbloqueado = false, vozEs = null;
  function elegirVoz() {
    if (!sintesis) return;
    var voces = sintesis.getVoices() || [];
    var orden = ["es-CO", "es-MX", "es-US", "es-419", "es-ES"];
    for (var i = 0; i < orden.length && !vozEs; i++) vozEs = voces.filter(function (v) { return v.lang === orden[i] || v.lang === orden[i].replace("-", "_"); })[0] || null;
    if (!vozEs) vozEs = voces.filter(function (v) { return /^es/i.test(v.lang); })[0] || null;
  }
  if (sintesis) { elegirVoz(); if ("onvoiceschanged" in sintesis) sintesis.addEventListener("voiceschanged", elegirVoz); }
  function trozos(texto) {
    var limpio = String(texto || "").replace(/[🔊🎤✓▸·•]/g, " ").replace(/\s+/g, " ").trim();
    // Sin «lookbehind»: los iPhone con iOS anterior a 16.4 no lo entienden y dejarían de cargar la app.
    var frases = limpio ? limpio.replace(/\b([ap])\. m\./g, "$1§m.").replace(/([.!?;])\s+/g, "$1\n").replace(/§/g, ". ").split("\n") : [];
    var salida = [];
    frases.forEach(function (f) {
      f = f.trim();
      while (f.length > 180) { var corte = f.lastIndexOf(",", 180); if (corte < 60) corte = f.lastIndexOf(" ", 180); salida.push(f.slice(0, corte)); f = f.slice(corte + 1).trim(); }
      if (f) salida.push(f);
    });
    return salida;
  }
  function siguiente() {
    if (!sintesis || hablando || !cola.length) return;
    var u = new SpeechSynthesisUtterance(cola.shift());
    u.lang = vozEs ? vozEs.lang : "es-CO"; if (vozEs) u.voice = vozEs; u.rate = 0.95;
    hablando = true;
    var listo = function () { hablando = false; setTimeout(siguiente, 60); };
    u.onend = listo; u.onerror = function (ev) { hablando = false; if (ev && ev.error === "not-allowed") { desbloqueado = false; cola.unshift(u.text); } else setTimeout(siguiente, 60); };
    sintesis.speak(u);
  }
  function decir(texto, interrumpir) {
    if (!sintesis || !texto) return;
    if (interrumpir) callar();
    cola = cola.concat(trozos(texto));
    if (desbloqueado || (navigator.userActivation && navigator.userActivation.hasBeenActive)) { desbloqueado = true; siguiente(); }
  }
  function callar() { cola = []; hablando = false; if (sintesis) sintesis.cancel(); }
  function lectorActivo() { return Boolean(prefs().leer); }
  function activarLector(si) { var p = prefs(); p.leer = Boolean(si); guardarPrefs(p); if (!si) callar(); }
  ["pointerdown", "keydown", "touchstart"].forEach(function (ev) {
    window.addEventListener(ev, function () { if (!desbloqueado) { desbloqueado = true; setTimeout(siguiente, 30); } }, { capture: true, passive: true });
  });
  window.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && sintesis && sintesis.speaking) callar(); });
  /* Al abrir una página con el lector activo: título y primer párrafo. */
  function leerInicio() {
    if (!lectorActivo()) return;
    var zona = document.querySelector("main") || document.body;
    var h1 = zona.querySelector("h1"), p = h1 ? h1.parentNode.querySelector("h1 ~ p") : zona.querySelector("p");
    decir((h1 ? h1.textContent + ". " : "") + (p ? p.textContent : "") + " Para ayuda, toque el botón Ayuda, abajo a la derecha.");
  }
  /* Con el lector activo, al llegar a un campo se lee su pregunta. */
  document.addEventListener("focusin", function (ev) {
    if (!lectorActivo()) return;
    var c = ev.target; if (!c || !/^(INPUT|SELECT|TEXTAREA)$/.test(c.tagName)) return;
    var etiqueta = c.labels && c.labels[0] ? c.labels[0].textContent : (c.getAttribute("aria-label") || "");
    var grupo = c.type === "radio" && c.closest("fieldset") ? c.closest("fieldset").querySelector("legend") : null;
    var ayuda = c.getAttribute("aria-describedby") ? c.getAttribute("aria-describedby").split(" ").map(function (id) { var n = document.getElementById(id); return n && !n.classList.contains("oculto") ? n.textContent.trim().replace(/[.:]+$/, "") : ""; }).filter(Boolean).join(". ") : "";
    decir([grupo ? grupo.textContent : "", etiqueta, ayuda].map(function (t) { return t.trim().replace(/[.:]+$/, ""); }).filter(Boolean).join(". ") + ".", true);
  });

  function leerPagina(boton) {
    if (!sintesis) return;
    if (sintesis.speaking || cola.length) { callar(); boton.textContent = "🔊 Escuchar esta página"; return; }
    var zona = document.querySelector("main") || document.body;
    desbloqueado = true;
    decir((zona.innerText || "").slice(0, 6000), true);
    boton.textContent = "⏹ Detener lectura";
  }

  function panelAyuda() {
    var p = prefs();
    var cerrar = el("button", { type: "button", className: "b", "aria-label": "Cerrar ayuda" }, "Cerrar");
    var tam = el("div", { className: "acc-fila", role: "group", "aria-label": "Tamaño de la letra" }, TAMANOS.map(function (t) {
      var b = el("button", { type: "button", className: "b acc-tam", "aria-pressed": String((p.letra || "normal") === t[0]), "aria-label": t[2] }, t[1]);
      b.addEventListener("click", function () {
        p.letra = t[0]; guardarPrefs(p);
        tam.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      });
      return b;
    }));
    var interruptores = AJUSTES.map(function (a) {
      var b = el("button", { type: "button", className: "b acc-sw", "aria-pressed": String(Boolean(p[a[0]])) }, a[1]);
      b.addEventListener("click", function () { p[a[0]] = !p[a[0]]; guardarPrefs(p); b.setAttribute("aria-pressed", String(Boolean(p[a[0]]))); });
      return b;
    });
    var escuchar = window.speechSynthesis ? el("button", { type: "button", className: "b acc-sw" }, "🔊 Escuchar esta página") : null;
    var auto = window.speechSynthesis ? el("button", { type: "button", className: "b acc-sw", "aria-pressed": String(lectorActivo()) }, "🗣 Leer todo en voz alta") : null;
    if (auto) auto.addEventListener("click", function () {
      var si = !lectorActivo(); activarLector(si); auto.setAttribute("aria-pressed", String(si));
      if (si) { desbloqueado = true; decir("Listo. Le voy leyendo cada pantalla y cada pregunta. Para callarme, toque de nuevo este botón.", true); }
    });
    if (escuchar) escuchar.addEventListener("click", function () { leerPagina(escuchar); });
    var restablecer = el("button", { type: "button", className: "b b-texto" }, "Volver a como estaba");
    restablecer.addEventListener("click", function () { p = {}; guardarPrefs(p); d.close(); });
    var ir = function (href, texto, detalle) { return el("li", {}, el("a", { href: href }, [el("b", {}, texto), el("span", { className: "suave chico" }, detalle)])); };
    var d = el("dialog", { className: "acc-dialogo", "aria-labelledby": "acc-titulo" }, [
      el("div", { className: "acc-cab" }, [el("h2", { id: "acc-titulo" }, "Ayuda y accesibilidad"), cerrar]),
      el("h3", {}, "Ver y oír mejor"),
      el("p", { className: "suave chico" }, "Tamaño de la letra"), tam,
      el("div", { className: "acc-fila" }, (auto ? [auto] : []).concat(escuchar ? [escuchar] : []).concat(interruptores)),
      el("h3", {}, "¿Qué necesita hacer?"),
      el("ul", { className: "acc-ir" }, [
        ir("./chat.html?pedir=1", "Pedir un apoyo", "El asistente le pregunta qué necesita. Es gratis."),
        ir("./chat.html", "Ver cómo va mi apoyo", "Con el código que le dimos al registrarse."),
        ir("./cuenta.html", "Entrar o crear mi cuenta", "Se necesita para pedir el apoyo. Con su celular y una contraseña."),
        ir("./apoyos.html?vista=entregas", "Ver qué apoyos se entregaron", "Sin nombres ni documentos."),
        ir("./tablero.html#reportar", "Reportar algo irregular", "Si alguien le cobró o no le llegó la ayuda.")]),
      el("h3", {}, "Hablar con una persona"),
      el("ul", { className: "acc-ir" }, [
        ir(whatsapp("Hola, escribo desde YANA. Necesito ayuda con el apoyo por el sismo.", true), "Escribir por WhatsApp", "Línea de atención de YANA: +57 " + LINEA_WHATSAPP.slice(2, 5) + " " + LINEA_WHATSAPP.slice(5, 8) + " " + LINEA_WHATSAPP.slice(8)),
        ir(whatsapp(COMPARTIR + location.origin + "/chat.html?pedir=1"), "Avisarle a otro comerciante", "Le manda el enlace para pedir apoyo por WhatsApp.")]),
      el("h3", {}, "Sus datos"),
      el("ul", { className: "acc-ir" }, [
        ir("./privacidad.html", "Política de tratamiento de datos", "Qué datos pedimos, cómo los cuidamos y sus derechos."),
        ir("./terminos.html", "Términos de uso", "Las reglas para usar YANA. Es gratis.")]),
      el("h3", {}, "Preguntas frecuentes"),
      el("details", {}, [el("summary", {}, "¿Tengo que pagar algo?"), el("p", {}, "No. El trámite es gratis. Si alguien le pide plata, repórtelo.")]),
      el("details", {}, [el("summary", {}, "¿Quién ve mis datos?"), el("p", {}, "Solo las personas que revisan su solicitud. Al público solo se muestran totales, nunca nombres, documentos ni celulares.")]),
      el("details", {}, [el("summary", {}, "No tengo celular propio"), el("p", {}, "Puede usar el de alguien de confianza. Con su código puede consultar desde cualquier celular.")]),
      el("p", {}, restablecer)]);
    cerrar.addEventListener("click", function () { d.close(); });
    d.addEventListener("click", function (ev) { if (ev.target === d) d.close(); });
    d.addEventListener("close", function () { if (!lectorActivo()) callar(); d.remove(); var b = document.getElementById("acc-boton"); if (b) b.focus(); });
    document.body.appendChild(d);
    d.showModal();
    cerrar.focus();
  }
  /* Barra vertical en el borde derecho: lo más usado a un toque, sin tapar el contenido. */
  function botonAyuda() {
    if (document.getElementById("acc-boton") || !document.body) return;
    var svg = function (d) { var s = el("span", { "aria-hidden": "true", className: "acc-ico" }); s.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor">' + d + "</svg>"; return s; };
    var boton = function (etiqueta, icono, accion, extra) {
      var b = el("button", Object.assign({ type: "button", className: "acc-barra-b", title: etiqueta, "aria-label": etiqueta }, extra || {}), [icono]);
      b.addEventListener("click", accion);
      return b;
    };
    var orden = ["normal", "grande", "muy_grande"];
    var letra = function (paso) { return function () { var p = prefs(); var i = Math.max(0, Math.min(2, orden.indexOf(p.letra || "normal") + paso)); p.letra = orden[i]; guardarPrefs(p); aviso(["Letra normal", "Letra grande", "Letra muy grande"][i] + "."); }; };
    var contraste = boton("Alto contraste", svg('<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2v16a8 8 0 0 1 0-16z"/>'), function () {
      var p = prefs(); p.contraste = !p.contraste; guardarPrefs(p); contraste.setAttribute("aria-pressed", String(Boolean(p.contraste)));
    }, { "aria-pressed": String(Boolean(prefs().contraste)) });
    var menos = boton("Letra más pequeña", el("span", { "aria-hidden": "true", className: "acc-txt" }, "A−"), letra(-1));
    var mas = boton("Letra más grande", el("span", { "aria-hidden": "true", className: "acc-txt" }, "A+"), letra(1));
    var oir = window.speechSynthesis ? boton("Escuchar esta página", svg('<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/>'), function () {
      if (sintesis.speaking || cola.length) { callar(); return; }
      desbloqueado = true; decir(((document.querySelector("main") || document.body).innerText || "").slice(0, 6000), true);
    }) : null;
    var ayuda = boton("Ayuda y accesibilidad", el("span", { "aria-hidden": "true", className: "acc-txt" }, "?"), panelAyuda, { id: "acc-boton", "aria-haspopup": "dialog" });
    var barra = el("nav", { className: "acc-barra", "aria-label": "Accesibilidad" }, [contraste, menos, mas].concat(oir ? [oir] : [], [ayuda]));
    document.body.appendChild(barra);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", botonAyuda); else botonAyuda();
  window.addEventListener("load", function () { setTimeout(leerInicio, 900); });

  window.addEventListener("online", senal);
  window.addEventListener("offline", senal);
  document.addEventListener("DOMContentLoaded", senal);
})();
