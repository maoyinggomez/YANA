/* YANA: piezas del ingreso. Casillas de código, SMS de prueba, cara o huella, y QR. */
(function () {
  "use strict";
  const { el } = window.TC, API = window.API;
  const guardado = {
    leer(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    poner(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
    quitar(k) { try { localStorage.removeItem(k); } catch (_) {} }
  };

  /* Al completar los números se envía solo */
  function cifras(o) {
    const c = el("input", { type: o.secreto ? "password" : "text", inputmode: o.teclado ? "none" : "numeric", maxlength: String(o.n), className: "digitos", "aria-label": o.etiqueta,
      placeholder: o.pesos ? "$" : "•".repeat(o.n), autocomplete: o.secreto ? (o.nueva ? "new-password" : "current-password") : "one-time-code" });
    const nodo = el("div", { className: "casillas" + (o.teclado ? " con-teclado" : "") + (o.n > 6 ? " largas" : "") }, c);
    const revisar = async (fin) => {
      c.value = c.value.replace(/\D/g, "").slice(0, o.n);
      if ((o.pesos ? fin !== true : c.value.length !== o.n) || c.readOnly) return;
      c.readOnly = true;
      try { await o.listo(c.value); } finally { c.readOnly = false; }
    };
    c.addEventListener("input", revisar);
    /* Teclado como el de marcar: el mismo orden que el celular */
    if (o.teclado) {
      const tecla = (t, f, clase, nombre) => { const b = el("button", { type: "button", className: "tecla " + (clase || ""), "aria-label": nombre || t }, t); b.addEventListener("click", f); return b; };
      const marcar = (n) => () => { if (!c.readOnly && c.value.length < o.n) { c.value += n; revisar(); } };
      nodo.appendChild(el("div", { className: "teclado" }, "123456789".split("").map((n) => tecla(n, marcar(n))).concat([
        tecla("⌫", () => { if (!c.readOnly) c.value = c.value.slice(0, -1); }, "borrar", "Borrar"), tecla("0", marcar("0")),
        o.pesos ? tecla("✔", () => revisar(true), "ok", "Listo") : el("span", {})])));
    }
    nodo.vaciar = () => { c.value = ""; c.focus(); };
    nodo.llenar = (v) => { c.value = v; return revisar(); };
    nodo.enfocar = () => c.focus({ preventScroll: true });
    setTimeout(nodo.enfocar, 60);
    return nodo;
  }

  /* No hay proveedor de mensajes: se muestra como una notificación y se dice que es de prueba */
  function quitarSms() { const v = document.querySelector(".sms"); if (v) v.remove(); }
  function smsPrueba(texto, llenar) {
    quitarSms();
    const b = el("button", { type: "button", className: "sms" }, [el("span", { className: "suave chico" }, "Mensaje de texto simulado"), el("b", {}, texto), el("span", { className: "chico" }, "Toque aquí para usar el código")]);
    b.addEventListener("click", () => { quitarSms(); llenar(texto.match(/\d{6}/)[0]); });
    document.body.appendChild(b);
  }

  /* ---------- cara o huella (llave de acceso del equipo) ---------- */
  const a64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_");
  const de64 = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const texto = (t) => new TextEncoder().encode(t);
  const K = (quien) => "yana_rostro_" + quien;
  async function pedirAlEquipo(f) {
    try { return await f(); } catch (e) {
      throw Object.assign(new Error(), { mensaje: e && e.name === "NotAllowedError" ? "No se completó. Intente de nuevo o use su clave." : "Este equipo no pudo hacerlo. Use su clave." });
    }
  }
  const rostro = {
    guardado: (quien) => (window.PublicKeyCredential ? guardado.leer(K(quien)) : null),
    ahoraNo: (quien) => guardado.poner(K(quien) + "_no", "1"),
    async ofrecer(quien) {
      if (!window.PublicKeyCredential || guardado.leer(K(quien)) || guardado.leer(K(quien) + "_no")) return false;
      try { return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (_) { return false; }
    },
    async activar(quien, token) {
      const r = await API.rostro("crear", {}, token);
      const c = await pedirAlEquipo(() => navigator.credentials.create({ publicKey: {
        challenge: texto(r.reto), rp: { name: "YANA" }, user: { id: texto(r.usuario), name: r.nombre, displayName: r.nombre },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" }, timeout: 60000 } }));
      const id = a64(c.rawId);
      await API.rostro("guardar", { reto: r.reto, id, clave_publica: a64(c.response.getPublicKey()), datos: a64(c.response.getAuthenticatorData()), cliente: a64(c.response.clientDataJSON) }, token);
      guardado.poner(K(quien), id);
    },
    async entrar(quien) {
      const id = guardado.leer(K(quien));
      const r = await API.rostro("entrar");
      const c = await pedirAlEquipo(() => navigator.credentials.get({ publicKey: {
        challenge: texto(r.reto), allowCredentials: [{ type: "public-key", id: de64(id) }], userVerification: "required", timeout: 60000 } }));
      try {
        return await API.rostro("verificar", { reto: r.reto, id, datos: a64(c.response.authenticatorData), cliente: a64(c.response.clientDataJSON), firma: a64(c.response.signature) });
      } catch (e) { if (e.codigo === "rostro_invalido") guardado.quitar(K(quien)); throw e; }
    }
  };

  /* ---------- QR versión 5, corrección L: hasta 106 letras. Se dibuja aquí: la llave no sale a otro sitio ---------- */
  function matriz(t) {
    const N = 37, DATOS = 108, EC = 26, b = [...texto(t)];
    if (b.length > 106) throw new Error("Texto muy largo para el QR");
    let bits = "0100" + b.length.toString(2).padStart(8, "0") + b.map((x) => x.toString(2).padStart(8, "0")).join("") + "0000";
    const cod = bits.match(/.{8}/g).map((x) => parseInt(x, 2));
    for (let i = 0; cod.length < DATOS; i++) cod.push(i % 2 ? 0x11 : 0xec);
    const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
    const gen = Array(EC).fill(0); gen[EC - 1] = 1;
    for (let i = 0, raiz = 1; i < EC; i++, raiz = mul(raiz, 2)) for (let j = 0; j < EC; j++) gen[j] = mul(gen[j], raiz) ^ (gen[j + 1] || 0);
    const resto = Array(EC).fill(0);
    cod.forEach((x) => { const f = x ^ resto.shift(); resto.push(0); gen.forEach((g, i) => { resto[i] ^= mul(g, f); }); });
    bits = cod.concat(resto).map((x) => x.toString(2).padStart(8, "0")).join("");
    const m = Array.from({ length: N }, () => Array(N).fill(null));
    const pon = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) m[y][x] = v ? 1 : 0; };
    for (let i = 0; i < N; i++) { pon(6, i, i % 2 === 0); pon(i, 6, i % 2 === 0); }
    [[3, 3], [N - 4, 3], [3, N - 4]].forEach(([cx, cy]) => { for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); pon(cx + x, cy + y, d !== 2 && d !== 4); } });
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) pon(30 + x, 30 + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    const f = (i) => (0x77c4 >>> i) & 1;
    for (let i = 0; i <= 5; i++) pon(8, i, f(i));
    pon(8, 7, f(6)); pon(8, 8, f(7)); pon(7, 8, f(8));
    for (let i = 9; i < 15; i++) pon(14 - i, 8, f(i));
    for (let i = 0; i < 8; i++) pon(N - 1 - i, 8, f(i));
    for (let i = 8; i < 15; i++) pon(8, N - 15 + i, f(i));
    pon(8, N - 8, 1);
    let k = 0;
    for (let der = N - 1; der >= 1; der -= 2) {
      if (der === 6) der = 5;
      for (let v = 0; v < N; v++) for (let j = 0; j < 2; j++) {
        const x = der - j, y = ((der + 1) & 2) === 0 ? N - 1 - v : v;
        if (m[y][x] === null) { m[y][x] = Number(bits[k++] || 0) ^ ((x + y) % 2 === 0 ? 1 : 0); }
      }
    }
    return m;
  }
  function qr(t) {
    const m = matriz(t), P = 6, lado = (m.length + 8) * P;
    const c = el("canvas", { width: lado, height: lado, className: "qr", role: "img", "aria-label": "Cuadro para escanear con la app autenticadora" });
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, lado, lado); g.fillStyle = "#000";
    m.forEach((fila, y) => fila.forEach((v, x) => { if (v) g.fillRect((x + 4) * P, (y + 4) * P, P, P); }));
    return c;
  }

  window.INGRESO = { cifras, smsPrueba, quitarSms, rostro, qr };
})();
