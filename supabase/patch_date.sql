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
