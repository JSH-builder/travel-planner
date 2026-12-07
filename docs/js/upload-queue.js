/* 올리기 대기열: 사진·영상을 휴대폰 안(IndexedDB)에 먼저 넣고, 서비스 워커가 하나씩 드라이브로 올린다.
 *
 * - 앱을 내리거나 화면을 꺼도 계속 올라감. 앱을 닫으면 크롬이 허락하는 동안 + 인터넷이 다시 연결될 때(Background Sync)
 * - 실패한 파일은 처음부터 다시 올림 (최대 5번). 앱을 다시 열면 남은 것부터 자동으로
 * - 서비스 워커는 로그인 토큰을 직접 갱신하지 않는다(토큰 충돌 방지) → 화면이 넘겨준 토큰(1시간)으로 올림
 */
import { accessToken, refresh, tokenExp } from "./auth.js?v=2612072242";

const DB = "upload-queue";
const ST = "jobs";
const cfg = () => window.TRAVEL_CONFIG || {};

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function all() {
  const d = await open();
  return new Promise((res, rej) => {
    const q = d.transaction(ST).objectStore(ST).getAll();
    q.onsuccess = () => res(q.result || []);
    q.onerror = () => rej(q.error);
  });
}
async function putAll(rows) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(ST, "readwrite");
    rows.forEach((r) => t.objectStore(ST).put(r));
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

/** 서비스 워커가 쓸 로그인 정보 (토큰·만료, 소유자 키 기기면 키) */
export async function shareAuth() {
  await refresh();
  let owner = null;
  try {
    owner = localStorage.getItem("ownerKey");
  } catch {}
  const box = await caches.open("upload-auth");
  await box.put("./__upload_auth", new Response(JSON.stringify({
    url: cfg().url, key: cfg().key, token: accessToken(), exp: tokenExp(), owner: accessToken() ? null : owner,
  }), { headers: { "Content-Type": "application/json" } }));
}

/** 서비스 워커 깨우기 (대기열 처리) */
export async function kick() {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.ready;
  await shareAuth().catch(() => {});
  try {
    await reg.sync?.register("upload-queue"); // 앱을 닫아도 인터넷이 연결되면 크롬이 다시 깨움
  } catch {}
  (navigator.serviceWorker.controller || reg.active)?.postMessage({ type: "upload-kick" });
}

/**
 * 대기열에 넣기. jobs: [{file, trip, title, item, day, by}]
 */
export async function enqueue(jobs) {
  const now = Date.now();
  await putAll(jobs.map((j, k) => ({
    id: `${now}-${k}-${Math.random().toString(36).slice(2, 8)}`, blob: j.file, name: j.file.name || `file-${now}-${k}`,
    type: j.file.type || "application/octet-stream", trip: j.trip, title: j.title || "", item: j.item || null, day: j.day || null,
    by: j.by || null, tries: 0, status: "wait", added: now + k,
  })));
  draw();
  await kick();
}

export async function pending() {
  try {
    return (await all()).filter((r) => r.status !== "failed").length;
  } catch {
    return 0;
  }
}

// ---------- 화면 아래 '올리는 중' 표시 ----------
let bar = null;
let lastLeft = 0;
const listeners = new Set();
/** 하나가 다 올라갈 때마다 부를 함수 (여행 화면 새로고침 등) */
export const onUploaded = (fn) => listeners.add(fn);

export async function draw(info = null) {
  let rows = [];
  try {
    rows = await all();
  } catch {}
  const left = rows.filter((r) => r.status !== "failed").length;
  const failed = rows.filter((r) => r.status === "failed").length;
  bar ||= Object.assign(document.createElement("div"), { className: "upq-bar" });
  if (!bar.isConnected) document.body.appendChild(bar);
  bar.hidden = !left && !failed;
  bar.innerHTML = left
    ? `<span class="mini-spin"></span> 사진·영상 ${left}개 올리는 중${info?.name ? ` · ${info.name.slice(0, 18)}` : ""} <small>앱을 내려도 계속돼요</small>`
    : failed ? `${failed}개를 올리지 못했어요 <button type="button" data-upq-retry>다시 올리기</button>` : "";
  bar.querySelector("[data-upq-retry]")?.addEventListener("click", retryFailed);
  if (lastLeft && left < lastLeft) listeners.forEach((fn) => fn());
  lastLeft = left;
}

async function retryFailed() {
  const rows = (await all()).filter((r) => r.status === "failed").map((r) => ({ ...r, status: "wait", tries: 0 }));
  await putAll(rows);
  draw();
  kick();
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "upload-progress") draw(e.data);
    if (e.data?.type === "upload-need-auth") shareAuth().then(kick).catch(() => {});
  });
  // 앱을 열 때·다시 볼 때: 남은 것 이어서
  pending().then((n) => n && (draw(), kick()));
  document.addEventListener("visibilitychange", () => !document.hidden && pending().then((n) => n && kick()));
}
