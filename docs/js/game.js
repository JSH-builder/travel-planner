/* 커플 게임 · 리듬 탭: 떨어지는 노트가 선에 닿을 때 탭! 노래·박자표는 노트북 작업기가 만들어 둔 것 (game_songs)
 * - 혼자 하기: 점수는 두 사람 점수판에 올라감 (노래·난이도별 최고점 대결)
 * - 둘이 한 폰: 왼쪽 반은 나, 오른쪽 반은 상대. 노트가 4개씩 번갈아 내려와요
 * - 박자 맞추기: 폰·이어폰마다 소리가 늦게 나오는 만큼을 재서 보정 (localStorage)
 */
import { fileUrl, rpc } from "./api.js?v=2612072225";
import { icon } from "./icons.js?v=2612072225";
import { askName } from "./ui.js?v=2612072225";
import { esc, store, toast } from "./util.js?v=2612072225";
import { avatar, usInfo } from "./life.js?v=2612072225";
import { driveFn } from "./drive.js?v=2612072225";

const $app = document.getElementById("app");
const DIFF = { easy: "쉬움", normal: "보통", hard: "어려움" };
const WIN = { perfect: 0.05, good: 0.1, ok: 0.15 }; // 판정 범위 (초)
const PTS = { perfect: 300, good: 150, ok: 50 };
const SPEED = { easy: 1.9, normal: 1.6, hard: 1.3 }; // 노트가 떨어지는 시간 (초)
const COLOR = ["#ff4d2e", "#3e63dd"];
let songs = [];
let board = { best: [], week: {} };
let diff = store("rhythmDiff") || "normal";
let mode = store("rhythmMode") || "solo";
let me = "";
const offset = () => Number(store("rhythmOffset") || 0); // 초
const audioCache = new Map();
let ctx = null;
const ac = () => {
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
};

/** 게임 목록: 새 게임은 여기에 한 줄 추가 → 위쪽 탭에 나옴 */
const GAMES = [
  { id: "rhythm", name: "리듬 탭", emoji: "🎵" },
  { id: "merge", name: "과일 퐁당", emoji: "🍉", load: () => import("./game-merge.js?v=2612072225"),
    how: "과일을 떨어뜨려 같은 과일끼리 부딪히면 한 단계 큰 과일이 돼요. 블루베리 → … → 수박! 과일이 위쪽 빨간 선을 넘어 2초 넘게 있으면 끝." },
  { id: "match3", name: "과자 팡팡", emoji: "🍪", load: () => import("./game-match.js?v=2612072225"),
    how: "옆 과자와 자리를 바꿔 같은 과자 3개 이상을 줄 세우면 팡! 60초 동안 최대한 많이. 4개를 맞추면 줄 전체를 지우는 과자가 생기고 1초 보너스." },
];
let tab = "rhythm";
const game = () => GAMES.find((x) => x.id === tab);
const tabs = () => `<nav class="game-tabs" aria-label="게임">${GAMES.map((x) =>
  `<a class="${x.id === tab ? "on" : ""}" href="#/game/${x.id}"><span aria-hidden="true">${x.emoji}</span> ${esc(x.name)}</a>`).join("")}</nav>`;
const head = () => `<header class="page-head"><a class="icon-btn" href="#/" aria-label="처음 화면">${icon("back", 24)}</a>
      <div class="grow"><p class="eyebrow">COUPLE GAME</p><h1 class="display sm">커플 게임</h1></div></header>
    ${tabs()}`;
const vsCard = (a, b) => `<div class="vs-card">
      <div>${avatar(me)}<b>${esc(me)}</b><span>${a}</span></div>
      <span class="vs">VS</span>
      <div>${avatar(partner())}<b>${esc(partner())}</b><span>${b}</span></div>
    </div>
    <p class="hint center">이번 주 ${esc(me)} ${board.week?.[me] || 0}판 · ${esc(partner())} ${board.week?.[partner()] || 0}판</p>`;

export async function gamePage(id = "rhythm") {
  tab = GAMES.some((x) => x.id === id) ? id : "rhythm";
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  me = await askName();
  try {
    [songs, board] = await Promise.all([tab === "rhythm" ? rpc("game_songs") : songs, rpc("game_board", { p_game: tab })]);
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
const bestOf = (song, d, who) => board.best.find((b) => b.song === song && b.diff === d && b.player === who);

function draw() {
  if (tab !== "rhythm") return drawSimple();
  const you = partner();
  const wins = { me: 0, you: 0 };
  songs.forEach((s) => {
    const a = bestOf(s.key, diff, me)?.score || 0;
    const b = bestOf(s.key, diff, you)?.score || 0;
    if (a > b) wins.me++;
    else if (b > a) wins.you++;
  });
  $app.innerHTML = `<div class="page game-page">
    ${head()}
    <div class="game-tool"><button class="chip-btn sm" data-g="calib">${icon("clock", 14)} 박자 맞추기</button></div>
    ${vsCard(`${wins.me}곡 1등`, `${wins.you}곡 1등`)}
    <div class="seg seg-fill">${Object.entries(DIFF).map(([k, l]) => `<button class="${k === diff ? "on" : ""}" data-g="diff" data-v="${k}">${l}</button>`).join("")}</div>
    <div class="seg seg-fill game-mode">${[["solo", "혼자 하기 (점수 대결)"], ["duo", "둘이 한 폰"]].map(([k, l]) =>
      `<button class="${k === mode ? "on" : ""}" data-g="mode" data-v="${k}">${l}</button>`).join("")}</div>
    ${store("rhythmOffset") == null ? `<p class="hint">처음이면 위의 <b>박자 맞추기</b>를 한 번 해 주세요. 폰마다 소리가 늦게 나오는 만큼을 맞춰요.</p>` : ""}
    <ul class="list song-pick">${songs.map((s, k) => {
      const a = bestOf(s.key, diff, me)?.score;
      const b = bestOf(s.key, diff, you)?.score;
      return `<li><button data-g="play" data-k="${k}">
        <span class="sp-bpm"><b>${s.bpm}</b><small>BPM</small></span>
        <span class="grow"><b>${esc(s.title)}</b><small>${esc(s.sub)} · 노트 ${s.notes[diff].length}개${s.unstable ? " · 박자 불안정" : ""}</small>
          <small class="sp-best"><span class="${a && a >= (b || 0) ? "lead" : ""}">${esc(me)} ${a ? a.toLocaleString() : "–"}</span> · <span class="${b && b > (a || 0) ? "lead" : ""}">${esc(you)} ${b ? b.toLocaleString() : "–"}</span></small></span>
        ${icon("play", 20)}</button></li>`;
    }).join("") || `<li class="muted">노트북 작업기가 노래를 준비하는 중이에요. 몇 분 뒤에 다시 열어 주세요.</li>`}</ul>
    <p class="hint">노래를 더 넣으려면 추억 영상의 '내 노래 추가'로 올리세요. 노트북이 박자표를 만들어 몇 분 뒤 여기에 나와요.</p>
  </div>`;
}

$app.addEventListener("click", (e) => {
  if (!location.hash.startsWith("#/game")) return;
  const b = e.target.closest("[data-g]");
  if (!b) return;
  const g = b.dataset.g;
  if (g === "diff") {
    diff = b.dataset.v;
    store("rhythmDiff", diff);
    draw();
  }
  if (g === "mode") {
    mode = b.dataset.v;
    store("rhythmMode", mode);
    draw();
  }
  if (g === "calib") calibrate();
  if (g === "start") startSimple();
  if (g === "play") play(songs[Number(b.dataset.k)]);
});

// ---------- 과일 퐁당 · 과자 팡팡: 최고점 대결 화면 ----------
function drawSimple() {
  const x = game();
  const a = bestOf("-", "normal", me)?.score || 0;
  const b = bestOf("-", "normal", partner())?.score || 0;
  const mine = (board.recent || []).filter((r) => r.player === me).slice(0, 5);
  $app.innerHTML = `<div class="page game-page">
    ${head()}
    ${vsCard(`최고 ${a.toLocaleString()}`, `최고 ${b.toLocaleString()}`)}
    <div class="game-hero"><span class="gh-emoji" aria-hidden="true">${x.emoji}</span><h2>${esc(x.name)}</h2>
      <p class="muted">${esc(x.how)}</p>
      <button class="btn btn-ink btn-block" data-g="start">${icon("play", 18)} 시작</button>
      <p class="hint">${a > b ? `지금은 ${esc(me)}가 ${(a - b).toLocaleString()}점 앞서요` : b > a ? `${esc(partner())}보다 ${(b - a).toLocaleString()}점 모자라요. 역전해 봐요!` : "아직 동점이에요"}</p></div>
    ${mine.length ? `<p class="eyebrow">내 최근 기록</p><ul class="list game-recent">${mine.map((r) => `<li><span class="grow">${new Date(r.at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}</span><b>${Number(r.score).toLocaleString()}</b></li>`).join("")}</ul>` : ""}
  </div>`;
}

async function startSimple() {
  const x = game();
  let mod;
  try {
    mod = await x.load();
  } catch {
    return toast("게임을 불러오지 못했어요. 인터넷을 확인해 주세요");
  }
  const { w, close } = overlay(`<button class="icon-btn light rg-x" data-x aria-label="그만하기">${icon("x", 24)}</button>`);
  w.classList.add(`gm-${x.id}`);
  let ended = false;
  const quit = () => {
    ended = true;
    stop?.();
    close();
  };
  w.querySelector("[data-x]").addEventListener("click", quit);
  const stop = mod.play(w, {
    me,
    done: async ({ score, lines = [] }) => {
      if (ended) return;
      ended = true;
      let note = "";
      try {
        const r = await rpc("game_add_score", { p_game: x.id, p_song: "-", p_diff: "normal", p_player: me, p_score: score });
        note = r.beat_partner ? `${esc(r.top_by)} 기록(${Number(r.top).toLocaleString()})을 깼어요! 🎉` : r.new_best ? "내 최고 기록! ✨" : `내 최고 ${Number(r.my_best).toLocaleString()}점`;
        board = await rpc("game_board", { p_game: x.id });
      } catch (e) {
        note = `점수를 올리지 못했어요 · ${esc(e.message)}`;
      }
      const res = document.createElement("div");
      res.className = "rg-result";
      res.innerHTML = `<p class="eyebrow">RESULT</p><h2>${x.emoji} ${esc(x.name)}</h2>
        <div class="rg-res-row"><div class="rg-res-card" style="--c:${COLOR[0]}">${avatar(me)}<b>${esc(me)}</b>
          <strong>${score.toLocaleString()}</strong>${lines.map((l) => `<small>${esc(l)}</small>`).join("")}</div></div>
        <p class="rg-note">${note}</p>
        <div class="btn-row"><button class="btn btn-line grow" data-r="list">목록</button><button class="btn btn-ink grow" data-r="again">${icon("refresh", 16)} 다시</button></div>`;
      w.appendChild(res);
      res.addEventListener("click", (e) => {
        const r = e.target.closest("[data-r]")?.dataset.r;
        if (!r) return;
        close();
        if (location.hash.startsWith("#/game")) draw();
        if (r === "again") startSimple();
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

/** 탭한 순간을 오디오 시계로: 화면 이벤트 시각(performance) → 오디오 시각 */
function clock() {
  let base = 0;
  let perf = 0;
  return {
    sync() {
      base = ctx.currentTime;
      perf = performance.now();
    },
    at: (ev) => base + ((ev?.timeStamp || performance.now()) - perf) / 1000,
  };
}

// ---------- 박자 맞추기 ----------
function calibrate() {
  const { w, close } = overlay(`<div class="rg-calib"><button class="icon-btn light rg-x" data-x aria-label="닫기">${icon("x", 24)}</button>
    <p class="eyebrow">CALIBRATION</p><h2>박자 맞추기</h2>
    <p>‘딱’ 소리가 8번 들려요. 들리는 소리에 맞춰 화면 아무 데나 탭하세요.<br><small>게임할 때 쓰는 이어폰(또는 스피커)으로 해 주세요</small></p>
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
    const ck = clock();
    const taps = [];
    const pulse = w.querySelector("[data-p]");
    const n = w.querySelector("[data-n]");
    n.textContent = "처음 4번은 준비, 그다음 8번에 맞춰 탭!";
    const onTap = (ev) => {
      ck.sync();
      const t = ck.at(ev);
      taps.push(t);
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

// ---------- 게임 ----------
let tok = null;
/** 노래 파일: 드라이브에서 바로 받기 (사진용 서비스 워커를 거치지 않아 어느 화면에서 열어도 됨) */
async function fetchSong(path) {
  if (!String(path).startsWith("gd:")) return fetch(fileUrl(path));
  for (let k = 0; k < 2; k++) {
    if (!tok || tok.exp < Date.now() + 60000 || k) {
      const r = await driveFn({ action: "token" });
      tok = { v: r.access_token, exp: r.expires_at || Date.now() + 3000000 };
    }
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(path.slice(3))}?alt=media`,
      { headers: { Authorization: `Bearer ${tok.v}` } });
    if (res.status !== 401) return res;
  }
  throw new Error("드라이브 연결을 확인해 주세요");
}

async function loadAudio(s) {
  if (audioCache.has(s.audio)) return audioCache.get(s.audio);
  let res;
  try {
    res = await fetchSong(s.audio);
  } catch (e) {
    throw new Error(`노래를 불러오지 못했어요 · ${e.message}`);
  }
  if (!res.ok) throw new Error(`노래를 불러오지 못했어요 (${res.status})`);
  const buf = await ac().decodeAudioData(await res.arrayBuffer());
  audioCache.set(s.audio, buf);
  return buf;
}

async function play(s) {
  if (!s) return;
  ac(); // 탭한 순간에 소리 켜기 (아이폰)
  const duo = mode === "duo";
  const names = [me, partner()];
  const { w, close } = overlay(`<canvas class="rg-canvas"></canvas>
    <button class="icon-btn light rg-x" data-x aria-label="그만하기">${icon("x", 24)}</button>
    <div class="rg-hud"><b data-score>0</b><span data-title>${esc(s.title)} · ${DIFF[diff]}</span></div>
    <div class="rg-msg" data-msg><span class="mini-spin"></span> 노래 준비 중…</div>`);
  let stopped = false;
  let src = null;
  const quit = () => {
    stopped = true;
    try {
      src?.stop();
    } catch {}
    close();
  };
  w.querySelector("[data-x]").addEventListener("click", quit);
  window.addEventListener("hashchange", () => (stopped = true), { once: true });

  let buf;
  try {
    buf = await loadAudio(s);
  } catch (e) {
    toast(e.message);
    return quit();
  }
  if (stopped) return;
  const notes = s.notes[diff].map((t, k) => ({ t, who: duo ? Math.floor(k / 4) % 2 : 0, hit: null }));
  const st = [0, 1].map(() => ({ score: 0, combo: 0, max: 0, n: { perfect: 0, good: 0, ok: 0, miss: 0 } }));
  const fx = []; // 판정 글자
  const travel = SPEED[diff];
  const cv = w.querySelector("canvas");
  const g = cv.getContext("2d");
  const fit = () => {
    const r = devicePixelRatio || 1;
    cv.width = innerWidth * r;
    cv.height = innerHeight * r;
    g.setTransform(r, 0, 0, r, 0, 0);
  };
  fit();
  addEventListener("resize", fit);
  const msg = w.querySelector("[data-msg]");
  msg.innerHTML = duo ? `<b>${esc(names[0])}</b> 왼쪽 · <b>${esc(names[1])}</b> 오른쪽<br><small>내 색 노트가 선에 닿을 때 탭!</small>` : "선에 닿을 때 탭!";

  const c = ac();
  const t0 = c.currentTime + 2.2; // 2초 뒤 시작
  src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  src.start(t0);
  const ck = clock();
  const off = offset();
  const songT = () => c.currentTime - t0 - off; // 들리는 소리 기준 노래 시각
  setTimeout(() => (msg.hidden = true), 2600);

  const judge = (who, t) => {
    let best = null;
    for (const n of notes) {
      if (n.hit || n.who !== who) continue;
      const d = t - n.t;
      if (d < -WIN.ok) break;
      if (Math.abs(d) <= WIN.ok && (!best || Math.abs(d) < Math.abs(t - best.t))) best = n;
    }
    if (!best) return;
    const d = Math.abs(t - best.t);
    const kind = d <= WIN.perfect ? "perfect" : d <= WIN.good ? "good" : "ok";
    best.hit = kind;
    const p = st[who];
    p.combo++;
    p.max = Math.max(p.max, p.combo);
    p.n[kind]++;
    p.score += PTS[kind] + Math.min(p.combo, 100) * 3;
    fx.push({ who, kind, at: performance.now() });
    if (navigator.vibrate) navigator.vibrate(8);
  };
  const onTap = (ev) => {
    if (ev.target.closest("[data-x]")) return;
    ck.sync();
    const t = ck.at(ev) - t0 - off;
    judge(duo && ev.clientX > innerWidth / 2 ? 1 : 0, t);
  };
  w.addEventListener("pointerdown", onTap);

  const LBL = { perfect: "완벽!", good: "좋아", ok: "아쉬워", miss: "놓침" };
  const frame = () => {
    if (stopped) return;
    const t = songT();
    // 지나간 노트 = 놓침
    for (const n of notes) {
      if (!n.hit && t - n.t > WIN.ok) {
        n.hit = "miss";
        st[n.who].n.miss++;
        st[n.who].combo = 0;
        fx.push({ who: n.who, kind: "miss", at: performance.now() });
      }
    }
    const W = innerWidth;
    const H = innerHeight;
    const line = H * 0.8;
    g.clearRect(0, 0, W, H);
    const lanes = duo ? [W * 0.25, W * 0.75] : [W * 0.5];
    // 박자에 맞춰 선이 살짝 빛남
    const nearest = notes.reduce((a, n) => Math.min(a, Math.abs(n.t - t)), 9);
    lanes.forEach((x, k) => {
      g.strokeStyle = "rgba(255,255,255,.08)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
      g.fillStyle = `rgba(255,255,255,${0.25 + Math.max(0, 0.5 - nearest * 4)})`;
      g.beginPath();
      g.arc(x, line, 30, 0, Math.PI * 2);
      g.lineWidth = 4;
      g.strokeStyle = duo ? COLOR[k] : "#fff";
      g.stroke();
      if (duo) {
        g.fillStyle = COLOR[k];
        g.font = "800 15px system-ui, sans-serif";
        g.textAlign = "center";
        g.fillText(names[k], x, line + 56);
      }
    });
    // 노트
    for (const n of notes) {
      const dt = n.t - t;
      if (dt > travel || (n.hit && n.hit !== "miss") || dt < -0.4) continue;
      const y = line - (dt / travel) * line;
      const x = lanes[duo ? n.who : 0];
      g.globalAlpha = n.hit === "miss" ? 0.25 : 1;
      g.fillStyle = duo ? COLOR[n.who] : COLOR[0];
      g.beginPath();
      g.arc(x, y, 22, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    // 판정 글자 · 콤보
    const now = performance.now();
    while (fx.length && now - fx[0].at > 500) fx.shift();
    g.textAlign = "center";
    fx.forEach((f) => {
      const a = 1 - (now - f.at) / 500;
      g.globalAlpha = a;
      g.fillStyle = f.kind === "miss" ? "#aaa" : "#fff";
      g.font = "800 26px system-ui, sans-serif";
      g.fillText(LBL[f.kind], lanes[duo ? f.who : 0], line - 60 - (1 - a) * 20);
      g.globalAlpha = 1;
    });
    st.slice(0, duo ? 2 : 1).forEach((p, k) => {
      if (p.combo < 2) return;
      g.fillStyle = "rgba(255,255,255,.85)";
      g.font = "800 40px system-ui, sans-serif";
      g.fillText(p.combo, lanes[k], H * 0.42);
      g.font = "600 13px system-ui, sans-serif";
      g.fillText("COMBO", lanes[k], H * 0.42 + 20);
    });
    w.querySelector("[data-score]").textContent = duo ? `${st[0].score.toLocaleString()} : ${st[1].score.toLocaleString()}` : st[0].score.toLocaleString();
    if (t > s.dur + 0.3) return finish();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  async function finish() {
    stopped = true;
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onTap);
    const acc = (p) => {
      const tot = p.n.perfect + p.n.good + p.n.ok + p.n.miss || 1;
      return Math.round(((p.n.perfect + p.n.good * 0.7 + p.n.ok * 0.3) / tot) * 1000) / 10;
    };
    const card = (p, name, k) => `<div class="rg-res-card" style="--c:${COLOR[k]}">${avatar(name)}<b>${esc(name)}</b>
      <strong>${p.score.toLocaleString()}</strong><small>정확도 ${acc(p)}% · 최대 콤보 ${p.max}</small>
      <small>완벽 ${p.n.perfect} · 좋아 ${p.n.good} · 아쉬워 ${p.n.ok} · 놓침 ${p.n.miss}</small></div>`;
    let note = "";
    if (duo) {
      note = st[0].score === st[1].score ? "무승부!" : `${esc(names[st[0].score > st[1].score ? 0 : 1])} 승리! 🎉`;
    } else {
      try {
        const r = await rpc("game_add_score", { p_game: "rhythm", p_song: s.key, p_diff: diff, p_player: me, p_score: st[0].score, p_acc: acc(st[0]), p_combo: st[0].max });
        note = r.beat_partner ? `${esc(r.top_by)} 기록(${Number(r.top).toLocaleString()})을 깼어요! 🎉` : r.new_best ? "내 최고 기록! ✨" : `내 최고 ${Number(r.my_best).toLocaleString()}점`;
        board = await rpc("game_board", { p_game: "rhythm" });
      } catch (e) {
        note = `점수를 올리지 못했어요 · ${esc(e.message)}`;
      }
    }
    const res = document.createElement("div");
    res.className = "rg-result";
    res.innerHTML = `<p class="eyebrow">RESULT</p><h2>${esc(s.title)} <small>${DIFF[diff]}</small></h2>
      <div class="rg-res-row">${card(st[0], names[0], 0)}${duo ? card(st[1], names[1], 1) : ""}</div>
      <p class="rg-note">${note}</p>
      <div class="btn-row"><button class="btn btn-line grow" data-r="list">목록</button><button class="btn btn-ink grow" data-r="again">${icon("refresh", 16)} 다시</button></div>
      ${s.credit ? `<p class="rg-credit">♪ ${esc(s.credit)}</p>` : ""}`;
    w.appendChild(res);
    res.addEventListener("click", (e) => {
      const r = e.target.closest("[data-r]")?.dataset.r;
      if (!r) return;
      close();
      if (location.hash.startsWith("#/game")) draw();
      if (r === "again") play(s);
    });
  }
}
