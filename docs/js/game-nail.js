/* 커플 게임 · 못 박기 (리듬 미니게임, 부르고 따라하기)
 * 한 마디 동안 손이 박자에 맞춰 못을 세우면(‘톡’), 다음 마디에 같은 리듬으로 탭해서 망치로 박는다(‘쾅’).
 * 못 사이 간격 = 박자 간격이라 눈으로도 리듬이 보임. 연습 3번 → "리듬이 바뀌어요" → 점점 어려운 리듬(엇박 포함).
 * 그림은 가는 검은 선 + 연한 종이색. 반주·효과음은 Web Audio로 직접 만들어 박자와 정확히 맞음.
 * 참고 메모: tools/game/REFERENCE_NOTES.md   ·   play(w, {done, audio, offset}) → 그만둘 때 부를 함수 */

const BPM = 120;
const BEAT = 60 / BPM;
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
};
const PRACTICE = 3; // 처음 연습 횟수
const MAIN = ["b", "a", "c", "a", "d", "b", "e", "c", "f", "d", "e", "f"];
const CHORDS = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]]; // C Am F G
const INK = "#262626";
const PAPER = "#f6f5ec";
const BG = "#e1e4d0";

// 마디 배치: 0~1 준비(하나 둘 셋 넷) · 연습 3라운드(2마디씩) · 쉬는 마디(리듬이 바뀌어요) · 본게임 · 끝 마디
const rounds = [];
let bar = 2;
for (let k = 0; k < PRACTICE; k++, bar += 2) rounds.push({ start: bar * 4, pat: P.a, practice: PRACTICE - k });
const BREAK_BAR = bar++;
for (const key of MAIN) {
  rounds.push({ start: bar * 4, pat: P[key] });
  bar += 2;
}
const TOTAL_BEATS = (bar + 1) * 4;

export function play(w, { done, audio: ac, offset = 0, sound }) {
  w.insertAdjacentHTML("beforeend", `<canvas class="nl-canvas"></canvas>
    <div class="rg-hud"><b data-s>0</b><span>못 박기</span></div>
    <div class="nl-intro" data-intro>
      <p class="nl-say">제가 못을 세우면,<br><b>같은 박자로</b> 망치를 쳐서 박아 주세요.</p>
      <div class="nl-panels"><canvas data-p1 width="300" height="190"></canvas><canvas data-p2 width="300" height="190"></canvas></div>
      <p class="nl-sub">‘톡 톡 톡’ 세우면 → 다음에 ‘쾅 쾅 쾅’. 못 사이 간격이 박자 간격이에요.</p>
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
  const ART = { hand: img("hand"), hammer: img("hammer") };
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
  panels();
  Object.values(ART).forEach((i) => i.addEventListener("load", () => w.querySelector("[data-p1]") && panels()));

  // ---------- 못 목록 ----------
  const nails = [];
  rounds.forEach((r, ri) => r.pat.forEach((o, i) => nails.push({ ri, i, call: r.start + o, hit: r.start + 4 + o, off: o, state: null })));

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
  const beatTime = (b) => T0 + b * BEAT;
  const intro = w.querySelector("[data-intro]");
  let raf = 0;
  let over = false;
  intro.querySelector("[data-go]").addEventListener("click", (e) => {
    e.stopPropagation();
    intro.remove();
    if (ac.state === "suspended") ac.resume();
    T0 = ac.currentTime + 0.4;
    let schedBeat = 0;
    const calls = [...nails].sort((a, b) => a.call - b.call);
    let ci = 0;
    sched = setInterval(() => {
      const until = ac.currentTime + 0.25;
      while (schedBeat < TOTAL_BEATS && beatTime(schedBeat) < until) {
        music(schedBeat, beatTime(schedBeat));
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
    const t = ac.currentTime + ((ev.timeStamp || performance.now()) - performance.now()) / 1000 - offset;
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
  w.addEventListener("pointerdown", onTap);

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
    const t = ac.currentTime - offset;
    for (const n of nails) { // 지나간 못 = 놓침
      if (!n.state && t - beatTime(n.hit) > WIN.ok) {
        n.state = "miss";
        cnt.miss++;
        combo = 0;
        SFX.miss(ac.currentTime);
        pops.push({ text: "놓침", at: now, miss: true });
      }
    }
    const W = innerWidth;
    const H = innerHeight;
    const beats = (t - T0) / BEAT;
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
        if (dh > -0.4 && dh < 0.35) handsAt.push([xOf(bx, n.off), dh]);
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
      const tx = xOf(curR.bx, next ? next.off : 1.5);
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

    // 글: 연습 횟수 · 안내
    const bars = Math.floor(beats / 4);
    g.textAlign = "left";
    if (curR?.r.practice) {
      g.fillStyle = INK;
      g.font = "900 26px system-ui, sans-serif";
      g.fillText(`앞으로 ${curR.r.practice}번!`, 18, H * 0.14);
    }
    if (beats < 8) say(beats < 4 ? "제가 못을 세우면,\n같은 박자로 박아 주세요" : "하나, 둘, 셋, 넷!", W, H * 0.2);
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

  function finish() {
    stop();
    const acc = Math.round(((cnt.perfect + cnt.good * 0.7 + cnt.ok * 0.3) / nails.length) * 1000) / 10;
    const rank = acc >= 90 ? "최고예요! 🔨✨" : acc >= 75 ? "좋아요!" : acc >= 60 ? "괜찮아요" : "다시 도전!";
    done({ score, acc, combo: maxCombo, lines: [rank, `정확도 ${acc}% · 최대 콤보 ${maxCombo}`,
      `완벽 ${cnt.perfect} · 좋아 ${cnt.good} · 아슬 ${cnt.ok} · 놓침 ${cnt.miss}`] });
  }
  function stop() {
    over = true;
    clearInterval(sched);
    cancelAnimationFrame(raf);
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onTap);
    out.gain.setTargetAtTime(0, ac.currentTime, 0.05); // 예약해 둔 소리 끄기
  }
  return stop;
}
