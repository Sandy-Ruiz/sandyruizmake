(function () {
  "use strict";
  var SR = window.SR, el = SR.el;

  // Filtros del portafolio
  var chips = document.querySelectorAll(".chip");
  var shots = document.querySelectorAll("#gallery .shot");
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      var f = chip.dataset.filter;
      chips.forEach(function (c) { c.classList.toggle("on", c === chip); });
      shots.forEach(function (s) { s.hidden = !(f === "all" || s.dataset.cat === f); });
    });
  });

  // Ampliar foto (lightbox)
  var box = null, lastFocus = null;
  function close() {
    if (!box) return;
    box.remove(); box = null;
    document.removeEventListener("keydown", onKey);
    if (lastFocus) lastFocus.focus();
  }
  function onKey(e) { if (e.key === "Escape") close(); }
  function open(btn) {
    var src = btn.dataset.full || "";
    if (src.indexOf("img/") !== 0 || src.indexOf("..") !== -1) return; // solo imágenes propias
    lastFocus = btn;
    box = el("div", { class: "lightbox", role: "dialog", "aria-modal": "true", "aria-label": "Foto ampliada", onclick: close },
      el("img", { src: src, alt: btn.dataset.alt || "" }),
      el("button", { type: "button", "aria-label": "Cerrar", onclick: close }, "×"));
    document.body.append(box);
    box.querySelector("button").focus();
    document.addEventListener("keydown", onKey);
  }
  document.querySelectorAll(".shot-btn").forEach(function (b) {
    b.addEventListener("click", function () { open(b); });
  });
})();
