/* 커플 게임 · 못 박기 (리듬 미니게임): 판자가 흘러가고, ‘톡’ 소리와 함께 못이 놓이면 정해진 박자에 탭해 ‘쾅!’
 *  - 보통 못: ‘톡’ → 한 박 뒤에 쾅
 *  - 작은 못 두 개: ‘톡톡’(반 박 간격) → 한 박 뒤에 쾅쾅
 *  - 큰 못: 낮은 ‘통’ → 두 박 뒤에 쾅
 * 배경 음악·효과음은 Web Audio로 직접 만들어 박자와 정확히 맞음. 박자 보정값(rhythmOffset) 사용.
 * play(w, {done, audio, offset}) → 그만둘 때 부를 함수 */

const BPM = 108;
const BEAT = 60 / BPM;
const WIN = { perfect: 0.05, good: 0.1, ok: 0.15 };
const PTS = { perfect: 100, good: 60, ok: 30 };
// 한 마디(4박) 안에서 못을 놓는 모양: [놓는 박, 종류]
const PAT = {
  rest: [],
  p1: [[0, "n"], [2, "n"]],
  p2: [[0, "n"], [2, "q"]],
  p3: [[0, "b"], [2, "n"]],
  p4: [[0, "q"], [2, "q"]],
  p5: [[0, "n"], [1, "n"], [2, "n"]],
  p6: [[0, "b"], [2, "q"]],
};
const SONG = ["rest", "rest", // 하나 둘 셋 넷 (준비)
  "p1", "p1", "p1", "p2", "p1", "p2", "p1", "p3",
  "p3", "p2", "p1", "p4", "p5", "p4", "p3", "p5",
  "p4", "p6", "p5", "p2", "p6", "p4", "p5", "p1", "rest"];
const CHORDS = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]]; // C Am F G

export function play(w, { done, audio: ac, offset = 0 }) {
  w.insertAdjacentHTML("beforeend", `<canvas class="nl-canvas"></canvas>
    <div class="rg-hud"><b data-s>0</b><span>못 박기</span></div>
    <div class="nl-msg" data-msg>‘톡’ 소리가 나면 <b>한 박 뒤</b>에 탭!<br><small>‘톡톡’은 두 번 · 낮은 ‘통’은 두 박 뒤</small></div>`);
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

  // ---------- 악보 → 못 목록 ----------
  const nails = [];
  SONG.forEach((p, bar) => PAT[p].forEach(([b, kind]) => {
    const at = bar * 4 + b;
    if (kind === "n") nails.push({ place: at, hit: at + 1, kind });
    if (kind === "q") nails.push({ place: at, hit: at + 1, kind, cue: 0 }, { place: at + 0.5, hit: at + 1.5, kind, cue: 1 });
    if (kind === "b") nails.push({ place: at, hit: at + 2, kind });
  }));
  nails.forEach((n) => (n.state = null));
  const totalBeats = SONG.length * 4;

  // ---------- 소리 ----------
  const out = ac.createGain();
  out.gain.value = 0.8;
  out.connect(ac.destination);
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
    n: (t) => tone(t, 1500, 0.06, "triangle", 0.35),        // 톡
    q: (t) => tone(t, 1900, 0.05, "triangle", 0.3),          // 톡톡
    b: (t) => tone(t, 420, 0.18, "triangle", 0.45, 300),     // 통
    hit: (t) => { tone(t, 180, 0.12, "sine", 0.7, 60); noise(t, 0.06, 0.4, 2500); }, // 쾅
    miss: (t) => tone(t, 300, 0.15, "square", 0.08, 220),     // 삐끗
    count: (t, hi) => tone(t, hi ? 1320 : 990, 0.05, "sine", 0.25),
  };
  function music(beat, t) { // 한 박 분량의 반주
    const bar = Math.floor(beat / 4);
    const inBar = beat % 4;
    if (bar < 2) { // 준비: 하나 둘 셋 넷 (두 번째 마디)
      if (bar === 1) SFX.count(t, inBar === 0);
      return;
    }
    if (beat >= totalBeats - 4) return;
    const ch = CHORDS[bar % 4];
    if (inBar === 0 || inBar === 2) tone(t, 120, 0.15, "sine", 0.55, 45);   // 쿵
    if (inBar === 1 || inBar === 3) noise(t, 0.12, 0.18, 1800);            // 짝
    noise(t, 0.03, 0.06);
    noise(t + BEAT / 2, 0.03, 0.05);                                       // 칙칙
    tone(t, midi(ch[0] - 12), BEAT * 0.9, "triangle", 0.18);              // 베이스
    if (inBar === 1 || inBar === 3) ch.forEach((m) => tone(t + BEAT / 2, midi(m + 12), 0.12, "square", 0.025));
  }

  // ---------- 시간표 (조금 앞서 미리 예약) ----------
  const T0 = ac.currentTime + 0.6;
  const beatTime = (b) => T0 + b * BEAT;
  let schedBeat = 0;
  const cues = nails.map((n) => ({ at: n.place, kind: n.kind })).sort((a, b) => a.at - b.at);
  let cueIdx = 0;
  const sched = setInterval(() => {
    const until = ac.currentTime + 0.25;
    while (schedBeat < totalBeats && beatTime(schedBeat) < until) {
      music(schedBeat, beatTime(schedBeat));
      schedBeat++;
    }
    while (cueIdx < cues.length && beatTime(cues[cueIdx].at) < until) {
      SFX[cues[cueIdx].kind](beatTime(cues[cueIdx].at));
      cueIdx++;
    }
  }, 25);

  // ---------- 탭 ----------
  let base = ac.currentTime;
  let perf = performance.now();
  const tapTime = (ev) => base + ((ev?.timeStamp || performance.now()) - perf) / 1000;
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  const cnt = { perfect: 0, good: 0, ok: 0, miss: 0 };
  let swing = 0; // 망치 내리친 시각 (화면)
  const pops = [];
  const onTap = (ev) => {
    if (ev.target.closest("[data-x],.rg-result")) return;
    base = ac.currentTime;
    perf = performance.now();
    const t = tapTime(ev) - offset;
    swing = performance.now();
    let best = null;
    for (const n of nails) {
      if (n.state) continue;
      const d = t - beatTime(n.hit);
      if (d < -WIN.ok) break;
      if (Math.abs(d) <= WIN.ok && (!best || Math.abs(d) < Math.abs(t - beatTime(best.hit)))) best = n;
    }
    if (!best) {
      tone(ac.currentTime, 600, 0.04, "triangle", 0.1); // 빈 판자 탁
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
  setTimeout(() => w.querySelector("[data-msg]")?.remove(), BEAT * 8 * 1000);

  // ---------- 그리기 ----------
  let raf = 0;
  let over = false;
  function draw(now) {
    if (over) return;
    const t = ac.currentTime - offset;
    // 지나간 못 = 놓침
    for (const n of nails) {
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
    const hx = W * 0.36; // 망치가 내리치는 자리
    const boardY = H * 0.62;
    const v = W * 0.42; // 판자가 흐르는 속도 (px/초)
    g.clearRect(0, 0, W, H);
    // 판자
    const shift = (t * v) % 80;
    g.fillStyle = "#c98b54";
    g.fillRect(0, boardY, W, 54);
    g.fillStyle = "#b47641";
    for (let x = -shift; x < W; x += 80) g.fillRect(x, boardY, 3, 54);
    g.fillStyle = "#8a5530";
    g.fillRect(0, boardY + 54, W, 10);
    // 박자 표시 (망치 자리 아래 점)
    const ph = ((t - T0) / BEAT) % 1;
    g.fillStyle = `rgba(255,255,255,${0.15 + Math.max(0, 0.6 - ph * 2)})`;
    g.beginPath();
    g.arc(hx, boardY + 90, 7, 0, Math.PI * 2);
    g.fill();
    // 못
    for (const n of nails) {
      if (t < beatTime(n.place) - 0.02) continue;
      const x = hx + v * (beatTime(n.hit) - t);
      if (x < -40 || x > W + 40) continue;
      const big = n.kind === "b";
      const small = n.kind === "q";
      const len = big ? 54 : small ? 30 : 42;
      const appear = Math.min(1, (t - beatTime(n.place)) / 0.08);
      let stick = len; // 판자 위로 나온 길이
      let bend = 0;
      if (n.state === "perfect") stick = 4;
      else if (n.state === "good") stick = 12;
      else if (n.state === "ok") {
        stick = 18;
        bend = n.late ? -0.5 : 0.5;
      } else if (n.state === "miss") bend = 0.9;
      g.save();
      g.translate(x, boardY);
      g.rotate(bend * 0.9);
      g.globalAlpha = appear;
      g.fillStyle = "#9aa3ad";
      g.fillRect(-3, -stick, 6, stick);
      g.fillStyle = "#6b7480";
      g.fillRect(big ? -12 : small ? -6 : -9, -stick - 5, big ? 24 : small ? 12 : 18, 6);
      g.restore();
    }
    // 쿼카 + 망치
    const sw = Math.max(0, 1 - (now - swing) / 160);
    const cx = hx - 70;
    const cy = boardY - 120;
    g.fillStyle = "#c69c6d";
    g.beginPath();
    g.arc(cx, cy, 42, 0, Math.PI * 2);
    g.fill(); // 얼굴
    g.beginPath();
    g.arc(cx - 28, cy - 30, 13, 0, Math.PI * 2);
    g.arc(cx + 28, cy - 30, 13, 0, Math.PI * 2);
    g.fill(); // 귀
    g.fillStyle = "#3b2a20";
    g.beginPath();
    g.arc(cx - 14, cy - 4, 4.5, 0, Math.PI * 2);
    g.arc(cx + 14, cy - 4, 4.5, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(cx, cy + 9, 4, 0, Math.PI * 2);
    g.fill(); // 코
    g.strokeStyle = "#3b2a20";
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(cx, cy + 14, 9, 0.15 * Math.PI, 0.85 * Math.PI);
    g.stroke(); // 웃는 입
    g.fillStyle = "rgba(255,140,140,.5)";
    g.beginPath();
    g.arc(cx - 26, cy + 10, 7, 0, Math.PI * 2);
    g.arc(cx + 26, cy + 10, 7, 0, Math.PI * 2);
    g.fill(); // 볼
    // 망치 (위로 들었다가 탭하면 내리침)
    const px = cx + 32;
    const py = cy + 28; // 어깨
    const L = Math.hypot(hx - px, boardY - 14 - py);
    const down = Math.atan2(boardY - 14 - py, hx - px);
    g.save();
    g.translate(px, py);
    g.rotate(down - 1.5 * (1 - sw)); // 평소엔 들고 있다가, 탭하면 판자까지
    g.fillStyle = "#8a5530";
    g.fillRect(0, -5, L - 10, 10);
    g.fillStyle = "#4b5563";
    g.fillRect(L - 14, -20, 26, 40);
    g.restore();
    // 판정 글자
    while (pops.length && now - pops[0].at > 600) pops.shift();
    g.textAlign = "center";
    pops.forEach((p) => {
      const a = 1 - (now - p.at) / 600;
      g.globalAlpha = a;
      g.fillStyle = p.miss ? "#bbb" : "#fff";
      g.font = "800 28px system-ui, sans-serif";
      g.fillText(p.text, hx, boardY - 170 - (1 - a) * 24);
      g.globalAlpha = 1;
    });
    if (combo >= 3) {
      g.fillStyle = "rgba(255,255,255,.9)";
      g.font = "900 34px system-ui, sans-serif";
      g.fillText(`${combo}`, W * 0.78, H * 0.3);
      g.font = "700 12px system-ui, sans-serif";
      g.fillText("COMBO", W * 0.78, H * 0.3 + 18);
    }
    w.querySelector("[data-s]").textContent = score.toLocaleString();
    if (t > beatTime(totalBeats) + 0.3) return finish();
    raf = requestAnimationFrame(draw);
  }
  raf = requestAnimationFrame(draw);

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
