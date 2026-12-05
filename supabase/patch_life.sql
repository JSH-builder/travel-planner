-- 여행 + 데이트 + 일상: 둘만의 앱 (2026-12-04)
-- 여러 번 실행해도 안전합니다.
--  * trips.kind: 'trip'(여행) / 'date'(데이트 1번 = 카드 1장, 하루짜리) / 'life'(일상 보관함 1개: 피드·찜·기념일·D-day)
--  * 일상 글 = items.category 'post' (사진은 media.item_id로 연결 → 업로드·드라이브·앨범 기능을 그대로 씀)
--  * 기념일·생일 = items.category 'anniv' (해마다 같은 날), D-day 시작일 = 일상 보관함 summary.us.since

alter table public.trips add column if not exists kind text not null default 'trip';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'trips_kind_check') then
    alter table public.trips add constraint trips_kind_check check (kind in ('trip', 'date', 'life'));
  end if;
end $$;
create unique index if not exists trips_one_life on public.trips (kind) where kind = 'life';

alter table public.items drop constraint if exists items_category_check;
alter table public.items add constraint items_category_check check (category in
  ('photo', 'food', 'cafe', 'place', 'landmark', 'activity', 'bar', 'schedule', 'todo', 'packing', 'post', 'anniv'));

-- 목록: 종류(kind) 포함, 일상 보관함은 빼고
create or replace function public.list_trips(p_owner_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_owner(p_owner_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'kind', t.kind, 'title', t.title, 'destination', t.destination, 'start_date', t.start_date, 'end_date', t.end_date,
      'status', t.status,
      'cover_path', coalesce(t.cover_path, (select m.path from media m where m.trip_id = t.id and m.kind = 'photo' order by m.created_at limit 1)),
      'destination_en', t.summary->>'destination_en',
      'spots', (select count(*) from items i where i.trip_id = t.id and i.category in ('photo','food','cafe','place','landmark','activity','bar')),
      'visited', (select count(*) from items i where i.trip_id = t.id and i.done and i.category in ('photo','food','cafe','place','landmark','activity','bar')),
      'media', (select count(*) from media m where m.trip_id = t.id)
    ) order by t.start_date desc nulls last, t.created_at desc)
    from trips t where t.kind <> 'life'
  ), '[]'::jsonb);
end $$;

-- 만들기: kind 'date'면 데이트 (AI 없이, 하루)
create or replace function public.create_trip(p_owner_key text, p_trip jsonb, p_ai boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_start date; v_end date; v_kind text := case when p_trip->>'kind' = 'date' then 'date' else 'trip' end;
begin
  perform _require_owner(p_owner_key);
  v_start := _date(p_trip->>'start_date');
  v_end   := case when v_kind = 'date' then v_start else coalesce(_date(p_trip->>'end_date'), v_start) end;
  if v_start is not null and v_end < v_start then raise exception '도착일이 출발일보다 빠릅니다'; end if;
  if v_kind = 'date' then p_ai := false; end if;
  insert into trips (kind, title, destination, start_date, end_date, companions, bookings, budget, input, status, job)
  values (
    v_kind,
    left(coalesce(nullif(trim(p_trip->>'title'), ''), case when v_kind = 'date' then '데이트' else '새 여행' end), 120),
    left(p_trip->>'destination', 120), v_start, v_end, left(p_trip->>'companions', 200),
    left(nullif(p_trip->>'bookings', ''), 4000), _clean_budget(p_trip->'budget'),
    coalesce(p_trip->'input', '{}'::jsonb),
    case when p_ai then 'queued' else 'done' end,
    case when p_ai then jsonb_build_object('type', 'plan', 'params', '{}'::jsonb) end
  ) returning id into v_id;
  return v_id;
end $$;

-- get_trip에 kind 추가
do $$
declare src text := pg_get_functiondef('public.get_trip(uuid)'::regprocedure);
begin
  if src not like '%''kind'', t.kind%' then
    execute replace(src, '''id'', t.id, ''title'', t.title,', '''id'', t.id, ''kind'', t.kind, ''title'', t.title,');
  end if;
end $$;

-- 시작 화면: 일상 보관함(없으면 만듦) + D-day + 기념일 + 종류별 요약 + 그날의 기억(예전 같은 날 사진)
create or replace function public.life_home(p_today date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_life uuid;
begin
  perform _require_owner(null);
  select id into v_life from trips where kind = 'life';
  if v_life is null then
    insert into trips (kind, title, status, input) values ('life', '우리의 일상', 'done', '{}'::jsonb) returning id into v_life;
  end if;
  return jsonb_build_object(
    'life', v_life,
    'us', (select summary->'us' from trips where id = v_life),
    'annivs', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'day_date', day_date) order by day_date), '[]'::jsonb)
               from items where trip_id = v_life and category = 'anniv' and day_date is not null),
    'trips', (select count(*) from trips where kind = 'trip'),
    'next_trip', (select jsonb_build_object('id', id, 'title', title, 'start_date', start_date, 'end_date', end_date)
                  from trips where kind = 'trip' and coalesce(end_date, start_date) >= p_today order by start_date limit 1),
    'dates', (select count(*) from trips where kind = 'date'),
    'last_date', (select jsonb_build_object('id', t.id, 'title', t.title, 'start_date', t.start_date,
                    'cover', coalesce(t.cover_path, (select m.path from media m where m.trip_id = t.id and m.kind = 'photo' order by m.created_at limit 1)))
                  from trips t where t.kind = 'date' order by t.start_date desc nulls last, t.created_at desc limit 1),
    'posts', (select count(*) from items where trip_id = v_life and category = 'post'),
    'last_post', (select jsonb_build_object('day_date', day_date, 'by', created_by, 'note', left(note, 60),
                    'cover', (select m.path from media m where m.item_id = i.id and m.kind = 'photo' order by m.created_at limit 1))
                  from items i where trip_id = v_life and category = 'post' order by created_at desc limit 1),
    'wish', (select count(*) from items where trip_id = v_life and not done
             and category in ('photo','food','cafe','place','landmark','activity','bar')),
    'memories', (select coalesce(jsonb_agg(x order by x->>'day_date' desc), '[]'::jsonb) from (
                   select jsonb_build_object('id', m.id, 'path', m.path, 'kind', m.kind, 'trip', m.trip_id, 'title', t.title,
                     'tkind', t.kind, 'day_date', coalesce(m.day_date, m.created_at::date)) x
                   from media m join trips t on t.id = m.trip_id
                   where to_char(coalesce(m.day_date, m.created_at::date), 'MM-DD') = to_char(p_today, 'MM-DD')
                     and coalesce(m.day_date, m.created_at::date) < p_today
                   order by m.created_at limit 30) s)
  );
end $$;

-- 우리 정보 (사귄 날·이름) → 일상 보관함 summary.us
create or replace function public.set_us(p_trip uuid, p_us jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_owner(null);
  update trips set summary = coalesce(summary, '{}'::jsonb) || jsonb_build_object('us', jsonb_strip_nulls(jsonb_build_object(
      'since', _date(p_us->>'since'),
      'a', left(nullif(trim(p_us->>'a'), ''), 20),
      'b', left(nullif(trim(p_us->>'b'), ''), 20)))),
    updated_at = now()
  where id = p_trip and kind = 'life';
  if not found then raise exception '일상 보관함을 찾을 수 없어요'; end if;
end $$;

-- 일상 글 쓰기·고치기. 화면이 id를 먼저 정해서 (사진 고르기와 동시에) 보낸다
create or replace function public.save_post(p_trip uuid, p_id uuid, p_day text, p_note text, p_by text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_note text := left(coalesce(p_note, ''), 2000);
        v_name text := left(coalesce(nullif(trim(split_part(coalesce(p_note, ''), E'\n', 1)), ''), '일상'), 60);
begin
  perform _require_owner(null);
  if not exists (select 1 from trips where id = p_trip and kind = 'life') then raise exception '일상 보관함을 찾을 수 없어요'; end if;
  insert into items (id, trip_id, category, name, day_date, note, created_by, origin)
  values (p_id, p_trip, 'post', v_name, coalesce(_date(p_day), current_date), v_note, left(p_by, 40), 'user')
  on conflict (id) do update set note = excluded.note, name = excluded.name,
    day_date = coalesce(_date(p_day), items.day_date), updated_at = now()
  where items.trip_id = p_trip and items.category = 'post';
  return p_id;
end $$;

grant execute on function public.life_home(date), public.set_us(uuid, jsonb), public.save_post(uuid, uuid, text, text, text) to anon, authenticated;

-- 서버 알림용 (service_role 전용): 기념일·100일 단위·그날의 기억
create or replace function public._push_life() returns jsonb
language sql stable security definer set search_path = public as $$
  with life as (select id, summary from trips where kind = 'life' limit 1),
       today as (select (now() at time zone 'Asia/Seoul')::date d)
  select jsonb_build_object(
    'us', (select summary->'us' from life),
    'annivs', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'day_date', day_date)), '[]'::jsonb)
               from items where trip_id = (select id from life) and category = 'anniv' and day_date is not null),
    'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]'::jsonb)
             from push_subs where not dead),
    'memories', (select coalesce(jsonb_agg(jsonb_build_object('year', y, 'title', title, 'n', n) order by y desc), '[]'::jsonb) from (
                   select extract(year from coalesce(m.day_date, m.created_at::date))::int y, t.title, count(*) n
                   from media m join trips t on t.id = m.trip_id, today
                   where to_char(coalesce(m.day_date, m.created_at::date), 'MM-DD') = to_char(today.d, 'MM-DD')
                     and coalesce(m.day_date, m.created_at::date) < today.d
                   group by 1, 2) s)
  );
$$;
revoke all on function public._push_life() from public, anon, authenticated;
grant execute on function public._push_life() to service_role;

-- ---------- 드라이브 폴더: 희희락락 / 여행 · 데이트 · 일상 (2026-12-05) ----------
create table if not exists public.drive_kind_folders (kind text primary key, folder_id text not null);
alter table public.drive_kind_folders enable row level security;
revoke all on public.drive_kind_folders from anon, authenticated;
create or replace function public._drive_kind_folder(p_kind text, p_folder text default null) returns text
language plpgsql security definer set search_path = public as $$
declare f text;
begin
  if p_folder is not null then
    insert into drive_kind_folders (kind, folder_id) values (p_kind, p_folder)
    on conflict (kind) do update set folder_id = excluded.folder_id;
    return p_folder;
  end if;
  select folder_id into f from drive_kind_folders where kind = p_kind;
  return f;
end $$;
create or replace function public._drive_trip_info(p_trip uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('kind', kind, 'title', title, 'start_date', start_date) from trips where id = p_trip;
$$;
create or replace function public._drive_all_trip_folders() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('trip_id', f.trip_id, 'folder_id', f.folder_id, 'kind', t.kind, 'title', t.title, 'start_date', t.start_date)), '[]'::jsonb)
  from drive_folders f join trips t on t.id = f.trip_id;
$$;
revoke all on function public._drive_kind_folder(text, text), public._drive_trip_info(uuid), public._drive_all_trip_folders() from public, anon, authenticated;
grant execute on function public._drive_kind_folder(text, text), public._drive_trip_info(uuid), public._drive_all_trip_folders() to service_role;

-- ---------- 우리 프로필: 이름·사진 (2026-12-05) — set_us를 '보낸 항목만 바꾸기'로 ----------
create or replace function public.set_us(p_trip uuid, p_us jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb := '{}'::jsonb; k text;
begin
  perform _require_owner(null);
  if p_us ? 'since' then v := v || jsonb_build_object('since', _date(p_us->>'since')); end if;
  foreach k in array array['a', 'b'] loop
    if p_us ? k then v := v || jsonb_build_object(k, left(nullif(trim(p_us->>k), ''), 20)); end if;
    if p_us ? (k || '_photo') then
      if p_us->>(k || '_photo') is not null and p_us->>(k || '_photo') !~ '^gd:[A-Za-z0-9_-]{10,}$' then
        raise exception '잘못된 사진 경로';
      end if;
      v := v || jsonb_build_object(k || '_photo', p_us->>(k || '_photo'));
    end if;
  end loop;
  update trips set summary = coalesce(summary, '{}'::jsonb)
      || jsonb_build_object('us', jsonb_strip_nulls(coalesce(summary->'us', '{}'::jsonb) || v)),
    updated_at = now()
  where id = p_trip and kind = 'life';
  if not found then raise exception '일상 보관함을 찾을 수 없어요'; end if;
end $$;
