/* 커플 게임 · 못 박기 (리듬 미니게임, 5단계)
 * 1~4단계: 부르고 따라하기 — 손이 한 마디 동안 박자에 맞춰 못을 세우면(‘톡’), 다음 마디에 같은 리듬으로 탭해서 망치로 박는다(‘쾅’).
 *   못 사이 간격 = 박자 간격. 2단계 반 박, 3단계 엇박, 4단계 고양이가 화면을 가림(소리만 듣고 쳐야 함).
 * 5단계 잔소리 태우기: 줄에 매달린 쪽지가 흘러오면 불꽃 자리에 올 때 탭해서 라이터로 태움. 하트(우리 사진)는 태우면 안 됨.
 * 단계는 앞 단계를 정확도 70% 이상으로 깨면 열림 (폰마다 기억). 그림은 가는 검은 선 + 연한 종이색, 손·고양이·라이터는 gpt-image로 그림.
 * 반주·효과음은 Web Audio로 직접 만들어 박자와 정확히 맞음. 참고: tools/game/REFERENCE_NOTES.md
 * play(w, {done, audio, offset, sound}) → 그만둘 때 부를 함수 */

import { fileUrl, rpc } from "./api.js?v=2612142129";
import { shareTokenWithSW } from "./drive.js?v=2612142129";

const WIN = { perfect: 0.065, good: 0.12, ok: 0.18 }; // 판정 범위(초): 넉넉하게
const PTS = { perfect: 100, good: 60, ok: 30 };
// 한 마디 안에서 못을 세우는 박 (0~3.5)
const P = {
  a: [0, 1, 2],
  b: [0, 2],
  c: [0, 1, 2, 3],
  d: [0, 1, 1.5, 2],
  e: [0.5, 1.5, 2.5], // 엇박
  f: [0, 1, 2, 2.5, 3],
  g: [0.5, 1, 2.5, 3], // 엇박 섞임
  h: [0, 0.5, 1, 2, 3],
};
export const STAGES = [
  { name: "첫 못질", sub: "고른 박자 3개부터 천천히", bpm: 108, practice: 3, main: ["b", "a", "c", "a", "b", "c"] },
  { name: "리듬 바꾸기", sub: "반 박이 섞여요", bpm: 116, main: ["a", "d", "b", "d", "c", "f", "d", "c"] },
  { name: "엇박 조심", sub: "박과 박 사이를 쳐요", bpm: 124, main: ["a", "e", "g", "d", "e", "h", "g", "f"] },
  { name: "고양이 방해", sub: "냥이가 화면을 가려요. 소리를 믿어요!", bpm: 118, main: ["a", "c", "d", "e", "f", "g", "d", "h"], cat: true },
  { name: "사진 태우기", sub: "왼쪽에서 날아오는 사진이 불꽃에 닿으면 꾹 누르고, 다 타면 떼요", bpm: 112, lighter: true },
];
const LIGHTER_BARS = ["b", "a", "c", "b", "d", "a", "e", "c", "f", "d", "g", "c"]; // 기본 연습 패턴
const NAGS = ["설거지!", "양말!", "늦지 마", "연락 좀", "일찍 자", "물 마셔", "운동해", "정리해"];
// 라이터: 참고 영상 분석(21번 누름) — 누르는 길이는 ½박·1박·2박 세 가지, 누름·뗌 모두 박자 위, 사이 쉼은 ½박·1박(가끔 2박 이상).
// 쪽지 폭 = 누르는 길이. 마디(4박)마다 [누르는 박, 쉬는 박] 모양
const HOLD_BARS = {
  A: [[1, 1], [1, 1]],
  B: [[0.5, 0.5], [1, 1], [0.5, 0.5]],
  C: [[2, 1], [0.5, 0.5]],
  D: [[0.5, 0.5], [0.5, 0.5], [1, 1]],
  E: [[2, 2]],
  F: [[1, 0.5], [0.5, 1], [0.5, 0.5]],
};
const HOLD_ORDER = ["A", "E", "B", "A", "C", "D", "B", "E", "F", "C", "D", "A", "F", "B", "C", "E"];
const HOLD_WIN = 0.2; // 누름·뗌 판정 범위(초)
function lighterMetrics(width = innerWidth) {
  const w = Math.max(280, width);
  return { paperH: Math.min(92, Math.max(70, w * 0.2)), speed: Math.min(w, 520) * 0.34 }; // 쪽지 폭 = 누르는 시간 × speed
}
const CHORDS = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]]; // C Am F G
const INK = "#262626";
const PAPER = "#f6f5ec";
const BG = "#e1e4d0";
const unlocked = () => STAGES.length; // 잠금 없음: 단계는 언제든 골라서

export function play(w, { done, audio: ac, offset = 0, sound }) {
  w.insertAdjacentHTML("beforeend", `<canvas class="nl-canvas"></canvas>
    <div class="rg-hud"><b data-s>0</b><span>못 박기</span></div>
    <div class="nl-intro" data-intro>
      <p class="nl-say" data-intro-title>제가 못을 세우면,<br><b>같은 박자로</b> 망치를 쳐서 박아 주세요.</p>
      <div class="nl-panels" data-nail-panels><canvas data-p1 width="300" height="190"></canvas><canvas data-p2 width="300" height="190"></canvas></div>
      <canvas class="nl-lighter-preview" data-lighter-preview width="360" height="190" hidden></canvas>
      <p class="nl-sub" data-intro-help>‘톡 톡 톡’ 세우면 → 다음에 ‘쾅 쾅 쾅’. 못 사이 간격이 박자 간격이에요.</p>
      <div class="nl-stages">${STAGES.map((st, k) => `<button type="button" class="nl-stage ${k === 0 ? "on" : ""}" data-stage="${k}" ${k + 1 > unlocked() ? "disabled" : ""}>
        <b>${k + 1}</b><span>${st.name}</span>${k + 1 > unlocked() ? "<i>🔒</i>" : ""}</button>`).join("")}</div>
      <p class="nl-sub" data-stage-sub>${STAGES[0].sub}</p>
      <label class="nl-song-pick" data-song-wrap hidden>게임 음악
        <select data-song><option value="">노래를 불러오는 중…</option></select>
        <small>길게 누르는 동안 태우고, 종이가 다 타면 손을 떼세요.</small>
      </label>
      <button class="btn btn-ink btn-block" data-go>시작</button>
    </div>`);
  const cv = w.querySelector(".nl-canvas");
  const g = cv.getContext("2d");
  const fit = () => {
    const r = devicePixelRatio || 1;
    cv.width = innerWidth * r;
    cv.height = innerHeight * r;
    g.setTransform(r, 0, 0, r, 0, 0);
  };
  fit();
  addEventListener("resize", fit);

  // ---------- 선 그림 도구 ----------
  /** 굵은 선 두 번(먹선 → 종이색)으로 테두리 있는 둥근 막대 = 손가락·팔·손잡이 */
  function capsules(c, list) {
    c.lineCap = "round";
    c.lineJoin = "round";
    for (const pass of [0, 1]) {
      for (const [pts, wd] of list) {
        c.strokeStyle = pass ? PAPER : INK;
        c.lineWidth = pass ? wd : wd + 4;
        c.beginPath();
        c.moveTo(pts[0][0], pts[0][1]);
        for (const q of pts.slice(1)) c.lineTo(q[0], q[1]);
        c.stroke();
      }
    }
  }
  /** 위에서 내려오는 손: (0,0) = 엄지·검지가 못 머리를 집는 자리 */
  function handLine(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    capsules(c, [
      [[[150, -560], [60, -150]], 62], // 팔 (오른쪽 위에서)
      [[[60, -150], [26, -70]], 70], // 손등
      [[[-6, -92], [-26, -46], [-8, -6]], 17], // 엄지
      [[[40, -84], [22, -40], [6, -6]], 17], // 검지
      [[[60, -78], [52, -40]], 16], // 가운데 손가락 (접힘)
      [[[74, -88], [70, -56]], 15], // 약지
    ]);
    c.strokeStyle = INK;
    c.lineWidth = 2 / s;
    c.beginPath(); // 손톱
    c.moveTo(-2, -14);
    c.lineTo(-10, -10);
    c.moveTo(10, -14);
    c.lineTo(4, -10);
    c.stroke();
    c.restore();
  }
  /** 장도리: (x,y) = 망치 머리 아래(때리는 면) 가운데. 손잡이는 오른쪽, 그 끝을 손이 쥠 */
  function hammerLine(c, x, y, s, tilt = 0) {
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    c.scale(s, s);
    capsules(c, [[[[10, -48], [190, -56]], 16]]); // 손잡이
    c.fillStyle = PAPER;
    c.strokeStyle = INK;
    c.lineWidth = 2 / s;
    c.beginPath(); // 머리 (위에 노루발)
    c.moveTo(-18, 0);
    c.lineTo(-18, -26);
    c.lineTo(-14, -30);
    c.lineTo(-14, -70);
    c.quadraticCurveTo(-14, -96, 10, -104);
    c.quadraticCurveTo(-4, -86, 14, -74);
    c.lineTo(14, -30);
    c.lineTo(18, -26);
    c.lineTo(18, 0);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath(); // 때리는 면 띠
    c.moveTo(-18, -8);
    c.lineTo(18, -8);
    c.moveTo(-18, -26);
    c.lineTo(18, -26);
    c.stroke();
    capsules(c, [[[[176, -78], [186, -34]], 40]]); // 쥔 손 (주먹)
    c.beginPath();
    c.moveTo(168, -66);
    c.lineTo(180, -64);
    c.moveTo(168, -54);
    c.lineTo(181, -52);
    c.moveTo(169, -42);
    c.lineTo(181, -41);
    c.stroke();
    c.restore();
  }
  // 손·망치 그림: ChatGPT 이미지 모델(gpt-image, Figma 안에서)로 그려 배경을 투명하게 오린 것 (docs/game). 못 불러오면 위의 선 그림으로
  const img = (n) => Object.assign(new Image(), { src: new URL(`../game/${n}.png`, import.meta.url).href });
  const ART = { hand: img("hand"), hammer: img("hammer"), cat: img("cat"), lighter: img("lighter"), lighter2: img("lighter2"),
    room: Object.assign(new Image(), { src: new URL("../game/room.jpg", import.meta.url).href }) };
  const ready = (i) => i.complete && i.naturalWidth > 0;
  /** 못을 집은 손: (x,y) = 엄지·검지 사이 못 머리 자리. 그림 346×944, 못 머리 (215,903), 맨 위 팔 양쪽 x=109·317 */
  function hand(c, x, y, s) {
    if (!ready(ART.hand)) return handLine(c, x, y, s);
    const k = s * 0.52;
    const left = x - 215 * k;
    const top = y - 903 * k;
    c.drawImage(ART.hand, left, top, 346 * k, 944 * k);
    if (top > 0) { // 그림 위로 잘린 팔을 화면 끝까지
      const a = left + 109 * k;
      const b = left + 317 * k;
      c.fillStyle = PAPER;
      c.fillRect(a, 0, b - a, top + 1);
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(a + 0.5, 0);
      c.lineTo(a + 0.5, top + 1);
      c.moveTo(b - 0.5, 0);
      c.lineTo(b - 0.5, top + 1);
      c.stroke();
    }
  }
  /** 망치를 쥔 손: (x,y) = 망치 때리는 면 가운데. 그림 873×310, 때리는 면 (35,306) */
  function hammer(c, x, y, s, tilt = 0) {
    if (!ready(ART.hammer)) return hammerLine(c, x, y, s, tilt);
    const k = s * 0.5;
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    c.drawImage(ART.hammer, -35 * k, -306 * k, 873 * k, 310 * k);
    c.restore();
  }
  function nailShape(c, x, y, nh, sink, bend) { // y = 나무 윗면
    const up = Math.max(0, nh * (1 - sink));
    c.save();
    c.translate(x, y);
    c.rotate(bend);
    c.fillStyle = PAPER;
    c.strokeStyle = INK;
    c.lineWidth = 2;
    if (up > 1) {
      c.beginPath();
      c.rect(-2.5, -up, 5, up);
      c.fill();
      c.stroke();
    }
    c.beginPath();
    c.roundRect(-10, -up - 5, 20, 5, 1.5);
    c.fill();
    c.stroke();
    c.restore();
  }
  function blockShape(c, x, y, bw, bh) { // y = 윗면
    const lid = bh * 0.32;
    c.fillStyle = PAPER;
    c.strokeStyle = INK;
    c.lineWidth = 2;
    c.fillRect(x, y, bw, bh);
    c.strokeRect(x, y, bw, lid);
    c.strokeRect(x, y + lid, bw, bh - lid);
    c.lineWidth = 1;
    c.beginPath();
    for (const [a, b] of [[x + 6, y + lid - 5], [x + bw - 12, y + bh - 5]]) {
      c.moveTo(a, b);
      c.lineTo(a + 3, b - 5);
      c.moveTo(a + 4, b);
      c.lineTo(a + 7, b - 5);
    }
    c.stroke();
  }

  // 설명 그림 두 칸 (① 손이 세움 ② 망치가 침)
  const panel = (c, n) => {
    if (!c) return;
    c.fillStyle = BG;
    c.fillRect(0, 0, 300, 190);
    c.strokeStyle = INK;
    c.lineWidth = 2;
    c.strokeRect(1, 1, 298, 188);
    c.font = "700 15px system-ui, sans-serif";
    c.fillStyle = INK;
    c.fillText(n === 1 ? "①" : "②", 12, 24);
    blockShape(c, 60, 150, 180, 34);
    if (n === 1) {
      nailShape(c, 95, 150, 30, 0, 0);
      nailShape(c, 140, 150, 30, 0, 0);
      nailShape(c, 185, 136, 30, 0, 0); // 손에 든 못
      hand(c, 185, 102, 0.42);
    } else {
      nailShape(c, 95, 150, 30, 0.97, 0);
      nailShape(c, 140, 150, 30, 0, 0);
      nailShape(c, 185, 150, 30, 0, 0);
      hammer(c, 140, 120, 0.34);
    }
  };
  const panels = () => {
    panel(w.querySelector("[data-p1]")?.getContext("2d"), 1);
    panel(w.querySelector("[data-p2]")?.getContext("2d"), 2);
  };
  function lighterPreview(c) {
    if (!c) return;
    const bg = c.createLinearGradient(0, 0, 0, 190);
    bg.addColorStop(0, "#f5e3ef");
    bg.addColorStop(1, "#edd7cb");
    c.fillStyle = bg;
    c.fillRect(0, 0, 360, 190);
    c.fillStyle = "rgba(255,255,255,.36)";
    c.fillRect(18, 18, 62, 46);
    c.strokeStyle = "rgba(118,91,93,.28)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(49, 18);
    c.lineTo(49, 64);
    c.moveTo(18, 42);
    c.lineTo(80, 42);
    c.stroke();
    c.strokeStyle = "rgba(100,76,81,.6)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(16, 66);
    c.quadraticCurveTo(180, 80, 344, 66);
    c.stroke();
    for (const [x, label, color] of [[110, "설거지!", "#fff8e8"], [184, "양말!", "#f7f0e5"], [258, "늦지 마", "#fbf3eb"]]) {
      c.fillStyle = "#b88870";
      c.beginPath();
      c.roundRect(x - 4, 61, 8, 13, 3);
      c.fill();
      c.fillStyle = color;
      c.strokeStyle = "rgba(112,85,78,.45)";
      c.lineWidth = 1;
      c.beginPath();
      c.roundRect(x - 24, 72, 48, 68, 3);
      c.fill();
      c.stroke();
      c.fillStyle = "#5a4a48";
      c.font = "11px system-ui, sans-serif";
      c.textAlign = "center";
      c.fillText(label, x, 104);
    }
    c.fillStyle = "rgba(255,167,93,.2)";
    c.beginPath();
    c.ellipse(184, 151, 36, 10, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#e4bd92";
    c.strokeStyle = "#806a60";
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(171, 128, 27, 48, 7);
    c.fill();
    c.stroke();
    c.fillStyle = "#c4cbd0";
    c.beginPath();
    c.roundRect(173, 122, 23, 12, 3);
    c.fill();
    c.stroke();
    c.fillStyle = "#ffb45e";
    c.beginPath();
    c.moveTo(184, 126);
    c.quadraticCurveTo(176, 113, 184, 103);
    c.quadraticCurveTo(192, 114, 184, 126);
    c.fill();
  }
  panels();
  lighterPreview(w.querySelector("[data-lighter-preview]")?.getContext("2d"));
  Object.values(ART).forEach((i) => i.addEventListener("load", () => w.querySelector("[data-p1]") && panels()));

  // ---------- 못 목록 ----------
  // 단계별 배치 (시작할 때 정함)
  let STAGE = STAGES[0];
  let stageNo = 1;
  let BEAT = 0.5;
  let pickedSong = null;
  // 노래: <audio>의 currentTime은 휴대폰에서 덜컥거리며 갱신돼 박자가 어긋남 → 통째로 풀어서(AudioBuffer) Web Audio 시계로 재생.
  // 노래 속 시각 = ac.currentTime - songStart (1~4단계와 같은 시계라 '박자 맞추기' 보정값도 그대로 맞음)
  let songSrc = null;
  let songStart = Infinity;
  let songGainNode = null;
  const songBufs = new Map(); // 주소 → 풀어 둔 노래 (다시 할 때 바로)
  const songT = (ev) => ac.currentTime - songStart + (ev ? ((ev.timeStamp || performance.now()) - performance.now()) / 1000 : 0);
  async function songBuffer(url) {
    if (!songBufs.has(url)) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`노래를 못 불러왔어요 (${res.status})`);
      songBufs.set(url, await ac.decodeAudioData(await res.arrayBuffer()));
    }
    return songBufs.get(url);
  }
  let flameNoise = null;
  let flameNoiseGain = null;
  let songRestoreTimer = 0;
  let rounds = [];
  let BREAK_BAR = -1;
  let TOTAL_BEATS = 0;
  const nails = []; // 못 (5단계에서는 쪽지·하트)
  function build(k) {
    stageNo = k + 1;
    STAGE = STAGES[k];
    BEAT = 60 / STAGE.bpm;
    rounds = [];
    nails.length = 0;
    let bar = 2; // 0~1마디: 준비
    if (STAGE.lighter) {
      const beatsArr = (pickedSong?.notes?.normal || []).slice().sort((x, y) => x - y);
      lighterBeats = beatsArr;
      const duration = Math.min(60, Number(pickedSong?.dur) || 60);
      const step = beatsArr.length > 1 ? (beatsArr[beatsArr.length - 1] - beatsArr[0]) / (beatsArr.length - 1) : BEAT;
      const tb = (x) => { // 박 번호(소수 가능) → 노래 속 초
        const i = Math.floor(x);
        if (i < 0) return beatsArr[0] + x * step;
        if (i >= beatsArr.length - 1) return beatsArr[beatsArr.length - 1] + (x - beatsArr.length + 1) * step;
        return beatsArr[i] + (x - i) * (beatsArr[i + 1] - beatsArr[i]);
      };
      let pos = Math.max(0, beatsArr.findIndex((sec) => sec >= 4)); // 4초쯤 지나서 시작 (첫 박 전 여유)
      pos += 4; // 한 마디는 노래만 듣기
      let bi = 0;
      while (beatsArr.length > 8) {
        const bar = HOLD_BARS[HOLD_ORDER[bi % HOLD_ORDER.length]];
        if (tb(pos + 4) > duration - 1.5) break;
        for (const [hold, rest] of bar) {
          nails.push({ s: tb(pos), e: tb(pos + hold), len: hold, hit: tb(pos) / BEAT, kind: "paper", text: NAGS[nails.length % NAGS.length], state: null });
          pos += hold + rest;
        }
        bi++;
      }
      TOTAL_BEATS = (Math.min(duration, (nails.at(-1)?.e || duration) + 2)) / BEAT;
      return;
    }
    for (let j = 0; j < (STAGE.practice || 0); j++, bar += 2) rounds.push({ start: bar * 4, pat: P.a, practice: STAGE.practice - j });
    BREAK_BAR = STAGE.practice ? bar++ : -1;
    for (const key of STAGE.main) {
      rounds.push({ start: bar * 4, pat: P[key], cat: STAGE.cat && rounds.length % 2 === 1 });
      bar += 2;
    }
    TOTAL_BEATS = (bar + 1) * 4;
    rounds.forEach((r, ri) => r.pat.forEach((o, i) => nails.push({ ri, i, call: r.start + o, hit: r.start + 4 + o, off: o, state: null })));
  }

  // ---------- 소리 ----------
  const out = ac.createGain();
  out.gain.value = 0.8;
  out.connect(sound?.master || ac.destination); // 음소거 스위치를 거침
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
  noiseBuf.getChannelData(0).forEach((_, i, a) => (a[i] = Math.random() * 2 - 1));
  function tone(t, freq, len, type = "sine", vol = 0.3, to = null) {
    const o = ac.createOscillator();
    const v = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    v.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(v).connect(out);
    o.start(t);
    o.stop(t + len + 0.02);
  }
  function noise(t, len, vol, hp = 6000) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = hp;
    const v = ac.createGain();
    v.gain.setValueAtTime(vol, t);
    v.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(v).connect(out);
    s.start(t);
    s.stop(t + len + 0.02);
  }
  const midi = (m) => 440 * 2 ** ((m - 69) / 12);
  const SFX = {
    place: (t, i) => { tone(t, 1250 + i * 120, 0.05, "triangle", 0.4); noise(t, 0.02, 0.12, 3000); }, // 톡
    hit: (t) => { tone(t, 170, 0.12, "sine", 0.75, 55); noise(t, 0.06, 0.45, 2000); }, // 쾅
    tap: (t) => tone(t, 520, 0.04, "triangle", 0.12), // 빈 나무 탁
    miss: (t) => tone(t, 300, 0.15, "square", 0.06, 220),
    count: (t, hi) => tone(t, hi ? 1320 : 990, 0.05, "sine", 0.25),
    flick: (t) => { noise(t, 0.05, 0.16, 3500); tone(t, 2400, 0.03, "square", 0.025); },
    extinguish: (t) => { noise(t, 0.07, 0.07, 1800); tone(t, 1200, 0.07, "sine", 0.025, 420); },
    burn: (t) => { noise(t + 0.02, 0.45, 0.16, 600); tone(t, 140, 0.3, "sine", 0.12, 90); },
    meow: (t) => { const o = ac.createOscillator(); const v = ac.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(520, t); o.frequency.linearRampToValueAtTime(880, t + 0.18); o.frequency.linearRampToValueAtTime(600, t + 0.5);
      const f = ac.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1400; f.Q.value = 3; v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(0.35, t + 0.05); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      o.connect(f).connect(v).connect(out); o.start(t); o.stop(t + 0.6); }, // 냥~
  };
  function music(beat, t) { // 한 박 분량의 반주
    const b = Math.floor(beat / 4);
    const inBar = beat % 4;
    if (b < 2) { // 준비: 두 번째 마디에 하나 둘 셋 넷
      if (b === 1) SFX.count(t, inBar === 0);
      return;
    }
    if (beat >= TOTAL_BEATS - 4) return;
    const ch = CHORDS[b % 4];
    if (inBar === 0 || inBar === 2) tone(t, 110, 0.15, "sine", 0.5, 45); // 쿵
    if (inBar === 1 || inBar === 3) noise(t, 0.1, 0.14, 1800); // 짝
    noise(t, 0.025, 0.05);
    noise(t + BEAT / 2, 0.025, 0.04); // 칙칙
    tone(t, midi(ch[0] - 12), BEAT * 0.9, "triangle", 0.16); // 베이스
    if (inBar === 1 || inBar === 3) ch.forEach((m) => tone(t + BEAT / 2, midi(m + 12), 0.1, "square", 0.02));
  }

  // ---------- 시작 (설명을 보고 '시작'을 누르면) ----------
  let T0 = Infinity;
  let sched = 0;
  const beatTime = (b) => (STAGE.lighter ? 0 : T0) + b * BEAT;
  const intro = w.querySelector("[data-intro]");
  let raf = 0;
  let over = false;
  let pick = 0;
  const songWrap = intro.querySelector("[data-song-wrap]");
  const songSelect = intro.querySelector("[data-song]");
  let gameSongs = [];
  async function loadGameSongs() {
    songWrap.hidden = false;
    if (gameSongs.length) return;
    songSelect.innerHTML = '<option value="">노래 불러오는 중…</option>';
    try {
      await shareTokenWithSW(true);
      gameSongs = (await rpc("game_songs") || []).filter((song) => song.audio && song.notes?.normal?.length && song.sub === "내 노래");
      const order = (sg) => { const k = ["Past", "해석"].indexOf(sg.title); return k < 0 ? 99 : k; };
      gameSongs.sort((a, b) => order(a) - order(b));
      songSelect.innerHTML = gameSongs.length ? gameSongs.map((song, i) => `<option value="${i}">${song.title} · ${song.bpm} BPM</option>`).join("") : '<option value="">노래가 아직 없어요 (추억 영상 → 내 노래 추가)</option>';
      pickedSong = gameSongs.find((song) => song.title === "Past") || gameSongs[0] || null;
      if (pickedSong) songSelect.value = String(gameSongs.indexOf(pickedSong));
    } catch {
      songSelect.innerHTML = '<option value="">노래를 불러오지 못했어요</option>';
    }
  }
  songSelect.addEventListener("change", () => { pickedSong = gameSongs[Number(songSelect.value)] || null; });
  intro.querySelectorAll("[data-stage]").forEach((btn) => btn.addEventListener("click", (e) => {
    e.stopPropagation();
    pick = Number(btn.dataset.stage);
    intro.querySelectorAll("[data-stage]").forEach((x) => x.classList.toggle("on", x === btn));
    const lighter = STAGES[pick].lighter;
    intro.querySelector("[data-stage-sub]").textContent = STAGES[pick].sub;
    intro.querySelector("[data-nail-panels]").hidden = lighter;
    intro.querySelector("[data-lighter-preview]").hidden = !lighter;
    intro.querySelector("[data-intro-title]").innerHTML = lighter
      ? "왼쪽에서 날아오는 사진을<br><b>노래 박자에 맞춰</b> 태워요."
      : "제가 못을 세우면,<br><b>같은 박자로</b> 망치를 쳐서 박아 주세요.";
    intro.querySelector("[data-intro-help]").textContent = lighter
      ? "사진 오른쪽 끝이 불꽃에 닿을 때 꾹 누르고, 왼쪽 끝이 지나갈 때 떼요. 넓은 사진은 길게, 좁은 사진은 짧게."
      : "‘톡 톡 톡’ 세우면 → 다음에 ‘쾅 쾅 쾅’. 못 사이 간격이 박자 간격이에요.";
    intro.classList.toggle("nl-lighter-intro", lighter);
    if (lighter) loadGameSongs();
    else songWrap.hidden = true;
  }));
  intro.querySelector("[data-go]").addEventListener("click", async (e) => {
    e.stopPropagation();
    if (STAGES[pick].lighter && !pickedSong) return;
    if (ac.state !== "running") ac.resume().catch(() => {}); // 누른 순간에 깨워야 휴대폰에서 소리가 남
    let buf = null;
    if (STAGES[pick].lighter) {
      const go = e.currentTarget;
      if (go.disabled) return;
      go.disabled = true;
      const label = go.textContent;
      go.textContent = "노래 불러오는 중…";
      try {
        buf = await songBuffer(fileUrl(pickedSong.audio));
      } catch (err) {
        go.textContent = label;
        go.disabled = false;
        alert(err.message || "노래를 못 불러왔어요");
        return;
      }
      if (over) return;
      STAGES[pick].bpm = Number(pickedSong.bpm) || STAGES[pick].bpm;
      if (!songGainNode) {
        songGainNode = ac.createGain();
        songGainNode.gain.value = 0.75;
        songGainNode.connect(out);
      }
    }
    build(pick);
    w.querySelector(".rg-hud span").textContent = STAGE.lighter ? `${pickedSong.title} · 라이터` : "못 박기";
    intro.remove();
    if (STAGE.lighter) {
      songSrc = ac.createBufferSource();
      songSrc.buffer = buf;
      songSrc.connect(songGainNode);
      songStart = ac.currentTime + 0.15;
      songSrc.start(songStart);
    }
    T0 = ac.currentTime + (STAGE.lighter ? 0 : 0.4);
    let schedBeat = 0;
    const calls = STAGE.lighter ? [] : [...nails].sort((a, b) => a.call - b.call);
    let ci = 0;
    sched = setInterval(() => {
      const until = ac.currentTime + 0.25;
      while (schedBeat < TOTAL_BEATS && beatTime(schedBeat) < until) {
        if (!STAGE.lighter) music(schedBeat, beatTime(schedBeat));
        schedBeat++;
      }
      while (ci < calls.length && beatTime(calls[ci].call) < until) {
        SFX.place(beatTime(calls[ci].call), calls[ci].i);
        ci++;
      }
    }, 25);
    raf = requestAnimationFrame(draw);
  });

  // ---------- 탭 ----------
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  const cnt = { perfect: 0, good: 0, ok: 0, miss: 0 };
  let swing = -1e9; // 망치 내리친 시각 (화면)
  const pops = [];
  const onTap = (ev) => {
    if (!Number.isFinite(T0) || ev.target.closest("[data-x],.rg-result,[data-intro]")) return;
    const t = STAGE.lighter ? songT(ev) - offset : ac.currentTime + ((ev.timeStamp || performance.now()) - performance.now()) / 1000 - offset;
    if (STAGE.lighter) {
      flameDown = true;
      clearTimeout(songRestoreTimer);
      songGainNode?.gain.setTargetAtTime(0.55, ac.currentTime, 0.08);
      SFX.flick(ac.currentTime);
      startFlame(ac.currentTime);
      let near = null;
      for (const n of nails) {
        if (n.state) continue;
        if (n.s - t > HOLD_WIN) break;
        if (Math.abs(t - n.s) <= HOLD_WIN && (!near || Math.abs(t - n.s) < Math.abs(t - near.s))) near = n;
      }
      if (near) {
        const d = Math.abs(t - near.s);
        near.sj = d <= WIN.perfect ? "perfect" : d <= WIN.good ? "good" : "ok";
        near.state = "hold";
        near.pressAt = Math.max(t, near.s);
        holdNote = near;
      }
      return;
    }
    swing = performance.now();
    let best = null;
    for (const n of nails) {
      if (n.state) continue;
      const d = t - beatTime(n.hit);
      if (d < -WIN.ok) break; // nails는 hit 순서
      if (Math.abs(d) <= WIN.ok && (!best || Math.abs(d) < Math.abs(t - beatTime(best.hit)))) best = n;
    }
    if (!best) {
      SFX.tap(ac.currentTime);
      return;
    }
    if (best.kind === "heart") { // 우리 사진을 태움!
      best.state = "burnt";
      best.burnAt = performance.now();
      SFX.flick(ac.currentTime);
      SFX.miss(ac.currentTime);
      combo = 0;
      score = Math.max(0, score - 50);
      pops.push({ text: "앗, 우리 사진!", at: performance.now(), miss: true });
      return;
    }
    const d = Math.abs(t - beatTime(best.hit));
    best.state = d <= WIN.perfect ? "perfect" : d <= WIN.good ? "good" : "ok";
    best.late = t > beatTime(best.hit);
    SFX.hit(ac.currentTime);
    cnt[best.state]++;
    combo++;
    maxCombo = Math.max(maxCombo, combo);
    score += PTS[best.state] + Math.min(combo, 30) * 2;
    pops.push({ text: { perfect: "완벽!", good: "좋아", ok: "아슬" }[best.state], at: performance.now() });
    navigator.vibrate?.(best.state === "perfect" ? 15 : 8);
  };
  let flameDown = false;
  let holdNote = null; // 지금 태우는 중인 사진
  let lighterBeats = []; // 노래 박자 (전구 반짝)
  let burstAt = 0; // 성공했을 때 불꽃이 확 커지는 연출
  let lastLighterFrame = 0;
  function startFlame(t) {
    if (flameNoise) return;
    flameNoise = ac.createBufferSource();
    flameNoise.buffer = noiseBuf;
    flameNoise.loop = true;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 2600;
    filter.Q.value = 0.7;
    flameNoiseGain = ac.createGain();
    flameNoiseGain.gain.setValueAtTime(0.0001, t);
    flameNoiseGain.gain.linearRampToValueAtTime(0.075, t + 0.06);
    flameNoise.connect(filter).connect(flameNoiseGain).connect(out);
    flameNoise.start(t);
  }
  function stopFlame(t) {
    if (!flameNoise) return;
    const source = flameNoise;
    flameNoiseGain.gain.cancelScheduledValues(t);
    flameNoiseGain.gain.setTargetAtTime(0.0001, t, 0.025);
    source.stop(t + 0.12);
    flameNoise = null;
    flameNoiseGain = null;
  }
  function drawLighterRoom(W, H, now) {
    if (ready(ART.room)) { // gpt-image로 그린 노을빛 방
      const s0 = Math.max(W / 768, H / 1152);
      g.drawImage(ART.room, (W - 768 * s0) / 2, (H - 1152 * s0) / 2, 768 * s0, 1152 * s0);
      g.fillStyle = "rgba(255,240,245,.12)";
      g.fillRect(0, 0, W, H);
      return;
    }
    const wall = g.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, "#f5e3ef");
    wall.addColorStop(0.58, "#f3e4df");
    wall.addColorStop(1, "#e8cfc3");
    g.fillStyle = wall;
    g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W * 0.38, H * 0.24, 4, W * 0.38, H * 0.24, W * 0.68);
    glow.addColorStop(0, "rgba(255,250,231,.54)");
    glow.addColorStop(1, "rgba(255,250,231,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H * 0.62);

    const wx = W * 0.07;
    const wy = H * 0.075;
    const ww = W * 0.24;
    const wh = H * 0.17;
    g.fillStyle = "rgba(255,255,255,.28)";
    g.beginPath();
    g.roundRect(wx - 5, wy - 5, ww + 10, wh + 10, 9);
    g.fill();
    const glass = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
    glass.addColorStop(0, "#d8e7df");
    glass.addColorStop(1, "#f6e9d6");
    g.fillStyle = glass;
    g.beginPath();
    g.roundRect(wx, wy, ww, wh, 6);
    g.fill();
    g.strokeStyle = "rgba(135,111,118,.28)";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(wx + ww * 0.52, wy + 2);
    g.lineTo(wx + ww * 0.52, wy + wh - 2);
    g.moveTo(wx + 2, wy + wh * 0.58);
    g.lineTo(wx + ww - 2, wy + wh * 0.58);
    g.stroke();
    g.fillStyle = "rgba(220,169,184,.24)";
    g.beginPath();
    g.moveTo(wx - 8, wy - 4);
    g.quadraticCurveTo(wx + ww * 0.12, wy + wh * 0.15, wx + ww * 0.12, wy + wh + 12);
    g.lineTo(wx - 8, wy + wh + 12);
    g.fill();

    const shelfY = H * 0.63;
    g.fillStyle = "rgba(127,91,100,.13)";
    g.fillRect(0, shelfY, W, 5);
    g.fillStyle = "rgba(255,249,239,.23)";
    g.fillRect(0, shelfY + 5, W, H * 0.12);
    g.fillStyle = "rgba(113,82,80,.12)";
    g.fillRect(0, H * 0.75, W, 3);
    g.fillStyle = "rgba(255,248,236,.32)";
    g.fillRect(0, H * 0.755, W, H * 0.245);

    const cx = W * 0.88;
    const cy = H * 0.46;
    g.fillStyle = "rgba(121,92,103,.16)";
    g.beginPath();
    g.arc(cx, cy, Math.min(W, H) * 0.045, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(255,250,241,.76)";
    g.beginPath();
    g.arc(cx, cy, Math.min(W, H) * 0.039, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(105,83,93,.48)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx, cy - Math.min(W, H) * 0.021);
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.min(W, H) * 0.019, cy + 4);
    g.stroke();
    const px = W * 0.09;
    const py = shelfY - 8;
    g.fillStyle = "rgba(183,133,123,.34)";
    g.beginPath();
    g.roundRect(px - 13, py - 2, 26, 22, 5);
    g.fill();
    g.strokeStyle = "rgba(98,126,104,.46)";
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const sway = Math.sin(now / 1800 + i) * 2;
      g.beginPath();
      g.moveTo(px, py);
      g.quadraticCurveTo(px + (i - 1.5) * 9 + sway, py - 25, px + (i - 1.5) * 12 + sway, py - 31 - (i % 2) * 5);
      g.stroke();
    }
  }
  function releaseLighter(ev) {
    if (!flameDown) return;
    flameDown = false;
    const t = songT(ev) - offset;
    songGainNode?.gain.setTargetAtTime(0.55, ac.currentTime, 0.08);
    stopFlame(ac.currentTime);
    SFX.extinguish(ac.currentTime);
    clearTimeout(songRestoreTimer);
    songRestoreTimer = setTimeout(() => songGainNode?.gain.setTargetAtTime(0.75, ac.currentTime, 0.28), 650);
    swing = performance.now();
    const n = holdNote;
    holdNote = null;
    if (!n) return;
    settleHold(n, t, false);
  }
  /** 누르고 있던 쪽지 마무리: 뗀 시각이 쪽지 끝(박)과 얼마나 맞는지 */
  function settleHold(n, t, auto) {
    const d = t - n.e;
    let rj = null;
    if (Math.abs(d) <= HOLD_WIN) rj = Math.abs(d) <= WIN.perfect ? "perfect" : Math.abs(d) <= WIN.good ? "good" : "ok";
    else if (d > HOLD_WIN) rj = "ok"; // 너무 오래 누름 → 다 타긴 함
    const done = Math.min(1, Math.max(0, (Math.min(t, n.e) - n.pressAt) / Math.max(0.05, n.e - n.s)));
    n.releaseAt = Math.min(t, n.e);
    n.burnAt = performance.now();
    const rank = { perfect: 3, good: 2, ok: 1 };
    if (!rj && done < 0.6) { // 너무 일찍 뗌 → 반 넘게 남음
      n.state = "miss";
      cnt.miss++;
      combo = 0;
      pops.push({ text: "MISS · 덜 탔어요", at: performance.now(), miss: true });
      return;
    }
    const fin = rj ? (rank[rj] < rank[n.sj] ? rj : n.sj) : "ok";
    n.state = fin;
    cnt[fin]++;
    combo++;
    maxCombo = Math.max(maxCombo, combo);
    score += PTS[n.sj] + (rj ? PTS[rj] : 10) + Math.min(combo, 30) * 2;
    pops.push({ text: { perfect: "PERFECT", good: "GOOD", ok: "OK" }[fin], at: performance.now(), grade: fin });
    burstAt = performance.now();
    if (auto) pops.push({ text: "조금 길게", at: performance.now() + 120, miss: true });
  }
  w.addEventListener("pointerdown", onTap);
  window.addEventListener("pointerup", releaseLighter);
  window.addEventListener("pointercancel", releaseLighter);

  // ---------- 그리기 ----------
  let hamX = null;
  const ease = (x) => x * x * (3 - 2 * x);
  function say(text, W, y) { // 위쪽 말풍선 상자
    g.font = "600 15px system-ui, sans-serif";
    const lines = text.split("\n");
    const wd = Math.min(W - 40, Math.max(...lines.map((l) => g.measureText(l).width)) + 36);
    const x = (W - wd) / 2;
    g.fillStyle = "rgba(246,245,236,.95)";
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(x, y, wd, 22 + lines.length * 22, 8);
    g.fill();
    g.stroke();
    g.fillStyle = INK;
    g.textAlign = "center";
    lines.forEach((l, k) => g.fillText(l, W / 2, y + 27 + k * 22));
  }
  function draw(now) {
    if (over) return;
    const t = STAGE.lighter ? songT() - offset : ac.currentTime - offset;
    for (const n of nails) { // 지나간 못 = 놓침
      const missWindow = STAGE.lighter ? HOLD_WIN : WIN.ok;
      if (!n.state && t - beatTime(n.hit) > missWindow) {
        if (n.kind === "heart") {
          n.state = STAGE.lighter && n.burn > 0 ? "burnt" : "safe";
          if (n.state === "burnt") {
            n.burnAt = now;
            combo = 0;
            score = Math.max(0, score - 50);
          }
          continue;
        }
        n.state = "miss";
        n.burnAt = now;
        cnt.miss++;
        combo = 0;
        if (STAGE.lighter) pops.push({ text: "MISS", at: now, miss: true });
        if (!STAGE.lighter) {
          SFX.miss(ac.currentTime);
          pops.push({ text: "놓침", at: now, miss: true });
        }
      }
    }
    const W = innerWidth;
    const H = innerHeight;
    const beats = STAGE.lighter ? t / BEAT : (t - T0) / BEAT;
    if (STAGE.lighter) return drawLighter(now, t, beats, W, H);
    const groundY = H * 0.66;
    const bw = Math.min(W * 0.8, 400);
    const bh = Math.min(64, bw * 0.16);
    const topY = groundY - bh;
    const bx0 = (W - bw) / 2;
    const S = bw / 400;
    const nh = bh * 0.95;
    const xOf = (bx, off) => bx + bw * (0.13 + off * 0.215); // 박 간격 = 못 간격
    g.clearRect(0, 0, W, H);
    g.fillStyle = BG;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.beginPath(); // 바닥 선
    g.moveTo(0, groundY + 1);
    g.lineTo(W, groundY + 1);
    g.stroke();

    // 라운드마다 나무토막: 오른쪽에서 들어와 8박 동안 머물고 왼쪽으로
    const slide = (p) => (p < 0 ? ease(Math.min(1, -p / 0.5)) * W : p > 8 ? -ease(Math.min(1, (p - 8) / 0.5)) * W : 0);
    let curR = null;
    const handsAt = [];
    rounds.forEach((r, ri) => {
      const p = beats - r.start;
      if (p < -0.5 || p > 8.5) return;
      const bx = bx0 + slide(p);
      if (p >= 0 && p < 8) curR = { r, ri, bx };
      // 앞쪽 기둥 두 개 (토막과 같이 움직임)
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.beginPath();
      for (const x of [bx - W * 0.12, bx + bw + W * 0.1]) {
        g.moveTo(x, 0);
        g.lineTo(x, groundY);
        g.moveTo(x + 10, 0);
        g.lineTo(x + 10, groundY);
      }
      g.stroke();
      blockShape(g, bx, topY, bw, bh);
      nails.filter((n) => n.ri === ri).forEach((n) => {
        const dh = beats - n.call; // 손: 세우기 직전 내려와서 바로 올라감
        if (dh > -0.4 && dh < 0.35 && !r.cat) handsAt.push([xOf(bx, n.off), dh]); // 고양이 판: 손 위치로 리듬이 보이지 않게 숨김
        if (beats < n.call - 0.02) return;
        let sink = 0;
        let bend = 0;
        if (n.state === "perfect") sink = 1;
        else if (n.state === "good") sink = 0.75;
        else if (n.state === "ok") {
          sink = 0.5;
          bend = n.late ? -0.35 : 0.35;
        } else if (n.state === "miss") bend = 0.3;
        const appear = Math.min(1, (beats - n.call) / 0.12);
        nailShape(g, xOf(bx, n.off), topY + (1 - appear) * 6, nh, sink, bend);
      });
    });
    // 망치: 대답 마디에만, 다음에 칠 못 위에 들고 있다가 탭하면 쾅
    const inAnswer = curR && beats - curR.r.start >= 3.4 && beats - curR.r.start < 8.3;
    if (curR) {
      const next = nails.find((n) => n.ri === curR.ri && !n.state && n.hit >= beats - 0.5) || nails.filter((n) => n.ri === curR.ri).pop();
      const tx = curR.r.cat ? curR.bx + bw / 2 : xOf(curR.bx, next ? next.off : 1.5); // 고양이 판: 망치가 다음 못 자리로 따라가지 않음 (간격 = 리듬이 새지 않게)
      hamX = hamX == null ? tx : hamX + (tx - hamX) * 0.3;
      const sw = Math.max(0, 1 - (now - swing) / 140);
      const show = inAnswer ? Math.min(1, (beats - curR.r.start - 3.4) / 0.5) : 0;
      if (show > 0) {
        const lift = (1 - sw) * H * 0.16 + (1 - show) * H * 0.5;
        hammer(g, hamX, topY - nh * (next?.state ? 0 : 1) - 5 - lift, S * 0.85, (1 - sw) * -0.12);
        if (sw > 0.55) {
          g.strokeStyle = `rgba(38,38,38,${(sw - 0.55) * 2})`;
          g.lineWidth = 2;
          for (const k of [-1, 1]) for (const a of [0.2, 0.6]) {
            g.beginPath();
            g.moveTo(hamX + k * 22, topY - 4 - a * 10);
            g.lineTo(hamX + k * (34 + a * 8), topY - 8 - a * 18);
            g.stroke();
          }
        }
      }
    } else hamX = null;
    handsAt.forEach(([x, d]) => {
      const reach = ease(1 - Math.min(1, Math.abs(d) / (d < 0 ? 0.4 : 0.35)));
      const hx = x + (1 - reach) * 30 * S;
      const hy = topY - nh - 6 - (1 - reach) * H * 0.3;
      if (d < -0.02) nailShape(g, hx, hy + nh + 6, nh, 0, 0); // 아직 손에 든 못
      hand(g, hx, hy, S * 0.8);
    });

    // 4단계: 고양이가 손이 못을 세우기 전에 먼저 올라와 문제 마디를 통째로 가림 → '톡' 소리만 듣고 외워서 쳐야 함.
    // 대답 마디까지 가린 채로 있다가(보이면 못 간격으로 리듬이 들통남) 다 치고 나서 내려감
    if (STAGE.cat) {
      for (const r of rounds) {
        if (!r.cat) continue;
        const p = beats - r.start;
        if (p < -0.45 || p > 8) continue; // 앞뒤 판의 못은 가리지 않게 (앞 판 마지막 못 ≤ -0.5박, 다음 판 첫 못 = 8박)
        if (!r.meowed) {
          r.meowed = true;
          SFX.meow(ac.currentTime + 0.05);
        }
        const up = ease(Math.max(0, Math.min(1, (p + 0.45) / 0.4, (8 - p) / 0.4)));
        const ch = H - (topY - nh - 50); // 화면 아래에서 고개를 내밀어 상자를 가릴 만큼
        const cw = ch * (558 / 381);
        const sway = Math.sin(now / 260) * 6;
        if (ready(ART.cat)) g.drawImage(ART.cat, (W - cw) / 2 + sway, H - up * ch, cw, ch);
      }
    }
    // 글: 연습 횟수 · 안내
    const bars = Math.floor(beats / 4);
    g.textAlign = "left";
    if (curR?.r.practice) {
      g.fillStyle = INK;
      g.font = "900 26px system-ui, sans-serif";
      g.fillText(`앞으로 ${curR.r.practice}번!`, 18, H * 0.14);
    }
    if (beats < 8) say(beats < 4 ? `${stageNo}단계 · ${STAGE.name}\n${STAGE.cat ? "고양이가 와도 소리를 믿어요" : "같은 박자로 박아 주세요"}` : "하나, 둘, 셋, 넷!", W, H * 0.2);
    if (bars === BREAK_BAR) say("훌륭합니다!\n이제 리듬이 바뀌어요. 잘 듣고 따라 해 보세요", W, H * 0.2);
    // 판정 · 콤보
    while (pops.length && now - pops[0].at > 600) pops.shift();
    g.textAlign = "center";
    pops.forEach((p) => {
      const a = 1 - (now - p.at) / 600;
      g.globalAlpha = a;
      g.fillStyle = p.miss ? "#9a9a8e" : INK;
      g.font = "800 22px system-ui, sans-serif";
      g.fillText(p.text, W / 2, groundY + 56 + (1 - a) * 10);
      g.globalAlpha = 1;
    });
    if (combo >= 3) {
      g.fillStyle = INK;
      g.font = "800 14px system-ui, sans-serif";
      g.fillText(`${combo} 콤보`, W / 2, groundY + 84);
    }
    w.querySelector("[data-s]").textContent = score.toLocaleString();
    if (beats > TOTAL_BEATS + 0.5) return finish();
    raf = requestAnimationFrame(draw);
  }

  /** 폴라로이드 사진 (안쪽 풍경은 번호마다 다른 노을·바다·꽃·밤하늘). 실패하면 바랜 색 */
  const SCENES = [["#ffb88c", "#ff8fa3", "#7a6d9a"], ["#9fd3ff", "#d8f1ff", "#5f9ea0"], ["#ffd59e", "#ffa8a8", "#9b7aa8"], ["#2c3e6b", "#7b6fb0", "#1d2747"], ["#c9f0c4", "#fff1b8", "#78a96b"], ["#ffc4d6", "#ffe3ec", "#c98aa6"]];
  function drawPhoto(x, y, wd, ht, i, faded) {
    const [a, b, c] = SCENES[i % SCENES.length];
    g.shadowColor = "rgba(70,40,60,.22)";
    g.shadowBlur = 8;
    g.shadowOffsetY = 3;
    g.fillStyle = faded ? "#e7e1e0" : "#fffdf8";
    g.beginPath();
    g.roundRect(x, y, wd, ht, 3);
    g.fill();
    g.shadowColor = "transparent";
    g.shadowBlur = 0;
    g.shadowOffsetY = 0;
    const m = Math.min(6, wd * 0.12);
    const ix = x + m;
    const iy = y + m;
    const iw = wd - m * 2;
    const ih = ht - m - Math.min(16, ht * 0.2);
    const sky = g.createLinearGradient(0, iy, 0, iy + ih);
    sky.addColorStop(0, faded ? "#c9c3c6" : a);
    sky.addColorStop(1, faded ? "#ddd7d8" : b);
    g.fillStyle = sky;
    g.fillRect(ix, iy, iw, ih);
    g.fillStyle = faded ? "rgba(255,255,255,.4)" : "rgba(255,250,230,.85)"; // 해·달
    g.beginPath();
    g.arc(ix + iw * 0.7, iy + ih * 0.35, Math.min(iw, ih) * 0.12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = faded ? "#b8b0b3" : c; // 언덕·바다
    g.beginPath();
    g.moveTo(ix, iy + ih);
    for (let k = 0; k <= 8; k++) g.lineTo(ix + (iw * k) / 8, iy + ih * (0.68 + Math.sin(k * 1.7 + i) * 0.08));
    g.lineTo(ix + iw, iy + ih);
    g.closePath();
    g.fill();
  }
  /** 5단계 장면: 줄에 매달린 사진이 왼쪽에서 날아오고, 라이터를 든 손이 박자에 맞춰 태움 */
  const ashes = [];
  function drawLighter(now, t, beats, W, H) {
    const { paperH: ph, speed: v } = lighterMetrics(W);
    const y0 = H * 0.37; // 줄을 조금 내려 손이 화면을 덜 차지하게
    const fx = W * 0.6;
    const flameY = y0 + ph + 30;
    drawLighterRoom(W, H, now);
    g.strokeStyle = "rgba(100,76,81,.56)";
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(0, y0);
    g.quadraticCurveTo(W / 2, y0 + 16, W, y0);
    g.stroke();
    const sag = (x) => y0 + 16 * (1 - ((x - W / 2) / (W / 2)) ** 2) * 0.5;
    const flameGlow = g.createRadialGradient(fx, flameY - 10, 2, fx, flameY - 10, 100);
    flameGlow.addColorStop(0, flameDown ? "rgba(255,177,101,.14)" : "rgba(255,215,171,.07)");
    flameGlow.addColorStop(1, "rgba(255,215,171,0)");
    g.fillStyle = flameGlow;
    g.fillRect(fx - 100, flameY - 110, 200, 180);
    const frameDt = lastLighterFrame ? Math.min(0.05, (now - lastLighterFrame) / 1000) : 0;
    lastLighterFrame = now;
    // 너무 오래 누르고 있으면 그 쪽지는 끝난 걸로
    if (holdNote && t - holdNote.e > HOLD_WIN) {
      const n = holdNote;
      holdNote = null;
      settleHold(n, t, true);
    }
    // 박자마다 위쪽 전구가 반짝 (노래 박자를 눈으로도)
    if (lighterBeats.length) {
      let bi = 0;
      while (bi < lighterBeats.length - 1 && lighterBeats[bi + 1] <= t) bi++;
      const ph0 = lighterBeats[bi] <= t ? Math.min(1, (t - lighterBeats[bi]) / 0.35) : 1;
      const glowA = (1 - ph0) ** 2 * 0.28;
      if (glowA > 0.01) {
        const gl = g.createLinearGradient(0, 0, 0, H * 0.18);
        gl.addColorStop(0, `rgba(255,236,190,${glowA})`);
        gl.addColorStop(1, "rgba(255,236,190,0)");
        g.fillStyle = gl;
        g.fillRect(0, 0, W, H * 0.18);
      }
    }
    // 사진: 왼쪽에서 날아와 오른쪽으로. 오른쪽 끝이 불꽃에 닿을 때 누르고, 왼쪽 끝이 지나갈 때 뗌
    for (const n of nails) {
      const wd = Math.max(30, (n.e - n.s) * v);
      const xr = fx + (t - n.s) * v;
      const xl = xr - wd;
      if (xr < -20 || xl > W + 20) continue;
      // 남은 부분 = 불꽃을 아직 안 지난 왼쪽 (누르고 있던 동안 지난 오른쪽은 탐)
      let to = xr;
      if (n.state === "hold") to = Math.min(xr, fx);
      else if (n.releaseAt != null && n.state !== "miss") to = Math.min(xr, fx + (t - n.releaseAt) * v);
      else if (n.releaseAt != null) to = Math.min(xr, fx + (t - n.releaseAt) * v);
      let alpha = 1;
      if (n.burnAt && n.state !== "miss") alpha = Math.max(0, 1 - (now - n.burnAt) / 380);
      const top = sag(xl + wd / 2) + 8;
      g.fillStyle = "#c9a184"; // 나무 집게
      for (const cx of wd > 70 ? [xl + 12, xr - 12] : [xl + wd / 2]) {
        g.beginPath();
        g.roundRect(cx - 4, top - 11, 8, 14, 3);
        g.fill();
      }
      if (to - xl < 1 || alpha <= 0) continue;
      g.save();
      g.globalAlpha = alpha;
      g.beginPath();
      g.rect(xl - 2, top - 4, to - xl + 2, ph + 10);
      g.clip();
      drawPhoto(xl, top, wd, ph, nails.indexOf(n), n.state === "miss");
      g.restore();
      if (n.state === "miss" && xl < W) { // 실패: 빨간 X
        g.strokeStyle = "rgba(220,60,70,.85)";
        g.lineWidth = 3;
        const cx = xl + wd / 2;
        const cy = top + ph / 2;
        g.beginPath();
        g.moveTo(cx - 9, cy - 9);
        g.lineTo(cx + 9, cy + 9);
        g.moveTo(cx + 9, cy - 9);
        g.lineTo(cx - 9, cy + 9);
        g.stroke();
      }
      // 타는 가장자리 (불꽃 바로 위)
      if (n.state === "hold" && flameDown && to >= fx - 2) {
        for (let k = 0; k < 5; k++) {
          const yy = top + ph - k * (ph / 5) - 6;
          const fh = 10 + Math.sin(now / 90 + k * 2) * 4;
          g.fillStyle = k % 2 ? "#ffc36f" : "#ff7a45";
          g.beginPath();
          g.moveTo(to, yy + 7);
          g.quadraticCurveTo(to - fh, yy, to, yy - 7);
          g.fill();
        }
        if (Math.random() < 0.6) ashes.push({ x: to, y: top + Math.random() * ph, vy: 16 + Math.random() * 26, vx: 10 + Math.random() * 25, age: 0 });
      }
    }
    // 재
    for (let k = ashes.length - 1; k >= 0; k--) {
      const A = ashes[k];
      const dt = frameDt || 1 / 60;
      A.age += dt;
      A.x += A.vx * dt;
      A.y += A.vy * dt;
      if (A.age > 1.2) {
        ashes.splice(k, 1);
        continue;
      }
      g.fillStyle = `rgba(60,50,50,${0.6 * (1 - A.age / 1.2)})`;
      g.fillRect(A.x, A.y, 3, 2);
    }
    // 라이터 든 손 (그림 373×694, 라이터 굴뚝 위 = (155,35)) — 소매가 화면 아래 끝까지 닿게
    const sw = flameDown ? 1 : 0;
    if (ready(ART.lighter2)) {
      const k = Math.max((H - flameY + 24) / (694 - 35), (W * 0.42) / 373);
      g.drawImage(ART.lighter2, fx - 155 * k, flameY - 35 * k + (1 - sw) * 4, 373 * k, 694 * k);
    } else if (ready(ART.lighter)) {
      const k = (H * 0.27) / 580;
      g.drawImage(ART.lighter, 0, 0, 325, 580, fx - 135 * k, flameY - 58 * k, 325 * k, 580 * k);
    }
    if (sw > 0) {
      const fh = 40 + Math.sin(now / 80) * 4 + Math.sin(now / 37) * 2;
      const halo = g.createRadialGradient(fx, flameY - fh * 0.4, 2, fx, flameY - fh * 0.4, fh * 1.4);
      halo.addColorStop(0, "rgba(255,200,140,.35)");
      halo.addColorStop(1, "rgba(255,200,140,0)");
      g.fillStyle = halo;
      g.fillRect(fx - fh * 1.4, flameY - fh * 1.9, fh * 2.8, fh * 2.8);
      const fl = g.createLinearGradient(fx, flameY, fx, flameY - fh);
      fl.addColorStop(0, "rgba(255,150,70,.95)");
      fl.addColorStop(0.55, "rgba(255,214,140,.95)");
      fl.addColorStop(1, "rgba(255,246,214,0.2)");
      g.fillStyle = fl;
      g.beginPath();
      g.moveTo(fx - 10, flameY);
      g.quadraticCurveTo(fx - 15, flameY - fh * 0.55, fx + Math.sin(now / 60) * 2, flameY - fh);
      g.quadraticCurveTo(fx + 15, flameY - fh * 0.55, fx + 10, flameY);
      g.closePath();
      g.fill();
      g.fillStyle = "rgba(90,150,255,.75)"; // 파란 심지
      g.beginPath();
      g.moveTo(fx - 5, flameY);
      g.quadraticCurveTo(fx - 6, flameY - fh * 0.25, fx, flameY - fh * 0.38);
      g.quadraticCurveTo(fx + 6, flameY - fh * 0.25, fx + 5, flameY);
      g.closePath();
      g.fill();
    }
    // 성공하면 불꽃이 확 커지며 불티가 튐
    if (burstAt && now - burstAt < 350) {
      const u = (now - burstAt) / 350;
      const r = 20 + u * 60;
      const bg2 = g.createRadialGradient(fx, flameY - 30, 2, fx, flameY - 30, r);
      bg2.addColorStop(0, `rgba(255,230,170,${0.7 * (1 - u)})`);
      bg2.addColorStop(1, "rgba(255,160,90,0)");
      g.fillStyle = bg2;
      g.fillRect(fx - r, flameY - 30 - r, r * 2, r * 2);
    }
    // 판정: 성공(PERFECT·GOOD·OK)과 실패(MISS)를 크게, 색으로 구분
    while (pops.length && now - pops[0].at > 750) pops.shift();
    g.textAlign = "center";
    g.textBaseline = "middle";
    pops.forEach((q) => {
      const u = (now - q.at) / 750;
      if (u < 0) return;
      const sc = u < 0.15 ? 0.7 + u * 2 : 1;
      g.globalAlpha = 1 - Math.max(0, u - 0.55) / 0.45;
      g.font = `900 ${Math.round((q.miss ? 24 : 30) * sc)}px system-ui, sans-serif`;
      g.lineWidth = 5;
      g.strokeStyle = "rgba(255,255,255,.9)";
      g.fillStyle = q.miss ? "#e0475a" : q.grade === "perfect" ? "#ff8a3d" : q.grade === "good" ? "#5aa0e8" : "#8a8a8a";
      const yy = y0 - 46 - u * 20;
      g.strokeText(q.text, fx, yy);
      g.fillText(q.text, fx, yy);
      g.globalAlpha = 1;
    });
    if (combo >= 2) {
      g.font = "800 15px system-ui, sans-serif";
      g.lineWidth = 4;
      g.strokeStyle = "rgba(255,255,255,.85)";
      g.fillStyle = "#6b4a5a";
      g.strokeText(`${combo} COMBO`, fx, y0 - 14);
      g.fillText(`${combo} COMBO`, fx, y0 - 14);
    }
    w.querySelector("[data-s]").textContent = score.toLocaleString();
    if (beats > TOTAL_BEATS + 0.5) return finish();
    raf = requestAnimationFrame(draw);
  }

  function finish() {
    stop();
    const total = nails.filter((n) => n.kind !== "heart").length || 1;
    const acc = Math.round(((cnt.perfect + cnt.good * 0.7 + cnt.ok * 0.3) / total) * 1000) / 10;
    const rank = acc >= 90 ? "최고예요! 🔨✨" : acc >= 75 ? "좋아요!" : acc >= 60 ? "괜찮아요" : "다시 도전!";
    done({ score, acc, combo: maxCombo, song: STAGE.lighter ? (pickedSong?.title || `stage${stageNo}`) : `stage${stageNo}`, title: `${stageNo}단계 · ${STAGE.name}`, lines: [rank, `정확도 ${acc}% · 최대 콤보 ${maxCombo}`,
      `완벽 ${cnt.perfect} · 좋아 ${cnt.good} · 아슬 ${cnt.ok} · 놓침 ${cnt.miss}`] });
  }
  function stop() {
    over = true;
    clearInterval(sched);
    clearTimeout(songRestoreTimer);
    cancelAnimationFrame(raf);
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onTap);
    window.removeEventListener("pointerup", releaseLighter);
    window.removeEventListener("pointercancel", releaseLighter);
    stopFlame(ac.currentTime);
    try { songSrc?.stop(); } catch {}
    songSrc = null;
    songGainNode = null;
    out.gain.setTargetAtTime(0, ac.currentTime, 0.05); // 예약해 둔 소리 끄기
  }
  return stop;
}
