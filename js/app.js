(function () {
  "use strict";
  var SR = window.SR, sb = SR.sb, el = SR.el, $ = function (id) { return document.getElementById(id); };

  var state = {
    services: [], schedule: {}, blocked: {}, busy: [],
    service: null, day: null, start: null,
    view: null, today: SR.cancunNow().date
  };
  var MAX_DAYS = 1825;
  var MONTHS = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];

  $("footer-wa").href = "https://wa.me/" + SR.digits(SR.C.WHATSAPP);

  // ---------- Carga inicial ----------
  async function load() {
    var r = await Promise.all([
      sb.from("services").select("id,name,description,duration_min").eq("active", true).order("sort"),
      sb.from("schedule").select("weekday,active,open_time,close_time"),
      sb.from("blocked_dates").select("day"),
      sb.from("settings").select("key,value")
    ]);
    if (r[0].error || r[1].error) {
      SR.clear($("services-list"));
      $("services-list").append(el("p", { class: "muted" }, "No pudimos cargar los servicios. Escríbeme por WhatsApp para agendar."));
      return;
    }
    state.services = r[0].data;
    r[1].data.forEach(function (s) { state.schedule[s.weekday] = s; });
    (r[2].data || []).forEach(function (b) { state.blocked[b.day] = true; });
    renderServices();
    applySettings(r[3].data || []);
    var y = Number(state.today.slice(0, 4)), m = Number(state.today.slice(5, 7)) - 1;
    state.view = { y: y, m: m };
  }

  function applySettings(rows) {
    var map = {};
    rows.forEach(function (s) { map[s.key] = s.value; });
    var open = map.courses_open === true;
    $("cursos").hidden = !open;
    $("nav-cursos").hidden = !open;
    if (open && map.courses_info) {
      $("course-title").textContent = String(map.courses_info.title || "Curso de maquillaje");
      $("course-desc").textContent = String(map.courses_info.description || "");
    }
  }

  async function refreshBusy() {
    var res = await sb.rpc("get_busy", { p_from: state.today, p_to: SR.addDays(state.today, MAX_DAYS) });
    state.busy = res.data || [];
  }

  // ---------- Paso 1: servicio ----------
  function durLabel(min) {
    var h = Math.floor(min / 60), m = min % 60;
    return (h ? h + " h" : "") + (h && m ? " " : "") + (m ? m + " min" : "");
  }
  function renderServices() {
    var list = $("services-list"), picker = $("service-picker");
    SR.clear(list); SR.clear(picker);
    state.services.forEach(function (s) {
      list.append(el("article", { class: "service" },
        el("h3", {}, s.name), el("p", {}, s.description || ""),
        el("span", { class: "tag" }, "≈ " + durLabel(s.duration_min))));
      picker.append(el("button", { type: "button", class: "option", onclick: function () { chooseService(s); } },
        el("strong", {}, s.name), el("small", {}, "≈ " + durLabel(s.duration_min))));
    });
  }
  async function chooseService(s) {
    state.service = s; state.day = null; state.start = null;
    await refreshBusy();
    goStep(2); renderCalendar();
  }

  // ---------- Pasos ----------
  function goStep(n) {
    ["step-1", "step-2", "step-3", "booking-form", "done"].forEach(function (id, i) {
      $(id).hidden = (i + 1 !== n);
    });
    Array.prototype.forEach.call($("steps").children, function (li) {
      li.classList.toggle("on", Number(li.dataset.step) <= Math.min(n, 4));
    });
    $("steps").hidden = n === 5;
    if (n !== 5) $("reservar").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- Paso 2: calendario ----------
  function dayAvailable(iso) {
    if (iso < state.today || iso > SR.addDays(state.today, MAX_DAYS)) return false;
    var sch = state.schedule[SR.weekday(iso)];
    if (!sch || !sch.active || state.blocked[iso]) return false;
    return slotsFor(iso).length > 0;
  }
  function renderCalendar() {
    var v = state.view, first = new Date(Date.UTC(v.y, v.m, 1, 12));
    var offset = (first.getUTCDay() + 6) % 7;
    var days = new Date(Date.UTC(v.y, v.m + 1, 0, 12)).getUTCDate();
    $("month-label").textContent = MONTHS[v.m] + " " + v.y;
    var grid = $("cal"); SR.clear(grid);
    for (var i = 0; i < offset; i++) grid.append(el("span"));
    for (var d = 1; d <= days; d++) {
      var iso = v.y + "-" + String(v.m + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      var ok = dayAvailable(iso);
      grid.append(el("button", {
        type: "button", class: "day" + (ok ? "" : " off") + (iso === state.today ? " today" : ""),
        disabled: !ok, onclick: (function (x) { return function () { chooseDay(x); }; })(iso)
      }, String(d)));
    }
    var minM = Number(state.today.slice(0, 4)) * 12 + Number(state.today.slice(5, 7)) - 1;
    $("prev-month").disabled = v.y * 12 + v.m <= minM;
    var maxIso = SR.addDays(state.today, MAX_DAYS);
    $("next-month").disabled = v.y * 12 + v.m >= Number(maxIso.slice(0, 4)) * 12 + Number(maxIso.slice(5, 7)) - 1;
  }
  $("prev-month").addEventListener("click", function () {
    state.view.m--; if (state.view.m < 0) { state.view.m = 11; state.view.y--; } renderCalendar();
  });
  $("next-month").addEventListener("click", function () {
    state.view.m++; if (state.view.m > 11) { state.view.m = 0; state.view.y++; } renderCalendar();
  });

  // ---------- Paso 3: horas ----------
  function slotsFor(iso) {
    var sch = state.schedule[SR.weekday(iso)];
    if (!sch || !sch.active || !state.service) return [];
    var open = SR.toMin(sch.open_time), close = SR.toMin(sch.close_time), dur = state.service.duration_min;
    var now = SR.cancunNow(), out = [];
    var busy = state.busy.filter(function (b) { return b.day === iso; })
      .map(function (b) { return [SR.toMin(b.start_time), SR.toMin(b.end_time)]; });
        if (busy.length) return [];
    for (var t = open; t + dur <= close; t += 30) {
      if (iso === now.date && t < now.minutes + 120) continue;
      var clash = busy.some(function (b) { return t < b[1] && t + dur > b[0]; });
      if (!clash) out.push(t);
    }
    return out;
  }
  function chooseDay(iso) {
    state.day = iso;
    $("slots-title").textContent = "Horarios disponibles · " + SR.fmtDate(iso);
    var box = $("slots"); SR.clear(box);
    slotsFor(iso).forEach(function (t) {
      box.append(el("button", { type: "button", class: "slot", onclick: function () { chooseSlot(t); } }, SR.fmtTime(SR.fromMin(t))));
    });
    box.append(el("button", { type: "button", class: "btn ghost small-btn", onclick: function () { goStep(2); } }, "‹ Cambiar fecha"));
    goStep(3);
  }
  function chooseSlot(t) {
    state.start = SR.fromMin(t);
    $("summary").textContent = state.service.name + " · " + SR.fmtDate(state.day) + " · " + SR.fmtTime(state.start);
    $("booking-msg").textContent = "";
    goStep(4);
  }
  $("back-btn").addEventListener("click", function () { chooseDay(state.day); });

  // ---------- Enviar reserva ----------
  $("booking-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var msg = $("booking-msg"), btn = $("submit-btn");
    var name = $("b-name").value.trim(), phone = $("b-phone").value.trim();
    msg.className = "msg";
    if (name.length < 2) { msg.textContent = "Escribe tu nombre completo."; return; }
    if (!/^[0-9+() -]{8,20}$/.test(phone)) { msg.textContent = "Revisa tu teléfono (solo números)."; return; }
    btn.disabled = true; msg.textContent = "Enviando…";
    var res = await sb.rpc("create_booking", {
      p_service: state.service.id, p_day: state.day, p_start: state.start,
      p_name: name, p_phone: phone, p_email: $("b-email").value.trim(),
      p_notes: $("b-notes").value.trim(), p_hp: $("b-web").value
    });
    btn.disabled = false;
    if (res.error) {
      var fe = SR.friendlyError(res.error);
      msg.className = "msg err"; msg.textContent = fe.text;
      if (fe.code === "slot_taken" || fe.code === "too_soon") {
        await refreshBusy(); setTimeout(function () { chooseDay(state.day); }, 1800);
      }
      return;
    }
    $("booking-form").reset();
    var summary = state.service.name + " el " + SR.fmtDate(state.day) + " a las " + SR.fmtTime(state.start);
    $("done-text").textContent = "Tu cita (" + summary + ") quedó por confirmar. Sandy revisará tu información y te confirmará por WhatsApp.";
    $("done-wa").href = SR.waLink(SR.C.WHATSAPP, "Hola Sandy, soy " + name + ". Acabo de solicitar mi cita: " + summary + ".");
    goStep(5);
  });

  // ---------- Inscripción a cursos ----------
  $("course-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var msg = $("course-msg"); msg.className = "msg";
    var name = $("c-name").value.trim(), phone = $("c-phone").value.trim();
    if (name.length < 2) { msg.textContent = "Escribe tu nombre completo."; return; }
    if (!/^[0-9+() -]{8,20}$/.test(phone)) { msg.textContent = "Revisa tu teléfono (solo números)."; return; }
    msg.textContent = "Enviando…";
    var res = await sb.rpc("create_enrollment", {
      p_name: name, p_phone: phone, p_email: $("c-email").value.trim(),
      p_message: $("c-msg").value.trim(), p_hp: $("c-web").value
    });
    if (res.error) { msg.className = "msg err"; msg.textContent = SR.friendlyError(res.error).text; return; }
    $("course-form").reset();
    msg.className = "msg ok"; msg.textContent = "¡Listo! Recibimos tu registro. Te contactaré muy pronto.";
  });

  load();
})();
