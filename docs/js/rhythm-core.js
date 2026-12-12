/* 리듬 미니게임 공용 엔진 (사진 찍기부터 사용, 다른 리듬 게임도 차례로 옮김)
 *  - 시계: 소리는 Web Audio 시각으로 예약, 화면·판정은 같은 시계에서 '박자 맞추기' 보정값(offset)을 뺀 시각으로
 *  - 판정: 완벽 / 좋아 / 아슬 / 놓침 (범위·점수는 못 박기와 같음)
 *  - 신디사이저: 드럼·베이스·화음·멜로디·효과음을 파일 없이 직접 만듦 (박자 정확 · 저작권 걱정 없음)
 *  - 결과 엽서: 가장 잘 나온 장면 + 도장(최고예요/좋아요/괜찮아요/다시!) + 한 줄 감상
 */

export const WIN = { perfect: 0.065, good: 0.12, ok: 0.18 }; // 판정 범위(초)
export const PTS = { perfect: 100, good: 60, ok: 30 };
export const LABEL = { perfect: "완벽!", good: "좋아", ok: "아슬", miss: "놓침" };
export const midi = (m) => 440 * 2 ** ((m - 69) / 12);

/** 박자와 시간 차이(초) → 판정. 범위 밖이면 null */
export function judge(dt) {
  const a = Math.abs(dt);
  return a <= WIN.perfect ? "perfect" : a <= WIN.good ? "good" : a <= WIN.ok ? "ok" : null;
}

/** 시계: T0 = 0박이 울리는 Web Audio 시각. 화면·판정용 박 = (지금 - 보정 - T0) / 한 박 */
export function makeClock(ac, bpm, offset = 0, lead = 0.5) {
  const BEAT = 60 / bpm;
  const T0 = ac.currentTime + lead;
  return {
    BEAT, T0,
    at: (beat) => T0 + beat * BEAT, // 소리 예약 시각
    now: () => (ac.currentTime - offset - T0) / BEAT, // 화면에 보일 박
    tap: (ev) => (ac.currentTime + ((ev?.timeStamp || performance.now()) - performance.now()) / 1000 - offset - T0) / BEAT, // 탭한 순간의 박
  };
}

/** 신디사이저: out 으로 보냄 (음소거 스위치를 거치도록 sound.master 연결) */
export function makeSynth(ac, out) {
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.6, ac.sampleRate);
  noiseBuf.getChannelData(0).forEach((_, i, a) => (a[i] = Math.random() * 2 - 1));
  function voice({ t, type = "sine", f, to = null, len, vol, attack = 0.004, filter = null, q = 0.7, dest = out }) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + Math.max(0.02, len * 0.6));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    let node = o;
    if (filter) {
      const bq = ac.createBiquadFilter();
      bq.type = filter[0];
      bq.frequency.value = filter[1];
      bq.Q.value = q;
      node = node.connect(bq);
    }
    node.connect(g).connect(dest);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  function noise(t, len, vol, type = "highpass", freq = 7000, q = 0.7) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    const bq = ac.createBiquadFilter();
    bq.type = type;
    bq.frequency.value = freq;
    bq.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(bq).connect(g).connect(out);
    s.start(t);
    s.stop(t + len + 0.02);
  }
  return {
    voice, noise,
    kick: (t, v = 0.9) => voice({ t, f: 150, to: 42, len: 0.3, vol: v }),
    snare: (t, v = 0.32) => { noise(t, 0.15, v, "bandpass", 1900, 0.9); voice({ t, type: "triangle", f: 200, to: 130, len: 0.09, vol: v * 0.7 }); },
    rim: (t, v = 0.2) => voice({ t, type: "square", f: 1700, len: 0.03, vol: v, filter: ["bandpass", 1700], q: 4 }),
    hat: (t, open = false, v = 0.1) => noise(t, open ? 0.16 : 0.035, v, "highpass", 8500),
    clap: (t, v = 0.2) => [0, 0.011, 0.022].forEach((k) => noise(t + k, 0.07, v, "bandpass", 1400, 1.2)),
    bass: (t, m, len, v = 0.28) => { voice({ t, type: "triangle", f: midi(m), len, vol: v }); voice({ t, f: midi(m - 12), len, vol: v * 0.7 }); },
    pad: (t, notes, len, v = 0.045) => notes.forEach((m) => voice({ t, type: "sawtooth", f: midi(m), len, vol: v, attack: 0.06, filter: ["lowpass", 1300] })),
    pluck: (t, m, len, v = 0.1) => voice({ t, type: "square", f: midi(m), len, vol: v, filter: ["lowpass", 2600] }),
    bell: (t, m, len = 0.5, v = 0.12) => { voice({ t, f: midi(m), len, vol: v }); voice({ t, f: midi(m) * 3.01, len: len * 0.4, vol: v * 0.25 }); },
  };
}

/** 화면 크기에 맞춘 캔버스 (고해상도 화면 선명하게). fit() → {W, H} */
export function makeCanvas(w, cls) {
  w.insertAdjacentHTML("beforeend", `<canvas class="${cls}"></canvas>`);
  const cv = w.querySelector(`canvas.${cls}`);
  const g = cv.getContext("2d");
  const size = { W: 0, H: 0 };
  const fit = () => {
    const r = Math.min(2, devicePixelRatio || 1);
    size.W = innerWidth;
    size.H = innerHeight;
    cv.width = size.W * r;
    cv.height = size.H * r;
    g.setTransform(r, 0, 0, r, 0, 0);
  };
  fit();
  addEventListener("resize", fit);
  return { cv, g, size, dispose: () => removeEventListener("resize", fit) };
}

export const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
/** 박마다 튀었다 가라앉는 값 (0~1) */
export const pulse = (beat) => Math.exp(-(((beat % 1) + 1) % 1) * 7);

/** 정확도 → 등급 (엽서 도장) */
export function rankOf(acc) {
  if (acc >= 90) return { stamp: "최고예요!", en: "AMAZING", color: "#e2475f" };
  if (acc >= 75) return { stamp: "좋아요!", en: "COOL", color: "#2f7fd8" };
  if (acc >= 55) return { stamp: "괜찮아요", en: "OK", color: "#3d9a5b" };
  return { stamp: "다시 해 볼까요", en: "TRY AGAIN", color: "#8a6f5a" };
}

/** 말풍선 상자 (게임 안 안내) */
export function dialog(g, W, y, text, alpha = 1) {
  if (alpha <= 0) return;
  const lines = String(text).split("\n");
  const w = Math.min(W - 32, 460);
  const h = 22 + lines.length * 24;
  const x = (W - w) / 2;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = "rgba(255,255,255,.96)";
  g.strokeStyle = "#2b2233";
  g.lineWidth = 2.5;
  g.beginPath();
  g.roundRect(x, y, w, h, 12);
  g.fill();
  g.stroke();
  g.fillStyle = "#2b2233";
  g.font = "700 17px system-ui, sans-serif";
  g.textAlign = "left";
  g.textBaseline = "middle";
  lines.forEach((l, i) => g.fillText(l, x + 16, y + 22 + i * 24));
  g.beginPath(); // ▼ 표시
  g.moveTo(x + w - 22, y + h - 14);
  g.lineTo(x + w - 14, y + h - 14);
  g.lineTo(x + w - 18, y + h - 8);
  g.fill();
  g.restore();
}

/** 결과 엽서: photo(g, x, y, w, h) 가 사진 칸을 그림. appear 0→1 로 날아 들어옴 */
export function postcard(g, W, H, { photo, rank, caption, appear = 1, sub = "" }) {
  const cw = Math.min(W - 28, 520);
  const ch = cw * 0.8;
  const a = ease(appear);
  g.save();
  g.fillStyle = `rgba(30,22,18,${0.55 * a})`;
  g.fillRect(0, 0, W, H);
  g.translate(W / 2, H / 2 + (1 - a) * H * 0.7);
  g.rotate(-0.045 * a);
  // 봉투 테두리 (빨강·파랑 빗금)
  g.fillStyle = "#fbf6ea";
  g.beginPath();
  g.roundRect(-cw / 2, -ch / 2, cw, ch, 6);
  g.fill();
  g.save();
  g.clip();
  const band = 12;
  for (let k = -cw; k < cw + ch; k += 22) {
    g.fillStyle = (k / 22) % 2 ? "#d9443f" : "#3a6fc4";
    for (const y0 of [-ch / 2, ch / 2 - band]) {
      const x0 = -cw / 2 + k;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x0 + 11, y0);
      g.lineTo(x0 + 11 - band, y0 + band);
      g.lineTo(x0 - band, y0 + band);
      g.fill();
    }
  }
  g.restore();
  // 사진 칸
  const pw = cw * 0.44;
  const phh = ch * 0.52;
  const px = -cw / 2 + 22;
  const py = -ch / 2 + 26;
  g.fillStyle = "#fff";
  g.fillRect(px - 6, py - 6, pw + 12, phh + 12);
  g.save();
  g.beginPath();
  g.rect(px, py, pw, phh);
  g.clip();
  try { g.filter = "grayscale(1) sepia(.35) contrast(1.05)"; } catch {}
  photo(g, px, py, pw, phh);
  try { g.filter = "none"; } catch {}
  g.restore();
  // 도장
  const sx = cw * 0.2;
  const sy = -ch * 0.12;
  g.save();
  g.translate(sx, sy);
  g.rotate(-0.12);
  const sc = 1 + (1 - ease(Math.min(1, Math.max(0, (appear - 0.55) / 0.3)))) * 1.6;
  g.scale(sc, sc);
  g.globalAlpha = Math.min(1, Math.max(0, (appear - 0.55) / 0.2));
  g.strokeStyle = rank.color;
  g.fillStyle = rank.color;
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(-cw * 0.2, -34, cw * 0.4, 68, 14);
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `900 ${Math.round(cw * 0.06)}px system-ui, sans-serif`;
  g.fillText(rank.en, 0, -9);
  g.font = `800 ${Math.round(cw * 0.036)}px system-ui, sans-serif`;
  g.fillText(rank.stamp, 0, 18);
  g.restore();
  // 한 줄 감상 (줄 친 칸)
  g.strokeStyle = "rgba(120,100,80,.35)";
  g.lineWidth = 1;
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    g.moveTo(-cw / 2 + 24, ch * 0.27 + k * 26);
    g.lineTo(cw / 2 - 24, ch * 0.27 + k * 26);
    g.stroke();
  }
  g.fillStyle = "#4a3b30";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = `700 ${Math.round(Math.min(18, cw * 0.04))}px system-ui, sans-serif`;
  g.fillText(caption, 0, ch * 0.27 - 6);
  if (sub) {
    g.font = `600 ${Math.round(Math.min(14, cw * 0.032))}px system-ui, sans-serif`;
    g.fillStyle = "#7a6a5c";
    g.fillText(sub, 0, ch * 0.27 + 20);
  }
  g.restore();
}
