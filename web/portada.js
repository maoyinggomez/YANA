/* Portada: en la demostración publicada, Rosa y Carlos se abren con un clic. */
(function () {
  "use strict";
  var caja = document.getElementById("personajes");
  var HISTORIAS = {
    Rosa: ["Sea Rosa, vendedora de arepas en Pereira", "La alcaldía dice que le entregó $1.000.000, sin prueba. Diga cuánto le llegó."],
    Carlos: ["Sea Carlos, vendedor de jugos en Cali", "Su código de entrega se usó y hay recibo. Diga «no me llegó» y vea quién decide."]
  };
  fetch("/api/demo").then(function (r) { return r.json(); }).then(function (d) {
    if (!d.abierta || !d.personajes.length) return;
    var titulo = document.createElement("p");
    titulo.className = "suave"; titulo.textContent = "Atajo: vaya directo al momento clave.";
    caja.appendChild(titulo);
    d.personajes.forEach(function (p) {
      var h = HISTORIAS[p.nombre]; if (!h) return;
      var a = document.createElement("a");
      a.className = "atajo"; a.href = "./chat.html#" + encodeURIComponent(p.codigo);
      var b = document.createElement("b"); b.textContent = h[0] + " →";
      var s = document.createElement("span"); s.textContent = h[1];
      a.appendChild(b); a.appendChild(s); caja.appendChild(a);
    });
    caja.classList.remove("oculto");
  }).catch(function () {});
})();
