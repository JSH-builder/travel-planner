/* 커플 게임: 위쪽 바둑판(4칸씩)에서 게임 고르기 · 게임마다 두 사람 최고점 대결
 *  🚗 탑승 대작전 (3D 카트 퍼즐) · 🔨 못 박기 · 📸 사진 찍기 (리듬 미니게임) · 🍉 과일 퐁당 (합치기) · 🍪 과자 팡팡 (3개 맞추기)
 * 새 게임 = GAMES에 한 줄 + game-<id>.js 의 play(w, {done, audio, offset}) + game_add_score 허용 목록
 * 박자 맞추기: 폰·이어폰마다 소리가 늦게 나오는 만큼을 재서 리듬 게임에 보정 (localStorage rhythmOffset)
 */
import { rpc } from "./api.js?v=2612142129";
import { icon } from "./icons.js?v=2612142129";
import { askName } from "./ui.js?v=2612142129";
import { esc, store, toast } from "./util.js?v=2612142129";
import { avatar, usInfo } from "./life.js?v=2612142129";
import { makeSound } from "./game-sound.js?v=2612142129";

const $app = document.getElementById("app");
const COLOR = ["#ff4d2e", "#3e63dd"];
let board = { best: [], recent: [], week: {} };
let me = "";
const offset = () => Number(store("rhythmOffset") || 0); // 초
let ctx = null;
/** 소리: 탭한 순간에 만들어야 아이폰에서 소리가 남
 * - 아이폰은 화면 잠금·앱 전환·전화 뒤에 소리가 "suspended"가 아니라 "interrupted"로 멈춰서, 멈춘 상태면 전부 다시 깨움
 * - 아이폰 무음 모드(옆 스위치)면 Web Audio가 통째로 안 나옴 → 게임 소리는 "재생" 종류로 바꿔 무음 모드에서도 나오게 (iOS 17+, 끄려면 게임 안 🔊 버튼) */
const ac = () => {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch {}
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  return ctx;
};

/** 게임 목록: 새 게임은 여기에 한 줄 추가 → 위쪽 바둑판에 나옴 */
const GAMES = [
  { id: "cart", name: "탑승 대작전", emoji: "🚗", load: () => import("./game-cart.js?v=2612142129"),
    how: "화살표 앞이 비어 있는 카트를 눌러 탑승장으로 보내면, 줄 선 손님이 같은 색 카트에 3명씩 타고 출발해요. 단계를 연달아 깨는 도전! 탑승장이 꽉 막히거나 시간이 다 되면 끝. 판은 날마다 바뀌고, 같은 날엔 둘이 똑같은 판을 풀어요." },
  { id: "nail", name: "못 박기", emoji: "🔨", rhythm: true, load: () => import("./game-nail.js?v=2612142129"),
    how: "5단계 리듬 게임! 손이 박자에 맞춰 못을 세우면 다음 마디에 같은 박자로 쾅쾅. 단계마다 반 박·엇박·고양이 방해, 마지막은 노래에 맞춰 라이터로 사진 태우기. 단계는 원하는 대로 골라서 할 수 있어요." },
  { id: "photo", name: "사진 찍기", emoji: "📸", rhythm: true, load: () => import("./game-photo.js?v=2612142129"),
    how: "리듬 게임! 토끼가 박자에 맞춰 포즈를 잡으면(뿅) 다음 마디에 같은 박자로 탭해서 찰칵. 찍는 동안 토끼는 가만히 있으니 박자를 기억해요. 스튜디오 → 바닷가 → 밤(불이 꺼져요) → 피날레, 끝나면 엽서가 와요." },
  { id: "merge", name: "과일 퐁당", emoji: "🍉", load: () => import("./game-merge.js?v=2612142129"),
    how: "과일을 떨어뜨려 같은 과일끼리 부딪히면 한 단계 큰 과일이 돼요. 블루베리 → … → 수박! 과일이 위쪽 빨간 선을 넘어 2초 넘게 있으면 끝." },
  { id: "match3", name: "과자 팡팡", emoji: "🍪", load: () => import("./game-match.js?v=2612142129"),
    how: "옆 과자와 자리를 바꿔 같은 과자 3개 이상을 줄 세우면 팡! 60초 동안 최대한 많이. 4개를 맞추면 줄 전체를 지우는 과자가 생기고 1초 보너스." },
  { id: "blocks", name: "디저트 블록", emoji: "🧁", load: () => import("./game-blocks.js?v=2612142129"),
    how: "아래 조각 3개 중 아무거나 끌어다 8×8 판에 놓아요. 세 조각을 다 놓아야 새 조각 3개가 나와요. 가로나 세로 줄이 꽉 차면 팡! 여러 줄을 한 번에, 연달아 터뜨리면 콤보 점수. 놓을 곳이 없으면 끝이에요." },
  { id: "stack", name: "케이크 쌓기", emoji: "🎂", load: () => import("./game-stack.js?v=2612142129"),
    how: "좌우로 오가는 케이크 층을 탭해서 아래 층 위에 얹어요. 어긋난 만큼 잘려 나가요. 딱 맞추면 ‘완벽!’, 3번 연속이면 케이크가 조금 넓어져요. 얼마나 높이 쌓을까요?" },
];
let tab = GAMES[0].id;
const game = () => GAMES.find((x) => x.id === tab);

export async function gamePage(id) {
  tab = GAMES.some((x) => x.id === id) ? id : GAMES[0].id;
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  me = await askName();
  try {
    board = await rpc("game_board", { p_game: tab });
  } catch (e) {
    $app.innerHTML = `<div class="page"><div class="empty"><p>${esc(e.message)}</p><a class="btn" href="#/">처음으로</a></div></div>`;
    return;
  }
  draw();
}

function partner() {
  const us = usInfo() || {};
  return [us.a, us.b].find((n) => n && n !== me) || "상대";
}
/** 그 사람의 최고점 (못 박기처럼 단계가 여러 개면 가장 높은 단계 점수) */
const bestOf = (who) => Math.max(0, ...board.best.filter((b) => b.diff === "normal" && b.player === who).map((b) => b.score));

function draw() {
  const x = game();
  const you = partner();
  const a = bestOf(me);
  const b = bestOf(you);
  const mine = (board.recent || []).filter((r) => r.player === me).slice(0, 5);
  $app.innerHTML = `<div class="page game-page">
    <header class="page-head"><a class="icon-btn" href="#/" aria-label="처음 화면">${icon("back", 24)}</a>
      <div class="grow"><p class="eyebrow">COUPLE GAME</p><h1 class="display sm">커플 게임</h1></div></header>
    <nav class="game-tabs" aria-label="게임">${GAMES.map((g) =>
      `<a class="${g.id === tab ? "on" : ""}" href="#/game/${g.id}"${g.id === tab ? ` aria-current="page"` : ""}>
        <span class="gt-emoji" aria-hidden="true">${g.emoji}</span>${esc(g.name)}${g.rhythm ? `<span class="gt-tag" title="리듬 게임">🎵</span>` : ""}</a>`).join("")}</nav>
    <div class="vs-card">
      <div>${avatar(me)}<b>${esc(me)}</b><span>최고 ${a.toLocaleString()}</span></div>
      <span class="vs">VS</span>
      <div>${avatar(you)}<b>${esc(you)}</b><span>최고 ${b.toLocaleString()}</span></div>
    </div>
    <p class="hint center">이번 주 ${esc(me)} ${board.week?.[me] || 0}판 · ${esc(you)} ${board.week?.[you] || 0}판</p>
    <div class="game-hero"><span class="gh-emoji" aria-hidden="true">${x.emoji}</span><h2>${esc(x.name)}</h2>
      <p class="muted">${esc(x.how)}</p>
      ${x.rhythm && store("rhythmOffset") == null ? `<p class="hint">처음이면 아래 <b>박자 맞추기</b>를 먼저 한 번 해 주세요. 폰마다 소리가 늦게 나오는 만큼을 맞춰요.</p>` : ""}
      <button class="btn btn-ink btn-block" data-g="start">${icon("play", 18)} 시작</button>
      ${x.rhythm ? `<button class="chip-btn sm" data-g="calib">${icon("clock", 14)} 박자 맞추기 · 지금 ${Math.round(offset() * 1000)}ms</button>` : ""}
      <p class="hint">${a > b ? `지금은 ${esc(me)}가 ${(a - b).toLocaleString()}점 앞서요` : b > a ? `${esc(you)}보다 ${(b - a).toLocaleString()}점 모자라요. 역전해 봐요!` : "아직 동점이에요"}</p></div>
    ${mine.length ? `<p class="eyebrow">내 최근 기록</p><ul class="list game-recent">${mine.map((r) => `<li><span class="grow">${new Date(r.at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}</span><b>${Number(r.score).toLocaleString()}</b></li>`).join("")}</ul>` : ""}
  </div>`;
}

$app.addEventListener("click", (e) => {
  if (!location.hash.startsWith("#/game")) return;
  const b = e.target.closest("[data-g]");
  if (!b) return;
  if (b.dataset.g === "calib") calibrate();
  if (b.dataset.g === "start") start();
});

// ---------- 게임 한 판 ----------
async function start() {
  const x = game();
  const audio = ac(); // 탭한 순간에 소리 켜기 (아이폰)
  let mod;
  try {
    mod = await x.load();
  } catch {
    return toast("게임을 불러오지 못했어요. 인터넷을 확인해 주세요");
  }
  const sound = makeSound(audio); // 배경 음악 · 효과음 (음소거는 폰마다 기억)
  const { w, close } = overlay(`<button class="icon-btn light rg-x" data-x aria-label="그만하기">${icon("x", 24)}</button>
    <button class="rg-mute" data-mute aria-label="소리 켜고 끄기">${sound.muted ? "🔇" : "🔊"}</button>`);
  w.classList.add(`gm-${x.id}`);
  let ended = false;
  let stop = null;
  // 게임 중에 소리가 멈추면(앱 갔다 오기·전화 등) 다음 터치나 화면 복귀 때 다시 깨움
  const wake = () => audio.state !== "running" && !document.hidden && ac();
  w.addEventListener("pointerdown", wake, true);
  document.addEventListener("visibilitychange", wake);
  const halt = () => {
    ended = true;
    stop?.();
    sound.stop();
    document.removeEventListener("visibilitychange", wake);
  };
  w.querySelector("[data-x]").addEventListener("click", () => {
    halt();
    close();
  });
  w.querySelector("[data-mute]").addEventListener("click", (e) => {
    e.stopPropagation();
    sound.setMute(!sound.muted);
    e.currentTarget.textContent = sound.muted ? "🔇" : "🔊";
  });
  window.addEventListener("hashchange", halt, { once: true });
  stop = mod.play(w, {
    me,
    audio,
    sound,
    offset: offset(),
    done: async ({ score, acc = null, combo = null, lines = [], song = "-", title = "" }) => {
      if (ended) return;
      ended = true;
      sound.stopBgm();
      let note = "";
      try {
        const r = await rpc("game_add_score", { p_game: x.id, p_song: song, p_diff: "normal", p_player: me, p_score: score, p_acc: acc, p_combo: combo });
        note = r.beat_partner ? `${esc(r.top_by)} 기록(${Number(r.top).toLocaleString()})을 깼어요! 🎉` : r.new_best ? "내 최고 기록! ✨" : `내 최고 ${Number(r.my_best).toLocaleString()}점`;
        board = await rpc("game_board", { p_game: x.id });
      } catch (e) {
        note = `점수를 올리지 못했어요 · ${esc(e.message)}`;
      }
      const res = document.createElement("div");
      res.className = "rg-result";
      res.innerHTML = `<p class="eyebrow">RESULT</p><h2>${x.emoji} ${esc(title || x.name)}</h2>
        <div class="rg-res-row"><div class="rg-res-card" style="--c:${COLOR[0]}">${avatar(me)}<b>${esc(me)}</b>
          <strong>${score.toLocaleString()}</strong>${lines.filter(Boolean).map((l) => `<small>${esc(l)}</small>`).join("")}</div></div>
        <p class="rg-note">${note}</p>
        <div class="btn-row"><button class="btn btn-line grow" data-r="list">목록</button><button class="btn btn-ink grow" data-r="again">${icon("refresh", 16)} 다시</button></div>`;
      w.appendChild(res);
      res.addEventListener("click", (e) => {
        const r = e.target.closest("[data-r]")?.dataset.r;
        if (!r) return;
        document.removeEventListener("visibilitychange", wake);
        close();
        if (location.hash.startsWith("#/game")) draw();
        if (r === "again") start();
      });
    },
  });
}

// ---------- 공용: 전체 화면 ----------
function overlay(html) {
  const w = document.createElement("div");
  w.className = "rg-wrap";
  w.innerHTML = html;
  document.body.appendChild(w);
  document.body.classList.add("no-scroll");
  const close = () => {
    w.remove();
    document.body.classList.remove("no-scroll");
    window.removeEventListener("hashchange", close);
  };
  window.addEventListener("hashchange", close); // 뒤로가기 등 화면 이동 → 닫기
  return { w, close };
}

function click(at, hi = false) {
  const c = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.value = hi ? 1320 : 880;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.5, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.08);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + 0.1);
}

// ---------- 박자 맞추기 ----------
function calibrate() {
  const { w, close } = overlay(`<div class="rg-calib"><button class="icon-btn light rg-x" data-x aria-label="닫기">${icon("x", 24)}</button>
    <p class="eyebrow">CALIBRATION</p><h2>박자 맞추기</h2>
    <p>‘딱’ 소리가 12번 들려요. 처음 4번은 준비, 그다음 8번에 맞춰 화면 아무 데나 탭하세요.<br><small>게임할 때 쓰는 이어폰(또는 스피커)으로 해 주세요</small></p>
    <div class="rg-pulse" data-p></div><p class="rg-now" data-n>지금 보정: ${Math.round(offset() * 1000)}ms</p>
    <button class="btn btn-ink btn-block" data-go>시작</button></div>`);
  w.querySelector("[data-x]").addEventListener("click", close);
  w.querySelector("[data-go]").addEventListener("click", (e) => {
    e.stopPropagation();
    e.target.hidden = true;
    const c = ac();
    const t0 = c.currentTime + 1.2;
    const beat = 0.6;
    const ticks = Array.from({ length: 12 }, (_, k) => t0 + k * beat);
    ticks.forEach((t, k) => click(t, k < 4));
    const taps = [];
    const pulse = w.querySelector("[data-p]");
    const n = w.querySelector("[data-n]");
    n.textContent = "처음 4번은 준비, 그다음 8번에 맞춰 탭!";
    const onTap = (ev) => {
      // 화면 이벤트 시각(performance) → 오디오 시계
      taps.push(c.currentTime + ((ev.timeStamp || performance.now()) - performance.now()) / 1000);
      pulse.classList.remove("hit");
      void pulse.offsetWidth;
      pulse.classList.add("hit");
    };
    w.addEventListener("pointerdown", onTap);
    setTimeout(() => {
      w.removeEventListener("pointerdown", onTap);
      const diffs = taps.map((t) => {
        const near = ticks.slice(4).reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
        return t - near;
      }).filter((d) => Math.abs(d) < 0.3).sort((a, b) => a - b);
      if (diffs.length < 5) {
        n.textContent = "탭이 너무 적었어요. 다시 해 주세요";
        e.target.hidden = false;
        return;
      }
      const med = diffs[Math.floor(diffs.length / 2)];
      store("rhythmOffset", String(med.toFixed(3)));
      n.textContent = `보정: ${Math.round(med * 1000)}ms ${med > 0.12 ? "(블루투스 이어폰이면 이 정도 늦어요)" : ""}`;
      e.target.textContent = "다시 재기";
      e.target.hidden = false;
      if (location.hash.startsWith("#/game")) draw();
    }, (t0 - c.currentTime + 12 * beat + 0.5) * 1000);
  });
}
