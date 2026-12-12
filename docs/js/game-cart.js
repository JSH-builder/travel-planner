/* 커플 게임 · 탑승 대작전: 3D 놀이공원 주차장에서 화살표 앞이 빈 카트를 눌러 탑승장으로 보내면,
 * 줄 선 손님이 같은 색 카트에 3명씩 타고 출발. 단계를 연달아 깨는 도전 (탑승장이 꽉 막히거나 시간이 다 되면 끝).
 * 판은 날짜로 정해져서 같은 날엔 둘이 똑같은 판을 풀어요 (자정에 바뀜). 판은 항상 풀 수 있게 만들어짐.
 * 3D는 three.js(jsdelivr, 서비스 워커가 저장)를 시작할 때 불러옴. 배경 음악·효과음은 game-sound.js
 * play(w, {done, sound}) → 그만둘 때 부를 함수 */

const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.module.js";
const COLS = 6;
const ROWS = 7;
const CAP = 3;
const VIS = 13; // 줄에 보이는 손님 수
const PAL = [0xff5c8a, 0x3fa9f5, 0xffc533, 0x2ec4a6, 0x9b6bff, 0xff8a3d];
const V = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };
const inb = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

function rng(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 판 만들기: 카트를 하나씩 '빠져나갈 길이 빈 곳'에만 놓으면, 나중에 놓은 것부터 빼는 순서로 항상 풀린다.
 * 손님 줄은 그 순서대로, 동시에 최대 w대 카트의 손님만 섞어서 탑승장 칸 수 안에서 반드시 풀 수 있다. */
function gen(lv, seed) {
  const R = rng(seed);
  const n = Math.min(5 + lv * 2, 20);
  const k = Math.min(3 + Math.floor((lv - 1) / 2), 6);
  const D = lv >= 6 ? 4 : 5;
  const w = Math.min(lv >= 10 ? D : D - 1, 2 + Math.floor(lv / 3));
  const occ = Array.from({ length: ROWS }, () => Array(COLS).fill(-1));
  const carts = [];
  for (let t = 0; t < 5000 && carts.length < n; t++) {
    const r = (R() * ROWS) | 0, c = (R() * COLS) | 0, d = "UDLR"[(R() * 4) | 0];
    const [dr, dc] = V[d], tr = r - dr, tc = c - dc;
    if (!inb(tr, tc) || occ[r][c] >= 0 || occ[tr][tc] >= 0) continue;
    let ok = true;
    for (let i = 1; inb(r + dr * i, c + dc * i); i++) if (occ[r + dr * i][c + dc * i] >= 0) { ok = false; break; }
    if (!ok) continue;
    const id = carts.length;
    occ[r][c] = occ[tr][tc] = id;
    carts.push({ id, r, c, tr, tc, d, color: 0, out: false });
  }
  const cs = carts.map((_, i) => i % k);
  for (let i = cs.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [cs[i], cs[j]] = [cs[j], cs[i]]; }
  carts.forEach((c, i) => (c.color = cs[i]));
  const order = [...carts].reverse(), queue = [], act = [];
  let nx = 0;
  while (queue.length < carts.length * CAP) {
    while (act.length < w && nx < order.length) act.push({ c: order[nx++].color, left: CAP });
    const i = R() < 0.45 ? 0 : (R() * act.length) | 0;
    queue.push(act[i].c);
    if (!--act[i].left) act.splice(i, 1);
  }
  return { carts, occ, queue, qi: 0, dock: Array(D).fill(null), qMesh: [], limit: 25 + carts.length * 4 };
}

/** 오늘(한국 시간) 날짜 → 같은 날엔 같은 판 */
function daySeed() {
  const d = new Date(Date.now() + 9 * 3600e3);
  return d.getUTCFullYear() * 400 + d.getUTCMonth() * 32 + d.getUTCDate();
}

export function play(w, { done, sound }) {
  sound?.bgm("cart");
  w.insertAdjacentHTML("beforeend", `<div class="ct-stage"></div>
    <div class="ct-hud"><div><small>단계</small><b data-lv>1</b></div><div><small>점수</small><b data-sc>0</b></div><div><small>손님</small><b data-left>0</b></div></div>
    <div class="ct-time"><i data-t></i></div>
    <p class="ct-msg" data-msg>놀이공원 준비 중…</p>`);
  const $ = (s) => w.querySelector(s);
  let alive = true;
  let cleanup = () => {};
  const stop = () => {
    alive = false;
    sound?.stopBgm();
    cleanup();
  };
  import(THREE_URL)
    .then((THREE) => alive && run(THREE))
    .catch(() => { if (alive) $("[data-msg]").textContent = "3D를 불러오지 못했어요. 인터넷을 확인해 주세요"; });
  return stop;

  function run(THREE) {
    const V3 = THREE.Vector3;
    const stage = $(".ct-stage");
    const msgEl = $("[data-msg]");
    const say = (t) => { msgEl.textContent = t; msgEl.classList.toggle("on", !!t); };
    say("");

    // ---------- 무대 ----------
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    stage.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xff9ebb);
    const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xff9fbd, 0.5));
    const sun = new THREE.DirectionalLight(0xffffff, 0.62);
    sun.position.set(-5, 14, 7);
    sun.target.position.set(3, 0, 2);
    scene.add(sun, sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 10, bottom: -10, near: 1, far: 45 });
    sun.shadow.bias = -0.002;

    const mats = {};
    const M = (c) => mats[c] || (mats[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0 }));
    const dark = (c) => new THREE.Color(c).multiplyScalar(0.72).getHex();
    const mesh = (geo, mat, x = 0, y = 0, z = 0, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      return m;
    };
    const G = {
      body: new THREE.BoxGeometry(0.8, 0.34, 1.74), base: new THREE.BoxGeometry(0.88, 0.14, 1.84),
      wheel: new THREE.CylinderGeometry(0.15, 0.15, 0.12, 16).rotateZ(Math.PI / 2),
      seat: new THREE.BoxGeometry(0.6, 0.1, 0.32), back: new THREE.BoxGeometry(0.6, 0.2, 0.06),
      light: new THREE.SphereGeometry(0.07, 10, 8),
      chev: new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.2, 0), new THREE.Vector2(0.2, 0), new THREE.Vector2(0, 0.24)])).rotateX(Math.PI / 2),
      gBody: new THREE.CylinderGeometry(0.11, 0.15, 0.24, 14), gHead: new THREE.SphereGeometry(0.16, 18, 14), eye: new THREE.SphereGeometry(0.028, 8, 6),
      bit: new THREE.BoxGeometry(0.09, 0.09, 0.02),
      trunk: new THREE.CylinderGeometry(0.07, 0.09, 0.7, 8), crown: new THREE.SphereGeometry(0.45, 16, 12),
      post: new THREE.CylinderGeometry(0.04, 0.04, 0.36, 8), knob: new THREE.SphereGeometry(0.07, 10, 8),
      pad: new THREE.BoxGeometry(1.02, 0.04, 1.98),
    };
    const chevMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xfffbe0, emissive: 0xfff1a8, emissiveIntensity: 0.5 });
    const SEATZ = [-0.62, -0.2, 0.22];

    function makeCart(color) {
      const g = new THREE.Group();
      g.add(mesh(G.base, M(dark(color)), 0, 0.18, 0));
      g.add(mesh(G.body, M(color), 0, 0.36, 0));
      for (const x of [-0.44, 0.44]) for (const z of [-0.6, 0.6]) g.add(mesh(G.wheel, M(0x3b2b3e), x, 0.15, z));
      for (const z of SEATZ) {
        g.add(mesh(G.seat, M(0xfff3f7), 0, 0.56, z));
        g.add(mesh(G.back, M(0xfff3f7), 0, 0.66, z - 0.15));
      }
      g.add(mesh(G.chev, chevMat, 0, 0.535, 0.56, false));
      for (const x of [-0.26, 0.26]) g.add(mesh(G.light, lightMat, x, 0.38, 0.88, false));
      return g;
    }
    function makeGuest(color) {
      const g = new THREE.Group();
      g.add(mesh(G.gBody, M(color), 0, 0.12, 0));
      g.add(mesh(G.gHead, M(color), 0, 0.36, 0));
      for (const x of [-0.06, 0.06]) g.add(mesh(G.eye, M(0x2a1020), x, 0.39, 0.145, false));
      return g;
    }

    // 고정 배경: 땅 · 순환 도로 · 주차장 · 울타리 · 막대사탕 나무
    (() => {
      scene.add(mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff9ebb, roughness: 1 }), 3, 0, 3, false));
      const roadMat = new THREE.MeshStandardMaterial({ color: 0xe9789c, roughness: 1 });
      const road = (wd, d, x, z) => scene.add(mesh(new THREE.BoxGeometry(wd, 0.03, d), roadMat, x, 0.015, z, false));
      road(9.6, 1.1, 3, -0.6); road(9.6, 1.1, 3, 7.75); road(1.1, 8.35, -0.75, 3.575); road(1.1, 8.35, 6.75, 3.575);
      const cv = document.createElement("canvas");
      cv.width = 620; cv.height = 720;
      const x = cv.getContext("2d");
      x.fillStyle = "#fff4f8"; x.fillRect(0, 0, 620, 720);
      x.strokeStyle = "#ffb9cd"; x.lineWidth = 4; x.setLineDash([14, 12]);
      for (let i = 1; i < COLS; i++) { x.beginPath(); x.moveTo(10 + i * 100, 14); x.lineTo(10 + i * 100, 706); x.stroke(); }
      for (let i = 1; i < ROWS; i++) { x.beginPath(); x.moveTo(14, 10 + i * 100); x.lineTo(606, 10 + i * 100); x.stroke(); }
      const tex = new THREE.CanvasTexture(cv);
      tex.anisotropy = 4;
      scene.add(mesh(new THREE.BoxGeometry(6.2, 0.08, 7.2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }), 3, 0.04, 3.5, false));
      for (let i = 0; i < 9; i++) {
        const px = -0.6 + i * 0.9;
        scene.add(mesh(G.post, M(0xff4f81), px, 0.18, -2.95));
        scene.add(mesh(G.knob, M(0xffffff), px, 0.38, -2.95));
      }
      for (const [tx, tz, c] of [[-1.9, 1.2, 0xff9ec0], [7.9, 2.6, 0xffd36e], [-1.9, 5.4, 0x8ee3cf], [7.9, 6.6, 0xc3a6ff], [-1.7, -2.2, 0x9fd3ff], [7.7, -2.0, 0xff9ec0]]) {
        scene.add(mesh(G.trunk, M(0xb07a8f), tx, 0.35, tz));
        scene.add(mesh(G.crown, M(c), tx, 1.05, tz));
      }
    })();
    const padMat = new THREE.MeshStandardMaterial({ color: 0xffd0de, roughness: 0.9 });

    function fit() {
      const wd = stage.clientWidth, ht = stage.clientHeight;
      if (!wd || !ht) return;
      renderer.setSize(wd, ht, false);
      cam.aspect = wd / ht;
      const T = new V3(3, 0, 2.3), dir = new V3(0, 2.3, 0.8).normalize(), pts = [];
      for (const px of [-1.1, 7.1]) for (const pz of [-3.8, 8.2]) for (const py of [0, 0.8]) pts.push(new V3(px, py, pz));
      let lo = 4, hi = 90;
      for (let i = 0; i < 28; i++) {
        const d = (lo + hi) / 2;
        cam.position.copy(T).addScaledVector(dir, d);
        cam.lookAt(T);
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        pts.every((p) => { const q = p.clone().project(cam); return Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.95; }) ? (hi = d) : (lo = d);
      }
      cam.position.copy(T).addScaledVector(dir, hi);
      cam.lookAt(T);
      cam.updateProjectionMatrix();
    }
    const ro = new ResizeObserver(fit);
    ro.observe(stage);

    // ---------- 움직임 도구 ----------
    let tweens = [];
    let bits = [];
    const tween = (dur, fn, end) => tweens.push({ t: 0, dur, fn, end });
    const wait = (dur, end) => tween(dur, () => {}, end);
    const back = (q) => (q >= 1 ? 1 : Math.max(0.01, 1 + 2.7 * (q - 1) ** 3 + 1.7 * (q - 1) ** 2));
    const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
    const yawOf = (dx, dz) => Math.atan2(dx, dz);
    const dyn = new THREE.Group();
    scene.add(dyn);
    function confetti(p, n = 16) {
      for (let i = 0; i < n; i++) {
        const m = mesh(G.bit, M(PAL[i % PAL.length]), p.x, p.y, p.z, false);
        m.userData.v = new V3((Math.random() - 0.5) * 4, 2.5 + Math.random() * 2.5, (Math.random() - 0.5) * 4);
        m.userData.s = new V3(Math.random() * 9, Math.random() * 9, 0);
        m.userData.life = 1.1;
        dyn.add(m);
        bits.push(m);
      }
    }
    function hopTo(g, to, dur, h, end) {
      const from = g.position.clone();
      tween(dur, (k) => {
        g.position.lerpVectors(from, to, k);
        g.position.y = from.y + (to.y - from.y) * k + h * Math.sin(k * Math.PI);
      }, end);
    }

    // ---------- 게임 ----------
    const seed0 = daySeed();
    let level = 1;
    let score = 0;
    let cleared = 0;
    let S = null;
    const qPos = (i) => new V3(0.3 + i * 0.47, 0, -3.45);
    const slotPos = (j) => new V3(3 + (j - (S.dock.length - 1) / 2) * 1.22, 0, -1.9);
    const hud = () => {
      $("[data-lv]").textContent = level;
      $("[data-sc]").textContent = score.toLocaleString();
      $("[data-left]").textContent = S.queue.length - S.qi;
    };

    function startLevel() {
      tweens = [];
      bits = [];
      while (dyn.children.length) dyn.remove(dyn.children[0]);
      S = gen(level, level * 7919 + seed0 * 104729);
      S.left = S.limit;
      warned = 0;
      S.over = false;
      S.dock.forEach((_, j) => { const p = slotPos(j); dyn.add(mesh(G.pad, padMat, p.x, 0.02, p.z, false)); });
      for (const c of S.carts) {
        const g = makeCart(PAL[c.color]);
        const [dr, dc] = V[c.d];
        g.position.set((c.c + c.tc) / 2 + 0.5, 0, (c.r + c.tr) / 2 + 0.5);
        g.rotation.y = g.userData.yaw = yawOf(dc, dr);
        g.userData.cid = c.id;
        c.g = g;
        g.scale.setScalar(0.01);
        const delay = Math.random() * 0.35;
        tween(0.4 + delay, (k) => g.scale.setScalar(back(Math.max(0, (k * (0.4 + delay) - delay) / 0.4))));
        dyn.add(g);
      }
      for (let i = 0; i < Math.min(VIS, S.queue.length); i++) S.qMesh.push(spawnGuest(i, i * 0.04));
      hud();
    }
    function spawnGuest(i, delay = 0) {
      const g = makeGuest(PAL[S.queue[S.qi + i]]);
      g.position.copy(qPos(i));
      g.scale.setScalar(0.01);
      dyn.add(g);
      tween(0.32 + delay, (k) => g.scale.setScalar(back(Math.max(0, (k * (0.32 + delay) - delay) / 0.32))));
      return g;
    }

    function tick() {
      const g = S;
      if (g.over || g.boarding) return;
      if (g.qi >= g.queue.length) { if (g.dock.every((x) => !x)) levelClear(); return; }
      const col = g.queue[g.qi];
      const s = g.dock.find((x) => x && !x.arriving && !x.leaving && x.color === col && x.n < CAP);
      if (s) {
        const seat = s.n++;
        g.qi++;
        hud();
        const p = g.qMesh.shift();
        if (g.qi + VIS - 1 < g.queue.length) g.qMesh.push(spawnGuest(VIS - 1, 0.12));
        g.qMesh.forEach((m, i) => hopTo(m, qPos(i), 0.2, 0.1));
        s.g.updateMatrixWorld();
        const target = s.g.localToWorld(new V3(0, 0.6, SEATZ[seat]));
        p.lookAt(target.x, p.position.y, target.z);
        sound?.hop(seat);
        hopTo(p, target, 0.38, 1.1, () => {
          s.g.attach(p);
          p.rotation.set(0, Math.PI, 0);
          p.position.set(0, 0.56, SEATZ[seat]);
          s.g.scale.set(1.08, 0.9, 1.08);
          tween(0.18, (k) => s.g.scale.set(1.08 - 0.08 * k, 0.9 + 0.1 * k, 1.08 - 0.08 * k));
          if (++s.landed === CAP) wait(0.45, () => depart(s));
        });
        if (s.n === CAP) s.leaving = true;
        g.boarding = true;
        wait(0.13, () => { g.boarding = false; tick(); });
        return;
      }
      if (g.dock.every((x) => x && !x.arriving && !x.leaving)) gameOver("탑승장이 꽉 막혔어요");
    }

    function depart(s) {
      const c = s.g, from = c.position.clone(), y0 = c.rotation.y;
      sound?.whoosh();
      tween(0.7, (k) => {
        c.position.set(from.x, Math.sin(k * Math.PI) * 1.6, from.z - k * 1.2);
        c.rotation.y = c.userData.yaw = y0 + ease(k) * Math.PI * 2;
        c.scale.setScalar(Math.max(0.01, k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25));
      }, () => {
        sound?.pop(2);
        confetti(new V3(from.x, 1, from.z - 1.2));
        dyn.remove(c);
        S.dock[S.dock.indexOf(s)] = null;
        tick();
      });
    }

    function levelClear() {
      S.over = true;
      const bonus = 100 + level * 20 + Math.round(S.left) * 3;
      score += bonus;
      cleared = level;
      hud();
      sound?.fanfare();
      navigator.vibrate?.([20, 40, 20]);
      for (let i = 0; i < 5; i++) wait(i * 0.12, () => confetti(new V3(1 + Math.random() * 4, 2, 1 + Math.random() * 4), 20));
      say(`${level}단계 클리어! +${bonus}`);
      wait(1.6, () => { say(""); level++; startLevel(); });
    }

    function gameOver(why) {
      if (S.over) return;
      S.over = true;
      sound?.stopBgm();
      sound?.end();
      navigator.vibrate?.(60);
      say(why);
      setTimeout(() => {
        if (!alive) return;
        cleanup();
        done({
          score,
          lines: [cleared ? `${cleared}단계까지 깼어요` : "1단계에서 멈췄어요", "오늘의 판 · 자정에 바뀌어요"],
        });
      }, 1500);
    }

    function exitPath(c, sp) {
      const p = c.g.position, top = -0.6, pts = [p.clone()];
      if (c.d === "R") pts.push(new V3(6.75, 0, p.z), new V3(6.75, 0, top));
      else if (c.d === "L") pts.push(new V3(-0.75, 0, p.z), new V3(-0.75, 0, top));
      else if (c.d === "U") pts.push(new V3(p.x, 0, top));
      else {
        const sx = sp.x < 3 ? -0.75 : 6.75;
        pts.push(new V3(p.x, 0, 7.75), new V3(sx, 0, 7.75), new V3(sx, 0, top));
      }
      pts.push(new V3(sp.x, 0, top), sp.clone());
      return pts.filter((q, i) => i === 0 || q.distanceTo(pts[i - 1]) > 0.01);
    }
    function drive(c, s, sp) {
      const g = c.g, pts = exitPath(c, sp), seg = [];
      let L = 0;
      for (let i = 1; i < pts.length; i++) { const l = pts[i].distanceTo(pts[i - 1]); seg.push({ a: pts[i - 1], b: pts[i], l, o: L }); L += l; }
      sound?.vroom();
      tween(0.3 + L / 8.5, (k) => {
        const d = L * ease(k);
        const sg = seg.find((x) => d <= x.o + x.l + 1e-6) || seg[seg.length - 1];
        g.position.lerpVectors(sg.a, sg.b, Math.min(1, sg.l ? (d - sg.o) / sg.l : 1));
        g.position.y = 0.05 * Math.abs(Math.sin(d * 5));
        g.userData.yaw = yawOf(sg.b.x - sg.a.x, sg.b.z - sg.a.z);
      }, () => {
        g.position.y = 0;
        g.userData.yaw = Math.PI;
        g.scale.set(1.12, 0.82, 1.12);
        tween(0.22, (k) => g.scale.set(1.12 - 0.12 * k, 0.82 + 0.18 * k, 1.12 - 0.12 * k));
        sound?.land(0.7);
        s.arriving = false;
        tick();
      });
    }

    function tapCart(c) {
      if (S.over || c.out || c.moving) return;
      const [dr, dc] = V[c.d], g = c.g;
      let block = 0;
      for (let i = 1; inb(c.r + dr * i, c.c + dc * i); i++) if (S.occ[c.r + dr * i][c.c + dc * i] >= 0) { block = i; break; }
      if (block) {
        c.moving = true;
        sound?.honk();
        navigator.vibrate?.(25);
        const from = g.position.clone(), d = block - 1 + 0.18;
        const to = from.clone().add(new V3(dc * d, 0, dr * d));
        const hit = S.carts[S.occ[c.r + dr * block][c.c + dc * block]];
        tween(0.08 + 0.06 * d, (k) => g.position.lerpVectors(from, to, k * k), () => {
          if (hit?.g) tween(0.4, (k) => { hit.g.rotation.z = Math.sin(k * Math.PI * 5) * 0.1 * (1 - k); hit.g.position.y = 0.12 * Math.sin(k * Math.PI) * (1 - k); });
          tween(0.22, (k) => { g.position.lerpVectors(to, from, ease(k)); g.rotation.x = -0.12 * Math.sin(k * Math.PI); }, () => { g.rotation.x = 0; c.moving = false; });
        });
        return;
      }
      const slot = S.dock.indexOf(null);
      if (slot < 0) {
        sound?.bad();
        say("탑승장이 꽉 찼어요");
        wait(1, () => !S.over && say(""));
        c.moving = true;
        tween(0.35, (k) => (g.rotation.z = Math.sin(k * Math.PI * 4) * 0.1 * (1 - k)), () => (c.moving = false));
        return;
      }
      const s = { color: c.color, n: 0, landed: 0, arriving: true, g };
      S.dock[slot] = s;
      c.out = true;
      S.occ[c.r][c.c] = S.occ[c.tr][c.tc] = -1;
      drive(c, s, slotPos(slot));
    }

    // ---------- 터치 ----------
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    const cv = renderer.domElement;
    const onDown = (e) => (down = [e.clientX, e.clientY]);
    const onUp = (e) => {
      const d0 = down;
      down = null;
      if (!d0 || Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) > 12 || !S) return;
      const r = cv.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      const hit = ray.intersectObjects(S.carts.filter((c) => !c.out).map((c) => c.g), true)[0];
      let o = hit?.object;
      while (o && o.userData.cid === undefined) o = o.parent;
      if (o) tapCart(S.carts[o.userData.cid]);
    };
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("pointerup", onUp);

    // ---------- 그리기 ----------
    const clock = new THREE.Clock();
    const bar = $("[data-t]");
    let raf = 0;
    let warned = 0;
    function frame() {
      const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
      const list = tweens;
      tweens = [];
      const keep = [];
      for (const x of list) {
        x.t += dt;
        const k = Math.min(1, x.t / x.dur);
        x.fn(k);
        if (k < 1) keep.push(x);
        else x.end?.();
      }
      tweens = keep.concat(tweens);
      if (S && !S.over) { // 시간: 다 되면 끝, 10초 남으면 째깍
        S.left -= dt;
        if (S.left <= 10 && Math.ceil(S.left) !== warned && S.left > 0) { warned = Math.ceil(S.left); sound?.tick(warned <= 3); }
        if (S.left <= 0) gameOver("시간이 다 됐어요");
      }
      if (S) {
        bar.style.width = `${Math.max(0, (S.left / S.limit) * 100)}%`;
        bar.parentElement.classList.toggle("hurry", S.left <= 10);
        for (const c of S.carts) {
          const g = c.g;
          if (!g) continue;
          let d = g.userData.yaw - g.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          g.rotation.y += d * Math.min(1, dt * 14);
        }
        S.qMesh.forEach((m, i) => (m.children[1].position.y = 0.36 + 0.025 * Math.sin(t * 5 + i * 0.8)));
      }
      bits = bits.filter((b) => {
        const u = b.userData;
        u.life -= dt;
        u.v.y -= 9 * dt;
        b.position.addScaledVector(u.v, dt);
        b.rotation.x += u.s.x * dt;
        b.rotation.y += u.s.y * dt;
        if (u.life <= 0) { dyn.remove(b); return false; }
        return true;
      });
      renderer.render(scene, cam);
      raf = requestAnimationFrame(frame);
    }

    cleanup = () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener("pointerdown", onDown);
      cv.removeEventListener("pointerup", onUp);
      Object.values(G).forEach((x) => x.dispose());
      Object.values(mats).forEach((x) => x.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      cleanup = () => {};
    };

    startLevel();
    fit();
    raf = requestAnimationFrame(frame);
  }
}
