/* 우리 통장: 희희락락 가계부 시트(구글 시트)와 연동 — 자산 현황 · 통장별 내역 · 추가/수정/삭제는 시트에 바로 */
import { icon } from "./icons.js?v=2612080702";
import { askYes, closeSheet, openSheet, sheetIsOpen } from "./ui.js?v=2612080702";
import { $, esc, store, toast, todayISO, won } from "./util.js?v=2612080702";
import { driveFn } from "./drive.js?v=2612080702";

const $app = document.getElementById("app");
let L = null; // 시트 내용 {url, cats, tabs:[{title, account, balance, rows}]}
let sel = 0; // 고른 통장
let month = ""; // 보고 있는 달 (예: 26년11월)

const shortName = (t) => t.title.replace(/\s*\(.*$/, "");
const plan = (t) => /\(([^)]*)\)/.exec(t.title)?.[1] || "";
const ymOf = (iso) => `${iso.slice(2, 4)}년${Number(iso.slice(5, 7))}월`;
const dayOf = (iso) => `${Number(iso.slice(8, 10))}일`;
const ymKey = (ym) => {
  const m = /(\d{2})년(\d{1,2})월/.exec(ym || "");
  return m ? `${m[1]}${m[2].padStart(2, "0")}` : "";
};
const isoOf = (ym, day) => {
  const m = /(\d{2})년(\d{1,2})월/.exec(ym || "");
  const d = /(\d{1,2})/.exec(day || "");
  return m ? `20${m[1]}-${m[2].padStart(2, "0")}-${String(d ? d[1] : 1).padStart(2, "0")}` : todayISO();
};
/** 통장끼리 옮긴 돈 (데이트↔여행 경비 이관·잔금 등): 쓴 돈·들어온 돈 계산과 그래프에서 뺀다. '○○ 이체'(결제 방법)는 진짜 지출이라 그대로 */
const MOVE = /이관|잔금|통장|경비\s*이동|(데이트|여행|목돈|경비)\s*>|>\s*(데이트|여행|목돈)/;
export const isMove = (r) => MOVE.test(`${r.sub || ""} ${r.memo || ""}`);
const signed = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${won(Math.abs(n))}`;

async function load() {
  L = await driveFn({ action: "ledger_read" });
  try {
    store("moneyCache", JSON.stringify(L));
  } catch {}
}

export async function moneyPage() {
  try {
    const f = JSON.parse(store("moneyFocus") || "null"); // 검색에서 고른 통장·달
    if (f) {
      sel = f.tab;
      month = f.ym;
      store("moneyFocus", null);
    }
  } catch {}
  try {
    L = JSON.parse(store("moneyCache") || "null");
  } catch {}
  if (L) draw();
  else $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  try {
    await load();
    if (location.hash.startsWith("#/money")) draw();
  } catch (e) {
    if (!L) $app.innerHTML = `<div class="page"><div class="empty"><p>${esc(e.message)}</p><a class="btn" href="#/">처음으로</a></div></div>`;
    else toast(`시트를 새로 못 읽었어요 · ${e.message}`);
  }
}

function draw() {
  const tabs = L.tabs || [];
  if (!tabs.length) {
    $app.innerHTML = `<div class="page"><div class="empty"><h2>가계부 시트에 통장 탭이 없어요</h2></div></div>`;
    return;
  }
  sel = Math.min(sel, tabs.length - 1);
  const t = tabs[sel];
  const data = t.rows.filter((r) => !r.head && r.ym);
  const months = [...new Set(data.map((r) => r.ym))].sort((a, b) => ymKey(b).localeCompare(ymKey(a)));
  if (!months.includes(month)) month = months[0] || ymOf(todayISO());
  const inMonth = data.filter((r) => r.ym === month).sort((a, b) => b.row - a.row);
  const real = inMonth.filter((r) => !isMove(r));
  const moved = inMonth.filter(isMove);
  const income = real.filter((r) => r.amount > 0).reduce((a, r) => a + r.amount, 0);
  const spend = real.filter((r) => r.amount < 0).reduce((a, r) => a + r.amount, 0);
  const byCat = {};
  real.filter((r) => r.amount < 0).forEach((r) => (byCat[r.cat || "기타"] = (byCat[r.cat || "기타"] || 0) - r.amount));
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const total = tabs.reduce((a, x) => a + x.balance, 0);
  // 달마다 나간 돈 (최근 6달) + 지난달과 비교
  const spentIn = (ym) => -data.filter((r) => r.ym === ym && r.amount < 0 && !isMove(r)).reduce((a, r) => a + r.amount, 0);
  const trend = [...months].reverse().slice(-6).map((m) => ({ m, v: spentIn(m) }));
  const k = months.indexOf(month);
  const prev = k >= 0 && k + 1 < months.length ? months[k + 1] : "";
  const prevCat = {};
  if (prev) data.filter((r) => r.ym === prev && r.amount < 0 && !isMove(r)).forEach((r) => (prevCat[r.cat || "기타"] = (prevCat[r.cat || "기타"] || 0) - r.amount));
  const man = (n) => (Math.abs(n) >= 10000 ? `${(Math.abs(n) / 10000).toFixed(Math.abs(n) >= 100000 ? 0 : 1).replace(/\.0$/, "")}만` : `${won(Math.abs(n))}`);
  const diff = (now, before) => (before == null ? "" : now === before ? "지난달과 같아요" : `지난달보다 ${man(now - before)}원 ${now > before ? "▲ 더" : "▼ 덜"} 썼어요`);
  const catDiff = (c, v) => {
    if (!prev) return "";
    const d = v - (prevCat[c] || 0);
    return d ? `<small class="cat-diff">${d > 0 ? "▲" : "▼"} ${man(d)}</small>` : `<small class="cat-diff">–</small>`;
  };
  const top = Math.max(1, ...trend.map((x) => x.v));
  const chart = trend.some((x) => x.v) ? `<div class="spend-trend" role="img" aria-label="최근 ${trend.length}달 나간 돈">
      <p class="eyebrow">달마다 나간 돈</p>
      <div class="st-bars">${trend.map((x) => `<button class="st-col ${x.m === month ? "on" : ""}" data-m="month" data-v="${esc(x.m)}" title="${esc(x.m)} · ${won(x.v)}원">
        <span class="st-val">${x.m === month ? `${man(x.v)}` : ""}</span>
        <span class="st-bar" style="height:${Math.max(2, (x.v / top) * 100)}%"></span>
        <span class="st-lbl">${esc(x.m.replace(/^\d{2}년/, ""))}</span></button>`).join("")}</div>
      <p class="st-note">${esc(diff(-spend, prev ? spentIn(prev) : null)) || "&nbsp;"}</p>
    </div>` : "";

  $app.innerHTML = `<div class="page money-page">
    <header class="page-head"><a class="icon-btn" href="#/" aria-label="처음 화면">${icon("back", 24)}</a>
      <div class="grow"><p class="eyebrow">OUR MONEY</p><h1 class="display sm">우리 통장</h1></div>
      <button class="icon-btn" data-m="refresh" aria-label="새로고침">${icon("refresh", 21)}</button>
      <a class="icon-btn" href="${esc(L.url)}" target="_blank" rel="noopener" aria-label="시트 열기">${icon("external", 20)}</a></header>

    <div class="asset-card"><p class="eyebrow">우리 자산</p><b>${won(total)}<small>원</small></b></div>
    <div class="acct-row">${tabs.map((x, k) => `<button class="acct ${k === sel ? "on" : ""}" data-m="acct" data-k="${k}">
      <small>${esc(x.account)}</small><b>${esc(shortName(x))}</b><span>${won(x.balance)}원</span></button>`).join("")}</div>

    <section class="money-sec">
      <div class="money-hd"><h2>${esc(shortName(t))}</h2><small class="muted">${esc(plan(t))}</small></div>
      <div class="chip-scroll month-chips">${months.map((m) => `<button class="chip-btn sm ${m === month ? "on" : ""}" data-m="month" data-v="${esc(m)}">${esc(m.replace(/^\d{2}년/, ""))}</button>`).join("")}</div>
      <div class="inout"><div><small>들어온 돈</small><b class="plus">${signed(income)}</b></div><div><small>나간 돈</small><b class="minus">${signed(spend)}</b></div></div>
      ${moved.length ? `<p class="hint move-note">통장끼리 옮긴 돈 ${moved.map((r) => signed(r.amount)).join(" · ")}원은 빼고 셌어요</p>` : ""}
      ${chart}
      ${cats.length ? `<div class="cat-bars">${cats.map(([c, v]) => `<div class="cat-bar"><span>${esc(c)}</span><span class="bar"><span style="width:${(v / -spend) * 100}%"></span></span><b>${won(v)}${catDiff(c, v)}</b></div>`).join("")}
        ${prev ? `<p class="hint">▲▼ = ${esc(prev.replace(/^\d{2}년/, ""))}보다 더/덜 쓴 돈</p>` : ""}</div>` : ""}
      <ul class="list ledger-list">${inMonth.map((r) => `<li data-m="edit" data-row="${r.row}">
        <span class="ledger-day">${esc(r.day)}</span>
        <span class="grow"><b>${esc(r.sub || r.cat)}</b><small>${esc([isMove(r) ? "통장 이동" : r.cat, r.memo].filter(Boolean).join(" · "))}</small></span>
        <b class="${r.amount < 0 ? "minus" : "plus"}">${signed(r.amount)}</b></li>`).join("") || `<li class="muted">이 달 내역이 없어요</li>`}</ul>
    </section>
  </div>
  <button class="fab wide" data-m="add">${icon("plus", 20)} 내역 추가</button>`;
}

$app.addEventListener("click", async (e) => {
  if (!location.hash.startsWith("#/money") || !L) return;
  const b = e.target.closest("[data-m]");
  if (!b) return;
  const m = b.dataset.m;
  if (m === "acct") {
    sel = Number(b.dataset.k);
    month = "";
    return draw();
  }
  if (m === "month") {
    month = b.dataset.v;
    return draw();
  }
  if (m === "refresh") {
    toast("시트에서 새로 읽는 중…");
    try {
      await load();
      draw();
      toast("최신으로 바꿨어요");
    } catch (err) {
      toast(err.message);
    }
    return;
  }
  if (m === "add") return openForm(null);
  if (m === "edit") return openForm(L.tabs[sel].rows.find((r) => r.row === Number(b.dataset.row)));
});

/** 추가·고치기: 지출을 고르면 금액 앞에 '-'를 알아서 붙여 시트에 적음 */
function openForm(r, opts = {}) {
  const ti = opts.tabIndex ?? sel;
  const t = L.tabs[ti];
  const spendCats = (L.cats || []).filter((c) => c !== "입금");
  const out = r ? r.amount < 0 : true;
  const subs = [...new Set(t.rows.filter((x) => !x.head).map((x) => x.sub).filter(Boolean))].slice(-60);
  const memos = [...new Set(t.rows.filter((x) => !x.head).map((x) => x.memo).filter(Boolean))].slice(-60);
  const s = openSheet(`<p class="eyebrow">${esc(shortName(t))} · ${esc(t.account)}</p><h2 class="sheet-title">${r ? "내역 고치기" : "내역 추가"}</h2>
    <form class="stack" data-ledger>
      <div class="seg wide"><label><input type="radio" name="io" value="out" ${out ? "checked" : ""}><span>지출</span></label>
        <label><input type="radio" name="io" value="in" ${out ? "" : "checked"}><span>입금</span></label></div>
      <input class="input input-xl" name="amount" type="number" inputmode="numeric" min="0" step="1" required placeholder="금액 (원)" value="${r ? Math.abs(r.amount) : ""}">
      <div class="field" data-cats ${out ? "" : "hidden"}><label>대분류</label><div class="chips">${spendCats.map((c) => `<label class="chip-radio">
        <input type="radio" name="cat" value="${esc(c)}" ${(r ? r.cat === c : c === spendCats[0]) ? "checked" : ""}><span>${esc(c)}</span></label>`).join("")}</div></div>
      <div class="grid2">
        <div class="field"><label>날짜</label><input class="input" type="date" name="date" required value="${r ? isoOf(r.ym, r.day) : opts.date || todayISO()}"></div>
        <div class="field"><label>소분류</label><input class="input" name="sub" maxlength="100" list="ledger-subs" value="${esc(r?.sub || "")}" placeholder="예: 스타벅스"></div>
      </div>
      ${(opts.places || []).length ? `<div class="chips quick-subs">${opts.places.map((n) => `<button type="button" class="chip-btn sm" data-sub="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}
      <div class="field"><label>내용</label><input class="input" name="memo" maxlength="100" list="ledger-memos" value="${esc(r ? r.memo || "" : opts.memo || "")}" placeholder="예: 데이트, 조성희"></div>
      <datalist id="ledger-subs">${subs.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
      <datalist id="ledger-memos">${memos.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
      <div class="sheet-cta"><button class="btn btn-ink btn-block" type="submit">${r ? "시트에 고쳐 쓰기" : "시트에 적기"}</button>
        ${r ? `<button class="btn btn-block btn-ghost danger" type="button" data-del>${icon("trash", 16)} 이 내역 지우기</button>` : ""}</div>
    </form>`);
  const f = $("[data-ledger]", s.el);
  s.el.querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => (f.sub.value = b.dataset.sub)));
  const done = async () => {
    await load();
    if (opts.onDone) opts.onDone();
    else draw();
  };
  f.addEventListener("change", (e) => {
    if (e.target.name === "io") $("[data-cats]", s.el).hidden = f.io.value === "in";
  });
  const old = r ? [r.ym, r.day, r.cat, r.sub, r.amount, r.memo] : null;
  const busy = (on) => f.querySelectorAll("button").forEach((x) => (x.disabled = on));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const amount = Math.abs(Math.round(Number(f.amount.value) || 0));
    if (!amount) return toast("금액을 넣어 주세요");
    const isIn = f.io.value === "in";
    const body = { tab: t.title, ym: ymOf(f.date.value), day: dayOf(f.date.value), cat: isIn ? "입금" : (f.cat?.value || "기타"),
      sub: f.sub.value.trim(), amount: isIn ? amount : -amount, memo: f.memo.value.trim() };
    busy(true);
    try {
      await driveFn(r ? { action: "ledger_update", row: r.row, old, ...body } : { action: "ledger_add", ...body });
      s.close(true);
      toast(r ? "시트를 고쳤어요" : "가계부 시트에 적었어요");
      if (!opts.onDone) month = body.ym;
      await done();
    } catch (err) {
      busy(false);
      toast(err.message);
    }
  });
  $("[data-del]", s.el)?.addEventListener("click", async () => {
    if (!(await askYes(`'${r.sub || r.cat} ${signed(r.amount)}원' 내역을 지울까요?\n시트의 그 줄이 비워져요.`))) return;
    busy(true);
    try {
      await driveFn({ action: "ledger_delete", tab: t.title, row: r.row, old });
      if (sheetIsOpen()) closeSheet();
      toast("지웠어요");
      await done();
    } catch (err) {
      busy(false);
      toast(err.message);
    }
  });
}

// ---------- 다른 화면(데이트 기록)에서 쓰기 ----------
export const ledgerNow = () => {
  if (!L) {
    try {
      L = JSON.parse(store("moneyCache") || "null");
    } catch {}
  }
  return L;
};
let loading = null;
/** 시트를 새로 읽기 (동시에 여러 번 부르면 한 번만) */
export function refreshLedger() {
  loading ||= load().finally(() => (loading = null));
  return loading;
}
/** 데이트 비용 탭 (이름에 '데이트'가 들어간 탭, 없으면 첫 탭) */
export function dateTabIndex(l = ledgerNow()) {
  const k = (l?.tabs || []).findIndex((t) => t.title.includes("데이트"));
  return k >= 0 ? k : 0;
}
/** 그날(YYYY-MM-DD) 데이트 탭 내역 */
export function ledgerRowsOn(iso, l = ledgerNow()) {
  const t = l?.tabs?.[dateTabIndex(l)];
  if (!t || !iso) return [];
  return t.rows.filter((r) => !r.head && r.ym === ymOf(iso) && Number(/(\d+)/.exec(r.day || "")?.[1]) === Number(iso.slice(8, 10)));
}
export function openLedgerForm(row, opts) {
  if (!ledgerNow()) return toast("가계부 시트를 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요");
  openForm(row, { tabIndex: dateTabIndex(), ...opts });
}
