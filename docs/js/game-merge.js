/* 커플 게임 · 과일 퐁당: 과일을 떨어뜨려 같은 과일끼리 부딪히면 한 단계 큰 과일로 (8단계: 체리 → … → 수박)
 * 손맛: 얼굴 있는 과일(직접 그림), 합쳐질 때 통통 튀며 커지고 반짝이·점수 글자·연속 합체·큰 과일은 화면 흔들림,
 * 떨어뜨림·닿음·뽁 효과음 + 배경 음악(game-sound.js). 과일이 빨간 선 위에 2초 넘게 있으면 끝.
 * 참고 메모: tools/game/REFERENCE_NOTES.md   ·   play(w, {done, sound}) → 그만둘 때 부를 함수 */

const W = 400; // 통 안쪽 크기 (논리 좌표)
const H = 560;
const TOP = 118; // 빨간 선
const FRUITS = [ // 이름 · 반지름 · 색 · 진한 색 · 꾸밈
  { name: "체리", r: 22, c: "#ef3b55", d: "#a81f36", deco: "cherry" },
  { name: "딸기", r: 30, c: "#ff5d6c", d: "#c4303f", deco: "berry" },
  { name: "귤", r: 39, c: "#ffa52e", d: "#d77a08", deco: "leaf" },
  { name: "사과", r: 49, c: "#ff5243", d: "#c32a1f", deco: "leaf" },
  { name: "배", r: 60, c: "#e9d96b", d: "#b3a23a", deco: "stem" },
  { name: "복숭아", r: 72, c: "#ffb3a4", d: "#e27b69", deco: "leaf" },
  { name: "멜론", r: 86, c: "#aee082", d: "#6ea84a", deco: "net" },
  { name: "수박", r: 102, c: "#41b04c", d: "#20702a", deco: "stripe" },
];
const POINTS = [0, 3, 6, 10, 15, 21, 28, 36]; // 합쳐서 생긴 과일 점수
const G = 1500;

export function play(w, { done, sound }) {
  sound?.bgm("fruit");
  w.insertAdjacentHTML("beforeend", `<div class="mg-top"><div class="mg-bub"><small>점수</small><b data-s>0</b></div>
      <div class="mg-bub"><small>다음</small><canvas data-n width="80" height="80"></canvas></div></div>
    <canvas class="mg-canvas"></canvas>
    <div class="mg-ladder" data-ladder></div>`);
  const cv = w.querySelector(".mg-canvas");
  const g = cv.getContext("2d");
  let scale = 1;
  let ox = 0;
  const fit = () => {
    const r = devicePixelRatio || 1;
    scale = Math.min((innerWidth - 16) / W, (innerHeight - 170) / H);
    cv.style.width = `${W * scale}px`;
    cv.style.height = `${H * scale}px`;
    cv.width = Math.round(W * scale * r);
    cv.height = Math.round(H * scale * r);
    g.setTransform(scale * r, 0, 0, scale * r, 0, 0);
    ox = cv.getBoundingClientRect().left;
  };
  fit();
  addEventListener("resize", fit);

  // ---------- 과일 그리기 (얼굴 있는 동그라미) ----------
  function drawFruit(c, x, y, lv, { sx = 1, sy = 1, happy = false, alpha = 1, worry = false } = {}) {
    const F = FRUITS[lv];
    const r = F.r;
    c.save();
    c.globalAlpha = alpha;
    c.translate(x, y);
    c.scale(sx, sy);
    const gr = c.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
    gr.addColorStop(0, "#ffffff");
    gr.addColorStop(0.18, F.c);
    gr.addColorStop(1, F.d);
    c.fillStyle = gr;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    if (F.deco === "stripe") { // 수박 줄무늬
      c.save();
      c.clip();
      c.strokeStyle = "rgba(20,70,25,.55)";
      c.lineWidth = r * 0.12;
      for (const k of [-0.55, -0.18, 0.18, 0.55]) {
        c.beginPath();
        for (let t = -1; t <= 1.001; t += 0.1) {
          const yy = t * r;
          const xx = k * r * Math.cos(t * 1.2) + Math.sin(t * 9) * r * 0.04;
          if (t === -1) c.moveTo(xx, yy);
          else c.lineTo(xx, yy);
        }
        c.stroke();
      }
      c.restore();
    }
    if (F.deco === "net") { // 멜론 그물
      c.save();
      c.clip();
      c.strokeStyle = "rgba(255,255,240,.45)";
      c.lineWidth = 2;
      for (let k = -4; k <= 4; k++) {
        c.beginPath();
        c.moveTo(k * r * 0.28 - r, -r);
        c.lineTo(k * r * 0.28 + r, r);
        c.moveTo(k * r * 0.28 + r, -r);
        c.lineTo(k * r * 0.28 - r, r);
        c.stroke();
      }
      c.restore();
    }
    if (F.deco === "berry") { // 딸기 씨
      c.fillStyle = "rgba(255,240,150,.9)";
      for (const [a, b] of [[-0.45, 0.1], [0, 0.45], [0.45, 0.1], [-0.25, -0.35], [0.28, -0.32], [-0.5, 0.5], [0.5, 0.5]]) {
        c.beginPath();
        c.ellipse(a * r, b * r, r * 0.05, r * 0.08, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.lineWidth = Math.max(2, r * 0.07);
    c.strokeStyle = F.d;
    c.beginPath();
    c.arc(0, 0, r - c.lineWidth / 2, 0, Math.PI * 2);
    c.stroke();
    // 윗부분: 꼭지·잎
    c.lineCap = "round";
    if (F.deco === "cherry") {
      c.strokeStyle = "#6b8f2a";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, -r * 0.85);
      c.quadraticCurveTo(r * 0.3, -r * 1.5, r * 0.7, -r * 1.55);
      c.stroke();
    } else if (F.deco === "berry") {
      c.fillStyle = "#4fa83a";
      for (const a of [-0.9, -0.3, 0.3, 0.9]) {
        c.beginPath();
        c.ellipse(Math.sin(a) * r * 0.35, -r * 0.92, r * 0.28, r * 0.1, a, 0, Math.PI * 2);
        c.fill();
      }
    } else if (F.deco === "leaf" || F.deco === "stem") {
      c.strokeStyle = "#7a5230";
      c.lineWidth = Math.max(3, r * 0.07);
      c.beginPath();
      c.moveTo(0, -r * 0.88);
      c.lineTo(r * 0.06, -r * 1.12);
      c.stroke();
      if (F.deco === "leaf") {
        c.fillStyle = "#58b046";
        c.beginPath();
        c.ellipse(r * 0.26, -r * 1.02, r * 0.24, r * 0.1, -0.5, 0, Math.PI * 2);
        c.fill();
      }
    }
    // 하이라이트
    c.fillStyle = "rgba(255,255,255,.45)";
    c.beginPath();
    c.ellipse(-r * 0.42, -r * 0.45, r * 0.18, r * 0.11, -0.7, 0, Math.PI * 2);
    c.fill();
    // 얼굴
    const ey = r * 0.02;
    const ex = r * 0.3;
    const es = Math.max(2.2, r * 0.085);
    c.fillStyle = "#2b1d18";
    c.strokeStyle = "#2b1d18";
    c.lineWidth = Math.max(1.8, r * 0.05);
    if (happy) { // ^ ^
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(s * ex, ey + es * 0.6, es * 1.1, Math.PI * 1.15, Math.PI * 1.85);
        c.stroke();
      }
    } else {
      for (const s of [-1, 1]) {
        c.beginPath();
        c.ellipse(s * ex, ey, es * 0.8, es * (worry ? 0.6 : 1.1), 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#fff";
        c.beginPath();
        c.arc(s * ex - es * 0.25, ey - es * 0.4, es * 0.3, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#2b1d18";
      }
    }
    c.beginPath(); // 입
    if (worry) c.arc(0, ey + r * 0.32, r * 0.1, Math.PI * 1.15, Math.PI * 1.85);
    else c.arc(0, ey + r * 0.12, r * (happy ? 0.16 : 0.11), Math.PI * 0.15, Math.PI * 0.85);
    c.stroke();
    c.fillStyle = "rgba(255,120,140,.45)"; // 볼
    for (const s of [-1, 1]) {
      c.beginPath();
      c.ellipse(s * r * 0.5, ey + r * 0.2, r * 0.12, r * 0.07, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  // 다음 과일 · 단계표
  const nextCv = w.querySelector("[data-n]");
  const ladder = w.querySelector("[data-ladder]");
  FRUITS.forEach((_, k) => {
    const cc = document.createElement("canvas");
    cc.width = 44;
    cc.height = 48;
    const x = cc.getContext("2d");
    const s = 18 / FRUITS[k].r;
    x.translate(22, 27);
    x.scale(s, s);
    drawFruit(x, 0, 0, k);
    ladder.appendChild(cc);
  });

  // ---------- 상태 ----------
  const bodies = [];
  const parts = []; // 반짝이
  const texts = []; // 점수 글자
  const rings = [];
  let score = 0;
  let biggest = 0;
  let merges = 0;
  let aimX = W / 2;
  const rand = () => (Math.random() < 0.45 ? 0 : Math.random() < 0.6 ? 1 : 2); // 처음 세 과일만
  let cur = rand();
  let next = rand();
  let canDrop = 0;
  let over = false;
  let dangerSince = 0;
  let shake = 0;
  let chain = 0;
  let lastMerge = 0;
  let id = 0;
  const showNext = () => {
    const x = nextCv.getContext("2d");
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, 80, 80);
    const s = 26 / FRUITS[next].r;
    x.translate(40, 44);
    x.scale(s, s);
    drawFruit(x, 0, 0, next);
  };
  showNext();

  const toX = (ev) => Math.max(FRUITS[cur].r, Math.min(W - FRUITS[cur].r, (ev.clientX - ox) / scale));
  const onMove = (ev) => {
    if (ev.target.closest("[data-x],[data-mute],.rg-result")) return;
    aimX = toX(ev);
  };
  const onUp = (ev) => {
    if (over || ev.target.closest("[data-x],[data-mute],.rg-result")) return;
    const now = performance.now();
    if (now < canDrop) return;
    aimX = toX(ev);
    bodies.push({ id: id++, x: aimX, y: TOP - FRUITS[cur].r - 8, vx: 0, vy: 60, lv: cur, born: now, pop: 0, sq: 0 });
    cur = next;
    next = rand();
    showNext();
    canDrop = now + 420;
    sound?.drop();
    navigator.vibrate?.(5);
  };
  w.addEventListener("pointerdown", onMove);
  w.addEventListener("pointermove", onMove);
  w.addEventListener("pointerup", onUp);

  function burst(x, y, lv, n) {
    const F = FRUITS[lv];
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 260 + lv * 20;
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, life: 0.55 + Math.random() * 0.35, age: 0,
        size: 3 + Math.random() * 4 + lv * 0.6, color: k % 3 ? F.c : "#fff8d6", star: k % 2 === 0 });
    }
  }

  function step(h, now) {
    for (const b of bodies) {
      b.vy += G * h;
      b.x += b.vx * h;
      b.y += b.vy * h;
    }
    const merge = [];
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        const ra = FRUITS[a.lv].r;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          const rb = FRUITS[b.lv].r;
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const dd = dx * dx + dy * dy;
          const min = ra + rb;
          if (dd >= min * min) continue;
          const d = Math.sqrt(dd) || 0.01;
          dx /= d;
          dy /= d;
          if (a.lv === b.lv && !a.gone && !b.gone) {
            a.gone = b.gone = true;
            merge.push([a, b]);
            continue;
          }
          const ma = ra * ra;
          const mb = rb * rb;
          const ov = min - d;
          a.x -= dx * ov * (mb / (ma + mb));
          a.y -= dy * ov * (mb / (ma + mb));
          b.x += dx * ov * (ma / (ma + mb));
          b.y += dy * ov * (ma / (ma + mb));
          const vn = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
          if (vn < 0) {
            if (it === 0 && vn < -260) { // 세게 부딪히면 톡
              sound?.land(Math.min(1, -vn / 900));
              a.sq = Math.max(a.sq, Math.min(0.18, -vn / 3500));
              b.sq = Math.max(b.sq, Math.min(0.18, -vn / 3500));
            }
            const jimp = (-(1 + 0.18) * vn) / (1 / ma + 1 / mb);
            a.vx -= (jimp / ma) * dx;
            a.vy -= (jimp / ma) * dy;
            b.vx += (jimp / mb) * dx;
            b.vy += (jimp / mb) * dy;
          }
        }
      }
      for (const b of bodies) {
        const r = FRUITS[b.lv].r;
        if (b.x < r) {
          b.x = r;
          b.vx = Math.abs(b.vx) * 0.25;
        }
        if (b.x > W - r) {
          b.x = W - r;
          b.vx = -Math.abs(b.vx) * 0.25;
        }
        if (b.y > H - r) {
          if (it === 0 && b.vy > 300) { // 바닥에 착
            sound?.land(Math.min(1, b.vy / 1200));
            b.sq = Math.max(b.sq, Math.min(0.22, b.vy / 3000));
          }
          b.y = H - r;
          b.vy = -Math.abs(b.vy) * 0.18;
          b.vx *= 0.95;
        }
      }
    }
    for (const b of bodies) {
      b.vx *= 0.995;
      b.vy *= 0.999;
    }
    for (const [a, b] of merge) {
      bodies.splice(bodies.indexOf(a), 1);
      bodies.splice(bodies.indexOf(b), 1);
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      merges++;
      chain = now - lastMerge < 900 ? chain + 1 : 1;
      lastMerge = now;
      let gain;
      if (a.lv === FRUITS.length - 1) { // 수박 두 개 → 펑 하고 사라지며 큰 보너스
        gain = 100;
        burst(x, y, a.lv, 40);
        shake = 14;
        sound?.big();
      } else {
        const lv = a.lv + 1;
        gain = POINTS[lv] * (chain > 1 ? chain : 1);
        biggest = Math.max(biggest, lv);
        bodies.push({ id: id++, x, y, vx: (a.vx + b.vx) / 2, vy: Math.min(a.vy, b.vy) / 2, lv, born: now - 2000, pop: now, sq: 0 });
        burst(x, y, lv, 10 + lv * 3);
        if (lv >= 5) shake = Math.max(shake, 4 + lv);
        if (lv === FRUITS.length - 1) {
          sound?.fanfare();
          texts.push({ x: W / 2, y: H * 0.35, text: "수박이다! 🍉", at: now, big: true });
        } else sound?.pop(lv, chain);
      }
      score += gain;
      rings.push({ x, y, r: FRUITS[Math.min(a.lv + 1, FRUITS.length - 1)].r, at: now });
      texts.push({ x, y: y - 10, text: `+${gain}`, at: now });
      if (chain >= 2) {
        texts.push({ x, y: y - 40, text: `${chain}연속!`, at: now, combo: true });
        if (chain >= 3) sound?.combo(chain);
      }
      navigator.vibrate?.(12);
    }
    for (const p of parts) {
      p.age += h;
      p.vy += 700 * h;
      p.x += p.vx * h;
      p.y += p.vy * h;
      p.vx *= 0.98;
    }
  }

  function star(c, x, y, r) {
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
    c.fill();
  }

  let last = performance.now();
  let raf = 0;
  let endAt = 0;
  function frame(now) {
    if (endAt && now - endAt > 1300) return finish();
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!endAt) {
      while (dt > 0) {
        const h = Math.min(1 / 120, dt);
        step(h, now);
        dt -= h;
      }
    }
    const danger = bodies.some((b) => now - b.born > 1200 && b.y - FRUITS[b.lv].r < TOP && Math.abs(b.vy) < 120);
    if (danger) {
      if (!dangerSince) sound?.warn();
      dangerSince ||= now;
    } else dangerSince = 0;
    if (!endAt && dangerSince && now - dangerSince > 2000) { // 끝: 흔들고 잠깐 보여 준 뒤 결과
      endAt = now;
      over = true;
      shake = 16;
      sound?.stopBgm();
      sound?.end();
    }
    shake *= 0.88;
    g.save();
    g.clearRect(0, 0, W, H);
    if (shake > 0.5) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    // 통 안쪽 (유리병 느낌)
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#fff8ec");
    bg.addColorStop(1, "#ffe9cf");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(255,255,255,.35)";
    g.fillRect(10, 0, 14, H);
    // 빨간 선
    g.strokeStyle = dangerSince ? `rgba(239,68,68,${0.55 + 0.45 * Math.sin(now / 70)})` : "rgba(239,68,68,.3)";
    g.setLineDash([10, 8]);
    g.lineWidth = dangerSince ? 3 : 2;
    g.beginPath();
    g.moveTo(0, TOP);
    g.lineTo(W, TOP);
    g.stroke();
    g.setLineDash([]);
    // 구름 친구가 다음에 떨어뜨릴 과일을 들고 있음
    const ax = Math.max(FRUITS[cur].r, Math.min(W - FRUITS[cur].r, aimX));
    const ready = now >= canDrop && !over;
    if (ready) {
      g.strokeStyle = "rgba(0,0,0,.08)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(ax, TOP);
      g.lineTo(ax, H);
      g.stroke();
    }
    const hy = TOP - FRUITS[cur].r - 8; // 들고 있는 과일 자리 = 떨어지는 자리
    const cy = hy - FRUITS[cur].r - 12 + Math.sin(now / 400) * 3;
    g.fillStyle = "#ffffff";
    for (const [dx, dy, rr] of [[-22, 4, 16], [0, -4, 20], [22, 4, 16], [0, 8, 16]]) {
      g.beginPath();
      g.arc(ax + dx, cy + dy, rr, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#3b2a20";
    g.beginPath();
    g.arc(ax - 7, cy + 2, 2.6, 0, Math.PI * 2);
    g.arc(ax + 7, cy + 2, 2.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(255,130,150,.5)";
    g.beginPath();
    g.ellipse(ax - 14, cy + 8, 4, 2.5, 0, 0, Math.PI * 2);
    g.ellipse(ax + 14, cy + 8, 4, 2.5, 0, 0, Math.PI * 2);
    g.fill();
    drawFruit(g, ax, hy, cur, { alpha: ready ? 1 : 0.35 });
    // 과일
    for (const b of bodies) {
      b.sq *= 0.85;
      let s = 1;
      if (b.pop) { // 새로 생긴 과일: 통통 튀며 커짐
        const t = (now - b.pop) / 380;
        if (t < 1) s = 0.55 + 0.45 * t + Math.sin(t * Math.PI) * 0.25;
        else b.pop = 0;
      }
      drawFruit(g, b.x, b.y, b.lv, { sx: s * (1 + b.sq), sy: s * (1 - b.sq), happy: b.pop || now - b.born < 0, worry: !!dangerSince && b.y - FRUITS[b.lv].r < TOP + 30, alpha: endAt ? 0.75 : 1 });
    }
    // 고리 · 반짝이 · 글자
    for (let k = rings.length - 1; k >= 0; k--) {
      const R = rings[k];
      const t = (now - R.at) / 350;
      if (t > 1) {
        rings.splice(k, 1);
        continue;
      }
      g.strokeStyle = `rgba(255,255,255,${0.9 * (1 - t)})`;
      g.lineWidth = 6 * (1 - t) + 1;
      g.beginPath();
      g.arc(R.x, R.y, R.r * (0.9 + t * 0.6), 0, Math.PI * 2);
      g.stroke();
    }
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      if (p.age > p.life) {
        parts.splice(k, 1);
        continue;
      }
      g.globalAlpha = 1 - p.age / p.life;
      g.fillStyle = p.color;
      const sz = p.size * (1 - (p.age / p.life) * 0.6);
      if (p.star) star(g, p.x, p.y, sz * 1.3);
      else {
        g.beginPath();
        g.arc(p.x, p.y, sz * 0.7, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let k = texts.length - 1; k >= 0; k--) {
      const T = texts[k];
      const t = (now - T.at) / (T.big ? 1400 : 800);
      if (t > 1) {
        texts.splice(k, 1);
        continue;
      }
      const pop = t < 0.15 ? 0.6 + t * 2.7 : 1;
      g.globalAlpha = 1 - Math.max(0, t - 0.6) / 0.4;
      g.font = `900 ${Math.round((T.big ? 34 : T.combo ? 20 : 17) * pop)}px system-ui, sans-serif`;
      g.lineWidth = 5;
      g.strokeStyle = "#fff";
      g.fillStyle = T.combo ? "#ff6a3d" : T.big ? "#2f8a3a" : "#5a3a24";
      const y = T.y - t * 40;
      g.strokeText(T.text, T.x, y);
      g.fillText(T.text, T.x, y);
      g.globalAlpha = 1;
    }
    if (endAt) {
      g.fillStyle = "rgba(59,42,32,.35)";
      g.fillRect(0, 0, W, H);
      g.font = "900 46px system-ui, sans-serif";
      g.lineWidth = 8;
      g.strokeStyle = "#fff";
      g.fillStyle = "#e0453a";
      g.strokeText("끝!", W / 2, H * 0.45);
      g.fillText("끝!", W / 2, H * 0.45);
    }
    g.restore();
    w.querySelector("[data-s]").textContent = score.toLocaleString();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function finish() {
    stop();
    done({ score, lines: [`가장 큰 과일 ${FRUITS[biggest].name}`, `합친 횟수 ${merges}번`] });
  }
  function stop() {
    over = true;
    cancelAnimationFrame(raf);
    sound?.stopBgm();
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onMove);
    w.removeEventListener("pointermove", onMove);
    w.removeEventListener("pointerup", onUp);
  }
  return stop;
}
