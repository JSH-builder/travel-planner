/* 안드로이드 앱 안에서 열렸을 때만: 사진·영상 고르기와 업로드를 안드로이드에 맡긴다 (앱을 닫아도 끝까지).
 * 웹(크롬·아이폰)에서는 bg()가 null → 기존 대기열(upload-queue.js)을 그대로 쓴다.
 */
export const inApp = () => !!window.Capacitor?.isNativePlatform?.();
export const bg = () => (inApp() ? window.Capacitor.Plugins?.BgUpload || window.Capacitor.registerPlugin?.("BgUpload") || null : null);
const cfg = () => window.TRAVEL_CONFIG || {};

function ownerKey() {
  try {
    return localStorage.getItem("ownerKey");
  } catch {
    return null;
  }
}

/** 고르기 → [{uri,name,mime,size,date,min,sure,thumb}] */
export async function nativePick() {
  const r = await bg().pick();
  return r?.files || [];
}

/** 안드로이드에 업로드 맡기기. items: nativePick 결과 + {trip,title,item,day,by} */
export async function nativeEnqueue(items) {
  const owner = ownerKey();
  if (!owner) throw new Error("앱에서는 계정 화면에서 '소유자 키로 로그인'을 한 번 해 주세요");
  const res = await bg().enqueue({ items, auth: { url: cfg().url, key: cfg().key, owner } });
  loop();
  return res;
}

// ---------- '올리는 중' 표시 (안드로이드 진행 상황을 3초마다) ----------
let bar = null;
let last = 0;
let timer = null;
async function tick() {
  timer = null;
  if (!bg() || document.hidden) return;
  let s = { pending: 0, running: 0, failed: 0 };
  try {
    s = await bg().status();
  } catch {}
  const left = (s.pending || 0) + (s.running || 0);
  bar ||= Object.assign(document.createElement("div"), { className: "upq-bar" });
  if (!bar.isConnected) document.body.appendChild(bar);
  bar.hidden = !left && !s.failed;
  bar.innerHTML = left
    ? `<span class="mini-spin"></span> 사진·영상 ${left}개 올리는 중 <small>앱을 닫아도 계속돼요</small>`
    : s.failed ? `${s.failed}개를 올리지 못했어요 <button type="button" data-bg-retry>다시 올리기</button>` : "";
  bar.querySelector("[data-bg-retry]")?.addEventListener("click", async () => {
    await bg().retryFailed();
    loop();
  });
  if (last && left < last) window.dispatchEvent(new Event("bg-uploaded"));
  last = left;
  if (left) timer = setTimeout(tick, 3000);
}
export function loop() {
  if (!timer) timer = setTimeout(tick, 300);
}
if (bg()) {
  loop();
  document.addEventListener("visibilitychange", () => !document.hidden && loop());
}
