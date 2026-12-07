/* 커플 게임 · 과일 퐁당: 과일을 떨어뜨려 같은 과일끼리 부딪히면 한 단계 큰 과일로 합쳐짐.
 * 직접 만든 작은 물리(동그라미끼리 밀어내기 + 중력)로 돌아감. 과일이 빨간 선 위에 2초 넘게 있으면 끝.
 * play(w, {done}) → 그만둘 때 부를 함수 */

const W = 400; // 통 안쪽 크기 (논리 좌표)
const H = 560;
const TOP = 96; // 떨어뜨리는 높이 (빨간 선)
const FRUITS = [ // 이모지 · 반지름 · 바탕색
  ["🫐", 15, "#c7d2fe"], ["🍒", 20, "#fecaca"], ["🍓", 26, "#fda4af"], ["🍋", 32, "#fef08a"], ["🍊", 39, "#fed7aa"],
  ["🍎", 47, "#fca5a5"], ["🍐", 55, "#d9f99d"], ["🍑", 64, "#fbcfe8"], ["🍍", 74, "#fde68a"], ["🍈", 85, "#bbf7d0"], ["🍉", 98, "#86efac"],
];
const NAMES = ["블루베리", "체리", "딸기", "레몬", "귤", "사과", "배", "복숭아", "파인애플", "멜론", "수박"];
const POINTS = FRUITS.map((_, k) => ((k + 1) * (k + 2)) / 2); // 합쳐서 생긴 과일 점수: 1, 3, 6, 10, …
const G = 1500;

export function play(w, { done }) {
  w.insertAdjacentHTML("beforeend", `<div class="mg-top"><div><small>점수</small><b data-s>0</b></div>
      <div class="mg-next"><small>다음</small><span data-n></span></div></div>
    <canvas class="mg-canvas"></canvas>
    <div class="mg-ladder">${FRUITS.map((f) => `<span>${f[0]}</span>`).join("")}</div>`);
  const cv = w.querySelector(".mg-canvas");
  const g = cv.getContext("2d");
  let scale = 1;
  let ox = 0;
  let oy = 0;
  const fit = () => {
    const r = devicePixelRatio || 1;
    const avail = { w: innerWidth - 16, h: innerHeight - 150 };
    scale = Math.min(avail.w / W, avail.h / H);
    cv.style.width = `${W * scale}px`;
    cv.style.height = `${H * scale}px`;
    cv.width = Math.round(W * scale * r);
    cv.height = Math.round(H * scale * r);
    g.setTransform(scale * r, 0, 0, scale * r, 0, 0);
    const b = cv.getBoundingClientRect();
    ox = b.left;
    oy = b.top;
  };
  fit();
  addEventListener("resize", fit);

  const bodies = [];
  let score = 0;
  let biggest = 0;
  let merges = 0;
  let aimX = W / 2;
  let cur = rand();
  let next = rand();
  let canDrop = 0; // 다음 과일을 떨어뜨릴 수 있는 시각
  let over = false;
  let dangerSince = 0;
  let id = 0;
  const pops = []; // 합쳐질 때 반짝이 효과
  function rand() {
    return Math.floor(Math.random() * 5); // 처음 다섯 과일 중 하나
  }
  const showNext = () => (w.querySelector("[data-n]").textContent = FRUITS[next][0]);
  showNext();

  const toX = (ev) => Math.max(FRUITS[cur][1], Math.min(W - FRUITS[cur][1], (ev.clientX - ox) / scale));
  const onMove = (ev) => {
    if (ev.target.closest("[data-x]")) return;
    aimX = toX(ev);
  };
  const onUp = (ev) => {
    if (over || ev.target.closest("[data-x],.rg-result")) return;
    const now = performance.now();
    if (now < canDrop) return;
    aimX = toX(ev);
    bodies.push({ id: id++, x: aimX, y: TOP - FRUITS[cur][1] - 4, vx: 0, vy: 0, lv: cur, born: now });
    cur = next;
    next = rand();
    showNext();
    canDrop = now + 450;
    navigator.vibrate?.(5);
  };
  w.addEventListener("pointerdown", onMove);
  w.addEventListener("pointermove", onMove);
  w.addEventListener("pointerup", onUp);

  function step(h) {
    for (const b of bodies) {
      b.vy += G * h;
      b.x += b.vx * h;
      b.y += b.vy * h;
    }
    const merge = [];
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        const ra = FRUITS[a.lv][1];
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          const rb = FRUITS[b.lv][1];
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
          const over_ = min - d;
          a.x -= dx * over_ * (mb / (ma + mb));
          a.y -= dy * over_ * (mb / (ma + mb));
          b.x += dx * over_ * (ma / (ma + mb));
          b.y += dy * over_ * (ma / (ma + mb));
          const vn = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
          if (vn < 0) {
            const jimp = (-(1 + 0.15) * vn) / (1 / ma + 1 / mb);
            a.vx -= (jimp / ma) * dx;
            a.vy -= (jimp / ma) * dy;
            b.vx += (jimp / mb) * dx;
            b.vy += (jimp / mb) * dy;
          }
        }
      }
      for (const b of bodies) {
        const r = FRUITS[b.lv][1];
        if (b.x < r) {
          b.x = r;
          b.vx = Math.abs(b.vx) * 0.2;
        }
        if (b.x > W - r) {
          b.x = W - r;
          b.vx = -Math.abs(b.vx) * 0.2;
        }
        if (b.y > H - r) {
          b.y = H - r;
          b.vy = -Math.abs(b.vy) * 0.15;
          b.vx *= 0.96;
        }
      }
    }
    for (const b of bodies) {
      b.vx *= 0.995;
      b.vy *= 0.999;
    }
    // 합치기
    for (const [a, b] of merge) {
      bodies.splice(bodies.indexOf(a), 1);
      bodies.splice(bodies.indexOf(b), 1);
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      merges++;
      if (a.lv === FRUITS.length - 1) {
        score += 200; // 수박 두 개 → 사라지며 보너스
      } else {
        const lv = a.lv + 1;
        score += POINTS[lv];
        biggest = Math.max(biggest, lv);
        bodies.push({ id: id++, x, y, vx: (a.vx + b.vx) / 2, vy: Math.min(a.vy, b.vy) / 2, lv, born: performance.now() - 2000 });
      }
      pops.push({ x, y, r: FRUITS[Math.min(a.lv + 1, FRUITS.length - 1)][1], at: performance.now() });
      navigator.vibrate?.(12);
    }
  }

  function drawFruit(x, y, lv, alpha = 1) {
    const [emo, r, bg] = FRUITS[lv];
    g.globalAlpha = alpha;
    g.fillStyle = bg;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.font = `${Math.round(r * 1.25)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(emo, x, y + r * 0.06);
    g.globalAlpha = 1;
  }

  let last = performance.now();
  let raf = 0;
  function frame(now) {
    if (over) return;
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    while (dt > 0) {
      const h = Math.min(1 / 120, dt);
      step(h);
      dt -= h;
    }
    // 빨간 선 위에 오래 있으면 끝 (막 떨어뜨린 과일은 제외)
    const danger = bodies.some((b) => now - b.born > 1200 && b.y - FRUITS[b.lv][1] < TOP && Math.abs(b.vy) < 120);
    if (danger) dangerSince ||= now;
    else dangerSince = 0;
    if (dangerSince && now - dangerSince > 2000) return end();

    g.clearRect(0, 0, W, H);
    g.fillStyle = "#fff8ee";
    g.fillRect(0, 0, W, H);
    // 빨간 선 (위험할수록 진하게)
    g.strokeStyle = dangerSince ? `rgba(239,68,68,${0.5 + 0.5 * Math.sin(now / 80)})` : "rgba(239,68,68,.35)";
    g.setLineDash([8, 8]);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, TOP);
    g.lineTo(W, TOP);
    g.stroke();
    g.setLineDash([]);
    // 겨누는 선 + 들고 있는 과일
    const ready = now >= canDrop;
    const ax = Math.max(FRUITS[cur][1], Math.min(W - FRUITS[cur][1], aimX));
    g.strokeStyle = "rgba(0,0,0,.12)";
    g.beginPath();
    g.moveTo(ax, TOP);
    g.lineTo(ax, H);
    g.stroke();
    drawFruit(ax, TOP - FRUITS[cur][1] - 6, cur, ready ? 1 : 0.4);
    for (const b of bodies) drawFruit(b.x, b.y, b.lv);
    // 반짝
    for (let k = pops.length - 1; k >= 0; k--) {
      const p = pops[k];
      const t = (now - p.at) / 300;
      if (t > 1) {
        pops.splice(k, 1);
        continue;
      }
      g.strokeStyle = `rgba(255,255,255,${1 - t})`;
      g.lineWidth = 4;
      g.beginPath();
      g.arc(p.x, p.y, p.r * (1 + t * 0.5), 0, Math.PI * 2);
      g.stroke();
    }
    w.querySelector("[data-s]").textContent = score.toLocaleString();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function end() {
    over = true;
    stop();
    done({ score, lines: [`가장 큰 과일 ${FRUITS[biggest][0]} ${NAMES[biggest]}`, `합친 횟수 ${merges}번`] });
  }
  function stop() {
    over = true;
    cancelAnimationFrame(raf);
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onMove);
    w.removeEventListener("pointermove", onMove);
    w.removeEventListener("pointerup", onUp);
  }
  return stop;
}
