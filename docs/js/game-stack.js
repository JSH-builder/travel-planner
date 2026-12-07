/* 커플 게임 · 케이크 쌓기: 좌우로 오가는 케이크 층을 탭해서 아래 층 위에 딱 맞춰 얹기.
 * 어긋난 만큼 잘려 떨어지고, 다 빗나가면 끝. 딱 맞추면 '완벽!' (연속 3번마다 케이크가 조금 넓어짐).
 * 높이 올라갈수록 하늘이 낮 → 노을 → 밤(별)으로. 배경 음악·효과음은 game-sound.js
 * play(w, {done, sound}) → 그만둘 때 부를 함수 */

const W = 400; // 논리 폭
const LH = 30; // 층 높이
const START_W = 220;
const PERFECT = 5; // 이만큼 이내로 맞으면 완벽 (px)
const COLORS = [ // 케이크 시트 · 크림
  ["#f7c6a3", "#fff4e6"], ["#f9a8c0", "#fff0f5"], ["#c9a7f5", "#f8f0ff"], ["#9fd8c3", "#f0fff8"],
  ["#ffd37a", "#fffaf0"], ["#a8c8ff", "#f2f7ff"], ["#e89a7a", "#fff2ea"],
];

export function play(w, { done, sound }) {
  sound?.bgm("stack");
  w.insertAdjacentHTML("beforeend", `<canvas class="st-canvas"></canvas>
    <div class="st-hud"><b data-s>0</b><small>층</small></div>
    <p class="st-tip" data-tip>화면을 탭해서 케이크를 얹어요</p>`);
  const cv = w.querySelector("canvas");
  const g = cv.getContext("2d");
  let VW = 0;
  let VH = 0;
  let k = 1; // 화면 배율
  const fit = () => {
    const r = devicePixelRatio || 1;
    VW = innerWidth;
    VH = innerHeight;
    cv.width = VW * r;
    cv.height = VH * r;
    k = Math.min(1.25, VW / W);
    g.setTransform(r, 0, 0, r, 0, 0);
  };
  fit();
  addEventListener("resize", fit);

  // 층: {x(왼쪽), w, y(아래에서부터 층 번호), c}
  const layers = [{ x: (W - START_W) / 2, w: START_W, n: 0, c: 0 }];
  let mover = null;
  const falls = []; // 잘려서 떨어지는 조각
  const texts = [];
  const sparks = [];
  let perfect = 0;
  let perfects = 0;
  let score = 0;
  let over = false;
  let endAt = 0;
  let camY = 0; // 화면이 따라 올라감
  let shake = 0;
  let flash = 0;
  const speedOf = (n) => Math.min(430, 150 + n * 9);
  function spawn() {
    const top = layers[layers.length - 1];
    const n = top.n + 1;
    const fromLeft = n % 2 === 1;
    mover = { x: fromLeft ? -top.w : W, w: top.w, n, c: n % COLORS.length, dir: fromLeft ? 1 : -1, v: speedOf(n) };
  }
  spawn();

  function place() {
    if (over || !mover) return;
    w.querySelector("[data-tip]")?.remove();
    const top = layers[layers.length - 1];
    const m = mover;
    let left = Math.max(m.x, top.x);
    let right = Math.min(m.x + m.w, top.x + top.w);
    const now = performance.now();
    if (right - left <= 0) { // 다 빗나감 → 끝
      falls.push({ x: m.x, w: m.w, n: m.n, c: m.c, vy: 0, vx: m.dir * 60, rot: 0, vr: m.dir * 2, y: 0 });
      mover = null;
      over = true;
      endAt = now;
      shake = 14;
      sound?.stopBgm();
      sound?.end();
      return;
    }
    if (Math.abs(m.x - top.x) <= PERFECT) { // 완벽: 딱 맞춤
      left = top.x;
      right = top.x + top.w;
      perfect++;
      perfects++;
      let grow = 0;
      if (perfect % 3 === 0) grow = Math.min(12, START_W - (right - left)); // 3연속이면 조금 넓어짐
      left -= grow / 2;
      right += grow / 2;
      flash = now;
      sound?.combo(Math.min(perfect, 6));
      texts.push({ text: perfect >= 2 ? `완벽! ×${perfect}` : "완벽!", at: now, n: m.n, x: (left + right) / 2, color: "#ff5d8f" });
      if (grow > 0) texts.push({ text: "넓어졌어요!", at: now + 150, n: m.n + 1, x: (left + right) / 2, color: "#3aa0ff" });
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        sparks.push({ x: (left + right) / 2 + Math.cos(a) * (right - left) * 0.45, n: m.n, oy: 0, vx: Math.cos(a) * 160, vy: -Math.abs(Math.sin(a)) * 260 - 60, life: 0.7, age: 0 });
      }
      navigator.vibrate?.(16);
    } else {
      perfect = 0;
      sound?.land(0.9);
      // 잘린 조각
      if (m.x < left) falls.push({ x: m.x, w: left - m.x, n: m.n, c: m.c, vy: 0, vx: -80, rot: 0, vr: -2.5, y: 0 });
      if (m.x + m.w > right) falls.push({ x: right, w: m.x + m.w - right, n: m.n, c: m.c, vy: 0, vx: 80, rot: 0, vr: 2.5, y: 0 });
      navigator.vibrate?.(8);
    }
    layers.push({ x: left, w: right - left, n: m.n, c: m.c, land: now });
    score = layers.length - 1;
    spawn();
  }
  const onDown = (ev) => {
    if (ev.target.closest("[data-x],[data-mute],.rg-result")) return;
    place();
  };
  w.addEventListener("pointerdown", onDown);

  // ---------- 그리기 ----------
  function cake(c, x, yTop, wd, ci, squash = 0) {
    const [base, cream] = COLORS[ci];
    const h = LH * (1 - squash);
    c.fillStyle = base;
    c.beginPath();
    c.roundRect(x, yTop + (LH - h), wd, h, 6);
    c.fill();
    c.fillStyle = "rgba(0,0,0,.08)";
    c.fillRect(x, yTop + LH - 6, wd, 6);
    // 크림 (위쪽 + 흘러내린 방울)
    c.fillStyle = cream;
    c.beginPath();
    c.roundRect(x - 2, yTop + (LH - h) - 3, wd + 4, 10, 5);
    c.fill();
    for (let d = x + 10; d < x + wd - 8; d += 22) {
      const dh = 6 + ((d * 7) % 9);
      c.beginPath();
      c.roundRect(d, yTop + (LH - h) + 4, 9, dh, 4.5);
      c.fill();
    }
    // 스프링클
    const cols = ["#ff5d8f", "#ffd23f", "#4fc3f7", "#7ed957"];
    for (let s = x + 8, i = 0; s < x + wd - 6; s += 17, i++) {
      c.fillStyle = cols[i % 4];
      c.fillRect(s, yTop + (LH - h) - 1 + (i % 2) * 2, 5, 2);
    }
  }
  let last = performance.now();
  let raf = 0;
  function frame(now) {
    if (endAt && now - endAt > 1400) return finish();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (mover && !over) {
      mover.x += mover.dir * mover.v * dt;
      const top = layers[layers.length - 1];
      const lo = top.x - mover.w - 40;
      const hi = top.x + top.w + 40;
      if (mover.x > hi) {
        mover.x = hi;
        mover.dir = -1;
      }
      if (mover.x < lo) {
        mover.x = lo;
        mover.dir = 1;
      }
    }
    const topN = layers[layers.length - 1].n;
    const wantCam = Math.max(0, (topN + 1) * LH - VH * 0.42 / k);
    camY += (wantCam - camY) * Math.min(1, dt * 6);
    shake *= 0.86;
    // 하늘: 높이에 따라 낮 → 노을 → 밤
    const t = Math.min(1, topN / 60);
    const mix = (a, b, u) => a.map((v, i) => Math.round(v + (b[i] - v) * u));
    const skyTop = t < 0.5 ? mix([150, 210, 255], [255, 160, 150], t * 2) : mix([255, 160, 150], [30, 30, 70], (t - 0.5) * 2);
    const skyBot = t < 0.5 ? mix([255, 240, 220], [255, 210, 170], t * 2) : mix([255, 210, 170], [70, 60, 120], (t - 0.5) * 2);
    const sky = g.createLinearGradient(0, 0, 0, VH);
    sky.addColorStop(0, `rgb(${skyTop})`);
    sky.addColorStop(1, `rgb(${skyBot})`);
    g.fillStyle = sky;
    g.fillRect(0, 0, VW, VH);
    if (t > 0.6) { // 별
      g.fillStyle = `rgba(255,255,255,${(t - 0.6) * 2})`;
      for (let i = 0; i < 40; i++) {
        const sx = (i * 97) % VW;
        const sy = ((i * 53 + camY * 0.2) % VH);
        g.fillRect(sx, sy, 2, 2);
      }
    }
    g.save();
    if (shake > 0.4) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    g.translate((VW - W * k) / 2, 0);
    g.scale(k, k);
    const ground = VH / k - 60; // 접시 높이 (화면 좌표, 카메라 전)
    const yOf = (n) => ground - (n + 1) * LH + camY;
    // 접시
    g.fillStyle = "#fff";
    g.beginPath();
    g.ellipse(W / 2, ground + camY + 8, START_W * 0.75, 14, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(0,0,0,.08)";
    g.beginPath();
    g.ellipse(W / 2, ground + camY + 12, START_W * 0.7, 8, 0, 0, Math.PI * 2);
    g.fill();
    // 층
    for (const L of layers) {
      const y = yOf(L.n);
      if (y > VH / k + LH || y < -LH * 2) continue;
      let sq = 0;
      if (L.land) {
        const u = (now - L.land) / 220;
        if (u < 1) sq = Math.sin(u * Math.PI) * 0.18;
        else L.land = 0;
      }
      cake(g, L.x, y, L.w, L.c, sq);
    }
    // 완벽 반짝 테두리
    if (flash && now - flash < 300) {
      const top = layers[layers.length - 1];
      const u = (now - flash) / 300;
      g.strokeStyle = `rgba(255,255,255,${1 - u})`;
      g.lineWidth = 4;
      g.beginPath();
      g.roundRect(top.x - 6 - u * 10, yOf(top.n) - 6 - u * 6, top.w + 12 + u * 20, LH + 12 + u * 12, 10);
      g.stroke();
    }
    // 움직이는 층
    if (mover) cake(g, mover.x, yOf(mover.n), mover.w, mover.c);
    // 떨어지는 조각
    for (let i = falls.length - 1; i >= 0; i--) {
      const F = falls[i];
      F.vy += 1400 * dt;
      F.y += F.vy * dt;
      F.x += F.vx * dt;
      F.rot += F.vr * dt;
      const y = yOf(F.n) + F.y;
      if (y > VH / k + 200) {
        falls.splice(i, 1);
        continue;
      }
      g.save();
      g.translate(F.x + F.w / 2, y + LH / 2);
      g.rotate(F.rot);
      cake(g, -F.w / 2, -LH / 2, F.w, F.c);
      g.restore();
    }
    // 반짝이
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      if (s.age > s.life) {
        sparks.splice(i, 1);
        continue;
      }
      s.vy += 600 * dt;
      s.x += s.vx * dt;
      s.oy += s.vy * dt;
      g.globalAlpha = 1 - s.age / s.life;
      g.fillStyle = i % 2 ? "#fff" : "#ffd23f";
      g.beginPath();
      g.arc(s.x, yOf(s.n) + s.oy, 3.5, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    // 글자
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let i = texts.length - 1; i >= 0; i--) {
      const T = texts[i];
      const u = (now - T.at) / 900;
      if (u > 1) {
        texts.splice(i, 1);
        continue;
      }
      if (u < 0) continue;
      g.globalAlpha = 1 - Math.max(0, u - 0.6) / 0.4;
      g.font = `900 ${Math.round(22 * (u < 0.12 ? 0.6 + u * 3.3 : 1))}px system-ui, sans-serif`;
      g.lineWidth = 5;
      g.strokeStyle = "#fff";
      g.fillStyle = T.color;
      const y = yOf(T.n) - 26 - u * 36;
      g.strokeText(T.text, T.x, y);
      g.fillText(T.text, T.x, y);
      g.globalAlpha = 1;
    }
    g.restore();
    if (endAt) {
      g.fillStyle = "rgba(40,20,40,.35)";
      g.fillRect(0, 0, VW, VH);
      g.font = "900 52px system-ui, sans-serif";
      g.textAlign = "center";
      g.lineWidth = 8;
      g.strokeStyle = "#fff";
      g.fillStyle = "#ff5d8f";
      g.strokeText("끝!", VW / 2, VH * 0.4);
      g.fillText("끝!", VW / 2, VH * 0.4);
    }
    w.querySelector("[data-s]").textContent = score;
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function finish() {
    stop();
    done({ score: score * 10 + perfects * 5, lines: [`${score}층 쌓았어요`, `완벽 ${perfects}번`] });
  }
  function stop() {
    over = true;
    cancelAnimationFrame(raf);
    sound?.stopBgm();
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onDown);
  }
  return stop;
}
