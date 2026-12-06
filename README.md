# Sandy Ruiz Make · Página de citas

Página para agendar citas de maquillaje y peinado, con sección de cursos que tú activas y desactivas, y un panel privado para administrar.

**Cómo funciona**

- `index.html` es lo que ven las clientas (GitHub Pages, gratis).
- `admin.html` es tu panel privado, con correo y contraseña.
- Supabase guarda los datos en Postgres, con reglas de seguridad.
- Telegram te avisa en el celular cuando alguien reserva.

---

## Paso 1 · Crear la base de datos (Supabase)

1. Entra a <https://supabase.com> y crea una cuenta (gratis). Crea un proyecto nuevo con una contraseña larga y guárdala en tu gestor de contraseñas.
2. Ve a **SQL Editor → New query**, pega todo el contenido de `supabase/schema.sql` y presiona **Run**.
3. Ve a **Project Settings → API** y copia:
   - **Project URL**
   - **anon public key**
   - Nunca uses ni compartas la `service_role key`.
4. Abre `js/config.js` y pon tu URL, tu anon key y tu número de WhatsApp (ejemplo: `5219981234567`).

## Paso 2 · Crear tu usuario admin (lo más importante para la seguridad)

1. **Authentication → Sign In / Providers → Email:** **desactiva "Allow new users to sign up"**. Así nadie más puede crear cuentas.
2. **Authentication → Users → Add user → Create new user.** Usa tu correo y una contraseña larga y única. Marca "Auto Confirm User".
3. En **SQL Editor** ejecuta esto, con tu correo:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'TU_CORREO@ejemplo.com';
   ```
4. Opcional pero recomendado: activa la verificación en dos pasos (MFA) en tu cuenta de Supabase y de GitHub.

## Paso 3 · Avisos a tu celular (Telegram)

1. En Telegram busca **@BotFather**, escribe `/newbot` y sigue los pasos. Te da un **token**. Guárdalo en secreto.
2. Abre un chat con tu bot nuevo y mándale "hola".
3. Para sacar tu **chat id**, abre en el navegador `https://api.telegram.org/bot<TU_TOKEN>/getUpdates` y busca `"chat":{"id": 123456789`. Ese número es tu chat id.
4. Instala la CLI de Supabase (<https://supabase.com/docs/guides/cli>) y desde esta carpeta ejecuta:
   ```bash
   supabase login
   supabase link --project-ref TU_PROJECT_REF
   supabase secrets set TELEGRAM_BOT_TOKEN=xxxx TELEGRAM_CHAT_ID=123456789 WEBHOOK_SECRET=una-clave-larga-inventada SITE_URL=https://TUUSUARIO.github.io/NOMBRE-REPO
   supabase functions deploy notify-telegram --no-verify-jwt
   ```
5. En Supabase ve a **Database → Webhooks → Create a new hook** y crea dos:
   - Tabla `bookings`, evento **Insert**, tipo **HTTP Request**, método POST, URL `https://TU_PROJECT_REF.supabase.co/functions/v1/notify-telegram`. Agrega el header `x-webhook-secret` con el mismo valor de `WEBHOOK_SECRET`.
   - Lo mismo para la tabla `course_enrollments`.

Cuando alguien reserve, te llegará algo como: **"María reservó el sábado 14 de diciembre a las 10:00 a. m. ... Verifica la información y confirma en tu panel."**

## Paso 4 · Subir a GitHub y publicar

1. Crea un repositorio **público** en GitHub (por ejemplo `sandyruizmake`). Es seguro que sea público porque el repo no tiene ningún secreto. Un repositorio privado necesita plan de pago para publicar Pages.
2. Sube todos los archivos de esta carpeta.
3. En el repositorio ve a **Settings → Pages → Build and deployment**, elige **Deploy from a branch → main → / (root)** y guarda.
4. En 1 o 2 minutos tu página estará en `https://TUUSUARIO.github.io/sandyruizmake/`.
5. Tu panel está en `.../admin.html`. No aparece en el menú ni en Google, guarda ese link.
6. Cuando compres un dominio (por ejemplo `sandyruizmake.com`), se conecta en **Settings → Pages → Custom domain**. GitHub te da el certificado HTTPS gratis.

## Uso diario

- **Confirmar citas:** entra al panel → Citas → Confirmar o Rechazar. El botón WhatsApp abre el chat con la clienta con el mensaje listo.
- **Cursos:** panel → Cursos → activa "Cursos visibles", edita el texto y guarda. Aparece la sección y el enlace "Cursos" en el menú. Al terminar el curso lo desactivas y desaparece.
- **Horarios y vacaciones:** panel → Horarios. Cambia tus días y horas, y bloquea fechas.
- **Servicios y duraciones:** en Supabase → Table Editor → `services`. Ahí cambias nombres, descripciones, duración (en minutos, múltiplos de 30) o desactivas un servicio.
- **Tus fotos:** ya están acomodadas en `img/`. Conóceme usa las fotos `sandy-*.jpg`, el portafolio usa `novia-*`, `peinado-*` y `maquillaje-*`, las opiniones usan `resena-*` y `reconocimiento-*`, y la sección de cursos usa `academia-*`. Para cambiar una foto, sube una nueva con el mismo nombre. Para agregar una al portafolio, copia un bloque `<figure class="shot" ...>` en `index.html`, cambia el nombre de la foto y elige la categoría con `data-cat` (`novia`, `peinado` o `maquillaje`).
- **Antes de publicar fotos de clientas,** confirma que ellas aceptaron salir en tu página. Las fotos ya van sin datos ocultos (ubicación GPS, modelo de celular). Si agregas fotos nuevas, súbelas optimizadas (máximo 1200 px de ancho) y, si puedes, sin metadatos.

## Medidas de seguridad incluidas

- **Las clientas no pueden leer ni modificar las tablas de la base de datos.** Solo pueden usar funciones controladas (reservar o inscribirse) y ver información pública (servicios y horarios).
- **Los datos de otras clientas no se ven.** El calendario solo recibe "hora ocupada", sin nombres ni teléfonos.
- **El panel admin solo abre con tu usuario**, y además tu cuenta debe estar en la tabla `admins`. Sin eso, aunque alguien tenga cuenta, no ve nada.
- **Registro de cuentas cerrado** (paso 2).
- **Validación en el servidor** de nombre, teléfono, correo, horarios, días bloqueados y límites de tamaño. Nada depende solo del navegador.
- **No se puede reservar dos veces el mismo horario**, ni con dos clientas a la vez.
- **Anti-spam:** campo trampa para bots, máximo 3 solicitudes por teléfono cada 24 h y tope de citas pendientes.
- **Protección contra inyección de código (XSS):** los textos de las clientas nunca se insertan como HTML. Además hay una política de seguridad de contenido (CSP) que solo permite cargar scripts propios. La librería de Supabase está incluida en el repo, no se carga de internet.
- **Secretos fuera del repo:** el token de Telegram y las claves viven en Supabase Secrets. En `config.js` solo va la clave pública (anon), que está hecha para ser pública. El archivo `.gitignore` bloquea `.env` y llaves.
- **Los avisos de Telegram** solo se aceptan con tu clave secreta (`x-webhook-secret`).

### Buenas prácticas

- Usa contraseñas únicas y largas (gestor de contraseñas) y activa MFA en GitHub y Supabase.
- Nunca pegues la `service_role key` ni el token del bot en un chat, captura o archivo del repo.
- Entra al panel solo desde dispositivos tuyos y cierra sesión en equipos compartidos.
- Revisa de vez en cuando **Authentication → Users**: solo debe existir tu cuenta.
- Si sospechas que algo se filtró, cambia la contraseña y regenera las llaves en **Project Settings → API**. En Telegram, usa `/revoke` con BotFather.
- Sobre privacidad: guardas nombre y teléfono de tus clientas. Conviene borrar citas antiguas cada cierto tiempo y mantener el aviso de privacidad del pie de página.
