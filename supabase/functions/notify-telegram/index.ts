// Aviso a Telegram cuando entra una reserva o inscripción nueva.
// Se dispara desde un Database Webhook (INSERT en bookings / course_enrollments).
// Secretos (NO van en el repo): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, WEBHOOK_SECRET, SITE_URL
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya existen automáticamente en las Edge Functions.

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN")!;
const CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID")!;
const SECRET = Deno.env.get("WEBHOOK_SECRET")!;
const SITE = Deno.env.get("SITE_URL") ?? "";
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function fmtDay(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-MX", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  });
}
function fmtTime(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}

async function serviceName(id: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return "Servicio";
  const r = await fetch(`${SB_URL}/rest/v1/services?id=eq.${id}&select=name`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
  });
  const j = await r.json().catch(() => []);
  return j?.[0]?.name ?? "Servicio";
}

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== SECRET) {
    return new Response("forbidden", { status: 403 });
  }
  const payload = await req.json().catch(() => null);
  if (!payload || payload.type !== "INSERT") return new Response("ignored");
  const r = payload.record;
  let text = "";

  if (payload.table === "bookings") {
    const svc = await serviceName(r.service_id);
    text =
      `💄 <b>Nueva reserva por confirmar</b>\n\n` +
      `<b>${esc(r.client_name)}</b> reservó el <b>${esc(fmtDay(r.day))}</b> a las <b>${esc(fmtTime(r.start_time))}</b>\n` +
      `Servicio: ${esc(svc)}\n` +
      `Tel: ${esc(r.client_phone)}\n` +
      (r.client_email ? `Correo: ${esc(r.client_email)}\n` : "") +
      (r.notes ? `Notas: ${esc(r.notes)}\n` : "") +
      `\n⚠️ Verifica la información y confirma en tu panel${SITE ? `:\n${esc(SITE)}/admin.html` : "."}`;
  } else if (payload.table === "course_enrollments") {
    text =
      `🎓 <b>Nueva inscripción al curso</b>\n\n` +
      `<b>${esc(r.name)}</b>\nTel: ${esc(r.phone)}\n` +
      (r.email ? `Correo: ${esc(r.email)}\n` : "") +
      (r.message ? `Mensaje: ${esc(r.message)}\n` : "");
  } else {
    return new Response("ignored");
  }

  const tg = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true }),
  });
  return new Response(tg.ok ? "sent" : "telegram error", { status: tg.ok ? 200 : 502 });
});
