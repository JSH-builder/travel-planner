/* 둘만의 앱: 시작 화면(여행·데이트·일상 고르기) · 데이트 목록 · 일상 피드 · 우리(D-day·기념일) · 찜 담기 */
import { fileUrl, ownerRpc, rpc, uploadFile } from "./api.js?v=2612121149";
import { icon } from "./icons.js?v=2612121149";
import { askName, askYes, closeSheet, isInstalled, openSheet, sheetIsOpen } from "./ui.js?v=2612121149";
import { $, CATS, dayLabel, esc, isSpot, linkify, md, store, timeAgo, toast, todayISO } from "./util.js?v=2612121149";
import { T, reload, render } from "./trip.js?v=2612121149";
import { pickAndUpload } from "./trip-album.js?v=2612121149";
import { thumbTile } from "./trip-schedule.js?v=2612121149";
import { recapMonth } from "./recap.js?v=2612121149";
import { syncPushLabel } from "./trip-push.js?v=2612121149";
import { lazyWiki } from "./wiki.js?v=2612121149";
import { act, closed, itemById, mediaOf, trip } from "./trip-shared.js?v=2612121149";
import { openDateAI } from "./date-ai.js?v=2612121149";

const $app = document.getElementById("app");
const DAY = 86400000;
const parse = (s) => new Date(`${s}T00:00:00`);
const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
const diff = (a, b) => Math.round((parse(b) - parse(a)) / DAY);

export const lifeId = () => store("lifeId");

// ---------- 우리 프로필 (쿼카·모찌): 이름·사진, 이 휴대폰은 누구인지 ----------
/** 우리 정보는 일상 보관함에 있고, 다른 화면(이름 묻기 등)에서도 쓰도록 이 기기에 기억 */
export function rememberUs(us) {
  if (us) store("usCache", JSON.stringify(us));
}
export function usInfo() {
  if (T?.data?.trip?.kind === "life") return T.data.trip.summary?.us || {};
  try {
    return JSON.parse(store("usCache") || "null") || {};
  } catch {
    return {};
  }
}
/** 이름으로 프로필 사진 동그라미 (사진 없으면 첫 글자) */
export function avatar(name, cls = "avatar") {
  const us = usInfo();
  const key = name && name === us.a ? "a" : name && name === us.b ? "b" : "";
  const ph = key && us[`${key}_photo`];
  return ph ? `<span class="${cls} has-photo" style="background-image:url('${esc(fileUrl(ph))}')"></span>`
    : `<span class="${cls}">${esc((name || "?").slice(0, 1))}</span>`;
}
const LOADING = `<div class="loading sheet-loading"><div class="spinner"></div></div>`;

// ---------- 날짜 계산: 사귄 날 = 1일 ----------
export const dayN = (since, today = todayISO()) => diff(since, today) + 1;

/** 다가오는 기념일 (오늘 포함): 100일 단위 · 주년 · 직접 넣은 기념일(해마다) */
export function upcoming(us, annivs = [], today = todayISO(), limit = 4) {
  const ev = [];
  if (us?.since) {
    const n = dayN(us.since, today);
    for (let k = Math.max(100, Math.ceil(n / 100) * 100), c = 0; c < 3; k += 100, c++) ev.push({ name: `${k}일`, date: addDays(us.since, k - 1), big: k % 1000 === 0 });
    const y0 = Number(us.since.slice(0, 4));
    for (let y = Number(today.slice(0, 4)); y <= Number(today.slice(0, 4)) + 1; y++) {
      const date = `${y}${us.since.slice(4)}`;
      if (y > y0 && date >= today) ev.push({ name: `${y - y0}주년`, date, big: true });
    }
  }
  for (const a of annivs) {
    for (const y of [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) {
      const date = `${y}${a.day_date.slice(4)}`;
      if (date >= today) {
        ev.push({ name: a.name, date, id: a.id });
        break;
      }
    }
  }
  return ev.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, limit)
    .map((e) => ({ ...e, left: diff(today, e.date) }));
}
const dLabel = (n) => (n === 0 ? "오늘" : `D-${n}`);

// ---------- 위쪽 전환: 🏠 · 여행 · 데이트 · 일상 ----------
export function kindNav(cur) {
  const life = lifeId();
  const tabs = [["trips", "plane", "여행", "#/trips"], ["dates", "heart", "데이트", "#/dates"], ["life", "sun", "일상", life ? `#/trip/${life}/feed` : "#/life"]];
  return `<nav class="kind-nav" aria-label="종류 바꾸기"><a class="kind-home" href="#/" aria-label="처음 화면">${icon("home", 19)}</a>
    ${tabs.map(([k, ic, label, href]) => `<a class="${k === cur ? "on" : ""}" href="${href}" aria-current="${k === cur}">${icon(ic, 16)} ${label}</a>`).join("")}
    <a class="kind-home" href="#/search" aria-label="검색">${icon("search", 18)}</a></nav>`;
}

// ---------- 시작 화면 ----------
export async function hub() {
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  let h;
  try {
    h = await rpc("life_home", { p_today: todayISO() });
    store("lifeId", h.life);
    store("hubCache", JSON.stringify(h));
    rememberUs(h.us);
  } catch (e) {
    try {
      h = JSON.parse(store("hubCache") || "null");
    } catch {}
    if (!h) {
      $app.innerHTML = `<div class="page"><div class="empty"><p>${esc(e.message)}</p><a class="btn btn-ink" href="#/login">로그인</a></div></div>`;
      return;
    }
  }
  const us = h.us || {};
  const today = todayISO();
  const next = upcoming(us, h.annivs, today, 1)[0];
  const names = us.a && us.b ? `${avatar(us.a, "avatar sm")}${esc(us.a)} <span class="heart">${icon("heart", 18, "fill")}</span> ${avatar(us.b, "avatar sm")}${esc(us.b)}` : "우리 둘의 노트";
  const mem = h.memories || [];
  const years = [...new Set(mem.map((m) => Number(today.slice(0, 4)) - Number(m.day_date.slice(0, 4))))];
  const nt = h.next_trip;
  const ntLeft = nt?.start_date ? diff(today, nt.start_date) : null;
  const lp = h.last_post;
  const nd = h.next_date;
  const ndLeft = nd ? diff(today, nd.start_date) : null;

  $app.innerHTML = `<div class="page hub">
    <header class="page-head"><div class="grow"><p class="eyebrow">OUR STORY</p><h1 class="display sm hub-title">${names}</h1></div>
      <a class="icon-btn" href="#/search" aria-label="검색">${icon("search", 22)}</a>
      ${isInstalled() ? "" : `<button class="icon-btn" data-install-guide aria-label="홈 화면에 앱으로 추가">${icon("download", 22)}</button>`}
      <a class="icon-btn" href="#/login" aria-label="계정">${icon("user", 22)}</a></header>

    <a class="dday-card" href="#/trip/${esc(h.life)}/us">
      ${us.since ? `<span class="dday-n">${dayN(us.since, today).toLocaleString("ko-KR")}<small>일째</small></span>
        <span class="dday-sub">${esc(us.since.replaceAll("-", "."))}부터${next ? ` · <b>${esc(next.name)}</b> ${dLabel(next.left)} (${md(next.date)})` : ""}</span>`
        : `<span class="dday-sub">${icon("heart", 16)} 사귄 날을 넣으면 D-day와 100일·주년·생일을 챙겨 드려요</span>`}
      ${icon("next", 18)}</a>

    ${nd ? `<a class="next-date" href="#/trip/${esc(nd.id)}/schedule">
        <span class="date-next-d">${ndLeft === 0 ? "오늘" : `D-${ndLeft}`}</span>
        <span class="grow"><small class="eyebrow">다음 데이트 · ${esc(dayLabel(nd.start_date))}</small><b>${esc(nd.title)}</b>
          <small class="muted">${(nd.places || []).length ? (nd.places || []).slice(0, 3).map(esc).join(" → ") + ((nd.places || []).length > 3 ? ` 외 ${nd.places.length - 3}곳` : "") : "아직 코스가 비어 있어요"}</small></span>${icon("next", 18)}</a>`
      : `<div class="next-date empty-next"><span class="grow"><b>다음 데이트, 어디 갈까요?</b><small class="muted">찜한 곳에서 뽑거나 바로 만들어요</small></span>
        <button class="chip-btn sm" data-hub-pick>${icon("sparkles", 14)} 뽑기</button><button class="chip-btn sm strong" data-hub-new>${icon("plus", 14)} 새 데이트</button></div>`}

    <div class="kind-tiles">
      <a href="#/trips">${icon("plane", 22)}<b>여행</b><small>${nt ? `${ntLeft > 0 ? `D-${ntLeft}` : "여행 중"}` : `${h.trips}개`}</small></a>
      <a href="#/dates">${icon("heart", 22)}<b>데이트</b><small>${h.dates}번</small></a>
      <a href="#/trip/${esc(h.life)}/feed">${icon("sun", 22)}<b>일상</b><small>${lp ? (lp.day_date === today ? "오늘 올림" : `${md(lp.day_date)} 마지막`) : "첫 기록"}</small></a>
    </div>

    ${(h.recent || []).length ? `<section class="memory"><p class="eyebrow">RECENT</p><h2>최근 사진</h2>
      <div class="memory-row">${h.recent.map((m) => `<a class="memory-cell sq" href="#/trip/${esc(m.trip)}/${m.kind === "life" ? "feed" : "album"}">
        <img src="${esc(fileUrl(m.path))}" alt="" loading="lazy"></a>`).join("")}</div></section>` : ""}

    ${mem.length ? `<section class="memory"><p class="eyebrow">ON THIS DAY</p><h2>그날의 기억 <small class="muted">${years.map((y) => `${y}년 전`).join(" · ")} 오늘</small></h2>
      <div class="memory-row">${mem.slice(0, 12).map((m) => `<a class="memory-cell" href="#/trip/${esc(m.trip)}/album" title="${esc(m.title)}">
        ${m.kind === "video" ? `<video src="${esc(fileUrl(m.path))}#t=0.1" preload="metadata" muted playsinline></video>` : `<img src="${esc(fileUrl(m.path))}" alt="" loading="lazy">`}
        <span>${esc(m.day_date.slice(0, 4))} · ${esc(m.title)}</span></a>`).join("")}</div></section>` : ""}

    <div class="hub-links">
      <a class="wish-link" href="#/trip/${esc(h.life)}/spots">${icon("star", 18)}<span class="grow">가고 싶은 곳 <b>${h.wish}</b></span>${icon("next", 16)}</a>
      <a class="wish-link" href="#/money">${icon("wallet", 18)}<span class="grow">우리 통장</span>${icon("next", 16)}</a>
      <a class="wish-link" href="#/map">${icon("map", 18)}<span class="grow">우리 지도</span>${icon("next", 16)}</a>
      <a class="wish-link" href="#/game">${icon("game", 18)}<span class="grow">커플 게임 <small class="muted">못 박기 · 과일 퐁당 · 과자 팡팡 · 디저트 블록 · 케이크 쌓기</small></span>${icon("next", 16)}</a>
      <a class="wish-link" href="#/recap/${recapMonth() || today.slice(0, 7)}">${icon("calendar", 18)}<span class="grow">${Number((recapMonth() || today.slice(0, 7)).slice(5))}월의 우리</span>${icon("next", 16)}</a>
    </div>
  </div>`;
  $("[data-hub-pick]")?.addEventListener("click", openPick);
  $("[data-hub-new]")?.addEventListener("click", openNewDate);
}

/** 일상 보관함 id가 아직 없을 때 (#/life) */
export async function openLife(tab = "feed") {
  try {
    const h = await rpc("life_home", { p_today: todayISO() });
    store("lifeId", h.life);
    location.replace(`#/trip/${h.life}/${tab}`);
  } catch (e) {
    toast(e.message);
    location.hash = "#/";
  }
}

// ---------- 데이트 목록 ----------
export function datesPage(list) {
  const today = todayISO();
  const dates = list.filter((t) => t.kind === "date");
  const soon = dates.filter((t) => t.start_date && t.start_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const past = dates.filter((t) => !soon.includes(t)).sort((a, b) => (b.start_date || "").localeCompare(a.start_date || ""));
  const byMonth = {};
  past.forEach((t) => (byMonth[(t.start_date || "").slice(0, 7)] ||= []).push(t));
  const heartsRow = (n) => (n ? `<span class="mini-hearts">${[1, 2, 3, 4, 5].map((k) => icon("heart", 13, k <= n ? "fill" : "")).join("")}</span>` : "");
  // 지난 데이트: 사진이 주인공인 카드 (표지 = 오늘의 한 장), 아래에 하트·한마디
  const card = (t) => {
    const cover = t.cover_path ? fileUrl(t.cover_path) : "";
    const rv = t.review || {};
    const note = Object.entries(rv.notes || {}).find(([, v]) => v);
    return `<a class="date-photo ${cover ? "has-img" : ""}" href="#/trip/${esc(t.id)}/${cover || rv.rating ? "memo" : "schedule"}">
      <span class="date-photo-img" ${cover ? `style="background-image:url('${esc(cover)}')"` : ""}>${cover ? "" : icon("heart", 28)}
        <span class="date-photo-day">${t.start_date ? esc(dayLabel(t.start_date)) : "날짜 미정"}</span></span>
      <span class="date-photo-tx"><b>${esc(t.title)}</b>${heartsRow(rv.rating)}
        <small class="muted">${note ? `${esc(note[0])} · ${esc(note[1])}` : [t.destination, t.spots ? `${t.spots}곳` : "", t.media ? `사진 ${t.media}` : ""].filter(Boolean).map(esc).join(" · ")}</small></span></a>`;
  };
  // 다가오는 데이트: 맨 위에 크게, D-n
  const next = (t) => {
    const left = diff(today, t.start_date);
    return `<a class="date-next" href="#/trip/${esc(t.id)}/schedule"><span class="date-next-d">${left === 0 ? "오늘" : `D-${left}`}</span>
      <span class="grow"><small class="muted">${esc(dayLabel(t.start_date))}${t.destination ? ` · ${esc(t.destination)}` : ""}</small><b>${esc(t.title)}</b>
      <small class="muted">${t.spots ? `갈 곳 ${t.spots}곳` : "아직 코스가 비어 있어요"}</small></span>${icon("next", 18)}</a>`;
  };
  $app.innerHTML = `<div class="page home">
    ${kindNav("dates")}
    <header class="page-head"><div class="grow"><p class="eyebrow">OUR DATES</p><h1 class="display sm">데이트 <span class="count">${dates.length}</span></h1></div>
      <button class="icon-btn" data-pick aria-label="오늘 뭐 하지? 뽑기">${icon("sparkles", 22)}</button>
      <a class="icon-btn" href="#/map" aria-label="우리 지도">${icon("map", 22)}</a></header>
    ${soon.length ? `<section class="sec"><h3 class="month-hd">다가오는 데이트</h3><div class="date-list">${soon.map(next).join("")}</div></section>` : ""}
    ${past.length ? Object.keys(byMonth).map((k) => `<section class="sec"><h3 class="month-hd">${k ? `${k.slice(0, 4)}년 ${Number(k.slice(5))}월` : "날짜 미정"} <small class="muted">${byMonth[k].length}번</small></h3>
      <div class="date-grid">${byMonth[k].map(card).join("")}</div></section>`).join("")
      : soon.length ? "" : `<div class="empty"><p class="eyebrow">FIRST DATE</p><h2>데이트 한 번 = 카드 한 장</h2><p class="muted">코스, 사진, 쓴 돈, 각자 한마디를 모아 둬요.</p></div>`}
  </div>
  <button class="fab wide" data-new-date>${icon("plus", 20)} 새 데이트</button>`;
  $("[data-new-date]").addEventListener("click", openNewDate);
  $("[data-pick]")?.addEventListener("click", openPick);
}

// ---------- 오늘 뭐 하지? 찜에서 뽑기 ----------
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
export async function openPick() {
  const s = openSheet(LOADING);
  let wish = [];
  try {
    let life = lifeId();
    if (!life) {
      life = (await rpc("life_home", { p_today: todayISO() })).life;
      store("lifeId", life);
    }
    const ld = await rpc("get_trip", { p_trip: life });
    wish = (ld?.items || []).filter((i) => isSpot(i) && !i.done);
    lifeMedia = ld?.media || [];
  } catch (e) {
    closeSheet();
    return toast(e.message);
  }
  if (!sheetIsOpen()) return;
  if (wish.length < 2) {
    s.el.innerHTML = `<p class="eyebrow">PICK</p><h2 class="sheet-title">오늘 뭐 하지?</h2>
      <p class="muted">찜한 곳이 2곳 이상 있어야 뽑을 수 있어요. 처음 화면의 '가고 싶은 곳'에 담아 두세요.</p>`;
    return;
  }
  const areas = [...new Set(wish.map((i) => (i.area || "").trim()).filter(Boolean))];
  const cats = [...new Set(wish.map((i) => i.category))];
  let area = "";
  let cat = "";
  let picked = [];
  const pool = () => wish.filter((i) => (!area || (i.area || "").trim() === area) && (!cat || i.category === cat));
  const roll = () => {
    const p = shuffle(pool());
    // 종류가 겹치지 않게 먼저 고르고, 모자라면 아무거나
    const out = [];
    for (const i of p) if (out.length < 3 && !out.some((o) => o.category === i.category)) out.push(i);
    for (const i of p) if (out.length < 3 && !out.includes(i)) out.push(i);
    picked = out;
  };
  const draw = () => {
    s.el.innerHTML = `<p class="eyebrow">PICK</p><h2 class="sheet-title">오늘 뭐 하지?</h2>
      <p class="muted">찜한 곳 ${wish.length}곳 중에서 골라 드려요.</p>
      ${areas.length > 1 ? `<div class="chip-scroll pick-chips">${["", ...areas].map((a) => `<button class="chip-btn sm ${a === area ? "on" : ""}" data-area="${esc(a)}">${a ? esc(a) : "모든 동네"}</button>`).join("")}</div>` : ""}
      ${cats.length > 1 ? `<div class="chip-scroll pick-chips">${["", ...cats].map((c) => `<button class="chip-btn sm ${c === cat ? "on" : ""}" data-cat="${c}">${c ? `${icon(CATS[c].ic, 14)} ${CATS[c].short}` : "모든 종류"}</button>`).join("")}</div>` : ""}
      ${picked.length ? `<div class="wish-pick pick-result">${picked.map((i) => {
        const img = wishThumb(i);
        const c = CATS[i.category] || {};
        return `<div class="wish-card" style="--cat:${c.color}"><span class="wish-img" ${img ? `style="background-image:url('${esc(img)}')"` : i.category === "food" || i.category === "cafe" ? "" : `data-wiki="${esc(i.name)}" data-wiki-en="${esc(i.search_query || "")}"`}>${img ? "" : icon(c.ic || "pin", 26, "fallback-ic")}</span>
          <span class="wish-tx"><small>${esc([c.short, i.area].filter(Boolean).join(" · "))}</small><b>${esc(i.name)}</b></span></div>`;
      }).join("")}</div>` : `<p class="hint center">${pool().length ? "아래 버튼을 눌러 보세요" : "조건에 맞는 곳이 없어요"}</p>`}
      <div class="sheet-cta"><div class="btn-row">
        <button class="btn ${picked.length ? "btn-line" : "btn-ink"} grow" data-roll ${pool().length ? "" : "disabled"}>${icon("sparkles", 18)} ${picked.length ? "다시 뽑기" : "뽑기"}</button>
        ${picked.length ? `<button class="btn btn-ink grow" data-go>${icon("heart", 18)} 이걸로 데이트</button>` : ""}
      </div></div>`;
    lazyWiki(s.el);
  };
  draw();
  s.el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-area],[data-cat],[data-roll],[data-go]");
    if (!b) return;
    if ("area" in b.dataset) area = b.dataset.area;
    if ("cat" in b.dataset) cat = b.dataset.cat;
    if ("roll" in b.dataset) roll();
    if ("go" in b.dataset) return makeDate();
    if (!("roll" in b.dataset)) picked = picked.filter((i) => pool().includes(i));
    draw();
  });
  async function makeDate() {
    const day = todayISO();
    const where = area || picked.map((i) => i.area).find(Boolean) || "";
    try {
      const by = await askName();
      const id = await ownerRpc("create_trip", { p_trip: { kind: "date", title: `${where || "우리"} 데이트`, destination: where, start_date: day }, p_ai: false });
      await Promise.all(picked.map((it) => rpc("upsert_item", { p_trip: id, p_item: {
        ...Object.fromEntries(COPY.filter((k) => it[k] != null && it[k] !== "").map((k) => [k, it[k]])), day_date: day }, p_by: by })));
      s.close(true);
      toast("데이트를 만들었어요 · 날짜는 '데이트 정보 고치기'에서 바꿀 수 있어요");
      location.hash = `#/trip/${id}/schedule`;
    } catch (err) {
      toast(err.message);
    }
  }
}

export function openNewDate() {
  const s = openSheet(`<p class="eyebrow">NEW DATE</p><h2 class="sheet-title">어떤 데이트예요?</h2>
    <button class="ai-date-cta" type="button" data-ai-date>${icon("sparkles", 22)}<span class="grow"><b>AI로 코스 짜기</b><small>동네·시간·분위기만 고르면 시간표까지 짜 드려요</small></span>${icon("next", 18)}</button>
    <p class="sub-label">직접 만들기</p>
    <form class="stack" data-date-new>
      <div class="field"><label>날짜</label><input class="input" type="date" name="start_date" value="${todayISO()}" required></div>
      <input class="input input-lg" name="title" maxlength="120" placeholder="예: 성수동 데이트" required aria-label="데이트 이름">
      <div class="field"><label>동네 <small class="muted">선택</small></label><input class="input" name="destination" maxlength="120" placeholder="예: 성수, 한남"></div>
      <button class="btn btn-ink btn-block" type="submit">만들기</button>
    </form>`);
  $("[data-ai-date]", s.el).addEventListener("click", () => openDateAI());
  $("[data-date-new]", s.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    f.querySelector("button").disabled = true;
    try {
      const id = await ownerRpc("create_trip", { p_trip: { kind: "date", title: f.title.value, destination: f.destination.value, start_date: f.start_date.value }, p_ai: false });
      s.close(true);
      location.hash = `#/trip/${id}/schedule`;
    } catch (err) {
      toast(err.message);
      f.querySelector("button").disabled = false;
    }
  });
}

// ---------- 일상 피드 (일상 보관함 안의 탭) ----------
const posts = () => T.data.items.filter((i) => i.category === "post")
  // 사진을 고르다 취소한 빈 글은 숨김 (방금 쓴 건 사진이 올라오는 중일 수 있어 잠깐 보여 줌)
  .filter((p) => p.note || mediaOf(p.id).length || Date.now() - new Date(p.created_at) < 20 * 60000)
  .sort((a, b) => (b.day_date || "").localeCompare(a.day_date || "") || b.created_at.localeCompare(a.created_at));

export function feedTab() {
  syncPushLabel();
  const list = posts();
  let last = "";
  return `<div class="spots-hd"><p class="eyebrow">OUR DAYS</p><h1>일상 <span class="count">${list.length}</span></h1>
      <p class="muted">사진 한 장, 한 줄이면 충분해요. 원본은 내 구글 드라이브에 저장돼요.</p></div>
    <button class="upload-bar" data-act="post-new">${icon("pen", 20)}<span><b>오늘 기록하기</b><small>사진·영상 + 한 줄 · 둘 다 볼 수 있어요</small></span></button>
    ${list.length ? list.map((p) => {
      const hd = p.day_date !== last ? `<h3 class="month-hd">${p.day_date === todayISO() ? "오늘" : esc(dayLabel(p.day_date))}</h3>` : "";
      last = p.day_date;
      return hd + postCard(p);
    }).join("") : `<div class="empty"><p class="eyebrow">FIRST POST</p><h2>첫 기록을 남겨 보세요</h2></div>`}`;
}

function postCard(p) {
  const media = mediaOf(p.id);
  const more = media.length - 4;
  return `<article class="post" id="post-${esc(p.id)}">
    <header class="post-hd">${avatar(p.created_by)}
      <span class="grow"><b>${esc(p.created_by || "")}</b><small class="muted">${esc(timeAgo(p.created_at))}</small></span>
      <button class="icon-btn" data-act="post-edit" data-id="${esc(p.id)}" aria-label="고치기">${icon("more", 20)}</button></header>
    ${media.length ? `<div class="post-grid n${Math.min(media.length, 4)}">${media.slice(0, 4).map((m, k) =>
      `<div class="post-cell">${thumbTile(m)}${k === 3 && more > 0 ? `<span class="post-more">+${more}</span>` : ""}</div>`).join("")}</div>`
      : p.note ? "" : `<p class="hint">${icon("upload", 14)} 사진이 올라가는 중이에요</p>`}
    ${p.note ? `<p class="post-text">${linkify(p.note)}</p>` : ""}
    ${reactBar(p)}
  </article>`;
}

/** 글 아래: 하트(누가 눌렀는지) · 댓글 · 댓글 달기 */
function reactBar(p) {
  const me = store("myName") || "";
  const rs = (T.data.reacts || []).filter((r) => r.item_id === p.id);
  const hearts = rs.filter((r) => r.kind === "heart");
  const mine = hearts.some((r) => r.by === me);
  const comments = rs.filter((r) => r.kind === "comment");
  return `<div class="react">
      <button class="react-heart ${mine ? "on" : ""}" data-act="post-heart" data-id="${esc(p.id)}" aria-pressed="${mine}" aria-label="하트">
        ${icon("heart", 20, mine ? "fill" : "")}${hearts.length ? `<span>${hearts.map((h) => esc(h.by)).join(" · ")}</span>` : ""}</button>
    </div>
    ${comments.length ? `<ul class="comments">${comments.map((c) => `<li>${avatar(c.by, "avatar xs")}<span class="grow"><b>${esc(c.by)}</b> ${linkify(c.body || "")}
      <small class="muted">${esc(timeAgo(c.at))}</small></span>${c.by === me ? `<button class="icon-btn sm" data-act="comment-del" data-id="${esc(c.id)}" aria-label="댓글 지우기">${icon("x", 14)}</button>` : ""}</li>`).join("")}</ul>` : ""}
    <form class="comment-form" data-comment="${esc(p.id)}"><input class="input input-sm" name="c" maxlength="500" placeholder="댓글 달기" enterkeyhint="send" autocomplete="off">
      <button class="icon-btn sm" type="submit" aria-label="보내기">${icon("next", 18)}</button></form>`;
}

/** 하트: 바로 화면에 반영, 서버는 뒤에서 */
export async function toggleHeart(id) {
  const me = await askName();
  const rs = (T.data.reacts ||= []);
  const k = rs.findIndex((r) => r.item_id === id && r.kind === "heart" && r.by === me);
  if (k >= 0) rs.splice(k, 1);
  else rs.push({ id: `local-${Date.now()}`, item_id: id, by: me, kind: "heart", at: new Date().toISOString() });
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  rpc("toggle_heart", { p_trip: T.id, p_item: id, p_by: me }).catch((e) => toast(e.message));
}

// 댓글 달기 (엔터 또는 → 버튼)
document.addEventListener("submit", async (e) => {
  const f = e.target.closest("[data-comment]");
  if (!f || !T) return;
  e.preventDefault();
  const body = f.c.value.trim();
  if (!body) return;
  const by = await askName();
  f.c.value = "";
  try {
    await rpc("add_comment", { p_trip: T.id, p_item: f.dataset.comment, p_by: by, p_body: body });
    await reload();
  } catch (err) {
    f.c.value = body;
    toast(err.message);
  }
});

export async function openPost(id) {
  const p = id ? itemById(id) : null;
  const pid = id || crypto.randomUUID();
  const by = p?.created_by || (await askName());
  const s = openSheet(`<p class="eyebrow">${id ? "EDIT" : "TODAY"}</p><h2 class="sheet-title">${id ? "기록 고치기" : "오늘 기록하기"}</h2>
    <form class="stack" data-post>
      <textarea class="input" name="note" rows="4" maxlength="2000" placeholder="오늘 어땠어요?">${esc(p?.note || "")}</textarea>
      <div class="field"><label>날짜</label><input class="input" type="date" name="day" value="${esc(p?.day_date || todayISO())}" required></div>
      <div class="btn-row">
        <button class="btn btn-ink grow" type="button" data-post-photo>${icon("camera", 18)} ${id ? "사진 더 올리기" : "사진·영상 고르기"}</button>
        <button class="btn btn-line" type="submit">${id ? "저장" : "글만 올리기"}</button>
      </div>
      ${id ? `<button class="btn btn-block btn-ghost danger" type="button" data-post-del>${icon("trash", 16)} 이 기록 삭제</button>` : ""}
    </form>`, { onClose: closed });
  const f = $("[data-post]", s.el);
  setTimeout(() => !id && f.note.focus(), 250);
  const save = () => rpc("save_post", { p_trip: T.id, p_id: pid, p_day: f.day.value, p_note: f.note.value.trim(), p_by: by });
  // 사진 고르기: 글을 먼저 저장 요청하고, 같은 손가락 동작 안에서 고르기 창을 연다 (브라우저가 막지 않게)
  $("[data-post-photo]", s.el).addEventListener("click", () => {
    const saving = save().catch((e) => toast(e.message));
    pickAndUpload({ itemId: pid, day: f.day.value });
    s.close(true);
    saving.then(() => reload());
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!f.note.value.trim() && !mediaOf(pid).length) return toast("한 줄이라도 적어 주세요");
    try {
      await save();
      s.close(true);
      toast(id ? "고쳤어요" : "올렸어요");
      await reload();
    } catch (err) {
      toast(err.message);
    }
  });
  $("[data-post-del]", s.el)?.addEventListener("click", async () => {
    if (!(await askYes("이 기록을 삭제할까요?\n사진·영상은 일상 앨범에 남아요."))) return;
    s.close(true);
    await act(() => rpc("delete_item", { p_trip: T.id, p_item: pid }), "삭제했어요");
  });
}

// ---------- 우리: D-day · 기념일 ----------
export function usTab() {
  const us = trip().summary?.us || {};
  const annivs = T.data.items.filter((i) => i.category === "anniv" && i.day_date).sort((a, b) => a.day_date.slice(5).localeCompare(b.day_date.slice(5)));
  const today = todayISO();
  const ev = upcoming(us, annivs, today, 8);
  return `<div class="spots-hd"><p class="eyebrow">US</p><h1>우리</h1>
      ${us.since ? `<p class="dday-big">${dayN(us.since, today).toLocaleString("ko-KR")}<small>일째</small></p>` : `<p class="muted">처음 사귄 날을 넣어 주세요. 그날이 1일이에요.</p>`}</div>
    <div class="us-push" data-push hidden></div>
    <section class="profiles">${["a", "b"].map((k) => {
      const name = us[k] || "";
      const me = !!name && store("myName") === name;
      return `<div class="profile ${me ? "me" : ""}">
        <button class="profile-photo" type="button" data-prof-photo="${k}" aria-label="${esc(name || "프로필")} 사진 바꾸기">
          ${avatar(name, "avatar-lg")}<span class="profile-cam">${icon("camera", 14)}</span></button>
        <input class="input profile-name" data-prof-name="${k}" maxlength="20" value="${esc(name)}" placeholder="${k === "a" ? "예: 쿼카" : "예: 모찌"}" aria-label="이름">
        <button class="chip-btn sm ${me ? "on" : ""}" type="button" data-prof-me="${k}" ${name ? "" : "disabled"}>${me ? `${icon("check", 13)} 이 폰은 나` : "이 폰은 나예요"}</button>
      </div>`;
    }).join(`<span class="profile-heart">${icon("heart", 20, "fill")}</span>`)}</section>
    <p class="hint center">'이 폰은 나예요'를 누르면 이 휴대폰에서 올리는 글·사진이 그 이름으로 올라가요.</p>
    <form class="stack acct-sec" data-us>
      <div class="field"><label>사귄 날 <small class="muted">그날이 1일</small></label><input class="input" type="date" name="since" value="${esc(us.since || "")}" required></div>
      <button class="btn btn-ink btn-block" type="submit">저장</button>
    </form>

    ${ev.length ? `<section class="sec"><h3 class="month-hd">다가오는 날</h3><ul class="list ev-list">${ev.map((e) =>
      `<li><span class="ev-d ${e.left === 0 ? "today" : ""}">${dLabel(e.left)}</span><span class="grow"><b>${esc(e.name)}</b><small class="muted">${esc(dayLabel(e.date))}${e.date.slice(0, 4) !== today.slice(0, 4) ? ` · ${e.date.slice(0, 4)}` : ""}</small></span></li>`).join("")}</ul>
      <p class="hint">${icon("bell", 14)} 알림을 켜 둔 휴대폰에는 전날 밤 9시에 알려 드려요.</p></section>` : ""}

    <section class="sec"><h3 class="month-hd">생일 · 기념일 <small class="muted">해마다 같은 날</small></h3>
      <ul class="list">${annivs.map((a) => `<li><button class="grow plain-row" data-act="anniv-edit" data-id="${esc(a.id)}"><b>${esc(a.name)}</b><small class="muted">${esc(md(a.day_date))} · 눌러서 고치기</small></button>
        <button class="chip-btn sm" data-act="anniv-del" data-id="${esc(a.id)}">빼기</button></li>`).join("") || `<li class="muted">아직 없어요</li>`}</ul>
      <form class="row-form" data-anniv-add>
        <input class="input" name="name" maxlength="40" placeholder="예: 모찌 생일" required>
        <input class="input" type="date" name="day" required aria-label="날짜">
        <button class="btn btn-ink" type="submit">추가</button></form>
    </section>`;
}

export function bindUs(root) {
  $("[data-us]", root)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    await act(() => rpc("set_us", { p_trip: T.id, p_us: { since: f.since.value } }), "저장했어요");
    store("hubCache", null);
  });
  rememberUs(trip().summary?.us);
  // 이름: 칸에서 나오면 저장 (이 폰이 그 사람이면 이 폰의 이름도 같이)
  root.querySelectorAll("[data-prof-name]").forEach((el) => el.addEventListener("change", async () => {
    const k = el.dataset.profName;
    const old = (trip().summary?.us || {})[k];
    const name = el.value.trim();
    if (!name || name === old) return;
    if (store("myName") === old) store("myName", name);
    await act(() => rpc("set_us", { p_trip: T.id, p_us: { [k]: name } }), "이름을 바꿨어요");
    store("hubCache", null);
  }));
  root.querySelectorAll("[data-prof-me]").forEach((b) => b.addEventListener("click", () => {
    const name = (trip().summary?.us || {})[b.dataset.profMe];
    if (!name) return toast("이름을 먼저 넣어 주세요");
    store("myName", name);
    syncPushLabel(true);
    toast(`이 휴대폰은 ${name}(으)로 올려요`);
    reload();
  }));
  // 프로필 사진: 고르면 바로 드라이브(희희락락/일상)에 올리고 저장
  root.querySelectorAll("[data-prof-photo]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.profPhoto;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const { path } = await uploadFile(T.id, f, (p) => toast(`사진 올리는 중 ${Math.round(p * 100)}%`));
        await rpc("set_us", { p_trip: T.id, p_us: { [`${k}_photo`]: path } });
        toast("프로필 사진을 바꿨어요");
        store("hubCache", null);
        await reload();
        rememberUs(trip().summary?.us);
      } catch (err) {
        toast(err.message);
      }
    });
    input.click();
  }));
  $("[data-anniv-add]", root)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    await act(() => rpc("upsert_item", { p_trip: T.id, p_item: { category: "anniv", name: f.name.value, day_date: f.day.value } }), "추가했어요");
  });
}

// ---------- 찜 → 데이트·여행에 담기 ----------
const COPY = ["category", "name", "area", "note", "price", "reservation_needed", "search_query", "place", "links"];

export async function openCopyTo(id) {
  const it = itemById(id);
  if (!it || !isSpot(it)) return;
  openSheet(LOADING);
  let list = [];
  try {
    list = await ownerRpc("list_trips");
  } catch (e) {
    closeSheet();
    return toast(e.message);
  }
  if (!sheetIsOpen()) return; // 기다리는 동안 닫음
  const today = todayISO();
  const soon = list.filter((t) => t.id !== T.id && (!t.start_date || (t.end_date || t.start_date) >= today))
    .sort((a, b) => (a.start_date || "9").localeCompare(b.start_date || "9"));
  const s = openSheet(`<p class="eyebrow">ADD TO</p><h2 class="sheet-title">'${esc(it.name)}' 어디에 담을까요?</h2>
    <p class="muted">${esc(CATS[it.category]?.label || "")} · 다가오는 데이트·여행이에요. 담으면 그곳의 '갈 곳'에 들어가요.</p>
    <div class="menu-list">
      <button data-copy-new>${icon("plus", 20)}<span>새 데이트 만들고 담기</span></button>
      ${soon.map((t) => `<button data-copy="${esc(t.id)}">${icon(t.kind === "date" ? "heart" : "plane", 20)}<span>${esc(t.title)}<small>${t.start_date ? esc(dayLabel(t.start_date)) : "날짜 미정"}</small></span></button>`).join("")}
    </div>`, { onClose: closed });
  const copy = async (target) => {
    const p = Object.fromEntries(COPY.filter((k) => it[k] != null && it[k] !== "").map((k) => [k, it[k]]));
    await rpc("upsert_item", { p_trip: target, p_item: p, p_by: await askName() });
  };
  s.el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    try {
      await copy(b.dataset.copy);
      s.close();
      toast("담았어요");
    } catch (err) {
      toast(err.message);
    }
  });
  $("[data-copy-new]", s.el).addEventListener("click", async () => {
    try {
      const nid = await ownerRpc("create_trip", { p_trip: { kind: "date", title: `${it.area || it.name} 데이트`, destination: it.area || "", start_date: today }, p_ai: false });
      await copy(nid);
      s.close(true);
      location.hash = `#/trip/${nid}/spots`;
    } catch (err) {
      toast(err.message);
    }
  });
}

// ---------- 데이트·여행 '갈 곳' ← 찜에서 불러오기 ----------
let lifeMedia = [];
/** 찜 카드 사진: 고른 대표 사진 > 직접 올린 사진 > 모아 온 사진 */
function wishThumb(i) {
  const own = lifeMedia.filter((m) => m.item_id === i.id && m.kind === "photo").map((m) => m.path);
  const ext = (i.photos || []).map((p) => p.path);
  const p = (i.thumb_path && [...own, ...ext].includes(i.thumb_path) && i.thumb_path) || own[0] || ext[0];
  return p ? fileUrl(p) : "";
}
export async function openWishImport() {
  const here = T.id;
  let life = lifeId();
  let wish = [];
  openSheet(LOADING);
  try {
    if (!life) {
      life = (await rpc("life_home", { p_today: todayISO() })).life;
      store("lifeId", life);
    }
    const ld = await rpc("get_trip", { p_trip: life });
    wish = (ld?.items || []).filter(isSpot);
    lifeMedia = ld?.media || [];
  } catch (e) {
    closeSheet();
    return toast(e.message);
  }
  if (!sheetIsOpen()) return;
  const have = new Set(T.data.items.filter(isSpot).map((i) => i.name.trim()));
  const list = wish.sort((a, b) => Number(a.done) - Number(b.done) || (b.created_at || "").localeCompare(a.created_at || ""));
  const s = openSheet(`<p class="eyebrow">FROM WISHLIST</p><h2 class="sheet-title">찜한 곳에서 불러오기</h2>
    ${list.length ? `<p class="muted">고른 곳을 이 ${T.data.trip.kind === "date" ? "데이트" : "여행"}의 '갈 곳'에 담아요. 찜 목록에도 그대로 남아요.</p>
      <div class="wish-pick">${list.map((i) => {
        const dup = have.has(i.name.trim());
        const img = wishThumb(i);
        const cat = CATS[i.category] || {};
        return `<label class="wish-card ${dup ? "dup" : ""}" style="--cat:${cat.color || "var(--ink-3)"}">
          <input type="checkbox" value="${esc(i.id)}" ${dup ? "disabled" : ""}>
          <span class="wish-img" ${img ? `style="background-image:url('${esc(img)}')"` : i.category === "food" || i.category === "cafe" ? "" : `data-wiki="${esc(i.name)}" data-wiki-en="${esc(i.search_query || "")}"`}>
            ${img ? "" : icon(cat.ic || "pin", 26, "fallback-ic")}
            <span class="wish-check">${icon("check", 16)}</span>${dup ? `<span class="wish-dup">이미 담김</span>` : ""}</span>
          <span class="wish-tx"><small>${esc([cat.short, i.area].filter(Boolean).join(" · "))}</small><b>${esc(i.name)}</b></span>
        </label>`;
      }).join("")}</div>
      <div class="sheet-cta"><button class="btn btn-ink btn-block" data-wish-go disabled>담기</button></div>`
      : `<p class="muted">아직 찜한 곳이 없어요. 처음 화면의 '가고 싶은 곳'에서 담아 두면 여기서 불러올 수 있어요.</p>`}`, { onClose: closed });
  lazyWiki(s.el);
  const go = $("[data-wish-go]", s.el);
  if (!go) return;
  const picked = () => [...s.el.querySelectorAll(".wish-pick input:checked")].map((x) => x.value);
  s.el.addEventListener("change", () => {
    const n = picked().length;
    go.disabled = !n;
    go.textContent = n ? `${n}곳 담기` : "담기";
  });
  go.addEventListener("click", async () => {
    go.disabled = true;
    const by = await askName();
    let ok = 0;
    await Promise.all(picked().map(async (id) => { // 한꺼번에 담기
      const it = wish.find((w) => w.id === id);
      const p = Object.fromEntries(COPY.filter((k) => it[k] != null && it[k] !== "").map((k) => [k, it[k]]));
      try {
        await rpc("upsert_item", { p_trip: here, p_item: p, p_by: by });
        ok++;
      } catch (e) {
        toast(`${it.name}: ${e.message}`);
      }
    }));
    s.close(true);
    if (ok) toast(`${ok}곳을 담았어요`);
    if (T?.id === here) await reload();
  });
}

/** 기념일 고치기 */
export function openAnniv(id) {
  const a = itemById(id);
  if (!a) return;
  const s = openSheet(`<p class="eyebrow">ANNIVERSARY</p><h2 class="sheet-title">기념일 고치기</h2>
    <form class="stack" data-anniv-edit>
      <input class="input input-lg" name="name" maxlength="40" value="${esc(a.name)}" required aria-label="이름">
      <div class="field"><label>날짜 <small class="muted">해마다 같은 날</small></label><input class="input" type="date" name="day" value="${esc(a.day_date || "")}" required></div>
      <button class="btn btn-ink btn-block" type="submit">저장</button>
      <button class="btn btn-block btn-ghost danger" type="button" data-act="anniv-del" data-id="${esc(id)}">${icon("trash", 16)} 삭제</button>
    </form>`, { onClose: closed });
  $("[data-anniv-edit]", s.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    s.close(true);
    await act(() => rpc("upsert_item", { p_trip: T.id, p_item: { id, name: e.target.name.value, day_date: e.target.day.value } }), "고쳤어요");
  });
}
