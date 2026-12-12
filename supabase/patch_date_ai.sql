-- AI 데이트 코스 짜기 (2026-12-12)
-- 1) 작업 종류에 'date' 추가  2) AI 결과에 끝나는 시간·머무는 시간 저장  3) 데이트 기록(다녀온 곳·찜) 읽기

create or replace function public.request_job(p_trip uuid, p_type text, p_params jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_trip(p_trip);
  if p_type not in ('plan', 'recommend', 'blog', 'youtube', 'video', 'date') then raise exception '알 수 없는 작업입니다'; end if;
  if length(coalesce(p_params, '{}'::jsonb)::text) > 4000 then raise exception '요청이 너무 깁니다'; end if;
  update trips set status = 'queued', job = jsonb_build_object('type', p_type, 'params', coalesce(p_params, '{}'::jsonb)),
    error = null, progress = null, requested_at = now(), updated_at = now()
  where id = p_trip and status in ('done', 'error');
  if not found then raise exception '이미 AI가 작업 중입니다. 끝난 뒤 다시 요청해 주세요'; end if;
end $$;

create or replace function public.complete_job(p_owner_key text, p_trip uuid, p_result jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform _require_owner(p_owner_key);
  perform 1 from trips where id = p_trip and status = 'generating' for update;
  if not found then return false; end if;

  insert into items (trip_id, category, name, area, day_date, time, end_time, stay_min, note, price, reservation_needed, search_query,
                     source_url, verified, origin, sort, created_by, enrich)
  select p_trip, x->>'category', left(x->>'name', 200), left(x->>'area', 100), _date(x->>'day_date'), left(x->>'time', 40),
         nullif(left(x->>'end_time', 40), ''),
         case when (x->>'stay_min') ~ '^\d{1,3}$' then (x->>'stay_min')::int end,
         left(x->>'note', 2000), left(x->>'price', 100), coalesce((x->>'reservation_needed')::boolean, false),
         left(x->>'search_query', 200), left(x->>'source_url', 500), coalesce((x->>'verified')::boolean, false),
         'ai', extract(epoch from now()) + ord, 'AI',
         case when x->>'category' in ('photo', 'food', 'cafe', 'place', 'landmark', 'activity', 'bar') then 'pending' end
  from jsonb_array_elements(coalesce(p_result->'items', '[]'::jsonb)) with ordinality as e(x, ord)
  where x->>'category' in ('photo', 'food', 'cafe', 'place', 'landmark', 'activity', 'bar', 'schedule', 'todo', 'packing')
    and coalesce(trim(x->>'name'), '') <> '';

  insert into days (trip_id, day_date, title)
  select p_trip, _date(x->>'date'), left(x->>'title', 100)
  from jsonb_array_elements(coalesce(p_result->'days', '[]'::jsonb)) e(x)
  where coalesce(x->>'date', '') <> ''
  on conflict (trip_id, day_date) do update set title = coalesce(nullif(days.title, ''), excluded.title);

  update trips set
    summary = summary || coalesce(p_result->'summary', '{}'::jsonb),
    blog = coalesce(p_result->'blog', blog),
    status = 'done', job = null, error = null, progress = null, updated_at = now()
  where id = p_trip;
  return true;
end $$;

-- 작업기 전용: 지난 데이트에서 다녀온 곳(하트 점수 포함) + 찜(가고 싶은 곳)
create or replace function public.date_history(p_owner_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_owner(p_owner_key);
  return jsonb_build_object(
    'visited', coalesce((select jsonb_agg(v) from (
        select jsonb_build_object('name', i.name, 'area', i.area, 'category', i.category, 'rating', i.rating, 'date', t.start_date) v
        from items i join trips t on t.id = i.trip_id
        where t.kind = 'date' and i.category in ('photo', 'food', 'cafe', 'place', 'landmark', 'activity', 'bar')
          and (i.done or t.start_date < current_date)
        order by t.start_date desc limit 120) s), '[]'::jsonb),
    'wish', coalesce((select jsonb_agg(w) from (
        select jsonb_build_object('name', i.name, 'area', i.area, 'category', i.category, 'note', left(i.note, 120)) w
        from items i join trips t on t.id = i.trip_id
        where t.kind = 'life' and i.category in ('photo', 'food', 'cafe', 'place', 'landmark', 'activity', 'bar') and not i.done
        order by i.created_at desc limit 120) s), '[]'::jsonb));
end $$;

revoke all on function public.date_history(text) from public;
grant execute on function public.date_history(text) to anon, authenticated;
