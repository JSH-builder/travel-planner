/* 사진·영상을 휴대폰에 저장
 * - 갤럭시 앱: 안드로이드가 직접 받아 갤러리 '희희락락' 앨범에 저장 (큰 영상도 OK)
 * - 아이폰·웹: 파일을 받아 공유 창을 열어 줌 → '비디오 저장' / '이미지 저장' (안 되면 내려받기)
 */
import { bg } from "./native.js?v=2612082115";
import { driveFn } from "./drive.js?v=2612082115";
import { askYes } from "./ui.js?v=2612082115";
import { toast } from "./util.js?v=2612082115";

const EXT = { "video/mp4": "mp4", "video/quicktime": "mov", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };
const driveIdOf = (src) => decodeURIComponent((String(src).match(/__drive\/([^/?#]+)/) || [])[1] || "");

let busy = false;
/** 결과는 눌러서 닫는 창으로 (짧게 떴다 사라지는 안내는 놓치기 쉬움) */
function notice(msg) {
  const w = document.createElement("div");
  w.className = "ask-wrap open";
  w.innerHTML = `<div class="ask" role="alertdialog"><p></p><div class="ask-btns"><button class="btn btn-ink" type="button">확인</button></div></div>`;
  w.querySelector("p").innerText = msg;
  w.addEventListener("click", (e) => (e.target === w || e.target.closest("button")) && w.remove());
  document.body.appendChild(w);
}

/** 저장하는 동안 화면에 계속 보이는 진행 표시 */
function progress(title) {
  const w = document.createElement("div");
  w.className = "ask-wrap open";
  w.innerHTML = `<div class="ask" role="status"><p><span class="mini-spin"></span> <b></b><br><small>받는 중… <span data-p>시작</span></small></p></div>`;
  w.querySelector("b").textContent = title;
  document.body.appendChild(w);
  return { set: (t) => (w.querySelector("[data-p]").textContent = t), close: () => w.remove() };
}

export async function saveMedia(src, kind = "photo", base = "") {
  if (busy) return toast("저장하는 중이에요. 잠시만요");
  busy = true;
  try {
    await save(src, kind, base);
  } finally {
    busy = false;
  }
}

async function save(src, kind, base) {
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const name = `${(base || "희희락락").replace(/[\\/:*?"<>|]/g, " ").slice(0, 60)}_${stamp}_${Math.random().toString(36).slice(2, 6)}`;
  const mime0 = kind === "video" ? "video/mp4" : "image/jpeg";
  const plug = bg();
  if (plug?.saveUrl) {
    toast(kind === "video" ? "휴대폰에 저장하는 중… 영상은 1분쯤 걸려요" : "휴대폰에 저장하는 중…");
    const id = driveIdOf(src);
    let url = new URL(src, location.href).href;
    let auth = null;
    try {
      if (id) {
        const { access_token } = await driveFn({ action: "token" });
        url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`;
        auth = `Bearer ${access_token}`;
      }
      const bar = progress(kind === "video" ? "영상을 휴대폰에 저장하는 중" : "사진을 휴대폰에 저장하는 중");
      let sub = null;
      try {
        sub = await plug.addListener("saveProgress", (e) => bar.set(e.total > 0 ? `${Math.floor((e.done / e.total) * 100)}%` : `${Math.round(e.done / 1048576)}MB`));
      } catch {}
      let r;
      try {
        r = await plug.saveUrl({ url, auth, name: `${name}.${kind === "video" ? "mp4" : "jpg"}`, mime: mime0 });
      } finally {
        bar.close();
        sub?.remove?.();
      }
      notice(`저장했어요!
갤러리 → 앨범 → '희희락락'에 있어요${r?.video ? " (동영상)" : ""}`);
    } catch (e) {
      const old = e?.code === "UNIMPLEMENTED" || /not implemented/i.test(e?.message || "");
      notice(old ? "휴대폰 저장은 새 앱(희희락락.apk)을 설치해야 돼요" : `저장하지 못했어요
(${e?.message || e})`);
    }
    return;
  }
  // 아이폰·웹
  toast(kind === "video" ? "영상을 받는 중… (조금 걸려요)" : "사진을 받는 중…");
  let blob;
  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error();
    blob = await res.blob();
  } catch {
    return toast("파일을 받지 못했어요. 인터넷 연결을 확인해 주세요");
  }
  const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : mime0;
  const file = new File([blob], `${name}.${EXT[type] || (kind === "video" ? "mp4" : "jpg")}`, { type });
  if (navigator.canShare?.({ files: [file] })) {
    const share = () => navigator.share({ files: [file] });
    try {
      await share();
      return;
    } catch (e) {
      if (e?.name === "AbortError") return; // 사용자가 닫음
      // 받는 데 오래 걸리면 아이폰이 '버튼을 누른 뒤'로 보지 않아 막음 → 한 번 더 눌러 열기
      if (await askYes(kind === "video" ? "영상이 준비됐어요.\n열리는 창에서 '비디오 저장'을 누르세요" : "사진이 준비됐어요.\n열리는 창에서 '이미지 저장'을 누르세요", { ok: "저장하기", danger: false })) {
        try {
          await share();
        } catch (e2) {
          if (e2?.name !== "AbortError") toast("저장 창을 열지 못했어요");
        }
      }
      return;
    }
  }
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  notice("내려받기(Download) 폴더에 저장했어요");
}
