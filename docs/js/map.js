/* 우리 지도: 데이트·여행에서 다녀온 곳을 지도 한 장에 (Leaflet + OpenStreetMap 지도, 무료) */
import { rpc } from "./api.js?v=2612080039";
import { icon } from "./icons.js?v=2612080039";
import { CATS, dayLabel, esc } from "./util.js?v=2612080039";
import { coordsOf } from "./geo.js?v=2612080039";

const $app = document.getElementById("app");
const LEAFLET = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/";
const COLOR = { date: "#ff4d2e", trip: "#3e63dd" };

function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return new Promise((ok, no) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = `${LEAFLET}leaflet.css`;
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = `${LEAFLET}leaflet.js`;
    s.onload = ok;
    s.onerror = () => no(new Error("지도를 불러오지 못했어요"));
    document.head.appendChild(s);
  });
}

let stopFlag = 0;
export function stopMap() {
  stopFlag++;
}

export async function ourMap() {
  const run = ++stopFlag;
  $app.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  let places;
  try {
    [places] = await Promise.all([rpc("our_places"), loadLeaflet()]);
  } catch (e) {
    $app.innerHTML = `<div class="page"><div class="empty"><p>${esc(e.message)}</p><a class="btn" href="#/">처음으로</a></div></div>`;
    return;
  }
  if (run !== stopFlag) return;
  let filter = "all";
  const count = (k) => places.filter((p) => k === "all" || p.kind === k).length;
  $app.innerHTML = `<div class="page map-page">
    <header class="page-head"><a class="icon-btn" href="#/" aria-label="처음 화면">${icon("back", 24)}</a>
      <div class="grow"><p class="eyebrow">OUR MAP</p><h1 class="display sm">우리 지도</h1></div></header>
    <p class="map-stat"><b>함께 간 곳 ${places.length}곳</b> <span class="muted">· 데이트 ${count("date")} · 여행 ${count("trip")}</span></p>
    <div class="seg seg-fill map-filter">${[["all", "전체"], ["date", "데이트"], ["trip", "여행"]].map(([k, l]) =>
      `<button class="${k === filter ? "on" : ""}" data-f="${k}">${l}</button>`).join("")}</div>
    <div class="our-map" id="our-map"></div>
    <p class="hint" data-geo hidden></p>
    <ul class="list map-list" data-list></ul>
  </div>`;
  const map = window.L.map("our-map", { zoomControl: false, attributionControl: true }).setView([37.55, 126.99], 11);
  window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  const layer = window.L.featureGroup().addTo(map);
  const linkOf = (p) => `#/trip/${p.trip}/${p.kind === "date" ? "memo" : "spots"}`;

  const draw = (fit) => {
    layer.clearLayers();
    const shown = places.filter((p) => filter === "all" || p.kind === filter);
    shown.filter((p) => p.lat != null).forEach((p) => {
      window.L.circleMarker([p.lat, p.lng], { radius: 8, weight: 2, color: "#fff", fillColor: COLOR[p.kind] || "#111", fillOpacity: 0.95 })
        .bindPopup(`<b>${esc(p.name)}</b><br><small>${esc(p.title)}${p.day ? ` · ${esc(dayLabel(p.day))}` : ""}</small><br>
          <a href="${linkOf(p)}">${p.kind === "date" ? "데이트 기록 보기" : "여행에서 보기"} ›</a>`)
        .addTo(layer);
    });
    if (fit && layer.getLayers().length) map.fitBounds(layer.getBounds().pad(0.2), { maxZoom: 14 });
    $app.querySelector("[data-list]").innerHTML = shown.map((p) => `<li><a href="${linkOf(p)}">
      <span class="map-dot" style="background:${COLOR[p.kind]}"></span>
      <span class="grow"><b>${esc(p.name)}</b><small>${esc(p.title)}${p.day ? ` · ${esc(dayLabel(p.day))}` : ""}${CATS[p.category] ? ` · ${esc(CATS[p.category].short)}` : ""}${p.lat == null ? " · 위치 찾는 중" : ""}</small></span>
      ${p.rating ? `<span class="mini-hearts">${icon("heart", 12, "fill")} ${p.rating}</span>` : ""}</a></li>`).join("")
      || `<li class="muted">아직 다녀온 곳이 없어요. 데이트·여행에서 '방문 체크'를 하면 여기에 쌓여요.</li>`;
  };
  draw(true);
  $app.querySelector(".map-filter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    filter = b.dataset.f;
    $app.querySelectorAll(".map-filter button").forEach((x) => x.classList.toggle("on", x === b));
    draw(true);
  });

  // 위치가 없는 곳은 지도 검색으로 찾아서 저장 (한 번 찾으면 다음부터 바로)
  const missing = places.filter((p) => p.lat == null).slice(0, 15);
  const geo = $app.querySelector("[data-geo]");
  for (const [k, p] of missing.entries()) {
    if (run !== stopFlag) return;
    geo.hidden = false;
    geo.textContent = `위치 찾는 중 ${k + 1}/${missing.length}…`;
    const item = { ...p, details: { address: p.address } };
    const trip = { destination: p.destination || p.area || "" };
    try {
      await coordsOf(item, trip, (lat, lng) => rpc("upsert_item", { p_trip: p.trip, p_item: { id: p.id, lat, lng } }).catch(() => {}));
    } catch {}
    if (item.lat != null) {
      p.lat = item.lat;
      p.lng = item.lng;
      if (run === stopFlag) draw(k === missing.length - 1);
    }
  }
  if (run === stopFlag && missing.length) {
    geo.textContent = places.some((p) => p.lat == null) ? "일부 장소는 위치를 못 찾았어요 (장소 이름에 동네를 넣으면 잘 찾아요)" : "";
    geo.hidden = !geo.textContent;
    draw(true);
  }
}
