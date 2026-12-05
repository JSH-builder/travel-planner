-- Supabase 대시보드 > SQL Editor > New query 에 이 파일 전체를 붙여 넣고 Run (여러 번 실행해도 안전)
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

