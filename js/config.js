// Configuración pública. La "anon key" está pensada para ser pública:
// la seguridad real está en las reglas (RLS) de la base de datos.
// NUNCA pongas aquí la "service_role key", ni el token de Telegram.
window.APP_CONFIG = {
  SUPABASE_URL: "https://TU-PROYECTO.supabase.co",
  SUPABASE_ANON_KEY: "TU_ANON_PUBLIC_KEY",
  WHATSAPP: "52XXXXXXXXXX",      // tu número con lada de país, solo dígitos (México: 52 + 10 dígitos)
  BRAND: "Sandy Ruiz Make"
};
