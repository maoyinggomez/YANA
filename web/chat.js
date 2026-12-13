/* TestimonioCo - Pantalla del comerciante (sin innerHTML) */
(function () {
  "use strict";

  var CLAVE_BORRADOR = "tc_chat_borrador";
  var CLAVE_CODIGO = "tc_ultimo_codigo";
  var RE_DOC = /^FIC-\d{6}$/;
  var RE_TEL = /^FIC-\d{7}$/;

  var el = window.TC.el;
  var limpiar = window.TC.limpiar;

  var tabRegistro = document.getElementById("tab-registro");
  var tabConsulta = document.getElementById("tab-consulta");
  var panelRegistro = document.getElementById("panel-registro");
  var panelConsulta = document.getElementById("panel-consulta");
  var mensajesChat = document.getElementById("mensajes-chat");
  var zonaPaso = document.getElementById("zona-paso");
  var ayudaHumana = document.getElementById("ayuda-humana");
  var btnReiniciar = document.getElementById("btn-reiniciar-borrador");
  var formConsulta = document.getElementById("form-consulta");
  var inputCodigo = document.getElementById("input-codigo");
  var btnBorrarCodigo = document.getElementById("btn-borrar-codigo");
  var resultadoApoyo = document.getElementById("resultado-apoyo");

  var erroresSeguidos = 0;
  var codigoConsultado = "";
  var ultimoApoyo = null;
  var seleccionLlegada = null;
  var propuestaRelato = null;

  var OPCIONES_CIUDAD = [
    { valor: "pereira", texto: "Pereira" },
    { valor: "cali", texto: "Cali" },
    { valor: "manizales", texto: "Manizales" }
  ];

  var OPCIONES_NEGOCIO = [
    { valor: "comidas", texto: "Comidas" },
    { valor: "bebidas", texto: "Bebidas o jugos" },
    { valor: "abarrotes", texto: "Abarrotes o frutas" },
    { valor: "ropa", texto: "Ropa o calzado" },
    { valor: "otro", texto: "Otro negocio" }
  ];

  var OPCIONES_PERDIDA = [
    { valor: "puesto", texto: "Puesto o local" },
    { valor: "inventario", texto: "Mercancía o inventario" },
    { valor: "herramientas", texto: "Herramientas o equipos" },
    { valor: "varios", texto: "Varias de estas" }
  ];

  var OPCIONES_APOYO = [
    { valor: "capital_semilla", texto: "Capital semilla" },
    { valor: "insumos", texto: "Insumos o mercancía" },
    { valor: "arriendo", texto: "Apoyo de arriendo" }
  ];

  function borradorNuevo() {
    return {
      paso: 1,
      autoriza: null,
      ciudad: "",
      tipo_negocio: "",
      perdida: "",
      tipo_apoyo: "",
      nombre: "",
      barrio: "",
      documento: "",
      telefono: "",
      clave_idempotencia: window.TC.nuevaClaveIdempotencia("reg")
    };
  }

  function cargarBorrador() {
    try {
      var guardado = localStorage.getItem(CLAVE_BORRADOR);
      if (guardado) {
        var parsed = JSON.parse(guardado);
        if (parsed && typeof parsed === "object") {
          return Object.assign(borradorNuevo(), parsed);
        }
      }
    } catch (_) {}
    return borradorNuevo();
  }

  var borrador = cargarBorrador();

  function guardarBorrador() {
    try {
      localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador));
    } catch (_) {}
  }

  function mostrarMensaje(tipo, texto) {
    limpiar(mensajesChat);
    if (!texto) return;
    var clase = tipo === "exito" ? "mensaje-exito" : "mensaje-error";
    mensajesChat.appendChild(el("div", { className: clase, role: "alert" }, texto));
  }

  function registrarError(mensaje) {
    erroresSeguidos += 1;
    mostrarMensaje("error", mensaje);
    if (erroresSeguidos >= 2) {
      ayudaHumana.classList.remove("oculto");
    }
  }

  function limpiarErrores() {
    erroresSeguidos = 0;
    ayudaHumana.classList.add("oculto");
    limpiar(mensajesChat);
  }

  function cambiarPestana(cual) {
    limpiar(mensajesChat);
    var esRegistro = cual === "registro";
    tabRegistro.setAttribute("aria-selected", esRegistro ? "true" : "false");
    tabConsulta.setAttribute("aria-selected", esRegistro ? "false" : "true");
    panelRegistro.classList.toggle("oculto", !esRegistro);
    panelConsulta.classList.toggle("oculto", esRegistro);
  }

  function textoDeOpcion(lista, valor) {
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].valor === valor) return lista[i].texto;
    }
    return valor || "Sin dato";
  }

  function enfocarTitulo(contenedor) {
    if (!contenedor) return;
    var titulo = contenedor.querySelector("h2");
    if (titulo) {
      titulo.setAttribute("tabindex", "-1");
      titulo.focus();
    }
  }

  function crearListaOpciones(lista, valorActual, alElegir) {
    var contenedor = el("div", { className: "grupo-botones-columna" });
    for (var i = 0; i < lista.length; i++) {
      (function (item, idx) {
        var activo = item.valor === valorActual;
        var boton = el(
          "button",
          {
            type: "button",
            className: "btn btn-opcion" + (activo ? " btn-opcion-activa" : ""),
            onClick: function () {
              alElegir(item.valor);
            }
          },
          [
            el("span", { className: "opcion-numero" }, String(idx + 1)),
            el("span", {}, item.texto)
          ]
        );
        contenedor.appendChild(boton);
      })(lista[i], i);
    }
    return contenedor;
  }

  function botonAtras(pasoDestino) {
    return el("button", {
      type: "button",
      className: "btn btn-neutro",
      onClick: function () {
        limpiarErrores();
        borrador.paso = pasoDestino;
        guardarBorrador();
        dibujarPaso(true);
      }
    }, "Atrás");
  }

  function dibujarPaso(moverFoco) {
    limpiar(zonaPaso);

    if (borrador.paso === 1) {
      zonaPaso.appendChild(el("p", { className: "progreso-texto" }, "Paso 1 de 7 · Autorización"));
      zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "¿Autoriza guardar sus datos para este apoyo?"));
      zonaPaso.appendChild(el("p", {}, "Usamos sus datos solo para tramitar y verificar su apoyo."));
      zonaPaso.appendChild(el("p", {}, "Su nombre, documento y teléfono nunca se publican."));
      var botones = el("div", { className: "grupo-botones-columna" }, [
        el("button", {
          type: "button",
          className: "btn btn-opcion",
          onClick: function () {
            limpiarErrores();
            borrador.autoriza = true;
            borrador.paso = 2;
            guardarBorrador();
            dibujarPaso(true);
          }
        }, [
          el("span", { className: "opcion-numero" }, "1"),
          el("span", {}, "Sí, autorizo y quiero empezar")
        ]),
        el("button", {
          type: "button",
          className: "btn btn-opcion",
          onClick: function () {
            borrador.autoriza = false;
            guardarBorrador();
            mostrarMensaje("error", "Sin autorización no guardamos datos. Puede volver cuando quiera.");
          }
        }, [
          el("span", { className: "opcion-numero" }, "2"),
          el("span", {}, "No autorizo")
        ])
      ]);
      zonaPaso.appendChild(botones);
      if (moverFoco) enfocarTitulo(zonaPaso);
      return;
    }

    if (borrador.paso === 2) {
      zonaPaso.appendChild(el("p", { className: "progreso-texto" }, "Paso 2 de 7 · Ciudad"));
      zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "¿En qué ciudad tiene su negocio?"));
      zonaPaso.appendChild(crearListaOpciones(OPCIONES_CIUDAD, borrador.ciudad, function (v) {
        limpiarErrores();
        borrador.ciudad = v;
        borrador.paso = 3;
        guardarBorrador();
        dibujarPaso(true);
      }));
      zonaPaso.appendChild(el("div", { className: "grupo-botones" }, [botonAtras(1)]));
      if (moverFoco) enfocarTitulo(zonaPaso);
      return;
    }

    if (borrador.paso === 3) {
      zonaPaso.appendChild(el("p", { className: "progreso-texto" }, "Paso 3 de 7 · Negocio"));
      zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "¿Qué vende o hace su negocio?"));
      zonaPaso.appendChild(crearListaOpciones(OPCIONES_NEGOCIO, borrador.tipo_negocio, function (v) {
        limpiarErrores();
        borrador.tipo_negocio = v;
        borrador.paso = 4;
        guardarBorrador();
        dibujarPaso(true);
      }));
      zonaPaso.appendChild(el("div", { className: "grupo-botones" }, [botonAtras(2)]));
      if (moverFoco) enfocarTitulo(zonaPaso);
      return;
    }

    if (borrador.paso === 4) {
      zonaPaso.appendChild(el("p", { className: "progreso-texto" }, "Paso 4 de 7 · Afectación"));
      zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "¿Qué perdió con el sismo?"));
      zonaPaso.appendChild(crearListaOpciones(OPCIONES_PERDIDA, borrador.perdida, function (v) {
        limpiarErrores();
        borrador.perdida = v;
        borrador.paso = 5;
        guardarBorrador();
        dibujarPaso(true);
      }));
      zonaPaso.appendChild(el("div", { className: "grupo-botones" }, [botonAtras(3)]));
      if (moverFoco) enfocarTitulo(zonaPaso);
      return;
    }

    if (borrador.paso === 5) {
      zonaPaso.appendChild(el("p", { className: "progreso-texto" }, "Paso 5 de 7 · Tipo de apoyo"));
      zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "¿Qué tipo de apoyo solicita?"));
      zonaPaso.appendChild(crearListaOpciones(OPCIONES_APOYO, borrador.tipo_apoyo, function (v) {
        limpiarErrores();
        borrador.tipo_apoyo = v;
        borrador.paso = 6;
        guardarBorrador();
        dibujarPaso(true);
      }));
      zonaPaso.appendChild(el("div", { className: "grupo-botones" }, [botonAtras(4)]));
      if (moverFoco) enfocarTitulo(zonaPaso);
      return;
    }

    if (borrador.paso === 6) {
      zonaPaso.appendChild(el("p", { className: "progreso-texto" }, "Paso 6 de 7 · Sus datos"));
      zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "Escriba sus datos de contacto"));
      zonaPaso.appendChild(el("p", { className: "ayuda" }, "Use datos ficticios: FIC-000123 y FIC-3000001."));

      var form = el("form", {
        noValidate: true,
        onSubmit: function (ev) {
          ev.preventDefault();
          var nombre = inpNombre.value.trim();
          var barrio = inpBarrio.value.trim();
          var doc = inpDoc.value.trim().toUpperCase();
          var tel = inpTel.value.trim().toUpperCase();

          inpDoc.value = doc;
          inpTel.value = tel;
          borrador.nombre = nombre;
          borrador.barrio = barrio;
          borrador.documento = doc;
          borrador.telefono = tel;
          guardarBorrador();

          if (!nombre || !barrio || !doc || !tel) {
            registrarError("Complete nombre, barrio, documento y teléfono.");
            return;
          }
          if (!RE_DOC.test(doc)) {
            registrarError("El documento debe tener formato FIC-000123 (6 números).");
            inpDoc.focus();
            return;
          }
          if (!RE_TEL.test(tel)) {
            registrarError("El teléfono debe tener formato FIC-3000001 (7 números).");
            inpTel.focus();
            return;
          }
          limpiarErrores();
          borrador.paso = 7;
          guardarBorrador();
          dibujarPaso(true);
        }
      });

      var inpNombre = el("input", {
        id: "reg-nombre",
        type: "text",
        value: borrador.nombre,
        placeholder: "Rosa",
        onInput: function () { borrador.nombre = inpNombre.value; guardarBorrador(); }
      });
      var inpBarrio = el("input", {
        id: "reg-barrio",
        type: "text",
        value: borrador.barrio,
        placeholder: "Centro",
        onInput: function () { borrador.barrio = inpBarrio.value; guardarBorrador(); }
      });
      var inpDoc = el("input", {
        id: "reg-doc",
        type: "text",
        autocomplete: "off",
        autocapitalize: "characters",
        value: borrador.documento,
        placeholder: "FIC-000123",
        onInput: function () {
          borrador.documento = inpDoc.value.trim().toUpperCase();
          guardarBorrador();
        },
        onBlur: function () {
          inpDoc.value = inpDoc.value.trim().toUpperCase();
          borrador.documento = inpDoc.value;
          guardarBorrador();
        }
      });
      var inpTel = el("input", {
        id: "reg-tel",
        type: "text",
        autocomplete: "off",
        autocapitalize: "characters",
        value: borrador.telefono,
        placeholder: "FIC-3000001",
        onInput: function () {
          borrador.telefono = inpTel.value.trim().toUpperCase();
          guardarBorrador();
        },
        onBlur: function () {
          inpTel.value = inpTel.value.trim().toUpperCase();
          borrador.telefono = inpTel.value;
          guardarBorrador();
        }
      });

      form.appendChild(el("div", { className: "campo" }, [
        el("label", { htmlFor: "reg-nombre" }, "Nombre"),
        inpNombre
      ]));
      form.appendChild(el("div", { className: "campo" }, [
        el("label", { htmlFor: "reg-barrio" }, "Barrio o sector"),
        inpBarrio
      ]));
      form.appendChild(el("div", { className: "campo" }, [
        el("label", { htmlFor: "reg-doc" }, "Documento ficticio (FIC-000123)"),
        inpDoc
      ]));
      form.appendChild(el("div", { className: "campo" }, [
        el("label", { htmlFor: "reg-tel" }, "Teléfono ficticio (FIC-3000001)"),
        inpTel
      ]));
      form.appendChild(el("p", { className: "ayuda" }, "Su avance se guarda automáticamente en este celular."));
      form.appendChild(el("div", { className: "grupo-botones" }, [
        botonAtras(5),
        el("button", { type: "submit", className: "btn" }, "Revisar mis datos")
      ]));
      zonaPaso.appendChild(form);
      if (moverFoco) enfocarTitulo(zonaPaso);
      return;
    }

    if (borrador.paso === 7) {
      var docNormalizado = (borrador.documento || "").trim().toUpperCase();
      var telNormalizado = (borrador.telefono || "").trim().toUpperCase();
      borrador.documento = docNormalizado;
      borrador.telefono = telNormalizado;
      guardarBorrador();

      zonaPaso.appendChild(el("p", { className: "progreso-texto" }, "Paso 7 de 7 · Confirmar"));
      zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "Revise sus datos antes de enviar"));

      var lista = el("dl", { className: "ficha-datos" }, [
        datoFicha("Ciudad", textoDeOpcion(OPCIONES_CIUDAD, borrador.ciudad)),
        datoFicha("Barrio", borrador.barrio),
        datoFicha("Negocio", textoDeOpcion(OPCIONES_NEGOCIO, borrador.tipo_negocio)),
        datoFicha("Pérdida", textoDeOpcion(OPCIONES_PERDIDA, borrador.perdida)),
        datoFicha("Apoyo", textoDeOpcion(OPCIONES_APOYO, borrador.tipo_apoyo)),
        datoFicha("Nombre", borrador.nombre),
        datoFicha("Documento", docNormalizado),
        datoFicha("Teléfono", telNormalizado)
      ]);
      zonaPaso.appendChild(lista);

      var btnEnviar = el("button", {
        type: "button",
        className: "btn",
        onClick: async function () {
          if (!RE_DOC.test(docNormalizado) || !RE_TEL.test(telNormalizado)) {
            registrarError("Revise el documento (FIC-000123) y el teléfono (FIC-3000001).");
            return;
          }
          btnEnviar.disabled = true;
          btnEnviar.textContent = "Enviando...";
          limpiar(mensajesChat);
          try {
            var res = await window.API.crearSolicitud({
              autoriza: true,
              nombre: borrador.nombre.trim(),
              documento: docNormalizado,
              telefono: telNormalizado,
              ciudad: borrador.ciudad,
              barrio: borrador.barrio.trim(),
              tipo_negocio: borrador.tipo_negocio,
              perdida: borrador.perdida,
              tipo_apoyo: borrador.tipo_apoyo,
              clave_idempotencia: borrador.clave_idempotencia
            });
            limpiarErrores();
            try {
              localStorage.setItem(CLAVE_CODIGO, res.codigo);
              localStorage.removeItem(CLAVE_BORRADOR);
            } catch (_) {}
            borrador = borradorNuevo();
            dibujarExitoRegistro(res);
          } catch (err) {
            btnEnviar.disabled = false;
            btnEnviar.textContent = "Enviar solicitud";
            registrarError(err.mensaje || "No pudimos enviar su solicitud. Intente de nuevo.");
          }
        }
      }, "Enviar solicitud");

      zonaPaso.appendChild(el("div", { className: "grupo-botones" }, [
        botonAtras(6),
        btnEnviar
      ]));
      if (moverFoco) enfocarTitulo(zonaPaso);
    }
  }

  function dibujarExitoRegistro(res) {
    limpiar(zonaPaso);
    zonaPaso.appendChild(el("span", { className: "insignia insignia-confirmada" }, window.TC.etiquetaEstado(res.estado)));
    zonaPaso.appendChild(el("h2", { tabindex: "-1" }, "Solicitud registrada"));
    zonaPaso.appendChild(el("p", {}, res.mensaje || "Guarde este código para consultar su avance."));
    zonaPaso.appendChild(el("div", { className: "codigo-caja", "aria-label": "Código de consulta" }, res.codigo));
    zonaPaso.appendChild(el("p", {}, "Anote este código. No lo pierda."));
    zonaPaso.appendChild(el("div", { className: "grupo-botones" }, [
      el("button", {
        type: "button",
        className: "btn btn-ancho",
        onClick: function () {
          inputCodigo.value = res.codigo;
          cambiarPestana("consulta");
          ejecutarConsulta(res.codigo);
        }
      }, "Consultar mi apoyo ahora")
    ]));
    enfocarTitulo(zonaPaso);
  }

  function datoFicha(titulo, valor) {
    return el("div", { className: "ficha-dato" }, [
      el("dt", {}, titulo),
      el("dd", {}, valor || "Sin dato")
    ]);
  }

  /* Consulta y vistas de Mi Apoyo */
  async function ejecutarConsulta(codigo) {
    var limpio = (codigo || "").trim().toUpperCase();
    if (!limpio) {
      mostrarMensaje("error", "Escriba su código de consulta.");
      return;
    }
    inputCodigo.value = limpio;
    limpiar(mensajesChat);
    limpiar(resultadoApoyo);
    resultadoApoyo.appendChild(el("p", {}, "Consultando su apoyo..."));
    try {
      var data = await window.API.consultarMiApoyo(limpio);
      codigoConsultado = limpio;
      ultimoApoyo = data;
      seleccionLlegada = null;
      propuestaRelato = null;
      try {
        localStorage.setItem(CLAVE_CODIGO, limpio);
      } catch (_) {}
      dibujarApoyo(data);
    } catch (err) {
      limpiar(resultadoApoyo);
      mostrarMensaje("error", err.mensaje || "No encontramos ese código. Revíselo.");
    }
  }

  function dibujarApoyo(data) {
    limpiar(resultadoApoyo);

    /* 1. Resumen del estado */
    var esDisputa = data.estado_entrega === "en_disputa" || (data.caso && data.caso.estado !== "resuelto");
    var claseEstado = esDisputa
      ? "insignia insignia-disputa"
      : (data.estado_entrega === "confirmada" || data.estado === "aprobada")
        ? "insignia insignia-confirmada"
        : "insignia insignia-primaria";

    var resumen = el("section", { className: "tarjeta" }, [
      el("div", { className: "grupo-botones" }, [
        el("span", { className: claseEstado }, "Solicitud: " + window.TC.etiquetaEstado(data.estado)),
        data.estado_entrega
          ? el("span", { className: esDisputa ? "insignia insignia-disputa" : "insignia insignia-primaria" }, "Entrega: " + window.TC.etiquetaEstado(data.estado_entrega))
          : null
      ]),
      el("h2", { style: "margin-top:0.6rem" }, data.mensaje || "Estado de su apoyo"),
      data.que_sigue ? el("p", {}, data.que_sigue) : null,
      data.estado === "no_aprobada" && data.motivo
        ? el("p", {}, [
            el("strong", {}, "Motivo: "),
            data.motivo
          ])
        : null,
      data.valor_aprobado != null
        ? el("p", {}, [
            el("strong", {}, "Valor aprobado: "),
            window.TC.formatoPesos(data.valor_aprobado)
          ])
        : null,
      data.estado_entrega === "por_retirar" && data.vence
        ? el("p", {}, [
            el("strong", {}, "Vence: "),
            window.TC.formatoFecha(data.vence)
          ])
        : null,
      !data.codigo_entrega && data.estado_entrega === "por_retirar" && data.numero_entrega != null
        ? el("p", {}, [
            el("strong", {}, "Diga este número en el punto: "),
            "Entrega #" + data.numero_entrega
          ])
        : null
    ]);
    resultadoApoyo.appendChild(resumen);

    /* 2. Aviso del valor preparado ANTES de mostrar el codigo (RF16) */
    var tieneAlertaPrep = Boolean(data.entrega_preparada && data.entrega_preparada.alerta);
    if (data.entrega_preparada) {
      var prep = data.entrega_preparada;
      var esMenor = tieneAlertaPrep || (data.valor_aprobado != null && prep.valor < data.valor_aprobado);
      var tarjetaPrep = el("section", { className: esMenor ? "tarjeta tarjeta-aviso" : "tarjeta tarjeta-primaria" }, [
        el("h2", {}, "Revise el valor antes de dar su código"),
        el("p", {}, [
          el("strong", {}, "Valor que van a registrar: "),
          window.TC.formatoPesos(prep.valor)
        ]),
        prep.lugar
          ? el("p", {}, [el("strong", {}, "Lugar: "), prep.lugar])
          : null,
        esMenor
          ? el("p", {}, el("strong", {}, prep.alerta || "Es menos de lo aprobado. No dé el código todavía."))
          : el("p", {}, "El valor coincide con lo aprobado.")
      ]);
      resultadoApoyo.appendChild(tarjetaPrep);
    }

    /* 3. Codigo de entrega de un solo uso (RF6) */
    if (data.codigo_entrega) {
      var tarjetaCodigo = el("section", { className: "tarjeta tarjeta-primaria" });
      tarjetaCodigo.appendChild(el("h2", {}, "Su código de entrega"));

      if (data.numero_entrega != null) {
        tarjetaCodigo.appendChild(el("p", {}, [
          el("strong", {}, "Diga este número en el punto: "),
          "Entrega #" + data.numero_entrega
        ]));
      }

      var cajaCodigo = el("div", {
        className: "codigo-caja",
        tabindex: "-1",
        "aria-label": "Código de entrega de un solo uso"
      }, data.codigo_entrega);

      var contenidoCodigo = el("div", { className: tieneAlertaPrep ? "oculto" : "" }, [
        el("p", {}, el("strong", {}, "Dé este código solo cuando tenga la ayuda en la mano.")),
        cajaCodigo,
        el("p", { className: "ayuda", style: "margin-bottom:0" }, "Este código sirve una sola vez. Nadie le puede cobrar.")
      ]);

      if (tieneAlertaPrep) {
        tarjetaCodigo.appendChild(el("p", {}, "Hay un aviso sobre el valor. Revise antes de mostrar su código."));
        var btnVerCodigo = el("button", {
          type: "button",
          className: "btn btn-secundario btn-ancho",
          onClick: function () {
            contenidoCodigo.classList.remove("oculto");
            btnVerCodigo.classList.add("oculto");
            cajaCodigo.focus();
          }
        }, "Ver mi código de todas formas");
        tarjetaCodigo.appendChild(btnVerCodigo);
      }

      tarjetaCodigo.appendChild(contenidoCodigo);
      resultadoApoyo.appendChild(tarjetaCodigo);
    }

    /* 4. Pregunta "¿Le llego?" (RF8) */
    var muestraPreguntaLlegada = Boolean(data.preguntar_llegada || data.estado_entrega === "reportada");
    if (muestraPreguntaLlegada) {
      resultadoApoyo.appendChild(construirBloqueLlegada(data, false));
    }

    /* 4b. Si ya esta confirmada y no hay caso, enlace discreto para reportar problema */
    if (!muestraPreguntaLlegada && data.estado_entrega === "confirmada" && !data.caso) {
      var zonaReclamoConfirmada = el("div", { className: "oculto" });
      var abierto = false;
      var btnProblema = el("button", {
        type: "button",
        className: "enlace-discreto",
        "aria-expanded": "false",
        onClick: function () {
          abierto = !abierto;
          btnProblema.setAttribute("aria-expanded", abierto ? "true" : "false");
          if (abierto) {
            limpiar(zonaReclamoConfirmada);
            zonaReclamoConfirmada.appendChild(construirBloqueLlegada(data, true));
            zonaReclamoConfirmada.classList.remove("oculto");
            enfocarTitulo(zonaReclamoConfirmada);
          } else {
            zonaReclamoConfirmada.classList.add("oculto");
          }
        }
      }, "Tengo un problema con mi entrega");
      resultadoApoyo.appendChild(el("div", { className: "fila-discreta" }, [btnProblema]));
      resultadoApoyo.appendChild(zonaReclamoConfirmada);
    }

    /* 5. Seguimiento del caso en disputa (RF8 / RF19) */
    if (data.caso) {
      resultadoApoyo.appendChild(construirBloqueCaso(data.caso));
    }

    /* 6. Pasaporte del Apoyo (RF15) */
    if (Array.isArray(data.pasaporte) && data.pasaporte.length > 0) {
      var nombresPaso = {
        solicitud: "Solicitud",
        decision: "Decisión",
        entrega: "Entrega",
        confirmacion: "Confirmación",
        cierre: "Cierre"
      };
      var listaPasos = el("ol", { className: "pasaporte" });
      for (var i = 0; i < data.pasaporte.length; i++) {
        var p = data.pasaporte[i];
        listaPasos.appendChild(el("li", { className: "pasaporte-item" }, [
          el("strong", {}, nombresPaso[p.paso] || p.paso || "Paso"),
          el("span", { className: "pasaporte-fecha" }, window.TC.formatoFecha(p.fecha)),
          el("p", { style: "margin-bottom:0" }, p.texto || "")
        ]));
      }
      resultadoApoyo.appendChild(el("section", { className: "tarjeta" }, [
        el("h2", {}, "Pasaporte del Apoyo"),
        el("p", { className: "ayuda" }, "Cada paso de su apoyo con su fecha."),
        listaPasos
      ]));
    }
  }

  function construirBloqueLlegada(data, soloReclamo) {
    var seccion = el("section", { className: "tarjeta tarjeta-primaria" });
    seccion.appendChild(el("h2", { tabindex: "-1" }, soloReclamo ? "¿Qué problema tuvo con su entrega?" : "¿Le llegó su apoyo?"));

    if (data && data.valor_reportado != null) {
      seccion.appendChild(el("p", {}, el("strong", {},
        "La entidad dice que le entregó " + window.TC.formatoPesos(data.valor_reportado) + "."
      )));
    }
    seccion.appendChild(el("p", {}, "Elija una opción. Reclamar nunca le quita el apoyo."));

    var zonaDetalle = el("div", { style: "margin-top:0.85rem" });

    var opciones = soloReclamo
      ? [
          { id: "parcial", num: "1", texto: "Solo una parte" },
          { id: "no", num: "2", texto: "No me llegó" },
          { id: "cobro", num: "3", texto: "Me cobraron por entregarlo" }
        ]
      : [
          { id: "si", num: "1", texto: "Sí, completo" },
          { id: "parcial", num: "2", texto: "Solo una parte" },
          { id: "no", num: "3", texto: "No me llegó" },
          { id: "cobro", num: "4", texto: "Me cobraron por entregarlo" }
        ];

    var listaBotones = el("div", { className: "grupo-botones-columna" });
    var botonesRefs = [];

    function seleccionar(id) {
      seleccionLlegada = id;
      for (var j = 0; j < botonesRefs.length; j++) {
        var activo = botonesRefs[j].id === id;
        botonesRefs[j].nodo.className = "btn btn-opcion" + (activo ? " btn-opcion-activa" : "");
      }
      dibujarDetalleLlegada(zonaDetalle, id);
    }

    for (var i = 0; i < opciones.length; i++) {
      (function (op) {
        var b = el("button", {
          type: "button",
          className: "btn btn-opcion",
          onClick: function () { seleccionar(op.id); }
        }, [
          el("span", { className: "opcion-numero" }, op.num),
          el("span", {}, op.texto)
        ]);
        botonesRefs.push({ id: op.id, nodo: b });
        listaBotones.appendChild(b);
      })(opciones[i]);
    }

    seccion.appendChild(listaBotones);
    seccion.appendChild(zonaDetalle);

    /* Opcion secundaria: escribir relato con interpretacion y confirmacion */
    var detallesRelato = el("details", {}, [
      el("summary", {}, "Prefiero escribir lo que pasó")
    ]);
    var txtRelato = el("textarea", {
      id: soloReclamo ? "relato-texto-reclamo" : "relato-texto",
      placeholder: "Ejemplo: me llegó solo la mitad y me cobraron 50 mil"
    });
    var zonaPropuesta = el("div", { style: "margin-top:0.75rem" });
    var btnInterpretar = el("button", {
      type: "button",
      className: "btn btn-secundario",
      onClick: async function () {
        var texto = txtRelato.value.trim();
        if (!texto) {
          mostrarMensaje("error", "Escriba qué pasó o use los botones.");
          return;
        }
        btnInterpretar.disabled = true;
        limpiar(zonaPropuesta);
        try {
          var prop = await window.API.interpretarRelato(codigoConsultado, texto);
          propuestaRelato = prop;
          dibujarPropuestaRelato(zonaPropuesta, prop);
        } catch (err) {
          mostrarMensaje("error", (err.mensaje || "No se pudo interpretar el texto.") + " Use los botones.");
        } finally {
          btnInterpretar.disabled = false;
        }
      }
    }, "Entender mi relato");

    detallesRelato.appendChild(el("div", { className: "campo", style: "margin-top:0.65rem" }, [
      el("label", { htmlFor: soloReclamo ? "relato-texto-reclamo" : "relato-texto" }, "Cuente con sus palabras qué pasó"),
      txtRelato
    ]));
    detallesRelato.appendChild(btnInterpretar);
    detallesRelato.appendChild(zonaPropuesta);
    seccion.appendChild(detallesRelato);

    return seccion;
  }

  function dibujarDetalleLlegada(contenedor, modo) {
    limpiar(contenedor);

    if (modo === "si") {
      contenedor.appendChild(el("button", {
        type: "button",
        className: "btn btn-ancho",
        onClick: function () {
          enviarTestimonioFinal({
            canal: "boton",
            recibio: "si",
            valor_recibido: null,
            le_cobraron: false,
            valor_cobrado: null
          });
        }
      }, "Confirmar que llegó completo"));
      return;
    }

    var form = el("form", { noValidate: true });
    var inpRecibido = null;
    var inpCobro = null;
    var chkCobro = null;
    var selLlegadaConCobro = null;

    if (modo === "parcial") {
      inpRecibido = el("input", { id: "inp-valor-recibido", type: "number", min: "0", step: "1000", placeholder: "500000" });
      form.appendChild(el("div", { className: "campo" }, [
        el("label", { htmlFor: "inp-valor-recibido" }, "¿Cuánto dinero recibió? (en pesos)"),
        inpRecibido
      ]));
      chkCobro = el("input", { id: "chk-cobro-parcial", type: "checkbox" });
      var campoValCobro = el("div", { className: "campo oculto" });
      inpCobro = el("input", { id: "inp-valor-cobro-parcial", type: "number", min: "0", step: "1000", placeholder: "50000" });
      campoValCobro.appendChild(el("label", { htmlFor: "inp-valor-cobro-parcial" }, "¿Cuánto le cobraron? (en pesos)"));
      campoValCobro.appendChild(inpCobro);
      chkCobro.addEventListener("change", function () {
        campoValCobro.classList.toggle("oculto", !chkCobro.checked);
      });
      form.appendChild(el("label", { className: "opcion-check" }, [chkCobro, "También me cobraron por entregarlo"]));
      form.appendChild(campoValCobro);
    }

    if (modo === "no") {
      chkCobro = el("input", { id: "chk-cobro-no", type: "checkbox" });
      var campoValCobroNo = el("div", { className: "campo oculto" });
      inpCobro = el("input", { id: "inp-valor-cobro-no", type: "number", min: "0", step: "1000", placeholder: "50000" });
      campoValCobroNo.appendChild(el("label", { htmlFor: "inp-valor-cobro-no" }, "¿Cuánto le cobraron? (en pesos)"));
      campoValCobroNo.appendChild(inpCobro);
      chkCobro.addEventListener("change", function () {
        campoValCobroNo.classList.toggle("oculto", !chkCobro.checked);
      });
      form.appendChild(el("label", { className: "opcion-check" }, [chkCobro, "Me pidieron dinero por entregarlo"]));
      form.appendChild(campoValCobroNo);
    }

    if (modo === "cobro") {
      inpCobro = el("input", { id: "inp-valor-cobro", type: "number", min: "0", step: "1000", placeholder: "50000" });
      form.appendChild(el("div", { className: "campo" }, [
        el("label", { htmlFor: "inp-valor-cobro" }, "¿Cuánto le cobraron? (en pesos)"),
        inpCobro
      ]));
      selLlegadaConCobro = el("select", { id: "sel-llego-cobro" }, [
        el("option", { value: "si" }, "Sí, llegó completa"),
        el("option", { value: "parcial" }, "Llegó solo una parte"),
        el("option", { value: "no" }, "No me llegó")
      ]);
      var campoParcialCobro = el("div", { className: "campo oculto" });
      inpRecibido = el("input", { id: "inp-recibido-cobro", type: "number", min: "0", step: "1000", placeholder: "500000" });
      campoParcialCobro.appendChild(el("label", { htmlFor: "inp-recibido-cobro" }, "¿Cuánto dinero recibió? (en pesos)"));
      campoParcialCobro.appendChild(inpRecibido);
      selLlegadaConCobro.addEventListener("change", function () {
        campoParcialCobro.classList.toggle("oculto", selLlegadaConCobro.value !== "parcial");
      });
      form.appendChild(el("div", { className: "campo" }, [
        el("label", { htmlFor: "sel-llego-cobro" }, "¿La ayuda le llegó?"),
        selLlegadaConCobro
      ]));
      form.appendChild(campoParcialCobro);
    }

    form.appendChild(el("button", { type: "submit", className: "btn btn-disputa btn-ancho" }, "Enviar mi respuesta"));

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var recibio = modo === "cobro" ? selLlegadaConCobro.value : modo;
      var leCobraron = modo === "cobro" ? true : Boolean(chkCobro && chkCobro.checked);
      var valorRecibido = null;
      var valorCobrado = null;

      if (recibio === "parcial") {
        var nRec = parseInt(inpRecibido.value, 10);
        if (isNaN(nRec) || nRec < 0) {
          mostrarMensaje("error", "Escriba cuánto dinero recibió.");
          return;
        }
        valorRecibido = nRec;
      } else if (recibio === "no") {
        valorRecibido = 0;
      }

      if (leCobraron) {
        var nCob = parseInt(inpCobro.value, 10);
        if (isNaN(nCob) || nCob <= 0) {
          mostrarMensaje("error", "Escriba cuánto le cobraron.");
          return;
        }
        valorCobrado = nCob;
      }

      enviarTestimonioFinal({
        canal: "boton",
        recibio: recibio,
        valor_recibido: valorRecibido,
        le_cobraron: leCobraron,
        valor_cobrado: valorCobrado
      });
    });

    contenedor.appendChild(form);
  }

  function dibujarPropuestaRelato(contenedor, prop) {
    limpiar(contenedor);
    var resumen = "Recibió: " + (prop.recibio || "sin precisar") + ".";
    if (prop.valor_recibido != null) {
      resumen += " Valor recibido: " + window.TC.formatoPesos(prop.valor_recibido) + ".";
    }
    if (prop.le_cobraron) {
      resumen += " Cobro reportado: " + window.TC.formatoPesos(prop.valor_cobrado) + ".";
    }
    contenedor.appendChild(el("div", { className: "tarjeta tarjeta-aviso" }, [
      el("p", {}, el("strong", {}, "Le entendí esto. ¿Es correcto?")),
      el("p", {}, resumen),
      el("div", { className: "grupo-botones" }, [
        el("button", {
          type: "button",
          className: "btn",
          onClick: function () {
            enviarTestimonioFinal({
              canal: "texto",
              recibio: prop.recibio,
              valor_recibido: prop.valor_recibido,
              le_cobraron: Boolean(prop.le_cobraron),
              valor_cobrado: prop.valor_cobrado
            });
          }
        }, "Sí, es correcto"),
        el("button", {
          type: "button",
          className: "btn btn-neutro",
          onClick: function () {
            propuestaRelato = null;
            limpiar(contenedor);
          }
        }, "No, usar botones")
      ])
    ]));
  }

  async function enviarTestimonioFinal(datos) {
    limpiar(mensajesChat);
    try {
      await window.API.enviarTestimonio(codigoConsultado, datos);
      mostrarMensaje("exito", "Guardamos su respuesta.");
      await ejecutarConsulta(codigoConsultado);
    } catch (err) {
      mostrarMensaje("error", err.mensaje || "No se pudo guardar su respuesta.");
    }
  }

  function construirBloqueCaso(caso) {
    var estaResuelto = caso.estado === "resuelto";
    var caja = el("section", { className: estaResuelto ? "tarjeta tarjeta-confirmada" : "tarjeta tarjeta-disputa" });

    caja.appendChild(el("span", { className: estaResuelto ? "insignia insignia-confirmada" : "insignia insignia-disputa" },
      "Caso #" + caso.id + " · " + window.TC.etiquetaEstado(caso.estado)
    ));
    caja.appendChild(el("h2", { style: "margin-top:0.5rem" }, "Seguimiento de su caso"));

    var motivos = Array.isArray(caso.que_no_coincide) ? caso.que_no_coincide : [];
    if (motivos.length > 0) {
      var ul = el("ul");
      for (var i = 0; i < motivos.length; i++) {
        ul.appendChild(el("li", {}, window.TC.etiquetaMotivo(motivos[i])));
      }
      caja.appendChild(ul);
    }

    var quienPruebaTexto = caso.quien_prueba === "entidad"
      ? "La entidad debe probar la entrega."
      : "Se revisan pruebas de ambas partes.";

    var itemsCaso = [
      datoFicha("Valor reportado", window.TC.formatoPesos(caso.valor_reportado)),
      datoFicha("Valor confirmado", window.TC.formatoPesos(caso.valor_confirmado)),
      datoFicha("Quién aporta pruebas", quienPruebaTexto),
      datoFicha("Prueba que falta", caso.prueba_que_falta || "Por revisar"),
      datoFicha("Responsable", caso.responsable || "Equipo gestor"),
      datoFicha("Fecha límite", window.TC.formatoFecha(caso.fecha_limite))
    ];
    if (caso.le_cobraron) {
      itemsCaso.push(datoFicha("Cobro reportado", window.TC.formatoPesos(caso.valor_cobrado)));
    }
    caja.appendChild(el("dl", { className: "ficha-datos" }, itemsCaso));

    if (caso.respuesta) {
      var soporte = caso.prueba_aportada || caso.prueba;
      caja.appendChild(el("div", { className: "tarjeta" }, [
        el("h3", {}, "Respuesta de la entidad"),
        el("p", {}, caso.respuesta),
        soporte
          ? el("p", {}, [el("strong", {}, "Soporte aportado: "), soporte])
          : null
      ]));
    }

    if (caso.estado === "respondido") {
      caja.appendChild(el("p", {}, el("strong", {}, "¿Está de acuerdo con esta respuesta?")));
      caja.appendChild(el("div", { className: "grupo-botones" }, [
        el("button", {
          type: "button",
          className: "btn",
          onClick: function () { decidirSobreRespuesta(true); }
        }, "Acepto esta respuesta"),
        el("button", {
          type: "button",
          className: "btn btn-disputa",
          onClick: function () { decidirSobreRespuesta(false); }
        }, "No estoy de acuerdo, pedir un tercero")
      ]));
    }

    if (caso.decision) {
      var esAcuerdo = caso.decision === "acuerdo";
      caja.appendChild(el("div", { className: "tarjeta" }, [
        el("h3", {}, esAcuerdo ? "Resultado del caso" : "Decisión del tercero"),
        el("p", {}, el("strong", {}, esAcuerdo ? "Cerrado por acuerdo" : window.TC.etiquetaEstado(caso.decision))),
        caso.motivo_decision ? el("p", {}, caso.motivo_decision) : null
      ]));
    }

    return caja;
  }

  async function decidirSobreRespuesta(acepta) {
    limpiar(mensajesChat);
    try {
      await window.API.responderCasoComerciante(codigoConsultado, acepta);
      mostrarMensaje("exito", acepta ? "El caso quedó cerrado con su acuerdo." : "Su caso pasó a un tercero.");
      await ejecutarConsulta(codigoConsultado);
    } catch (err) {
      mostrarMensaje("error", err.mensaje || "No se pudo guardar su decisión.");
    }
  }

  /* Eventos iniciales */
  tabRegistro.addEventListener("click", function () { cambiarPestana("registro"); });
  tabConsulta.addEventListener("click", function () { cambiarPestana("consulta"); });

  btnReiniciar.addEventListener("click", function () {
    limpiarErrores();
    borrador = borradorNuevo();
    guardarBorrador();
    dibujarPaso(true);
    mostrarMensaje("exito", "Empezamos desde el paso 1.");
  });

  formConsulta.addEventListener("submit", function (ev) {
    ev.preventDefault();
    ejecutarConsulta(inputCodigo.value);
  });

  btnBorrarCodigo.addEventListener("click", function () {
    try {
      localStorage.removeItem(CLAVE_CODIGO);
    } catch (_) {}
    inputCodigo.value = "";
    codigoConsultado = "";
    limpiar(resultadoApoyo);
    mostrarMensaje("exito", "Borramos el código guardado en este celular.");
  });

  try {
    var codigoPrevio = localStorage.getItem(CLAVE_CODIGO);
    if (codigoPrevio) {
      inputCodigo.value = codigoPrevio;
    }
  } catch (_) {}

  dibujarPaso(false);
})();
