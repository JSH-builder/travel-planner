-- 추억 영상 노래 미리 듣기: 작업기가 노래마다 15초 미리 듣기를 드라이브(희희락락/음악/미리듣기)에 올리고
-- {노래 파일 이름: 'gd:드라이브ID'} 를 worker_state 'previews'에 적어 둔다 → 앱이 이 목록으로 재생
create or replace function public.video_song_previews() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from worker_state where key = 'previews'), '{}'::jsonb);
$$;
grant execute on function public.video_song_previews() to anon, authenticated;
