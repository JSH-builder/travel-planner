// 일정 알림 서버 함수 (Supabase Edge Function 'push') — 노트북 없이 서버가 5분마다 알림을 보낸다
//
// pg_cron이 5분마다 부름 (머리글 x-cron-key = cron_config.key). 노트북 작업기의 travel_planner/push.py와 같은 규칙:
//  비행기 3시간 전(이미 공항 가는 중이면 30분), 페리·공연 1시간, 일정 30분, 스팟 15분(예약 스팟 30분),
//  공항 이동·페리 수속은 그 시각, 전날 21시 내일 요약 + 남은 할 일. 같은 알림은 push_sent로 한 번만.
// 비밀값: VAPID_PRIVATE_KEY (공개 키는 아래 상수, docs/config.js와 같음)
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const VAPID_PUBLIC = "BPPlYe9bYXDziHUY7h67F0SIPggRGE8CX5fyTVfivHJJwQ0SZN35eQPNzWGC76Z8SWhuyUVy-0G0RpUEdhpuo4M";
const SITE = "https://jsh-builder.github.io/travel-planner";
const STEP = 5; // 분 (예약 실행 간격)

const FLIGHT = /\b[A-Z0-9]{2}\d{3,4}\b|탑승|비행기/;
const FERRY = /페리|ferry|터보젯|워터젯/i;
const SHOW = /공연|쇼(?!핑)|\bshow\b|뮤지컬|콘서트|댄싱\s*워터/i;
const ASIDE = /이동|수속|퇴장|대기|착석|입장\s*및|터미널|선착장|목표|준비|복귀|휴식/;
const HUB = /공항|페리|터미널|선착장/;
const SPOTS = new Set(["photo", "food", "cafe", "place", "landmark", "activity", "bar"]);
const WEEK = "일월화수목금토";

type Item = { id: string; name: string; category: string; day_date: string; time: string; end_time?: string; done?: boolean;
  place?: string; reservation_needed?: boolean; note?: string };

const toMin = (t?: string) => {
  const m = /^\s*(\d{1,2}):(\d{2})/.exec(t || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const short = (n: string) => (n || "").replace(/\s*[(（].*$/, "").trim();
const ago = (m: number) => {
  if (m <= 0) return "지금";
  const h = Math.floor(m / 60), r = m % 60;
  return h && r ? `${h}시간 ${r}분 뒤` : h ? `${h}시간 뒤` : `${r}분 뒤`;
};

function leadOf(i: Item, earlier: Item[]): number | null {
  const name = i.name || "";
  if (SPOTS.has(i.category)) return i.reservation_needed ? 30 : 15;
  if (i.category !== "schedule") return null;
  if (/도착|arrival|입국|퇴장/i.test(name)) return null;
  if (ASIDE.test(name)) return HUB.test(name) ? 0 : null;
  if (FLIGHT.test(name)) return earlier.some((e) => /airport|공항/i.test(`${e.place || ""} ${e.name || ""}`)) ? 30 : 180;
  if (FERRY.test(name) || SHOW.test(name)) return 60;
  return 30;
}

function body(i: Item) {
  const name = i.name || "";
  const extra: string[] = [];
  const main = !ASIDE.test(name);
  if (main && (FLIGHT.test(name) || (FERRY.test(name) && !/스타페리|star ferry/i.test(name)))) extra.push("여권·티켓 챙기기");
  if (main && SHOW.test(name)) extra.push("바우처·회차 확인");
  const text = [(i.note || "").slice(0, 80), ...extra].filter(Boolean).join(" · ");
  return `${i.time} ${short(name)}${text ? `\n${text}` : ""}`;
}

/** 휴대폰 시간대의 지금 (날짜, 분) */
function nowIn(tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
/** 날짜·분 → 하나의 숫자(분)로 (같은 시간대 안에서 비교용) */
const abs = (date: string, min: number) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 60000 + min;

type Sub = { endpoint: string; p256dh: string; auth: string; tz?: string; trip: { id: string; title: string }; items: Item[]; todos: { name: string; done: boolean }[] };

function due(s: Sub) {
  let tz = s.tz || "Asia/Seoul";
  try {
    nowIn(tz);
  } catch {
    tz = "Asia/Seoul";
  }
  const n = nowIn(tz);
  const now = abs(n.date, n.min);
  const url = `${SITE}/#/trip/${s.trip.id}/schedule`;
  const out: { key: string; payload: Record<string, string> }[] = [];
  const timed = s.items.filter((i) => toMin(i.time) != null && !i.done && (i.category === "schedule" || SPOTS.has(i.category)))
    .sort((a, b) => (a.day_date + String(toMin(a.time)).padStart(4, "0")).localeCompare(b.day_date + String(toMin(b.time)).padStart(4, "0")));
  timed.forEach((i, k) => {
    const earlier = timed.slice(0, k).filter((e) => e.day_date === i.day_date);
    const lead = leadOf(i, earlier);
    if (lead == null) return;
    const start = abs(i.day_date, toMin(i.time)!);
    const fire = start - lead;
    const until = lead === 0 ? start + STEP : start; // '지금' 알림은 시작 후 5분까지
    if (fire <= now && now < until && now - fire < 180) {
      const left = lead === 0 ? 0 : Math.max(1, start - now);
      out.push({ key: `${i.id}|${i.day_date}|${i.time}|${lead}`,
        payload: { title: `${ago(left)} · ${short(i.name)}`, body: body(i), url, tag: `item-${i.id}` } });
    }
  });
  // 전날 밤 21시: 내일 일정 요약
  for (const ds of [...new Set(timed.map((i) => i.day_date))]) {
    const fire = abs(ds, 0) - 180;
    if (!(fire <= now && now < fire + 180)) continue;
    const day = timed.filter((i) => i.day_date === ds);
    const first = day.find((i) => !ASIDE.test(i.name) || HUB.test(i.name)) || day[0];
    const md = `${+ds.slice(5, 7)}/${+ds.slice(8, 10)}`;
    const left = s.todos.filter((t) => !t.done && (t.name || "").includes(`(${md}`)).map((t) => t.name.replace(/\s*\(\d+\/\d+.*?\)/, "").slice(0, 40));
    const wd = WEEK[new Date(`${ds}T00:00:00Z`).getUTCDay()];
    out.push({ key: `eve|${ds}`, payload: { title: `내일 ${md} (${wd}) 일정`,
      body: `첫 일정 ${first.time} ${short(first.name)} · 일정 ${day.length}개${left.length ? `\n할 일: ${left.slice(0, 3).join(" / ")}` : ""}`, url, tag: `eve-${ds}` } });
  }
  return out;
}

/** 둘만의 날 (한국 시간 기준): 전날 밤 9시 기념일·100일 단위·주년, 아침 9시 그날의 기억 */
type Life = { us?: { since?: string }; annivs: { name: string; day_date: string }[]; memories: { year: number; title: string; n: number }[] };
function lifeJobs(l: Life) {
  const n = nowIn("Asia/Seoul");
  const out: { key: string; payload: Record<string, string> }[] = [];
  const url = `${SITE}/#/`;
  const shift = (s: string, d: number) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + d)).toISOString().slice(0, 10);
  if (n.min >= 21 * 60 && n.min < 21 * 60 + 180) {
    const tmr = shift(n.date, 1);
    const ev: string[] = [];
    const since = l.us?.since;
    if (since) {
      const k = Math.round((Date.parse(tmr) - Date.parse(since)) / 86400000) + 1;
      if (k > 0 && k % 100 === 0) ev.push(`우리 ${k}일`);
      const y = +tmr.slice(0, 4) - +since.slice(0, 4);
      if (y > 0 && tmr.slice(5) === since.slice(5)) ev.push(`우리 ${y}주년`);
    }
    for (const a of l.annivs || []) if (a.day_date.slice(5) === tmr.slice(5)) ev.push(a.name);
    if (ev.length) out.push({ key: `life|eve|${tmr}`, payload: { title: `💗 내일은 ${ev.join(" · ")}`, body: `${+tmr.slice(5, 7)}/${+tmr.slice(8, 10)} · 미리 준비해 볼까요?`, url, tag: `life-${tmr}` } });
  }
  if (n.min >= 9 * 60 && n.min < 9 * 60 + 180 && (l.memories || []).length) {
    const y0 = +n.date.slice(0, 4);
    const m = l.memories.slice(0, 3).map((x) => `${y0 - x.year}년 전 ${x.title} ${x.n}장`).join(" · ");
    out.push({ key: `life|mem|${n.date}`, payload: { title: "📷 그날의 기억", body: m, url, tag: `mem-${n.date}` } });
  }
  return out;
}

type Endpoint = { endpoint: string; p256dh: string; auth: string };
async function deliver(s: Endpoint, jobs: { key: string; payload: Record<string, string> }[]) {
  if (!jobs.length) return 0;
  const keys = jobs.map((j) => `${s.endpoint}|${j.key}`);
  const { data: fresh } = await sb.rpc("_push_claim", { p_keys: keys }); // 아직 안 보낸 것만
  const ok = new Set<string>(fresh || []);
  let sent = 0;
  for (const [k, j] of jobs.entries()) {
    if (!ok.has(keys[k])) continue;
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(j.payload), { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        await sb.rpc("_push_dead", { p_endpoint: s.endpoint }); // 휴대폰에서 알림을 끔
        break;
      }
    }
  }
  return sent;
}

Deno.serve(async (req) => {
  const { data: key } = await sb.rpc("_cron_key");
  if (!key || req.headers.get("x-cron-key") !== key) return new Response("forbidden", { status: 403 });
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!priv) return new Response(JSON.stringify({ error: "VAPID_PRIVATE_KEY 없음" }), { status: 500 });
  webpush.setVapidDetails("https://jsh-builder.github.io", VAPID_PUBLIC, priv);

  const { data: subs, error } = await sb.rpc("_push_state");
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  let sent = 0;
  for (const s of (subs || []) as Sub[]) {
    sent += await deliver(s, [{ key: "hello", payload: { title: "🔔 일정 알림이 켜졌어요", body: `${s.trip.title || "여행"} 일정 시간에 맞춰 알려 드릴게요`, url: `${SITE}/#/trip/${s.trip.id}/schedule`, tag: "hello" } },
      ...due(s)]);
  }
  // 기념일·그날의 기억: 알림을 켠 모든 휴대폰에 (여행 중이 아니어도)
  const { data: life } = await sb.rpc("_push_life");
  if (life) {
    const jobs = lifeJobs(life as Life);
    // 말일 밤 9시: 이번 달 우리
    const k = nowIn("Asia/Seoul");
    const last = new Date(Date.UTC(+k.date.slice(0, 4), +k.date.slice(5, 7), 0)).getUTCDate() === +k.date.slice(8, 10);
    if (last && k.min >= 21 * 60 && k.min < 21 * 60 + 180) {
      const m = k.date.slice(0, 7);
      const { data: r } = await sb.rpc("_recap", { p_month: m });
      if (r) {
        const x = r as { dates: unknown[]; places: number; photos: number; spent: number };
        jobs.push({ key: `recap|${m}`, payload: { title: `📅 ${+m.slice(5)}월의 우리`,
          body: `데이트 ${x.dates.length}번 · 함께 간 곳 ${x.places}곳 · 사진 ${x.photos}장 · 데이트 통장 ${x.spent.toLocaleString("ko-KR")}원`,
          url: `${SITE}/#/recap/${m}`, tag: `recap-${m}` } });
      }
    }
    for (const s of ((life as { subs?: Endpoint[] }).subs || [])) sent += await deliver(s, jobs);
  }
  // 일상: 상대가 새 글·하트·댓글 → 상대 휴대폰에만 (알림 이름표가 같은 휴대폰 = 본인은 빼고)
  const { data: news } = await sb.rpc("_push_news");
  if (news) {
    const n = news as { posts: { id: string; by: string; note: string }[]; reacts: { id: string; by: string; kind: string; body: string; post: string }[];
      subs: (Endpoint & { label?: string })[] };
    const url = `${SITE}/#/life/feed`;
    const jobs = [
      ...n.posts.map((x) => ({ by: x.by, key: `news|post|${x.id}`, payload: { title: `${x.by || "연인"}님이 일상을 올렸어요`, body: x.note || "사진을 올렸어요", url, tag: `post-${x.id}` } })),
      ...n.reacts.map((x) => ({ by: x.by, key: `news|react|${x.id}`, payload: x.kind === "heart"
        ? { title: `${x.by}님이 하트를 눌렀어요 💗`, body: x.post || "내 글", url, tag: `react-${x.id}` }
        : { title: `${x.by}님의 댓글`, body: x.body || "", url, tag: `react-${x.id}` } })),
    ];
    for (const s of n.subs || []) sent += await deliver(s, jobs.filter((j) => !s.label || j.by !== s.label));
  }
  return new Response(JSON.stringify({ subs: (subs || []).length, sent }), { headers: { "Content-Type": "application/json" } });
});
