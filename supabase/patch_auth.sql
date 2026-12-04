-- 구글 로그인(두 사람) + 내 구글 드라이브 저장소 (2026-12)
-- 여러 번 실행해도 안전합니다. 마지막의 '잠금 켜기'는 로그인이 되는 걸 확인한 뒤에 따로 실행합니다.

-- ---------- 함께 쓰는 사람 (구글 계정 이메일) ----------
create table if not exists public.app_members (
  email    text primary key check (email = lower(email)),
  role     text not null default 'member' check (role in ('owner', 'member')),
  active   boolean not null default true,
  added_at timestamptz not null default now()
);
alter table public.app_members enable row level security;
revoke all on public.app_members from anon, authenticated;

-- 로그인한 사람이 허락된 계정인지 (Supabase 로그인 토큰의 이메일)
create or replace function public._is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
     and exists (select 1 from app_members where active and email = lower(auth.jwt() ->> 'email'));
$$;

-- 작업기(노트북)는 로그인 대신 요청 머리글 x-owner-key로 소유자 키를 보낸다
create or replace function public._owner_header() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select public._owner_ok(nullif(current_setting('request.headers', true), '')::json ->> 'x-owner-key');
$$;

-- 소유자 기능(여행 만들기·지우기 등): 소유자 키 또는 허락된 로그인 계정이면 가능 (두 사람이 같은 기능)
create or replace function public._require_owner(p_key text) returns void
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not (public._owner_ok(p_key) or public._is_member() or public._owner_header()) then
    raise exception '로그인이 필요해요' using errcode = '42501';
  end if;
end $$;

-- 계정 관리 (로그인한 사람끼리)
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('email', lower(auth.jwt() ->> 'email'), 'member', public._is_member(),
    'role', (select role from app_members where active and email = lower(auth.jwt() ->> 'email')));
$$;

create or replace function public.list_members() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._is_member() then raise exception '로그인이 필요해요' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('email', email, 'role', role) order by role desc, added_at)
                   from app_members where active), '[]'::jsonb);
end $$;

create or replace function public.set_member(p_email text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(coalesce(p_email, '')));
begin
  if not exists (select 1 from app_members where active and role = 'owner' and email = lower(auth.jwt() ->> 'email')) then
    raise exception '소유자만 함께 쓰는 사람을 바꿀 수 있어요' using errcode = '42501';
  end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception '이메일 형식이 아니에요'; end if;
  if e = lower(auth.jwt() ->> 'email') and not p_active then raise exception '내 계정은 뺄 수 없어요'; end if;
  insert into app_members (email, role, active) values (e, 'member', p_active)
  on conflict (email) do update set active = excluded.active;
end $$;

-- ---------- 구글 드라이브 연결 (비공개: 서버 함수만) ----------
create table if not exists public.drive_auth (
  id            int primary key default 1 check (id = 1),
  refresh_token text,
  account       text,
  root_folder   text,
  updated_at    timestamptz not null default now()
);
create table if not exists public.drive_folders (
  trip_id   uuid primary key references public.trips on delete cascade,
  folder_id text not null
);
alter table public.drive_auth enable row level security;
alter table public.drive_folders enable row level security;
revoke all on public.drive_auth, public.drive_folders from anon, authenticated;

create or replace function public._drive_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(d) from drive_auth d where id = 1;
$$;
create or replace function public._drive_save(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into drive_auth (id, refresh_token, account, root_folder) values (1, p->>'refresh_token', p->>'account', p->>'root_folder')
  on conflict (id) do update set
    refresh_token = coalesce(excluded.refresh_token, drive_auth.refresh_token),
    account = coalesce(excluded.account, drive_auth.account),
    root_folder = coalesce(excluded.root_folder, drive_auth.root_folder),
    updated_at = now();
end $$;
create or replace function public._drive_trip_folder(p_trip uuid, p_folder text default null) returns text
language plpgsql security definer set search_path = public as $$
declare f text;
begin
  if p_folder is not null then
    insert into drive_folders (trip_id, folder_id) values (p_trip, p_folder)
    on conflict (trip_id) do update set folder_id = excluded.folder_id;
    return p_folder;
  end if;
  select folder_id into f from drive_folders where trip_id = p_trip;
  return f;
end $$;
-- 서버 함수가 로그인 토큰의 이메일이 허락된 계정인지 확인할 때
create or replace function public._member_email(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_members where active and email = lower(p_email));
$$;
-- 드라이브 연결 상태 (화면 표시용: 비밀값 없이)
create or replace function public.drive_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('connected', coalesce((select refresh_token is not null from drive_auth where id = 1), false),
                            'account', (select account from drive_auth where id = 1));
$$;
-- 작업기용: 앨범 파일 경로 바꾸기 (예전 사진을 드라이브로 옮길 때)
create or replace function public.set_media_path(p_owner_key text, p_media uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  perform _require_owner(p_owner_key);
  if p_path !~ '^gd:[A-Za-z0-9_-]{10,}$' then raise exception '잘못된 경로'; end if;
  select path into old from media where id = p_media;
  update media set path = p_path where id = p_media;
  update trips set cover_path = p_path where cover_path = old;
  update items set thumb_path = p_path where thumb_path = old;
end $$;

revoke all on function public._is_member(), public._owner_header(), public._drive_get(), public._drive_save(jsonb),
  public._drive_trip_folder(uuid, text), public._member_email(text) from public, anon, authenticated;
grant execute on function public._drive_get(), public._drive_save(jsonb), public._drive_trip_folder(uuid, text),
  public._member_email(text), public._is_member() to service_role;
grant execute on function public.my_account(), public.list_members(), public.set_member(text, boolean),
  public.drive_status(), public.set_media_path(text, uuid, text) to anon, authenticated;

-- ---------- 드라이브 파일 경로(gd:파일ID)도 받도록 경로 검사 넓히기 ----------
-- add_media·update_trip(표지)·upsert_item(대표 사진)의 "여행 폴더 경로만" 검사에 'gd:' 허용 추가
do $$
declare f text; src text; fixed text;
begin
  foreach f in array array['public.add_media(uuid,uuid,text,text,text,text,text)', 'public.update_trip(uuid,jsonb)', 'public.upsert_item(uuid,jsonb,text)'] loop
    src := pg_get_functiondef(f::regprocedure);
    fixed := regexp_replace(src, '(p_path|p_patch->>''cover_path''|p_item->>''thumb_path'') not like p_trip::text \|\| ''/%''',
                            '(\1 not like p_trip::text || ''/%'' and \1 not like ''gd:%'')', 'g');
    if fixed <> src then execute fixed; end if;
  end loop;
end $$;

-- ---------- 잠금 (로그인 확인 뒤 실행) ----------
-- 모든 Supabase 함수 호출 전에 확인: 허락된 로그인 계정이거나, 작업기(소유자 키 머리글)만 통과
create or replace function public._gate() returns void
language plpgsql stable security definer set search_path = public as $$
declare p text := coalesce(current_setting('request.path', true), '');
begin
  if p in ('/rpc/trip_exists', '/rpc/init_owner', '/rpc/my_account') then return; end if;
  if public._is_member() or public._owner_header() then return; end if;
  raise sqlstate 'PT401' using message = '로그인이 필요해요';
end $$;
grant execute on function public._gate() to anon, authenticated;
-- 켜기:  alter role authenticator set pgrst.db_pre_request to 'public._gate'; notify pgrst, 'reload config';
-- 끄기:  alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';

-- ---------- 바뀌었는지만 확인하는 지문 (2026-12-04) ----------
-- 화면(9초마다)·작업기(30초마다)가 여행 전체(약 0.5MB)를 계속 받아 무료 전송량(월 5GB)을 넘겼음 → 32자 지문으로 확인 후 바뀌었을 때만 전체
create or replace function public.trip_rev(p_trip uuid) returns text
language sql stable security definer set search_path = public as $$
  select md5(coalesce(public.get_trip(p_trip)::text, ''));
$$;
grant execute on function public.trip_rev(uuid) to anon, authenticated;

-- ---------- 고정 일정 (2026-12-04) ----------
-- 일정을 밀 때 건드리지 않을 일정. 항공·페리·공연·바우처 붙은 일정은 화면에서 자동으로 고정 취급
alter table public.items add column if not exists locked boolean not null default false;
-- upsert_item에 반영: "if p_item ? 'locked' then r.locked := ..." + update 문에 "locked = r.locked" (적용 시 pg_get_functiondef로 끼워 넣음)

-- ---------- 일정 알림을 서버에서 (2026-12-04) ----------
-- pg_cron이 5분마다 서버 함수 push를 부름 → 노트북 없이 알림. 함수 소스: supabase/functions/push (비밀값 VAPID_PRIVATE_KEY)
create extension if not exists pg_net;
create extension if not exists pg_cron;
create table if not exists public.push_sent (key text primary key, at timestamptz not null default now());
alter table public.push_sent enable row level security;
revoke all on public.push_sent from anon, authenticated;
alter table public.push_subs add column if not exists dead boolean not null default false;
create table if not exists public.cron_config (id int primary key default 1 check (id = 1), key text not null);
alter table public.cron_config enable row level security;
revoke all on public.cron_config from anon, authenticated;
insert into public.cron_config (id, key) values (1, encode(extensions.gen_random_bytes(24), 'hex')) on conflict (id) do nothing;
-- 함수: _push_state() (여행 기간 근처 구독 + 가벼운 일정), _push_claim(text[]) (보낼 키 찜), _push_dead(text), _cron_key() — 모두 service_role 전용
-- add_push_sub의 on conflict에 "dead = false" 추가 (다시 켜면 살아남)
-- 예약: select cron.schedule('travel-push-every-5min', '*/5 * * * *', $$ select net.http_post(url := 'https://<프로젝트>.supabase.co/functions/v1/push',
--   headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select key from public.cron_config where id = 1)), body := '{}'::jsonb) $$);
