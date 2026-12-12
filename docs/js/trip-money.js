/* 지출 탭 (일정 비용 + 직접 기록한 지출 자동 합산) */
import { deleteFiles, fileUrl, ownerKey, ownerRpc, rpc, uploadFile } from "./api.js?v=2612121404";
import { icon } from "./icons.js?v=2612121404";
import { isMaking, renderRecord } from "./record.js?v=2612121404";
import { askName, closeSheet, isInstalled, openInstallGuide, openSheet, openViewer, openYouTube, sheetIsOpen } from "./ui.js?v=2612121404";
import {
  $, $$, CATS, SPOT_KEYS, dateRange, dayLabel, debounce, esc, imageSearchUrl, isSpot, linkify, mapsUrl, md, pad2, phase,
  routeUrl, safeUrl, spotQuery, stamp, store, timeAgo, toast, todayISO, tripDays, wdEn, won, ytSearchUrl,
} from "./util.js?v=2612121404";
import { commonsImages, lazyWiki, wikiThumb } from "./wiki.js?v=2612121404";
import { EXP_CATS, T, reload } from "./trip.js?v=2612121404";
import { driveFn } from "./drive.js?v=2612121404";
import { act, closed, dayOptions, secHead, trip } from "./trip-shared.js?v=2612121404";

// ---------- 지출 ----------
export function budget() {
  const t = trip();
  const b = t.budget || {};
  const ex = T.data.expenses;
  const spent = ex.reduce((a, e) => a + e.amount, 0);
  const fromPlan = ex.filter((e) => e.item_id).reduce((a, e) => a + e.amount, 0);
  const byCat = Object.entries(EXP_CATS).map(([k, [l, ic]]) => [l, ic, ex.filter((e) => (e.category || "etc") === k).reduce((a, e) => a + e.amount, 0)]).filter(([, , v]) => v);
  const groups = {};
  ex.forEach((e) => (groups[e.day_date || ""] ||= []).push(e));
  const dayKeys = Object.keys(groups).sort((a, z) => (a || "9").localeCompare(z || "9"));
  const itemName = (e) => (e.item_id && T.data.items.find((i) => i.id === e.item_id)?.name) || e.title;
  const linked = new Set(T.sheetLinked || []);
  if (sheetKind() && T.sheetLinkedFor !== T.id) loadLinked();

  return `
    <div class="money">
      <p class="eyebrow">TOTAL SPENT</p>
      <p class="big">${won(spent)}<small>원</small></p>
      <p class="money-sub"><span>${T.data.trip.kind === "trip" ? "" : "데이트 통장"}</span>
        ${fromPlan ? `<span>일정 비용 ${won(fromPlan)}원 포함</span>` : ""}</p>
    </div>
    ${sheetKind() ? sheetBar() : ""}
    <div class="btn-row"><button class="btn btn-ink grow" data-act="exp-add">${icon("plus", 18)} 지출 기록</button>
      ${T.data.trip.kind === "trip" ? `<button class="btn btn-line" data-act="budget-set">${icon("globe", 16)} 환율</button>` : ""}</div>
    <p class="hint px">일정 탭의 각 일정 옆 '비용'에 넣은 금액도 여기에 자동으로 더해져요.</p>
    ${b.currency && b.rate ? `<div class="converter">${icon("globe", 18)}
      <input class="input" type="number" inputmode="decimal" min="0" step="any" placeholder="${esc(b.currency)}" data-convert>
      <span>=</span><b data-convert-out>0원</b><small class="muted">1 ${esc(b.currency)} = ${b.rate}원</small></div>` : ""}
    ${dayKeys.length > 1 ? `<section class="sec">${secHead("날짜별", "BY DAY")}<div class="day-sums">${dayKeys.map((k) => {
      const v = groups[k].reduce((a, e) => a + e.amount, 0);
      return `<div><small>${k ? dayLabel(k) : "날짜 없음"}</small><b>${won(v)}</b></div>`;
    }).join("")}</div></section>` : ""}
    ${byCat.length ? `<section class="sec">${secHead("어디에 썼나", "BREAKDOWN")}${byCat.map(([l, ic, v]) =>
      `<div class="cat-bar">${icon(ic, 16)}<span>${l}</span><span class="bar"><span style="width:${(v / spent) * 100}%"></span></span><b>${won(v)}</b></div>`).join("")}</section>` : ""}
    ${ex.length ? `<section class="sec">${secHead("지출 내역", "EXPENSES")}${dayKeys.slice().reverse().map((k) => `
      <p class="list-hd"><span>${k ? dayLabel(k) : "날짜 없음"}</span><span>${won(groups[k].reduce((a, e) => a + e.amount, 0))}원</span></p>
      <ul class="list">${groups[k].map((e) => `<li data-act="${e.item_id ? "cost" : "exp-open"}" data-id="${e.item_id || e.id}">
        <span class="list-ic">${icon((EXP_CATS[e.category] || EXP_CATS.etc)[1], 18)}</span>
        <span class="grow">${esc(itemName(e))}<small>${e.item_id ? `<em class="tag-plan">일정</em>` : ""}${linked.has(e.id) ? `<em class="tag-sheet">시트</em>` : ""}</small></span><b>${won(e.amount)}</b></li>`).join("")}</ul>`).join("")}</section>`
      : `<p class="muted center">쓴 돈을 기록하거나 일정에 비용을 넣으면 여기서 자동으로 합산돼요.</p>`}`;
}

export function openExpense(id) {
  const e = id ? T.data.expenses.find((x) => x.id === id) : { title: "", amount: "", category: "food", day_date: phase(trip()).kind === "during" ? todayISO() : "" };
  const b = trip().budget || {};
  const s = openSheet(`
    <p class="eyebrow">EXPENSE</p><h2 class="sheet-title">${id ? "지출 고치기" : "얼마 썼어요?"}</h2>
    <form class="stack" data-exp>
      <div class="amount-row"><input class="input input-xl" name="amount" type="number" inputmode="decimal" min="0" step="any" required value="${e.amount}" placeholder="0">
        ${b.currency && b.rate ? `<div class="seg"><label><input type="radio" name="cur" value="KRW" checked><span>원</span></label>
          <label><input type="radio" name="cur" value="LOCAL"><span>${esc(b.currency)}</span></label></div>` : `<span class="unit">원</span>`}</div>
      <p class="hint" data-conv-hint></p>
      <input class="input" name="title" required maxlength="100" value="${esc(e.title)}" placeholder="무엇에? (예: 점심 라멘)">
      <div class="chips">${Object.entries(EXP_CATS).map(([k, [l, ic]]) =>
        `<label class="chip-radio"><input type="radio" name="category" value="${k}" ${k === (e.category || "etc") ? "checked" : ""}><span>${icon(ic, 15)} ${l}</span></label>`).join("")}</div>
      <div class="field"><label>날짜</label><select class="input" name="day_date">${dayOptions(e.day_date)}</select></div>
      ${sheetKind() ? `<label class="check-line"><input type="checkbox" name="to_sheet" ${toSheetOf(e) ? "checked" : ""}> ${sheetKind()} 통장에서 나간 돈 <small class="muted">· 가계부 시트에 적기</small></label>` : ""}
      <button class="btn btn-ink btn-block" type="submit">저장</button>
      ${id ? `<button class="btn btn-block btn-ghost danger" type="button" data-act="del-exp" data-id="${id}">${icon("trash", 16)} 삭제</button>` : ""}
    </form>`, { onClose: closed });
  const form = $("[data-exp]", s.el);
  const hint = () => {
    const local = form.cur?.value === "LOCAL";
    $("[data-conv-hint]", form).textContent = local ? `= ${won(Math.round((Number(form.amount.value) || 0) * b.rate))}원으로 저장돼요` : "";
  };
  form.addEventListener("input", hint);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const amount = fd.cur === "LOCAL" ? Math.round(Number(fd.amount) * b.rate) : Math.round(Number(fd.amount));
    try {
      const eid = await rpc("upsert_expense", { p_trip: T.id, p_exp: { id: id || null, title: fd.title, amount, category: fd.category, day_date: fd.day_date }, p_by: await askName() });
      if (sheetKind() && (eid || id) && !!fd.to_sheet !== toSheetOf(e)) {
        await rpc("set_expense_sheet", { p_trip: T.id, p_exp: eid || id, p_on: !!fd.to_sheet });
      }
      s.close();
      toast("저장했어요");
      await reload();
    } catch (err) {
      toast(err.message);
    }
  });
}

export function openBudgetSettings() {
  const b = trip().budget || {};
  const s = openSheet(`
    <p class="eyebrow">EXCHANGE RATE</p><h2 class="sheet-title">환율</h2>
    <p class="muted">현지 통화로 지출·비용을 넣으면 이 환율로 원화로 바꿔서 합산해요.</p>
    <form class="stack" data-bset>
      <div class="grid2">
        <div class="field"><label>현지 통화</label><input class="input" name="currency" maxlength="10" value="${esc(b.currency || "")}" placeholder="HKD"></div>
        <div class="field"><label>1 현지통화 = ?원</label><input class="input" name="rate" type="number" inputmode="decimal" min="0" step="any" value="${b.rate ?? ""}" placeholder="185"></div>
      </div>
      <p class="hint">환전할 때 받은 값으로 넣으면 정확해요.</p>
      <button class="btn btn-ink btn-block" type="submit">저장</button>
    </form>`, { onClose: closed });
  $("[data-bset]", s.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await rpc("update_trip", { p_trip: T.id, p_patch: { budget: { currency: f.currency.value || null, rate: f.rate.value || null } } });
      s.close();
      toast("저장했어요");
      await reload();
    } catch (err) {
      toast(err.message);
    }
  });
}

// ---------- 여행·데이트 지출 → 가계부 시트 '여행' / '데이트' 통장 탭 ----------
// 기본으로 켜짐: 직접 켠 시각이 없으면 max(만든 시각, 자동 기록 시작 시각)부터 적은 지출·일정 비용을 적는다 (서버 _sheet_state와 같은 규칙)
const AUTO_FROM = "2026-12-12T12:00:00+09:00";
/** 이 여행·데이트가 적히는 통장 이름 (일상 등은 없음) */
export const sheetKind = () => ({ trip: "여행", date: "데이트" })[T?.data?.trip?.kind] || "";
function sheetSince() {
  const t = T?.data?.trip;
  if (!t || !sheetKind()) return null;
  if (t.summary?.sheet_since) return t.summary.sheet_since;
  if (t.summary?.sheet_off) return null;
  return new Date(Math.max(Date.parse(t.created_at) || 0, Date.parse(AUTO_FROM))).toISOString();
}
const sheetOn = () => !!sheetSince();
/** 이 지출이 시트에 적히는지: 직접 고른 값 > 켜진 뒤 적은 지출 */
export function toSheetOf(e) {
  if (!e?.id) return sheetOn();
  if (e.to_sheet === true || e.to_sheet === false) return e.to_sheet;
  const since = sheetSince();
  return !!since && Date.parse(e.created_at) >= Date.parse(since);
}
function sheetBar() {
  const on = sheetOn();
  return `<div class="sheet-bar ${on ? "on" : ""}">${icon("wallet", 18)}
    <span class="grow"><b>${sheetKind()} 통장에 자동으로 적기</b><small>${on ? `켜짐 · 지출 기록과 일정 비용이 가계부 시트 '${sheetKind()}' 탭에 함께 적혀요` : "켜면 이제부터 적는 지출·일정 비용이 가계부 시트에도 적혀요 · 이전 지출은 그대로"}</small></span>
    <button class="chip-btn sm ${on ? "" : "strong"}" data-act="sheet-sync" data-on="${on ? "0" : "1"}">${on ? "끄기" : "켜기"}</button></div>`;
}
export async function toggleSheetSync(on) {
  await act(() => rpc("set_sheet_sync", { p_trip: T.id, p_on: on }), on ? "켰어요 · 이제부터 적는 지출이 시트에도 적혀요" : "껐어요 · 이미 적힌 줄은 시트에 그대로 있어요");
}
async function loadLinked() {
  T.sheetLinkedFor = T.id;
  try {
    T.sheetLinked = await rpc("sheet_linked", { p_trip: T.id });
    if (T.tab === "budget") {
      const y = window.scrollY;
      (await import("./trip.js?v=2612121404")).render();
      window.scrollTo(0, y);
    }
  } catch {}
}
/** 지출이 바뀐 뒤 시트 맞추기 (여러 번 바뀌어도 잠깐 기다렸다 한 번) */
let syncTimer = 0;
export function syncSheetSoon() {
  if (!T || !sheetKind()) return;
  if (!sheetOn() && !T.data.expenses.some((e) => e.to_sheet === true) && !(T.sheetLinked || []).length) return;
  const id = T.id;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try {
      const r = await driveFn({ action: "ledger_sync_trip", trip: id });
      if (r.added || r.updated || r.cleared) toast(`가계부 시트에 반영했어요${r.added ? ` · 추가 ${r.added}` : ""}${r.updated ? ` · 고침 ${r.updated}` : ""}${r.cleared ? ` · 지움 ${r.cleared}` : ""}`);
      if (r.conflicts) toast(`시트에서 직접 고친 줄 ${r.conflicts}개는 건드리지 않았어요`);
      if (T?.id === id) {
        T.sheetLinkedFor = null;
        if (T.tab === "budget") loadLinked();
      }
    } catch (e) {
      toast(`가계부 시트에 못 적었어요 · ${e.message}`);
    }
  }, 1500);
}
