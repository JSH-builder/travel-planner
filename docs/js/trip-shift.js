/* 당일 일정 고치기: 🔒 고정 일정 · 뒤 일정 같이 밀기 · "늦었어요" · 되돌리기
 *
 * - 고정(🔒): 직접 고정한 일정 + 바우처가 붙은 일정 + 항공·페리·공연·체크인 같은 일정. 밀 때 건드리지 않는다
 * - 한 일정을 n분 옮기면 그 뒤의 일정도 n분 같이 옮긴다. 단, 다음 고정 일정 앞에서 멈춘다
 *   (고정 일정과 겹치게 되면: 겹치는 일정을 줄이거나 빼는 방법을 고르게 한다)
 * - 바꾼 직후 아래에 '되돌리기'를 띄운다
 */
import { rpc } from "./api.js?v=2612041317";
import { toHHMM, toMin } from "./geo.js?v=2612041317";
import { icon } from "./icons.js?v=2612041317";
import { closeSheet, openSheet } from "./ui.js?v=2612041317";
import { esc, isSpot, toast } from "./util.js?v=2612041317";
import { T } from "./trip.js?v=2612041317";
import { afterScheduleChange } from "./trip-cost.js?v=2612041317";
import { closed, itemById } from "./trip-shared.js?v=2612041317";

const FIXED_NAME = /\b[A-Z0-9]{2}\d{3,4}\b|탑승|비행기|페리|ferry|터보젯|워터젯|공연|\bshow\b|뮤지컬|콘서트|댄싱\s*워터|체크인|체크아웃/i;
const SOFT = /이동|대기|수속|착석|준비/; // 공항 이동·페리 수속 같은 앞뒤 준비 일정은 고정 아님

/** 고정 일정인지 (밀지 않음) */
export function isLocked(i) {
  if (!i) return false;
  if (i.locked) return true;
  if ((T.data.vouchers || []).some((v) => v.item_id === i.id)) return true;
  if (i.category === "schedule") return FIXED_NAME.test(i.name || "") && !SOFT.test(i.name || "");
  return !!(i.reservation_needed && toMin(i.time) != null);
}
/** 직접 고정을 풀었는지 구분이 필요 없도록: 자동 고정은 이름·바우처 기준, 직접 고정은 locked */
export const autoLocked = (i) => !i.locked && isLocked(i);

const len = (i) => {
  const s = toMin(i.time);
  const e = toMin(i.end_time);
  return s != null && e != null && e > s ? e - s : null;
};

/** 그날 시간이 있는 일정·스팟 (시작 시각 순) */
function dayTimed(day) {
  return T.data.items
    .filter((i) => i.day_date === day && (i.category === "schedule" || isSpot(i)) && toMin(i.time) != null)
    .sort((a, b) => toMin(a.time) - toMin(b.time));
}

/**
 * from(포함)부터 다음 고정 일정 전까지 delta분 옮기는 계획.
 * 반환 {moves:[{i, time, end}], conflicts:[{i, lock, over}]}
 */
export function planShift(day, fromId, delta, { includeFrom = true, fromMin = null, afterMin = null, exclude = null } = {}) {
  const list = dayTimed(day).filter((x) => x.id !== exclude);
  let k = fromId ? list.findIndex((x) => x.id === fromId)
    : afterMin != null ? list.findIndex((x) => toMin(x.time) > afterMin) // 이 시각 뒤에 시작하는 일정부터
      : list.findIndex((x) => toMin(x.end_time ?? x.time) > fromMin && !x.done); // 지금 하는 중이거나 다음 일정부터
  if (k < 0) return { moves: [], conflicts: [] };
  if (fromId && !includeFrom) k++;
  const moves = [];
  const conflicts = [];
  for (; k < list.length; k++) {
    const i = list[k];
    if (isLocked(i)) {
      // 앞으로 민 일정이 이 고정 일정과 겹치면
      if (delta > 0) {
        for (const m of moves) {
          const over = (m.end ? toMin(m.end) : toMin(m.time) + 30) - toMin(i.time); // 끝 시각이 없으면 30분으로 봄
          if (over > 0) conflicts.push({ i: m.i, lock: i, over });
        }
      }
      break;
    }
    if (i.done) continue; // 이미 다녀온 곳은 그대로
    const s = toMin(i.time) + delta;
    if (s < 0 || s >= 24 * 60) continue;
    const L = len(i);
    moves.push({ i, time: toHHMM(s), end: L != null ? toHHMM(Math.min(s + L, 24 * 60 - 1)) : null });
  }
  return { moves, conflicts };
}

// ---------- 저장 + 되돌리기 ----------
let lastUndo = null;
async function save(moves, label) {
  const undo = moves.map(({ i }) => ({ id: i.id, time: i.time, end_time: i.end_time || "" }));
  for (const m of moves) {
    await rpc("upsert_item", { p_trip: T.id, p_item: { id: m.i.id, time: m.time, end_time: m.end || "", ...(m.extra || {}) } });
  }
  lastUndo = undo;
  await afterScheduleChange(null);
  undoBar(label);
}

function undoBar(label) {
  document.querySelector(".undo-bar")?.remove();
  const bar = document.createElement("div");
  bar.className = "undo-bar";
  bar.innerHTML = `<span>${esc(label)}</span><button type="button">되돌리기</button>`;
  document.body.appendChild(bar);
  const timer = setTimeout(() => bar.remove(), 15000);
  bar.querySelector("button").addEventListener("click", async () => {
    clearTimeout(timer);
    bar.remove();
    if (!lastUndo) return;
    const u = lastUndo;
    lastUndo = null;
    for (const x of u) await rpc("upsert_item", { p_trip: T.id, p_item: { id: x.id, time: x.time, end_time: x.end_time } });
    await afterScheduleChange(null);
    toast("되돌렸어요");
  });
}

const short = (n) => String(n || "").replace(/\s*[(（].*$/, "");
const mins = (d) => (Math.abs(d) >= 60 && Math.abs(d) % 60 === 0 ? `${Math.abs(d) / 60}시간` : `${Math.abs(d)}분`);

/** delta분 옮기기 실행 (겹침이 있으면 고르게) */
export async function shift(day, fromId, delta, opts = {}) {
  const { moves, conflicts } = planShift(day, fromId, delta, opts);
  if (!moves.length) return toast("옮길 일정이 없어요");
  const label = `${moves.length}개 일정을 ${mins(delta)} ${delta > 0 ? "뒤로" : "앞으로"} 옮겼어요`;
  if (!conflicts.length) return save(moves, label);

  const lock = conflicts[0].lock;
  const s = openSheet(`
    <p class="eyebrow">${icon("alert", 14)} 고정 일정과 겹쳐요</p>
    <h2 class="sheet-title">🔒 ${esc(lock.time)} ${esc(short(lock.name))}</h2>
    <p class="muted">${mins(delta)} 밀면 아래 일정이 고정 일정과 겹쳐요.</p>
    <ul class="shift-conf">${conflicts.map((c) => `<li><b>${esc(short(c.i.name))}</b> <small>${c.over}분 겹침</small></li>`).join("")}</ul>
    <div class="menu-list">
      <button data-sh="shrink">${icon("clock", 20)}<span>겹치는 만큼 줄이기<small>고정 일정 시작 전에 끝나도록 (너무 짧아지면 일정에서 빼요)</small></span></button>
      <button data-sh="keep">${icon("check", 20)}<span>그대로 밀기<small>겹친 채로 두고 나중에 직접 고칠게요</small></span></button>
      <button data-sh="cancel">${icon("x", 20)}<span>취소</span></button>
    </div>`, { onClose: closed });
  s.el.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-sh]")?.dataset.sh;
    if (!a) return;
    closeSheet();
    if (a === "cancel") return;
    if (a === "keep") return save(moves, label);
    const limit = toMin(lock.time);
    const out = [];
    for (const m of moves) {
      const st = toMin(m.time);
      const end = m.end ? toMin(m.end) : st + 30;
      if (end <= limit) continue;
      if (limit - st >= 15) m.end = toHHMM(limit); // 15분 이상 남으면 줄이기
      else out.push(m); // 너무 짧으면 일정에서 빼기 (스팟은 목록에 남고, 일정은 시간만 비움)
    }
    const keep = moves.filter((m) => !out.includes(m));
    for (const m of out) m.extra = isSpot(m.i) ? { day_date: "" } : {};
    for (const m of out) {
      m.time = "";
      m.end = "";
    }
    await save([...keep, ...out], `${label}${out.length ? ` · ${out.length}개는 들어갈 시간이 없어 시간을 비웠어요` : ""}`);
  });
}

/** "늦었어요": 지금 하고 있거나 다음 일정부터 밀기 */
export function openLate(day) {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = day === new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const s = openSheet(`
    <p class="eyebrow">${icon("clock", 14)} RUNNING LATE</p>
    <h2 class="sheet-title">늦었어요</h2>
    <p class="muted">${today ? `지금(${toHHMM(nowMin)}) 하고 있거나 다음 일정부터` : "이 날 첫 일정부터"} 고정(🔒) 일정 전까지 함께 밀어요.</p>
    <div class="late-btns">${[15, 30, 45, 60, 90].map((n) => `<button class="chip-btn" data-late="${n}">+${mins(n)}</button>`).join("")}</div>
    <div class="menu-list" style="margin-top:12px">
      <button data-late-plan>${icon("sparkles", 20)}<span>지금부터 다시 짜기<small>남은 시간에 맞춰 자동 짜기를 다시 해요</small></span></button>
    </div>`, { onClose: closed });
  s.el.addEventListener("click", async (e) => {
    const n = Number(e.target.closest("[data-late]")?.dataset.late);
    if (n) {
      closeSheet();
      return shift(day, null, n, { fromMin: today ? nowMin : -1 });
    }
    if (e.target.closest("[data-late-plan]")) {
      closeSheet();
      const { openDayPlan } = await import("./trip-plan.js?v=2612041317");
      openDayPlan(day, { start: today ? toHHMM(Math.ceil((nowMin + 10) / 10) * 10) : null, retime: true });
    }
  });
}

/** 한 일정의 시작 시각을 바꾼 뒤: 원래 그 뒤에 있던 일정도 같이 밀지 묻기 */
export function offerFollow(day, id, oldTime, newTime) {
  const a = toMin(oldTime);
  const b = toMin(newTime);
  if (a == null || b == null || a === b) return;
  const delta = b - a;
  const { moves } = planShift(day, null, delta, { afterMin: a, exclude: id });
  if (!moves.length) return;
  const s = openSheet(`
    <p class="eyebrow">${icon("clock", 14)} 뒤 일정도 같이?</p>
    <h2 class="sheet-title">${mins(delta)} ${delta > 0 ? "늦췄어요" : "당겼어요"}</h2>
    <p class="muted">그 뒤의 일정 ${moves.length}개(${moves.slice(0, 3).map((m) => esc(short(m.i.name))).join(", ")}${moves.length > 3 ? " …" : ""})도
      ${mins(delta)} ${delta > 0 ? "뒤로" : "앞으로"} 옮길까요? 고정(🔒) 일정은 그대로예요.</p>
    <button class="btn btn-ink btn-block" data-follow>같이 옮기기</button>
    <button class="btn btn-ghost btn-block" data-only>이 일정만</button>`, { onClose: closed });
  s.el.querySelector("[data-follow]").addEventListener("click", () => {
    closeSheet();
    shift(day, null, delta, { afterMin: a, exclude: id });
  });
  s.el.querySelector("[data-only]").addEventListener("click", () => closeSheet());
}

/** 고정 켜기/끄기 */
export async function toggleLock(id) {
  const i = itemById(id);
  if (!i) return;
  if (autoLocked(i)) return toast("항공·페리·공연·바우처가 있는 일정은 자동으로 고정돼요");
  await rpc("upsert_item", { p_trip: T.id, p_item: { id, locked: !i.locked } });
  await afterScheduleChange(null);
  toast(i.locked ? "고정을 풀었어요" : "🔒 고정했어요 · 일정을 밀어도 이 일정은 그대로예요");
}
