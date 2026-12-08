/* 여행 화면 공용: 데이터 도우미·사진·저장·시트 닫기 */
import { deleteFiles, fileUrl, fullItem, ownerKey, ownerRpc, rpc, uploadFile } from "./api.js?v=2612082115";
import { icon } from "./icons.js?v=2612082115";
import { isMaking, renderRecord } from "./record.js?v=2612082115";
import { askName, closeSheet, isInstalled, openInstallGuide, openSheet, openViewer, openYouTube, sheetIsOpen } from "./ui.js?v=2612082115";
import {
  $, $$, CATS, SPOT_KEYS, dateRange, dayLabel, debounce, esc, imageSearchUrl, isSpot, linkify, mapsUrl, md, pad2, phase,
  routeUrl, safeUrl, spotQuery, stamp, store, timeAgo, toast, todayISO, tripDays, wdEn, won, ytSearchUrl,
} from "./util.js?v=2612082115";
import { commonsImages, lazyWiki, wikiThumb } from "./wiki.js?v=2612082115";
import { T, apply, header, reload, render } from "./trip.js?v=2612082115";

// ---------- 데이터 도우미 ----------
export const trip = () => T.data.trip;
export const items = (cat) => T.data.items.filter((i) => (cat ? i.category === cat : true));
export const spots = () => T.data.items.filter(isSpot);
export const itemById = (id) => T.data.items.find((i) => i.id === id);
/** 가벼운 데이터로 받은 스팟이면 전체(상세·사진 전부)를 받아 바꿔 넣기 */
export async function ensureFull(id) {
  const i = itemById(id);
  if (!i?.lite) return i;
  const f = await fullItem(T.id, id).catch(() => null);
  if (f && T) {
    const k = T.data.items.findIndex((x) => x.id === id);
    if (k >= 0) T.data.items[k] = f;
  }
  return f || i;
}
export const mediaOf = (itemId) => T.data.media.filter((m) => m.item_id === itemId);
export const dayOf = (d) => T.data.days.find((x) => x.day_date === d) || {};
export const days = () => tripDays(trip());
// 소유자 기능(여행 지우기 등): 소유자 키 또는 허락된 구글 계정(두 사람이 같은 기능)
export const isOwner = () => {
  if (ownerKey()) return true;
  try {
    return !!JSON.parse(localStorage.getItem("acct") || "null")?.member && !!localStorage.getItem("sbSession");
  } catch {
    return false;
  }
};

/** 자동 사진 찾기 속성. 식당·카페는 동명 브랜드 등 엉뚱한 사진이 많아 쓰지 않는다 */
export function wikiAttrs(i) {
  if (!i || i.category === "food" || i.category === "cafe") return "";
  return `data-wiki="${esc(i.name)}" data-wiki-en="${esc(i.search_query || "")}"`;
}

/** 카드 대표 사진: 직접 고른 사진 > 처음 올린 사진 > 모아 온 사진 첫 장 */
export function thumbPathOf(item) {
  const own = mediaOf(item.id).filter((m) => m.kind === "photo").map((m) => m.path);
  const ext = (item.photos || []).map((p) => p.path);
  if (item.thumb_path && (own.includes(item.thumb_path) || ext.includes(item.thumb_path))) return item.thumb_path;
  return own[0] || ext[0] || "";
}

/** 스팟 사진 전체 (대표 사진이 맨 앞): 직접 올린 사진·영상 + 모아 온 사진 */
export function galleryOf(i) {
  const own = mediaOf(i.id).map((m) => ({ type: "media", id: m.id, path: m.path, src: fileUrl(m.path), kind: m.kind,
    caption: m.caption || "", site: m.by_name || "", meta: [m.by_name, timeAgo(m.created_at)].filter(Boolean).join(" · ") }));
  const ext = (i.photos || []).map((p) => ({ type: "ext", path: p.path, src: fileUrl(p.path), kind: "photo",
    page: p.page, site: p.site || "", meta: p.site ? `사진 출처 · ${p.site}` : "" }));
  const all = [...own, ...ext];
  const k = all.findIndex((x) => x.path === thumbPathOf(i));
  if (k > 0) all.unshift(...all.splice(k, 1));
  return all;
}

export const enriching = (i) => i.enrich === "pending" || i.enrich === "working";
export function thumbOf(item) {
  const p = thumbPathOf(item);
  return p ? fileUrl(p) : "";
}

/** 배경 이미지 속성: 직접 올린 사진 > 위키 사진 > (없음 → CSS 기본).
 *  style 속성은 한 요소에 하나만 유효하므로 카테고리 색(--cat)도 여기서 함께 만든다 */
export function bgAttrs(i) {
  const t = thumbOf(i);
  const cat = `--cat:${CATS[i.category]?.color || "var(--ink-3)"};`;
  return t ? `style="${cat}background-image:url('${esc(t)}')" data-has="1"` : `style="${cat}" ${wikiAttrs(i)}`;
}

export function coverOf() {
  const t = trip();
  if (t.cover_path) return fileUrl(t.cover_path);
  // 회색 건물·음식 사진보다 풍경이 표지로 좋다: 사진 명소 > 랜드마크 > 가볼 곳의 사진 → 처음 올린 사진
  for (const cat of ["photo", "landmark", "place"]) {
    const it = T.data.items.find((i) => i.category === cat && (i.photos || []).length);
    if (it) return fileUrl(it.photos[0].path);
  }
  const photo = T.data.media.find((m) => m.kind === "photo");
  return photo ? fileUrl(photo.path) : "";
}

export function remember(id, title) {
  let recent = [];
  try {
    recent = JSON.parse(store("recentTrips") || "[]");
  } catch {}
  store("recentTrips", JSON.stringify([{ id, title }, ...recent.filter((r) => r.id !== id)].slice(0, 10)));
}
export function forget(id) {
  try {
    store("recentTrips", JSON.stringify(JSON.parse(store("recentTrips") || "[]").filter((r) => r.id !== id)));
  } catch {}
}

export const errorPage = (msg) => `<div class="page"><div class="empty"><p>${esc(msg)}</p><a class="btn" href="#/">처음으로</a></div></div>`;

export async function act(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
    await reload();
  } catch (e) {
    toast(e.message);
  }
}

export const secHead = (title, eyebrow = "", action = "") =>
  `<header class="sec-head"><div>${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ""}<h2>${title}</h2></div>${action}</header>`;


export function closed() {
  if (!T) return;
  T.afterReload = null;
  T.liveItem = null;
  T.liveKey = null;
  if (T.pending) apply(T.pending);
  else render();
}

export function dayOptions(selected) {
  return `<option value="">날짜 미정</option>` + days().map((d, i) =>
    `<option value="${d}" ${d === selected ? "selected" : ""}>Day ${i + 1} · ${dayLabel(d)}</option>`).join("");
}

export function bindAutosave(root, save) {
  const state = $("[data-save-state]", root);
  const run = async (el) => {
    const v = el.type === "checkbox" ? el.checked : el.value;
    if (el.dataset.f === "name" && !String(v).trim()) return state && (state.textContent = "이름은 비워 둘 수 없어요");
    state && (state.textContent = "저장 중…");
    try {
      await save({ [el.dataset.f]: v });
      state && (state.textContent = "저장됨");
      const data = await rpc("get_trip", { p_trip: T.id });
      if (data) {
        T.data = data;
        T.pending = data;
      }
    } catch (e) {
      state && (state.textContent = `저장 실패: ${e.message}`);
    }
  };
  $$("[data-f]", root).forEach((el) => {
    const instant = el.tagName === "SELECT" || el.type === "checkbox";
    el.addEventListener(instant ? "change" : "input", instant ? () => run(el) : debounce(() => run(el), 700));
  });
}

/** 추억 영상 카드: 만든 영상이 있으면 보기, 만드는 중이면 진행 상황, 없으면 만들기 */
export function memoryVideoCard() {
  const t = trip();
  const made = T.data.media.filter((m) => m.kind === "video" && m.caption === "🎬 추억 영상").sort((a, b) => b.created_at.localeCompare(a.created_at));
  const busy = ["queued", "generating"].includes(t.status) && t.job?.type === "video";
  const n = T.data.media.filter((m) => m.caption !== "🎬 추억 영상").length;
  if (busy) {
    return `<div class="mv-card busy"><span class="mini-spin"></span><span class="grow"><b>추억 영상 만드는 중</b>
      <small>${esc(t.progress || (t.status === "queued" ? "노트북 작업기를 기다리는 중" : "잠시만요"))}</small></span></div>`;
  }
  if (made.length) {
    return `<div class="mv-card"><button class="mv-play" data-act="media-open" data-id="${esc(made[0].id)}" aria-label="추억 영상 보기">${icon("play", 22)}</button>
      <span class="grow"><b>추억 영상</b><small>${esc(timeAgo(made[0].created_at))} 만듦${made.length > 1 ? ` · 모두 ${made.length}개` : ""}</small></span>
      <button class="chip-btn sm" data-act="make-video">${icon("refresh", 14)} 다시 만들기</button></div>`;
  }
  return `<button class="mv-card make" data-act="make-video" ${n ? "" : "disabled"}>${icon("film", 22)}
    <span class="grow"><b>추억 영상 만들기</b><small>${n ? `사진·영상 ${n}개에서 잘 나온 장면을 골라 음악·자막까지` : "사진·영상을 올리면 만들 수 있어요"}</small></span>${icon("next", 18)}</button>`;
}

/** 추억 영상 만들기: 노래 고르기 (무료 음악 + 앱에서 올린 내 노래) → 작업기에 요청 */
export async function openVideoSheet() {
  const n = T.data.media.filter((m) => (m.caption || "") !== "🎬 추억 영상").length;
  if (!n) return toast("사진·영상을 먼저 올려 주세요");
  const s = openSheet(`<div class="loading sheet-loading"><div class="spinner"></div></div>`);
  const load = async () => {
    try {
      return (await rpc("video_songs")) || [];
    } catch {
      return [];
    }
  };
  const loadPv = async () => {
    try {
      return (await rpc("video_song_previews")) || {};
    } catch {
      return {};
    }
  };
  let [songs, pv] = await Promise.all([load(), loadPv()]);
  let picked = songs[0] || "none";
  let waiting = []; // 올렸지만 아직 노트북에 안 온 노래 이름
  const info = (f) => {
    const m = f.match(/^\[무료·(.+?)\]\s*(.+)\.[^.]+$/);
    return m ? { name: m[2], sub: `무료 음악 · ${m[1]} · 박자에 맞춰 편집` } : { name: f.replace(/\.[^.]+$/, ""), sub: "내 노래 · 박자에 맞춰 편집" };
  };
  const list = () => `${waiting.map((w) => `<div class="song wait"><span>${icon("refresh", 18)}<b>${esc(w)}</b><small>노트북으로 옮기는 중 · 1분쯤 걸려요</small></span></div>`).join("")}
    ${songs.map((f) => `<label class="song"><input type="radio" name="song" value="${esc(f)}" ${f === picked ? "checked" : ""}>
      <span>${icon("music", 18)}<b>${esc(info(f).name)}</b><small>${esc(info(f).sub)}</small>
        ${pv[f] ? `<button type="button" class="song-play" data-play="${esc(f)}" aria-label="15초 미리 듣기">${icon("play", 16)}</button>` : ""}</span></label>`).join("")}
    <label class="song"><input type="radio" name="song" value="none" ${picked === "none" ? "checked" : ""}>
      <span>${icon("sparkles", 18)}<b>잔잔한 피아노</b><small>노래 없이 · 직접 만든 음악</small></span></label>`;
  s.el.innerHTML = `<p class="eyebrow">MEMORY FILM</p><h2 class="sheet-title">추억 영상 만들기</h2>
    <p class="muted">사진·영상 ${n}개에서 잘 나온 장면을 골라요. 노래를 고르면 <b>박자에 맞춰</b> 컷이 바뀌어요.</p>
    <div class="song-list" data-songs>${list()}</div>
    <label class="btn btn-line btn-block" data-add-song>${icon("plus", 16)} <span data-l>내 노래 추가 (mp3·m4a)</span>
      <input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg" hidden></label>
    <p class="hint">휴대폰에 있는 노래 파일을 올리면 노트북이 받아서 목록에 넣어요. 무료 음악은 영상 끝에 출처가 작게 들어가요.</p>
    <p class="hint">노트북 작업기가 켜져 있어야 하고, 몇 분 걸려요. 내 노래가 들어간 영상은 개인용으로만 간직하세요 (SNS에 올리면 막힐 수 있어요).</p>
    <div class="sheet-cta"><button class="btn btn-ink btn-block" data-make>${icon("film", 18)} 만들기</button></div>`;
  const box = s.el.querySelector("[data-songs]");
  const redraw = () => {
    stop();
    box.innerHTML = list();
  };
  // 15초 미리 듣기 (노트북이 만들어 드라이브에 올려 둔 것)
  const audio = new Audio();
  let playing = null;
  const mark = () => box.querySelectorAll("[data-play]").forEach((b) => {
    const on = b.dataset.play === playing;
    b.classList.toggle("on", on);
    b.innerHTML = icon(on ? "pause" : "play", 16);
  });
  function stop() {
    audio.pause();
    playing = null;
    mark();
  }
  audio.addEventListener("ended", stop);
  audio.addEventListener("error", () => playing && (stop(), toast("미리 듣기를 불러오지 못했어요")));
  audio.addEventListener("timeupdate", () => !s.el.isConnected && stop()); // 창을 닫으면 멈춤
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-play]");
    if (!b) return;
    e.preventDefault();
    const f = b.dataset.play;
    if (playing === f) return stop();
    playing = f;
    audio.src = fileUrl(pv[f]);
    audio.play().catch(() => playing === f && stop());
    picked = f; // 들어 본 노래를 바로 고름
    const r = box.querySelector(`input[name=song][value="${CSS.escape(f)}"]`);
    if (r) r.checked = true;
    mark();
  });
  box.addEventListener("change", (e) => e.target.name === "song" && (picked = e.target.value));
  let timer = null;
  const poll = () => {
    clearTimeout(timer);
    let tries = 0;
    const tick = async () => {
      if (!s.el.isConnected || !waiting.length || ++tries > 20) return;
      const now = await load();
      pv = await loadPv();
      if (now.join("|") !== songs.join("|")) {
        const fresh = now.filter((f) => !songs.includes(f));
        songs = now;
        waiting = waiting.slice(fresh.length);
        if (fresh[0]) picked = fresh[0];
        redraw();
      }
      if (waiting.length) timer = setTimeout(tick, 15000);
    };
    timer = setTimeout(tick, 15000);
  };
  const input = s.el.querySelector("[data-add-song] input");
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const btn = s.el.querySelector("[data-add-song]");
    try {
      const { uploadSong } = await import("./drive.js?v=2612082115");
      btn.classList.add("busy");
      await uploadSong(file, (p) => (btn.querySelector("[data-l]").textContent = `올리는 중 ${Math.round(p * 100)}%`));
      waiting.push(file.name.replace(/\.[^.]+$/, ""));
      redraw();
      poll();
      toast("올렸어요. 1분쯤 뒤 목록에 나타나요");
    } catch (e) {
      toast(e.message);
    } finally {
      btn.classList.remove("busy");
      btn.querySelector("[data-l]").textContent = "내 노래 추가 (mp3·m4a)";
    }
  });
  s.el.querySelector("[data-make]").addEventListener("click", async () => {
    const music = s.el.querySelector("input[name=song]:checked")?.value || "none";
    clearTimeout(timer);
    stop();
    s.close(true);
    await act(() => rpc("request_job", { p_trip: T.id, p_type: "video", p_params: { music } }), "영상 만들기를 시작했어요");
  });
}
