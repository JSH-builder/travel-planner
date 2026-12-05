-- 데이트를 추억 카드로 (2026-12-05). 여러 번 실행해도 안전합니다.
--  * 장소별: items.rating(하트 1~5) · items.review(한 줄 후기)
--  * 데이트 전체: trips.summary.review = {rating, notes: {이름: 한마디}}

alter table public.items add column if not exists rating smallint;
alter table public.items add column if not exists review text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'items_rating_check') then
    alter table public.items add constraint items_rating_check check (rating is null or rating between 1 and 5);
  end if;
end $$;

-- 장소 하트·한 줄 후기 (보낸 것만 바꿈, 0 = 하트 지우기, 빈 글 = 후기 지우기)
create or replace function public.set_review(p_trip uuid, p_item uuid, p_rating int default null, p_review text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_owner(null);
  update items set
    rating = case when p_rating is null then rating when p_rating <= 0 then null else least(5, p_rating) end,
    review = case when p_review is null then review else left(nullif(trim(p_review), ''), 300) end,
    updated_at = now()
  where id = p_item and trip_id = p_trip;
  if not found then raise exception '항목을 찾을 수 없어요'; end if;
end $$;

-- 데이트 전체 하트 · 각자 한마디
create or replace function public.set_date_review(p_trip uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform _require_owner(null);
  select coalesce(summary->'review', '{}'::jsonb) into r from trips where id = p_trip;
  if not found then raise exception '데이트를 찾을 수 없어요'; end if;
  if p_patch ? 'rating' then
    r := case when coalesce((p_patch->>'rating')::int, 0) <= 0 then r - 'rating'
              else r || jsonb_build_object('rating', least(5, (p_patch->>'rating')::int)) end;
  end if;
  if coalesce(p_patch->>'note_by', '') <> '' then
    r := jsonb_set(r, '{notes}', coalesce(r->'notes', '{}'::jsonb)
         || jsonb_build_object(left(p_patch->>'note_by', 20), left(coalesce(trim(p_patch->>'note'), ''), 300)));
  end if;
  update trips set summary = coalesce(summary, '{}'::jsonb) || jsonb_build_object('review', r), updated_at = now() where id = p_trip;
end $$;

grant execute on function public.set_review(uuid, uuid, int, text), public.set_date_review(uuid, jsonb) to anon, authenticated;

-- 목록: 데이트 카드에 하트·한마디도 보이게 review 추가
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
      'review', t.summary->'review',
      'spots', (select count(*) from items i where i.trip_id = t.id and i.category in ('photo','food','cafe','place','landmark','activity','bar')),
      'visited', (select count(*) from items i where i.trip_id = t.id and i.done and i.category in ('photo','food','cafe','place','landmark','activity','bar')),
      'media', (select count(*) from media m where m.trip_id = t.id)
    ) order by t.start_date desc nulls last, t.created_at desc)
    from trips t where t.kind <> 'life'
  ), '[]'::jsonb);
end $$;

-- ---------- 일상 글: 하트·댓글 + 상대가 올리면 알림 (2026-12-05) ----------
create table if not exists public.post_reacts (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.items on delete cascade,
  by_name    text not null,
  kind       text not null check (kind in ('heart', 'comment')),
  body       text,
  created_at timestamptz not null default now()
);
create index if not exists post_reacts_item_idx on public.post_reacts (item_id);
alter table public.post_reacts enable row level security;
revoke all on public.post_reacts from anon, authenticated;

-- 하트 누르기/취소 (이름당 하나)
create or replace function public.toggle_heart(p_trip uuid, p_item uuid, p_by text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_by text := left(coalesce(nullif(trim(p_by), ''), '익명'), 20); v_id uuid;
begin
  perform _require_owner(null);
  if not exists (select 1 from items where id = p_item and trip_id = p_trip) then raise exception '글을 찾을 수 없어요'; end if;
  select id into v_id from post_reacts where item_id = p_item and kind = 'heart' and by_name = v_by;
  if v_id is not null then
    delete from post_reacts where id = v_id;
    return false;
  end if;
  insert into post_reacts (item_id, by_name, kind) values (p_item, v_by, 'heart');
  return true;
end $$;

create or replace function public.add_comment(p_trip uuid, p_item uuid, p_by text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform _require_owner(null);
  if coalesce(trim(p_body), '') = '' then raise exception '내용을 적어 주세요'; end if;
  if not exists (select 1 from items where id = p_item and trip_id = p_trip) then raise exception '글을 찾을 수 없어요'; end if;
  insert into post_reacts (item_id, by_name, kind, body)
  values (p_item, left(coalesce(nullif(trim(p_by), ''), '익명'), 20), 'comment', left(trim(p_body), 500)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.del_comment(p_trip uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_owner(null);
  delete from post_reacts r using items i where r.id = p_id and i.id = r.item_id and i.trip_id = p_trip;
end $$;

-- 알림 받는 휴대폰이 누구인지 (자기 글 알림은 안 받게). 구독이 묶인 여행은 그대로 둠
create or replace function public.set_push_label(p_endpoint text, p_label text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update push_subs set label = left(nullif(trim(p_label), ''), 20), updated_at = now() where endpoint = p_endpoint;
end $$;

grant execute on function public.toggle_heart(uuid, uuid, text), public.add_comment(uuid, uuid, text, text),
  public.del_comment(uuid, uuid), public.set_push_label(text, text) to anon, authenticated;

-- get_trip에 하트·댓글(reacts) 추가
do $$
declare src text := pg_get_functiondef('public.get_trip(uuid)'::regprocedure);
begin
  if src not like '%''reacts''%' then
    execute replace(src, '''vouchers'', coalesce(',
      '''reacts'', coalesce((select jsonb_agg(jsonb_build_object(''id'', r.id, ''item_id'', r.item_id, ''by'', r.by_name, ''kind'', r.kind, ''body'', r.body, ''at'', r.created_at) order by r.created_at)
         from post_reacts r join items ri on ri.id = r.item_id where ri.trip_id = t.id), ''[]''::jsonb),
    ''vouchers'', coalesce(');
  end if;
end $$;

-- 서버 알림용 (service_role 전용): 최근 30분 새 글·하트·댓글
create or replace function public._push_news() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'posts', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'by', i.created_by, 'note', left(i.note, 60))), '[]'::jsonb)
              from items i join trips t on t.id = i.trip_id
              where t.kind = 'life' and i.category = 'post' and i.created_at > now() - interval '30 minutes'),
    'reacts', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'by', r.by_name, 'kind', r.kind, 'body', left(r.body, 60), 'post', left(i.note, 30))), '[]'::jsonb)
               from post_reacts r join items i on i.id = r.item_id where r.created_at > now() - interval '30 minutes'),
    'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'label', label)), '[]'::jsonb)
             from push_subs where not dead)
  );
$$;
revoke all on function public._push_news() from public, anon, authenticated;
grant execute on function public._push_news() to service_role;

-- ---------- 우리 지도: 데이트·여행에서 다녀온 곳 (2026-12-05) ----------
create or replace function public.our_places() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_owner(null);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'category', i.category, 'area', i.area, 'lat', i.lat, 'lng', i.lng, 'place', i.place,
      'search_query', i.search_query, 'address', i.details->>'address', 'rating', i.rating, 'done', i.done,
      'trip', t.id, 'title', t.title, 'kind', t.kind, 'destination', t.destination, 'day', coalesce(i.day_date, t.start_date))
      order by coalesce(i.day_date, t.start_date) desc nulls last)
    from items i join trips t on t.id = i.trip_id
    where t.kind in ('trip', 'date')
      and i.category in ('photo','food','cafe','place','landmark','activity','bar')
      and (i.done or (i.day_date is not null and i.day_date < current_date))
  ), '[]'::jsonb);
end $$;
grant execute on function public.our_places() to anon, authenticated;

-- ---------- 이번 달 우리 (월간 정리, 2026-12-05) ----------
create or replace function public._recap(p_month text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d0 date := to_date(p_month || '-01', 'YYYY-MM-DD'); d1 date;
begin
  d1 := (d0 + interval '1 month')::date;
  return jsonb_build_object(
    'month', p_month,
    'dates', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'day', t.start_date, 'rating', (t.summary->'review'->>'rating')::int,
                'cover', coalesce(t.cover_path, (select m.path from media m where m.trip_id = t.id and m.kind = 'photo' order by m.created_at limit 1)))
                order by t.start_date), '[]'::jsonb)
              from trips t where t.kind = 'date' and t.start_date >= d0 and t.start_date < d1),
    'trips', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'day', t.start_date)), '[]'::jsonb)
              from trips t where t.kind = 'trip' and t.start_date < d1 and coalesce(t.end_date, t.start_date) >= d0),
    'places', (select count(*) from items i join trips t on t.id = i.trip_id
               where t.kind in ('date', 'trip') and i.category in ('photo','food','cafe','place','landmark','activity','bar')
                 and i.day_date >= d0 and i.day_date < d1 and (i.done or i.day_date < current_date)),
    'top_place', (select jsonb_build_object('name', i.name, 'rating', i.rating, 'review', i.review, 'title', t.title) from items i join trips t on t.id = i.trip_id
                  where t.kind in ('date', 'trip') and i.rating is not null and i.day_date >= d0 and i.day_date < d1
                  order by i.rating desc, i.updated_at desc limit 1),
    'photos', (select count(*) from media m where coalesce(m.day_date, m.created_at::date) >= d0 and coalesce(m.day_date, m.created_at::date) < d1),
    'posts', (select count(*) from items i join trips t on t.id = i.trip_id where t.kind = 'life' and i.category = 'post' and i.day_date >= d0 and i.day_date < d1),
    'spent', (select coalesce(sum(e.amount), 0) from expenses e join trips t on t.id = e.trip_id
              where t.kind in ('date', 'trip') and coalesce(e.day_date, e.created_at::date) >= d0 and coalesce(e.day_date, e.created_at::date) < d1),
    'best', (select m.path from media m join trips t on t.id = m.trip_id
             where m.kind = 'photo' and coalesce(m.day_date, m.created_at::date) >= d0 and coalesce(m.day_date, m.created_at::date) < d1
             order by (m.path = t.cover_path) desc, coalesce((t.summary->'review'->>'rating')::int, 0) desc, m.created_at desc limit 1)
  );
end $$;
create or replace function public.month_recap(p_month text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_owner(null);
  if p_month !~ '^\d{4}-\d{2}$' then raise exception '잘못된 달'; end if;
  return public._recap(p_month);
end $$;
revoke all on function public._recap(text) from public, anon, authenticated;
grant execute on function public._recap(text) to service_role;
grant execute on function public.month_recap(text) to anon, authenticated;

-- ---------- 처음 화면: 다음 데이트(갈 곳 미리 보기) · 최근 사진 추가 (2026-12-05) ----------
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
                  from trips t where t.kind = 'date' and t.start_date < p_today order by t.start_date desc, t.created_at desc limit 1),
    'next_date', (select jsonb_build_object('id', t.id, 'title', t.title, 'start_date', t.start_date, 'destination', t.destination,
                    'places', (select coalesce(jsonb_agg(i.name order by i.time nulls last, i.sort), '[]'::jsonb) from items i
                               where i.trip_id = t.id and i.category in ('photo','food','cafe','place','landmark','activity','bar')))
                  from trips t where t.kind = 'date' and t.start_date >= p_today order by t.start_date, t.created_at limit 1),
    'posts', (select count(*) from items where trip_id = v_life and category = 'post'),
    'last_post', (select jsonb_build_object('day_date', day_date, 'by', created_by, 'note', left(note, 60),
                    'cover', (select m.path from media m where m.item_id = i.id and m.kind = 'photo' order by m.created_at limit 1))
                  from items i where trip_id = v_life and category = 'post' order by created_at desc limit 1),
    'recent', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
                 select jsonb_build_object('path', m.path, 'trip', m.trip_id, 'kind', t.kind) x
                 from media m join trips t on t.id = m.trip_id where m.kind = 'photo'
                 order by m.created_at desc limit 12) s),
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

-- ---------- 여행 지출 → 가계부 시트 '여행 경비' 탭 (2026-12-06) ----------
alter table public.expenses add column if not exists to_sheet boolean;  -- null = 연결 켠 뒤 적은 것만 자동, true = 무조건, false = 안 적음
create table if not exists public.sheet_links (
  expense_id uuid primary key, trip_id uuid not null, tab text not null, row int not null, vals jsonb not null,
  cleared boolean not null default false, updated_at timestamptz not null default now()
);
alter table public.sheet_links enable row level security;
revoke all on public.sheet_links from anon, authenticated;
-- set_sheet_sync(p_trip, p_on) · set_expense_sheet(p_trip, p_exp, p_on) · sheet_linked(p_trip) — 공개
-- _sheet_state(p_trip) · _sheet_link(...) — service_role 전용 (drive 함수의 ledger_sync_trip이 씀)

-- ---------- 검색 (2026-12-06): 장소·일정·일상 글·기념일 / 데이트·여행 이름·한마디 / 댓글 ----------
-- search_all(p_q) — 적용 SQL은 마이그레이션 search_all 참고 (ILIKE, %·_ 이스케이프, 장소 80·이름 30·댓글 30개까지)

-- ---------- 화면용 가벼운 여행 데이터 (2026-12-06) ----------
-- get_trip_lite(p_trip): get_trip과 같은데 스팟 상세는 목록에 쓰는 것만(headline·address·hours·best_time·price_range·closed·reservation·lat·lng + 검색용 kw),
--   모아 온 사진은 앞 3장(+대표 사진)만, lite=true·photos_n 표시. 홍콩 여행 465KB → 237KB
-- get_item(p_trip, p_item): 스팟 하나 전체 (스팟을 열 때). 작업기·trip_rev는 그대로 get_trip(전체)
