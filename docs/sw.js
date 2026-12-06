/* 서비스 워커: 홈 화면 앱 + 오프라인 모드.
 *
 * - 화면 파일(HTML·CSS·JS·아이콘): 인터넷 먼저 → 실패하거나 4초 넘게 걸리면 저장본. 업데이트는 그대로 바로 반영됨
 * - 사진(내 저장소·위키미디어)·글꼴: 저장본 먼저 → 없으면 받아서 저장 (본 사진은 오프라인에서도 보임)
 * - 여행 데이터(Supabase 함수 호출)는 POST라 여기서 다루지 않고 js/offline.js가 저장한다
 */
const SHELL = "shell-2612061746";
const MEDIA = "media-v1";
const MEDIA_MAX = 800; // 사진 저장 최대 개수 (넘으면 오래된 것부터 지움)

const CORE = [
  "./", "index.html", "app.css", "config.js", "manifest.webmanifest",
  "icons/favicon.svg", "icons/favicon-32.png", "icons/icon-192.png", "icons/apple-touch-icon.png",
  ...["main", "api", "offline", "util", "icons", "ui", "wiki", "record", "video", "trip", "trip-shared", "trip-overview",
    "trip-schedule", "trip-spots", "trip-album", "trip-money", "trip-prep", "trip-menu", "trip-plan", "geo", "trip-youtube", "trip-cost", "trip-voucher", "trip-push", "auth", "drive", "upload-queue", "trip-shift", "trip-sort", "life", "native", "date", "map", "recap", "money", "search"].map((n) => `js/${n}.js`),
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(SHELL)
      .then((c) => Promise.all(CORE.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, MEDIA].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 바우처 원본(비공개 저장소)은 1시간짜리 주소(?token=)로 열린다 → 주소의 token은 빼고 저장해서 오프라인·재발급 뒤에도 같은 파일로
const isSigned = (url) => url.pathname.includes("/storage/v1/object/sign/");
const isMedia = (url) =>
  url.pathname.includes("/storage/v1/object/public/") || isSigned(url) || url.hostname.endsWith("wikimedia.org") || url.hostname.endsWith("wikipedia.org");
const isFont = (url) => url.hostname === "cdn.jsdelivr.net" || url.hostname.endsWith("gstatic.com") || url.hostname.endsWith("googleapis.com");

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method === "POST" && new URL(req.url).pathname.endsWith("/share-target")) return e.respondWith(receiveShare(req));
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.includes("/__drive/")) return e.respondWith(driveFetch(req, url));
  if (url.origin === location.origin) return e.respondWith(networkFirst(req));
  if (isMedia(url) && !url.pathname.includes("/w/api.php")) return e.respondWith(cacheFirst(req, MEDIA, true, isSigned(url)));
  if (isFont(url)) return e.respondWith(cacheFirst(req, SHELL, false));
});

// 일정 알림: 작업기가 보낸 푸시 → 알림 표시 / 누르면 그 여행의 일정 화면
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "희희락락", body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(self.registration.showNotification(d.title || "희희락락", {
    body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || "./" },
    icon: "icons/icon-192.png", badge: "icons/favicon-32.png", vibrate: [120, 60, 120],
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "./";
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = wins.find((c) => c.url.startsWith(self.registration.scope));
    if (w) {
      await w.focus();
      return w.navigate(url).catch(() => {});
    }
    return self.clients.openWindow(url);
  })());
});

// 구글 드라이브 파일: 앱 안 주소 __drive/파일ID → 드라이브에서 가져오기 (토큰은 화면이 drive-token 저장소에 넣어 둠)
// 사진은 받아서 저장(오프라인에서도 보임), 영상은 필요한 부분(Range)만 그때그때
const sizes = new Map();
async function driveSize(id, token) {
  if (sizes.has(id)) return sizes.get(id);
  try {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=size`, { headers: { Authorization: `Bearer ${token}` } });
    const n = Number((await r.json()).size) || 0;
    if (n) sizes.set(id, n);
    return n;
  } catch {
    return 0;
  }
}

async function driveFetch(req, url) {
  const id = decodeURIComponent(url.pathname.split("/__drive/")[1] || "");
  const range = req.headers.get("range");
  const cache = await caches.open(MEDIA);
  const key = url.origin + url.pathname;
  if (!range) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  let t = null;
  try {
    t = await (await (await caches.open("drive-token")).match("./__drive_token"))?.json();
  } catch {}
  if (!t?.token) return new Response("", { status: 401, statusText: "drive token missing" });
  try {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {
      headers: { Authorization: `Bearer ${t.token}`, ...(range ? { Range: range } : {}) },
    });
    if (!range && res.ok && (res.headers.get("content-type") || "").startsWith("image/")) {
      await cache.put(key, res.clone());
      trimCache(cache);
    }
    // 아이폰 영상: 드라이브가 Content-Range를 가려서(CORS) 보내므로 직접 채워 줘야 재생됨
    if (range && res.status === 206) {
      const m = range.match(/bytes=(\d+)-/);
      const len = Number(res.headers.get("content-length"));
      const total = await driveSize(id, t.token);
      if (m && len && total) {
        const start = Number(m[1]);
        return new Response(res.body, {
          status: 206,
          headers: { "Content-Type": res.headers.get("content-type") || "video/mp4", "Content-Length": String(len),
            "Content-Range": `bytes ${start}-${start + len - 1}/${total}`, "Accept-Ranges": "bytes" },
        });
      }
    }
    return res;
  } catch {
    return new Response("", { status: 504, statusText: "offline" });
  }
}

// ---------- 올리기 대기열 (js/upload-queue.js가 넣고, 여기서 하나씩 드라이브로) ----------
// 앱을 내리거나 화면을 꺼도 계속. 앱을 닫으면 크롬이 허락하는 동안 + 인터넷이 다시 연결될 때(sync)
self.addEventListener("sync", (e) => {
  if (e.tag === "upload-queue") e.waitUntil(runQueue(true));
});
self.addEventListener("message", (e) => {
  if (e.data?.type === "upload-kick") e.waitUntil(runQueue(false));
});
const UPQ = "upload-queue";
function upqDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(UPQ, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("jobs", { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function upq(mode, fn) {
  const d = await upqDb();
  return new Promise((res, rej) => {
    const t = d.transaction("jobs", mode);
    const q = fn(t.objectStore("jobs"));
    t.oncomplete = () => res(q?.result);
    t.onerror = () => rej(t.error);
  });
}
async function tell(msg) {
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg);
}
let upRunning = null;
function runQueue(fromSync) {
  upRunning ||= upProcess().finally(() => (upRunning = null));
  return fromSync ? upRunning.then((left) => { if (left) throw new Error("남은 파일이 있어요 — 나중에 다시"); }) : upRunning.catch(() => {});
}
async function upProcess() {
  for (;;) {
    const rows = (await upq("readonly", (s) => s.getAll())) || [];
    const job = rows.filter((r) => r.status !== "failed").sort((a, b) => a.added - b.added)[0];
    if (!job) {
      await tell({ type: "upload-progress", left: 0 });
      return 0;
    }
    let auth = null;
    try {
      auth = await (await (await caches.open("upload-auth")).match("./__upload_auth"))?.json();
    } catch {}
    if (!auth || (!auth.owner && (!auth.token || auth.exp < Date.now() + 60000))) {
      await tell({ type: "upload-need-auth" }); // 화면이 열려 있으면 새 토큰을 넘겨줌
      return rows.length;
    }
    await tell({ type: "upload-progress", left: rows.length, name: job.name });
    const H = { apikey: auth.key, "Content-Type": "application/json", ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}) };
    try {
      const r1 = await fetch(`${auth.url}/functions/v1/drive`, { method: "POST", headers: H,
        body: JSON.stringify({ action: "upload", trip: job.trip, title: job.title, name: job.name, mime: job.type, size: job.blob.size,
          ...(auth.owner ? { owner_key: auth.owner } : {}) }) });
      const j1 = await r1.json();
      if (!r1.ok) throw Object.assign(new Error(j1.error || "업로드 주소 실패"), { fatal: r1.status === 400 || r1.status === 404 });
      const r2 = await fetch(j1.upload_url, { method: "PUT", headers: { "Content-Type": job.type }, body: job.blob });
      if (!r2.ok) throw new Error(`드라이브 업로드 ${r2.status}`);
      const id = (await r2.json()).id;
      const r3 = await fetch(`${auth.url}/rest/v1/rpc/add_media`, { method: "POST",
        headers: { ...H, ...(auth.owner ? { "x-owner-key": auth.owner } : {}) },
        body: JSON.stringify({ p_trip: job.trip, p_item: job.item, p_kind: job.type.startsWith("video/") ? "video" : "photo",
          p_path: `gd:${id}`, p_caption: null, p_by: job.by, p_day: job.item ? null : job.day }) });
      if (!r3.ok) throw new Error(`앨범 등록 ${r3.status}`);
      await upq("readwrite", (s) => s.delete(job.id));
    } catch (err) {
      // 끊기면 그 파일은 처음부터 다시 (최대 5번)
      job.tries = (job.tries || 0) + 1;
      job.error = String(err.message || err).slice(0, 200);
      job.status = err.fatal || job.tries >= 5 ? "failed" : "wait";
      await upq("readwrite", (s) => s.put(job));
      if (!navigator.onLine) return rows.length; // 오프라인 → 연결되면 다시
      await new Promise((r) => setTimeout(r, 3000)); // 잠깐 쉬고 다시
    }
  }
}

// 안드로이드 '공유' → 희희락락: 파일·글을 share-inbox에 넣고 앱에서 여행을 고르게 한다
async function receiveShare(req) {
  try {
    const form = await req.formData();
    const box = await caches.open("share-inbox");
    for (const k of await box.keys()) await box.delete(k);
    const files = form.getAll("files").filter((f) => f && f.size);
    const meta = { text: [form.get("title"), form.get("text"), form.get("url")].filter(Boolean).join("\n"), files: [] };
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      await box.put(`./__share/${i}`, new Response(f, { headers: { "Content-Type": f.type || "application/octet-stream" } }));
      meta.files.push({ key: `./__share/${i}`, name: f.name || `shared-${i}`, type: f.type });
    }
    await box.put("./__share/meta", new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
  } catch {}
  return Response.redirect("./index.html#/share", 303);
}

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  // no-cache: 매번 서버에 '바뀌었나' 확인 (안 바뀌었으면 304로 가볍게). 배포 직후 새·옛 파일이 섞이지 않게
  // (페이지 이동 요청은 옵션을 붙여 다시 만들 수 없어서 주소로 새로 요청)
  // 페이지(index.html)는 CDN이 오래된 사본을 줄 수 있어서 주소에 시각을 붙여 항상 최신으로 받는다
  const u = new URL(req.url);
  const fresh = req.mode === "navigate"
    ? fetch(`${u.origin}${u.pathname}?__=${Date.now()}`, { cache: "no-store", credentials: "same-origin" })
    : fetch(req, { cache: "no-cache" });
  const fromNet = fresh.then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  fromNet.catch(() => {});
  const timeout = new Promise((resolve) => setTimeout(resolve, 4000));
  try {
    const res = await Promise.race([fromNet, timeout.then(() => null)]);
    if (res) return res;
  } catch {}
  const hit = (await cache.match(req, { ignoreSearch: true })) ||
    (req.mode === "navigate" ? await cache.match("index.html") : null);
  if (hit) return hit;
  return fromNet; // 저장본도 없으면 끝까지 기다림
}

async function cacheFirst(req, name, trim, ignoreSearch = false) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreSearch });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok || res.type === "opaque") {
      await cache.put(req, res.clone());
      if (trim) trimCache(cache);
    }
    return res;
  } catch (err) {
    return new Response("", { status: 504, statusText: "offline" });
  }
}

let trimming = false;
async function trimCache(cache) {
  if (trimming) return;
  trimming = true;
  try {
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MEDIA_MAX))) await cache.delete(k);
  } finally {
    trimming = false;
  }
}
