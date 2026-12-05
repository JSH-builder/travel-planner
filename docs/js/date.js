/* 데이트 전용 화면: 코스 머리 · 갈 곳 후보 · '기록' 탭(오늘 몇 점 · 각자 한마디 · 장소별 하트·한 줄 · 쓴 돈) */
import { rpc } from "./api.js?v=2612052305";
import { icon } from "./icons.js?v=2612052305";
import { $$, CATS, dayLabel, esc, isSpot, store, toast, todayISO, won } from "./util.js?v=2612052305";
import { toMin } from "./geo.js?v=2612052305";
import { EXP_CATS, T, render } from "./trip.js?v=2612052305";
import { avatar, usInfo } from "./life.js?v=2612052305";
import { bgAttrs, coverOf, trip } from "./trip-shared.js?v=2612052305";

export const isDate = () => T?.data?.trip?.kind === "date";

/** 하트 다섯 개 (누르면 그 점수, 같은 점수를 다시 누르면 지우기) */
export function hearts(n, act, id = "", size = 22) {
  return `<span class="hearts" role="radiogroup" aria-label="하트 ${n || 0}개">${[1, 2, 3, 4, 5].map((k) =>
    `<button type="button" class="${k <= (n || 0) ? "on" : ""}" data-act="${act}" ${id ? `data-id="${esc(id)}"` : ""} data-v="${k}" aria-label="하트 ${k}개">${icon("heart", size, k <= (n || 0) ? "fill" : "")}</button>`).join("")}</span>`;
}

/** 코스에 놓인 장소 (시간 순) */
const course = () => T.data.items.filter((i) => isSpot(i) && i.day_date)
  .sort((a, b) => (toMin(a.time) ?? 9999) - (toMin(b.time) ?? 9999) || a.sort - b.sort);

// ---------- 코스 머리 (여행의 'DAY 1' 대신 한 줄) ----------
export function dateDayHead(d, sp, dayCost) {
  const t = trip();
  const left = Math.round((new Date(`${d}T00:00:00`) - new Date(`${todayISO()}T00:00:00`)) / 86400000);
  return `<header class="date-day-hd">
    <div class="grow"><p class="eyebrow">${left > 0 ? `D-${left}` : left === 0 ? "오늘 데이트" : "지난 데이트"}</p>
      <h3>${esc(dayLabel(d))}${t.destination ? ` · ${esc(t.destination)}` : ""}</h3></div>
    <span class="day-meta">${sp.length ? `<span class="muted small">다녀옴 ${sp.filter((i) => i.done).length}/${sp.length}</span>` : ""}
      ${dayCost ? `<button class="day-cost" data-tab="memo">${won(dayCost)}원</button>` : ""}</span>
  </header>`;
}

/** 아직 코스에 안 넣은 갈 곳 (찜에서 불러온 곳 등) */
export function dateCandidates() {
  const list = T.data.items.filter((i) => isSpot(i) && !i.day_date);
  if (!list.length) return "";
  return `<section class="cand"><p class="sub-label">갈 곳 후보 ${list.length} <small>· 눌러서 '일정에 넣기'로 코스에 넣어요</small></p>
    <div class="cand-row">${list.map((i) => `<button class="cand-card" data-act="spot-open" data-id="${esc(i.id)}" style="--cat:${CATS[i.category].color}">
      <span class="cand-img" ${bgAttrs(i)}>${icon(CATS[i.category].ic, 20, "fallback-ic")}</span>
      <small>${esc(CATS[i.category].short)}</small><b>${esc(i.name)}</b></button>`).join("")}</div></section>`;
}

// ---------- 기록 탭 ----------
export function memoTab() {
  const t = trip();
  const r = t.summary?.review || {};
  const us = usInfo();
  const me = store("myName") || "";
  const names = [...new Set([us.a, us.b, me].filter(Boolean))];
  const notes = r.notes || {};
  const cover = coverOf();
  const places = course();
  const ex = T.data.expenses;
  const spent = ex.reduce((a, e) => a + e.amount, 0);
  const itemName = (e) => (e.item_id && T.data.items.find((i) => i.id === e.item_id)?.name) || e.title;

  return `
    <div class="memo-cover ${cover ? "has-img" : ""}" ${cover ? `style="background-image:url('${esc(cover)}')"` : ""}>
      <div class="memo-cover-tx"><p class="eyebrow">${esc(t.start_date ? dayLabel(t.start_date) : "")}${t.destination ? ` · ${esc(t.destination)}` : ""}</p>
        <h1>${esc(t.title)}</h1></div>
      <button class="chip-btn sm memo-cover-btn" data-act="cover-pick">${icon("image", 14)} ${cover ? "오늘의 한 장 바꾸기" : "오늘의 한 장 고르기"}</button>
    </div>

    <section class="memo-sec center">
      <p class="eyebrow">오늘 데이트 몇 점?</p>
      ${hearts(r.rating, "rate-date", "", 34)}
    </section>

    <section class="memo-sec">
      <h3 class="month-hd">각자 한마디</h3>
      ${(names.length ? names : ["나"]).map((n) => `<div class="memo-note">
        ${avatar(n)}<div class="grow"><b>${esc(n)}</b>
        <textarea class="input" rows="2" maxlength="300" data-note-by="${esc(n)}" placeholder="${n === me ? "오늘 어땠어요?" : `${esc(n)}의 한마디`}">${esc(notes[n] || "")}</textarea></div></div>`).join("")}
    </section>

    <section class="memo-sec">
      <h3 class="month-hd">장소별 <small class="muted">하트와 한 줄 후기</small></h3>
      ${places.length ? `<ul class="memo-places">${places.map((i) => `<li>
        <button class="memo-thumb" data-act="spot-open" data-id="${esc(i.id)}" ${bgAttrs(i)}>${icon(CATS[i.category].ic, 18, "fallback-ic")}</button>
        <div class="grow"><div class="memo-place-hd"><b>${esc(i.name)}</b>${i.time ? `<small class="muted">${esc(i.time)}</small>` : ""}</div>
          ${hearts(i.rating, "rate-item", i.id, 18)}
          <input class="input input-sm" maxlength="300" data-review="${esc(i.id)}" value="${esc(i.review || "")}" placeholder="한 줄 후기 (예: 크루아상 최고)"></div></li>`).join("")}</ul>`
        : `<p class="muted">코스에 장소를 넣으면 여기서 하트와 후기를 남길 수 있어요.</p>`}
    </section>

    <section class="memo-sec">
      <h3 class="month-hd">쓴 돈 <small class="muted">데이트 통장</small><b class="memo-sum">${won(spent)}원</b></h3>
      ${ex.length ? `<ul class="list">${ex.map((e) => `<li data-act="${e.item_id ? "cost" : "exp-open"}" data-id="${e.item_id || e.id}">
        <span class="list-ic">${icon((EXP_CATS[e.category] || EXP_CATS.etc)[1], 18)}</span><span class="grow">${esc(itemName(e))}</span><b>${won(e.amount)}</b></li>`).join("")}</ul>` : ""}
      <button class="btn btn-line btn-block" data-act="exp-add">${icon("plus", 16)} 쓴 돈 기록</button>
    </section>`;
}

/** 한마디·후기 입력: 칸에서 나오면 저장 (화면은 그대로 두고 데이터만 맞춰 둠) */
export function bindMemo(root) {
  $$("[data-note-by]", root).forEach((el) => el.addEventListener("change", async () => {
    try {
      await rpc("set_date_review", { p_trip: T.id, p_patch: { note_by: el.dataset.noteBy, note: el.value } });
      const r = (T.data.trip.summary ||= {}).review ||= {};
      (r.notes ||= {})[el.dataset.noteBy] = el.value.trim();
      toast("저장했어요");
    } catch (e) {
      toast(e.message);
    }
  }));
  $$("[data-review]", root).forEach((el) => el.addEventListener("change", async () => {
    try {
      await rpc("set_review", { p_trip: T.id, p_item: el.dataset.review, p_review: el.value });
      const it = T.data.items.find((i) => i.id === el.dataset.review);
      if (it) it.review = el.value.trim() || null;
      toast("저장했어요");
    } catch (e) {
      toast(e.message);
    }
  }));
}

/** 하트 누르기: 바로 화면에 반영하고 서버엔 뒤에서 */
export async function rate(kind, id, v) {
  if (kind === "date") {
    const r = (T.data.trip.summary ||= {}).review ||= {};
    const next = r.rating === v ? 0 : v;
    r.rating = next || undefined;
    keepScroll(render);
    return rpc("set_date_review", { p_trip: T.id, p_patch: { rating: next } }).catch((e) => toast(e.message));
  }
  const it = T.data.items.find((i) => i.id === id);
  if (!it) return;
  const next = it.rating === v ? 0 : v;
  it.rating = next || null;
  keepScroll(render);
  return rpc("set_review", { p_trip: T.id, p_item: id, p_rating: next }).catch((e) => toast(e.message));
}
function keepScroll(fn) {
  const y = window.scrollY;
  fn();
  window.scrollTo(0, y);
}

/** 데이트 목록 카드에 쓰는 요약 (하트·한마디 하나) */
export function reviewLine(review) {
  const r = review || {};
  const note = Object.entries(r.notes || {}).find(([, v]) => v);
  return { rating: r.rating || 0, note: note ? `${note[0]} · ${note[1]}` : "" };
}
