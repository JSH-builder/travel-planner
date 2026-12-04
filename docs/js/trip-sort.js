/* 사진·영상을 '찍힌 시각'에 맞춰 일정에 나눠 올리기
 *
 * - 여러 장을 한꺼번에 고르면 사진 속 촬영 시각(EXIF)을 읽어, 그 시간대의 일정에 자동으로 붙인다
 *   (EXIF가 없으면 파일 시각을 쓰고 '추정'으로 표시)
 * - 올리기 전에 미리보기에서 사진마다 일정을 바꿀 수 있다
 * - 촬영 시각은 카메라의 현지 시각이라 일정의 현지 시각과 그대로 비교한다
 */
import { rpc, uploadFile } from "./api.js?v=2612041233";
import { toHHMM, toMin } from "./geo.js?v=2612041233";
import { icon } from "./icons.js?v=2612041233";
import { askName, closeSheet, openSheet } from "./ui.js?v=2612041233";
import { dayLabel, esc, isSpot, toast } from "./util.js?v=2612041233";
import { T, reload } from "./trip.js?v=2612041233";
import { closed, days } from "./trip-shared.js?v=2612041233";

// ---------- 촬영 시각 읽기 ----------
function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const g16 = (o) => v.getUint16(o, le);
  const g32 = (o) => v.getUint32(o, le);
  const ifd = (o) => {
    const n = g16(o);
    const out = {};
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      out[g16(e)] = { count: g32(e + 4), val: e + 8 };
    }
    return out;
  };
  const str = (ent) => {
    const off = ent.count > 4 ? t + g32(ent.val) : ent.val;
    let s = "";
    for (let i = 0; i < Math.min(ent.count - 1, 40); i++) s += String.fromCharCode(v.getUint8(off + i));
    return s;
  };
  const ifd0 = ifd(t + g32(t + 4));
  let dt = "";
  if (ifd0[0x8769]) {
    const ex = ifd(t + g32(ifd0[0x8769].val));
    if (ex[0x9003]) dt = str(ex[0x9003]); // 찍은 시각
  }
  if (!dt && ifd0[0x0132]) dt = str(ifd0[0x0132]);
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/.exec(dt);
  return m ? { date: `${m[1]}-${m[2]}-${m[3]}`, min: Number(m[4]) * 60 + Number(m[5]), sure: true } : null;
}

export async function takenAt(file) {
  try {
    if (/jpe?g/i.test(file.type) || /\.jpe?g$/i.test(file.name)) {
      const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
      if (v.getUint16(0) === 0xffd8) {
        for (let off = 2; off + 10 < v.byteLength;) {
          const marker = v.getUint16(off);
          const size = v.getUint16(off + 2);
          if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
            const r = parseTiff(v, off + 10);
            if (r) return r;
            break;
          }
          if ((marker & 0xff00) !== 0xff00) break;
          off += 2 + size;
        }
      }
    }
  } catch {}
  if (file.lastModified) {
    const d = new Date(file.lastModified);
    const date = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    return { date, min: d.getHours() * 60 + d.getMinutes(), sure: false };
  }
  return null;
}

// ---------- 일정 고르기 ----------
const timedOf = (day) => T.data.items
  .filter((i) => i.day_date === day && (i.category === "schedule" || isSpot(i)) && toMin(i.time) != null)
  .sort((a, b) => toMin(a.time) - toMin(b.time));

/** 그 시각에 하고 있던 일정 (없으면 직전 일정, 1시간 반 넘게 지났으면 날짜만) */
export function matchItem(date, min) {
  const list = timedOf(date);
  let best = null;
  for (const [k, i] of list.entries()) {
    const s = toMin(i.time);
    const end = toMin(i.end_time) ?? s + 30;
    // 시작 15분 전부터 ~ 다음 일정 시작 전까지 (마지막 일정은 끝나고 1시간 반까지)
    const until = list[k + 1] ? toMin(list[k + 1].time) - 15 : Math.max(end, s + 30) + 90;
    if (min >= s - 15 && min < Math.max(until, s + 1)) best = i; // 뒤 일정이 겹치면 더 늦게 시작한 쪽
  }
  return best;
}

const short = (n) => String(n || "").replace(/\s*[(（].*$/, "");

/** 여러 장 골라서 일정에 맞춰 올리기 */
export function sortAndUpload() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,video/*";
  input.multiple = true;
  input.addEventListener("change", async () => {
    const files = [...input.files];
    if (!files.length) return;
    toast("찍은 시각을 읽는 중…");
    const tripDays = new Set(days());
    const rows = [];
    for (const f of files) {
      const t = await takenAt(f);
      const inTrip = t && tripDays.has(t.date);
      const it = inTrip ? matchItem(t.date, t.min) : null;
      rows.push({ f, t, day: inTrip ? t.date : "", item: it?.id || "", url: URL.createObjectURL(f) });
    }
    rows.sort((a, b) => (a.day + toHHMM(a.t?.min ?? 0)).localeCompare(b.day + toHHMM(b.t?.min ?? 0)));
    review(rows);
  });
  input.click();
}

function options(row) {
  const groups = days().map((d) => {
    const items = timedOf(d);
    return `<optgroup label="${esc(dayLabel(d))}">
      <option value="day:${d}" ${row.day === d && !row.item ? "selected" : ""}>${esc(dayLabel(d))} · 일정 없이 날짜만</option>
      ${items.map((i) => `<option value="item:${i.id}" ${row.item === i.id ? "selected" : ""}>${esc(i.time)} ${esc(short(i.name))}</option>`).join("")}
    </optgroup>`;
  }).join("");
  return `<option value="" ${!row.day ? "selected" : ""}>여행 날짜 밖 · 날짜 없이</option>${groups}`;
}

function review(rows) {
  const matched = rows.filter((r) => r.item).length;
  const s = openSheet(`
    <p class="eyebrow">${icon("camera", 14)} 일정에 맞춰 올리기</p>
    <h2 class="sheet-title">${rows.length}개 중 ${matched}개를 일정에 붙였어요</h2>
    <p class="muted">찍은 시각으로 고른 거예요. 다르면 바꿔 주세요. <small>(<b>추정</b> = 사진에 촬영 시각이 없어 파일 시각으로 고른 것)</small></p>
    <ul class="sort-list">${rows.map((r, k) => `<li>
      ${r.f.type.startsWith("video/") ? `<video src="${r.url}#t=0.1" muted playsinline preload="metadata"></video>` : `<img src="${r.url}" alt="">`}
      <div class="grow"><small class="muted">${r.t ? `${esc(dayLabel(r.t.date))} ${toHHMM(r.t.min)}${r.t.sure ? "" : " · <b>추정</b>"}` : "시각 모름"}</small>
        <select class="input" data-row="${k}">${options(r)}</select></div></li>`).join("")}</ul>
    <button class="btn btn-ink btn-block" data-sort-go>${icon("upload", 18)} ${rows.length}개 올리기</button>`, {
    onClose: () => {
      rows.forEach((r) => URL.revokeObjectURL(r.url));
      closed();
    },
  });
  s.el.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-row]");
    if (!sel) return;
    const r = rows[Number(sel.dataset.row)];
    const [kind, v] = sel.value.split(":");
    r.item = kind === "item" ? v : "";
    r.day = kind === "item" ? T.data.items.find((i) => i.id === v)?.day_date || "" : kind === "day" ? v : "";
  });
  s.el.querySelector("[data-sort-go]").addEventListener("click", async (e) => {
    e.target.disabled = true;
    const by = await askName();
    let ok = 0;
    for (const [n, r] of rows.entries()) {
      try {
        const { path, kind } = await uploadFile(T.id, r.f, (p) => toast(`올리는 중 ${n + 1}/${rows.length} · ${Math.round(p * 100)}%`));
        await rpc("add_media", { p_trip: T.id, p_item: r.item || null, p_kind: kind, p_path: path, p_caption: null, p_by: by, p_day: r.day || null });
        ok++;
      } catch (err) {
        toast(`${r.f.name}: ${err.message}`);
        await new Promise((res) => setTimeout(res, 1800));
      }
    }
    closeSheet();
    toast(`${ok}개 올렸어요`);
    await reload();
  });
}
