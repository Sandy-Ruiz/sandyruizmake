(function () {
  "use strict";
  var C = window.APP_CONFIG;
  var sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
  var TZ = "America/Cancun";

  // Fecha y hora actual en Cancún (no depende del reloj/zona de la clienta)
  function cancunNow() {
    var parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date());
    var g = function (t) { return parts.find(function (x) { return x.type === t; }).value; };
    return { date: g("year") + "-" + g("month") + "-" + g("day"), minutes: Number(g("hour")) * 60 + Number(g("minute")) };
  }
  function toMin(t) { var p = t.split(":"); return Number(p[0]) * 60 + Number(p[1]); }
  function fromMin(m) { return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
  function isoToDate(iso) { var p = iso.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)); }
  function dateToIso(d) { return d.toISOString().slice(0, 10); }
  function addDays(iso, n) { var d = isoToDate(iso); d.setUTCDate(d.getUTCDate() + n); return dateToIso(d); }
  function weekday(iso) { return isoToDate(iso).getUTCDay(); } // 0 = domingo
  function fmtDate(iso) {
    return isoToDate(iso).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  }
  function fmtTime(t) { // "14:30" -> "2:30 p. m."
    var m = toMin(t), h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
    return ((h + 11) % 12 + 1) + ":" + mm + (h < 12 ? " a. m." : " p. m.");
  }
  function digits(s) { return String(s || "").replace(/\D/g, ""); }
  function waLink(phone, text) {
    var d = digits(phone);
    if (d.length === 10) d = "52" + d;
    return "https://wa.me/" + d + "?text=" + encodeURIComponent(text);
  }

  // Crea elementos SIN innerHTML (evita inyección de código con datos de clientas)
  function el(tag, attrs) {
    var e = document.createElement(tag);
    var a = attrs || {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v === false || v == null) return;
      if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var kids = [].concat(arguments[i]);
      for (var j = 0; j < kids.length; j++) {
        var k2 = kids[j];
        if (k2 == null || k2 === false) continue;
        e.append(k2.nodeType ? k2 : document.createTextNode(String(k2)));
      }
    }
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  var ERRORS = {
    slot_taken: "Ese horario acaba de ser tomado. Por favor elige otro.",
    rate_limit: "Hemos recibido muchas solicitudes. Inténtalo más tarde o escríbeme por WhatsApp.",
    invalid_name: "Revisa tu nombre (mínimo 2 letras).",
    invalid_phone: "Revisa tu teléfono (solo números, mínimo 8 dígitos).",
    invalid_email: "Revisa tu correo electrónico.",
    invalid_service: "Ese servicio ya no está disponible.",
    invalid_day: "Esa fecha no es válida.",
    invalid_time: "Ese horario no es válido.",
    too_soon: "Ese horario ya no se puede reservar. Elige uno con más anticipación.",
    closed_day: "Ese día no hay servicio. Elige otra fecha.",
    outside_hours: "Ese horario está fuera de mi horario de trabajo.",
    courses_closed: "Las inscripciones a cursos están cerradas por ahora.",
    already_registered: "Ya tenemos una inscripción con ese teléfono. Te contactaré pronto."
  };
  function friendlyError(err) {
    var msg = (err && err.message) || "";
    var keys = Object.keys(ERRORS);
    for (var i = 0; i < keys.length; i++) if (msg.indexOf(keys[i]) !== -1) return { code: keys[i], text: ERRORS[keys[i]] };
    return { code: "unknown", text: "No se pudo completar. Inténtalo de nuevo o escríbeme por WhatsApp." };
  }

  window.SR = {
    sb: sb, C: C, el: el, clear: clear, cancunNow: cancunNow, toMin: toMin, fromMin: fromMin,
    addDays: addDays, weekday: weekday, fmtDate: fmtDate, fmtTime: fmtTime, waLink: waLink,
    digits: digits, friendlyError: friendlyError
  };
})();
