-- 커플 게임: 리듬 게임 노래 목록(작업기가 만든 박자표) + 두 사람 점수
create table if not exists game_scores (
  id uuid primary key default gen_random_uuid(),
  game text not null,
  song text not null,
  diff text not null,
  player text not null,
  score int not null,
  acc numeric,
  combo int,
  at timestamptz not null default now()
);
create index if not exists game_scores_lookup on game_scores (game, song, diff, score desc);
alter table game_scores enable row level security;  -- 표는 직접 못 읽고 아래 함수로만

create or replace function public.game_songs() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from worker_state where key = 'game_songs'), '[]'::jsonb);
$$;

create or replace function public.game_add_score(p_game text, p_song text, p_diff text, p_player text, p_score int,
  p_acc numeric default null, p_combo int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare best int; prev_top int; prev_by text;
begin
  perform _require_owner(null);
  if p_game not in ('rhythm', 'merge', 'match3') or p_diff not in ('easy', 'normal', 'hard') then raise exception '잘못된 게임'; end if;
  if p_score < 0 or p_score > 10000000 then raise exception '잘못된 점수'; end if;
  select score, player into prev_top, prev_by from game_scores
    where game = p_game and song = left(p_song, 200) and diff = p_diff order by score desc, at limit 1;
  select max(score) into best from game_scores
    where game = p_game and song = left(p_song, 200) and diff = p_diff and player = left(p_player, 20);
  insert into game_scores (game, song, diff, player, score, acc, combo)
  values (p_game, left(p_song, 200), p_diff, left(p_player, 20), p_score, p_acc, p_combo);
  return jsonb_build_object('my_best', greatest(coalesce(best, 0), p_score), 'new_best', p_score > coalesce(best, -1),
    'top', coalesce(prev_top, 0), 'top_by', prev_by,
    'beat_partner', prev_by is not null and prev_by <> left(p_player, 20) and p_score > prev_top);
end $$;

-- 노래·난이도별 두 사람 최고점 + 최근 기록 + 이번 주(월요일부터) 판 수·승
create or replace function public.game_board(p_game text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_owner(null);
  return jsonb_build_object(
    'best', coalesce((select jsonb_agg(b) from (
      select distinct on (song, diff, player) song, diff, player, score, acc, combo, at
      from game_scores where game = p_game order by song, diff, player, score desc, at) b), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(r) from (
      select song, diff, player, score, acc, at from game_scores where game = p_game order by at desc limit 20) r), '[]'::jsonb),
    'week', coalesce((select jsonb_object_agg(player, n) from (
      select player, count(*) n from game_scores
      where game = p_game and at >= date_trunc('week', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
      group by player) w), '{}'::jsonb));
end $$;

revoke all on function public.game_add_score(text, text, text, text, int, numeric, int), public.game_board(text) from public;
grant execute on function public.game_songs(), public.game_add_score(text, text, text, text, int, numeric, int), public.game_board(text) to anon, authenticated;
