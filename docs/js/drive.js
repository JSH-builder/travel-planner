/* 구글 드라이브 저장소: 사진·영상은 소유자 드라이브의 '희희락락/여행·데이트·일상/이름' 폴더로.
 *
 * - 올리기: 서버 함수(drive)가 '이어 올리기' 주소를 만들어 주면, 휴대폰이 그 주소로 파일을 바로 보낸다
 *   (Supabase를 거치지 않음 · 크기 제한 없음 · 큰 영상도 끊기면 이어서)
 * - 보기: 앱 안 주소 __drive/파일ID 를 서비스 워커가 받아 드라이브에서 가져온다 (토큰은 서비스 워커에 넘겨 둠)
 * - DB에는 경로 대신 'gd:파일ID'만 저장
 */
import { accessToken } from "./auth.js?v=2612070306";

const cfg = () => window.TRAVEL_CONFIG || {};
export const isDrivePath = (p) => String(p || "").startsWith("gd:");
export const driveId = (p) => String(p).slice(3);
/** 앱 안 주소 (서비스 워커가 드라이브에서 가져옴) */
export const driveUrl = (p) => new URL(`__drive/${encodeURIComponent(driveId(p))}`, location.origin + location.pathname).href;

export const driveFn = (body) => fn(body);
async function fn(body) {
  const t = accessToken();
  let owner = null;
  try {
    owner = localStorage.getItem("ownerKey"); // 예전 방식(소유자 키) 로그인도 지원
  } catch {}
  const res = await fetch(`${cfg().url}/functions/v1/drive`, {
    method: "POST",
    headers: { apikey: cfg().key, "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify({ ...body, ...(owner && !t ? { owner_key: owner } : {}) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "드라이브 요청 실패");
  return data;
}

// ---------- 보기용 토큰 → 서비스 워커 ----------
let tokenAt = 0;
/** 보기용 토큰을 받아 서비스 워커가 쓰게 저장 (50분마다) */
export async function shareTokenWithSW(force = false) {
  if (!force && Date.now() - tokenAt < 50 * 60 * 1000) return true;
  let owner = null;
  try {
    owner = localStorage.getItem("ownerKey");
  } catch {}
  if ((!accessToken() && !owner) || navigator.onLine === false) return false;
  try {
    const { access_token, expires_at } = await fn({ action: "token" });
    const box = await caches.open("drive-token");
    await box.put("./__drive_token", new Response(JSON.stringify({ token: access_token, exp: expires_at }), { headers: { "Content-Type": "application/json" } }));
    tokenAt = Date.now();
    return true;
  } catch {
    return false; // 드라이브 미연결 등 → 저장본(서비스 워커 캐시)으로
  }
}
setInterval(() => shareTokenWithSW(), 10 * 60 * 1000);

/** 드라이브 연결 주소 (소유자만) → 구글 동의 화면으로 이동 */
export async function connectDrive() {
  const back = location.origin + location.pathname;
  const { url } = await fn({ action: "connect_url", back });
  location.href = url;
}

/** 파일 하나 올리기 → {path:'gd:ID', kind} */
export async function uploadToDrive(tripId, title, file, onProgress) {
  const mime = file.type || "application/octet-stream";
  const { upload_url } = await fn({ action: "upload", trip: tripId, title, name: file.name || `photo-${Date.now()}`, mime, size: file.size });
  const res = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", upload_url);
    xhr.setRequestHeader("Content-Type", mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve(xhr.responseText) : reject(new Error(`드라이브 업로드 실패 (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("네트워크 오류로 드라이브에 올리지 못했어요"));
    xhr.send(file);
  });
  const id = JSON.parse(res || "{}").id;
  if (!id) throw new Error("드라이브 파일 ID를 받지 못했어요");
  return { path: `gd:${id}`, kind: mime.startsWith("video/") ? "video" : "photo", mime };
}

/** 노래 파일 올리기 → 드라이브 희희락락/음악 (노트북 작업기가 1분쯤 뒤 받아 감) */
const AUDIO_MIME = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", flac: "audio/flac", ogg: "audio/ogg" };
export async function uploadSong(file, onProgress) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const mime = file.type?.startsWith("audio/") ? file.type : AUDIO_MIME[ext];
  if (!mime) throw new Error("mp3·m4a 같은 노래 파일만 올릴 수 있어요");
  const { upload_url } = await fn({ action: "music_upload", name: file.name, mime, size: file.size });
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", upload_url);
    xhr.setRequestHeader("Content-Type", mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`드라이브 업로드 실패 (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("네트워크 오류로 올리지 못했어요"));
    xhr.send(file);
  });
}

export async function deleteDriveFiles(paths) {
  const ids = paths.filter(isDrivePath).map(driveId);
  if (ids.length) await fn({ action: "delete", ids }).catch((e) => console.warn("드라이브 파일을 지우지 못했어요:", e.message));
}

export const driveStatus = () => fetch(`${cfg().url}/rest/v1/rpc/drive_status`, {
  method: "POST", headers: { apikey: cfg().key, "Content-Type": "application/json", ...(accessToken() ? { Authorization: `Bearer ${accessToken()}` } : {}) }, body: "{}",
}).then((r) => r.json()).catch(() => ({ connected: false }));
