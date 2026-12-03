// 파일 처리 서버 함수 (Supabase Edge Function 'files')
//
// 저장소 목록 조회·익명 지우기를 막았기 때문에(supabase/patch_lockdown.sql), 파일 지우기와 바우처 보기는 여기서만 한다.
//  - delete : 여행 id가 맞고, 어디에도 쓰이지 않는 파일만 지운다 (DB에서 먼저 지운 뒤 호출). 소유자 키가 있으면 확인 없이
//  - sign   : 그 여행의 바우처 파일만, 1시간짜리 보기 주소 발급 (비공개 저장소 'vault')
//  - rotate : 소유자 키로 여행 id를 새로 발급 (파일을 새 폴더로 옮기고, 바우처는 비공개 저장소로)
// 공개 키(publishable)로 부르므로 verify_jwt = false. 권한은 아래에서 직접 확인한다.
// DB는 테이블 직접 권한 없이 service_role 전용 함수(_owner_ok·_files_in_use·_voucher_files·_rotate_trip)로만 다룬다.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const isDoc = (p: string) => p.split("/")[1] === "docs"; // 바우처 원본은 {trip}/docs/... → 비공개 저장소

async function tripExists(id: string) {
  if (!UUID.test(id)) return false;
  const { data, error } = await sb.rpc("trip_exists", { p_id: id });
  if (error) throw new Error(error.message);
  return data === true;
}

async function isOwner(key: unknown) {
  if (typeof key !== "string" || key.length < 24) return false;
  const { data, error } = await sb.rpc("_owner_ok", { p_key: key });
  if (error) throw new Error(error.message);
  return data === true;
}

/** 허락된 구글 계정으로 로그인했는지 (로그인 토큰의 이메일이 app_members에 있는지) */
async function isMember(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || token.startsWith("sb_")) return false;
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false },
  });
  const { data } = await user.rpc("my_account");
  return data?.member === true;
}

const cleanPaths = (trip: string, paths: unknown) =>
  (Array.isArray(paths) ? paths : [])
    .filter((p): p is string => typeof p === "string" && p.startsWith(`${trip}/`) && !p.includes("..") && p.length < 400)
    .slice(0, 1000);

async function remove(paths: string[]) {
  const docs = paths.filter(isDoc);
  const rest = paths.filter((p) => !isDoc(p));
  // 예전에 공개 저장소에 올라간 바우처도 있을 수 있어 docs는 양쪽에서 지운다
  const jobs = [];
  if (docs.length) jobs.push(sb.storage.from("vault").remove(docs), sb.storage.from("photos").remove(docs));
  if (rest.length) jobs.push(sb.storage.from("photos").remove(rest));
  const res = await Promise.all(jobs);
  const err = res.find((r) => r.error)?.error;
  if (err) throw new Error(err.message);
}

async function listAll(bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw new Error(error.message);
    for (const e of data) {
      const p = `${prefix}/${e.name}`;
      if (e.id === null) out.push(...await listAll(bucket, p)); // 폴더
      else out.push(p);
    }
    if (data.length < 1000) return out;
  }
}

async function pool<T>(list: T[], n: number, fn: (x: T) => Promise<void>) {
  const q = [...list];
  await Promise.all(Array.from({ length: n }, async () => {
    while (q.length) await fn(q.shift()!);
  }));
}

async function rotate(oldId: string, newId: string, ownerKey: string) {
  const files = await listAll("photos", oldId);
  const failed: string[] = [];
  await pool(files, 8, async (p) => {
    const to = newId + p.slice(oldId.length);
    try {
      if (isDoc(p)) {
        const { data, error } = await sb.storage.from("photos").download(p);
        if (error) throw error;
        const up = await sb.storage.from("vault").upload(to, data, { contentType: data.type || undefined, upsert: true });
        if (up.error) throw up.error;
        const rm = await sb.storage.from("photos").remove([p]);
        if (rm.error) throw rm.error;
      } else {
        const { error } = await sb.storage.from("photos").move(p, to);
        if (error) throw error;
      }
    } catch (e) {
      failed.push(`${p}: ${(e as Error).message}`);
    }
  });
  // 하나라도 실패하면 DB는 그대로 둔다 (같은 new_id로 다시 부르면 남은 것만 옮김)
  if (failed.length) return { ok: false, moved: files.length - failed.length, failed: failed.slice(0, 20), new_id: newId };
  // DB: 새 id로 복사·딸린 데이터 옮기기 (이미 했으면 건너뜀) → 빈 예전 행은 소유자 함수 delete_trip으로
  if (!(await tripExists(newId))) {
    const { error } = await sb.rpc("_rotate_trip", { p_old: oldId, p_new: newId });
    if (error) return { ok: false, moved: files.length, failed: [`db: ${error.message}`], new_id: newId };
  } else {
    // 여행 행은 이미 새 id로 옮겨졌음 (DB만 먼저 바꾼 경우) → 파일 경로 앞부분만 새 id로
    const { error } = await sb.rpc("_repath_trip", { p_trip: newId, p_old: oldId });
    if (error) return { ok: false, moved: files.length, failed: [`경로: ${error.message}`], new_id: newId };
  }
  const { error: e2 } = await sb.rpc("delete_trip", { p_owner_key: ownerKey, p_trip: oldId });
  if (e2) return { ok: false, moved: files.length, failed: [`예전 id 지우기: ${e2.message}`], new_id: newId };
  return { ok: true, moved: files.length, new_id: newId };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST만 가능해요" }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "잘못된 요청" }, 400);
  }
  const trip = String(body.trip || "");
  if (!UUID.test(trip)) return json({ error: "잘못된 여행 id" }, 400);

  try {
    // 로그인한 두 사람 또는 작업기(소유자 키)만
    if (!(await isOwner(body.owner_key)) && !(await isMember(req))) return json({ error: "로그인이 필요해요" }, 401);

    if (body.action === "delete") {
      const paths = cleanPaths(trip, body.paths);
      if (!paths.length) return json({ deleted: 0 });
      let target = paths;
      if (!(await isOwner(body.owner_key))) {
        if (!(await tripExists(trip))) return json({ error: "여행을 찾을 수 없어요" }, 404);
        const { data, error } = await sb.rpc("_files_in_use", { p_trip: trip, p_paths: paths });
        if (error) throw new Error(error.message);
        const used = new Set<string>(data || []);
        target = paths.filter((p) => !used.has(p));
      }
      if (target.length) await remove(target);
      return json({ deleted: target.length, kept: paths.length - target.length });
    }

    if (body.action === "sign") {
      const paths = cleanPaths(trip, body.paths).slice(0, 100);
      if (!paths.length) return json({ urls: {} });
      const { data: rows, error } = await sb.rpc("_voucher_files", { p_trip: trip, p_paths: paths });
      if (error) throw new Error(error.message);
      const ok = (rows || []) as string[];
      if (!ok.length) return json({ urls: {} });
      const { data, error: e2 } = await sb.storage.from("vault").createSignedUrls(ok, 3600);
      if (e2) throw new Error(e2.message);
      const urls: Record<string, string> = {};
      for (const s of data || []) if (s.signedUrl && s.path) urls[s.path] = s.signedUrl;
      return json({ urls, expires_in: 3600 });
    }

    if (body.action === "rotate") {
      if (!(await isOwner(body.owner_key))) return json({ error: "소유자 키가 올바르지 않아요" }, 403);
      if (!(await tripExists(trip))) return json({ error: "여행을 찾을 수 없어요" }, 404);
      const newId = typeof body.new_id === "string" && UUID.test(body.new_id) ? body.new_id : crypto.randomUUID();
      return json(await rotate(trip, newId, body.owner_key as string));
    }

    return json({ error: "알 수 없는 작업" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
