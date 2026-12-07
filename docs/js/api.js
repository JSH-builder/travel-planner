/* Supabase 연결: RPC 호출, 사진·영상 업로드 */
import * as off from "./offline.js?v=2612080009";
import { store } from "./util.js?v=2612080009";
import { accessToken, refresh, signedIn } from "./auth.js?v=2612080009";
import { deleteDriveFiles, driveUrl, isDrivePath, uploadToDrive } from "./drive.js?v=2612080009";

export const CFG = window.TRAVEL_CONFIG || {};
export const MAX_VIDEO_MB = 50; // Supabase 저장소 한도 (사진·영상은 이제 구글 드라이브라 바우처 등에만 해당)

function headers(extra = {}) {
  const h = { apikey: CFG.key, ...extra };
  const t = accessToken(); // 구글 로그인한 경우: 허락된 계정인지 서버가 이 토큰으로 확인
  if (t) h.Authorization = `Bearer ${t}`;
  else {
    if (!String(CFG.key).startsWith("sb_")) h.Authorization = `Bearer ${CFG.key}`;
    const k = store("ownerKey");
    if (k) h["x-owner-key"] = k; // 구글 로그인 대신 소유자 키로 로그인한 기기 (DB 잠금이 이 머리글로 확인)
  }
  return h;
}

/** 실제 요청. 연결 문제면 e.offline = true (빨리 연결이 끊긴 경우) / e.slow = true (응답이 너무 늦음) */
async function send(fn, params, retried = false) {
  if (navigator.onLine === false) throw Object.assign(new Error("오프라인이에요"), { offline: true });
  if (signedIn()) await refresh();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await fetch(`${CFG.url}/rest/v1/rpc/${REMOTE[fn] || fn}`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(params),
      signal: ctrl.signal,
    });
  } catch (e) {
    const slow = e.name === "AbortError";
    throw Object.assign(new Error(slow ? "연결이 너무 느려요. 잠시 후 다시 시도해 주세요" : "오프라인이에요"), { offline: !slow, slow });
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  // 토큰이 막 만료됐으면 한 번 새로 받아 다시 시도
  if (res.status === 401 && signedIn() && !retried && (await refresh(true))) return send(fn, params, true);
  if (!res.ok) throw Object.assign(new Error(data?.message || res.statusText || "요청 실패"), { status: res.status });
  return data;
}

// 버튼을 누르고 서버를 기다리는 동안 화면 맨 위에 얇은 막대 (반응이 없어 보이지 않게). 백그라운드 확인은 제외
const QUIET = new Set(["trip_rev", "worker_status"]);
let busyN = 0;
let busyT = 0;
function busy(d) {
  busyN = Math.max(0, busyN + d);
  clearTimeout(busyT);
  if (busyN) busyT = setTimeout(() => document.body.classList.add("net-busy"), 120);
  else document.body.classList.remove("net-busy");
}

// 화면은 가벼운 여행 데이터(get_trip_lite: 스팟 상세·모아 온 사진은 일부만)를 받고, 스팟을 열 때 그 스팟 전체(get_item)를 받는다.
// 전체가 꼭 필요한 곳(오프라인 저장·여행 삭제)은 'get_trip_full' = 서버의 get_trip
const REMOTE = { get_trip: "get_trip_lite", get_trip_full: "get_trip" };
const FULL = new Map(); // 열어 본 스팟의 전체 정보 (바뀌지 않았으면 다시 받지 않음)
function mergeFull(data) {
  if (data?.items) {
    data.items = data.items.map((i) => {
      const f = i.lite && FULL.get(i.id);
      return f && f.updated_at === i.updated_at ? f : i;
    });
  }
  return data;
}
/** 스팟 하나 전체 (상세 정보·모아 온 사진 전부) */
export async function fullItem(trip, id) {
  const r = await rpc("get_item", { p_trip: trip, p_item: id });
  if (r) FULL.set(id, r);
  return r;
}

/** Supabase 함수 호출. 연결이 없으면 저장본을 보여 주고, 가능한 변경은 모아 뒀다가 연결되면 보낸다 (offline.js) */
export async function rpc(fn, params = {}) {
  if (fn === "get_trip") return mergeFull(await rpcBusy(fn, params));
  return rpcBusy(fn, params);
}
async function rpcBusy(fn, params) {
  if (QUIET.has(fn)) return rpcInner(fn, params);
  busy(1);
  try {
    return await rpcInner(fn, params);
  } finally {
    busy(-1);
  }
}

async function rpcInner(fn, params) {
  if (fn === "get_trip" && off.pendingCount()) {
    const left = await off.flush(send);
    if (left) {
      off.setOffline(true);
      return off.cached(fn, params);
    }
  }
  try {
    const data = await send(fn, params);
    off.setOffline(false);
    return off.remember(fn, params, data);
  } catch (e) {
    if (!e.offline && !e.slow) throw e;
    const saved = off.cached(fn, params);
    if (saved !== undefined && saved !== null) {
      off.setOffline(true);
      return saved;
    }
    if (e.offline && off.canQueue(fn, params)) {
      off.setOffline(true);
      return off.queue(fn, params);
    }
    if (e.offline) off.setOffline(true);
    throw e.offline ? new Error("오프라인이라 지금은 할 수 없어요. 연결되면 다시 시도해 주세요") : e;
  }
}

/** 연결이 돌아오면 모아 둔 변경을 보낸다 */
export const flushOutbox = () => off.flush(send).then((left) => {
  if (!left) off.setOffline(false);
  return left;
});

export const ownerKey = () => store("ownerKey");
export const ownerRpc = (fn, params = {}) => rpc(fn, { p_owner_key: ownerKey(), ...params });

// ---------- 파일 주소 ----------
// 사진·영상: 공개 저장소(photos) 주소. 예약·바우처 원본({여행}/docs/...): 비공개 저장소(vault) → 서버 함수가 발급한 1시간짜리 주소
const FILES_FN = () => `${CFG.url}/functions/v1/files`;
export const isDocPath = (p) => String(p || "").split("/")[1] === "docs";
const SIGN_KEY = "off:signed";
const SIGN_FRESH_MS = 50 * 60 * 1000; // 1시간짜리 주소를 50분마다 새로
let signed = (() => {
  try {
    return JSON.parse(localStorage.getItem(SIGN_KEY) || "{}");
  } catch {
    return {};
  }
})();

export const fileUrl = (path) => {
  if (!path) return "";
  if (isDrivePath(path)) return driveUrl(path); // 구글 드라이브 (서비스 워커가 가져옴)
  // 오프라인에서는 지난 주소(만료돼도)로 서비스 워커 저장본을 찾는다
  if (isDocPath(path)) return signed[path]?.url || "";
  return `${CFG.url}/storage/v1/object/public/photos/${path.split("/").map(encodeURIComponent).join("/")}`;
};

async function filesFn(body) {
  const k = !accessToken() && store("ownerKey");
  const h = headers({ "Content-Type": "application/json" });
  delete h["x-owner-key"]; // 서버 함수는 이 머리글을 허용하지 않음(브라우저가 막음) → 소유자 키는 본문으로
  const res = await fetch(FILES_FN(), { method: "POST", headers: h,
    body: JSON.stringify(k ? { owner_key: k, ...body } : body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "파일 요청 실패");
  return data;
}

/** 바우처 원본 보기 주소를 받아 둔다 (없거나 오래된 것만). 새로 받은 게 있으면 true */
export async function signDocs(tripId, paths) {
  const now = Date.now();
  const need = [...new Set(paths.filter(isDocPath))].filter((p) => !signed[p] || now - signed[p].at > SIGN_FRESH_MS);
  if (!need.length || navigator.onLine === false) return false;
  try {
    const { urls = {} } = await filesFn({ action: "sign", trip: tripId, paths: need });
    if (!Object.keys(urls).length) return false;
    for (const [p, url] of Object.entries(urls)) signed[p] = { url, at: now };
    try {
      localStorage.setItem(SIGN_KEY, JSON.stringify(signed));
    } catch {}
    return true;
  } catch {
    return false; // 연결 문제 → 지난 주소로 (오프라인 저장본)
  }
}

async function compressImage(file, max = 1800, quality = 0.84) {
  if (file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b || file), "image/jpeg", quality));
}

const EXT = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "application/pdf": "pdf",
};

/** 사진은 줄여서, 영상은 그대로 올린다. {path, kind} 반환. onProgress(0~1) */
export async function uploadFile(tripId, file, onProgress, { folder = "", max = 1800, quality = 0.84 } = {}) {
  const isVideo = file.type.startsWith("video/");
  const isPdf = file.type === "application/pdf";
  // 사진·영상(바우처 제외)은 소유자의 구글 드라이브로 원본 그대로 (크기 제한 없음)
  if (folder !== "docs" && (isVideo || file.type.startsWith("image/"))) {
    let title = "";
    try {
      title = (JSON.parse(store("recentTrips") || "[]").find((r) => r.id === tripId) || {}).title || "";
    } catch {}
    return uploadToDrive(tripId, title, file, onProgress);
  }
  if (isVideo && file.size > MAX_VIDEO_MB * 1024 * 1024) {
    throw new Error(`영상은 ${MAX_VIDEO_MB}MB 이하만 올릴 수 있어요 (무료 저장 공간 한도). 짧게 잘라서 올려 주세요.`);
  }
  const blob = isVideo || isPdf ? file : await compressImage(file, max, quality);
  const type = blob.type || file.type;
  const ext = EXT[type];
  if (!ext) throw new Error("지원하지 않는 형식이에요 (사진: JPG·PNG·WEBP·GIF / 영상: MP4·MOV·WEBM / 문서: PDF)");
  const path = `${tripId}/${folder ? `${folder}/` : ""}${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const bucket = isDocPath(path) ? "vault" : "photos"; // 예약·바우처 원본은 비공개 저장소

  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${CFG.url}/storage/v1/object/${bucket}/${path}`);
    Object.entries(headers({ "Content-Type": type })).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status < 300) return resolve();
      let msg = "업로드 실패";
      try {
        msg = JSON.parse(xhr.responseText).message || msg;
      } catch {}
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("네트워크 오류로 업로드하지 못했어요"));
    xhr.send(blob);
  });
  return { path, kind: isVideo ? "video" : isPdf ? "pdf" : "photo", mime: type };
}

/** 저장소 파일 지우기 (서버 함수: 이미 DB에서 지운, 안 쓰이는 파일만 지워짐). 실패해도 화면 작업은 계속 */
export async function deleteFiles(paths) {
  await deleteDriveFiles(paths.filter(Boolean));
  const byTrip = {};
  paths.filter((p) => p && !isDrivePath(p)).forEach((p) => (byTrip[p.split("/")[0]] ||= []).push(p));
  const owner = ownerKey();
  await Promise.all(Object.entries(byTrip).map(([trip, list]) =>
    filesFn({ action: "delete", trip, paths: list, ...(owner ? { owner_key: owner } : {}) })
      .catch((e) => console.warn("파일을 지우지 못했어요:", e.message))));
}
