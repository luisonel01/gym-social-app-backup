
-- ============================================================
-- GYM SOCIAL DISPLAY v1
-- Migracion inicial de pantallas de gimnasio
-- ============================================================

begin;

-- 1. Ampliar la configuracion existente de pantallas

alter table public.screen_settings
  add column if not exists show_attending_now boolean not null default true,
  add column if not exists show_challenges boolean not null default true,
  add column if not exists show_posts boolean not null default true,
  add column if not exists show_announcements boolean not null default true,
  add column if not exists show_quarterly_progress boolean not null default false,
  add column if not exists refresh_seconds integer not null default 30,
  add column if not exists announcement_frequency integer not null default 3;

alter table public.screen_settings
  drop constraint if exists screen_settings_refresh_seconds_check,
  add constraint screen_settings_refresh_seconds_check
    check (refresh_seconds between 15 and 300),
  drop constraint if exists screen_settings_announcement_frequency_check,
  add constraint screen_settings_announcement_frequency_check
    check (announcement_frequency between 1 and 20);



-- ============================================================
-- 2. DISPOSITIVOS REGISTRADOS
-- ============================================================

create table if not exists public.screen_devices (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  device_name text not null
    check (char_length(trim(device_name)) between 2 and 80),
  device_token_hash text not null unique
    check (device_token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,

  constraint screen_devices_revocation_consistency
    check (
      (status = 'active' and revoked_at is null)
      or
      (status = 'revoked' and revoked_at is not null)
    )
);

create index if not exists screen_devices_gym_status_idx
  on public.screen_devices (gym_id, status, created_at desc);


-- ============================================================
-- 3. CODIGOS TEMPORALES DE EMPAREJAMIENTO
-- ============================================================

create table if not exists public.screen_pairing_codes (
  id uuid primary key default gen_random_uuid(),

  gym_id uuid not null
    references public.gyms(id) on delete cascade,

  code_hash text not null unique
    check (code_hash ~ '^[0-9a-f]{64}$'),

  device_name text not null
    check (char_length(trim(device_name)) between 2 and 80),

  expires_at timestamptz not null,
  used_at timestamptz,

  created_by uuid not null
    references auth.users(id),

  created_at timestamptz not null default now(),

  constraint screen_pairing_codes_expiry_check
    check (expires_at > created_at)
);

create index if not exists screen_pairing_codes_gym_expiry_idx
  on public.screen_pairing_codes (gym_id, expires_at desc)
  where used_at is null;



-- ============================================================
-- 4. SESIONES PRIVADAS DE DISPOSITIVOS
-- ============================================================

create table if not exists public.screen_sessions (
  id uuid primary key default gen_random_uuid(),

  device_id uuid not null
    references public.screen_devices(id) on delete cascade,

  session_token_hash text not null unique
    check (session_token_hash ~ '^[0-9a-f]{64}$'),

  expires_at timestamptz not null,
  revoked_at timestamptz,

  created_at timestamptz not null default now(),

  constraint screen_sessions_expiry_check
    check (expires_at > created_at)
);

create index if not exists screen_sessions_device_expiry_idx
  on public.screen_sessions (device_id, expires_at desc);



-- ============================================================
-- 5. ANUNCIOS DEL GIMNASIO
-- ============================================================

create table if not exists public.screen_announcements (
  id uuid primary key default gen_random_uuid(),

  gym_id uuid not null
    references public.gyms(id) on delete cascade,

  title text not null
    check (char_length(trim(title)) between 1 and 100),

  message text not null default ''
    check (char_length(message) <= 1000),

  media_path text,

  media_type text
    check (media_type is null or media_type in ('image', 'video')),

  priority smallint not null default 0
    check (priority in (0, 1, 2)),

  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,

  duration_seconds integer not null default 10
    check (duration_seconds between 5 and 120),

  is_active boolean not null default true,

  created_by uuid not null
    references auth.users(id),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint screen_announcements_window_check
    check (ends_at > starts_at),

  constraint screen_announcements_media_pair_check
    check (
      (media_path is null and media_type is null)
      or
      (media_path is not null and media_type is not null)
    )
);

create index if not exists screen_announcements_active_window_idx
  on public.screen_announcements
  (gym_id, priority desc, starts_at, ends_at)
  where is_active = true;



-- ============================================================
-- 6. CONFIGURACION DE ROTACION DE SECCIONES
-- ============================================================

create table if not exists public.screen_rotation_items (
  id uuid primary key default gen_random_uuid(),

  gym_id uuid not null
    references public.gyms(id) on delete cascade,

  section_key text not null
    check (section_key in (
      'welcome',
      'attending_now',
      'quarterly_progress',
      'rankings',
      'challenges',
      'community_posts',
      'announcements',
      'motivation'
    )),

  position integer not null
    check (position between 0 and 100),

  duration_seconds integer not null default 12
    check (duration_seconds between 5 and 180),

  is_enabled boolean not null default true,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint screen_rotation_items_gym_section_unique
    unique (gym_id, section_key),

  constraint screen_rotation_items_gym_position_unique
    unique (gym_id, position)
);

create index if not exists screen_rotation_items_gym_enabled_position_idx
  on public.screen_rotation_items
  (gym_id, is_enabled, position);



-- ============================================================
-- 7. SEGURIDAD RLS PARA GYM SOCIAL DISPLAY
-- ============================================================

-- Activar RLS en las cinco tablas nuevas

alter table public.screen_devices enable row level security;
alter table public.screen_pairing_codes enable row level security;
alter table public.screen_sessions enable row level security;
alter table public.screen_announcements enable row level security;
alter table public.screen_rotation_items enable row level security;


-- DISPOSITIVOS: los administradores pueden consultar sus pantallas

drop policy if exists screen_devices_admin_select on public.screen_devices;

create policy screen_devices_admin_select
  on public.screen_devices
  for select
  to authenticated
  using (
    public.has_gym_role(gym_id, array['owner', 'admin'])
  );


-- ANUNCIOS: consultar

drop policy if exists screen_announcements_admin_select on public.screen_announcements;

create policy screen_announcements_admin_select
  on public.screen_announcements
  for select
  to authenticated
  using (
    public.has_gym_role(gym_id, array['owner', 'admin'])
  );


-- ANUNCIOS: crear

drop policy if exists screen_announcements_admin_insert on public.screen_announcements;

create policy screen_announcements_admin_insert
  on public.screen_announcements
  for insert
  to authenticated
  with check (
    public.has_gym_role(gym_id, array['owner', 'admin'])
    and created_by = auth.uid()
  );


-- ANUNCIOS: modificar

drop policy if exists screen_announcements_admin_update on public.screen_announcements;

create policy screen_announcements_admin_update
  on public.screen_announcements
  for update
  to authenticated
  using (
    public.has_gym_role(gym_id, array['owner', 'admin'])
  )
  with check (
    public.has_gym_role(gym_id, array['owner', 'admin'])
    and created_by = auth.uid()
  );


-- ANUNCIOS: eliminar

drop policy if exists screen_announcements_admin_delete on public.screen_announcements;

create policy screen_announcements_admin_delete
  on public.screen_announcements
  for delete
  to authenticated
  using (
    public.has_gym_role(gym_id, array['owner', 'admin'])
  );


-- ROTACION: administracion completa por gimnasio

drop policy if exists screen_rotation_items_admin_all on public.screen_rotation_items;

create policy screen_rotation_items_admin_all
  on public.screen_rotation_items
  for all
  to authenticated
  using (
    public.has_gym_role(gym_id, array['owner', 'admin'])
  )
  with check (
    public.has_gym_role(gym_id, array['owner', 'admin'])
  );



-- ============================================================
-- 8. PERMISOS SQL PARA GYM SOCIAL DISPLAY
-- ============================================================

-- Eliminar permisos generales de usuarios y visitantes

revoke all on public.screen_devices
  from anon, authenticated;

revoke all on public.screen_pairing_codes
  from anon, authenticated;

revoke all on public.screen_sessions
  from anon, authenticated;

revoke all on public.screen_announcements
  from anon, authenticated;

revoke all on public.screen_rotation_items
  from anon, authenticated;


-- Administradores: solamente datos no secretos de dispositivos

grant select (
  id,
  gym_id,
  device_name,
  status,
  last_seen_at,
  created_at,
  revoked_at
)
on public.screen_devices
to authenticated;


-- Administradores: gestionar anuncios

grant select, insert, update, delete
on public.screen_announcements
to authenticated;


-- Administradores: gestionar rotaciones

grant select, insert, update, delete
on public.screen_rotation_items
to authenticated;


-- Servidor: acceso completo mediante service_role

grant all on public.screen_devices to service_role;
grant all on public.screen_pairing_codes to service_role;
grant all on public.screen_sessions to service_role;
grant all on public.screen_announcements to service_role;
grant all on public.screen_rotation_items to service_role;



-- ============================================================
-- 9. FUNCION PARA REVOCAR UNA PANTALLA
-- ============================================================

create or replace function public.revoke_screen_device(
  p_device_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin

  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  update public.screen_devices d
  set
    status = 'revoked',
    revoked_at = now()

  where d.id = p_device_id
    and d.status = 'active'
    and public.has_gym_role(
      d.gym_id,
      array['owner', 'admin']
    );

  if not found then
    raise exception
      'La pantalla no existe, ya fue revocada o no tienes permisos.';
  end if;

  update public.screen_sessions s
  set revoked_at = now()
  where s.device_id = p_device_id
    and s.revoked_at is null;

end;
$function$;


-- Permisos de ejecucion de la funcion

revoke all on function public.revoke_screen_device(uuid)
  from public, anon;

grant execute on function public.revoke_screen_device(uuid)
  to authenticated;

-- Confirmar todos los cambios de la migracion
commit;
