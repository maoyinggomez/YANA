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

  /* Quien entró con clave usa su sesión (lleva un punto). Quien no tiene celular, su código TC. */
  function credencial(c) {
    return String(c).indexOf(".") > 0 ? headersAuth(c) : { "X-Codigo": c };
  }
  function enviar(ruta, datos, token) {
    return pedir(ruta, { method: "POST", headers: headersAuth(token), cuerpoJson: datos || {} });
  }

  /* Metodos del contrato (Seccion 7 de INSTRUCTIVO.md + Aclaraciones) */
  var api = {
    /* Sesion */
    iniciarSesion: function (usuario, clave) {
      return pedir("/sesion", {
        method: "POST",
        cuerpoJson: { usuario: usuario, clave: clave }
      });
    },

    /* Ingreso en dos pasos */
    sesionSms: function (reto) { return enviar("/sesion/sms", { reto: reto }); },
    sesionApp: function (reto) { return enviar("/sesion/app", { reto: reto }); },
    sesionVerificar: function (reto, codigo) { return enviar("/sesion/verificar", { reto: reto, codigo: codigo }); },
    codigoRegistro: function (telefono) { return enviar("/ingreso/registro", { telefono: telefono }); },
    ingresar: function (telefono, clave) { return enviar("/ingreso", { telefono: telefono, clave: clave }); },
    reenviarCodigo: function (reto) { return enviar("/ingreso/reenviar", { reto: reto }); },
    verificarIngreso: function (reto, codigo) { return enviar("/ingreso/verificar", { reto: reto, codigo: codigo }); },
    olvideClave: function (telefono, documento) { return enviar("/ingreso/olvido", { telefono: telefono, documento: documento }); },
    claveNueva: function (reto, codigo, clave) { return enviar("/ingreso/clave", { reto: reto, codigo: codigo, clave: clave }); },
    rostro: function (paso, datos, token) { return enviar("/rostro/" + paso, datos, token); },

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
        headers: credencial(codigo)
      });
    },

    interpretarRelato: function (codigo, relato) {
      return pedir("/mi-apoyo/interpretar", {
        method: "POST",
        headers: credencial(codigo),
        cuerpoJson: { relato: relato }
      });
    },

    enviarTestimonio: function (codigo, datos) {
      return pedir("/mi-apoyo/testimonio", {
        method: "POST",
        headers: credencial(codigo),
        cuerpoJson: datos
      });
    },

    responderCasoComerciante: function (codigo, acepta) {
      return pedir("/mi-apoyo/caso", {
        method: "POST",
        headers: credencial(codigo),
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

    cargarFuenteGestor: function (token, archivo) {
      var form = new FormData();
      form.append("archivo", archivo);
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
        headers: credencial(codigo)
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
  }

  window.TC = {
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
  window.addEventListener("online", senal);
  window.addEventListener("offline", senal);
  document.addEventListener("DOMContentLoaded", senal);
})();
