// 구글 드라이브 저장소 서버 함수 (Supabase Edge Function 'drive')
//
// 사진·영상은 소유자의 구글 드라이브 '희희락락' 폴더에 저장한다. 두 사람(허락된 구글 계정) 누가 올려도 같은 드라이브로.
//  폴더: 희희락락 / 여행 / <여행 이름>,  희희락락 / 데이트 / <2026.12.06 데이트 이름>,  희희락락 / 일상
//  - connect_url (POST, 소유자 로그인) : 드라이브 연결용 구글 동의 주소 발급
//  - GET ?code=&state=                 : 구글이 돌려보낸 연결 결과 → 갱신 토큰 저장(비공개 표)
//  - upload  (POST, 로그인)            : 여행 폴더 안에 '이어 올리기' 업로드 주소 발급 → 파일은 휴대폰에서 구글로 바로 올라감
//  - token   (POST, 로그인)            : 보기용 접근 토큰(1시간, drive.file = 이 앱이 만든 파일만)
//  - delete  (POST, 로그인)            : 드라이브 파일 지우기 (이 앱이 만든 파일만 가능)
//  - ledger  (POST, 로그인)            : 가계부 시트(희희락락 가계부) id — 없으면 소유자가 만들 때 새로 만듦
//  - reorg   (POST, 소유자)            : 예전 '여행 노트' 폴더 → '희희락락' 이름 바꾸고, 여행·데이트 폴더를 종류별 폴더로 옮기기 (파일 id는 그대로)
// 로그인 = Supabase 로그인 토큰의 이메일이 허락된 계정(app_members)이거나, 작업기의 소유자 키.
// 비밀값: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (Edge Function Secrets)
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const sb = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CID = Deno.env.get("GOOGLE_CLIENT_ID") || "";
const CSECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
// 연결 요청 서명 키: 따로 정하지 않으면 서버에만 있는 service_role 키로 (밖에 나가지 않음)
const STATE_SECRET = Deno.env.get("DRIVE_STATE_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const SELF = `${URL_}/functions/v1/drive`;
const ORIGINS = ["https://jsh-builder.github.io", "http://127.0.0.1:8766", "http://localhost:8766"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FOLDER = "application/vnd.google-apps.folder";

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

// ---------- 서명된 state (연결 요청 위조 방지) ----------
const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmac(s: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(STATE_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(s)));
}
async function makeState(back: string) {
  const body = b64u(enc.encode(JSON.stringify({ back, exp: Date.now() + 10 * 60 * 1000 })));
  return `${body}.${await hmac(body)}`;
}
async function readState(state: string) {
  const [body, sig] = state.split(".");
  if (!body || !sig || sig !== (await hmac(body))) return null;
  const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
  return data.exp > Date.now() ? data : null;
}
const safeBack = (u: string) => (ORIGINS.some((o) => u.startsWith(o + "/")) ? u : `${ORIGINS[0]}/travel-planner/`);

// ---------- 누가 부르는지 ----------
async function caller(req: Request, body: Record<string, unknown>) {
  if (typeof body.owner_key === "string" && body.owner_key.length >= 24) {
    const { data } = await sb.rpc("_owner_ok", { p_key: body.owner_key });
    if (data === true) return { ok: true, owner: true };
  }
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || token.startsWith("sb_")) return { ok: false };
  const user = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data, error } = await user.rpc("my_account");
  if (error || !data?.member) return { ok: false };
  return { ok: true, owner: data.role === "owner", email: data.email as string };
}

// ---------- 구글 토큰 ----------
let cached: { token: string; exp: number } | null = null;
async function accessToken() {
  if (cached && cached.exp > Date.now() + 120_000) return cached.token;
  const { data } = await sb.rpc("_drive_get");
  if (!data?.refresh_token) throw new Error("드라이브가 아직 연결되지 않았어요 (계정 화면에서 '내 구글 드라이브 연결')");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CID, client_secret: CSECRET, refresh_token: data.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(`드라이브 연결이 끊겼어요. 다시 연결해 주세요 (${j.error || res.status})`);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}
async function gapi(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://www.googleapis.com${path}`, {
    ...init, headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.headers || {}) },
  });
  if (!res.ok && res.status !== 204) throw new Error(`드라이브 오류 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}
async function makeFolder(name: string, parent?: string) {
  const res = await gapi("/drive/v3/files?fields=id", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }),
  });
  return (await res.json()).id as string;
}
const ROOT_NAME = "희희락락";
const KIND_DIR: Record<string, string> = { trip: "여행", date: "데이트", life: "일상" };
const clean = (n: string) => n.replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 80) || "기록";

async function rootFolder() {
  const { data: d } = await sb.rpc("_drive_get");
  let root = d?.root_folder as string | undefined;
  if (!root) {
    root = await makeFolder(ROOT_NAME);
    await sb.rpc("_drive_save", { p: { root_folder: root } });
  }
  return root;
}
/** 종류별 폴더 (여행 / 데이트 / 일상), 없으면 만들기 */
async function kindFolder(kind: string) {
  const k = KIND_DIR[kind] ? kind : "trip";
  const { data: have } = await sb.rpc("_drive_kind_folder", { p_kind: k });
  if (have) return have as string;
  const id = await makeFolder(KIND_DIR[k], await rootFolder());
  await sb.rpc("_drive_kind_folder", { p_kind: k, p_folder: id });
  return id;
}
type TripInfo = { kind?: string; title?: string; start_date?: string };
const folderName = (t: TripInfo, fallback: string) =>
  clean(t.kind === "date" && t.start_date ? `${t.start_date.replaceAll("-", ".")} ${t.title || ""}` : t.title || fallback || "여행");

/** 올릴 폴더: 일상은 '일상'에 바로, 여행·데이트는 종류 폴더 안에 하나씩 */
async function tripFolder(trip: string, title: string) {
  const { data: t } = await sb.rpc("_drive_trip_info", { p_trip: trip });
  const info = (t || {}) as TripInfo;
  if (info.kind === "life") return kindFolder("life");
  const { data: have } = await sb.rpc("_drive_trip_folder", { p_trip: trip });
  if (have) return have as string;
  const id = await makeFolder(folderName(info, title), await kindFolder(info.kind || "trip"));
  await sb.rpc("_drive_trip_folder", { p_trip: trip, p_folder: id });
  return id;
}

/** 예전 구조 정리: 맨 위 폴더 이름 → 희희락락, 여행·데이트 폴더 → 종류 폴더 안으로 (파일은 그대로라 앱의 사진 주소도 그대로) */
async function reorganize() {
  const root = await rootFolder();
  await gapi(`/drive/v3/files/${root}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: ROOT_NAME }) });
  const { data: rows } = await sb.rpc("_drive_all_trip_folders");
  const out: string[] = [];
  for (const r of (rows || []) as { folder_id: string; kind: string; title: string; start_date?: string }[]) {
    if (r.kind === "life") {
      // 일상 보관함 폴더가 따로 생겼었다면 그 폴더를 '일상'으로 씀
      const { data: lifeDir } = await sb.rpc("_drive_kind_folder", { p_kind: "life" });
      if (!lifeDir) {
        await gapi(`/drive/v3/files/${r.folder_id}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: KIND_DIR.life }) });
        await sb.rpc("_drive_kind_folder", { p_kind: "life", p_folder: r.folder_id });
        out.push(`일상 ← ${r.title}`);
        continue;
      }
      if (lifeDir === r.folder_id) continue;
    }
    const parent = await kindFolder(r.kind);
    if (parent === r.folder_id) continue;
    const f = await (await gapi(`/drive/v3/files/${r.folder_id}?fields=parents`)).json();
    const parents: string[] = f.parents || [];
    const name = r.kind === "life" ? undefined : folderName(r, r.title);
    if (parents.includes(parent) && parents.length === 1 && !name) continue;
    const q = new URLSearchParams({ fields: "id" });
    if (!parents.includes(parent)) q.set("addParents", parent);
    const remove = parents.filter((x) => x !== parent);
    if (remove.length) q.set("removeParents", remove.join(","));
    await gapi(`/drive/v3/files/${r.folder_id}?${q}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(name ? { name } : {}) });
    out.push(`${KIND_DIR[r.kind] || "여행"} / ${name || r.title}`);
  }
  for (const k of Object.keys(KIND_DIR)) await kindFolder(k); // 여행·데이트·일상 폴더는 비어 있어도 미리
  return out;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const H = cors(origin);
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...H, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: H });

  // 구글이 돌려보낸 연결 결과
  if (req.method === "GET") {
    const u = new URL(req.url);
    const st = await readState(u.searchParams.get("state") || "").catch(() => null);
    if (!st) return new Response("연결 요청이 만료됐거나 올바르지 않아요. 앱에서 다시 시도해 주세요.", { status: 400 });
    const back = safeBack(st.back);
    const code = u.searchParams.get("code");
    if (!code) return Response.redirect(`${back}#/login?drive=cancel`, 302);
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: CID, client_secret: CSECRET, redirect_uri: SELF, grant_type: "authorization_code" }),
    });
    const j = await res.json();
    if (!res.ok || !j.refresh_token) return Response.redirect(`${back}#/login?drive=fail`, 302);
    let account = "";
    try {
      account = JSON.parse(atob(j.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email || "";
    } catch {}
    await sb.rpc("_drive_save", { p: { refresh_token: j.refresh_token, account } });
    cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
    return Response.redirect(`${back}#/login?drive=ok`, 302);
  }
  if (req.method !== "POST") return json({ error: "POST만 가능해요" }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "잘못된 요청" }, 400);
  }
  try {
    const who = await caller(req, body);
    if (!who.ok) return json({ error: "로그인이 필요해요" }, 401);

    if (body.action === "connect_url") {
      if (!who.owner) return json({ error: "소유자만 드라이브를 연결할 수 있어요" }, 403);
      if (!CID || !CSECRET || !STATE_SECRET) return json({ error: "서버에 구글 연결 정보(비밀값)가 아직 없어요" }, 500);
      const q = new URLSearchParams({
        client_id: CID, redirect_uri: SELF, response_type: "code", access_type: "offline", prompt: "consent",
        scope: "https://www.googleapis.com/auth/drive.file openid email", state: await makeState(String(body.back || "")),
        include_granted_scopes: "true",
      });
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }

    if (body.action === "token") {
      await accessToken();
      return json({ access_token: cached!.token, expires_at: cached!.exp });
    }

    if (body.action === "upload") {
      const trip = String(body.trip || "");
      if (!UUID.test(trip)) return json({ error: "잘못된 여행 id" }, 400);
      const { data: exists } = await sb.rpc("trip_exists", { p_id: trip });
      if (exists !== true) return json({ error: "여행을 찾을 수 없어요" }, 404);
      const mime = String(body.mime || "application/octet-stream");
      if (!/^(image|video)\//.test(mime)) return json({ error: "사진·영상만 올릴 수 있어요" }, 400);
      const folder = await tripFolder(trip, String(body.title || ""));
      const res = await gapi("/upload/drive/v3/files?uploadType=resumable&fields=id,mimeType", {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": mime,
          ...(Number(body.size) > 0 ? { "X-Upload-Content-Length": String(Number(body.size)) } : {}),
          ...(origin && ORIGINS.includes(origin) ? { Origin: origin } : {}), // 브라우저가 이 주소로 바로 올릴 수 있게
        },
        body: JSON.stringify({ name: String(body.name || "file").slice(0, 200), parents: [folder] }),
      });
      const uploadUrl = res.headers.get("location");
      if (!uploadUrl) return json({ error: "업로드 주소를 받지 못했어요" }, 502);
      return json({ upload_url: uploadUrl });
    }

    // 가계부 시트: 앱이 직접 만든 시트라 drive.file 권한으로 읽고 쓸 수 있다 (희희락락 폴더 안)
    if (body.action === "ledger") {
      const { data: have } = await sb.rpc("_drive_kind_folder", { p_kind: "ledger" });
      if (have) return json({ id: have, url: `https://docs.google.com/spreadsheets/d/${have}/edit` });
      if (!who.owner) return json({ error: "소유자만 만들 수 있어요" }, 403);
      const res = await gapi("/drive/v3/files?fields=id", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "희희락락 가계부", mimeType: "application/vnd.google-apps.spreadsheet", parents: [await rootFolder()] }),
      });
      const id = (await res.json()).id as string;
      await sb.rpc("_drive_kind_folder", { p_kind: "ledger", p_folder: id });
      return json({ id, url: `https://docs.google.com/spreadsheets/d/${id}/edit`, created: true });
    }

    if (body.action === "reorg") {
      if (!who.owner) return json({ error: "소유자만 할 수 있어요" }, 403);
      return json({ moved: await reorganize() });
    }

    if (body.action === "delete") {
      const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{10,}$/.test(x)).slice(0, 200);
      let n = 0;
      for (const id of ids) {
        try {
          await gapi(`/drive/v3/files/${id}`, { method: "DELETE" });
          n++;
        } catch {}
      }
      return json({ deleted: n });
    }

    return json({ error: "알 수 없는 작업" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
