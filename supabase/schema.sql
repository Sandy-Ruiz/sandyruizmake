-- =====================================================================
--  Sandy Ruiz Make · Base de datos (Postgres en Supabase)
--  Pega TODO este archivo en Supabase > SQL Editor > Run
--  Principio: el público NO puede leer ni escribir tablas con datos de
--  clientas. Solo puede usar 2 funciones controladas (reservar / inscribirse)
--  y ver información pública (servicios, horarios). Admin = todo.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tablas ----------
create table if not exists public.services (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 2 and 100),
  description  text check (char_length(description) <= 300),
  duration_min int  not null check (duration_min between 30 and 600 and duration_min % 30 = 0),
  active       boolean not null default true,
  sort         int not null default 0
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.settings (
  key   text primary key,
  value jsonb not null
);

create table if not exists public.schedule (
  weekday    int primary key check (weekday between 0 and 6), -- 0 = domingo
  active     boolean not null default true,
  open_time  time not null default '09:00',
  close_time time not null default '19:00',
  check (close_time > open_time)
);

create table if not exists public.blocked_dates (
  day    date primary key,
  reason text check (char_length(reason) <= 100)
);

create table if not exists public.bookings (
  id           uuid primary key default gen_random_uuid(),
  service_id   uuid not null references public.services(id),
  day          date not null,
  start_time   time not null,
  end_time     time not null,
  client_name  text not null check (char_length(client_name) between 2 and 80),
  client_phone text not null check (client_phone ~ '^[0-9+() -]{8,20}$'),
  client_email text check (char_length(client_email) <= 120),
  notes        text check (char_length(notes) <= 500),
  status       text not null default 'pending'
               check (status in ('pending','confirmed','rejected','cancelled')),
  created_at   timestamptz not null default now(),
  check (end_time > start_time)
);
create index if not exists bookings_day_idx on public.bookings(day, start_time);

create table if not exists public.course_enrollments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 80),
  phone      text not null check (phone ~ '^[0-9+() -]{8,20}$'),
  email      text check (char_length(email) <= 120),
  message    text check (char_length(message) <= 500),
  status     text not null default 'pending' check (status in ('pending','contacted','cancelled')),
  created_at timestamptz not null default now()
);

-- ---------- Función auxiliar: ¿es admin? ----------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.admins where user_id = auth.uid()); $$;

-- ---------- Seguridad a nivel de fila (RLS) ----------
alter table public.services           enable row level security;
alter table public.admins             enable row level security;
alter table public.settings           enable row level security;
alter table public.schedule           enable row level security;
alter table public.blocked_dates      enable row level security;
alter table public.bookings           enable row level security;
alter table public.course_enrollments enable row level security;

-- Quitar permisos por defecto y dar solo lo necesario
revoke all on all tables in schema public from anon, authenticated;
grant select on public.services, public.schedule, public.blocked_dates, public.settings to anon, authenticated;
grant select on public.admins to authenticated;
grant insert, update, delete on public.services, public.schedule, public.blocked_dates, public.settings to authenticated;
grant select, update, delete on public.bookings, public.course_enrollments to authenticated;

-- Público: solo información pública
drop policy if exists "public read services" on public.services;
create policy "public read services" on public.services for select using (active or public.is_admin());

drop policy if exists "public read schedule" on public.schedule;
create policy "public read schedule" on public.schedule for select using (true);

drop policy if exists "public read blocked" on public.blocked_dates;
create policy "public read blocked" on public.blocked_dates for select using (true);

drop policy if exists "public read settings" on public.settings;
create policy "public read settings" on public.settings for select
  using (key in ('courses_open','courses_info') or public.is_admin());

-- Admin: control total (solo si su usuario está en la tabla admins)
drop policy if exists "admin services" on public.services;
create policy "admin services" on public.services for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin schedule" on public.schedule;
create policy "admin schedule" on public.schedule for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin blocked" on public.blocked_dates;
create policy "admin blocked" on public.blocked_dates for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin settings" on public.settings;
create policy "admin settings" on public.settings for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin bookings" on public.bookings;
create policy "admin bookings" on public.bookings for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin enrollments" on public.course_enrollments;
create policy "admin enrollments" on public.course_enrollments for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "read own admin row" on public.admins;
create policy "read own admin row" on public.admins for select using (user_id = auth.uid());

-- ---------- Horarios ocupados (SIN datos personales) ----------
create or replace function public.get_busy(p_from date, p_to date)
returns table(day date, start_time time, end_time time)
language sql stable security definer set search_path = public
as $$
  select b.day, b.start_time, b.end_time
  from public.bookings b
  where b.status in ('pending','confirmed')
    and b.day between p_from and least(p_to, p_from + 200);
$$;

-- ---------- Crear reserva (única puerta de entrada pública) ----------
create or replace function public.create_booking(
  p_service uuid, p_day date, p_start time,
  p_name text, p_phone text, p_email text, p_notes text, p_hp text default ''
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_dur int; v_end time; v_sch public.schedule%rowtype;
  v_now timestamp := (now() at time zone 'America/Cancun');
  v_id uuid;
begin
  if coalesce(p_hp,'') <> '' then raise exception 'invalid'; end if;  -- trampa anti-bots

  p_name  := btrim(coalesce(p_name,''));
  p_phone := btrim(coalesce(p_phone,''));
  p_email := nullif(btrim(coalesce(p_email,'')),'');
  p_notes := nullif(left(btrim(coalesce(p_notes,'')),500),'');

  if char_length(p_name) not between 2 and 80 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^[0-9+() -]{8,20}$' then raise exception 'invalid_phone'; end if;
  if p_email is not null and (char_length(p_email) > 120 or p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    then raise exception 'invalid_email'; end if;

  select duration_min into v_dur from public.services where id = p_service and active;
  if v_dur is null then raise exception 'invalid_service'; end if;

  if p_day < v_now::date or p_day > v_now::date + 180 then raise exception 'invalid_day'; end if;
  if extract(minute from p_start)::int % 30 <> 0 then raise exception 'invalid_time'; end if;
  if (p_day + p_start) < v_now + interval '2 hours' then raise exception 'too_soon'; end if;

  select * into v_sch from public.schedule where weekday = extract(dow from p_day)::int and active;
  if not found then raise exception 'closed_day'; end if;
  if exists (select 1 from public.blocked_dates where day = p_day) then raise exception 'closed_day'; end if;

  v_end := p_start + make_interval(mins => v_dur);
  if v_end <= p_start or p_start < v_sch.open_time or v_end > v_sch.close_time
    then raise exception 'outside_hours'; end if;

  perform pg_advisory_xact_lock(hashtext('bookings:' || p_day::text));  -- evita doble reserva simultánea

  if exists (select 1 from public.bookings
             where day = p_day and status in ('pending','confirmed')
               and start_time < v_end and end_time > p_start)
    then raise exception 'slot_taken'; end if;

  -- límites anti-abuso
  if (select count(*) from public.bookings
      where client_phone = p_phone and created_at > now() - interval '24 hours') >= 3
    then raise exception 'rate_limit'; end if;
  if (select count(*) from public.bookings where status = 'pending') >= 60
    then raise exception 'rate_limit'; end if;

  insert into public.bookings(service_id, day, start_time, end_time, client_name, client_phone, client_email, notes)
  values (p_service, p_day, p_start, v_end, p_name, p_phone, p_email, p_notes)
  returning id into v_id;
  return v_id;
end $$;

-- ---------- Inscripción a cursos (solo si los cursos están abiertos) ----------
create or replace function public.create_enrollment(
  p_name text, p_phone text, p_email text, p_message text, p_hp text default ''
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_open boolean;
begin
  if coalesce(p_hp,'') <> '' then raise exception 'invalid'; end if;
  select coalesce((value)::text = 'true', false) into v_open from public.settings where key = 'courses_open';
  if not coalesce(v_open,false) then raise exception 'courses_closed'; end if;

  p_name  := btrim(coalesce(p_name,''));
  p_phone := btrim(coalesce(p_phone,''));
  p_email := nullif(btrim(coalesce(p_email,'')),'');
  p_message := nullif(left(btrim(coalesce(p_message,'')),500),'');

  if char_length(p_name) not between 2 and 80 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^[0-9+() -]{8,20}$' then raise exception 'invalid_phone'; end if;
  if p_email is not null and (char_length(p_email) > 120 or p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    then raise exception 'invalid_email'; end if;

  if exists (select 1 from public.course_enrollments
             where phone = p_phone and status <> 'cancelled' and created_at > now() - interval '30 days')
    then raise exception 'already_registered'; end if;
  if (select count(*) from public.course_enrollments where created_at > now() - interval '1 hour') >= 20
    then raise exception 'rate_limit'; end if;

  insert into public.course_enrollments(name, phone, email, message)
  values (p_name, p_phone, p_email, p_message) returning id into v_id;
  return v_id;
end $$;

-- Solo estas funciones son públicas
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.get_busy(date, date)                         to anon, authenticated;
grant execute on function public.create_booking(uuid,date,time,text,text,text,text,text) to anon, authenticated;
grant execute on function public.create_enrollment(text,text,text,text,text)  to anon, authenticated;
grant execute on function public.is_admin()                                   to anon, authenticated;

-- ---------- Datos iniciales ----------
insert into public.settings(key, value) values
  ('courses_open', 'false'::jsonb),
  ('courses_info', '{"title":"Curso de automaquillaje y maquillaje profesional","description":"Cupo limitado. Déjame tus datos y te contacto con fechas, temario e inversión."}'::jsonb)
on conflict (key) do nothing;

insert into public.schedule(weekday, active, open_time, close_time) values
  (0,false,'09:00','19:00'),(1,true,'09:00','19:00'),(2,true,'09:00','19:00'),
  (3,true,'09:00','19:00'),(4,true,'09:00','19:00'),(5,true,'09:00','19:00'),(6,true,'08:00','18:00')
on conflict (weekday) do nothing;

insert into public.services(name, description, duration_min, sort)
select * from (values
  ('Maquillaje y peinado de novia', 'Look completo para el día más importante. Incluye retoque de cortesía.', 210, 1),
  ('Maquillaje de novia · solo maquillaje', 'Piel luminosa y duradera, pensada para fotos y video.', 120, 2),
  ('Peinado de novia', 'Recogidos, ondas, semirecogidos y estilos a tu medida.', 120, 3),
  ('Boda · madrina, mamá o invitada', 'Maquillaje y peinado para acompañar el gran día.', 120, 4),
  ('XV años', 'Maquillaje y peinado para tu fiesta de quince.', 150, 5),
  ('Maquillaje social', 'Cenas, graduaciones, eventos y sesiones de fotos.', 90, 6),
  ('Peinado social', 'Peinado para evento, solo o con maquillaje.', 60, 7),
  ('Prueba de maquillaje o peinado', 'Ensayo previo para que el día de tu boda todo sea perfecto.', 120, 8)
) as v(name, description, duration_min, sort)
where not exists (select 1 from public.services);
