/* 이번 달 우리: 데이트 몇 번 · 함께 간 곳 · 사진 · 데이트 통장 · 이달의 한 장 · 이달의 장소 */
import { fileUrl, rpc } from "./api.js?v=2612070303";
import { icon } from "./icons.js?v=2612070303";
import { dayLabel, esc, todayISO, won } from "./util.js?v=2612070303";

const $app = document.getElementById("app");
const monthLabel = (m) => `${Number(m.slice(5))}월`;
const shift = (m, n) => {
  const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** 처음 화면에 보여 줄 달: 말일 근처(25일~)면 이번 달, 초순(~7일)이면 지난달, 그 외엔 없음 */
export function recapMonth(today = todayISO()) {
  const day = Number(today.slice(8));
  if (day >= 25) return today.slice(0, 7);
  if (day <= 7) return shift(today.slice(0, 7), -1);
  return "";
}

export async function recapPage(month) {
  const m = /^\d{4}-\d{2}$/.test(month || "") ? month : todayISO().slice(0, 7);
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  let r;
  try {
    r = await rpc("month_recap", { p_month: m });
  } catch (e) {
    $app.innerHTML = `<div class="page"><div class="empty"><p>${esc(e.message)}</p><a class="btn" href="#/">처음으로</a></div></div>`;
    return;
  }
  const hearts = (n) => (n ? `<span class="mini-hearts">${[1, 2, 3, 4, 5].map((k) => icon("heart", 12, k <= n ? "fill" : "")).join("")}</span>` : "");
  const stat = (n, unit, label) => `<div class="recap-stat"><b>${n}<small>${unit}</small></b><span>${label}</span></div>`;
  const tp = r.top_place;
  const next = shift(m, 1);
  const empty = !r.dates.length && !r.trips.length && !r.photos && !r.posts;
  $app.innerHTML = `<div class="page recap">
    <header class="page-head"><a class="icon-btn" href="#/" aria-label="처음 화면">${icon("back", 24)}</a>
      <div class="grow"><p class="eyebrow">OUR MONTH · ${esc(m.replace("-", "."))}</p><h1 class="display sm">${monthLabel(m)}의 우리</h1></div></header>
    ${r.best ? `<div class="recap-hero" style="background-image:url('${esc(fileUrl(r.best))}')"><span>이달의 한 장</span></div>` : ""}
    <div class="recap-grid">
      ${stat(r.dates.length, "번", "데이트")}
      ${stat(r.places, "곳", "함께 간 곳")}
      ${stat(r.photos, "장", "사진·영상")}
      ${stat(won(r.spent), "원", "데이트 통장에서")}
    </div>
    ${r.posts || r.trips.length ? `<p class="muted recap-sub">${[r.posts ? `일상 기록 ${r.posts}개` : "", r.trips.length ? `여행 ${r.trips.map((t) => esc(t.title)).join(", ")}` : ""].filter(Boolean).join(" · ")}</p>` : ""}
    ${tp ? `<section class="recap-top"><p class="eyebrow">이달의 장소</p><b>${esc(tp.name)}</b> ${hearts(tp.rating)}
      ${tp.review ? `<p>“${esc(tp.review)}”</p>` : ""}<small class="muted">${esc(tp.title)}</small></section>` : ""}
    ${r.dates.length ? `<section class="sec"><h3 class="month-hd">이번 달 데이트</h3><div class="date-grid">${r.dates.map((d) => `<a class="date-photo" href="#/trip/${esc(d.id)}/memo">
      <span class="date-photo-img" ${d.cover ? `style="background-image:url('${esc(fileUrl(d.cover))}')"` : ""}>${d.cover ? "" : icon("heart", 26)}<span class="date-photo-day">${esc(dayLabel(d.day))}</span></span>
      <span class="date-photo-tx"><b>${esc(d.title)}</b>${hearts(d.rating)}</span></a>`).join("")}</div></section>` : ""}
    ${empty ? `<div class="empty"><p class="eyebrow">QUIET MONTH</p><h2>아직 이달의 기록이 없어요</h2></div>` : ""}
    <nav class="recap-nav"><a class="chip-btn" href="#/recap/${shift(m, -1)}">${icon("back", 14)} ${monthLabel(shift(m, -1))}</a>
      ${next <= todayISO().slice(0, 7) ? `<a class="chip-btn" href="#/recap/${next}">${monthLabel(next)} ${icon("next", 14)}</a>` : ""}</nav>
  </div>`;
}
