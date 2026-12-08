(function () {
  "use strict";
  var SR = window.SR, sb = SR.sb, el = SR.el, $ = function (id) { return document.getElementById(id); };
  var DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  var failed = 0, lockUntil = 0;

  // ---------- Sesión ----------
  async function checkSession() {
    var s = await sb.auth.getSession();
    if (!s.data.session) return showLogin();
    var a = await sb.rpc("is_admin");
    if (a.data === true) showPanel(); else { await sb.auth.signOut(); showLogin("Esta cuenta no tiene permisos de administración."); }
  }
  function showLogin(text) {
    $("panel").hidden = true; $("login").hidden = false;
    $("login-msg").className = "msg err"; $("login-msg").textContent = text || "";
  }
  function showPanel() {
    $("login").hidden = true; $("panel").hidden = false;
    loadBookings(); loadCourses(); loadSchedule();
  }

  $("login-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var msg = $("login-msg"); msg.className = "msg err";
    if (Date.now() < lockUntil) { msg.textContent = "Demasiados intentos. Espera un momento."; return; }
    msg.textContent = "Entrando…";
    var r = await sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
    if (r.error) {
      failed++; if (failed >= 5) { lockUntil = Date.now() + 60000; failed = 0; }
      msg.textContent = "Correo o contraseña incorrectos."; return;
    }
    $("password").value = ""; failed = 0;
    checkSession();
  });
  $("logout").addEventListener("click", async function (e) { e.preventDefault(); await sb.auth.signOut(); location.reload(); });

  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () {
      document.querySelectorAll(".tab").forEach(function (x) { x.classList.toggle("on", x === t); });
      ["citas", "cursos", "horarios"].forEach(function (n) { $("tab-" + n).hidden = (n !== t.dataset.tab); });
    });
  });

  // ---------- Citas ----------
  var BK = [], filter = "pending", dayFilter = null, justConfirmed = null;
  var calMonth = (function () { var t = SR.cancunNow().date; return t.slice(0, 7); })();
  var MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  function hm(t) { return t.slice(0, 5); }
  function svcName(b) { return (b.services && b.services.name) || "Servicio"; }
  function peopleOf(b) { return Array.isArray(b.people) ? b.people : []; }
  function placeOf(b) { var m = /📍 Lugar: (.+)/.exec(b.notes || ""); return m ? m[1].trim() : ""; }
  function isActive(b) { return b.status === "pending" || (b.status === "confirmed" && !b.done); }
  function othersOf(b) {
    return BK.filter(function (o) { return o.id !== b.id && o.day === b.day && isActive(o); });
  }
  function clashes(b) {
    return isActive(b) && othersOf(b).length > 0;
  }
  function plusDays(iso, n) { return SR.addDays(iso, n); }

  // --- Calendario del teléfono ---
  function calTitle(b) {
    var p = peopleOf(b), who = p.length ? p[0].name + (p.length > 1 ? " +" + (p.length - 1) : "") : b.client_name;
    return "💄 " + who + " · " + svcName(b);
  }
  function calDetails(b) {
    var lines = ["Servicio: " + svcName(b)];
    peopleOf(b).forEach(function (x, i) {
      lines.push("", "Persona " + (i + 1) + ": " + x.name + (x.age ? ", " + x.age + " años" : "") + (x.role ? " (" + x.role + ")" : ""),
        "  " + (x.service || "") + (x.skin ? " · Piel: " + x.skin : ""),
        "  Cabello: " + (x.hair || "—") + (x.hair_note ? " (" + x.hair_note + ")" : ""),
        "  " + (x.allergy ? "⚠️ ALERGIA: " + (x.allergy_note || "preguntar") : "Sin alergias"));
    });
    lines.push("", "Agendó: " + b.client_name + " · Tel/WhatsApp: " + b.client_phone);
    if (b.notes) lines.push("", b.notes);
    return lines.join("\n");
  }
  // Cancún = UTC-5 todo el año
  function utcStamp(iso, time) {
    var d = iso.split("-").map(Number), t = time.split(":").map(Number);
    var x = new Date(Date.UTC(d[0], d[1] - 1, d[2], t[0] + 5, t[1]));
    return x.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  }
  function endTime(b) { return (b.end_time && b.end_time > b.start_time) ? b.end_time : b.start_time; }
  function googleLink(b) {
    var q = new URLSearchParams({
      action: "TEMPLATE", text: calTitle(b),
      dates: utcStamp(b.day, b.start_time) + "/" + utcStamp(b.day, endTime(b)),
      details: calDetails(b), location: placeOf(b), ctz: "America/Cancun"
    });
    return "https://calendar.google.com/calendar/render?" + q.toString();
  }
  function icsEsc(s) { return String(s).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1"); }
  function downloadIcs(b) {
    var alarm = function (trigger, text) {
      return ["BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:" + trigger, "DESCRIPTION:" + icsEsc(text), "END:VALARM"];
    };
    var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sandy Ruiz Make//Citas//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "BEGIN:VEVENT", "UID:" + b.id + "@sandyruizmake", "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""),
      "DTSTART:" + utcStamp(b.day, b.start_time), "DTEND:" + utcStamp(b.day, endTime(b)),
      "SUMMARY:" + icsEsc(calTitle(b)), "DESCRIPTION:" + icsEsc(calDetails(b))]
      .concat(placeOf(b) ? ["LOCATION:" + icsEsc(placeOf(b))] : [])
      .concat(alarm("-P3D", "En 3 días: " + calTitle(b)), alarm("-P1D", "Mañana: " + calTitle(b)), alarm("-PT3H", "En 3 horas: " + calTitle(b)))
      .concat(["END:VEVENT", "END:VCALENDAR"]);
    var blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    var a = el("a", { href: URL.createObjectURL(blob), download: "cita-" + b.day + "-" + hm(b.start_time).replace(":", "") + ".ics" });
    document.body.append(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // --- Tarjeta de cita ---
  function bookingItem(b) {
    var when = SR.fmtDate(b.day) + " · " + SR.fmtTime(hm(b.start_time));
    var svc = svcName(b);
    var wa = SR.waLink(b.client_phone, "Hola " + b.client_name + ", soy Sandy. Te confirmo tu cita de " + svc + " el " + SR.fmtDate(b.day) + " a las " + SR.fmtTime(hm(b.start_time)) + ". ¡Te espero!");
    var waOther = SR.waLink(b.client_phone, "Hola " + b.client_name + ", soy Sandy. Recibí tu solicitud de " + svc + " para el " + SR.fmtDate(b.day) + " a las " + SR.fmtTime(hm(b.start_time)) + ", pero a esa hora no alcanzo a llegar por otra cita. ¿Te funcionaría otra hora u otro día? Te propongo: ");
    var others = othersOf(b);
    var warn = (isActive(b) && others.length) ? el("div", { class: "meta warn" }, "⚠️ Ese día también tienes: " +
      others.map(function (o) { return SR.fmtTime(hm(o.start_time)) + "–" + SR.fmtTime(hm(o.end_time)) + " (" + (o.status === "confirmed" ? "confirmada" : "por confirmar") + ")"; }).join(", ")) : null;
    var tag = b.status === "pending" ? el("span", { class: "tag t-p" }, "Por confirmar")
      : b.done ? el("span", { class: "tag t-d" }, "✓ Realizada") : el("span", { class: "tag t-c" }, "Confirmada · por realizar");
    var actions = [];
    if (b.status === "pending") {
      actions.push(el("button", { class: "btn ok", onclick: function () { setStatus(b, "confirmed"); } }, "Confirmar"));
      actions.push(el("button", { class: "btn danger", onclick: function () { setStatus(b, "rejected"); } }, "Rechazar"));
      actions.push(el("a", { class: "btn ghost", href: wa, target: "_blank", rel: "noopener" }, "WhatsApp: confirmar"));
      actions.push(el("a", { class: "btn ghost", href: waOther, target: "_blank", rel: "noopener" }, "WhatsApp: proponer otra hora"));
    } else {
      actions.push(el("a", { class: "btn ok", href: googleLink(b), target: "_blank", rel: "noopener" }, "📅 Google Calendar"));
      actions.push(el("button", { class: "btn ghost", onclick: function () { downloadIcs(b); } }, "📅 Archivo con alarmas (.ics)"));
      actions.push(el("button", { class: "btn ghost", onclick: function () { setDone(b, !b.done); } }, b.done ? "Desmarcar realizada" : "✓ Marcar realizada"));
      actions.push(el("a", { class: "btn ghost", href: wa, target: "_blank", rel: "noopener" }, "WhatsApp"));
      if (!b.done) actions.push(el("button", { class: "btn danger", onclick: function () { if (confirm("¿Cancelar esta cita?")) setStatus(b, "cancelled"); } }, "Cancelar"));
    }
    var people = peopleOf(b);
    var mk = people.filter(function (x) { return x.service !== "Solo peinado"; }).length;
    var hr = people.filter(function (x) { return x.service !== "Solo maquillaje"; }).length;
    var peopleBox = people.length ? el("div", { class: "people-list" },
      el("div", { class: "people-total" }, "A atender: " + people.length + (people.length === 1 ? " persona" : " personas") +
        " · " + mk + " maquillaje" + (mk === 1 ? "" : "s") + " · " + hr + " peinado" + (hr === 1 ? "" : "s")),
      people.map(function (x) {
        return el("div", { class: "pp" },
          el("div", {}, el("b", {}, x.name || "—"), (x.age ? " · " + x.age + " años" : "") + (x.role ? " · " + x.role : "")),
          el("div", {}, (x.service || "") + (x.skin ? " · Piel: " + x.skin : "")),
          el("div", {}, "Cabello: " + (x.hair || "—") + (x.hair_note ? " (" + x.hair_note + ")" : "")),
          x.allergy ? el("div", { class: "alert" }, "⚠️ Alergia: " + (x.allergy_note || "sí, preguntar")) : el("div", {}, "Sin alergias"));
      })) : null;
    var tip = justConfirmed === b.id ? el("div", { class: "cal-tip" }, "✅ Confirmada. Toca «📅 Google Calendar» para guardarla en tu celular y que te avise antes de la cita.") : null;
    return el("article", { class: "item" + (b.done ? " is-done" : ""), id: "b-" + b.id },
      el("div", { class: "top" }, el("strong", {}, b.client_name), el("span", { class: "when" }, when)),
      el("div", {}, tag, svc),
      tip, warn, peopleBox,
      placeOf(b) ? el("div", { class: "meta" }, "📍 " + placeOf(b)) : null,
      el("div", { class: "meta" }, "Agendó: " + b.client_name + " · Tel: " + b.client_phone + (b.client_email ? " · " + b.client_email : "")),
      (b.notes || "").replace(/📍 Lugar: .+\n?/, "").trim() ? el("div", { class: "meta" }, "Notas: " + b.notes.replace(/📍 Lugar: .+\n?/, "").trim()) : null,
      el("div", { class: "actions" }, actions));
  }

  // --- Datos ---
  async function loadBookings() {
    var today = SR.cancunNow().date;
    var r = await sb.from("bookings").select("*, services(name)")
      .gte("day", plusDays(today, -90)).in("status", ["pending", "confirmed"]).order("day").order("start_time");
    if (r.error) { SR.clear($("blist")); $("blist").append(el("p", { class: "muted" }, "No se pudieron cargar las citas.")); return; }
    BK = r.data.filter(function (b) { return b.day >= today || b.status === "confirmed"; });
    renderAll();
  }
  function inFilter(b) {
    var today = SR.cancunNow().date;
    if (dayFilter && b.day !== dayFilter) return false;
    if (filter === "pending") return b.status === "pending" && b.day >= today;
    if (filter === "todo") return b.status === "confirmed" && !b.done;
    if (filter === "clash") return clashes(b) && b.day >= today;
    if (filter === "done") return b.status === "confirmed" && b.done;
    return true;
  }
  function renderAll() {
    var today = SR.cancunNow().date;
    var count = function (f) { var old = filter, od = dayFilter; filter = f; dayFilter = null; var n = BK.filter(inFilter).length; filter = old; dayFilter = od; return n; };
    ["pending", "todo", "clash", "done"].forEach(function (f) { var n = count(f); $("n-" + f).textContent = n ? "(" + n + ")" : ""; });
    // Próximos 3 días
    var soon = BK.filter(function (b) { return b.status === "confirmed" && !b.done && b.day >= today && b.day <= plusDays(today, 3); });
    var sb2 = $("soon"); SR.clear(sb2); sb2.hidden = !soon.length;
    if (soon.length) {
      sb2.append(el("h3", {}, "📌 En los próximos 3 días"));
      soon.forEach(function (b) {
        var p = peopleOf(b);
        sb2.append(el("div", { class: "s-item" }, el("b", {}, SR.fmtDate(b.day) + " · " + SR.fmtTime(hm(b.start_time))), " — " + b.client_name +
          " · " + svcName(b) + (p.length ? " · " + p.length + (p.length === 1 ? " persona" : " personas") : "") + (placeOf(b) ? " · 📍 " + placeOf(b) : "") +
          (p.some(function (x) { return x.allergy; }) ? " · ⚠️ alergia" : "")));
      });
    }
    renderCal();
    var box = $("blist"); SR.clear(box);
    var list = BK.filter(inFilter);
    if (filter === "done") list = list.slice().reverse();
    $("day-filter").hidden = !dayFilter;
    if (dayFilter) $("day-filter-text").textContent = "Mostrando: " + SR.fmtDate(dayFilter);
    if (!list.length) box.append(el("p", { class: "muted" }, "No hay citas aquí."));
    list.forEach(function (b) { box.append(bookingItem(b)); });
  }
  function renderCal() {
    var y = +calMonth.slice(0, 4), m = +calMonth.slice(5, 7);
    $("acal-title").textContent = MONTHS[m - 1] + " " + y;
    var g = $("acal"); SR.clear(g);
    ["L", "M", "M", "J", "V", "S", "D"].forEach(function (d) { g.append(el("div", { class: "cal-dow" }, d)); });
    var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), lead = (first + 6) % 7;
    var dim = new Date(Date.UTC(y, m, 0)).getUTCDate(), today = SR.cancunNow().date;
    for (var i = 0; i < lead; i++) g.append(el("div", {}));
    for (var d = 1; d <= dim; d++) {
      var iso = calMonth + "-" + String(d).padStart(2, "0");
      var dayB = BK.filter(function (b) { return b.day === iso; });
      var marks = el("span", { class: "marks" });
      if (dayB.some(function (b) { return b.status === "pending"; })) marks.append(el("span", { class: "dot dp" }));
      if (dayB.some(function (b) { return b.status === "confirmed" && !b.done; })) marks.append(el("span", { class: "dot dc" }));
      if (dayB.some(clashes)) marks.append(el("span", { class: "dot dx" }));
      if (dayB.some(function (b) { return b.done; })) marks.append(el("span", { class: "dot dd" }));
      (function (iso) {
        g.append(el("button", {
          class: "day" + (iso === today ? " today" : "") + (iso === dayFilter ? " sel" : ""), type: "button",
          title: dayB.length ? dayB.length + (dayB.length === 1 ? " cita" : " citas") : "",
          onclick: function () { dayFilter = dayFilter === iso ? null : iso; if (dayFilter) filter = "all"; syncChips(); renderAll(); }
        }, String(d), marks));
      })(iso);
    }
  }
  function syncChips() { document.querySelectorAll("#filters .chip").forEach(function (c) { c.classList.toggle("on", c.dataset.f === filter); }); }
  document.querySelectorAll("#filters .chip").forEach(function (c) {
    c.addEventListener("click", function () { filter = c.dataset.f; dayFilter = null; syncChips(); renderAll(); });
  });
  $("day-filter-clear").addEventListener("click", function () { dayFilter = null; renderAll(); });
  $("acal-prev").addEventListener("click", function () { var y = +calMonth.slice(0, 4), m = +calMonth.slice(5, 7) - 1; if (m < 1) { m = 12; y--; } calMonth = y + "-" + String(m).padStart(2, "0"); renderCal(); });
  $("acal-next").addEventListener("click", function () { var y = +calMonth.slice(0, 4), m = +calMonth.slice(5, 7) + 1; if (m > 12) { m = 1; y++; } calMonth = y + "-" + String(m).padStart(2, "0"); renderCal(); });

  async function setStatus(b, status) {
    var r = await sb.from("bookings").update({ status: status }).eq("id", b.id);
    if (r.error) { alert("No se pudo actualizar."); return; }
    if (status === "confirmed") { justConfirmed = b.id; filter = "todo"; dayFilter = null; syncChips(); }
    await loadBookings();
    if (status === "confirmed") { var n = $("b-" + b.id); if (n) n.scrollIntoView({ behavior: "smooth", block: "center" }); }
  }
  async function setDone(b, done) {
    var r = await sb.from("bookings").update({ done: done }).eq("id", b.id);
    if (r.error) { alert("No se pudo actualizar. ¿Ya corriste el código SQL nuevo en Supabase?"); return; }
    loadBookings();
  }

  // ---------- Cursos ----------
  async function loadCourses() {
    var s = await sb.from("settings").select("key,value");
    var map = {}; (s.data || []).forEach(function (x) { map[x.key] = x.value; });
    $("courses-open").checked = map.courses_open === true;
    var info = map.courses_info || {};
    $("ci-title").value = info.title || ""; $("ci-desc").value = info.description || "";
    loadEnrollments();
  }
  $("save-courses").addEventListener("click", async function () {
    var msg = $("courses-msg"); msg.className = "msg"; msg.textContent = "Guardando…";
    var r = await sb.from("settings").upsert([
      { key: "courses_open", value: $("courses-open").checked },
      { key: "courses_info", value: { title: $("ci-title").value.trim().slice(0, 100), description: $("ci-desc").value.trim().slice(0, 400) } }
    ]);
    msg.className = r.error ? "msg err" : "msg ok";
    msg.textContent = r.error ? "No se pudo guardar." : ($("courses-open").checked ? "Guardado. Los cursos YA son visibles en la página." : "Guardado. Los cursos están ocultos.");
  });
  async function loadEnrollments() {
    var r = await sb.from("course_enrollments").select("*").neq("status", "cancelled").order("created_at", { ascending: false });
    var box = $("enrollments"); SR.clear(box);
    if (r.error || !r.data.length) { box.append(el("p", { class: "muted" }, "Sin inscripciones.")); return; }
    r.data.forEach(function (x) {
      var wa = SR.waLink(x.phone, "Hola " + x.name + ", soy Sandy Ruiz. Gracias por tu interés en el curso de maquillaje. Te comparto los detalles:");
      box.append(el("article", { class: "item" },
        el("div", { class: "top" }, el("strong", {}, x.name), el("span", { class: "badge" }, x.status === "contacted" ? "Contactada" : "Nueva")),
        el("div", { class: "meta" }, "Tel: " + x.phone + (x.email ? " · " + x.email : "")),
        x.message ? el("div", { class: "meta" }, x.message) : null,
        el("div", { class: "actions" },
          el("a", { class: "btn ghost", href: wa, target: "_blank", rel: "noopener" }, "WhatsApp"),
          x.status !== "contacted" ? el("button", { class: "btn ok", onclick: async function () { await sb.from("course_enrollments").update({ status: "contacted" }).eq("id", x.id); loadEnrollments(); } }, "Marcar contactada") : null,
          el("button", { class: "btn danger", onclick: async function () { if (confirm("¿Quitar de la lista?")) { await sb.from("course_enrollments").update({ status: "cancelled" }).eq("id", x.id); loadEnrollments(); } } }, "Quitar"))));
    });
  }

  // ---------- Horarios ----------
  async function loadSchedule() {
    var s = await sb.from("schedule").select("*").order("weekday");
    var box = $("schedule"); SR.clear(box);
    var rows = {}; (s.data || []).forEach(function (r) { rows[r.weekday] = r; });
    [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
      var r = rows[d] || { active: false, open_time: "09:00", close_time: "19:00" };
      box.append(el("div", { class: "sched-row", "data-day": d },
        el("label", {}, el("input", { type: "checkbox", class: "s-active", checked: r.active }), DAYS[d]),
        el("input", { type: "time", step: "1800", class: "s-open", value: r.open_time.slice(0, 5) }),
        el("input", { type: "time", step: "1800", class: "s-close", value: r.close_time.slice(0, 5) })));
    });
    loadBlocked();
  }
  $("save-schedule").addEventListener("click", async function () {
    var msg = $("schedule-msg"), payload = [], bad = false;
    document.querySelectorAll(".sched-row").forEach(function (row) {
      var o = row.querySelector(".s-open").value, c = row.querySelector(".s-close").value;
      if (!o || !c || c <= o) bad = true;
      payload.push({ weekday: Number(row.dataset.day), active: row.querySelector(".s-active").checked, open_time: o, close_time: c });
    });
    if (bad) { msg.className = "msg err"; msg.textContent = "Revisa los horarios: la hora de cierre debe ser después de la apertura."; return; }
    var r = await sb.from("schedule").upsert(payload);
    msg.className = r.error ? "msg err" : "msg ok";
    msg.textContent = r.error ? "No se pudo guardar." : "Horario guardado.";
  });
  async function loadBlocked() {
    var r = await sb.from("blocked_dates").select("*").gte("day", SR.cancunNow().date).order("day");
    var box = $("blocked"); SR.clear(box);
    (r.data || []).forEach(function (b) {
      box.append(el("div", { class: "item" },
        el("div", { class: "top" }, el("strong", {}, SR.fmtDate(b.day)), el("span", { class: "meta" }, b.reason || "")),
        el("div", { class: "actions" }, el("button", { class: "btn danger", onclick: async function () { await sb.from("blocked_dates").delete().eq("day", b.day); loadBlocked(); } }, "Quitar bloqueo"))));
    });
  }
  $("add-block").addEventListener("click", async function () {
    var d = $("block-day").value; if (!d) return;
    var r = await sb.from("blocked_dates").upsert({ day: d, reason: $("block-reason").value.trim().slice(0, 100) || null });
    if (r.error) alert("No se pudo bloquear."); $("block-day").value = ""; $("block-reason").value = ""; loadBlocked();
  });

  checkSession();
})();
