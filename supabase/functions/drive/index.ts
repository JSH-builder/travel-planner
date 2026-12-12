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
//  - ledger_read / ledger_add / ledger_update / ledger_delete (POST, 로그인) : 가계부 시트 읽기·한 줄 추가·고치기·지우기
//      시트 모양: 탭마다 1행 E1=잔액 수식·F1=통장 이름, 2행 제목, 3행부터 A 년/월 · B 일자 · C 대분류 · D 소분류 · E 금액(지출은 -) · F 내용
//      'A만 있는 줄' = 월 구분줄. 수식·G열 표·서식은 건드리지 않고 A~F 칸만 다룬다
//  - ledger_sync_trip (POST, 로그인) : 여행·데이트 지출을 '여행'·'데이트' 통장 탭에 맞추기 (추가·고치기·비우기)
//  - music_upload / music_list (POST, 로그인) : 노래 파일을 희희락락/음악에 올리기 · 목록 (노트북 작업기가 받아 가 추억 영상에 씀)
//  - reorg   (POST, 소유자)          : 예전 '여행 노트' 폴더 → '희희락락' 이름 바꾸고, 여행·데이트 폴더를 종류별 폴더로 옮기기 (파일 id는 그대로)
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
const MUSIC_DIR = "음악"; // 추억 영상에 쓸 노래 (앱에서 올리면 노트북 작업기가 받아 감)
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

async function musicFolder() {
  const { data: have } = await sb.rpc("_drive_kind_folder", { p_kind: "music" });
  if (have) return have as string;
  const id = await makeFolder(MUSIC_DIR, await rootFolder());
  await sb.rpc("_drive_kind_folder", { p_kind: "music", p_folder: id });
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

// ---------- 가계부 시트 ----------
const DEFAULT_CATS = ["식비", "문화/여가", "카페/간식", "쇼핑", "기타", "입금"];
type Cell = string | number | boolean | null | undefined;
async function sapi(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    ...init, headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`시트 오류 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
const A1 = (title: string) => `'${title.replace(/'/g, "''")}'`;
async function ledgerId() {
  const { data } = await sb.rpc("_drive_kind_folder", { p_kind: "ledger" });
  if (!data) throw new Error("가계부 시트가 아직 없어요");
  return data as string;
}
async function ledgerTabs(id: string) {
  const meta = await sapi(`${id}?fields=sheets(properties(sheetId,title,gridProperties.rowCount),rowGroups)`);
  return (meta.sheets || []).map((s: { properties: { sheetId: number; title: string }; rowGroups?: unknown[] }) =>
    ({ sheetId: s.properties.sheetId, title: s.properties.title, grouped: (s.rowGroups || []).length > 0 }));
}
async function tabValues(id: string, title: string): Promise<Cell[][]> {
  const r = await sapi(`${id}/values/${encodeURIComponent(`${A1(title)}!A1:F`)}?valueRenderOption=UNFORMATTED_VALUE`);
  return r.values || [];
}
const filled = (r: Cell[] = []) => r.slice(0, 6).some((x) => x !== "" && x != null);
const isHead = (r: Cell[] = []) => !!r[0] && r.slice(1, 6).every((x) => x === "" || x == null);
const clip = (x: unknown, n = 100) => String(x ?? "").trim().slice(0, n);

async function ledgerRead() {
  const id = await ledgerId();
  const tabs = await ledgerTabs(id);
  const vals = await sapi(`${id}/values:batchGet?${tabs.map((t: { title: string }) => `ranges=${encodeURIComponent(`${A1(t.title)}!A1:F`)}`).join("&")}&valueRenderOption=UNFORMATTED_VALUE`);
  let cats = DEFAULT_CATS;
  try {
    const dv = await sapi(`${id}?ranges=${encodeURIComponent(`${A1(tabs[0].title)}!C4`)}&fields=sheets.data.rowData.values.dataValidation.condition.values`);
    const list = dv.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.dataValidation?.condition?.values;
    if (list?.length) cats = list.map((v: { userEnteredValue: string }) => v.userEnteredValue);
  } catch { /* 기본 분류 */ }
  return {
    url: `https://docs.google.com/spreadsheets/d/${id}/edit`, cats,
    tabs: tabs.map((t: { sheetId: number; title: string; grouped: boolean }, k: number) => {
      const v: Cell[][] = vals.valueRanges?.[k]?.values || [];
      const rows = v.slice(2).map((r, i) => ({ r, row: i + 3 })).filter((x) => filled(x.r)).map(({ r, row }) => isHead(r)
        ? { row, head: true, ym: String(r[0]) }
        : { row, ym: String(r[0] ?? ""), day: String(r[1] ?? ""), cat: String(r[2] ?? ""), sub: String(r[3] ?? ""), amount: Number(r[4]) || 0, memo: String(r[5] ?? "") });
      return { sheetId: t.sheetId, title: t.title, grouped: t.grouped, balance: Number(v[0]?.[4]) || 0, account: String(v[0]?.[5] ?? ""), rows };
    }),
  };
}
function rowValues(b: Record<string, unknown>): Cell[] {
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || Math.abs(amount) > 1e10) throw new Error("금액을 확인해 주세요");
  const ym = clip(b.ym, 20), day = clip(b.day, 10);
  if (!/^\d{2}년\d{1,2}월$/.test(ym) || !/^\d{1,2}일$/.test(day)) throw new Error("날짜 형식이 맞지 않아요");
  return [ym, day, clip(b.cat, 30), clip(b.sub), Math.round(amount), clip(b.memo)];
}
async function findTab(id: string, title: unknown) {
  const tab = (await ledgerTabs(id)).find((t: { title: string }) => t.title === title);
  if (!tab) throw new Error("통장 탭을 찾을 수 없어요");
  return tab as { sheetId: number; title: string; grouped: boolean };
}
/** 시트가 그사이 바뀌었으면 고치지 않음 (다른 줄을 잘못 고치지 않게) */
async function checkRow(id: string, title: string, row: number, old: unknown) {
  if (!Number.isInteger(row) || row < 3) throw new Error("잘못된 줄");
  const r = await sapi(`${id}/values/${encodeURIComponent(`${A1(title)}!A${row}:F${row}`)}?valueRenderOption=UNFORMATTED_VALUE`);
  const now = (r.values?.[0] || []).slice(0, 6).map((x: Cell) => String(x ?? ""));
  const want = (Array.isArray(old) ? old : []).slice(0, 6).map((x) => String(x ?? ""));
  while (now.length < 6) now.push("");
  while (want.length < 6) want.push("");
  if (now.join("\u0001") !== want.join("\u0001")) throw Object.assign(new Error("시트가 그사이 바뀌었어요. 새로고침 뒤 다시 해 주세요"), { status: 409 });
}
async function ledgerAdd(b: Record<string, unknown>) {
  const id = await ledgerId();
  const tab = await findTab(id, b.tab);
  const vals = rowValues(b);
  const v = await tabValues(id, tab.title);
  let last = 2; // 마지막으로 무언가 적힌 줄 (1부터)
  v.forEach((r, i) => { if (i >= 2 && filled(r)) last = i + 1; });
  const heads = v.map((r, i) => ({ r, row: i + 1 })).filter((x) => x.row >= 3 && isHead(x.r));
  const lastData = [...v.keys()].reverse().map((i) => ({ r: v[i], row: i + 1 })).find((x) => x.row >= 3 && filled(x.r) && !isHead(x.r));
  const curYm = heads.length ? String(heads[heads.length - 1].r[0]) : String(lastData?.r[0] ?? "");
  let n = last + 1;
  const data: { range: string; values: Cell[][] }[] = [];
  const requests: unknown[] = [];
  // 월 구분줄을 쓰는 탭에서 새 달 첫 내역이면: 구분줄 만들고, 지난달 줄들은 묶어서 접기 (지금 하시던 방식)
  if (heads.length && vals[0] !== curYm) {
    const prevHead = heads[heads.length - 1].row;
    if (tab.grouped && last > prevHead) {
      const range = { sheetId: tab.sheetId, dimension: "ROWS", startIndex: prevHead, endIndex: last };
      requests.push({ addDimensionGroup: { range } }, { updateDimensionGroup: { dimensionGroup: { range, depth: 1, collapsed: true }, fields: "collapsed" } });
    }
    data.push({ range: `${A1(tab.title)}!A${n}`, values: [[vals[0]]] });
    n++;
  }
  data.push({ range: `${A1(tab.title)}!A${n}:F${n}`, values: [vals] });
  await sapi(`${id}/values:batchUpdate`, { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data }) });
  if (requests.length) await sapi(`${id}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) }).catch(() => {});
  return { row: n };
}

// ---------- 여행·데이트 지출 → '여행' / '데이트' 통장 탭 맞추기 ----------
// 앱의 여행 지출(expenses)을 기준으로: 새 지출은 한 줄 추가, 바뀐 지출은 그 줄 고치기, 지운 지출은 그 줄 비우기.
// 시트에서 사람이 그 줄을 직접 고쳤으면 건드리지 않음(conflicts).
const TRIP_CAT: Record<string, string> = { food: "식비", shopping: "쇼핑", ticket: "문화/여가", transport: "기타", stay: "기타", etc: "기타" };
const CAT_LABEL: Record<string, string> = { food: "식비", transport: "교통", stay: "숙소", shopping: "쇼핑", ticket: "입장·체험", etc: "기타" };
type Exp = { id: string; title: string; amount: number; category?: string; day_date?: string; created_at: string; to_sheet?: boolean | null; item?: string };
function expVals(e: Exp, title: string): Cell[] {
  const d = e.day_date || e.created_at.slice(0, 10);
  const c = e.category || "etc";
  return [`${d.slice(2, 4)}년${Number(d.slice(5, 7))}월`, `${Number(d.slice(8, 10))}일`, TRIP_CAT[c] || "기타", clip(e.item || e.title),
    -Math.round(Number(e.amount) || 0), clip(`${title} · ${CAT_LABEL[c] || "기타"}`)];
}
async function syncTrip(trip: string) {
  if (!UUID.test(trip)) throw new Error("잘못된 여행 id");
  const { data: st } = await sb.rpc("_sheet_state", { p_trip: trip });
  if (!st?.trip || !["trip", "date"].includes(st.trip.kind)) throw new Error("여행·데이트를 찾을 수 없어요");
  const id = await ledgerId();
  const word = st.trip.kind === "date" ? "데이트" : "여행"; // 여행 → 여행 통장, 데이트 → 데이트 통장
  const tab = (await ledgerTabs(id)).find((t: { title: string }) => t.title.includes(word));
  if (!tab) throw new Error(`가계부 시트에 '${word}' 탭이 없어요`);
  const since: string | null = st.trip.since;
  const links = new Map<string, { tab: string; row: number; vals: Cell[]; cleared: boolean }>((st.links || []).map((l: { expense_id: string }) => [l.expense_id, l]));
  const want = (st.expenses as Exp[]).filter((e) => e.to_sheet === true || (e.to_sheet == null && !!since && Date.parse(e.created_at) >= Date.parse(since)))
    .sort((a, b) => (a.day_date || a.created_at).localeCompare(b.day_date || b.created_at));
  const out = { added: 0, updated: 0, cleared: 0, conflicts: 0 };
  const link = (e: string, t: string, row: number, vals: Cell[], cleared: boolean) =>
    sb.rpc("_sheet_link", { p_exp: e, p_trip: trip, p_tab: t, p_row: row, p_vals: vals, p_cleared: cleared });
  for (const e of want) {
    const vals = expVals(e, st.trip.title);
    const l = links.get(e.id);
    links.delete(e.id);
    if (!l || l.cleared) {
      const { row } = await ledgerAdd({ tab: tab.title, ym: vals[0], day: vals[1], cat: vals[2], sub: vals[3], amount: vals[4], memo: vals[5] });
      await link(e.id, tab.title, row, vals, false);
      out.added++;
    } else if (JSON.stringify(l.vals) !== JSON.stringify(vals)) {
      try {
        await checkRow(id, l.tab, l.row, l.vals);
        await sapi(`${id}/values/${encodeURIComponent(`${A1(l.tab)}!A${l.row}:F${l.row}`)}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [vals] }) });
        await link(e.id, l.tab, l.row, vals, false);
        out.updated++;
      } catch {
        out.conflicts++;
      }
    }
  }
  // 앱에서 지웠거나 '시트에 안 적음'으로 바꾼 지출 → 그 줄 비우기
  for (const [e, l] of links) {
    if (l.cleared) continue;
    try {
      await checkRow(id, l.tab, l.row, l.vals);
      await sapi(`${id}/values/${encodeURIComponent(`${A1(l.tab)}!A${l.row}:F${l.row}`)}:clear`, { method: "POST", body: "{}" });
      out.cleared++;
    } catch {
      out.conflicts++;
    }
    await link(e, l.tab, l.row, l.vals, true);
  }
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

    // 노래: 휴대폰에서 고른 노래 파일 → 드라이브 희희락락/음악 → 노트북 작업기가 받아 감
    if (body.action === "music_upload") {
      const mime = String(body.mime || "");
      if (!/^audio\//.test(mime)) return json({ error: "노래 파일(mp3·m4a 등)만 올릴 수 있어요" }, 400);
      const size = Number(body.size) || 0;
      if (size > 60 * 1024 * 1024) return json({ error: "60MB보다 큰 파일은 올릴 수 없어요" }, 400);
      const res = await gapi("/upload/drive/v3/files?uploadType=resumable&fields=id", {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": mime,
          ...(size > 0 ? { "X-Upload-Content-Length": String(size) } : {}),
          ...(origin && ORIGINS.includes(origin) ? { Origin: origin } : {}),
        },
        body: JSON.stringify({ name: clean(String(body.name || "노래")).slice(0, 120), parents: [await musicFolder()] }),
      });
      const uploadUrl = res.headers.get("location");
      if (!uploadUrl) return json({ error: "업로드 주소를 받지 못했어요" }, 502);
      return json({ upload_url: uploadUrl });
    }
    if (body.action === "music_list") {
      const folder = await musicFolder();
      const q = encodeURIComponent(`'${folder}' in parents and trashed = false`);
      const res = await gapi(`/drive/v3/files?q=${q}&fields=files(id,name,size,mimeType,createdTime)&orderBy=createdTime%20desc&pageSize=200`);
      return json({ files: (await res.json()).files || [] });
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

    if (body.action === "ledger_read") return json(await ledgerRead());
    if (body.action === "ledger_add") return json(await ledgerAdd(body));
    if (body.action === "ledger_sync_trip") return json(await syncTrip(String(body.trip || "")));
    if (body.action === "ledger_update" || body.action === "ledger_delete") {
      const id = await ledgerId();
      const tab = await findTab(id, body.tab);
      const row = Number(body.row);
      try {
        await checkRow(id, tab.title, row, body.old);
      } catch (e) {
        return json({ error: (e as Error).message }, (e as { status?: number }).status || 400);
      }
      const range = `${A1(tab.title)}!A${row}:F${row}`;
      if (body.action === "ledger_update") {
        await sapi(`${id}/values/${encodeURIComponent(range)}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [rowValues(body)] }) });
      } else {
        await sapi(`${id}/values/${encodeURIComponent(range)}:clear`, { method: "POST", body: "{}" }); // 줄은 남기고 칸만 비움 (G열 표·묶음이 밀리지 않게)
      }
      return json({ ok: true });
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
