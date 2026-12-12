/* AI 데이트 코스 짜기: 지역(시·도 → 시·군·구 → 동네) + 시간·이동·분위기·예산 → 작업기(Claude)가 시간표 코스를 만든다 */
import { ownerRpc, rpc } from "./api.js?v=2612130030";
import { icon } from "./icons.js?v=2612130030";
import { openSheet } from "./ui.js?v=2612130030";
import { $, esc, store, toast, todayISO } from "./util.js?v=2612130030";
import { SIDO, hoodsOf, sigunguOf } from "./regions.js?v=2612130030";

const TIMES = [["점심부터", "11:30", "18:00"], ["오후~밤", "14:00", "21:00"], ["저녁만", "17:30", "22:30"], ["하루 종일", "11:00", "22:00"]];
const MOVES = [["car", "🚗 차"], ["transit", "🚇 대중교통"], ["walk", "🚶 걸어서"]];
const MOODS = ["산책", "맛집", "카페", "전시·문화", "액티비티", "쇼핑", "야경", "술 한잔", "자연", "노을"];
const BUDGETS = ["3만 원", "5만 원", "10만 원", "상관없음"];

const DEF = { sido: "경기", sigungu: "고양시", hood: "", start: "14:00", end: "21:00", move: "car", moods: ["산책", "맛집"], budget: "5만 원", indoor: false, request: "" };

/** 새 데이트 만들기(trip 없음) 또는 지금 데이트에 코스 다시 짜기(trip 있음) */
export function openDateAI({ trip = null, day = "" } = {}) {
  const p = { ...DEF, ...(store("datePref") || {}), ...(trip?.input?.date_pref || {}) };
  let date = day || trip?.start_date || todayISO();
  let busy = false;

  const chips = (name, list, cur, multi = false) => `<div class="chips">${list.map(([v, l]) =>
    `<label class="${multi ? "chip-check" : "chip-radio"}"><input type="${multi ? "checkbox" : "radio"}" name="${name}" value="${esc(v)}" ${
      (multi ? cur.includes(v) : cur === v) ? "checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div>`;

  const hoodBlock = () => {
    const hs = hoodsOf(p.sido, p.sigungu);
    const custom = p.hood && !hs.includes(p.hood);
    return `${hs.length ? chips("hood", [["", "전체"], ...hs.map((h) => [h, h])], custom ? "__" : p.hood) : ""}
      <input class="input" name="hoodText" maxlength="40" placeholder="${hs.length ? "다른 동네·역 이름 직접 입력 (선택)" : "동네·역 이름 (예: 정발산역, 행궁동)"}" value="${custom ? esc(p.hood) : ""}">`;
  };

  const s = openSheet(`<p class="eyebrow">AI DATE COURSE</p><h2 class="sheet-title">${trip ? "AI로 코스 다시 짜기" : "어디서 데이트할까요?"}</h2>
    <p class="muted">동네와 조건만 고르면 AI가 실제 후기와 영업시간을 확인해서, 서로 가까운 3~5곳으로 시간표를 짜 드려요.${trip ? " 지금 코스는 그대로 두고 새 곳을 더해요." : ""}</p>
    <form class="stack" data-dai>
      <div class="field"><label>날짜</label><input class="input" type="date" name="date" value="${esc(date)}" required ${trip ? "readonly" : ""}></div>

      <div class="field"><label>${icon("pin", 13)} 지역</label>
        <div class="btn-row">
          <select class="input grow" name="sido">${Object.keys(SIDO).map((k) => `<option ${k === p.sido ? "selected" : ""}>${k}</option>`).join("")}</select>
          <select class="input grow" name="sigungu">${sigunguOf(p.sido).map((k) => `<option ${k === p.sigungu ? "selected" : ""}>${k}</option>`).join("")}</select>
        </div>
        <div data-hoods>${hoodBlock()}</div>
      </div>

      <div class="field"><label>${icon("clock", 13)} 시간</label>
        ${chips("tpre", TIMES.map(([l, a, b]) => [`${a}-${b}`, `${l} ${a}~${b}`]), `${p.start}-${p.end}`)}
        <div class="btn-row"><input class="input grow" type="time" name="start" value="${esc(p.start)}"><span class="muted">~</span><input class="input grow" type="time" name="end" value="${esc(p.end)}"></div>
      </div>

      <div class="field"><label>이동</label>${chips("move", MOVES, p.move)}</div>
      <div class="field"><label>분위기 <small class="muted">여러 개</small></label>${chips("moods", MOODS.map((m) => [m, m]), p.moods, true)}</div>
      <div class="field"><label>1인 예산</label>${chips("budget", BUDGETS.map((b) => [b, b]), p.budget)}</div>
      <label class="chip-check"><input type="checkbox" name="indoor" ${p.indoor ? "checked" : ""}><span>☔ 비·추위 대비 실내 위주</span></label>
      <div class="field"><label>더 바라는 것 <small class="muted">선택</small></label>
        <textarea class="input" name="request" rows="2" maxlength="300" placeholder="예: 기념일이라 분위기 좋은 저녁, 웨이팅 싫어요, 고기 말고">${esc(p.request)}</textarea></div>
      <p class="hint">${icon("sparkles", 13)} 찜해 둔 곳 중 이 동네 가게는 먼저 넣고, 예전 데이트에서 다녀온 곳은 빼요. 1~3분쯤 걸려요.</p>
      <div class="sheet-cta"><button class="btn btn-ink btn-block" type="submit">${icon("sparkles", 18)} AI로 코스 짜기</button></div>
    </form>`);

  const f = $("[data-dai]", s.el);
  const read = () => {
    const hoodText = f.hoodText.value.trim();
    const hoodPick = f.querySelector("input[name=hood]:checked")?.value || "";
    return {
      sido: f.sido.value, sigungu: f.sigungu.value, hood: hoodText || hoodPick,
      start: f.start.value || "14:00", end: f.end.value || "21:00", move: f.querySelector("input[name=move]:checked")?.value || "car",
      moods: [...f.querySelectorAll("input[name=moods]:checked")].map((x) => x.value),
      budget: f.querySelector("input[name=budget]:checked")?.value || "", indoor: f.indoor.checked, request: f.request.value.trim(),
    };
  };
  f.addEventListener("change", (e) => {
    const t = e.target;
    if (t.name === "sido") {
      p.sido = t.value; p.sigungu = sigunguOf(p.sido)[0] || ""; p.hood = "";
      f.sigungu.innerHTML = sigunguOf(p.sido).map((k) => `<option>${k}</option>`).join("");
    }
    if (t.name === "sido" || t.name === "sigungu") {
      p.sigungu = f.sigungu.value; p.hood = "";
      $("[data-hoods]", f).innerHTML = hoodBlock();
    }
    if (t.name === "hood") f.hoodText.value = "";
    if (t.name === "tpre") [f.start.value, f.end.value] = t.value.split("-");
    if (t.name === "start" || t.name === "end") f.querySelectorAll("input[name=tpre]").forEach((x) => { x.checked = x.value === `${f.start.value}-${f.end.value}`; });
  });

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const pref = read();
    if (pref.end <= pref.start) return toast("끝나는 시간이 시작보다 늦어야 해요");
    busy = true;
    f.querySelector("[type=submit]").disabled = true;
    store("datePref", { ...pref, request: "" });
    date = f.date.value;
    const where = pref.hood || pref.sigungu.replace(/(시|군|구)$/, "");
    try {
      let id = trip?.id;
      if (!id) {
        id = await ownerRpc("create_trip", { p_trip: { kind: "date", title: `${where} 데이트`, destination: [pref.sigungu, pref.hood].filter(Boolean).join(" "),
          start_date: date, input: { date_pref: pref } }, p_ai: false });
      }
      await rpc("request_job", { p_trip: id, p_type: "date", p_params: { pref } });
      s.close(true);
      toast("AI가 코스를 짜고 있어요 · 다 되면 여기에 바로 채워져요");
      if (trip) (await import("./trip.js?v=2612130030")).reload();
      else location.hash = `#/trip/${id}/schedule`;
    } catch (err) {
      toast(err.message);
      busy = false;
      f.querySelector("[type=submit]").disabled = false;
    }
  });
}
