/* 구글 로그인 (Supabase Auth) — 허락된 두 계정만 여행을 보고 고칠 수 있다.
 *
 * - 로그인: Supabase가 구글 로그인 화면으로 보내고, 돌아오면 주소 뒤(#access_token=...)에 토큰이 붙어 온다 → 저장
 * - 토큰은 1시간짜리. 만료 5분 전에 갱신 토큰으로 새로 받는다
 * - 허락 여부는 서버(my_account)가 판단 (app_members 표). 이 파일은 토큰만 다룬다
 */
const KEY = "sbSession";
const cfg = () => window.TRAVEL_CONFIG || {};

let session = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
})();

function save(s) {
  session = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {}
}

/** 로그인 토큰(만료 전이면). 화면 요청 머리글에 쓴다 */
export const accessToken = () => (session && session.expires_at * 1000 > Date.now() ? session.access_token : "");
export const signedIn = () => !!session?.refresh_token;
export const sessionEmail = () => session?.email || "";
export const tokenExp = () => (session?.expires_at || 0) * 1000;

/** 구글 로그인 화면으로 (돌아올 화면을 기억해 둔다) */
export function signIn(afterHash = location.hash) {
  try {
    sessionStorage.setItem("afterLogin", afterHash && !afterHash.includes("access_token") ? afterHash : "#/");
  } catch {}
  const back = location.origin + location.pathname;
  location.href = `${cfg().url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(back)}`;
}

export function signOut() {
  const t = accessToken();
  if (t) fetch(`${cfg().url}/auth/v1/logout`, { method: "POST", headers: { apikey: cfg().key, Authorization: `Bearer ${t}` } }).catch(() => {});
  save(null);
  try {
    localStorage.removeItem("acct");
  } catch {}
}

const emailOf = (jwt) => {
  try {
    return JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email || "";
  } catch {
    return "";
  }
};

/** 구글 로그인에서 돌아왔으면 토큰을 저장하고 원래 보던 화면 주소로 바꾼다. 처리했으면 true */
export function takeRedirect() {
  const h = location.hash;
  if (!h.includes("access_token=") && !h.includes("error_description=")) return false;
  const p = new URLSearchParams(h.slice(1));
  let back = "#/";
  try {
    back = sessionStorage.getItem("afterLogin") || "#/";
    sessionStorage.removeItem("afterLogin");
  } catch {}
  if (p.get("access_token")) {
    save({
      access_token: p.get("access_token"),
      refresh_token: p.get("refresh_token"),
      expires_at: Math.floor(Date.now() / 1000) + Number(p.get("expires_in") || 3600),
      email: emailOf(p.get("access_token")),
    });
  } else {
    try {
      sessionStorage.setItem("loginError", p.get("error_description") || "로그인하지 못했어요");
    } catch {}
  }
  history.replaceState(null, "", location.pathname + location.search + back);
  return true;
}

let refreshing = null;
/** 만료가 가까우면 새 토큰 받기 (여러 곳에서 동시에 불러도 한 번만) */
export function refresh(force = false) {
  if (!session?.refresh_token) return Promise.resolve(false);
  if (!force && session.expires_at * 1000 - Date.now() > 5 * 60 * 1000) return Promise.resolve(true);
  if (navigator.onLine === false) return Promise.resolve(false);
  refreshing ||= fetch(`${cfg().url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: cfg().key, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  })
    .then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.access_token) {
        save({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
          email: j.user?.email || emailOf(j.access_token) });
        return true;
      }
      if (r.status === 400 || r.status === 401) save(null); // 갱신 토큰이 무효 → 다시 로그인
      return false;
    })
    .catch(() => false)
    .finally(() => (refreshing = null));
  return refreshing;
}

// 앱을 켜 둔 동안 토큰을 늘 살아 있게
setInterval(() => refresh(), 60 * 1000);
document.addEventListener("visibilitychange", () => !document.hidden && refresh());
