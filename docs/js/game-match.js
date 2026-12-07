/* 커플 게임 · 과자 팡팡: 이웃한 과자와 자리를 바꿔 같은 과자 3개 이상을 한 줄로 → 팡! 60초 점수 대결.
 * 4개 이상 맞추면 그 자리에 '줄 과자'(가로 줄 → 가로 한 줄, 세로 줄 → 세로 한 줄을 지움)가 생기고 1초 보너스.
 * 연쇄로 터지면 점수가 2배, 3배…  play(w, {done}) → 그만둘 때 부를 함수 */

const N = 8;
const CELL = 48;
const SIZE = N * CELL;
const SNACKS = [["🍪", "#fde7c8"], ["🍩", "#fbd5e5"], ["🍬", "#d7ecff"], ["🍭", "#f3dcff"], ["🧁", "#ffe0e0"], ["🍫", "#e9dccf"]];
const TIME = 60;

export function play(w, { done }) {
  w.insertAdjacentHTML("beforeend", `<div class="mg-top"><div><small>점수</small><b data-s>0</b></div>
      <div class="m3-time"><small>남은 시간</small><b data-t>${TIME}</b></div><div><small>연쇄</small><b data-c>–</b></div></div>
    <canvas class="mg-canvas m3-canvas"></canvas><p class="m3-tip">과자를 옆으로 밀어서 자리를 바꿔요</p>`);
  const cv = w.querySelector("canvas");
  const g = cv.getContext("2d");
  let scale = 1;
  let ox = 0;
  let oy = 0;
  const fit = () => {
    const r = devicePixelRatio || 1;
    scale = Math.min((innerWidth - 20) / SIZE, (innerHeight - 190) / SIZE);
    cv.style.width = `${SIZE * scale}px`;
    cv.style.height = `${SIZE * scale}px`;
    cv.width = Math.round(SIZE * scale * r);
    cv.height = Math.round(SIZE * scale * r);
    g.setTransform(scale * r, 0, 0, scale * r, 0, 0);
    const b = cv.getBoundingClientRect();
    ox = b.left;
    oy = b.top;
  };
  fit();
  addEventListener("resize", fit);

  const tile = (t) => ({ t, sp: null, dx: 0, dy: 0, k: 1, dying: 0 });
  const grid = [];
  for (let r = 0; r < N; r++) {
    grid.push([]);
    for (let c = 0; c < N; c++) {
      let t;
      do t = Math.floor(Math.random() * SNACKS.length);
      while ((c >= 2 && grid[r][c - 1].t === t && grid[r][c - 2].t === t) || (r >= 2 && grid[r - 1][c].t === t && grid[r - 2][c].t === t));
      grid[r].push(tile(t));
    }
  }
  let score = 0;
  let best = 0; // 가장 긴 연쇄
  let pangs = 0;
  let endAt = 0;
  let busy = false;
  let over = false;
  let sel = null;
  let chain = 0;

  // ---------- 그리기 ----------
  let raf = 0;
  let last = performance.now();
  const moving = () => grid.some((row) => row.some((x) => x && (Math.abs(x.dx) > 0.5 || Math.abs(x.dy) > 0.5 || x.dying)));
  function frame(now) {
    if (over) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const sp = 900 * dt;
    g.clearRect(0, 0, SIZE, SIZE);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        g.fillStyle = (r + c) % 2 ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.1)";
        g.fillRect(c * CELL, r * CELL, CELL, CELL);
      }
    }
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = grid[r][c];
        if (!x) continue;
        x.dx = Math.abs(x.dx) <= sp ? 0 : x.dx - Math.sign(x.dx) * sp;
        x.dy = Math.abs(x.dy) <= sp ? 0 : x.dy - Math.sign(x.dy) * sp;
        if (x.dying) {
          x.k = Math.max(0, x.k - dt * 7);
          if (x.k === 0) grid[r][c] = null;
        }
        const px = c * CELL + CELL / 2 + x.dx;
        const py = r * CELL + CELL / 2 + x.dy;
        const s = x.k * (sel && sel.r === r && sel.c === c ? 1.12 : 1);
        g.fillStyle = SNACKS[x.t][1];
        g.beginPath();
        g.roundRect(px - 21 * s, py - 21 * s, 42 * s, 42 * s, 12 * s);
        g.fill();
        if (x.sp) { // 줄 과자: 줄무늬
          g.strokeStyle = "rgba(255,77,46,.85)";
          g.lineWidth = 3;
          g.beginPath();
          for (const o of [-8, 0, 8]) {
            if (x.sp === "row") {
              g.moveTo(px - 18 * s, py + o * s);
              g.lineTo(px + 18 * s, py + o * s);
            } else {
              g.moveTo(px + o * s, py - 18 * s);
              g.lineTo(px + o * s, py + 18 * s);
            }
          }
          g.stroke();
        }
        g.font = `${Math.round(30 * s)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(SNACKS[x.t][0], px, py + 2);
      }
    }
    if (endAt) {
      const left = Math.max(0, Math.ceil((endAt - now) / 1000));
      w.querySelector("[data-t]").textContent = left;
      w.querySelector(".m3-time").classList.toggle("hurry", left <= 10);
      if (left === 0 && !busy) return finish();
    }
    w.querySelector("[data-s]").textContent = score.toLocaleString();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  const settle = () => new Promise((ok) => {
    const wait = () => (moving() ? requestAnimationFrame(wait) : ok());
    requestAnimationFrame(wait);
  });

  // ---------- 규칙 ----------
  function runs() {
    const out = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N;) {
        const t = grid[r][c]?.t;
        let e = c + 1;
        while (e < N && t != null && grid[r][e]?.t === t) e++;
        if (t != null && e - c >= 3) out.push({ dir: "row", cells: Array.from({ length: e - c }, (_, k) => [r, c + k]) });
        c = e;
      }
    }
    for (let c = 0; c < N; c++) {
      for (let r = 0; r < N;) {
        const t = grid[r][c]?.t;
        let e = r + 1;
        while (e < N && t != null && grid[e][c]?.t === t) e++;
        if (t != null && e - r >= 3) out.push({ dir: "col", cells: Array.from({ length: e - r }, (_, k) => [r + k, c]) });
        r = e;
      }
    }
    return out;
  }
  function hasMove() {
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        for (const [dr, dc] of [[0, 1], [1, 0]]) {
          const r2 = r + dr;
          const c2 = c + dc;
          if (r2 >= N || c2 >= N) continue;
          [grid[r][c], grid[r2][c2]] = [grid[r2][c2], grid[r][c]];
          const ok = runs().length > 0;
          [grid[r][c], grid[r2][c2]] = [grid[r2][c2], grid[r][c]];
          if (ok) return true;
        }
      }
    }
    return false;
  }

  async function resolve(focus) {
    chain = 0;
    for (;;) {
      const rs = runs();
      if (!rs.length) break;
      chain++;
      best = Math.max(best, chain);
      w.querySelector("[data-c]").textContent = chain > 1 ? `${chain}연쇄!` : "–";
      const kill = new Set();
      const make = []; // 새 줄 과자
      for (const run of rs) {
        run.cells.forEach(([r, c]) => kill.add(r * N + c));
        if (run.cells.length >= 4) {
          const at = run.cells.find(([r, c]) => focus && focus.some((f) => f.r === r && f.c === c)) || run.cells[Math.floor(run.cells.length / 2)];
          make.push({ r: at[0], c: at[1], t: grid[at[0]][at[1]].t, sp: run.dir });
          if (endAt) endAt += 1000;
        }
      }
      // 줄 과자가 터지면 그 줄 전체
      const queue = [...kill];
      while (queue.length) {
        const i = queue.pop();
        const x = grid[Math.floor(i / N)][i % N];
        if (!x?.sp) continue;
        for (let k = 0; k < N; k++) {
          const j = x.sp === "row" ? Math.floor(i / N) * N + k : k * N + (i % N);
          if (!kill.has(j)) {
            kill.add(j);
            queue.push(j);
          }
        }
        x.sp = null;
      }
      score += kill.size * 10 * chain;
      pangs += kill.size;
      navigator.vibrate?.(10);
      kill.forEach((i) => {
        const x = grid[Math.floor(i / N)][i % N];
        if (x) x.dying = 1;
      });
      await settle();
      make.forEach((m) => {
        grid[m.r][m.c] = { ...tile(m.t), sp: m.sp };
      });
      // 떨어뜨리고 채우기
      for (let c = 0; c < N; c++) {
        let wr = N - 1;
        for (let r = N - 1; r >= 0; r--) {
          if (grid[r][c]) {
            if (wr !== r) {
              grid[wr][c] = grid[r][c];
              grid[wr][c].dy -= (wr - r) * CELL;
              grid[r][c] = null;
            }
            wr--;
          }
        }
        for (let r = wr; r >= 0; r--) {
          grid[r][c] = tile(Math.floor(Math.random() * SNACKS.length));
          grid[r][c].dy = -(wr + 1) * CELL;
        }
      }
      await settle();
      focus = null;
    }
    if (!hasMove()) { // 더 둘 곳이 없으면 섞기
      do {
        const all = grid.flat().map((x) => x.t).sort(() => Math.random() - 0.5);
        grid.forEach((row, r) => row.forEach((x, c) => (x.t = all[r * N + c])));
      } while (runs().length || !hasMove());
    }
  }

  async function swap(a, b) {
    if (busy || over) return;
    busy = true;
    endAt ||= performance.now() + TIME * 1000; // 첫 움직임부터 시간 시작
    w.querySelector(".m3-tip").hidden = true;
    const A = grid[a.r][a.c];
    const B = grid[b.r][b.c];
    const go = () => {
      [grid[a.r][a.c], grid[b.r][b.c]] = [grid[b.r][b.c], grid[a.r][a.c]];
      grid[a.r][a.c].dx += (b.c - a.c) * CELL;
      grid[a.r][a.c].dy += (b.r - a.r) * CELL;
      grid[b.r][b.c].dx += (a.c - b.c) * CELL;
      grid[b.r][b.c].dy += (a.r - b.r) * CELL;
    };
    go();
    await settle();
    if (!runs().length) {
      go(); // 안 맞으면 되돌리기
      await settle();
    } else {
      await resolve([a, b]);
    }
    void A;
    void B;
    busy = false;
  }

  // ---------- 손가락 ----------
  const cellAt = (ev) => {
    const c = Math.floor((ev.clientX - ox) / scale / CELL);
    const r = Math.floor((ev.clientY - oy) / scale / CELL);
    return r >= 0 && r < N && c >= 0 && c < N ? { r, c } : null;
  };
  let down = null;
  const onDown = (ev) => {
    if (ev.target.closest("[data-x],.rg-result")) return;
    const p = cellAt(ev);
    if (!p) return;
    if (sel && Math.abs(sel.r - p.r) + Math.abs(sel.c - p.c) === 1) { // 누른 다음 이웃을 누르기
      const a = sel;
      sel = null;
      swap(a, p);
      return;
    }
    sel = p;
    down = { p, x: ev.clientX, y: ev.clientY };
  };
  const onMove = (ev) => {
    if (!down) return;
    const dx = ev.clientX - down.x;
    const dy = ev.clientY - down.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 16) return;
    const b = Math.abs(dx) > Math.abs(dy) ? { r: down.p.r, c: down.p.c + Math.sign(dx) } : { r: down.p.r + Math.sign(dy), c: down.p.c };
    const a = down.p;
    down = null;
    sel = null;
    if (b.r >= 0 && b.r < N && b.c >= 0 && b.c < N) swap(a, b);
  };
  const onUp = () => (down = null);
  w.addEventListener("pointerdown", onDown);
  w.addEventListener("pointermove", onMove);
  w.addEventListener("pointerup", onUp);

  function finish() {
    stop();
    done({ score, lines: [`터뜨린 과자 ${pangs}개`, `최고 연쇄 ${best}번`] });
  }
  function stop() {
    over = true;
    cancelAnimationFrame(raf);
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onDown);
    w.removeEventListener("pointermove", onMove);
    w.removeEventListener("pointerup", onUp);
  }
  return stop;
}
