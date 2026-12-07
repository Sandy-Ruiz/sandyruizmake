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
  function bookingItem(b, others) {
    var when = SR.fmtDate(b.day) + " · " + SR.fmtTime(b.start_time.slice(0, 5));
    var svc = (b.services && b.services.name) || "Servicio";
    var wa = SR.waLink(b.client_phone, "Hola " + b.client_name + ", soy Sandy. Te confirmo tu cita de " + svc + " el " + SR.fmtDate(b.day) + " a las " + SR.fmtTime(b.start_time.slice(0, 5)) + ". ¡Te espero!");
    var waOther = SR.waLink(b.client_phone, "Hola " + b.client_name + ", soy Sandy. Recibí tu solicitud de " + svc + " para el " + SR.fmtDate(b.day) + " a las " + SR.fmtTime(b.start_time.slice(0, 5)) + ", pero a esa hora no alcanzo a llegar por otra cita. ¿Te funcionaría otra hora u otro día? Te propongo: ");
    others = others || [];
    var warn = others.length ? el("div", { class: "meta warn" }, "⚠️ Ese día también tienes: " +
      others.map(function (o) { return SR.fmtTime(o.start_time.slice(0, 5)) + "–" + SR.fmtTime(o.end_time.slice(0, 5)) + " (" + (o.status === "confirmed" ? "confirmada" : "por confirmar") + ")"; }).join(", ")) : null;
    var actions = [];
    if (b.status === "pending") {
      actions.push(el("button", { class: "btn ok", onclick: function () { setStatus(b.id, "confirmed"); } }, "Confirmar"));
      actions.push(el("button", { class: "btn danger", onclick: function () { setStatus(b.id, "rejected"); } }, "Rechazar"));
    } else {
      actions.push(el("button", { class: "btn danger", onclick: function () { if (confirm("¿Cancelar esta cita?")) setStatus(b.id, "cancelled"); } }, "Cancelar"));
    }
    actions.push(el("a", { class: "btn ghost", href: wa, target: "_blank", rel: "noopener" }, b.status === "pending" ? "WhatsApp: confirmar" : "WhatsApp"));
    if (b.status === "pending") actions.push(el("a", { class: "btn ghost", href: waOther, target: "_blank", rel: "noopener" }, "WhatsApp: proponer otra hora"));
    var people = Array.isArray(b.people) ? b.people : [];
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
    return el("article", { class: "item" },
      el("div", { class: "top" }, el("strong", {}, b.client_name), el("span", { class: "when" }, when)),
      el("div", {}, svc),
      warn,
      peopleBox,
      el("div", { class: "meta" }, "Agendó: " + b.client_name + " · Tel: " + b.client_phone + (b.client_email ? " · " + b.client_email : "")),
      b.notes ? el("div", { class: "meta" }, "Notas: " + b.notes) : null,
      el("div", { class: "actions" }, actions));
  }
  async function loadBookings() {
    var today = SR.cancunNow().date;
    var r = await sb.from("bookings").select("*, services(name)")
      .gte("day", today).in("status", ["pending", "confirmed"]).order("day").order("start_time");
    var p = $("pending"), c = $("confirmed"); SR.clear(p); SR.clear(c);
    if (r.error) { p.append(el("p", { class: "muted" }, "No se pudieron cargar las citas.")); return; }
    var pend = r.data.filter(function (b) { return b.status === "pending"; });
    var conf = r.data.filter(function (b) { return b.status === "confirmed"; });
    if (!pend.length) p.append(el("p", { class: "muted" }, "Sin citas por confirmar."));
    if (!conf.length) c.append(el("p", { class: "muted" }, "Sin citas confirmadas próximas."));
    var othersOf = function (b) { return r.data.filter(function (o) { return o.day === b.day && o.id !== b.id; }); };
    pend.forEach(function (b) { p.append(bookingItem(b, othersOf(b))); });
    conf.forEach(function (b) { c.append(bookingItem(b, othersOf(b))); });
  }
  async function setStatus(id, status) {
    var r = await sb.from("bookings").update({ status: status }).eq("id", id);
    if (r.error) alert("No se pudo actualizar."); loadBookings();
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
