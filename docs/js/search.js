/* 검색: 데이트·여행 장소와 일정 · 일상 글·댓글 · 데이트·여행 이름·한마디 · 가계부 내역을 한 번에 */
import { fileUrl, rpc } from "./api.js?v=2612072215";
import { icon } from "./icons.js?v=2612072215";
import { CATS, dayLabel, debounce, esc, store, timeAgo, won } from "./util.js?v=2612072215";
import { ledgerNow, refreshLedger } from "./money.js?v=2612072215";

const $app = document.getElementById("app");
const KIND = { trip: "여행", date: "데이트", life: "일상" };
const recent = () => {
  try {
    return JSON.parse(store("recentSearch") || "[]");
  } catch {
    return [];
  }
};
const remember = (q) => store("recentSearch", JSON.stringify([q, ...recent().filter((x) => x !== q)].slice(0, 8)));

/** 찾은 말에 형광펜 */
function mark(text, q) {
  const t = esc(text || "");
  if (!q) return t;
  const re = new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return t.replace(re, (m) => `<mark>${m}</mark>`);
}
/** 긴 글은 찾은 말 근처만 */
function around(text, q, n = 60) {
  const s = String(text || "").replace(/\s+/g, " ");
  const k = s.toLowerCase().indexOf(q.toLowerCase());
  if (k < 0 || s.length <= n) return s.slice(0, n);
  const a = Math.max(0, k - 20);
  return `${a ? "…" : ""}${s.slice(a, a + n)}${a + n < s.length ? "…" : ""}`;
}

let seq = 0;
export function searchPage() {
  $app.innerHTML = `<div class="page search-page">
    <header class="page-head"><a class="icon-btn" href="#/" aria-label="처음 화면">${icon("back", 24)}</a>
      <label class="spot-search grow">${icon("search", 18)}
        <input type="search" data-q placeholder="장소·글·후기·가계부 검색" enterkeyhint="search" autocomplete="off" aria-label="검색어"></label></header>
    <div data-results></div>
  </div>`;
  const input = $app.querySelector("[data-q]");
  const out = $app.querySelector("[data-results]");
  const showRecent = () => {
    const r = recent();
    out.innerHTML = r.length ? `<p class="eyebrow">최근 검색</p><div class="chips">${r.map((q) => `<button class="chip-btn sm" data-recent="${esc(q)}">${esc(q)}</button>`).join("")}</div>`
      : `<p class="hint">예: 크루아상, 성수, 딤섬, 콘서트, 월급</p>`;
  };
  const run = debounce(async () => {
    const q = input.value.trim();
    store("lastSearch", q);
    if (!q) return showRecent();
    const my = ++seq;
    out.innerHTML = `<p class="hint"><span class="mini-spin"></span> 찾는 중…</p>`;
    let r;
    try {
      r = await rpc("search_all", { p_q: q });
    } catch (e) {
      out.innerHTML = `<p class="hint">${esc(e.message)}</p>`;
      return;
    }
    if (my !== seq) return;
    out.innerHTML = results(q, r);
  }, 300);
  input.addEventListener("input", run);
  input.addEventListener("keydown", (e) => e.key === "Enter" && input.value.trim() && remember(input.value.trim()));
  out.addEventListener("click", (e) => {
    const b = e.target.closest("[data-recent]");
    if (b) {
      input.value = b.dataset.recent;
      run();
      return;
    }
    const a = e.target.closest("[data-go]");
    if (!a) return;
    if (input.value.trim()) remember(input.value.trim());
    // 연 곳에서 바로 그 항목을 보여 주기 (여행 화면이 열린 뒤 처리)
    if (a.dataset.open) store("openItem", a.dataset.open);
    if (a.dataset.money) store("moneyFocus", a.dataset.money);
  });
  input.value = store("lastSearch") || "";
  if (input.value) run();
  else showRecent();
  setTimeout(() => input.focus(), 50);
  if (!ledgerNow()) refreshLedger().then(() => input.value.trim() && run()).catch(() => {});
}

function results(q, r) {
  const items = r.items || [];
  const spots = items.filter((i) => CATS[i.category] || i.category === "schedule");
  const posts = items.filter((i) => i.category === "post");
  const annivs = items.filter((i) => i.category === "anniv");
  const trips = r.trips || [];
  const comments = r.comments || [];
  const led = ledgerHits(q);
  const n = spots.length + posts.length + annivs.length + trips.length + comments.length + led.length;
  if (!n) return `<div class="empty"><p class="eyebrow">NO RESULT</p><h2>'${esc(q)}' 찾는 결과가 없어요</h2></div>`;
  const sec = (title, count, body) => (count ? `<section class="search-sec"><h3 class="month-hd">${title} <small class="muted">${count}</small></h3>${body}</section>` : "");
  const where = (i) => `${KIND[i.kind] || ""} · ${esc(i.title)}${i.day ? ` · ${esc(dayLabel(i.day))}` : ""}`;
  const hearts = (n) => (n ? `<span class="mini-hearts">${icon("heart", 11, "fill")}${n}</span>` : "");
  return `<p class="muted search-count">'${esc(q)}' ${n}개</p>
    ${sec("장소 · 일정", spots.length, `<ul class="list search-list">${spots.map((i) => {
      const cat = CATS[i.category];
      const tab = i.kind === "life" ? "spots" : i.kind === "date" ? "schedule" : i.category === "schedule" ? "schedule" : "spots";
      return `<li><a href="#/trip/${esc(i.trip)}/${tab}" data-go data-open="${esc(i.id)}">
        <span class="search-thumb" style="--cat:${cat?.color || "var(--ink-3)"};${i.thumb ? `background-image:url('${esc(fileUrl(i.thumb))}')` : ""}">${i.thumb ? "" : icon(cat?.ic || "calendar", 18)}</span>
        <span class="grow"><b>${mark(i.name, q)}</b> ${hearts(i.rating)}<small>${i.kind === "life" ? "가고 싶은 곳" : where(i)}${i.area ? ` · ${mark(i.area, q)}` : ""}</small>
          ${i.review ? `<small class="search-snip">“${mark(around(i.review, q), q)}”</small>` : i.note && i.note.toLowerCase().includes(q.toLowerCase()) ? `<small class="search-snip">${mark(around(i.note, q), q)}</small>` : ""}</span></a></li>`;
    }).join("")}</ul>`)}
    ${sec("일상", posts.length + comments.length, `<ul class="list search-list">${posts.map((i) => `<li><a href="#/trip/${esc(i.trip)}/feed" data-go data-open="${esc(i.id)}">
        <span class="search-thumb" ${i.thumb ? `style="background-image:url('${esc(fileUrl(i.thumb))}')"` : ""}>${i.thumb ? "" : icon("sun", 18)}</span>
        <span class="grow"><b>${mark(around(i.note || i.name, q), q)}</b><small>${esc(i.by || "")} · ${esc(i.day ? dayLabel(i.day) : timeAgo(i.at))}</small></span></a></li>`).join("")}
      ${comments.map((c) => `<li><a href="#/trip/${esc(c.trip)}/feed" data-go data-open="${esc(c.post)}">
        <span class="search-thumb">${icon("pen", 16)}</span>
        <span class="grow"><b>${mark(around(c.body, q), q)}</b><small>${esc(c.by)}의 댓글 · ${esc(timeAgo(c.at))}</small></span></a></li>`).join("")}</ul>`)}
    ${sec("데이트 · 여행", trips.length, `<ul class="list search-list">${trips.map((t) => `<li><a href="#/trip/${esc(t.id)}/${t.kind === "date" ? "memo" : "overview"}" data-go>
        <span class="search-thumb" ${t.cover ? `style="background-image:url('${esc(fileUrl(t.cover))}')"` : ""}>${t.cover ? "" : icon(t.kind === "date" ? "heart" : "plane", 18)}</span>
        <span class="grow"><b>${mark(t.title, q)}</b><small>${KIND[t.kind]}${t.destination ? ` · ${mark(t.destination, q)}` : ""}${t.day ? ` · ${esc(dayLabel(t.day))}` : ""}</small></span></a></li>`).join("")}</ul>`)}
    ${sec("기념일", annivs.length, `<ul class="list search-list">${annivs.map((i) => `<li><a href="#/trip/${esc(i.trip)}/us" data-go>
        <span class="search-thumb">${icon("heart", 18)}</span><span class="grow"><b>${mark(i.name, q)}</b><small>${esc(i.day ? i.day.slice(5).replace("-", "/") : "")}</small></span></a></li>`).join("")}</ul>`)}
    ${sec("가계부", led.length, `<ul class="list search-list">${led.slice(0, 40).map((x) => `<li><a href="#/money" data-go data-money="${esc(JSON.stringify({ tab: x.tab, ym: x.r.ym }))}">
        <span class="search-thumb">${icon("wallet", 18)}</span>
        <span class="grow"><b>${mark(x.r.sub || x.r.cat, q)}</b><small>${esc(x.name)} · ${esc(x.r.ym)} ${esc(x.r.day)} · ${mark(x.r.cat, q)}${x.r.memo ? ` · ${mark(x.r.memo, q)}` : ""}</small></span>
        <b class="${x.r.amount < 0 ? "minus" : "plus"}">${x.r.amount < 0 ? "−" : "+"}${won(Math.abs(x.r.amount))}</b></a></li>`).join("")}</ul>`)}`;
}

/** 가계부는 앱에 받아 둔 시트 내용에서 찾기 */
function ledgerHits(q) {
  const L = ledgerNow();
  const s = q.toLowerCase();
  const out = [];
  (L?.tabs || []).forEach((t, k) => t.rows.forEach((r) => {
    if (r.head) return;
    if ([r.sub, r.memo, r.cat].some((v) => String(v || "").toLowerCase().includes(s))) out.push({ r, tab: k, name: t.title.replace(/\s*\(.*$/, "") });
  }));
  return out.sort((a, b) => b.r.row - a.r.row);
}
