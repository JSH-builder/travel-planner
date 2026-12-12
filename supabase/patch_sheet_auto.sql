-- 가계부 자동 기록: 여행 → '여행' 통장 탭, 데이트 → '데이트' 통장 탭
-- 기본으로 켜짐: 직접 켠 시각(sheet_since)이 없으면 max(만든 시각, 2026-12-12 12:00 KST)부터 적은 지출·일정 비용을 시트에 적음
-- 끄면 sheet_off = true (기존 데이터는 건드리지 않음)

create or replace function public.set_sheet_sync(p_trip uuid, p_on boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform _require_owner(null);
  update trips set summary = case when p_on
      then (coalesce(summary, '{}'::jsonb) - 'sheet_off') || jsonb_build_object('sheet_since', coalesce(summary->'sheet_since', to_jsonb(now())))
      else (coalesce(summary, '{}'::jsonb) - 'sheet_since') || jsonb_build_object('sheet_off', true) end,
    updated_at = now()
  where id = p_trip and kind in ('trip', 'date');
end $$;

create or replace function public._sheet_state(p_trip uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'trip', (select jsonb_build_object('title', title, 'kind', kind,
               'since', coalesce(summary->>'sheet_since',
                         case when coalesce(summary, '{}'::jsonb) ? 'sheet_off' then null
                              else to_jsonb(greatest(created_at, timestamptz '2026-12-12 12:00:00+09'))#>>'{}' end))
             from trips where id = p_trip),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'amount', e.amount, 'category', e.category,
                   'day_date', e.day_date, 'created_at', e.created_at, 'to_sheet', e.to_sheet,
                   'item', (select i.name from items i where i.id = e.item_id))), '[]'::jsonb)
                 from expenses e where e.trip_id = p_trip),
    'links', (select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) from sheet_links l where l.trip_id = p_trip)
  );
$$;
