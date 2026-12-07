/* 시작점: 주소(#/...)에 따라 화면 고르기 + 내 여행 목록·새 여행·로그인 */
import { CFG, fileUrl, flushOutbox, ownerKey, ownerRpc, rpc } from "./api.js?v=2612080712";
import { isOffline, onNetChange, pendingCount, setOffline } from "./offline.js?v=2612080712";
import { icon } from "./icons.js?v=2612080712";
import { homeTab, listHash, openTrip, stop } from "./trip.js?v=2612080712";
import { moneyPage } from "./money.js?v=2612080712";
import { gamePage } from "./game.js?v=2612080712";
import { searchPage } from "./search.js?v=2612080712";
import { recapPage } from "./recap.js?v=2612080712";
import { ourMap, stopMap } from "./map.js?v=2612080712";
import { datesPage, hub, kindNav, openLife } from "./life.js?v=2612080712";
import { askYes, closeSheet, isInstalled, openInstallGuide, sheetIsOpen } from "./ui.js?v=2612080712";
import { $, $$, bindProfile, dateRange, esc, phase, profileFields, readProfile, store, toast } from "./util.js?v=2612080712";
import { lazyWiki } from "./wiki.js?v=2612080712";
import { refresh, sessionEmail, signedIn, signIn, signOut, takeRedirect } from "./auth.js?v=2612080712";
import { connectDrive, driveStatus, shareTokenWithSW } from "./drive.js?v=2612080712";

const $app = document.getElementById("app");

// ---------- 로그인 상태 ----------
// acct: 서버가 확인한 내 계정 {email, member, role} (허락된 두 사람인지)
let acct = (() => {
  try {
    return JSON.parse(localStorage.getItem("acct") || "null");
  } catch {
    return null;
  }
})();
const canManage = () => !!ownerKey() || !!acct?.member;
async function loadAccount() {
  if (!signedIn()) {
    acct = null;
    return null;
  }
  await refresh();
  try {
    acct = await rpc("my_account");
    store("acct", JSON.stringify(acct));
  } catch {}
  return acct;
}

async function route() {
  if (takeRedirect()) await loadAccount(); // 구글 로그인에서 막 돌아옴
  stop();
  stopMap();
  window.scrollTo(0, 0);
  document.title = "희희락락";
  if (!CFG.url || !CFG.key) return notConfigured();
  const parts = (location.hash.slice(1).split("?")[0] || "/").split("/").filter(Boolean); // ["trip", id, tab, sub]
  if (parts[0] === "trip" && /^[0-9a-f-]{36}$/i.test(parts[1] || "")) {
    if (canManage()) await Promise.race([shareTokenWithSW(), new Promise((r) => setTimeout(r, 2500))]); // 드라이브 사진 보기용
    return openTrip(parts[1], parts[2], parts[3] || "");
  }
  if (parts[0] === "login") return login();
  if (parts[0] === "share") return shareInbox();
  if (parts[0] === "new") return canManage() ? newTrip() : (location.hash = "#/login");
  if (!canManage()) return landing();
  if (parts[0] === "trips") return myTrips();
  if (parts[0] === "dates") return myDates();
  if (parts[0] === "map") return ourMap();
  if (parts[0] === "recap") return recapPage(parts[1]);
  if (parts[0] === "money") return moneyPage();
  if (parts[0] === "game") return gamePage(parts[1]);
  if (parts[0] === "search") return searchPage();
  if (parts[0] === "life") return openLife(parts[1] || "feed");
  return hub(); // 처음 화면: 여행 · 데이트 · 일상 고르기
}
window.addEventListener("hashchange", route);

/** 안드로이드 앱의 뒤로가기 버튼: 처리했으면 true (false면 앱을 내림) */
window.__appBack = () => {
  const ask = document.querySelector(".ask-wrap [data-a='0']");
  if (ask) {
    ask.click();
    return true;
  }
  const viewerClose = document.querySelector("[data-v=close]");
  if (viewerClose) {
    viewerClose.click();
    return true;
  }
  if (sheetIsOpen()) {
    closeSheet();
    return true;
  }
  const parts = (location.hash.slice(1).split("?")[0] || "/").split("/").filter(Boolean);
  if (parts[0] === "trip" && parts[2] && parts[2] !== homeTab()) {
    location.hash = `#/trip/${parts[1]}/${homeTab()}`;
    return true;
  }
  if (parts[0] === "trip") {
    location.hash = listHash();
    return true;
  }
  if (parts.length) {
    location.hash = "#/";
    return true;
  }
  return false;
};

/** 안드로이드 공유로 들어온 파일·글: 어느 여행에 넣을지 고르기 */
async function shareInbox() {
  let meta = null;
  try {
    meta = await (await (await caches.open("share-inbox")).match("./__share/meta"))?.json();
  } catch {}
  let trips = [];
  try {
    trips = canManage() ? await ownerRpc("list_trips") : JSON.parse(store("recentTrips") || "[]");
  } catch {
    trips = JSON.parse(store("recentTrips") || "[]");
  }
  const n = meta?.files?.length || 0;
  $app.innerHTML = `<div class="page">
    <header class="page-head"><a class="icon-btn" href="#/" aria-label="뒤로">${icon("back", 24)}</a></header>
    <p class="eyebrow">${icon("ticket", 14)} SHARED</p><h1 class="display sm">어느 여행에 넣을까요?</h1>
    <p class="muted">${meta ? `${n ? `파일 ${n}개` : ""}${n && meta.text ? " · " : ""}${meta.text ? "글" : ""}을 받았어요. 고른 여행의 예약·바우처로 읽어서 넣어요.` : "공유받은 내용이 없어요."}</p>
    ${meta ? `<div class="trip-list" style="margin-top:16px">${trips.map((t) => `<button class="btn btn-line btn-block" data-share-trip="${esc(t.id)}">${esc(t.title)}</button>`).join("")
      || `<p class="hint">여행을 한 번 열어 두면 여기에 나와요.</p>`}</div>` : ""}
  </div>`;
  $app.querySelectorAll("[data-share-trip]").forEach((b) => b.addEventListener("click", () => {
    store("pendingShare", b.dataset.shareTrip);
    location.hash = `#/trip/${b.dataset.shareTrip}/schedule`;
  }));
}

// ---------- 오프라인 표시 ----------
const netBar = document.createElement("div");
netBar.className = "net-bar";
netBar.setAttribute("role", "status");
document.body.appendChild(netBar);
function drawNet() {
  const n = pendingCount();
  const off = isOffline() || navigator.onLine === false;
  netBar.innerHTML = off
    ? `${icon("alert", 15)} 오프라인 · 저장본 보는 중${n ? ` · ${n}건 대기` : ""}`
    : n ? `<span class="mini-spin"></span> ${n}건 올리는 중` : "";
  netBar.title = off ? "연결이 없어 마지막으로 저장된 내용을 보여 주고 있어요. 바꾼 내용은 연결되면 자동으로 올라가요." : "";
  netBar.classList.toggle("on", off || n > 0);
  document.body.classList.toggle("is-offline", off);
}
onNetChange(drawNet);
window.addEventListener("offline", () => setOffline(true));
window.addEventListener("online", () => setTimeout(drawNet, 50));
drawNet();
if (pendingCount() && navigator.onLine !== false) flushOutbox().catch(() => {});

function notConfigured() {
  $app.innerHTML = `<div class="page"><div class="empty"><p class="eyebrow">SETUP</p><h2>연결 설정이 필요해요</h2>
    <p class="muted">소유자 PC에서 '연결 설정.bat'을 실행하면 docs/config.js가 채워져요.</p></div></div>`;
}

function landing() {
  let recent = [];
  try {
    recent = JSON.parse(store("recentTrips") || "[]");
  } catch {}
  $app.innerHTML = `<div class="page landing">
    <p class="eyebrow">OUR STORY</p>
    <h1 class="display">우리 둘의<br>희희락락</h1>
    <p class="muted">함께 쓰는 구글 계정으로 로그인해 주세요.</p>
    ${window.Capacitor?.isNativePlatform?.() ? `<a class="btn btn-ink btn-block" href="#/login" style="margin-top:20px">${icon("key", 18)} 소유자 키로 로그인</a>
      <p class="hint">앱에서는 소유자 키로 로그인해요 (PC의 '소유자 키 복사.bat'으로 복사)</p>`
      : `<button class="btn btn-ink btn-block google-btn" data-google-login style="margin-top:20px">${icon("user", 18)} Google로 로그인</button>`}
    ${loginError()}
    ${recent.length ? `<section class="sec">${secHead("최근 본 여행", "RECENT")}<ul class="list">${recent.map((r) =>
      `<li><a href="#/trip/${esc(r.id)}"><span class="grow">${esc(r.title)}</span>${icon("next", 18)}</a></li>`).join("")}</ul></section>` : ""}
    <p class="center"><a class="link" href="#/login">${icon("key", 16)} 소유자 키로 로그인</a></p></div>`;
}

function loginError() {
  let m = "";
  try {
    m = sessionStorage.getItem("loginError") || "";
    sessionStorage.removeItem("loginError");
  } catch {}
  if (acct && !acct.member && signedIn()) m = `${acct.email}은(는) 아직 허락되지 않은 계정이에요. 소유자에게 추가해 달라고 해 주세요.`;
  return m ? `<p class="hint warn-text" style="margin-top:12px">${icon("alert", 14)} ${esc(m)}</p>` : "";
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-google-login]")) return;
  if (window.Capacitor?.isNativePlatform?.()) return toast("앱에서는 계정 화면의 '소유자 키로 로그인'을 써 주세요");
  signIn(location.hash.includes("login") ? "#/" : location.hash);
});

document.addEventListener("click", (e) => e.target.closest("[data-install-guide]") && openInstallGuide());
// 내 여행 목록 → 썸네일 버튼: 여행을 열면서 바로 표지 고르기 창을 띄운다
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-cover-trip]");
  if (!b) return;
  store("openCover", b.dataset.coverTrip);
  location.hash = `#/trip/${b.dataset.coverTrip}/overview`;
});

const secHead = (title, eyebrow) => `<header class="sec-head"><div><p class="eyebrow">${eyebrow}</p><h2>${title}</h2></div></header>`;

/** 계정 화면: 구글 로그인 · 함께 쓰는 사람 · 구글 드라이브 연결 · (예전 방식) 소유자 키 */
async function login() {
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  const driveMsg = { ok: "구글 드라이브를 연결했어요", fail: "드라이브 연결에 실패했어요. 다시 시도해 주세요", cancel: "드라이브 연결을 취소했어요" }[q.get("drive")];
  if (driveMsg) toast(driveMsg);
  if (signedIn()) await loadAccount();
  const me = signedIn() ? acct : null;
  const owner = me?.role === "owner" || !!ownerKey();
  let members = [];
  let drive = { connected: false };
  if (me?.member) {
    try {
      members = await rpc("list_members");
    } catch {}
  }
  if (canManage()) drive = await driveStatus();

  $app.innerHTML = `<div class="page">
    <header class="page-head"><a class="icon-btn" href="#/" aria-label="뒤로">${icon("back", 24)}</a></header>
    <p class="eyebrow">ACCOUNT</p><h1 class="display sm">계정</h1>

    <section class="sec acct-sec"><h3>구글 계정</h3>
      ${me ? `<p><b>${esc(me.email || sessionEmail())}</b><br><small class="muted">${me.member ? (me.role === "owner" ? "소유자 · 모든 기능" : "함께 쓰는 사람 · 모든 기능") : "아직 허락되지 않은 계정이에요. 소유자에게 추가해 달라고 해 주세요."}</small></p>
        <button class="btn btn-line btn-block" data-signout>이 기기에서 로그아웃</button>`
      : window.Capacitor?.isNativePlatform?.() ? `<p class="muted">앱에서는 구글 로그인이 막혀 있어요. 아래에 <b>소유자 키</b>를 붙여 넣어 주세요.</p>`
      : `<p class="muted">함께 쓰는 두 사람만 여행을 보고 고칠 수 있어요.</p>
        <button class="btn btn-ink btn-block" data-google-login>${icon("user", 18)} Google로 로그인</button>`}
    </section>

    ${me?.member ? `<section class="sec acct-sec"><h3>함께 쓰는 사람</h3>
      <ul class="list">${members.map((m) => `<li><span class="grow">${esc(m.email)} <small class="muted">${m.role === "owner" ? "소유자" : ""}</small></span>
        ${owner && m.role !== "owner" ? `<button class="chip-btn sm" data-member-off="${esc(m.email)}">빼기</button>` : ""}</li>`).join("")}</ul>
      ${owner ? `<form class="row-form" data-member-add><input class="input" name="email" type="email" placeholder="연인의 구글 이메일" required>
        <button class="btn btn-ink" type="submit">추가</button></form>
        <p class="hint">추가한 사람이 그 구글 계정으로 로그인하면 나와 똑같이 쓸 수 있어요.</p>` : ""}
    </section>` : ""}

    ${canManage() ? `<section class="sec acct-sec"><h3>사진·영상 저장소</h3>
      <p>${drive.connected ? `${icon("check", 16)} 구글 드라이브 연결됨 <small class="muted">${esc(drive.account || "")} · '희희락락' 폴더</small>`
        : `${icon("alert", 16)} 구글 드라이브가 아직 연결되지 않았어요 <small class="muted">사진·영상을 올리려면 연결이 필요해요</small>`}</p>
      ${owner && signedIn() ? `<button class="btn ${drive.connected ? "btn-line" : "btn-ink"} btn-block" data-drive-connect>${drive.connected ? "다시 연결" : "내 구글 드라이브 연결"}</button>
        <p class="hint">이 앱이 만든 파일만 볼 수 있는 권한(drive.file)만 받아요. 드라이브의 다른 파일에는 접근하지 않아요.</p>` : ""}
    </section>` : ""}

    ${window.Capacitor?.isNativePlatform?.() ? `<p class="hint" data-diag>앱 진단 중…</p>` : ""}
    <details class="sec acct-sec" ${window.Capacitor?.isNativePlatform?.() && !ownerKey() ? "open" : ""}><summary>소유자 키로 로그인${window.Capacitor?.isNativePlatform?.() ? "" : " (예전 방식)"}</summary>
      <form class="stack" data-login style="margin-top:12px">
        <input class="input" name="key" autocomplete="off" placeholder="소유자 키 붙여넣기" required>
        <button class="btn btn-line btn-block" type="submit">로그인</button>
        ${ownerKey() ? `<button class="btn btn-block btn-ghost" type="button" data-logout>소유자 키 지우기</button>` : ""}
      </form></details>
  </div>`;

  const diag = $("[data-diag]");
  if (diag) {
    (async () => {
      let tok = "없음";
      try {
        const j = await (await (await caches.open("drive-token")).match("./__drive_token"))?.json();
        if (j?.token) tok = `있음(${Math.round((j.exp - Date.now()) / 60000)}분)`;
      } catch {}
      let img = "?";
      try {
        const d = await rpc("list_trips", { p_owner_key: ownerKey() });
        const p = d.find((t) => String(t.cover_path || "").startsWith("gd:"))?.cover_path;
        if (p) img = String((await fetch(fileUrl(p))).status);
      } catch (e) {
        img = `오류 ${e.message}`;
      }
      diag.textContent = `앱 진단 · 서비스워커 ${navigator.serviceWorker?.controller ? "켜짐" : "꺼짐"} · 드라이브 토큰 ${tok} · 사진 응답 ${img}`;
    })();
  }
  $("[data-signout]")?.addEventListener("click", () => {
    signOut();
    acct = null;
    location.hash = "#/";
  });
  $("[data-drive-connect]")?.addEventListener("click", () => connectDrive().catch((e) => toast(e.message)));
  $("[data-member-add]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await rpc("set_member", { p_email: e.target.email.value, p_active: true });
      toast("추가했어요");
      login();
    } catch (err) {
      toast(err.message);
    }
  });
  $$("[data-member-off]").forEach((b) => b.addEventListener("click", async () => {
    if (!(await askYes(`${b.dataset.memberOff}을(를) 함께 쓰는 사람에서 뺄까요?`, { ok: "빼기" }))) return;
    try {
      await rpc("set_member", { p_email: b.dataset.memberOff, p_active: false });
      login();
    } catch (err) {
      toast(err.message);
    }
  }));
  $("[data-logout]")?.addEventListener("click", () => {
    store("ownerKey", null);
    location.hash = "#/";
  });
  $("[data-login]").addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = e.target.key.value.trim().replace(/\s+/g, ""); // 붙여 넣을 때 섞인 빈칸·줄바꿈 제거
    const before = ownerKey();
    try {
      store("ownerKey", key); // 잠금(_gate)이 요청 머리글의 소유자 키로 확인하므로 먼저 넣고 확인
      await rpc("list_trips", { p_owner_key: key });
      toast("로그인했어요");
      location.hash = "#/";
    } catch (err) {
      store("ownerKey", before || null); // 틀린 키면 되돌림
      toast(/로그인이 필요|소유자 키/.test(err.message) ? "소유자 키가 맞지 않아요. 다시 복사해 붙여 넣어 주세요" : err.message);
    }
  });
}

async function myDates() {
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  try {
    datesPage(await ownerRpc("list_trips"));
  } catch (e) {
    $app.innerHTML = `<div class="page"><div class="empty"><p>${esc(e.message)}</p><a class="btn btn-ink" href="#/login">로그인</a></div></div>`;
  }
}

async function myTrips() {
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  let trips;
  try {
    trips = (await ownerRpc("list_trips")).filter((t) => (t.kind || "trip") === "trip");
  } catch (e) {
    $app.innerHTML = `<div class="page"><div class="empty"><p>${esc(e.message)}</p><a class="btn btn-ink" href="#/login">소유자 키 다시 넣기</a></div></div>`;
    return;
  }
  const groups = { during: [], before: [], none: [], after: [] };
  trips.forEach((t) => groups[phase(t).kind].push(t));
  groups.before.sort((a, b) => (a.start_date || "").localeCompare(b.start_date || ""));

  const card = (t, big = false) => {
    const ph = phase(t);
    const cover = t.cover_path ? fileUrl(t.cover_path) : "";
    return `<div class="trip-wrap"><a class="trip ${big ? "trip-big" : ""}" href="#/trip/${esc(t.id)}">
      <span class="trip-img ${cover ? "has-img" : ""}" ${cover ? `style="background-image:url('${esc(cover)}')"`
        : `data-wiki="${esc(t.destination || t.title)}" data-wiki-en="${esc(t.destination_en || "")}"
           data-commons="${esc(t.destination_en || (t.destination || t.title || "").split(/[·,/]/)[0].trim())}"`}>
        <span class="status">${esc(ph.en)}</span>
        ${["queued", "generating"].includes(t.status) ? `<span class="ai-chip">${icon("sparkles", 13)} AI</span>` : ""}
      </span>
      <span class="trip-text"><small class="eyebrow">${esc((t.destination_en || t.destination || "").toUpperCase())}</small>
        <b>${esc(t.title)}</b>
        <small class="muted">${esc(dateRange(t))} · 스팟 ${t.spots} · 방문 ${t.visited} · 사진 ${t.media}</small></span></a>
      <button class="cover-edit trip-cover-btn" data-cover-trip="${esc(t.id)}" aria-label="${esc(t.title)} 썸네일 바꾸기">${icon("camera", 15)} 썸네일</button></div>`;
  };
  const featured = groups.during[0] || groups.before[0];
  const rest = trips.filter((t) => t !== featured);
  $app.innerHTML = `<div class="page home">
    ${kindNav("trips")}
    <header class="page-head"><div class="grow"><p class="eyebrow">MY TRIPS</p><h1 class="display sm">내 여행</h1></div></header>
    ${trips.length ? `${featured ? card(featured, true) : ""}
      ${rest.length ? `<section class="sec">${secHead("모든 여행", "ARCHIVE")}<div class="trip-list">${rest.map((t) => card(t)).join("")}</div></section>` : ""}`
      : `<div class="empty"><p class="eyebrow">FIRST TRIP</p><h2>첫 여행을 만들어 보세요</h2><p class="muted">AI 추천으로 채우거나 직접 하나씩 담을 수 있어요.</p></div>`}
  </div>
  <a class="fab wide" href="#/new">${icon("plus", 20)} 새 여행</a>`;
  lazyWiki($app);
}

// ---------- 새 여행 ----------
const STYLES = ["사진·감성", "맛집", "카페", "쇼핑", "자연", "역사·문화", "액티비티", "야경", "여유롭게", "알차게"];

function newTrip() {
  $app.innerHTML = `<div class="page">
    <header class="page-head"><a class="icon-btn" href="#/trips" aria-label="뒤로">${icon("back", 24)}</a></header>
    <p class="eyebrow">NEW TRIP</p><h1 class="display sm">어디로 떠나요?</h1>
    <form class="stack-lg" data-new style="margin-top:20px">
      <input class="input input-xl" name="destination" required maxlength="120" placeholder="목적지 (예: 일본 오사카)">
      <div class="grid2">
        <div class="field"><label>출발</label><input class="input" type="date" name="start_date" required></div>
        <div class="field"><label>도착</label><input class="input" type="date" name="end_date" required></div>
      </div>
      <div class="field"><label>여행 이름</label><input class="input" name="title" required maxlength="120" placeholder="예: 벚꽃 보러 가는 오사카"></div>
      <div class="field"><label>누구와</label><input class="input" name="companions" maxlength="200" placeholder="예: 친구 1명, 커플, 가족 4명"></div>
      ${profileFields()}

      <div class="choice">
        <label><input type="radio" name="mode" value="ai" checked><span>${icon("sparkles", 22)}<b>AI가 채워 주기</b>
          <small>스팟·일정·준비물·예산·추천 영상까지. 이후 마음대로 고칠 수 있어요.</small></span></label>
        <label><input type="radio" name="mode" value="manual"><span>${icon("pen", 22)}<b>직접 채우기</b>
          <small>빈 여행에서 하나씩. 나중에 AI 추천도 받을 수 있어요.</small></span></label>
      </div>
      <div class="stack" data-ai-opts>
        <div class="field"><label>여행 스타일</label><div class="chips">${STYLES.map((s) =>
          `<label class="chip-check"><input type="checkbox" name="styles" value="${s}"><span>${s}</span></label>`).join("")}</div></div>
        <div class="field"><label>꼭 하고 싶은 것</label><textarea class="input" name="must_do" rows="2" placeholder="예: 교토 벚꽃 명소, 유니버설 스튜디오"></textarea></div>
        <div class="grid2">
          <div class="field"><label>최신 정보 검색</label><select class="input" name="max_searches">
            <option value="0">끄기 · 1~3분</option><option value="6">가볍게 · 5분</option>
            <option value="15" selected>보통 · 10분</option><option value="25">꼼꼼히 · 15분+</option></select></div>
          <div class="field"><label>AI 모델</label><select class="input" name="model">
            <option value="">기본</option><option value="sonnet">Sonnet · 절약</option><option value="opus">Opus · 꼼꼼</option></select></div>
        </div>
      </div>

      <details class="fold">
        <summary class="fold-sum">예산 · 확정 예약 <small class="muted">선택</small> ${icon("next", 16)}</summary>
        <div class="stack" style="margin-top:12px">
          <div class="field"><label>총예산 (원, 전체 인원)</label><input class="input" type="number" inputmode="numeric" name="total" min="0" step="10000"></div>
          <div class="grid2">
            <div class="field"><label>현지 통화</label><input class="input" name="currency" maxlength="10" placeholder="JPY"></div>
            <div class="field"><label>1 현지통화 = ?원</label><input class="input" type="number" inputmode="decimal" name="rate" min="0" step="any" placeholder="9.1"></div>
          </div>
          <div class="field"><label>확정 예약 원문</label><textarea class="input mono" name="bookings" rows="3"
            placeholder="KE723 04/02 09:00 ICN→KIX&#10;난바 OO호텔 3박"></textarea>
            <span class="hint">원문 그대로 저장되고 AI가 바꾸지 않아요.</span></div>
        </div>
      </details>

      <p class="hint">AI를 고르면 입력한 내용이 Claude(Anthropic)로 전송되고 소유자의 Claude 구독 사용량이 차감돼요. 소유자 PC의 작업기가 켜져 있을 때 만들어져요.</p>
      <button class="btn btn-ink btn-block btn-lg sticky-cta" type="submit" data-submit>${icon("sparkles", 18)} AI 추천 받기</button>
    </form></div>`;

  const form = $("[data-new]");
  bindProfile(form);
  const sync = () => {
    const ai = form.mode.value === "ai";
    $("[data-ai-opts]").hidden = !ai;
    $("[data-submit]").innerHTML = ai ? `${icon("sparkles", 18)} AI 추천 받기` : "여행 만들기";
  };
  form.addEventListener("change", (e) => {
    if (e.target.name === "mode") sync();
    if (e.target.name === "start_date" && (!form.end_date.value || form.end_date.value < form.start_date.value)) form.end_date.value = form.start_date.value;
  });
  form.destination.addEventListener("input", () => {
    if (!form.title.dataset.touched) form.title.value = form.destination.value ? `${form.destination.value} 여행` : "";
  });
  form.title.addEventListener("input", () => (form.title.dataset.touched = "1"));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = form;
    if (f.end_date.value < f.start_date.value) return toast("도착일이 출발일보다 빨라요");
    const ai = f.mode.value === "ai";
    const searches = Number(f.max_searches.value);
    const style = $$("input[name=styles]:checked", f).map((x) => x.value).join(", ");
    const payload = {
      title: f.title.value, destination: f.destination.value, start_date: f.start_date.value, end_date: f.end_date.value,
      companions: f.companions.value, bookings: f.bookings.value.trim(),
      budget: { total: f.total.value || null, currency: f.currency.value || null, rate: f.rate.value || null },
      input: { ...readProfile(f), ...(ai ? { style, must_do: f.must_do.value, web_search: searches > 0, max_searches: searches || 6, model: f.model.value } : {}) },
    };
    const btn = $("[data-submit]");
    btn.disabled = true;
    try {
      const id = await ownerRpc("create_trip", { p_trip: payload, p_ai: ai });
      location.hash = `#/trip/${id}`;
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
    }
  });
}

// 모든 정의가 끝난 뒤 시작
route();
