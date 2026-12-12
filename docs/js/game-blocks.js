/* 커플 게임 · 디저트 블록: 8×8 판에 아래 조각 3개를 끌어다 놓기. 가로·세로 줄이 꽉 차면 팡!
 * 세 조각을 다 놓으면 새 조각 3개. 남은 조각 중 어느 것도 놓을 자리가 없으면 끝. 돌리기 없음, 시간 제한 없음.
 * 손맛: 끌 때 놓일 자리 미리 보기·터질 줄 반짝, 놓으면 쏙, 줄이 터지면 조각·점수 글자·콤보 글자·여러 줄이면 흔들림 + 소리·배경 음악
 * play(w, {done, sound}) → 그만둘 때 부를 함수 */

const N = 8;
const COLORS = [ // 마카롱 색: 겉 · 밝은 쪽 · 진한 테두리
  ["#ff9fb5", "#ffd1dc", "#e0607e"], ["#ffcf7a", "#ffe9bd", "#e0a030"], ["#9fd8a8", "#d3f2d8", "#5aa868"],
  ["#a9c8ff", "#d8e6ff", "#5e86d6"], ["#c9a8f0", "#e8dbfb", "#8f64c9"], ["#ffb38a", "#ffdcc8", "#e07a45"],
];
const SHAPES = [ // [열, 행] 칸 목록
  [[0, 0]], [[0, 0], [1, 0]], [[0, 0], [0, 1]], [[0, 0], [1, 0], [2, 0]], [[0, 0], [0, 1], [0, 2]],
  [[0, 0], [1, 0], [0, 1]], [[0, 0], [1, 0], [1, 1]], [[0, 0], [0, 1], [1, 1]], [[1, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [2, 0], [3, 0]], [[0, 0], [0, 1], [0, 2], [0, 3]],
  [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
  [[0, 0], [0, 1], [0, 2], [1, 2]], [[1, 0], [1, 1], [1, 2], [0, 2]], [[0, 0], [1, 0], [2, 0], [0, 1]], [[0, 0], [1, 0], [2, 0], [2, 1]],
  [[0, 0], [1, 0], [2, 0], [1, 1]], [[1, 0], [2, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [1, 1], [2, 1]],
  [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]], [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]],
  // 십자가 ✚ (잘 나오게 두 번)
  [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]], [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],
  // ㅗ ㅏ ㅓ (ㅜ는 위에)
  [[1, 0], [0, 1], [1, 1], [2, 1]], [[0, 0], [0, 1], [1, 1], [0, 2]], [[1, 0], [0, 1], [1, 1], [1, 2]],
  // 세로 S·Z
  [[0, 0], [0, 1], [1, 1], [1, 2]], [[1, 0], [0, 1], [1, 1], [0, 2]],
  // 나머지 ㄱ·ㄴ 방향
  [[0, 0], [1, 0], [0, 1], [0, 2]], [[0, 0], [1, 0], [1, 1], [1, 2]], [[0, 0], [0, 1], [1, 1], [2, 1]], [[2, 0], [0, 1], [1, 1], [2, 1]],
  // 큰 ㄱ (3×3 모서리) 네 방향
  [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]], [[0, 0], [1, 0], [2, 0], [0, 1], [0, 2]], [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]], [[2, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  // ㄷ 모양 · 세로 2×3
  [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]], [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1]], [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]],
];

export function play(w, { done, sound }) {
  sound?.bgm("blocks");
  w.insertAdjacentHTML("beforeend", `<canvas class="bk-canvas"></canvas>
    <div class="bk-hud"><small>점수</small><b data-s>0</b></div>`);
  const cv = w.querySelector("canvas");
  const g = cv.getContext("2d");
  let W = 0;
  let H = 0;
  let cell = 40;
  let bx = 0;
  let by = 0;
  let trayY = 0;
  const fit = () => {
    const r = devicePixelRatio || 1;
    W = innerWidth;
    H = innerHeight;
    cv.width = W * r;
    cv.height = H * r;
    g.setTransform(r, 0, 0, r, 0, 0);
    const bs = Math.min(W - 24, H * 0.56, 440);
    cell = bs / N;
    bx = (W - bs) / 2;
    by = Math.max(96, H * 0.14);
    trayY = by + bs + Math.max(24, H * 0.05);
  };
  fit();
  addEventListener("resize", fit);

  const board = Array.from({ length: N }, () => Array(N).fill(null)); // 칸 = 색 번호 또는 null
  const pop = Array.from({ length: N }, () => Array(N).fill(0)); // 놓인 시각 (쏙 연출)
  let tray = [];
  let score = 0;
  let combo = 0;
  let bestCombo = 0;
  let lines = 0;
  let over = false;
  let endAt = 0;
  let shake = 0;
  const parts = [];
  const texts = [];
  let banner = null;
  let flashRows = [];
  let flashCols = [];
  let flashAt = 0;

  const fits = (shape, c0, r0) => shape.every(([c, r]) => c0 + c >= 0 && c0 + c < N && r0 + r >= 0 && r0 + r < N && board[r0 + r][c0 + c] == null);
  const anyFit = (shape) => {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (fits(shape, c, r)) return true;
    return false;
  };
  function deal(born = 0) {
    tray = [0, 1, 2].map(() => ({ shape: SHAPES[Math.floor(Math.random() * SHAPES.length)], color: Math.floor(Math.random() * COLORS.length), used: false, born }));
  }
  deal();

  // ---------- 끌기 ----------
  let drag = null; // {i, x, y}
  const traySlot = (i) => ({ x: W * (0.2 + i * 0.3), y: trayY + cell * 1.4 });
  const dims = (shape) => [Math.max(...shape.map((p) => p[0])) + 1, Math.max(...shape.map((p) => p[1])) + 1];
  const LIFT = () => cell * 2.2; // 손가락에 가리지 않게 조각을 손가락 위로 띄움
  function target(d) { // 끌고 있는 조각이 놓일 칸 (왼쪽 위)
    const P = tray[d.i];
    const [cw, ch] = dims(P.shape);
    const left = d.x - (cw * cell) / 2;
    const top = d.y - LIFT() - (ch * cell) / 2;
    const c0 = Math.round((left - bx) / cell);
    const r0 = Math.round((top - by) / cell);
    return fits(P.shape, c0, r0) ? { c0, r0 } : null;
  }
  function willClear(P, c0, r0) {
    const tmp = board.map((row) => row.slice());
    P.shape.forEach(([c, r]) => (tmp[r0 + r][c0 + c] = P.color));
    const rows = [];
    const cols = [];
    for (let i = 0; i < N; i++) {
      if (tmp[i].every((v) => v != null)) rows.push(i);
      if (tmp.every((row) => row[i] != null)) cols.push(i);
    }
    return { rows, cols };
  }
  const onDown = (ev) => {
    if (over || ev.target.closest("[data-x],[data-mute],.rg-result")) return;
    tray.forEach((P, i) => {
      if (P.used) return;
      const s = traySlot(i);
      if (Math.abs(ev.clientX - s.x) < W * 0.15 && Math.abs(ev.clientY - s.y) < cell * 2) drag = { i, x: ev.clientX, y: ev.clientY };
    });
    if (drag) sound?.swap();
  };
  const onMove = (ev) => {
    if (!drag) return;
    drag.x = ev.clientX;
    drag.y = ev.clientY;
  };
  const onUp = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    const tg = target(d);
    if (!tg) {
      sound?.bad();
      return;
    }
    place(d.i, tg.c0, tg.r0);
  };
  w.addEventListener("pointerdown", onDown);
  w.addEventListener("pointermove", onMove);
  w.addEventListener("pointerup", onUp);
  w.addEventListener("pointercancel", onUp);

  function place(i, c0, r0) {
    const P = tray[i];
    const now = performance.now();
    P.used = true;
    P.shape.forEach(([c, r]) => {
      board[r0 + r][c0 + c] = P.color;
      pop[r0 + r][c0 + c] = now;
    });
    score += P.shape.length;
    sound?.land(0.8);
    navigator.vibrate?.(6);
    const { rows, cols } = willClear({ shape: [], color: 0 }, 0, 0);
    const n = rows.length + cols.length;
    if (n) {
      combo++;
      bestCombo = Math.max(bestCombo, combo);
      lines += n;
      const gain = n * 10 * n + (combo > 1 ? combo * 10 : 0);
      score += gain;
      flashRows = rows;
      flashCols = cols;
      flashAt = now;
      const cells = new Set();
      rows.forEach((r) => { for (let c = 0; c < N; c++) cells.add(r * N + c); });
      cols.forEach((c) => { for (let r = 0; r < N; r++) cells.add(r * N + c); });
      let sx = 0;
      let sy = 0;
      cells.forEach((k) => {
        const r = Math.floor(k / N);
        const c = k % N;
        const col = board[r][c];
        sx += c;
        sy += r;
        for (let q = 0; q < 3; q++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 80 + Math.random() * 220;
          parts.push({ x: bx + (c + 0.5) * cell, y: by + (r + 0.5) * cell, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 140, life: 0.6 + Math.random() * 0.3, age: 0, size: cell * (0.16 + Math.random() * 0.14), color: COLORS[col ?? 0][q % 2 ? 1 : 0] });
        }
        board[r][c] = null;
      });
      texts.push({ x: bx + (sx / cells.size + 0.5) * cell, y: by + (sy / cells.size + 0.5) * cell, text: `+${gain}`, at: now });
      if (n >= 2 || combo >= 2) banner = { text: n >= 2 ? `${n}줄 동시!${combo >= 2 ? ` · 콤보 ${combo}` : ""}` : `콤보 ${combo}!`, at: now, color: ["#ff7aa2", "#ffb347", "#7ab8ff", "#b48cff"][Math.min(3, Math.max(n, combo) - 2)] };
      sound?.pop(Math.min(4, n + 1), combo);
      if (n >= 2) {
        shake = 6 + n * 3;
        sound?.combo(n);
      }
      navigator.vibrate?.(n >= 2 ? 25 : 12);
    } else combo = 0;
    // 세 조각을 다 놓아야 새 조각 3개 (봐주기 없이 그냥 뽑음)
    if (tray.every((q) => q.used)) deal(performance.now());
    if (!tray.some((p) => !p.used && anyFit(p.shape))) { // 놓을 곳이 없음 → 끝
      over = true;
      endAt = now;
      shake = 12;
      sound?.stopBgm();
      sound?.end();
    }
  }

  // ---------- 그리기 ----------
  function block(x, y, s, ci, alpha = 1, scale = 1) {
    const [base, light, dark] = COLORS[ci];
    const pad = s * 0.06;
    const ss = (s - pad * 2) * scale;
    const ox = x + (s - ss) / 2;
    const oy = y + (s - ss) / 2;
    g.globalAlpha = alpha;
    g.fillStyle = dark;
    g.beginPath();
    g.roundRect(ox, oy, ss, ss, ss * 0.24);
    g.fill();
    const gr = g.createLinearGradient(ox, oy, ox, oy + ss);
    gr.addColorStop(0, light);
    gr.addColorStop(0.55, base);
    gr.addColorStop(1, base);
    g.fillStyle = gr;
    g.beginPath();
    g.roundRect(ox + ss * 0.05, oy + ss * 0.04, ss * 0.9, ss * 0.84, ss * 0.2);
    g.fill();
    g.fillStyle = "rgba(255,255,255,.55)"; // 반짝
    g.beginPath();
    g.ellipse(ox + ss * 0.32, oy + ss * 0.26, ss * 0.14, ss * 0.08, -0.5, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }
  let last = performance.now();
  let raf = 0;
  function frame(now) {
    if (endAt && now - endAt > 1400) return finish();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    shake *= 0.86;
    g.clearRect(0, 0, W, H);
    g.save();
    if (shake > 0.4) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    // 판
    const bs = cell * N;
    g.fillStyle = "rgba(255,255,255,.55)";
    g.beginPath();
    g.roundRect(bx - 8, by - 8, bs + 16, bs + 16, 16);
    g.fill();
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        g.fillStyle = (r + c) % 2 ? "rgba(214,190,200,.28)" : "rgba(214,190,200,.18)";
        g.beginPath();
        g.roundRect(bx + c * cell + 2, by + r * cell + 2, cell - 4, cell - 4, cell * 0.18);
        g.fill();
      }
    }
    // 미리 보기 (끌고 있을 때)
    let prev = null;
    if (drag) {
      const tg = target(drag);
      if (tg) {
        prev = tg;
        const P = tray[drag.i];
        const { rows, cols } = willClear(P, tg.c0, tg.r0);
        g.fillStyle = "rgba(255,240,180,.45)"; // 터질 줄
        rows.forEach((r) => g.fillRect(bx, by + r * cell, bs, cell));
        cols.forEach((c) => g.fillRect(bx + c * cell, by, cell, bs));
        P.shape.forEach(([c, r]) => block(bx + (tg.c0 + c) * cell, by + (tg.r0 + r) * cell, cell, P.color, 0.35));
      }
    }
    // 놓인 블록
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (board[r][c] == null) continue;
        let sc = 1;
        const u = (now - pop[r][c]) / 220;
        if (u < 1) sc = 0.7 + 0.3 * u + Math.sin(u * Math.PI) * 0.12;
        block(bx + c * cell, by + r * cell, cell, board[r][c], 1, sc);
      }
    }
    // 터진 줄 반짝
    if (flashAt && now - flashAt < 300) {
      const u = (now - flashAt) / 300;
      g.fillStyle = `rgba(255,255,255,${0.8 * (1 - u)})`;
      flashRows.forEach((r) => g.fillRect(bx, by + r * cell, bs, cell));
      flashCols.forEach((c) => g.fillRect(bx + c * cell, by, cell, bs));
    }
    // 아래 조각 3개
    tray.forEach((P, i) => {
      if (P.used || (drag && drag.i === i)) return;
      const s = traySlot(i);
      const [cw, ch] = dims(P.shape);
      const sc = Math.min(0.55, (W * 0.26) / (cw * cell), (cell * 2.6) / (ch * cell));
      const cs = cell * sc;
      const ok = anyFit(P.shape);
      const u = P.born ? Math.min(1, (now - P.born) / 260) : 1; // 새 조각은 쏙 커지며 등장
      const grow = u < 1 ? 0.4 + 0.6 * u + Math.sin(u * Math.PI) * 0.15 : 1;
      P.shape.forEach(([c, r]) => block(s.x - (cw * cs) / 2 + c * cs, s.y - (ch * cs) / 2 + r * cs, cs, P.color, ok ? 1 : 0.35, grow));
    });
    // 끌고 있는 조각 (손가락 위)
    if (drag) {
      const P = tray[drag.i];
      const [cw, ch] = dims(P.shape);
      const left = drag.x - (cw * cell) / 2;
      const top = drag.y - LIFT() - (ch * cell) / 2;
      P.shape.forEach(([c, r]) => block(left + c * cell, top + r * cell, cell, P.color, prev ? 0.95 : 0.75));
    }
    // 조각 · 글자
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      p.age += dt;
      if (p.age > p.life) {
        parts.splice(k, 1);
        continue;
      }
      p.vy += 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.globalAlpha = 1 - p.age / p.life;
      g.fillStyle = p.color;
      g.beginPath();
      g.roundRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size, p.size * 0.3);
      g.fill();
      g.globalAlpha = 1;
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let k = texts.length - 1; k >= 0; k--) {
      const T = texts[k];
      const u = (now - T.at) / 800;
      if (u > 1) {
        texts.splice(k, 1);
        continue;
      }
      g.globalAlpha = 1 - Math.max(0, u - 0.55) / 0.45;
      g.font = `900 ${Math.round(22 * (u < 0.12 ? 0.6 + u * 3.3 : 1))}px system-ui, sans-serif`;
      g.lineWidth = 5;
      g.strokeStyle = "#fff";
      g.fillStyle = "#c2456c";
      g.strokeText(T.text, T.x, T.y - u * 30);
      g.fillText(T.text, T.x, T.y - u * 30);
      g.globalAlpha = 1;
    }
    if (banner) {
      const u = (now - banner.at) / 1000;
      if (u > 1) banner = null;
      else {
        const sc = u < 0.18 ? 0.5 + u * 3.6 : u < 0.28 ? 1.15 - (u - 0.18) * 1.5 : 1;
        g.globalAlpha = 1 - Math.max(0, u - 0.6) / 0.4;
        g.font = `900 ${Math.round(34 * sc)}px system-ui, sans-serif`;
        g.lineWidth = 7;
        g.strokeStyle = "#fff";
        g.fillStyle = banner.color;
        g.strokeText(banner.text, W / 2, by + bs * 0.42);
        g.fillText(banner.text, W / 2, by + bs * 0.42);
        g.globalAlpha = 1;
      }
    }
    if (endAt) {
      g.fillStyle = "rgba(90,50,70,.35)";
      g.fillRect(0, 0, W, H);
      g.font = `900 ${Math.min(30, W / 13)}px system-ui, sans-serif`;
      g.lineWidth = 8;
      g.strokeStyle = "#fff";
      g.fillStyle = "#e0607e";
      g.strokeText("더 놓을 곳이 없어요!", W / 2, by + bs / 2);
      g.fillText("더 놓을 곳이 없어요!", W / 2, by + bs / 2);
    }
    g.restore();
    w.querySelector("[data-s]").textContent = score.toLocaleString();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function finish() {
    stop();
    done({ score, lines: [`지운 줄 ${lines}개`, `최고 콤보 ${bestCombo}`] });
  }
  function stop() {
    over = true;
    cancelAnimationFrame(raf);
    sound?.stopBgm();
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onDown);
    w.removeEventListener("pointermove", onMove);
    w.removeEventListener("pointerup", onUp);
    w.removeEventListener("pointercancel", onUp);
  }
  return stop;
}
