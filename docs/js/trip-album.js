/* 앨범 탭 + 사진 보기·표지 고르기·올리기 */
import { deleteFiles, fileUrl, ownerKey, ownerRpc, rpc, uploadFile } from "./api.js?v=2612061321";
import { bg, nativeEnqueue, nativePick } from "./native.js?v=2612061321";
import { enqueue } from "./upload-queue.js?v=2612061321";
import { icon } from "./icons.js?v=2612061321";
import { isMaking, renderRecord } from "./record.js?v=2612061321";
import { askName, closeSheet, isInstalled, openInstallGuide, openSheet, openViewer, openYouTube, sheetIsOpen } from "./ui.js?v=2612061321";
import {
  $, $$, CATS, SPOT_KEYS, dateRange, dayLabel, debounce, esc, imageSearchUrl, isSpot, linkify, mapsUrl, md, pad2, phase,
  routeUrl, safeUrl, spotQuery, stamp, store, timeAgo, toast, todayISO, tripDays, wdEn, won, ytSearchUrl,
} from "./util.js?v=2612061321";
import { commonsImages, lazyWiki, wikiThumb } from "./wiki.js?v=2612061321";
import { T, header, reload } from "./trip.js?v=2612061321";
import { thumbTile } from "./trip-schedule.js?v=2612061321";
import { act, closed, days, itemById, spots, trip, memoryVideoCard } from "./trip-shared.js?v=2612061321";

// ---------- 앨범 ----------
export function album() {
  const media = T.data.media;
  const groups = {};
  media.forEach((m) => (groups[m.day_date || ""] ||= []).push(m));
  const ds = days();
  const keys = Object.keys(groups).sort((a, b) => (a || "9").localeCompare(b || "9"));
  if (T.data.trip.kind === "life") keys.reverse(); // 일상: 최근 날짜가 맨 위
  return `
    <div class="spots-hd"><p class="eyebrow">ALBUM</p><h1>${trip().kind === "trip" ? "앨범" : "사진"} <span class="count">${media.length}</span></h1>
      <p class="muted">${trip().kind === "trip" ? "카드와 일정에서 올린 사진·영상도 여기 모여요." : "코스와 글에 올린 사진·영상이 여기 다 모여요."}</p></div>
    ${trip().kind === "life" ? "" : memoryVideoCard()}
    ${trip().kind === "trip" ? `<button class="upload-bar" data-act="sort-upload">${icon("calendar", 20)}<span><b>찍은 시각으로 일정에 맞춰 올리기</b><small>여러 장 고르면 그 시간대 일정에 알아서 나눠 붙여요 · 올리기 전에 확인</small></span></button>
    <button class="upload-bar ghost" data-act="upload">${icon("upload", 20)}<span><b>그냥 올리기</b><small>원본 그대로 내 구글 드라이브에 · 크기 제한 없음</small></span></button>`
    : `<button class="upload-bar" data-act="upload">${icon("camera", 20)}<span><b>사진·영상 올리기</b><small>원본 그대로 내 구글 드라이브에</small></span></button>
    ${trip().kind === "date" ? `<button class="link px" data-act="sort-upload">${icon("calendar", 14)} 찍은 시각으로 코스 장소에 나눠 올리기</button>` : ""}`}
    ${media.length ? keys.map((k) => `<section class="album-day">
      <header class="album-hd">${k ? `<span class="day-num sm">${pad2(ds.indexOf(k) + 1 || 0)}</span><b>${dayLabel(k)}</b>` : `<b>날짜 없음</b>`}<small class="muted">${groups[k].length}</small></header>
      <div class="album-grid">${groups[k].map((m) => {
        const it = m.item_id && itemById(m.item_id);
        return `<div class="album-cell">${thumbTile(m)}${it ? `<span class="album-tag">${esc(it.name)}</span>` : ""}</div>`;
      }).join("")}</div></section>`).join("")
      : `<div class="empty"><p class="eyebrow">NO PHOTOS YET</p><h2>${trip().kind === "trip" ? "여행의 순간을 모아 보세요" : "오늘의 순간을 모아 보세요"}</h2></div>`}`;
}

export function openMedia(id) {
  const list = [...T.data.media].sort((a, b) => (a.day_date || "9").localeCompare(b.day_date || "9") || a.created_at.localeCompare(b.created_at));
  const view = list.map((m) => {
    const it = m.item_id && itemById(m.item_id);
    return { id: m.id, path: m.path, src: fileUrl(m.path), kind: m.kind, caption: m.caption || "",
      meta: [m.day_date ? dayLabel(m.day_date) : "", it ? it.name : "", m.by_name, timeAgo(m.created_at)].filter(Boolean).join(" · ") };
  });
  openViewer(view, Math.max(0, view.findIndex((v) => v.id === id)), {
    onCaption: (i, text) => rpc("update_media", { p_trip: T.id, p_media: view[i].id, p_caption: text }).catch((e) => toast(e.message)),
    onDelete: async (i) => {
      const path = await rpc("delete_media", { p_trip: T.id, p_media: view[i].id });
      await deleteFiles([path]);
    },
    onCover: (i) => view[i].kind === "photo"
      ? rpc("update_trip", { p_trip: T.id, p_patch: { cover_path: view[i].path } }).then(() => toast("표지로 정했어요"))
      : toast("표지는 사진만 가능해요"),
    onClose: () => reload(),
  });
}

/** 표지(여행 썸네일) 고르기: 앨범 사진 중 선택 / 새로 올리기 / 자동 */
export function openCoverPicker() {
  const draw = () => {
    const t = trip();
    const photos = T.data.media.filter((m) => m.kind === "photo");
    sheet.el.innerHTML = `<p class="eyebrow">COVER</p><h2 class="sheet-title">표지 사진 고르기</h2>
      <p class="muted">홈 화면 맨 위와 '내 여행' 목록 썸네일에 쓰여요.</p>
      <div class="pick-grid">
        <button class="pick auto ${!t.cover_path ? "on" : ""}" data-act="set-cover" data-path="" aria-pressed="${!t.cover_path}">
          ${icon("sparkles", 20)}<span>자동</span><small>첫 사진·풍경</small></button>
        ${photos.map((m) => `<button class="pick ${t.cover_path === m.path ? "on" : ""}" data-act="set-cover" data-path="${esc(m.path)}"
          style="background-image:url('${esc(fileUrl(m.path))}')" aria-label="이 사진을 표지로" aria-pressed="${t.cover_path === m.path}">
          ${t.cover_path === m.path ? `<span class="pick-on">${icon("check", 16)}</span>` : ""}</button>`).join("")}
      </div>
      <button class="btn btn-ink btn-block" data-act="upload-cover">${icon("upload", 18)} 새 사진 올려서 표지로</button>
      ${photos.length ? "" : `<p class="hint center">아직 올린 사진이 없어요. 새 사진을 올리거나 앨범에 먼저 모아 보세요.</p>`}`;
  };
  const sheet = openSheet("", { onClose: closed });
  T.afterReload = () => sheetIsOpen() && draw();
  draw();
}

/** 파일 고르기 → 올리기 → 앨범·카드에 연결. onUploaded(마지막 사진 경로)는 올린 뒤 추가 처리 */
export function pickAndUpload({ itemId = null, day = null, photoOnly = false, multiple = true, onUploaded = null } = {}) {
  // 안드로이드 앱: 고르기·업로드를 안드로이드가 (앱을 닫아도 끝까지)
  if (bg() && !onUploaded) {
    (async () => {
      try {
        const files = await nativePick();
        if (!files.length) return;
        const by = await askName();
        const fallbackDay = day || (phase(trip()).kind === "during" ? todayISO() : null);
        await nativeEnqueue(files.map((f) => ({ ...f, thumb: undefined, trip: T.id, title: trip().title, item: itemId, day: itemId ? null : fallbackDay, by })));
        toast(`${files.length}개를 올리기 시작했어요 · 앱을 닫아도 끝까지 올라가요`);
      } catch (e) {
        toast(e.message);
      }
    })();
    return;
  }
  const input = document.createElement("input");
  input.type = "file";
  input.accept = photoOnly ? "image/*" : "image/*,video/*";
  input.multiple = multiple;
  input.addEventListener("change", async () => {
    const files = [...input.files];
    if (!files.length) return;
    const by = await askName();
    const fallbackDay = day || (phase(trip()).kind === "during" ? todayISO() : null);
    if (!onUploaded) {
      // 대기열로: 앱을 내리거나 화면을 꺼도 계속 올라가요
      await enqueue(files.map((file) => ({ file, trip: T.id, title: trip().title, item: itemId, day: itemId ? null : fallbackDay, by })));
      toast(`${files.length}개를 올리기 시작했어요 · 앱을 내려도 계속 올라가요`);
      return;
    }
    let ok = 0;
    let lastPhoto = "";
    for (const [n, f] of files.entries()) {
      try {
        const { path, kind } = await uploadFile(T.id, f, (p) => toast(`올리는 중 ${n + 1}/${files.length} · ${Math.round(p * 100)}%`));
        await rpc("add_media", { p_trip: T.id, p_item: itemId, p_kind: kind, p_path: path, p_caption: null, p_by: by, p_day: itemId ? null : fallbackDay });
        if (kind === "photo") lastPhoto = path;
        ok++;
      } catch (e) {
        toast(`${f.name}: ${e.message}`);
        await new Promise((r) => setTimeout(r, 1800));
      }
    }
    if (ok) toast(`${ok}개 올렸어요`);
    if (onUploaded && lastPhoto) {
      try {
        await onUploaded(lastPhoto);
      } catch (e) {
        toast(e.message);
      }
    }
    await reload();
  });
  input.click();
}
