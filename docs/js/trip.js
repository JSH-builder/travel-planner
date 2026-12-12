/* 여행 화면 핵심: 진입·새로고침·전체 틀·클릭 처리 (화면별 내용은 trip-*.js) */
import { deleteFiles, fileUrl, flushOutbox, ownerKey, ownerRpc, rpc, signDocs, uploadFile } from "./api.js?v=2612130030";
import { onUploaded } from "./upload-queue.js?v=2612130030";
onUploaded(() => T && reload().catch(() => {}));
window.addEventListener("bg-uploaded", () => T && reload().catch(() => {}));
import "./native.js?v=2612130030";
import { sortAndUpload } from "./trip-sort.js?v=2612130030";
import { openLate, shift, toggleLock } from "./trip-shift.js?v=2612130030";
import { prefetchImages } from "./offline.js?v=2612130030";
import { fillLegs, openDayPlan, openPlan } from "./trip-plan.js?v=2612130030";
import { openYoutubeImport, openYoutubeNote } from "./trip-youtube.js?v=2612130030";
import { afterScheduleChange, openCost, openTimelineMenu, syncTodosOnOpen, unplan } from "./trip-cost.js?v=2612130030";
import { askDeleteVoucher, consumeShare, openVoucher, openVoucherBox, showVouchersOf } from "./trip-voucher.js?v=2612130030";
import { copyAddress, disablePush, enablePush, fillPush, fillWorker, refreshPush } from "./trip-push.js?v=2612130030";
import { icon } from "./icons.js?v=2612130030";
import { isMaking, renderRecord } from "./record.js?v=2612130030";
import { askName, askYes, closeSheet, isInstalled, openInstallGuide, openSheet, openViewer, openYouTube, sheetIsOpen } from "./ui.js?v=2612130030";
import {
  $, $$, CATS, SPOT_KEYS, dateRange, dayLabel, debounce, esc, imageSearchUrl, isSpot, linkify, mapsUrl, md, pad2, phase,
  routeUrl, safeUrl, spotQuery, stamp, store, timeAgo, toast, todayISO, tripDays, wdEn, won, ytSearchUrl,
} from "./util.js?v=2612130030";
import { commonsImages, lazyWiki, wikiThumb } from "./wiki.js?v=2612130030";
import { album, openCoverPicker, openMedia, pickAndUpload, deleteMediaMany, openItemPhotos, togglePick } from "./trip-album.js?v=2612130030";
import { openBookings, openEditTrip, openMenu, shareLink } from "./trip-menu.js?v=2612130030";
import { budget, openBudgetSettings, openExpense, syncSheetSoon, toggleSheetSync } from "./trip-money.js?v=2612130030";
import { fillCommons, overview } from "./trip-overview.js?v=2612130030";
import { openPrepEdit, prep } from "./trip-prep.js?v=2612130030";
import { openSchedule, scheduleTab } from "./trip-schedule.js?v=2612130030";
import { act, enriching, errorPage, forget, isOwner, itemById, remember, spots, trip, ensureFull, openVideoSheet } from "./trip-shared.js?v=2612130030";
import { bindMemo, ledgerAdd, ledgerEdit, memoTab, rate } from "./date.js?v=2612130030";
import { openDateAI } from "./date-ai.js?v=2612130030";
import { bindUs, feedTab, toggleHeart, openAnniv, openCopyTo, openPost, openWishImport, usTab } from "./life.js?v=2612130030";
import { bindSpotSearch, openAddSpot, openGallery, openRecommend, openSpot, spotsTab } from "./trip-spots.js?v=2612130030";

export const $app = document.getElementById("app");
export const TABS = [
  ["overview", "home", "홈"],
  ["schedule", "calendar", "일정"],
  ["spots", "pin", "스팟"],
  ["album", "image", "앨범"],
  ["budget", "wallet", "지출"],
  ["prep", "backpack", "준비"],
];
// 데이트·일상은 하단 메뉴가 다르다
const KIND_TABS = {
  date: [["schedule", "calendar", "코스"], ["album", "image", "사진"], ["memo", "heart", "기록"]],
  life: [["feed", "sun", "피드"], ["spots", "star", "찜"], ["album", "image", "사진"], ["us", "heart", "우리"]],
};
export const kindOf = () => T?.data?.trip?.kind || "trip";
export const tabsOf = () => KIND_TABS[kindOf()] || TABS;
export const homeTab = () => tabsOf()[0][0];
/** 이 화면에서 '뒤로'가 갈 곳: 여행 목록 / 데이트 목록 / 처음 화면 */
export const listHash = () => ({ trip: "#/trips", date: "#/dates", life: "#/" })[kindOf()] || "#/";
export const EXP_CATS = {
  food: ["식비", "utensils"], transport: ["교통", "bus"], stay: ["숙소", "bed"],
  shopping: ["쇼핑", "bag"], ticket: ["입장·체험", "ticket"], etc: ["기타", "card"],
};
export const JOB_LABEL = { plan: "여행 추천", recommend: "추천 더 받기", blog: "블로그 글", youtube: "유튜브 정리", video: "추억 영상", date: "데이트 코스" };

export let T = null; // { id, data, tab, sub, filter, pending }
export let pollTimer = null;

// ---------- 진입·새로고침 ----------
export async function openTrip(id, tab = "overview", sub = "") {
  stop();
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  let data;
  try {
    data = await rpc("get_trip", { p_trip: id });
  } catch (e) {
    $app.innerHTML = errorPage(`여행을 불러오지 못했어요. ${e.message}`);
    return;
  }
  if (!data) {
    forget(id);
    $app.innerHTML = errorPage("여행을 찾을 수 없어요. 링크가 잘못됐거나 삭제된 여행이에요.");
    return;
  }
  remember(id, data.trip.title);
  await signDocs(id, docPaths(data)); // 바우처 원본(비공개)의 보기 주소
  T = { id, data, tab: tab || store(`tab:${id}`) || "", sub, filter: store("spotFilter") || "all", pending: null };
  rpc("trip_rev", { p_trip: id }).then((r) => T && T.id === id && (T.rev ||= r)).catch(() => {});
  render();
  schedule();
  if (!busy()) syncTodosOnOpen();
  refreshPush();
  if (store("pendingShare") === id) {
    store("pendingShare", null);
    consumeShare();
  }
  // 검색에서 고른 항목 바로 보여 주기
  const want = store("openItem");
  if (want) {
    store("openItem", null);
    const it = T.data.items.find((i) => i.id === want);
    if (it?.category === "post") {
      setTimeout(() => {
        const el = document.getElementById(`post-${want}`);
        el?.scrollIntoView({ block: "center" });
        el?.classList.add("flash");
      }, 150);
    } else if (it && isSpot(it)) openSpot(want);
    else if (it?.category === "schedule") openSchedule(want);
  }
  if (store("openCover") === id) {
    store("openCover", null);
    openCoverPicker();
  }
}

export function stop() {
  clearTimeout(pollTimer);
  T = null;
}

const docPaths = (d) => (d.vouchers || []).map((v) => v.file_path).filter(Boolean);

/** 새 바우처·만료된 주소가 있으면 받아서 다시 그린다 */
async function ensureSigned() {
  if (!T || !(await signDocs(T.id, docPaths(T.data))) || !T) return;
  if (sheetIsOpen() || editing() || isMaking()) return T.afterReload?.();
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

export const busy = () => ["queued", "generating"].includes(T?.data.trip.status);

export function schedule() {
  clearTimeout(pollTimer);
  const reading = (T?.data.vouchers || []).some((v) => v.status === "pending" || v.status === "working");
  if (T) pollTimer = setTimeout(poll, busy() || reading || T.data.items.some(enriching) ? 4000 : 9000);
}

export function editing() {
  const a = document.activeElement;
  return !!a && $app.contains(a) && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !["checkbox", "file", "radio"].includes(a.type)));
}

export async function poll() {
  if (!T) return;
  if (!document.hidden) {
    try {
      // 먼저 32자 지문만 받아 보고, 바뀌었을 때만 전체(약 0.5MB)를 받는다 (무료 데이터 전송량 절약)
      const rev = await rpc("trip_rev", { p_trip: T.id }).catch(() => null);
      if (!T) return;
      if (rev && rev === T.rev) {
        ensureSigned();
        return schedule();
      }
      const data = await rpc("get_trip", { p_trip: T.id });
      if (!T) return;
      if (!data) return (location.hash = "#/");
      T.rev = rev;
      if (JSON.stringify(data) !== JSON.stringify(T.data)) {
        // 열린 스팟 상세는 사진·정보가 새로 채워졌을 때만 바로 다시 그린다 (읽는 중에 화면이 흔들리지 않게)
        const live = sheetIsOpen() && (T.liveItem || T.liveKey) && !editing();
        const key = T.liveKey || ((d) => JSON.stringify(["enrich", "photos", "details"].map((k) => d.items.find((x) => x.id === T.liveItem)?.[k])));
        if (live && key(data) !== key(T.data)) {
          T.data = data;
          T.pending = data;
          T.afterReload?.();
        } else if (sheetIsOpen() || editing() || isMaking()) T.pending = data;
        else apply(data);
      }
      ensureSigned();
    } catch {}
  }
  schedule();
}

export function apply(data) {
  T.data = data;
  T.pending = null;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

export async function reload() {
  const [data, rev] = await Promise.all([rpc("get_trip", { p_trip: T.id }), rpc("trip_rev", { p_trip: T.id }).catch(() => null)]);
  if (!T || !data) return;
  const expSig = (d) => JSON.stringify((d.expenses || []).map((e) => [e.id, e.title, e.amount, e.category, e.day_date, e.to_sheet]));
  if (expSig(data) !== expSig(T.data) || data.trip.summary?.sheet_since !== T.data.trip.summary?.sheet_since || !!data.trip.summary?.sheet_off !== !!T.data.trip.summary?.sheet_off) setTimeout(syncSheetSoon, 0); // 지출이 바뀌면 가계부 시트도
  T.rev = rev; // 방금 받은 것과 같은 지문 → 다음 확인 때 또 받지 않게
  if (editing()) T.pending = data;
  else apply(data);
  T.afterReload?.();
  ensureSigned();
}

document.addEventListener("visibilitychange", () => !document.hidden && T && poll());

// ---------- 전체 틀 ----------
export function render() {
  const t = trip();
  document.title = `${t.title} · 희희락락`;
  if (T.tab === "record") {
    $app.innerHTML = renderRecord(T, { header: header(true) });
    afterRender();
    return;
  }
  if (!tabsOf().some(([k]) => k === T.tab)) T.tab = homeTab();
  document.body.dataset.kind = kindOf();
  const view = { overview, schedule: scheduleTab, spots: spotsTab, album, budget, prep, feed: feedTab, us: usTab, memo: memoTab }[T.tab]();
  $app.innerHTML = `
    ${header()}
    ${T.tab === "overview" ? "" : jobBanner()}
    <main class="tab-body tab-${T.tab}">${view}</main>
    ${T.tab === "feed" ? `<button class="fab" data-act="post-new" aria-label="기록하기">${icon("pen", 24)}</button>` : ""}
    ${T.tab === "spots" ? `<button class="fab" data-act="add-spot" data-cat="${esc(SPOT_KEYS.includes(T.sub) ? T.sub : "")}" aria-label="스팟 추가">${icon("plus", 26)}</button>` : ""}
    <nav class="bottom-nav" aria-label="메뉴">${tabsOf().map(([k, ic, label]) =>
      `<button class="${k === T.tab ? "active" : ""}" data-tab="${k}" aria-current="${k === T.tab}">${icon(ic, 22)}<span>${label}</span></button>`).join("")}</nav>`;
  afterRender();
}

export function afterRender() {
  lazyWiki($app);
  if (T.tab === "overview") fillCommons();
  if (T.tab === "schedule") {
    fillLegs($app);
    fillPush($app);
    fillWorker($app);
  }
  if (T.tab === "spots") bindSpotSearch($app);
  if (T.tab === "memo") bindMemo($app);
  if (T.tab === "us") {
    bindUs($app);
    fillPush($app);
  }
}

export function header(back = false) {
  const t = trip();
  const onHero = T.tab === "overview";
  const life = kindOf() === "life";
  return `<header class="app-header ${onHero ? "on-hero" : ""}">
    ${back ? `<button class="icon-btn" data-tab="${homeTab()}" aria-label="뒤로">${icon("back", 24)}</button>`
      : isOwner() ? `<a class="icon-btn" href="${listHash()}" aria-label="목록">${icon("back", 24)}</a>` : `<span class="icon-btn ghost"></span>`}
    ${life ? `<span class="header-title">${esc({ feed: "일상", spots: "가고 싶은 곳", album: "일상 사진", us: "우리" }[T.tab] || "")}</span>
      <a class="icon-btn" href="#/" aria-label="처음 화면">${icon("home", 21)}</a>`
      : `<button class="header-title" data-act="edit-trip">${onHero ? "" : esc(t.title)}</button>
    <button class="icon-btn" data-act="share" aria-label="공유">${icon("share", 21)}</button>
    <button class="icon-btn" data-act="menu" aria-label="메뉴">${icon("more", 24)}</button>`}
  </header>`;
}

export function jobBanner() {
  const t = trip();
  if (busy()) {
    const what = JOB_LABEL[t.job?.type] || "AI 작업";
    return `<div class="banner">${icon("sparkles", 18, "spin-soft")}
      <div class="grow"><strong>${t.status === "queued" ? `${what} 대기 중` : `${what} 만드는 중`}</strong>
        <p>${esc(t.progress || (t.status === "queued" ? "소유자 PC의 작업기가 켜지면 바로 시작해요" : "잠시만요"))}</p></div>
      <button class="btn btn-sm btn-line" data-act="cancel-job">취소</button></div>`;
  }
  if (t.status === "error") {
    return `<div class="banner banner-error">${icon("alert", 18)}<div class="grow"><strong>AI 작업이 실패했어요</strong>
      <p>${esc((t.error || "").slice(0, 140))}</p></div><button class="btn btn-sm btn-line" data-act="retry-job">다시</button></div>`;
  }
  return "";
}


// ---------- 클릭 처리 ----------
document.addEventListener("click", async (e) => {
  if (!T) return;
  const el = e.target.closest("[data-act],[data-tab]");
  if (!el || !document.body.contains(el)) return;
  if (el.dataset.tab && !el.dataset.act) {
    if (sheetIsOpen()) closeSheet();
    T.tab = el.dataset.tab;
    T.sub = "";
    T.pick = null;
    store(`tab:${T.id}`, T.tab);
    history.replaceState(null, "", `#/trip/${T.id}/${T.tab}`);
    render();
    window.scrollTo(0, 0);
    return;
  }
  const a = el.dataset.act;
  const id = el.dataset.id;
  switch (a) {
    case "menu": return openMenu();
    case "rate-date": return rate("date", null, Number(el.dataset.v));
    case "led-add": return ledgerAdd();
    case "make-video": return openVideoSheet();
    case "sheet-sync": return toggleSheetSync(el.dataset.on === "1");
    case "led-edit": return ledgerEdit(Number(el.dataset.row));
    case "rate-item": return rate("item", id, Number(el.dataset.v));
    case "post-heart": return toggleHeart(id);
    case "comment-del":
      if (!(await askYes("이 댓글을 지울까요?"))) return;
      return act(() => rpc("del_comment", { p_trip: T.id, p_id: id }));
    case "post-new": return openPost(null);
    case "post-edit": return openPost(id);
    case "copy-to": return openCopyTo(id);
    case "wish-import": return openWishImport();
    case "ai-date": return openDateAI({ trip: T.data.trip, day: el.dataset.day || "" });
    case "anniv-edit": return openAnniv(id);
    case "spot-edit": {
      const box = document.querySelector(".sheet details.edit-box");
      if (!box) return;
      box.open = true;
      return box.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    case "anniv-del":
      if (!(await askYes("이 기념일을 뺄까요?", { ok: "빼기" }))) return;
      return act(() => rpc("delete_item", { p_trip: T.id, p_item: id }), "뺐어요");
    case "cover-pick": closeSheet(); return openCoverPicker();
    case "set-cover": {
      const path = el.dataset.path || null;
      T.coverFallback = null;
      return act(() => rpc("update_trip", { p_trip: T.id, p_patch: { cover_path: path } }), path ? "표지를 바꿨어요" : "자동 표지로 바꿨어요");
    }
    case "upload-cover":
      return pickAndUpload({ photoOnly: true, multiple: false,
        onUploaded: (path) => rpc("update_trip", { p_trip: T.id, p_patch: { cover_path: path } }).then(() => toast("표지를 바꿨어요")) });
    case "set-thumb":
      return act(() => rpc("upsert_item", { p_trip: T.id, p_item: { id, thumb_path: el.dataset.path } }), "대표 사진을 바꿨어요");
    case "install": closeSheet(); return openInstallGuide();
    case "edit-trip": closeSheet(); return openEditTrip();
    case "edit-bookings": return openBookings();
    case "share":
      try {
        await navigator.clipboard.writeText(shareLink());
        toast("링크를 복사했어요");
      } catch {
        prompt("이 링크를 복사해 보내 주세요", shareLink());
      }
      return;
    case "go-cat":
    case "go-undated":
      if (sheetIsOpen()) closeSheet();
      T.tab = "spots";
      T.sub = a === "go-undated" ? "undated" : el.dataset.cat;
      history.replaceState(null, "", `#/trip/${T.id}/spots${T.sub && T.sub !== "undated" ? `/${T.sub}` : ""}`);
      closeSheet();
      render();
      return window.scrollTo(0, 0);
    case "vis-filter":
      T.filter = el.dataset.v;
      store("spotFilter", T.filter);
      return render();
    case "spot-open": return openSpot(id);
    case "cost": closeSheet(); return openCost(id);
    case "tl-menu": return openTimelineMenu(id);
    case "voucher-box": closeSheet(); return openVoucherBox();
    case "voucher-open": closeSheet(); return openVoucher(id);
    case "voucher-show": return showVouchersOf(id);
    case "voucher-del": return askDeleteVoucher(id);
    case "unplan": closeSheet(); return unplan(id);
    case "push-on": return enablePush();
    case "shift": closeSheet(); return shift(itemById(id)?.day_date, id, Number(el.dataset.d));
    case "lock": closeSheet(); return toggleLock(id);
    case "late": return openLate(el.dataset.day);
    case "sort-upload": return sortAndUpload();
    case "push-off": return disablePush();
    case "push-copy": return copyAddress();
    case "plan": closeSheet(); return openPlan(id, el.dataset.day || "");
    case "day-plan": closeSheet(); return openDayPlan(el.dataset.day);
    case "gal-open": return openGallery(id, Number(el.dataset.idx) || 0);
    case "enrich": {
      const n = await rpc("request_enrich", { p_trip: T.id, p_item: id || null }).catch((err) => toast(err.message));
      if (n === undefined) return;
      toast(n ? (id ? "사진·정보를 모아 올게요. 작업기가 켜져 있어야 해요" : `${n}곳의 사진·정보를 모아 올게요`) : "새로 모을 곳이 없어요");
      return reload();
    }
    case "link-del": {
      const it = itemById(id);
      const links = (it.links || []).filter((_, k) => k !== Number(el.dataset.idx));
      return act(() => rpc("upsert_item", { p_trip: T.id, p_item: { id, links } }), "링크를 뺐어요");
    }
    case "add-spot": return openAddSpot(el.dataset.cat, el.dataset.day);
    case "recommend": return openRecommend(el.dataset.cat);
    case "yt-import": closeSheet(); return openYoutubeImport();
    case "yt-note": return openYoutubeNote(el.dataset.vid);
    case "set-cat": return act(() => rpc("upsert_item", { p_trip: T.id, p_item: { id, category: el.dataset.cat } }));
    case "visit": {
      const it = itemById(id);
      const by = await askName();
      el.classList.toggle("on", !it.done);
      return act(() => rpc("set_done", { p_trip: T.id, p_item: id, p_done: !it.done, p_by: by }), it.done ? "방문 취소" : "다녀왔어요 ✓");
    }
    case "toggle-done": {
      const it = itemById(id);
      const by = await askName();
      el.classList.toggle("on", !it.done);
      return act(() => rpc("set_done", { p_trip: T.id, p_item: id, p_done: !it.done, p_by: by }));
    }
    case "del-item": {
      if (!(await askYes(`'${itemById(id)?.name || ""}'을(를) 삭제할까요?
올린 사진·영상은 앨범에 남아요.`))) return;
      const ext = ((await ensureFull(id))?.photos || []).map((p) => p.path); // 모아 온 사진 전부 (파일 정리용)
      closeSheet();
      try {
        await rpc("delete_item", { p_trip: T.id, p_item: id });
      } catch (err) {
        return toast(err.message);
      }
      toast("삭제했어요");
      deleteFiles(ext).catch(() => {}); // 모아 온 사진 파일은 뒤에서 정리
      T.data.items = T.data.items.filter((x) => x.id !== id); // 기다리지 않고 바로 화면에서 빼기
      return afterScheduleChange(null, { local: true });
    }
    case "sched-open": return openSchedule(id);
    case "add-schedule": return openSchedule(null, el.dataset.day);
    case "day-jump": {
      const target = $(`#day-${el.dataset.day}`);
      target?.closest("details")?.setAttribute("open", "");
      return target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    case "upload": return pickAndUpload({ itemId: el.dataset.item || null, day: el.dataset.day || null });
    case "media-open":
      if (T.pick && T.tab === "album" && !sheetIsOpen()) return togglePick(id); // 앨범 선택 모드: 고르기
      return openMedia(id);
    case "album-select":
      T.pick = T.pick ? null : new Set();
      return render();
    case "pick-all":
      T.pick = T.pick.size === T.data.media.length ? new Set() : new Set(T.data.media.map((m) => m.id));
      return render();
    case "pick-del": {
      if (!T.pick?.size || !(await askYes(`사진·영상 ${T.pick.size}개를 지울까요?\n구글 드라이브의 원본도 함께 지워져요.`))) return;
      const n = await deleteMediaMany([...T.pick]);
      T.pick = null;
      toast(`${n}개를 지웠어요`);
      return reload();
    }
    case "item-photos": closeSheet(); return openItemPhotos(id);
    case "exp-add": return openExpense(null);
    case "exp-open": return openExpense(id);
    case "del-exp":
      if (!(await askYes("이 지출을 삭제할까요?"))) return;
      closeSheet();
      return act(() => rpc("delete_expense", { p_trip: T.id, p_exp: id }), "삭제했어요");
    case "budget-set": return openBudgetSettings();
    case "prep-edit": return openPrepEdit(id);
    case "yt": {
      const v = (trip().summary?.videos || []).find((x) => x.id === el.dataset.vid);
      return v && openYouTube(v);
    }
    case "ai-plan":
      return act(() => rpc("request_job", { p_trip: T.id, p_type: "plan", p_params: {} }), "AI 추천을 요청했어요");
    case "cancel-job":
      if (!(await askYes("AI 작업을 취소할까요?", { ok: "작업 취소" }))) return;
      return act(() => rpc("cancel_job", { p_trip: T.id }), "취소했어요");
    case "retry-job": {
      const job = trip().job || { type: "plan", params: {} };
      return act(() => rpc("request_job", { p_trip: T.id, p_type: job.type, p_params: job.params || {} }), "다시 요청했어요");
    }
    case "export": {
      const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), ...T.data }, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${trip().title.replace(/[\\/:*?"<>|]/g, "_")}.json`;
      link.click();
      return setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    case "print": closeSheet(); return setTimeout(() => window.print(), 300);
    case "offline-save": {
      closeSheet();
      const d = (await rpc("get_trip_full", { p_trip: T.id }).catch(() => null)) || T.data; // 모아 온 사진까지 전부
      const urls = [
        ...d.media.filter((m) => m.kind === "photo").map((m) => fileUrl(m.path)),
        ...d.items.flatMap((i) => (i.photos || []).map((p) => fileUrl(p.path))),
        trip().cover_path ? fileUrl(trip().cover_path) : "",
        ...(d.vouchers || []).filter((v) => v.file_path).map((v) => fileUrl(v.file_path)),
      ];
      toast(`사진 ${urls.filter(Boolean).length}장을 받는 중…`);
      const n = await prefetchImages(urls);
      return toast(`오프라인용 저장 완료 · 일정·스팟과 사진 ${n}장`);
    }
    case "delete-trip":
      if (!(await askYes(`'${trip().title}' ${kindOf() === "date" ? "데이트" : "여행"}를 삭제할까요?
갈 곳·사진·영상·지출까지 모두 지워지고 되돌릴 수 없어요.`))) return;
      try {
        const all = (await rpc("get_trip_full", { p_trip: T.id })) || T.data; // 파일 정리는 전체 목록으로
        await deleteFiles([...all.media.map((m) => m.path), ...all.items.flatMap((i) => (i.photos || []).map((p) => p.path)),
          ...(all.vouchers || []).map((v) => v.file_path)]);
        await ownerRpc("delete_trip", { p_trip: T.id });
        forget(T.id);
        closeSheet();
        location.hash = listHash();
      } catch (err) {
        toast(err.message);
      }
      return;
  }
});

// 스팟 상세: 링크 추가 → 저장하면 서버가 자동으로 '사진·정보 모으기' 대기열에 넣음
document.addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-link-add]");
  if (!T || !form) return;
  e.preventDefault();
  const id = form.dataset.linkAdd;
  const url = form.url.value.trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return toast("http로 시작하는 링크를 넣어 주세요");
  const it = itemById(id);
  if ((it.links || []).some((l) => l.url === url)) return toast("이미 넣은 링크예요");
  if ((it.links || []).length >= 10) return toast("링크는 10개까지 넣을 수 있어요");
  form.url.value = "";
  form.url.blur();
  await act(() => rpc("upsert_item", { p_trip: T.id, p_item: { id, links: [...(it.links || []), { url }] } }), "링크를 넣었어요. 사진·정보를 정리해 올게요");
});

document.addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-prep-add]");
  if (!T || !form) return;
  e.preventDefault();
  const name = form.name.value.trim();
  if (!name) return;
  form.name.value = "";
  const by = await askName();
  await act(() => rpc("upsert_item", { p_trip: T.id, p_item: { category: form.dataset.prepAdd, name }, p_by: by }));
  $(`[data-prep-add="${form.dataset.prepAdd}"] input`)?.focus();
});

export const saveDay = debounce(async (el) => {
  try {
    await rpc("set_day", { p_trip: T.id, p_date: el.dataset.day, p_patch: { [el.dataset.dayField]: el.value } });
    const dd = T.data.days.find((x) => x.day_date === el.dataset.day);
    if (dd) dd[el.dataset.dayField] = el.value;
    else T.data.days.push({ day_date: el.dataset.day, [el.dataset.dayField]: el.value });
    toast("저장됨");
  } catch (err) {
    toast(err.message);
  }
}, 900);

document.addEventListener("input", (e) => {
  if (!T) return;
  const el = e.target;
  if (el.dataset.dayField) saveDay(el);
  if (el.matches("[data-convert]")) {
    const rate = trip().budget?.rate || 0;
    $("[data-convert-out]").textContent = `${won(Math.round((Number(el.value) || 0) * rate))}원`;
  }
});

// 연결이 돌아오면 모아 둔 변경을 보내고 새로 불러오기
window.addEventListener("online", async () => {
  await flushOutbox().catch(() => {});
  if (T) reload().catch(() => {});
});

export const tripApi = { reload, pickAndUpload, trip: () => T && trip(), data: () => T?.data, id: () => T?.id, busy };
