-- GYM SOCIAL | Supabase/Postgres initial schema
-- Supabase SQL Editor setup. Safe to rerun after partial execution: app-owned policies are replaced by name.
-- Row Level Security is enabled on every app table.

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Profiles and multi-gym tenancy
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Socio' check (char_length(full_name) between 1 and 80),
  username text not null,
  bio varchar(90) not null default '' check (char_length(bio) <= 90),
  avatar_path text,
  social_links jsonb not null default '{}'::jsonb,
  profile_visibility text not null default 'members' check (profile_visibility in ('members','private','public')),
  public_screen_opt_in boolean not null default false,
  training_days smallint[] not null default '{}'::smallint[],
  training_start time,
  training_end time,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_training_window check (
    (training_start is null and training_end is null) or
    (training_start is not null and training_end is not null and training_start <> training_end)
  )
);
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));

create table if not exists public.gyms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 100),
  slug text not null unique,
  invite_code text not null unique,
  logo_path text,
  timezone text not null default 'America/Mexico_City',
  status text not null default 'active' check (status in ('active','paused','closed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gym_memberships (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','staff','member')),
  status text not null default 'active' check (status in ('active','invited','suspended','left')),
  joined_at timestamptz not null default now(),
  unique (gym_id, user_id)
);
create index if not exists gym_memberships_user_idx on public.gym_memberships(user_id, status);
create index if not exists gym_memberships_gym_idx on public.gym_memberships(gym_id, status);

-- Helper functions are SECURITY DEFINER to avoid recursive membership RLS checks.
create or replace function public.is_active_gym_member(p_gym_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.gym_memberships m
    where m.gym_id = p_gym_id and m.user_id = auth.uid() and m.status = 'active'
  );
$$;

create or replace function public.has_gym_role(p_gym_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.gym_memberships m
    where m.gym_id = p_gym_id and m.user_id = auth.uid()
      and m.status = 'active' and m.role = any(p_roles)
  );
$$;


create or replace function public.is_active_gym_member_for(p_gym_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.gym_memberships m
    where m.gym_id = p_gym_id and m.user_id = p_user_id and m.status = 'active'
  );
$$;


create or replace function public.shares_active_gym(p_other_user_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.gym_memberships mine
    join public.gym_memberships theirs on theirs.gym_id = mine.gym_id
    where mine.user_id = auth.uid() and mine.status = 'active'
      and theirs.user_id = p_other_user_id and theirs.status = 'active'
  );
$$;

create or replace function public.can_view_profile(p_target_user_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_target_user_id and (
      p.id = auth.uid() or p.profile_visibility = 'public' or
      (p.profile_visibility = 'members' and public.shares_active_gym(p.id))
    )
  );
$$;

-- Create profile automatically on Auth signup.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_username text;
begin
  v_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Socio');
  v_username := left(lower(regexp_replace(coalesce(nullif(new.raw_user_meta_data ->> 'username',''), 'member'), '[^a-z0-9_]', '', 'g')),20) || '_' || substr(replace(new.id::text,'-',''),1,6);
  insert into public.profiles(id, full_name, username)
  values (new.id, left(v_name,80), left(v_username,30))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users for each row execute procedure public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles for each row execute procedure public.set_updated_at();
drop trigger if exists gyms_set_updated_at on public.gyms;
create trigger gyms_set_updated_at before update on public.gyms for each row execute procedure public.set_updated_at();

-- Secure onboarding actions. The client cannot insert memberships directly.
create or replace function public.create_gym(p_name text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_slug text;
  v_code text;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
  if char_length(trim(coalesce(p_name,''))) < 2 then raise exception 'El nombre del gimnasio es demasiado corto.'; end if;
  v_id := gen_random_uuid();
  v_slug := trim(both '-' from regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g')) || '-' || substr(v_id::text,1,8);
  v_code := upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.gyms(id,name,slug,invite_code,created_by)
  values (v_id,left(trim(p_name),100),v_slug,v_code,auth.uid());
  insert into public.gym_memberships(gym_id,user_id,role,status)
  values (v_id,auth.uid(),'owner','active');
  return v_id;
end;
$$;

create or replace function public.join_gym_by_code(p_invite_code text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_gym_id uuid;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
  select id into v_gym_id from public.gyms
    where invite_code = upper(trim(coalesce(p_invite_code,''))) and status = 'active';
  if v_gym_id is null then raise exception 'Código de gimnasio no válido.'; end if;
  insert into public.gym_memberships(gym_id,user_id,role,status)
  values (v_gym_id,auth.uid(),'member','active')
  on conflict (gym_id,user_id) do update set status='active';
  return v_gym_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Community feed (no comments, as requested)
-- -----------------------------------------------------------------------------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body varchar(500) not null default '' check (char_length(body) <= 500),
  media_path text,
  media_type text check (media_type in ('image','video')),
  created_at timestamptz not null default now(),
  constraint post_has_content check (char_length(trim(body)) > 0 or media_path is not null),
  constraint post_media_pair check ((media_path is null and media_type is null) or (media_path is not null and media_type is not null))
);
create index if not exists posts_gym_created_idx on public.posts(gym_id, created_at desc);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id,user_id)
);

create table if not exists public.follow_requests (
  gym_id uuid not null references public.gyms(id) on delete cascade,
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (gym_id,follower_id,followed_id),
  check (follower_id <> followed_id)
);

-- Maps a gym's access-control card/member identifier to a GYM SOCIAL account.
-- Only gym owners/admins can manage this mapping; the device webhook uses service role.
create table if not exists public.gym_access_credentials (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  external_member_ref text not null,
  status text not null default 'active' check (status in ('active','revoked')),
  created_at timestamptz not null default now(),
  unique (gym_id, external_member_ref),
  unique (gym_id, user_id)
);

-- One independent webhook secret per gym. The plain secret is returned only once
-- by the gym owner/admin; only the trusted Edge Function can read the hash.
create table if not exists public.gym_access_integrations (
  gym_id uuid primary key references public.gyms(id) on delete cascade,
  secret_hash text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create or replace function public.set_gym_access_secret_hash(p_gym_id uuid, p_secret_hash text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.has_gym_role(p_gym_id,array['owner','admin']) then
    raise exception 'Solo el propietario o un administrador puede generar esta clave.';
  end if;
  if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'La huella de la clave no tiene un formato válido.';
  end if;
  insert into public.gym_access_integrations(gym_id,secret_hash,enabled,updated_at)
  values (p_gym_id,p_secret_hash,true,now())
  on conflict (gym_id) do update set
    secret_hash=excluded.secret_hash, enabled=true, updated_at=now();
end;
$$;

-- -----------------------------------------------------------------------------
-- Automatic attendance: gateway sends entry + exit events; no manual approval.
-- -----------------------------------------------------------------------------
create table if not exists public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null check (event_type in ('entry','exit')),
  external_event_id text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  unique (gym_id,external_event_id)
);

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  entry_at timestamptz not null,
  exit_at timestamptz,
  duration_minutes integer,
  valid_session boolean not null default false,
  created_at timestamptz not null default now(),
  check (exit_at is null or exit_at >= entry_at),
  check (duration_minutes is null or duration_minutes >= 0)
);
create unique index if not exists one_open_attendance_session on public.attendance_sessions(gym_id,user_id) where exit_at is null;
create index if not exists attendance_sessions_member_idx on public.attendance_sessions(gym_id,user_id,entry_at desc);

-- This RPC is called only by a trusted integration (e.g. a gym access-control webhook).
-- Keep the service-role key on the server/Edge Function; never place it in the browser.
create or replace function public.record_access_event(
  p_gym_id uuid,
  p_user_id uuid,
  p_event_type text,
  p_occurred_at timestamptz,
  p_external_event_id text
)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_event_id uuid;
  v_session_id uuid;
  v_entry_at timestamptz;
begin
  if p_event_type not in ('entry','exit') then raise exception 'Tipo de evento no válido.'; end if;
  if p_external_event_id is null or length(trim(p_external_event_id)) = 0 then raise exception 'Falta el ID externo del evento.'; end if;
  if not exists (select 1 from public.gym_memberships where gym_id=p_gym_id and user_id=p_user_id and status='active') then
    raise exception 'El socio no tiene una membresía activa en este gimnasio.';
  end if;

  insert into public.attendance_events(gym_id,user_id,event_type,external_event_id,occurred_at)
  values (p_gym_id,p_user_id,p_event_type,p_external_event_id,p_occurred_at)
  on conflict (gym_id,external_event_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then return null; end if; -- duplicate webhook: idempotent

  perform pg_advisory_xact_lock(hashtextextended(p_gym_id::text || ':' || p_user_id::text,0));

  if p_event_type = 'entry' then
    insert into public.attendance_sessions(gym_id,user_id,entry_at)
    values (p_gym_id,p_user_id,p_occurred_at)
    on conflict (gym_id,user_id) where exit_at is null do nothing;
  else
    select id,entry_at into v_session_id,v_entry_at
    from public.attendance_sessions
    where gym_id=p_gym_id and user_id=p_user_id and exit_at is null
    order by entry_at desc limit 1 for update;
    if v_session_id is not null then
      update public.attendance_sessions
      set exit_at=p_occurred_at,
          duration_minutes=greatest(0,floor(extract(epoch from (p_occurred_at-v_entry_at))/60)::integer),
          valid_session=(p_occurred_at-v_entry_at >= interval '30 minutes')
      where id=v_session_id and p_occurred_at >= v_entry_at;
    end if;
  end if;
  return v_event_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lift verification, monthly rankings and gym-created challenges
-- -----------------------------------------------------------------------------
create table if not exists public.lift_submissions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  exercise text not null check (exercise in ('Press de banca','Sentadilla','Peso muerto','Dominadas','Otro')),
  bodyweight_kg numeric(6,2),
  category text not null,
  weight_kg numeric(7,2) not null check (weight_kg > 0),
  video_path text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  verifier_id uuid references public.profiles(id),
  verification_note varchar(300),
  submitted_at timestamptz not null default now(),
  verified_at timestamptz,
  ranking_month date not null default date_trunc('month', now())::date,
  check (ranking_month = date_trunc('month', ranking_month)::date)
);
create index if not exists lift_rank_idx on public.lift_submissions(gym_id,ranking_month,exercise,category,status,weight_kg desc);

-- Lock the competition month to the gym's own timezone; clients cannot choose it.
create or replace function public.set_lift_ranking_month()
returns trigger language plpgsql set search_path = public
as $$
declare
  v_timezone text;
begin
  select timezone into v_timezone from public.gyms where id = new.gym_id;
  if v_timezone is null or not exists (select 1 from pg_timezone_names where name = v_timezone) then
    v_timezone := 'America/Mexico_City';
  end if;
  new.ranking_month := date_trunc('month', now() at time zone v_timezone)::date;
  return new;
end;
$$;
drop trigger if exists lift_submissions_set_ranking_month on public.lift_submissions;
create trigger lift_submissions_set_ranking_month
before insert or update of gym_id on public.lift_submissions
for each row execute function public.set_lift_ranking_month();

create or replace view public.monthly_rankings with (security_invoker = true) as
select distinct on (gym_id,ranking_month,exercise,category,user_id)
       id as lift_id, gym_id, ranking_month, exercise, category, user_id,
       weight_kg as best_weight_kg, video_path, verified_at
from public.lift_submissions
where status='approved'
order by gym_id,ranking_month,exercise,category,user_id,weight_kg desc,verified_at desc nulls last;

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 90),
  description varchar(500) not null default '',
  challenge_type text not null default 'attendance' check (challenge_type in ('attendance','strength','team','custom')),
  starts_at date not null,
  ends_at date not null,
  reward text,
  status text not null default 'draft' check (status in ('draft','active','paused','completed')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check (ends_at >= starts_at)
);
create index if not exists challenges_gym_status_idx on public.challenges(gym_id,status,starts_at);

create table if not exists public.challenge_participants (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (challenge_id,user_id)
);

create table if not exists public.screen_settings (
  gym_id uuid primary key references public.gyms(id) on delete cascade,
  enabled boolean not null default true,
  rotation_seconds integer not null default 3600 check (rotation_seconds >= 60),
  show_monthly_rankings boolean not null default true,
  show_random_member boolean not null default true,
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.gyms enable row level security;
alter table public.gym_memberships enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.follow_requests enable row level security;
alter table public.gym_access_credentials enable row level security;
alter table public.gym_access_integrations enable row level security;
alter table public.attendance_events enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.lift_submissions enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_participants enable row level security;
alter table public.screen_settings enable row level security;

-- Idempotency: this initial setup may be rerun after a partial execution.
-- Recreate only the policies owned by this GYM SOCIAL schema; no app data is deleted.
DROP POLICY IF EXISTS "profiles_select_visible" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_self" ON public.profiles;
DROP POLICY IF EXISTS "gyms_select_members" ON public.gyms;
DROP POLICY IF EXISTS "gyms_update_admins" ON public.gyms;
DROP POLICY IF EXISTS "memberships_select_same_gym" ON public.gym_memberships;
DROP POLICY IF EXISTS "posts_select_members" ON public.posts;
DROP POLICY IF EXISTS "posts_insert_self" ON public.posts;
DROP POLICY IF EXISTS "posts_delete_self_or_admin" ON public.posts;
DROP POLICY IF EXISTS "likes_select_gym_members" ON public.post_likes;
DROP POLICY IF EXISTS "likes_insert_self" ON public.post_likes;
DROP POLICY IF EXISTS "likes_delete_self" ON public.post_likes;
DROP POLICY IF EXISTS "follows_select_participants" ON public.follow_requests;
DROP POLICY IF EXISTS "follows_create_self" ON public.follow_requests;
DROP POLICY IF EXISTS "follows_update_recipient" ON public.follow_requests;
DROP POLICY IF EXISTS "follows_delete_participant" ON public.follow_requests;
DROP POLICY IF EXISTS "access_credentials_admin_all" ON public.gym_access_credentials;
DROP POLICY IF EXISTS "attendance_sessions_select_self_or_staff" ON public.attendance_sessions;
DROP POLICY IF EXISTS "attendance_events_select_self_or_staff" ON public.attendance_events;
DROP POLICY IF EXISTS "lifts_select_visible_to_owner_or_gym" ON public.lift_submissions;
DROP POLICY IF EXISTS "lifts_insert_self" ON public.lift_submissions;
DROP POLICY IF EXISTS "lifts_review_staff" ON public.lift_submissions;
DROP POLICY IF EXISTS "challenges_select_active_members_or_staff" ON public.challenges;
DROP POLICY IF EXISTS "challenges_insert_admin" ON public.challenges;
DROP POLICY IF EXISTS "challenges_update_admin" ON public.challenges;
DROP POLICY IF EXISTS "challenge_participants_select_members" ON public.challenge_participants;
DROP POLICY IF EXISTS "challenge_participants_join_self" ON public.challenge_participants;
DROP POLICY IF EXISTS "challenge_participants_leave_self" ON public.challenge_participants;
DROP POLICY IF EXISTS "screen_settings_select_members" ON public.screen_settings;
DROP POLICY IF EXISTS "screen_settings_admin_all" ON public.screen_settings;
DROP POLICY IF EXISTS "gym_media_select_members" ON storage.objects;
DROP POLICY IF EXISTS "gym_media_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "gym_media_update_own" ON storage.objects;
DROP POLICY IF EXISTS "gym_media_delete_own_or_admin" ON storage.objects;
DROP POLICY IF EXISTS "lift_media_select_submitter_staff_or_approved" ON storage.objects;
DROP POLICY IF EXISTS "lift_media_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "lift_media_update_own" ON storage.objects;
DROP POLICY IF EXISTS "lift_media_delete_own_or_staff" ON storage.objects;
DROP POLICY IF EXISTS "profile_media_select_visible" ON storage.objects;
DROP POLICY IF EXISTS "profile_media_insert_self" ON storage.objects;
DROP POLICY IF EXISTS "profile_media_update_self" ON storage.objects;
DROP POLICY IF EXISTS "profile_media_delete_self" ON storage.objects;

-- Profiles: self, public profiles, or members sharing an active gym.
create policy "profiles_select_visible" on public.profiles for select to authenticated
using (public.can_view_profile(id));
create policy "profiles_update_self" on public.profiles for update to authenticated
using (id=auth.uid()) with check (id=auth.uid());

create policy "gyms_select_members" on public.gyms for select to authenticated
using (public.is_active_gym_member(id));
create policy "gyms_update_admins" on public.gyms for update to authenticated
using (public.has_gym_role(id,array['owner','admin']))
with check (public.has_gym_role(id,array['owner','admin']));

create policy "memberships_select_same_gym" on public.gym_memberships for select to authenticated
using (user_id=auth.uid() or public.is_active_gym_member(gym_id));

create policy "posts_select_members" on public.posts for select to authenticated
using (public.is_active_gym_member(gym_id));
create policy "posts_insert_self" on public.posts for insert to authenticated
with check (author_id=auth.uid() and public.is_active_gym_member(gym_id));
create policy "posts_delete_self_or_admin" on public.posts for delete to authenticated
using (author_id=auth.uid() or public.has_gym_role(gym_id,array['owner','admin','staff']));

create policy "likes_select_gym_members" on public.post_likes for select to authenticated
using (exists(select 1 from public.posts p where p.id=post_id and public.is_active_gym_member(p.gym_id)));
create policy "likes_insert_self" on public.post_likes for insert to authenticated
with check (user_id=auth.uid() and exists(select 1 from public.posts p where p.id=post_id and public.is_active_gym_member(p.gym_id)));
create policy "likes_delete_self" on public.post_likes for delete to authenticated
using (user_id=auth.uid());

create policy "follows_select_participants" on public.follow_requests for select to authenticated
using (follower_id=auth.uid() or followed_id=auth.uid());
create policy "follows_create_self" on public.follow_requests for insert to authenticated
with check (follower_id=auth.uid() and public.is_active_gym_member(gym_id) and public.is_active_gym_member_for(gym_id,followed_id));
create policy "follows_update_recipient" on public.follow_requests for update to authenticated
using (followed_id=auth.uid()) with check (followed_id=auth.uid());
create policy "follows_delete_participant" on public.follow_requests for delete to authenticated
using (follower_id=auth.uid() or followed_id=auth.uid());

create policy "access_credentials_admin_all" on public.gym_access_credentials for all to authenticated
using (public.has_gym_role(gym_id,array['owner','admin']))
with check (public.has_gym_role(gym_id,array['owner','admin']));

create policy "attendance_sessions_select_self_or_staff" on public.attendance_sessions for select to authenticated
using (user_id=auth.uid() or public.has_gym_role(gym_id,array['owner','admin','staff']));
create policy "attendance_events_select_self_or_staff" on public.attendance_events for select to authenticated
using (user_id=auth.uid() or public.has_gym_role(gym_id,array['owner','admin','staff']));

create policy "lifts_select_visible_to_owner_or_gym" on public.lift_submissions for select to authenticated
using (
  user_id = auth.uid()
  or (status = 'approved' and public.is_active_gym_member(gym_id))
  or public.has_gym_role(gym_id,array['owner','admin','staff'])
);
create policy "lifts_insert_self" on public.lift_submissions for insert to authenticated
with check (user_id=auth.uid() and status='pending' and verifier_id is null and public.is_active_gym_member(gym_id));
create policy "lifts_review_staff" on public.lift_submissions for update to authenticated
using (public.has_gym_role(gym_id,array['owner','admin','staff']))
with check (public.has_gym_role(gym_id,array['owner','admin','staff']));

grant select on public.monthly_rankings to authenticated;

create policy "challenges_select_active_members_or_staff" on public.challenges for select to authenticated
using (
  (status = 'active' and public.is_active_gym_member(gym_id))
  or public.has_gym_role(gym_id,array['owner','admin','staff'])
);
create policy "challenges_insert_admin" on public.challenges for insert to authenticated
with check (created_by=auth.uid() and public.has_gym_role(gym_id,array['owner','admin','staff']));
create policy "challenges_update_admin" on public.challenges for update to authenticated
using (public.has_gym_role(gym_id,array['owner','admin','staff']))
with check (public.has_gym_role(gym_id,array['owner','admin','staff']));

create policy "challenge_participants_select_members" on public.challenge_participants for select to authenticated
using (exists(select 1 from public.challenges c where c.id=challenge_id and public.is_active_gym_member(c.gym_id)));
create policy "challenge_participants_join_self" on public.challenge_participants for insert to authenticated
with check (user_id=auth.uid() and exists(select 1 from public.challenges c where c.id=challenge_id and c.status='active' and public.is_active_gym_member(c.gym_id)));
create policy "challenge_participants_leave_self" on public.challenge_participants for delete to authenticated
using (user_id=auth.uid());

create policy "screen_settings_select_members" on public.screen_settings for select to authenticated
using (public.is_active_gym_member(gym_id));
create policy "screen_settings_admin_all" on public.screen_settings for all to authenticated
using (public.has_gym_role(gym_id,array['owner','admin']))
with check (public.has_gym_role(gym_id,array['owner','admin']));

-- Least-privilege API grants; RLS remains the actual tenant boundary.
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.gyms to authenticated;
grant select on public.gym_memberships to authenticated;
grant select, insert, delete on public.posts to authenticated;
grant select, insert, delete on public.post_likes to authenticated;
grant select, insert, update, delete on public.follow_requests to authenticated;
grant select on public.attendance_events, public.attendance_sessions to authenticated;
grant select, insert, update, delete on public.gym_access_credentials to authenticated;
grant select, insert on public.lift_submissions to authenticated;
revoke update on public.lift_submissions from authenticated;
grant update(status, verifier_id, verification_note, verified_at) on public.lift_submissions to authenticated;
grant select, insert, update on public.challenges to authenticated;
grant select, insert, delete on public.challenge_participants to authenticated;
grant select, insert, update, delete on public.screen_settings to authenticated;

revoke all on function public.is_active_gym_member(uuid) from public, anon;
revoke all on function public.has_gym_role(uuid,text[]) from public, anon;
revoke all on function public.shares_active_gym(uuid) from public, anon;
revoke all on function public.can_view_profile(uuid) from public, anon;
revoke all on function public.is_active_gym_member_for(uuid,uuid) from public, anon;
grant execute on function public.is_active_gym_member(uuid) to authenticated;
grant execute on function public.has_gym_role(uuid,text[]) to authenticated;
grant execute on function public.shares_active_gym(uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;
grant execute on function public.is_active_gym_member_for(uuid,uuid) to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.set_lift_ranking_month() from public, anon, authenticated;
revoke all on function public.create_gym(text) from public, anon;
revoke all on function public.join_gym_by_code(text) from public, anon;
revoke all on function public.set_gym_access_secret_hash(uuid,text) from public, anon;
grant execute on function public.create_gym(text) to authenticated;
grant execute on function public.join_gym_by_code(text) to authenticated;
grant execute on function public.set_gym_access_secret_hash(uuid,text) to authenticated;
revoke all on public.gym_access_integrations from public, anon, authenticated;
grant select on public.gym_access_integrations to service_role;
revoke all on function public.record_access_event(uuid,uuid,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.record_access_event(uuid,uuid,text,timestamptz,text) to service_role;

-- Private media bucket. Object path format: {gym_uuid}/{user_uuid}/{filename}
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('gym-media','gym-media',false,104857600,array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public=false, file_size_limit=104857600,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'];

create policy "gym_media_select_members" on storage.objects for select to authenticated
using (bucket_id='gym-media' and public.is_active_gym_member(((storage.foldername(name))[1])::uuid));
create policy "gym_media_insert_own" on storage.objects for insert to authenticated
with check (
  bucket_id='gym-media'
  and public.is_active_gym_member(((storage.foldername(name))[1])::uuid)
  and (storage.foldername(name))[2]=auth.uid()::text
);
create policy "gym_media_update_own" on storage.objects for update to authenticated
using (bucket_id='gym-media' and (storage.foldername(name))[2]=auth.uid()::text)
with check (bucket_id='gym-media' and (storage.foldername(name))[2]=auth.uid()::text);
create policy "gym_media_delete_own_or_admin" on storage.objects for delete to authenticated
using (
  bucket_id='gym-media' and (
    (storage.foldername(name))[2]=auth.uid()::text
    or public.has_gym_role(((storage.foldername(name))[1])::uuid,array['owner','admin'])
  )
);

-- Lift videos have stricter visibility: submitter and staff while pending;
-- all active gym members only after the mark has been approved.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('lift-media','lift-media',false,104857600,array['video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public=false, file_size_limit=104857600,
  allowed_mime_types=array['video/mp4','video/quicktime','video/webm'];

create policy "lift_media_select_submitter_staff_or_approved" on storage.objects for select to authenticated
using (
  bucket_id='lift-media' and (
    (storage.foldername(name))[2]=auth.uid()::text
    or public.has_gym_role(((storage.foldername(name))[1])::uuid,array['owner','admin','staff'])
    or exists (
      select 1 from public.lift_submissions ls
      where ls.video_path=name and ls.gym_id=((storage.foldername(name))[1])::uuid
        and ls.status='approved' and public.is_active_gym_member(ls.gym_id)
    )
  )
);
create policy "lift_media_insert_own" on storage.objects for insert to authenticated
with check (
  bucket_id='lift-media'
  and public.is_active_gym_member(((storage.foldername(name))[1])::uuid)
  and (storage.foldername(name))[2]=auth.uid()::text
);
create policy "lift_media_update_own" on storage.objects for update to authenticated
using (
  bucket_id='lift-media'
  and public.is_active_gym_member(((storage.foldername(name))[1])::uuid)
  and (storage.foldername(name))[2]=auth.uid()::text
)
with check (
  bucket_id='lift-media'
  and public.is_active_gym_member(((storage.foldername(name))[1])::uuid)
  and (storage.foldername(name))[2]=auth.uid()::text
);
create policy "lift_media_delete_own_or_staff" on storage.objects for delete to authenticated
using (
  bucket_id='lift-media' and (
    (storage.foldername(name))[2]=auth.uid()::text
    or public.has_gym_role(((storage.foldername(name))[1])::uuid,array['owner','admin','staff'])
  )
);

-- Separate profile photos from gym-only post/lift media so a member's chosen
-- avatar can be seen by authorized followers across more than one gym.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('profile-media','profile-media',false,8388608,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=8388608,
  allowed_mime_types=array['image/jpeg','image/png','image/webp'];

create policy "profile_media_select_visible" on storage.objects for select to authenticated
using (
  bucket_id='profile-media' and (
    (storage.foldername(name))[1]=auth.uid()::text
    or public.can_view_profile(((storage.foldername(name))[1])::uuid)
  )
);
create policy "profile_media_insert_self" on storage.objects for insert to authenticated
with check (bucket_id='profile-media' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "profile_media_update_self" on storage.objects for update to authenticated
using (bucket_id='profile-media' and (storage.foldername(name))[1]=auth.uid()::text)
with check (bucket_id='profile-media' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "profile_media_delete_self" on storage.objects for delete to authenticated
using (bucket_id='profile-media' and (storage.foldername(name))[1]=auth.uid()::text);

-- End of initial schema.
