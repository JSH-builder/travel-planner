/* 커플 게임 · 과자 팡팡: 이웃한 과자와 자리를 바꿔 같은 과자 3개 이상을 한 줄로 → 팡! 60초 점수 대결.
 * 4개 이상 맞추면 그 자리에 '줄 과자'(가로 줄 → 가로 한 줄, 세로 줄 → 세로 한 줄을 지움)가 생기고 1초 보너스.
 * 연쇄로 터지면 점수가 2배, 3배…  손맛: 터질 때 과자 조각·점수 글자·연쇄 글자·줄 빛·착지 통통·화면 흔들림 + 소리·배경 음악
 * play(w, {done, sound}) → 그만둘 때 부를 함수 */

const N = 8;
const CELL = 48;
const SIZE = N * CELL;
const SNACKS = [["🍪", "#fde7c8", "#d79a55"], ["🍩", "#fbd5e5", "#e86aa0"], ["🍬", "#d7ecff", "#4d9be8"], ["🍭", "#f3dcff", "#b56ae8"], ["🧁", "#ffe0e0", "#f27b7b"], ["🍫", "#e9dccf", "#8a5a3a"]];
const TIME = 60;

export function play(w, { done, sound }) {
  sound?.bgm("match");
  w.insertAdjacentHTML("beforeend", `<div class="mg-top"><div><small>점수</small><b data-s>0</b></div>
      <div class="m3-time"><small>남은 시간</small><b data-t>${TIME}</b></div><div><small>연쇄</small><b data-c>–</b></div></div>
    <canvas class="mg-canvas m3-canvas"></canvas><p class="m3-tip">과자를 옆으로 밀어서 자리를 바꿔요</p>`);
  const cv = w.querySelector("canvas");
  const g = cv.getContext("2d");
  const PAD = 20; // 효과가 칸 밖으로 조금 나가도 보이게
  let scale = 1;
  let ox = 0;
  let oy = 0;
  const fit = () => {
    const r = devicePixelRatio || 1;
    scale = Math.min((innerWidth - 20) / (SIZE + PAD * 2), (innerHeight - 190) / (SIZE + PAD * 2));
    const css = (SIZE + PAD * 2) * scale;
    cv.style.width = `${css}px`;
    cv.style.height = `${css}px`;
    cv.width = Math.round(css * r);
    cv.height = Math.round(css * r);
    g.setTransform(scale * r, 0, 0, scale * r, PAD * scale * r, PAD * scale * r);
    const b = cv.getBoundingClientRect();
    ox = b.left + PAD * scale;
    oy = b.top + PAD * scale;
  };
  fit();
  addEventListener("resize", fit);

  const tile = (t) => ({ t, sp: null, dx: 0, dy: 0, k: 1, dying: 0, fall: false, land: 0 });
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
  let best = 0;
  let pangs = 0;
  let endAt = 0;
  let busy = false;
  let over = false;
  let sel = null;
  let chain = 0;
  let lastTick = 99;
  let shake = 0;
  let finishing = 0;
  const parts = [];
  const texts = [];
  const beams = [];
  let banner = null;

  // ---------- 그리기 ----------
  let raf = 0;
  let last = performance.now();
  const moving = () => grid.some((row) => row.some((x) => x && (Math.abs(x.dx) > 0.5 || Math.abs(x.dy) > 0.5 || x.dying)));
  function frame(now) {
    if (finishing && now - finishing > 1200) return finish();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const sp = 950 * dt;
    shake *= 0.86;
    g.save();
    g.clearRect(-PAD, -PAD, SIZE + PAD * 2, SIZE + PAD * 2);
    if (shake > 0.4) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        g.fillStyle = (r + c) % 2 ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.11)";
        g.fillRect(c * CELL, r * CELL, CELL, CELL);
      }
    }
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = grid[r][c];
        if (!x) continue;
        const wasMoving = x.dy !== 0;
        x.dx = Math.abs(x.dx) <= sp ? 0 : x.dx - Math.sign(x.dx) * sp;
        x.dy = Math.abs(x.dy) <= sp ? 0 : x.dy - Math.sign(x.dy) * sp;
        if (wasMoving && x.dy === 0 && x.fall) { // 착지 → 통통
          x.fall = false;
          x.land = now;
        }
        if (x.dying) {
          x.k = Math.max(0, x.k - dt * 7);
          if (x.k === 0) grid[r][c] = null;
        }
        const px = c * CELL + CELL / 2 + x.dx;
        const py = r * CELL + CELL / 2 + x.dy;
        let sx = 1;
        let sy = 1;
        if (x.land) {
          const t = (now - x.land) / 260;
          if (t < 1) {
            const b = Math.sin(t * Math.PI) * 0.16 * (1 - t);
            sx = 1 + b;
            sy = 1 - b;
          } else x.land = 0;
        }
        const k = x.dying ? x.k * (1 + (1 - x.k) * 0.6) : x.k; // 터질 때 살짝 부풀었다 사라짐
        const s = k * (sel && sel.r === r && sel.c === c ? 1.12 + Math.sin(now / 90) * 0.04 : 1);
        g.save();
        g.translate(px, py + (1 - sy) * 18);
        g.scale(sx * s, sy * s);
        if (x.dying) g.globalAlpha = Math.min(1, x.k * 1.5);
        g.fillStyle = SNACKS[x.t][1];
        g.beginPath();
        g.roundRect(-21, -21, 42, 42, 12);
        g.fill();
        if (x.sp) { // 줄 과자: 반짝이는 줄무늬
          g.strokeStyle = `rgba(255,77,46,${0.7 + Math.sin(now / 120) * 0.3})`;
          g.lineWidth = 3;
          g.beginPath();
          for (const o of [-9, 0, 9]) {
            if (x.sp === "row") {
              g.moveTo(-19, o);
              g.lineTo(19, o);
            } else {
              g.moveTo(o, -19);
              g.lineTo(o, 19);
            }
          }
          g.stroke();
        }
        g.font = '30px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(SNACKS[x.t][0], 0, 2);
        g.restore();
      }
    }
    // 줄 빛
    for (let k = beams.length - 1; k >= 0; k--) {
      const B = beams[k];
      const t = (now - B.at) / 380;
      if (t > 1) {
        beams.splice(k, 1);
        continue;
      }
      g.fillStyle = `rgba(255,240,180,${0.85 * (1 - t)})`;
      const th = CELL * (0.9 - t * 0.6);
      if (B.dir === "row") g.fillRect(-PAD, B.i * CELL + CELL / 2 - th / 2, SIZE + PAD * 2, th);
      else g.fillRect(B.i * CELL + CELL / 2 - th / 2, -PAD, th, SIZE + PAD * 2);
    }
    // 과자 조각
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
      p.rot += p.vr * dt;
      g.save();
      g.globalAlpha = 1 - p.age / p.life;
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
      g.restore();
    }
    // 점수 글자
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let k = texts.length - 1; k >= 0; k--) {
      const T = texts[k];
      const t = (now - T.at) / 750;
      if (t > 1) {
        texts.splice(k, 1);
        continue;
      }
      g.globalAlpha = 1 - Math.max(0, t - 0.55) / 0.45;
      g.font = `900 ${Math.round(18 * (t < 0.12 ? 0.6 + t * 3.3 : 1))}px system-ui, sans-serif`;
      g.lineWidth = 4;
      g.strokeStyle = "#1b1426";
      g.fillStyle = "#fff";
      g.strokeText(T.text, T.x, T.y - t * 30);
      g.fillText(T.text, T.x, T.y - t * 30);
      g.globalAlpha = 1;
    }
    // 연쇄 글자 (가운데 크게)
    if (banner) {
      const t = (now - banner.at) / 900;
      if (t > 1) banner = null;
      else {
        const s = t < 0.2 ? 0.5 + t * 3.5 : t < 0.3 ? 1.2 - (t - 0.2) * 2 : 1;
        g.globalAlpha = 1 - Math.max(0, t - 0.6) / 0.4;
        g.font = `900 ${Math.round(40 * s)}px system-ui, sans-serif`;
        g.lineWidth = 7;
        g.strokeStyle = "#1b1426";
        g.fillStyle = banner.color;
        g.strokeText(banner.text, SIZE / 2, SIZE * 0.42);
        g.fillText(banner.text, SIZE / 2, SIZE * 0.42);
        g.globalAlpha = 1;
      }
    }
    if (finishing) {
      g.fillStyle = "rgba(20,14,30,.45)";
      g.fillRect(-PAD, -PAD, SIZE + PAD * 2, SIZE + PAD * 2);
      g.font = "900 54px system-ui, sans-serif";
      g.lineWidth = 8;
      g.strokeStyle = "#1b1426";
      g.fillStyle = "#ffd23f";
      g.strokeText("끝!", SIZE / 2, SIZE / 2);
      g.fillText("끝!", SIZE / 2, SIZE / 2);
    }
    g.restore();
    if (endAt && !finishing) {
      const left = Math.max(0, Math.ceil((endAt - now) / 1000));
      w.querySelector("[data-t]").textContent = left;
      w.querySelector(".m3-time").classList.toggle("hurry", left <= 10);
      if (left <= 10 && left < lastTick && left > 0) sound?.tick(left <= 3);
      lastTick = left;
      if (left === 0 && !busy) {
        finishing = now;
        over = true;
        sound?.stopBgm();
        sound?.end();
      }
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

  function crumbs(r, c, t) {
    const x0 = c * CELL + CELL / 2;
    const y0 = r * CELL + CELL / 2;
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * Math.PI * 2;
      const v = 90 + Math.random() * 200;
      parts.push({ x: x0, y: y0, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 150, size: 5 + Math.random() * 5, rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 12, life: 0.5 + Math.random() * 0.3, age: 0, color: k % 2 ? SNACKS[t][2] : SNACKS[t][1] });
    }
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
      const make = [];
      for (const run of rs) {
        run.cells.forEach(([r, c]) => kill.add(r * N + c));
        if (run.cells.length >= 4) {
          const at = run.cells.find(([r, c]) => focus && focus.some((f) => f.r === r && f.c === c)) || run.cells[Math.floor(run.cells.length / 2)];
          make.push({ r: at[0], c: at[1], t: grid[at[0]][at[1]].t, sp: run.dir });
          if (endAt) endAt += 1000;
          texts.push({ x: at[1] * CELL + CELL / 2, y: at[0] * CELL - 6, text: "+1초", at: performance.now() });
        }
      }
      let lines = 0;
      const queue = [...kill];
      while (queue.length) {
        const i = queue.pop();
        const x = grid[Math.floor(i / N)][i % N];
        if (!x?.sp) continue;
        lines++;
        beams.push({ dir: x.sp, i: x.sp === "row" ? Math.floor(i / N) : i % N, at: performance.now() });
        for (let k = 0; k < N; k++) {
          const j = x.sp === "row" ? Math.floor(i / N) * N + k : k * N + (i % N);
          if (!kill.has(j)) {
            kill.add(j);
            queue.push(j);
          }
        }
        x.sp = null;
      }
      const gain = kill.size * 10 * chain;
      score += gain;
      pangs += kill.size;
      // 효과: 소리·조각·점수 글자·연쇄 글자·흔들림
      if (lines) sound?.zap();
      sound?.pop(Math.min(4, kill.size - 3), chain);
      let cx = 0;
      let cy = 0;
      kill.forEach((i) => {
        const r = Math.floor(i / N);
        const c = i % N;
        const x = grid[r][c];
        cx += c * CELL + CELL / 2;
        cy += r * CELL + CELL / 2;
        if (x) {
          x.dying = 1;
          crumbs(r, c, x.t);
        }
      });
      texts.push({ x: cx / kill.size, y: cy / kill.size, text: `+${gain}`, at: performance.now() });
      if (chain >= 2) {
        banner = { text: `${chain}연쇄!`, at: performance.now(), color: ["#ffd23f", "#ff9a3d", "#ff5d8f", "#b07bff"][Math.min(3, chain - 2)] };
        sound?.combo(chain);
      }
      if (chain >= 3 || lines) shake = Math.max(shake, 6 + chain * 2);
      navigator.vibrate?.(chain >= 2 ? 18 : 10);
      await settle();
      make.forEach((m) => {
        grid[m.r][m.c] = { ...tile(m.t), sp: m.sp, land: performance.now() };
      });
      for (let c = 0; c < N; c++) {
        let wr = N - 1;
        for (let r = N - 1; r >= 0; r--) {
          if (grid[r][c]) {
            if (wr !== r) {
              grid[wr][c] = grid[r][c];
              grid[wr][c].dy -= (wr - r) * CELL;
              grid[wr][c].fall = true;
              grid[r][c] = null;
            }
            wr--;
          }
        }
        for (let r = wr; r >= 0; r--) {
          grid[r][c] = tile(Math.floor(Math.random() * SNACKS.length));
          grid[r][c].dy = -(wr + 1) * CELL;
          grid[r][c].fall = true;
        }
      }
      await settle();
      focus = null;
    }
    if (!hasMove()) {
      banner = { text: "섞는 중!", at: performance.now(), color: "#8fd3ff" };
      do {
        const all = grid.flat().map((x) => x.t).sort(() => Math.random() - 0.5);
        grid.forEach((row, r) => row.forEach((x, c) => (x.t = all[r * N + c])));
      } while (runs().length || !hasMove());
    }
  }

  async function swap(a, b) {
    if (busy || over) return;
    busy = true;
    endAt ||= performance.now() + TIME * 1000;
    w.querySelector(".m3-tip").hidden = true;
    const go = () => {
      [grid[a.r][a.c], grid[b.r][b.c]] = [grid[b.r][b.c], grid[a.r][a.c]];
      grid[a.r][a.c].dx += (b.c - a.c) * CELL;
      grid[a.r][a.c].dy += (b.r - a.r) * CELL;
      grid[b.r][b.c].dx += (a.c - b.c) * CELL;
      grid[b.r][b.c].dy += (a.r - b.r) * CELL;
    };
    sound?.swap();
    go();
    await settle();
    if (!runs().length) {
      sound?.bad();
      go();
      await settle();
    } else {
      await resolve([a, b]);
    }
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
    if (ev.target.closest("[data-x],[data-mute],.rg-result")) return;
    const p = cellAt(ev);
    if (!p) return;
    if (sel && Math.abs(sel.r - p.r) + Math.abs(sel.c - p.c) === 1) {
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
    sound?.stopBgm();
    removeEventListener("resize", fit);
    w.removeEventListener("pointerdown", onDown);
    w.removeEventListener("pointermove", onMove);
    w.removeEventListener("pointerup", onUp);
  }
  return stop;
}
