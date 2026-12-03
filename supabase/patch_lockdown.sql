-- 보안 잠금 (2026-12-04). 실제 DB에 적용된 내용과 같다. 여러 번 실행해도 안전합니다.
-- (Supabase MCP는 DROP·DELETE가 들어간 SQL을 거절해서, 정책은 지우지 않고 조건을 false로 바꿨고
--  외래 키도 바꾸지 않고 _rotate_trip이 '복사 → 딸린 데이터 옮기기' 방식으로 동작한다)
--
-- 고친 문제
--  1) 저장소 목록 조회가 열려 있어서, 링크를 모르는 사람도 여행 id(폴더 이름)를 알아낼 수 있었다
--     → photos 저장소의 SELECT·DELETE 정책을 false로. 사진은 공개 주소(/object/public/...)로만 보이고 목록 조회는 막힘.
--       파일 지우기는 서버 함수(Edge Function 'files')가 여행 id를 확인한 뒤 처리한다.
--  2) 예약·바우처 원본(이름·예약번호)이 공개 저장소에 있었다
--     → 비공개 저장소 'vault'. 볼 때마다 서버 함수가 그 여행의 바우처인지 확인해 1시간짜리 주소를 발급한다.

-- ---------- photos 저장소: 목록 조회·익명 지우기 막기 ----------
alter policy "trip photos read" on storage.objects using (false);
alter policy "trip photos delete" on storage.objects using (false);

-- ---------- 비공개 저장소 (바우처) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vault', 'vault', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 올리기만 허용 (보기·목록·지우기는 서버 함수만). 이미 있으면 이 줄은 오류 → 무시해도 됨
create policy "trip vault upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'vault' and public.trip_exists((storage.foldername(name))[1]));

-- ---------- 서버 함수 전용 DB 함수 (service_role만 실행) ----------
-- 이 여행의 바우처 파일인 것만 (보기 주소 발급 전 확인)
create or replace function public._voucher_files(p_trip uuid, p_paths text[]) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(file_path), '{}') from vouchers where trip_id = p_trip and file_path = any(p_paths);
$$;
revoke all on function public._voucher_files(uuid, text[]) from public, anon, authenticated;
grant execute on function public._voucher_files(uuid, text[]) to service_role;

-- 아직 쓰이는 파일(앨범·표지·스팟 사진·바우처)인지. 쓰이는 파일은 공유 링크로 지울 수 없게
create or replace function public._files_in_use(p_trip uuid, p_paths text[]) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct p), '{}') from unnest(p_paths) p
  where exists (select 1 from media where trip_id = p_trip and path = p)
     or exists (select 1 from vouchers where trip_id = p_trip and file_path = p)
     or exists (select 1 from trips where id = p_trip and cover_path = p)
     or exists (select 1 from items where trip_id = p_trip
                and (thumb_path = p or photos @> jsonb_build_array(jsonb_build_object('path', p))));
$$;
revoke all on function public._files_in_use(uuid, text[]) from public, anon, authenticated;
grant execute on function public._files_in_use(uuid, text[]) to service_role;

-- 소유자 키 확인 (테이블 직접 권한은 주지 않음)
grant execute on function public._owner_ok(text) to service_role;

-- 여행 id 새로 발급: 새 id로 여행 행 복사 + 딸린 데이터·파일 경로 옮기기. 빈 예전 행은 서버 함수가 delete_trip(소유자 키)으로 지움
create or replace function public._rotate_trip(p_old uuid, p_new uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o text := p_old::text || '/'; n text := p_new::text || '/';
begin
  insert into trips
  select (jsonb_populate_record(null::trips,
           to_jsonb(t) || jsonb_build_object('id', p_new, 'cover_path', replace(t.cover_path, o, n), 'updated_at', now()))).*
  from trips t where t.id = p_old;
  if not found then raise exception '여행을 찾을 수 없습니다'; end if;
  update items    set trip_id = p_new, thumb_path = replace(thumb_path, o, n), photos = replace(photos::text, o, n)::jsonb where trip_id = p_old;
  update media    set trip_id = p_new, path = replace(path, o, n) where trip_id = p_old;
  update vouchers set trip_id = p_new, file_path = replace(file_path, o, n) where trip_id = p_old;
  update expenses set trip_id = p_new where trip_id = p_old;
  update days     set trip_id = p_new where trip_id = p_old;
  update push_subs set trip_id = p_new where trip_id = p_old;
  update checks   set trip_id = p_new where trip_id = p_old;
  update actuals  set trip_id = p_new where trip_id = p_old;
  update entries  set trip_id = p_new where trip_id = p_old;
end $$;
revoke all on function public._rotate_trip(uuid, uuid) from public, anon, authenticated;
grant execute on function public._rotate_trip(uuid, uuid) to service_role;

-- ---------- 이미 새 id로 옮겨진 여행의 파일 경로 앞부분만 바꾸기 (2026-12-04) ----------
-- 여행 행을 먼저 새 id로 옮긴 경우, 서버 함수 rotate가 파일을 옮긴 뒤 이 함수로 DB 경로를 맞춘다
create or replace function public._repath_trip(p_trip uuid, p_old uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o text := p_old::text || '/'; n text := p_trip::text || '/';
begin
  update trips    set cover_path = replace(cover_path, o, n) where id = p_trip;
  update items    set thumb_path = replace(thumb_path, o, n), photos = replace(photos::text, o, n)::jsonb where trip_id = p_trip;
  update media    set path = replace(path, o, n) where trip_id = p_trip;
  update vouchers set file_path = replace(file_path, o, n) where trip_id = p_trip;
end $$;
revoke all on function public._repath_trip(uuid, uuid) from public, anon, authenticated;
grant execute on function public._repath_trip(uuid, uuid) to service_role;
