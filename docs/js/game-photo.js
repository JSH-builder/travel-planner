/* 커플 게임 · 📸 사진 찍기 (리듬 미니게임 · 공용 엔진 rhythm-core.js 첫 게임)
 * 부르고 따라하기: 한 마디 동안 토끼가 박자에 맞춰 포즈를 바꾸면('뿅'), 다음 마디에 같은 박자로 탭해서 찍는다('찰칵').
 *  찍는 마디에는 토끼가 가만히 '치즈~' 하고 있어서 포즈 잡던 박자를 기억해서 찍어야 함. 찍은 순간 그 포즈가 사진으로 남음.
 *  놓치면 토끼가 눈을 감아 버림. 한 판이 끝나면 다 잘 찍었을 때 신나서 폴짝, 놓쳤으면 뾰로통.
 * 흐름: 인사 → 하나둘셋넷 → 연습 "앞으로 3번!"(틀리면 줄지 않음) → 스튜디오 → 바닷가(엇박) → 밤(찍을 땐 불이 꺼짐, 소리만 믿기) → 피날레 → 엽서
 * 반주는 장면마다 다른 편곡으로 끊김 없이 이어짐. 그림은 전부 코드로 그려 박자마다 들썩임.
 * play(w, {done, audio, offset, sound}) → 그만둘 때 부를 함수 */

import { LABEL, PTS, WIN, dialog, ease, judge, makeCanvas, makeClock, makeSynth, postcard, pulse, rankOf } from "./rhythm-core.js?v=2612142129";

const BPM = 116;
const PAT = { // 한 마디 안에서 포즈를 바꾸는 박 (0~3.5)
  a: [0, 1, 2], b: [0, 2], c: [0, 1, 2, 3], d: [0, 1, 1.5, 2], e: [0.5, 1.5, 2.5],
  f: [0, 0.5, 1, 2, 3], g: [0.5, 1, 2.5, 3], h: [0, 1, 1.5, 2.5, 3], i: [0, 0.5, 1, 1.5, 2, 3],
};
const SECTIONS = [
  { scene: "studio", pats: ["a", "b", "c", "d"] },
  { scene: "beach", pats: ["e", "d", "g", "f"], msg: "바닷가로 왔어요!\n박과 박 사이에 잡는 포즈도 나와요" },
  { scene: "night", pats: ["c", "h", "g", "i"], dark: true, msg: "밤이에요. 찍을 땐 불이 꺼져요!\n포즈 잡던 소리를 믿고 찍어요" },
  { scene: "finale", pats: ["f", "i", "h", "i"], msg: "마지막! 신나게 찍어 봐요" },
];
const POSES = ["v", "cheek", "jump", "heart", "wink", "peace"];
const CAPTIONS = {
  AMAZING: ["인생샷 건졌다! 액자에 걸자", "포토그래퍼 데뷔해도 되겠는데?", "한 장도 버릴 게 없어"],
  COOL: ["오늘 사진 꽤 잘 나왔어!", "다음엔 인생샷 가 보자", "이 정도면 프사 감이야"],
  OK: ["몇 장은 건졌다!", "눈 감은 사진이 조금 섞였어", "다시 찍으면 더 잘 나올 거야"],
  "TRY AGAIN": ["앗, 눈 감은 사진이 너무 많아…", "포즈 박자를 다시 들어 봐요", "한 번만 더 찍어 줘!"],
};

// ---------- 반주: 장면마다 다른 편곡, 4마디 반복 ----------
const tr = (arr, k) => arr.map((x) => (Array.isArray(x) ? tr(x, k) : x == null ? null : x + k));
const trSong = (m, k) => ({ chords: tr(m.chords, k), bass: tr(m.bass, k), lead: tr(m.lead, k) }); // 조옮김
const STUDIO = {
  chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], bass: [36, 43, 45, 41], drums: "pop",
  lead: [72, null, 76, null, 79, null, 76, null, 74, null, 79, null, 83, null, 79, null,
    76, null, 72, null, 76, null, 81, null, 77, null, 76, null, 74, null, 72, null],
};
const MUSIC = {
  studio: STUDIO,
  beach: { ...trSong(STUDIO, 2), drums: "latin", lead: tr([74, null, null, 78, null, 81, null, 78, 76, null, null, 81, null, 85, null, 81,
    78, null, null, 74, null, 78, null, 83, 79, null, 78, null, 76, null, 74, null], 0) },
  night: {
    chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], bass: [45, 41, 36, 43], drums: "half",
    lead: [76, null, null, 72, null, 74, 76, null, 77, null, null, 76, null, 74, 72, null,
      72, null, null, 67, null, 69, 72, null, 71, null, 74, null, 71, null, 67, null],
  },
  finale: { ...trSong(STUDIO, 5), drums: "four" },
};

// ---------- 토끼 포즈 (손 위치: 몸 크기 u 기준) ----------
const POSE = {
  idle: { l: [-0.42, 0.28], r: [0.42, 0.28], eyes: "dot", mouth: "smile" },
  ready: { l: [-0.16, 0.2], r: [0.16, 0.2], eyes: "dot", mouth: "smile" },
  wave: { l: [-0.42, 0.28], r: [0.56, -0.46], eyes: "happy", mouth: "open" },
  v: { l: [-0.4, 0.12], r: [0.52, -0.56], eyes: "dot", mouth: "open", vR: true },
  cheek: { l: [-0.3, -0.34], r: [0.3, -0.34], eyes: "happy", mouth: "o" },
  jump: { l: [-0.62, -0.72], r: [0.62, -0.72], eyes: "happy", mouth: "open", lift: 0.24 },
  heart: { l: [-0.13, -0.92], r: [0.13, -0.92], eyes: "happy", mouth: "smile", heart: true },
  wink: { l: [-0.42, 0.28], r: [0.58, -0.12], eyes: "wink", mouth: "open", point: true },
  peace: { l: [-0.54, -0.5], r: [0.54, -0.5], eyes: "dot", mouth: "open", vL: true, vR: true },
  happy: { l: [-0.6, -0.62], r: [0.6, -0.62], eyes: "happy", mouth: "open", hearts: true, lift: 0.14 },
  pout: { l: [-0.3, 0.06], r: [0.3, 0.06], eyes: "flat", mouth: "pout", puff: true },
  blink: { l: [-0.42, 0.28], r: [0.42, 0.28], eyes: "closed", mouth: "o", sweat: true },
};
const INK = "#2b2233";
const DRESS = { studio: "#ffb3c7", beach: "#7fd6c2", night: "#9b8cff", finale: "#ffcf5a" };
const SKIN = "#fff7ee";
const rnd = (n) => { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

/** 토끼 그리기: (x, y) = 몸 가운데, u = 크기 */
function drawBunny(g, x, y, u, name, { bop = 0, pop = 0, dress = "#ffb3c7", t = 0 } = {}) {
  const P = POSE[name] || POSE.idle;
  const lift = (P.lift || 0) * u;
  const sq = bop * 0.05;
  g.save();
  g.translate(x, y - lift);
  g.scale((1 + sq * 0.6) * (1 + pop * 0.1), (1 - sq) * (1 + pop * 0.1));
  g.lineJoin = "round";
  g.lineCap = "round";
  const line = Math.max(2, u * 0.035);
  const blob = (fill, fn) => { g.beginPath(); fn(); g.fillStyle = fill; g.fill(); g.strokeStyle = INK; g.lineWidth = line; g.stroke(); };
  // 다리
  for (const k of [-1, 1]) blob("#ff8fab", () => g.ellipse(k * 0.18 * u, 0.66 * u + (P.lift ? -0.08 * u : 0), 0.13 * u, 0.09 * u, 0, 0, Math.PI * 2));
  // 팔 (몸 뒤로 지나가지 않게 몸 다음에 그림 → 먼저 계산)
  const arm = (side, [hx, hy]) => {
    const sx = side * 0.27 * u;
    const sy = 0.02 * u;
    const ex = hx * u;
    const ey = hy * u;
    const cx = (sx + ex) / 2 + side * 0.12 * u;
    const cy = (sy + ey) / 2 + 0.06 * u;
    for (const [c, wdt] of [[INK, 0.14], [SKIN, 0.09]]) {
      g.strokeStyle = c;
      g.lineWidth = wdt * u;
      g.beginPath();
      g.moveTo(sx, sy);
      g.quadraticCurveTo(cx, cy, ex, ey);
      g.stroke();
    }
    blob(SKIN, () => g.arc(ex, ey, 0.075 * u, 0, Math.PI * 2));
    if ((side < 0 && P.vL) || (side > 0 && P.vR)) { // 브이
      g.strokeStyle = INK;
      g.lineWidth = line * 1.6;
      for (const a of [-0.35, 0.2]) {
        g.beginPath();
        g.moveTo(ex, ey - 0.05 * u);
        g.lineTo(ex + Math.sin(a + side * 0.1) * 0.17 * u, ey - Math.cos(a) * 0.17 * u);
        g.stroke();
      }
    }
    if (side > 0 && P.point) {
      g.strokeStyle = INK;
      g.lineWidth = line * 1.6;
      g.beginPath();
      g.moveTo(ex, ey);
      g.lineTo(ex + 0.16 * u, ey - 0.03 * u);
      g.stroke();
    }
  };
  // 몸 (원피스)
  blob(dress, () => {
    g.moveTo(-0.2 * u, -0.05 * u);
    g.quadraticCurveTo(-0.46 * u, 0.5 * u, -0.38 * u, 0.6 * u);
    g.lineTo(0.38 * u, 0.6 * u);
    g.quadraticCurveTo(0.46 * u, 0.5 * u, 0.2 * u, -0.05 * u);
    g.closePath();
  });
  blob("#fff", () => { g.moveTo(-0.17 * u, -0.04 * u); g.quadraticCurveTo(0, 0.12 * u, 0.17 * u, -0.04 * u); g.closePath(); }); // 칼라
  arm(-1, P.l);
  arm(1, P.r);
  // 귀
  for (const k of [-1, 1]) {
    g.save();
    g.translate(k * 0.17 * u, -0.95 * u);
    g.rotate(k * (0.14 + bop * 0.08));
    blob(SKIN, () => g.ellipse(0, 0, 0.1 * u, 0.3 * u, 0, 0, Math.PI * 2));
    g.beginPath();
    g.ellipse(0, 0.03 * u, 0.045 * u, 0.2 * u, 0, 0, Math.PI * 2);
    g.fillStyle = "#ffc2d1";
    g.fill();
    g.restore();
  }
  // 머리
  blob(SKIN, () => g.ellipse(0, -0.45 * u, 0.42 * u, 0.38 * u, 0, 0, Math.PI * 2));
  if (P.puff) blob(SKIN, () => g.ellipse(0.28 * u, -0.36 * u, 0.14 * u, 0.11 * u, 0, 0, Math.PI * 2)); // 볼 빵빵
  // 볼터치
  g.fillStyle = "rgba(255,130,160,.55)";
  for (const k of [-1, 1]) { g.beginPath(); g.ellipse(k * 0.25 * u, -0.34 * u, 0.07 * u, 0.04 * u, 0, 0, Math.PI * 2); g.fill(); }
  // 눈
  g.strokeStyle = INK;
  g.fillStyle = INK;
  g.lineWidth = line * 1.3;
  for (const k of [-1, 1]) {
    const ex = k * 0.15 * u;
    const ey = -0.48 * u;
    const kind = P.eyes === "wink" && k > 0 ? "wink" : P.eyes;
    g.beginPath();
    if (kind === "dot") {
      g.ellipse(ex, ey, 0.045 * u, 0.062 * u, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.fillStyle = "#fff";
      g.arc(ex + 0.015 * u, ey - 0.02 * u, 0.015 * u, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = INK;
    } else if (kind === "happy") {
      g.arc(ex, ey + 0.02 * u, 0.05 * u, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
    } else if (kind === "wink") {
      g.moveTo(ex - 0.05 * u, ey - 0.03 * u);
      g.lineTo(ex + 0.03 * u, ey);
      g.lineTo(ex - 0.05 * u, ey + 0.03 * u);
      g.stroke();
    } else if (kind === "flat") {
      g.moveTo(ex - 0.05 * u, ey);
      g.lineTo(ex + 0.05 * u, ey - k * 0.015 * u);
      g.stroke();
    } else { // closed
      g.arc(ex, ey - 0.01 * u, 0.05 * u, Math.PI * 0.15, Math.PI * 0.85);
      g.stroke();
    }
  }
  // 입
  g.beginPath();
  const my = -0.31 * u;
  if (P.mouth === "smile") {
    g.arc(0, my - 0.03 * u, 0.06 * u, Math.PI * 0.2, Math.PI * 0.8);
    g.stroke();
  } else if (P.mouth === "open") {
    g.moveTo(-0.07 * u, my - 0.02 * u);
    g.quadraticCurveTo(0, my + 0.1 * u, 0.07 * u, my - 0.02 * u);
    g.closePath();
    g.fillStyle = "#e0566f";
    g.fill();
    g.stroke();
  } else if (P.mouth === "o") {
    g.ellipse(0, my, 0.035 * u, 0.045 * u, 0, 0, Math.PI * 2);
    g.fillStyle = "#e0566f";
    g.fill();
    g.stroke();
  } else { // pout
    g.moveTo(-0.05 * u, my);
    g.quadraticCurveTo(-0.02 * u, my - 0.04 * u, 0, my);
    g.quadraticCurveTo(0.02 * u, my + 0.04 * u, 0.05 * u, my);
    g.stroke();
  }
  if (P.sweat) {
    g.fillStyle = "#7cc7ff";
    g.beginPath();
    g.moveTo(0.36 * u, -0.72 * u);
    g.quadraticCurveTo(0.43 * u, -0.6 * u, 0.36 * u, -0.56 * u);
    g.quadraticCurveTo(0.29 * u, -0.6 * u, 0.36 * u, -0.72 * u);
    g.fill();
  }
  const heart = (hx, hy, s, col = "#ff4f7b") => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(hx, hy + s * 0.35);
    g.bezierCurveTo(hx - s, hy - s * 0.35, hx - s * 0.45, hy - s, hx, hy - s * 0.45);
    g.bezierCurveTo(hx + s * 0.45, hy - s, hx + s, hy - s * 0.35, hx, hy + s * 0.35);
    g.fill();
  };
  if (P.heart) heart(0, -1.12 * u, 0.2 * u);
  if (P.hearts) for (let k = 0; k < 3; k++) heart((k - 1) * 0.5 * u, (-1.2 - ((t * 0.8 + k * 0.33) % 1) * 0.4) * u, 0.1 * u);
  g.restore();
}

// ---------- 장면 ----------
const SKY = { studio: ["#ffe3ec", "#ffd0dc"], beach: ["#ffb27a", "#ff8fa3"], night: ["#141a3a", "#2c2160"], finale: ["#3b1f5c", "#7a2f7a"] };
function drawScene(g, W, H, scene, vb, floorY) {
  const [c1, c2] = SKY[scene];
  const sky = g.createLinearGradient(0, 0, 0, floorY);
  sky.addColorStop(0, c1);
  sky.addColorStop(1, c2);
  g.fillStyle = sky;
  g.fillRect(0, 0, W, floorY);
  const p = pulse(vb);
  if (scene === "studio" || scene === "finale") {
    g.fillStyle = scene === "studio" ? "#fff0f4" : "#4a2a6a";
    g.beginPath();
    g.moveTo(0, floorY - 30);
    g.quadraticCurveTo(W / 2, floorY + 10, W, floorY - 30);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.fill();
    // 조명 (소프트박스)
    for (const k of [0, 1]) {
      const x = k ? W * 0.9 : W * 0.1;
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x, floorY - 10);
      g.lineTo(x, floorY - H * 0.32);
      g.stroke();
      g.save();
      g.translate(x, floorY - H * 0.36);
      g.rotate(k ? -0.5 : 0.5);
      g.fillStyle = "#fff";
      g.strokeStyle = INK;
      g.beginPath();
      g.roundRect(-30, -22, 60, 44, 6);
      g.fill();
      g.stroke();
      g.restore();
    }
    // 위쪽 깃발 줄 (박자마다 출렁)
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 40);
    g.quadraticCurveTo(W / 2, 80 + p * 10, W, 40);
    g.stroke();
    const cols = scene === "studio" ? ["#ff8fab", "#ffd166", "#8ed1fc", "#b8e986"] : ["#ffd166", "#ff6fae", "#9b7bff", "#5ef0d0"];
    for (let k = 1; k < 10; k++) {
      const tx = (W * k) / 10;
      const ty = 40 + (1 - ((2 * k) / 10 - 1) ** 2) * (40 + p * 10);
      g.fillStyle = cols[k % 4];
      g.beginPath();
      g.moveTo(tx - 10, ty);
      g.lineTo(tx + 10, ty);
      g.lineTo(tx, ty + 22 + p * 4);
      g.fill();
    }
    if (scene === "finale") { // 회전 조명 + 꽃가루
      for (let k = 0; k < 3; k++) {
        const a = Math.sin(vb * 0.8 + k * 2) * 0.5;
        g.save();
        g.translate(W * (0.2 + k * 0.3), 0);
        g.rotate(a);
        g.fillStyle = ["rgba(255,220,120,.16)", "rgba(255,120,200,.16)", "rgba(120,200,255,.16)"][k];
        g.beginPath();
        g.moveTo(-10, 0);
        g.lineTo(10, 0);
        g.lineTo(90, floorY);
        g.lineTo(-90, floorY);
        g.fill();
        g.restore();
      }
      for (let k = 0; k < 40; k++) {
        const x = (rnd(k) * W + Math.sin(vb + k) * 20) % W;
        const y = ((rnd(k + 99) * H + vb * 60 * (0.6 + rnd(k + 7))) % (H + 20)) - 10;
        g.save();
        g.translate(x, y);
        g.rotate(vb * 2 + k);
        g.fillStyle = ["#ffd166", "#ff6fae", "#5ef0d0", "#fff"][k % 4];
        g.fillRect(-4, -2, 8, 4);
        g.restore();
      }
    }
  } else if (scene === "beach") {
    const hz = floorY - H * 0.16;
    const r = Math.min(W, H) * 0.16;
    g.fillStyle = "#ffe066";
    g.beginPath();
    g.arc(W / 2, hz, r * (1 + p * 0.03), Math.PI, 0);
    g.fill();
    g.fillStyle = "#3fb6c9";
    g.fillRect(0, hz, W, floorY - hz);
    g.strokeStyle = "rgba(255,255,255,.6)";
    g.lineWidth = 2;
    for (let k = 0; k < 6; k++) {
      const y = hz + 10 + k * ((floorY - hz) / 6);
      const off = ((vb * 30 + k * 40) % 60) - 60;
      g.beginPath();
      for (let x = off; x < W + 60; x += 60) {
        g.moveTo(x, y);
        g.quadraticCurveTo(x + 15, y - 5, x + 30, y);
      }
      g.stroke();
    }
    g.fillStyle = "#ffe0a8";
    g.fillRect(0, floorY, W, H - floorY);
    for (const k of [-1, 1]) { // 야자수
      const bx = k < 0 ? W * 0.08 : W * 0.92;
      g.strokeStyle = "#6b4a2b";
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(bx, floorY + 10);
      g.quadraticCurveTo(bx + k * -20, floorY - H * 0.2, bx + k * -10, floorY - H * 0.34);
      g.stroke();
      const tx = bx + k * -10;
      const ty = floorY - H * 0.34;
      g.fillStyle = "#2f9e5a";
      for (let a = 0; a < 5; a++) {
        const ang = -Math.PI / 2 + (a - 2) * 0.6 + Math.sin(vb * Math.PI) * 0.06;
        g.save();
        g.translate(tx, ty);
        g.rotate(ang);
        g.beginPath();
        g.ellipse(36, 0, 40, 10, 0.3, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }
  } else { // night
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(255,255,255,${0.3 + 0.7 * rnd(k + Math.floor(vb))})`;
      g.fillRect(rnd(k) * W, rnd(k + 50) * floorY * 0.5, 2, 2);
    }
    // 불꽃놀이: 마디마다 한 송이
    const bar = Math.floor(vb / 4);
    const fb = vb - bar * 4;
    if (fb < 2.5) {
      const fx = W * (0.2 + rnd(bar) * 0.6);
      const fy = floorY * (0.18 + rnd(bar + 3) * 0.2);
      const rr = ease(fb / 1.2) * Math.min(W, H) * 0.14;
      g.fillStyle = `hsla(${Math.floor(rnd(bar + 5) * 360)},90%,70%,${1 - fb / 2.5})`;
      for (let a = 0; a < 16; a++) {
        const an = (a / 16) * Math.PI * 2;
        g.beginPath();
        g.arc(fx + Math.cos(an) * rr, fy + Math.sin(an) * rr + fb * 6, 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    for (let k = 0; k < 9; k++) { // 건물
      const bw = W / 8;
      const x = k * bw - bw * 0.3;
      const h = floorY * (0.22 + rnd(k + 11) * 0.3);
      g.fillStyle = "#0e1230";
      g.fillRect(x, floorY - h, bw * 0.9, h);
      for (let wy = floorY - h + 10; wy < floorY - 10; wy += 16) {
        for (let wx = x + 8; wx < x + bw * 0.9 - 8; wx += 14) {
          if (rnd(wx * 3 + wy + Math.floor(vb / 2)) > 0.55) {
            g.fillStyle = "#ffd98a";
            g.fillRect(wx, wy, 6, 8);
          }
        }
      }
    }
    // 네온 간판
    g.save();
    g.translate(W / 2, floorY * 0.3);
    g.rotate(Math.sin(vb * Math.PI) * 0.03);
    g.font = `900 ${Math.round(Math.min(W * 0.1, 46))}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.shadowColor = "#ff4fa3";
    g.shadowBlur = 18 + p * 14;
    g.fillStyle = "#ffd1ec";
    g.fillText("CHEESE ♥", 0, 0);
    g.restore();
    g.fillStyle = "#1c1838";
    g.fillRect(0, floorY, W, H - floorY);
  }
}

export function play(w, { done, audio: ac, offset = 0, sound }) {
  const out = ac.createGain();
  out.gain.value = 0.85;
  out.connect(sound?.master || ac.destination);
  const S = makeSynth(ac, out);
  const { g, size, dispose } = makeCanvas(w, "ph-canvas");

  // ---------- 시작 안내 ----------
  w.insertAdjacentHTML("beforeend", `<div class="ph-intro" data-intro>
    <canvas class="ph-prev" width="300" height="230" data-prev></canvas>
    <p class="ph-say">제가 박자에 맞춰 포즈를 잡으면,<br><b>다음 마디에 같은 박자로 ‘찰칵’</b> 찍어 주세요.</p>
    <p class="ph-help">찍는 동안 저는 가만히 있어요. 포즈 잡던 ‘뿅’ 소리를 기억해서 찍어요!<br>장면이 바뀌며 엇박이 나오고, 밤에는 불이 꺼져요.</p>
    <button class="btn btn-ink btn-block" data-go>시작</button>
  </div>`);
  const intro = w.querySelector("[data-intro]");
  { // 미리 보기 그림
    const pc = intro.querySelector("[data-prev]").getContext("2d");
    drawScene(pc, 300, 230, "studio", 0, 190);
    drawBunny(pc, 150, 140, 62, "v", {});
    pc.strokeStyle = "#fff";
    pc.lineWidth = 3;
    for (const [x, y, dx, dy] of [[70, 34, 1, 1], [230, 34, -1, 1], [70, 214, 1, -1], [230, 214, -1, -1]]) {
      pc.beginPath();
      pc.moveTo(x, y + dy * 18);
      pc.lineTo(x, y);
      pc.lineTo(x + dx * 18, y);
      pc.stroke();
    }
  }

  // ---------- 진행표 (마디 단위로 그때그때 정함: 연습은 성공해야 줄어듦) ----------
  let clock = null;
  const info = []; // 마디 → {type, scene, round?, msg?}
  const rounds = [];
  let mode = "practice";
  let practiceLeft = 3;
  let practiceTries = 0;
  let sec = 0;
  let secRound = 0;
  let poseSeed = 0;
  let endBar = Infinity;
  function newRound(bar, key, scene, practice, dark = false) {
    const r = { bar, scene, practice, dark, hits: PAT[key].map((o) => ({ call: bar * 4 + o, hit: (bar + 1) * 4 + o, pose: POSES[poseSeed++ % POSES.length], j: null })) };
    rounds.push(r);
    info[bar] = { type: "call", scene, round: r };
    info[bar + 1] = { type: "resp", scene, round: r };
  }
  function decide(bar) {
    if (info[bar]) return;
    if (bar === 0) { info[0] = { type: "intro", scene: "studio", msg: "안녕! 오늘 사진 잘 부탁해요 📸\n제가 포즈 잡는 박자대로 찍어 주세요" }; return; }
    if (bar === 1) { info[1] = { type: "count", scene: "studio" }; return; }
    if (mode === "practice") {
      const prev = rounds.at(-1);
      if (prev?.practice && prev.hits.every((h) => h.j && h.j !== "miss")) practiceLeft--;
      if (practiceLeft <= 0 || practiceTries >= 7) {
        mode = "main";
        info[bar] = { type: "rest", scene: "studio", msg: "훌륭해요! 이제 진짜 촬영 시작!" };
        return;
      }
      practiceTries++;
      newRound(bar, "a", "studio", true);
      return;
    }
    if (mode === "main") {
      const S0 = SECTIONS[sec];
      if (secRound >= S0.pats.length) {
        sec++;
        secRound = 0;
        if (sec >= SECTIONS.length) {
          mode = "end";
          endBar = bar;
          info[bar] = { type: "end", scene: "finale", msg: "수고했어요! 사진 보러 가요 💌" };
          info[bar + 1] = { type: "post", scene: "finale" };
          return;
        }
        info[bar] = { type: "trans", scene: SECTIONS[sec].scene, msg: SECTIONS[sec].msg };
        return;
      }
      newRound(bar, S0.pats[secRound++], S0.scene, false, !!S0.dark);
    }
  }

  // ---------- 소리 ----------
  const SFX = {
    pose: (t, i) => { S.voice({ t, f: 660 + i * 70, to: 1150 + i * 90, len: 0.1, vol: 0.32 }); S.voice({ t, type: "triangle", f: 1320 + i * 140, len: 0.05, vol: 0.08 }); },
    shutter: (t) => { S.noise(t, 0.025, 0.55, "highpass", 3000); S.noise(t + 0.045, 0.045, 0.4, "bandpass", 2300, 1.6); S.voice({ t, type: "square", f: 95, len: 0.03, vol: 0.08 }); },
    miss: (t) => S.voice({ t, type: "triangle", f: 330, to: 200, len: 0.2, vol: 0.14 }),
    cheer: (t) => [0, 0.08, 0.16].forEach((k, i) => S.bell(t + k, [84, 88, 91][i], 0.4, 0.08)),
    tick: (t, hi) => S.bell(t, hi ? 96 : 89, 0.12, 0.12),
    crash: (t) => S.noise(t, 1.4, 0.18, "highpass", 5000),
  };
  function scheduleBar(bar) {
    const I = info[bar];
    if (!I || I.type === "post") return;
    const t0 = clock.at(bar * 4);
    const B = clock.BEAT;
    const M = MUSIC[I.scene];
    const k = bar % 4;
    if (I.type === "end") {
      S.pad(t0, M.chords[0].concat(M.chords[0][0] + 12), B * 4, 0.06);
      S.bass(t0, M.bass[0], B * 3);
      S.kick(t0);
      SFX.crash(t0);
      return;
    }
    S.pad(t0, M.chords[k], B * 3.9);
    const call = I.type === "call";
    const at = (b) => t0 + b * B;
    // 베이스 · 드럼
    const style = I.type === "intro" || I.type === "count" ? "intro" : M.drums;
    const root = M.bass[k];
    if (style === "intro") {
      for (let b = 0; b < 4; b++) S.hat(at(b), false, 0.07);
      S.bass(at(0), root, B * 2);
      if (I.type === "count") for (let b = 0; b < 4; b++) SFX.tick(at(b), b === 3);
    } else if (style === "pop") {
      [0, 1.5, 2, 3].forEach((b) => S.bass(at(b), root, B * 0.45));
      S.kick(at(0)); S.kick(at(2));
      S.snare(at(1)); S.snare(at(3));
      for (let b = 0; b < 4; b += 0.5) S.hat(at(b), b % 1 === 0.5 && b === 3.5);
    } else if (style === "latin") {
      [0, 1.5, 3].forEach((b) => S.bass(at(b), root, B * 0.6));
      S.kick(at(0)); S.kick(at(1.5)); S.kick(at(2));
      [1, 2.5, 3.5].forEach((b) => S.rim(at(b)));
      for (let b = 0; b < 4; b += 0.5) S.hat(at(b), false, b % 1 ? 0.09 : 0.05);
    } else if (style === "half") {
      S.bass(at(0), root, B * 1.8); S.bass(at(2.5), root, B * 1.2);
      S.kick(at(0)); S.kick(at(2.5));
      S.snare(at(2), 0.36);
      for (let b = 0; b < 4; b += 0.5) S.hat(at(b), false, 0.06);
    } else { // four
      for (let b = 0; b < 4; b++) { S.kick(at(b)); S.bass(at(b + 0.5), root + 12, B * 0.4); }
      S.clap(at(1)); S.clap(at(3));
      for (let b = 0.5; b < 4; b++) S.hat(at(b), true, 0.08);
    }
    // 멜로디: 포즈 마디엔 작게 (‘뿅’ 소리가 잘 들리게)
    if (I.type !== "count") {
      for (let e = 0; e < 8; e++) {
        const m = M.lead[k * 8 + e];
        if (m != null) S.pluck(at(e / 2), m, B * 0.45, call ? 0.035 : 0.075);
      }
    }
    if (call) I.round.hits.forEach((h, i) => SFX.pose(clock.at(h.call), POSES.indexOf(h.pose)));
    if (I.type === "trans") SFX.crash(t0);
  }

  // ---------- 점수 ----------
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  const cnt = { perfect: 0, good: 0, ok: 0, miss: 0 };
  const photos = []; // {pose, j, scene, at}
  const pops = [];
  let flashAt = -1e9;
  let over = false;
  let postAt = 0;
  function mark(h, r, j) {
    h.j = j;
    if (!r.practice) cnt[j]++;
    if (j === "miss") combo = 0;
    else {
      combo++;
      maxCombo = Math.max(maxCombo, combo);
      if (!r.practice) score += PTS[j] + Math.min(combo, 30) * 2;
    }
    pops.push({ text: LABEL[j], at: performance.now(), miss: j === "miss" });
    if (r.hits.every((x) => x.j) && r.hits.every((x) => x.j !== "miss")) SFX.cheer(ac.currentTime + 0.05);
  }

  // ---------- 탭 ----------
  const onTap = (ev) => {
    if (!clock || ev.target.closest("[data-x],[data-mute],.rg-result,[data-intro]")) return;
    if (postAt) {
      if (performance.now() - postAt > 1200) finish();
      return;
    }
    SFX.shutter(ac.currentTime);
    flashAt = performance.now();
    navigator.vibrate?.(8);
    const b = clock.tap(ev);
    let best = null;
    for (const r of rounds) {
      if (Math.abs(b - (r.bar + 1) * 4 - 2) > 3) continue;
      for (const h of r.hits) {
        if (h.j) continue;
        const dt = (b - h.hit) * clock.BEAT;
        if (Math.abs(dt) <= WIN.ok && (!best || Math.abs(dt) < Math.abs(best.dt))) best = { h, r, dt };
      }
    }
    const I = info[Math.floor(b / 4)];
    if (best) {
      const j = judge(best.dt);
      best.h.snapB = b;
      mark(best.h, best.r, j);
      photos.push({ pose: best.h.pose, j, scene: best.r.scene, at: performance.now() });
    } else if (I?.type === "resp") { // 박자 아닌 데 찍음 → 흔들린 사진
      combo = 0;
      photos.push({ pose: "ready", j: "blur", scene: I.scene, at: performance.now() });
    }
    if (photos.length > 8) photos.shift();
  };
  w.addEventListener("pointerdown", onTap);

  // ---------- 진행 (소리 예약 · 놓침 처리) ----------
  let nextBar = 0;
  let sched = 0;
  let raf = 0;
  function tick() {
    while (clock.at(nextBar * 4) < ac.currentTime + 0.3 && nextBar <= endBar + 1) {
      decide(nextBar);
      scheduleBar(nextBar);
      nextBar++;
    }
    const nb = clock.now();
    for (const r of rounds) {
      if (nb < r.hits[0].hit) break;
      for (const h of r.hits) {
        if (!h.j && (nb - h.hit) * clock.BEAT > WIN.ok) {
          mark(h, r, "miss");
          SFX.miss(ac.currentTime);
        }
      }
    }
    if (!postAt && nb >= (endBar + 1) * 4) postAt = performance.now();
  }

  intro.querySelector("[data-go]").addEventListener("click", (e) => {
    e.stopPropagation();
    if (ac.state !== "running") ac.resume().catch(() => {});
    intro.remove();
    clock = makeClock(ac, BPM, offset, 0.4);
    sched = setInterval(tick, 25);
    tick();
    raf = requestAnimationFrame(draw);
  });

  // ---------- 그리기 ----------
  function modelPose(vb) {
    const I = info[Math.floor(vb / 4)];
    if (!I) return { name: "idle", since: 9 };
    if (I.type === "intro") return { name: vb % 4 < 2.5 ? "wave" : "idle", since: vb % 4 };
    if (I.type === "end" || I.type === "post") return { name: "happy", since: vb % 4 };
    if (I.type === "call") {
      let cur = null;
      for (const h of I.round.hits) if (h.call <= vb + 0.02) cur = h;
      if (cur && vb - cur.call < 1.3) return { name: cur.pose, since: vb - cur.call };
      return { name: "idle", since: 9 };
    }
    if (I.type === "resp") {
      const r = I.round;
      for (const h of r.hits) {
        if (h.snapB != null && vb - h.snapB >= 0 && vb - h.snapB < 0.45) return { name: h.pose, since: vb - h.snapB };
        if (h.j === "miss" && vb - h.hit >= 0 && vb - h.hit < 0.8) return { name: "blink", since: vb - h.hit };
      }
      const last = r.hits.at(-1);
      if (vb - last.hit > 0.7 && r.hits.every((h) => h.j)) {
        return { name: r.hits.every((h) => h.j !== "miss") ? "happy" : "pout", since: vb - last.hit - 0.7 };
      }
      return { name: "ready", since: 9 };
    }
    return { name: "idle", since: 9 };
  }
  function polaroid(x, y, pw, ph, p, rot) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.shadowColor = "rgba(0,0,0,.25)";
    g.shadowBlur = 6;
    g.fillStyle = "#fff";
    g.fillRect(-pw / 2, -ph / 2, pw, ph);
    g.shadowBlur = 0;
    const iw = pw - 8;
    const ih = ph - 22;
    g.save();
    g.beginPath();
    g.rect(-iw / 2, -ph / 2 + 4, iw, ih);
    g.clip();
    g.fillStyle = SKY[p.scene][1];
    g.fillRect(-iw / 2, -ph / 2 + 4, iw, ih);
    if (p.j === "blur") g.globalAlpha = 0.35;
    drawBunny(g, 0, -ph / 2 + 4 + ih * 0.62, ih * 0.32, p.pose, { dress: DRESS[p.scene] });
    if (p.j === "blur") {
      g.globalAlpha = 0.25;
      drawBunny(g, 6, -ph / 2 + 4 + ih * 0.62, ih * 0.32, p.pose, { dress: DRESS[p.scene] });
    }
    g.restore();
    if (p.j === "perfect") {
      g.fillStyle = "#ffb700";
      g.font = "900 13px system-ui, sans-serif";
      g.textAlign = "center";
      g.fillText("★", 0, ph / 2 - 5);
    }
    g.restore();
  }
  function draw() {
    if (over) return;
    raf = requestAnimationFrame(draw);
    const { W, H } = size;
    const now = performance.now();
    const vb = clock.now();
    const bar = Math.floor(vb / 4);
    const I = info[Math.max(0, Math.min(bar, endBar + 1))] || { type: "post", scene: "finale" };
    const floorY = H * 0.72;
    drawScene(g, W, H, I.scene, vb, floorY);
    // 장면 바뀔 때 하얀 원이 번짐
    const trans = info[bar]?.type === "trans" ? vb - bar * 4 : 9;
    // 토끼
    const u = Math.min(W * 0.26, H * 0.17);
    const mx = W / 2;
    const my = floorY - u * 0.7;
    const P = modelPose(vb);
    const popAmt = P.since < 0.25 ? 1 - P.since / 0.25 : 0;
    drawBunny(g, mx, my, u, P.name, { bop: pulse(vb), pop: popAmt, t: vb, dress: DRESS[I.scene] });
    // 밤: 찍는 마디엔 불이 꺼짐 (플래시가 터질 때만 보임)
    const flash = Math.max(0, 1 - (now - flashAt) / 200);
    if (I.type === "resp" && I.round.dark) {
      const into = ease(Math.min(1, (vb - bar * 4 + 0.3) / 0.3));
      g.fillStyle = `rgba(5,4,15,${0.93 * into * (1 - flash * 0.85)})`;
      g.fillRect(0, 0, W, H);
    }
    if (flash > 0) {
      g.fillStyle = `rgba(255,255,255,${flash * 0.7})`;
      g.fillRect(0, 0, W, H);
    }
    if (trans < 0.6) {
      g.fillStyle = `rgba(255,255,255,${1 - trans / 0.6})`;
      g.beginPath();
      g.arc(W / 2, H / 2, ease(trans / 0.6) * Math.hypot(W, H), 0, Math.PI * 2);
      g.fill();
    }
    // 뷰파인더
    const vx0 = mx - u * 1.25;
    const vx1 = mx + u * 1.25;
    const vy0 = my - u * 1.55;
    const vy1 = my + u * 1.0;
    const punch = flash * 6;
    g.save();
    g.shadowColor = "rgba(30,20,40,.55)";
    g.shadowBlur = 3;
    g.strokeStyle = "rgba(255,255,255,.95)";
    g.lineWidth = 3;
    for (const [x, y, dx, dy] of [[vx0 - punch, vy0 - punch, 1, 1], [vx1 + punch, vy0 - punch, -1, 1], [vx0 - punch, vy1 + punch, 1, -1], [vx1 + punch, vy1 + punch, -1, -1]]) {
      g.beginPath();
      g.moveTo(x, y + dy * 22);
      g.lineTo(x, y);
      g.lineTo(x + dx * 22, y);
      g.stroke();
    }
    g.fillStyle = vb % 1 < 0.5 ? "#ff3b3b" : "rgba(255,59,59,.3)";
    g.beginPath();
    g.arc(vx0 + 10, vy0 + 12, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(255,255,255,.85)";
    g.font = "700 11px system-ui, sans-serif";
    g.textAlign = "left";
    g.fillText("REC", vx0 + 20, vy0 + 16);
    g.fillText("1/125  F2.8", vx0 + 6, vy1 - 8);
    g.restore();
    // 찍은 사진 줄
    const pw = Math.min(64, W / 6.5);
    const ph = pw * 1.2;
    const sy = H - ph / 2 - 16;
    photos.slice(-6).forEach((p, i, arr) => {
      const slot = W / 2 + (i - (arr.length - 1) / 2) * (pw + 8);
      const a = ease((now - p.at) / 320);
      const x = mx + (slot - mx) * a;
      const y = my + (sy - my) * a;
      polaroid(x, y, pw * (0.6 + 0.4 * a), ph * (0.6 + 0.4 * a), p, (rnd(p.at) - 0.5) * 0.2);
    });
    // 판정 글자
    for (let k = pops.length - 1; k >= 0; k--) {
      const q = pops[k];
      const age = (now - q.at) / 600;
      if (age > 1) { pops.splice(k, 1); continue; }
      g.globalAlpha = 1 - age;
      g.font = "900 26px system-ui, sans-serif";
      g.textAlign = "center";
      g.lineWidth = 5;
      g.strokeStyle = INK;
      g.strokeText(q.text, mx, vy0 - 10 - age * 24);
      g.fillStyle = q.miss ? "#9aa4b2" : "#ffe14d";
      g.fillText(q.text, mx, vy0 - 10 - age * 24);
      g.globalAlpha = 1;
    }
    // 점수 · 콤보
    g.textAlign = "right";
    g.font = "900 26px system-ui, sans-serif";
    g.lineWidth = 5;
    g.strokeStyle = INK;
    g.strokeText(score.toLocaleString(), W - 16, 44);
    g.fillStyle = "#fff";
    g.fillText(score.toLocaleString(), W - 16, 44);
    if (combo >= 3) {
      g.font = "800 14px system-ui, sans-serif";
      g.strokeText(`콤보 ${combo}`, W - 16, 64);
      g.fillText(`콤보 ${combo}`, W - 16, 64);
    }
    // 연습 남은 횟수
    if ((I.type === "call" || I.type === "resp") && I.round.practice) {
      g.textAlign = "left";
      g.font = "900 30px system-ui, sans-serif";
      g.lineWidth = 6;
      g.strokeText(`앞으로 ${practiceLeft}번!`, 16, 96);
      g.fillStyle = "#fff";
      g.fillText(`앞으로 ${practiceLeft}번!`, 16, 96);
    }
    // 하나 둘 셋 넷
    if (I.type === "count") {
      const n = Math.floor(vb - 4) + 1;
      const f = vb % 1;
      g.textAlign = "center";
      g.font = `900 ${Math.round(70 + (1 - f) * 20)}px system-ui, sans-serif`;
      g.lineWidth = 8;
      g.strokeText(String(n), W / 2, H * 0.3);
      g.fillStyle = "#fff";
      g.fillText(String(n), W / 2, H * 0.3);
    }
    if (I.msg) dialog(g, W, 104, I.msg, Math.min(1, (vb - bar * 4) / 0.3, (4 - (vb - bar * 4)) / 0.3));
    // 엽서
    if (postAt) {
      const ap = (now - postAt) / 900;
      const rank = rankOf(accuracy());
      const shot = photos.filter((p) => p.j === "perfect").pop() || photos.filter((p) => p.j !== "blur").pop() || { pose: "happy", scene: "studio" };
      postcard(g, W, H, {
        appear: Math.min(1, ap),
        rank,
        caption: caption(rank),
        sub: `정확도 ${accuracy()}% · 최대 콤보 ${maxCombo}`,
        photo: (c, x, y, pw2, ph2) => {
          c.save();
          c.translate(x, y);
          drawScene(c, pw2, ph2, shot.scene, 0, ph2 * 0.78);
          drawBunny(c, pw2 / 2, ph2 * 0.6, ph2 * 0.24, shot.pose, { dress: DRESS[shot.scene] });
          c.restore();
        },
      });
      if (ap > 1.3) {
        g.textAlign = "center";
        g.font = "800 15px system-ui, sans-serif";
        g.fillStyle = "#fff";
        g.fillText("탭하면 계속", W / 2, H - 30);
      }
    }
  }
  let cap = "";
  function caption(rank) {
    if (!cap) { const list = CAPTIONS[rank.en]; cap = list[Math.floor(Math.random() * list.length)]; }
    return cap;
  }
  function accuracy() {
    const n = cnt.perfect + cnt.good + cnt.ok + cnt.miss;
    if (!n) return 0;
    return Math.round(((cnt.perfect * 100 + cnt.good * 60 + cnt.ok * 30) / (n * 100)) * 100);
  }
  function finish() {
    const acc = accuracy();
    const rank = rankOf(acc);
    stop();
    done({ score, acc, combo: maxCombo, song: "stage1", title: "사진 찍기", lines: [rank.stamp, `정확도 ${acc}% · 최대 콤보 ${maxCombo}`,
      `완벽 ${cnt.perfect} · 좋아 ${cnt.good} · 아슬 ${cnt.ok} · 놓침 ${cnt.miss}`] });
  }
  function stop() {
    if (over) return;
    over = true;
    clearInterval(sched);
    cancelAnimationFrame(raf);
    w.removeEventListener("pointerdown", onTap);
    dispose();
    out.gain.setTargetAtTime(0, ac.currentTime, 0.05);
  }
  return stop;
}
