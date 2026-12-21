// app.js — 화면 그리기와 입력 처리 (계산은 geo.js)
import { AIRPORTS } from './airports.js';
import {
  greatCircleKm, greatCirclePoints, mapStraightKm, mapStraightPoints,
  ellipsoidKm, ellipsoidPoints, altitudeFactor, nightLayers, sunAt, spaceView, rotationSpeedKmh, EARTH,
  flightHours, flightProfile, estimateFromActual, windProfile, bearing, fastestRoute, makeBlocked, fineMask, avoidRoute,
} from './geo.js';
import { createScene } from './scene.js';
import { createParticles, windPaths, windLayer } from './wind.js';
import { tripSummary, tripHTML, barrels } from './trip.js';
import { prepareCountries, drawCountryLabels } from './countries.js';
import { TYPHOONS, typhoonAt, lifeHours, closestHour, sweptCircles, circlesContain, drawTyphoon, tyTimeText } from './typhoon.js';
let COUNTRIES = null;

const $ = (id) => document.getElementById(id);
const km = (v) => `${Math.round(v).toLocaleString('ko-KR')} km`;
const signedKm = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v)).toLocaleString('ko-KR')} km`;
const hm = (h) => {
  let H = Math.floor(h), M = Math.round((h - H) * 60);
  if (M === 60) { H += 1; M = 0; }
  return `${H}시간 ${String(M).padStart(2, '0')}분`;
};
const minutes = (h) => `${h >= 0 ? '+' : '−'}${Math.abs(h * 60).toFixed(Math.abs(h * 60) < 10 ? 1 : 0)}분`;
const reversed = (pts) => pts.slice().reverse();

// 공항 목록: 한국어 이름이 있으면 그 이름, 없으면 도시 이름
const COUNTRY = (() => { try { return new Intl.DisplayNames(['ko'], { type: 'region' }); } catch { return null; } })();
const countryName = (cc) => { try { return (COUNTRY && COUNTRY.of(cc)) || cc; } catch { return cc; } };
const AP = AIRPORTS.map(([code, full, city, cc, lat, lon, ko]) => ({ code, full, city, cc, lat, lon, name: ko || city || full }));
const BY_CODE = new Map(AP.map((a) => [a.code, a]));
const apLabel = (a) => `${a.name} (${a.code}) · ${countryName(a.cc)}`;
// 노선 비교표에 넣을 대표 목적지
const TABLE_CODES = ['LAX', 'JFK', 'HNL', 'LHR', 'ZRH', 'CDG', 'HEL', 'DXB', 'SIN', 'SYD', 'NRT', 'GRU', 'JNB'];

const nowMonth = new Date().getMonth() + 1;
const state = { showWind: true, closed: false, zones: { ru: false, me: false, etc: false }, typhoon: { id: '', h: 0 }, routeMode: 'short', from: 'ICN', to: 'LAX', tas: 830, jet: 180, month: nowMonth, shape: 'wgs84', alt: 11, view: 'route', time: Date.now(), speed: 1 };
let ORIGIN = BY_CODE.get(state.from), DEST = BY_CODE.get(state.to);
let land = null;
const flight = { dir: 'round', leg: 'out', legBase: 0, ended: false, progress: 0, playing: true, duration: 45, departure: Date.now(), profile: null, waitUntil: 0 };
// 바람 입자: 세 그림(우주 장면·평면 지도·지구본)이 같은 입자를 함께 쓴다
const PARTS = createParticles(1600);
let WIND_NOW = null;
const windNow = () => WIND_NOW || (WIND_NOW = windFn());
const scene = createScene($('scene'), $('hud'), { windAt: windNow, parts: PARTS, show: () => state.showWind, tas: () => state.tas, barrels, closed: () => (state.closed ? CLOSED_FEATURES : null), countries: () => COUNTRIES, typhoon: (t) => { const ty = activeTyphoon(); return ty ? { ty, h: state.typhoon.h + flight.legBase + t } : null; }, unsafe: () => { const [a, b] = legDir() === 'out' ? [ORIGIN, DEST] : [DEST, ORIGIN]; return unsafePts(a, b); } });

// ---------- 입력 ----------
// 공항 고르기: 칸을 누르면 목록이 열리고, 글자를 치면 이름·도시·나라·코드로 걸러진다
const POPULAR = ['ICN','GMP','PUS','CJU','NRT','HND','KIX','PEK','PVG','HKG','TPE','SIN','BKK','DXB','LHR','CDG','FRA','ZRH','FCO','IST','JFK','LAX','SFO','SEA','ORD','HNL','YVR','SYD','GRU','JNB'];
const norm = (t) => String(t).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '');
const SEARCH = new Map(AP.map((a) => [a.code, norm(`${a.name} ${a.code} ${a.city} ${a.full} ${countryName(a.cc)} ${a.cc}`)]));
const codeFromInput = (v) => { const m = /\(([A-Z0-9]{3})\)/.exec(v) || /^\s*([A-Za-z]{3})\s*$/.exec(v); return m ? m[1].toUpperCase() : null; };
// 검색어가 없을 때 보여 줄 목록: 나라 가나다순, 나라 안에서는 공항 가나다순
const ko = (x, y) => x.localeCompare(y, 'ko');
const GROUPS = (() => {
  const m = new Map();
  for (const a of AP) { const c = countryName(a.cc); if (!m.has(c)) m.set(c, []); m.get(c).push(a); }
  return [...m.entries()].sort((x, y) => ko(x[0], y[0])).map(([country, list]) => ({ country, list: list.sort((x, y) => ko(x.name, y.name)) }));
})();
const BROWSE = GROUPS.flatMap((g) => g.list);
function matches(q) {
  const k = norm(q);
  if (!k) return BROWSE;
  const exact = [], starts = [], rest = [];
  for (const a of AP) {
    const t = SEARCH.get(a.code);
    if (!t.includes(k)) continue;
    if (a.code.toLowerCase() === k) exact.push(a);
    else if (norm(a.name).startsWith(k) || norm(a.city || '').startsWith(k)) starts.push(a);
    else rest.push(a);
  }
  const pop = (x) => x.sort((p, q) => (POPULAR.includes(q.code) - POPULAR.includes(p.code)));
  return pop(exact).concat(pop(starts), pop(rest));
}
function setAirports(from, to) {
  if (from && BY_CODE.has(from)) state.from = from;
  if (to && BY_CODE.has(to)) state.to = to;
  if (state.from === state.to) { $('from').value = apLabel(ORIGIN); $('to').value = apLabel(DEST); return; }
  ORIGIN = BY_CODE.get(state.from); DEST = BY_CODE.get(state.to);
  $('from').value = apLabel(ORIGIN); $('to').value = apLabel(DEST);
  resetGlobe(); update(); restartFlight();
}
for (const id of ['from', 'to']) {
  const input = $(id), list = $(id + 'List');
  let items = [], active = 0;
  const current = () => (id === 'from' ? ORIGIN : DEST);
  const choose = (a) => { close(); id === 'from' ? setAirports(a.code, null) : setAirports(null, a.code); input.blur(); };
  const row = (a, i) => `<li data-i="${i}" class="${i === active ? 'on' : ''}${a.code === current().code ? ' cur' : ''}"><b>${a.name}</b> <span class="code">${a.code}</span><small>${a.full.replace(/</g, '&lt;')}</small></li>`;
  const render = () => {
    if (!norm(input.value)) {
      // 검색어 없음: 나라별로 묶은 전체 목록
      items = BROWSE;
      let i = 0;
      list.innerHTML = GROUPS.map((g) => `<li class="grp">${g.country} <span>${g.list.length}</span></li>` + g.list.map((a) => row(a, i++)).join('')).join('');
      list.hidden = false;
      const el = list.querySelector('li.on'); if (el) el.scrollIntoView({ block: 'nearest' });
      return;
    }
    const all = matches(input.value);
    items = all.slice(0, 80);
    active = Math.min(active, Math.max(0, items.length - 1));
    list.innerHTML = items.length
      ? items.map((a, i) => `<li data-i="${i}" class="${i === active ? 'on' : ''}${a.code === current().code ? ' cur' : ''}"><b>${a.name}</b> <span class="code">${a.code}</span><small>${countryName(a.cc)} · ${a.full.replace(/</g, '&lt;')}</small></li>`).join('') +
        (all.length > items.length ? `<li class="more">${all.length - items.length}곳 더 있음 · 이름이나 코드를 더 입력하세요</li>` : '')
      : '<li class="more">찾는 공항이 없어요. 도시 이름(영어도 가능)이나 3글자 코드로 검색해 보세요</li>';
    list.hidden = false;
    const el = list.querySelector('li.on'); if (el) el.scrollIntoView({ block: 'nearest' });
  };
  const close = () => { list.hidden = true; };
  input.addEventListener('focus', () => { input.value = ''; input.placeholder = apLabel(current()) + ' — 검색하거나 목록에서 고르기'; active = Math.max(0, BROWSE.indexOf(current())); render(); const el = list.querySelector('li.on'); if (el) list.scrollTop = el.offsetTop - 60; });
  input.addEventListener('input', () => { active = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { active = Math.min(items.length - 1, active + 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); render(); e.preventDefault(); }
    else if (e.key === 'Enter') { const c = codeFromInput(input.value); const a = (c && BY_CODE.get(c)) || items[active]; if (a) choose(a); e.preventDefault(); }
    else if (e.key === 'Escape') { input.blur(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { close(); input.value = apLabel(current()); }, 150));
  list.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choose(items[+li.dataset.i]); } });
}
$('swap').addEventListener('click', () => { const f = state.from; state.from = state.to; state.to = f; setAirports(state.from, state.to); });
$('month').value = String(state.month);
$('month').addEventListener('change', (e) => { state.month = +e.target.value; update(); });
$('tas').addEventListener('input', (e) => { state.tas = +e.target.value; update(); });
$('wind').addEventListener('input', (e) => { state.jet = +e.target.value; update(); });
$('alt').addEventListener('input', (e) => { state.alt = +e.target.value; update(); });
document.querySelectorAll('input[name=shape]').forEach((r) => r.addEventListener('change', (e) => { state.shape = e.target.value; update(); }));
document.querySelectorAll('input[name=view]').forEach((r) => r.addEventListener('change', (e) => { state.view = e.target.value; drawGlobe(); }));
['outH', 'outM', 'backH', 'backM', 'taxi'].forEach((id) => $(id).addEventListener('input', updateEstimate));

// 비행 장면 조절
$('play').addEventListener('click', () => { flight.playing = !flight.playing; if (flight.playing && (flight.ended || flight.progress >= 1)) restartFlight(); syncPlay(); });
$('restart').addEventListener('click', () => { restartFlight(); flight.playing = true; syncPlay(); });
$('follow').addEventListener('click', () => scene.follow());
// 전체화면: 브라우저 전체화면이 막혀 있으면(예: 다른 페이지 안에 들어간 경우) 창 전체를 덮는 방식으로
const stageEl = document.querySelector('.stage');
const isFull = () => document.fullscreenElement === stageEl || stageEl.classList.contains('fakefull');
function syncFull() { $('fullscreen').textContent = isFull() ? '✕ 전체화면 끝내기' : '⛶ 전체화면'; drawScene(); }
$('fullscreen').addEventListener('click', async () => {
  if (isFull()) {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    stageEl.classList.remove('fakefull');
  } else {
    try { await stageEl.requestFullscreen(); } catch { stageEl.classList.add('fakefull'); }
  }
  syncFull();
});
document.addEventListener('fullscreenchange', syncFull);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stageEl.classList.contains('fakefull')) { stageEl.classList.remove('fakefull'); syncFull(); } });
// 실제 태풍 불러오기
$('tyPick').innerHTML = '<option value="">불러오지 않음</option>' + TYPHOONS.map((t) => `<option value="${t.id}">${t.name} (${t.year}년 제${t.no}호)</option>`).join('');
function syncTyphoonUI() {
  const ty = activeTyphoon();
  $('tyTimeRow').hidden = !ty;
  if (!ty) { $('tyInfo').innerHTML = ''; return; }
  $('tyTime').max = lifeHours(ty); $('tyTime').value = Math.round(state.typhoon.h);
  const s = typhoonAt(ty, state.typhoon.h);
  $('tyInfo').innerHTML = `${ty.desc}. <b>${tyTimeText(s.time)}</b>의 태풍을 지금 출발하는 비행에 겹쳐 놓았습니다 (그 뒤로 실제와 똑같이 움직임) · 최대풍속 ${Math.round(s.wind * 0.514)} m/s · 폭풍 반경 ${Math.round(s.dangerKm)} km`
    + `<br>가까운 노선: <button type="button" data-to="OKA">오키나와</button> <button type="button" data-to="TPE">타이베이</button> <button type="button" data-to="FUK">후쿠오카</button> <button type="button" data-to="KIX">오사카</button> <button type="button" data-to="GUM">괌</button> <button type="button" data-to="MNL">마닐라</button>`;
  $('tyInfo').querySelectorAll('button[data-to]').forEach((b) => (b.onclick = () => setAirports(null, b.dataset.to)));
}
$('tyPick').addEventListener('change', (e) => {
  state.typhoon.id = e.target.value;
  const ty = activeTyphoon();
  if (ty) {
    state.typhoon.h = Math.max(0, closestHour(ty, ORIGIN) - 24); // 출발 공항에 가장 가까이 오기 하루 전
    // 지금 노선이 태풍을 만나지 않으면, 태풍이 가로막는 가까운 노선으로 바꿔서 우회가 바로 보이게
    const meets = (d) => { const T = greatCircleKm(ORIGIN, d) / state.tas; return shapePoints(ORIGIN, d, 120).some((p) => circlesContain(sweptCircles(ty, state.typhoon.h, state.typhoon.h + T + 0.5))(lonN(p.lon), p.lat)); };
    if (!meets(DEST)) {
      const pick = ['OKA', 'TPE', 'FUK', 'KIX', 'NRT', 'MNL', 'GUM', 'HKG', 'PVG'].map((c) => BY_CODE.get(c)).find((d) => d && d.code !== ORIGIN.code && meets(d));
      if (pick) { syncTyphoonUI(); setAirports(null, pick.code); return; }
    }
  }
  syncTyphoonUI(); applyZones(); update(); restartFlight();
});
let tyTimer = 0;
$('tyTime').addEventListener('input', (e) => {
  state.typhoon.h = +e.target.value; syncTyphoonUI();
  clearTimeout(tyTimer); tyTimer = setTimeout(() => { applyZones(); update(); restartFlight(); }, 250);
});
for (const [id, z] of [['closed', 'ru'], ['closedME', 'me'], ['closedEtc', 'etc']]) {
  $(id).addEventListener('change', (e) => { state.zones[z] = e.target.checked; applyZones(); update(); restartFlight(); });
}
$('showWind').addEventListener('change', (e) => { state.showWind = e.target.checked; drawFlat(); drawGlobe(); drawScene(); });
document.querySelectorAll('input[name=rmode]').forEach((r) => r.addEventListener('change', (e) => { state.routeMode = e.target.value; buildProfile(); restartFlight(); }));
scene.onModeChange((m) => { $('follow').disabled = m === 'follow'; });
$('dur').addEventListener('change', (e) => { flight.duration = +e.target.value; });
$('scrub').addEventListener('input', (e) => { flight.progress = +e.target.value / 1000; drawScene(); });
document.querySelectorAll('input[name=dir]').forEach((r) => r.addEventListener('change', (e) => { flight.dir = e.target.value; buildProfile(); restartFlight(); }));
function syncPlay() { $('play').textContent = flight.playing ? '일시정지' : '재생'; }
function restartFlight() {
  flight.progress = 0; flight.departure = state.time; flight.waitUntil = 0; flight.ended = false; flight.legBase = 0;
  if (flight.dir === 'round') flight.leg = 'out';
  $('endcard').hidden = true;
  buildProfile(); drawScene();
}
const legDir = () => (flight.dir === 'round' ? flight.leg : flight.dir);
function profileFor(a, b, closed = state.closed) {
  if (state.routeMode === 'fast') return ((closed && closedFor(a, b)) || openFor(a, b)).profile;
  const segKm = state.shape === 'wgs84' ? ellipsoidKm : greatCircleKm;
  return flightProfile(shortPts(a, b, 300, closed), state.tas, windFn(), segKm, altitudeFactor(state.alt));
}
// 왕복 정리 (지금 고른 경로 방식으로)
function tripNow(closed = state.closed) {
  const po = profileFor(ORIGIN, DEST, closed), pb = profileFor(DEST, ORIGIN, closed);
  return tripSummary([
    { name: '가는 편', from: ORIGIN, to: DEST, hours: po.total, km: po.totalKm },
    { name: '오는 편', from: DEST, to: ORIGIN, hours: pb.total, km: pb.totalKm },
  ]);
}
// 영공이 닫혀 있고 실제로 돌아가는 노선이면, 우회 전(영공 열림)과 비교할 정리도 함께
function tripOpts() {
  if (!(state.closed && BLOCKED)) return {};
  const before = tripNow(false), after = tripNow(true);
  return Math.abs(after.total.hours - before.total.hours) > 1 / 60 ? { compare: before, compareLabel: zoneNames().join(', ') } : {};
}
function showEnd() {
  const el = $('endcard');
  el.innerHTML = `<div class="endinner">${tripHTML(tripNow(), { title: `비행 종료 · ${ORIGIN.name} ⇄ ${DEST.name} 왕복`, button: true, ...tripOpts() })}</div>`;
  el.hidden = false;
  el.scrollTop = 0;
  $('again').onclick = () => { restartFlight(); flight.playing = true; syncPlay(); };
}
function buildProfile() {
  const [a, b] = legDir() === 'out' ? [ORIGIN, DEST] : [DEST, ORIGIN];
  flight.profile = profileFor(a, b);
}
function drawScene() {
  if (!flight.profile) return;
  const label = (legDir() === 'out' ? `${ORIGIN.name} → ${DEST.name}` : `${DEST.name} → ${ORIGIN.name}`) + (flight.dir === 'round' ? (flight.leg === 'out' ? ' · 왕복 1/2 가는 편' : ' · 왕복 2/2 오는 편') : '');
  scene.draw(flight.profile, flight.progress, flight.departure, label);
  if (document.activeElement !== $('scrub')) $('scrub').value = Math.round(flight.progress * 1000);
}

// 시간 조절
const toLocalInput = (ms) => {
  const d = new Date(ms + 9 * 3600000); // 한국 시간(UTC+9)으로 표시
  return d.toISOString().slice(0, 16);
};
$('when').addEventListener('change', (e) => {
  if (!e.target.value) return;
  state.time = Date.parse(e.target.value + ':00+09:00');
  drawTime(true);
});
$('now').addEventListener('click', () => { state.time = Date.now(); $('speed').value = '1'; state.speed = 1; drawTime(true); });
$('speed').addEventListener('change', (e) => { state.speed = +e.target.value; });

const windFn = () => windProfile(state.jet, state.month);
const shapeKm = (a, b) => (state.shape === 'wgs84' ? ellipsoidKm(a, b) : greatCircleKm(a, b));
const shapePoints = (a, b, n) => (state.shape === 'wgs84' ? ellipsoidPoints(a, b, n) : greatCirclePoints(a, b, n));

// 가장 빠른 길 (설정이 같으면 다시 계산하지 않음)
const fastCache = new Map();
function openFor(a, b) {
  const key = ['open', a.code, b.code, state.tas, state.jet, state.month, state.alt].join('|');
  if (!fastCache.has(key)) {
    if (fastCache.size > 600) fastCache.clear();
    fastCache.set(key, fastestRoute(a, b, state.tas, windFn(), altitudeFactor(state.alt)));
  }
  return fastCache.get(key);
}
// 닫힌 영공
let CLOSED_FEATURES = null, BLOCKED = null, ZONE_KEY = '', ZONE_FEATS = null, LEGS = null, TY_RAW = null;
// 실제로 지나가기 어려운 하늘 (2026년 12월 기준, 나라 전체로 단순화)
const ZONES = {
  ru: { name: '러시아·우크라이나·벨라루스', ids: ['643', '804', '112'] },
  me: { name: '이란·이라크·시리아·레바논', ids: ['364', '368', '760', '422'] },
  etc: { name: '예멘·수단·리비아·아프가니스탄', ids: ['887', '729', '434', '004'] },
};
const BLOCKED_CACHE = new Map(), MASK_CACHE = new Map();
const zoneNames = () => Object.keys(ZONES).filter((z) => state.zones[z]).map((z) => ZONES[z].name).concat(activeTyphoon() ? [`태풍 ${activeTyphoon().name}`] : []);
function activeTyphoon() { return TYPHOONS.find((t) => t.id === state.typhoon.id) || null; }
// 왕복하는 동안(가는 편 + 2시간 + 오는 편) 태풍이 지나갈 위험 구역
function typhoonWindow() {
  if (!activeTyphoon()) return 0;
  return Math.ceil(openFor(ORIGIN, DEST).hours + 2 + openFor(DEST, ORIGIN).hours);
}
function applyZones() {
  const on = Object.keys(ZONES).filter((z) => state.zones[z]);
  const ty = activeTyphoon();
  state.closed = on.length > 0 || !!ty;
  LEGS = null; TY_RAW = null;
  // 태풍: 가는 편은 [출발, 도착], 오는 편은 [도착 + 2시간, 다시 도착] 동안 태풍이 지나갈 자리만 피함
  const To = ty ? openFor(ORIGIN, DEST).hours : 0, Tb = ty ? openFor(DEST, ORIGIN).hours : 0, h = state.typhoon.h;
  ZONE_KEY = on.join('+') + (ty ? `|ty:${ty.id}:${Math.round(h)}:${ORIGIN.code}-${DEST.code}` : '');
  if (!ZONE_FEATS) { BLOCKED = null; CLOSED_FEATURES = null; return; }
  const feats = on.flatMap((z) => ZONES[z].ids.map((id) => ZONE_FEATS.get(id)).filter(Boolean));
  CLOSED_FEATURES = { type: 'FeatureCollection', features: feats.map((f) => f.feature) };
  if (!state.closed) { BLOCKED = null; return; }
  // 나라를 감싸는 네모(경계 상자) 밖이면 바로 '아님'으로 처리해서 빠르게
  const insideOf = (fs) => (lon, lat) => fs.some((f) => lat >= f.b[0][1] && lat <= f.b[1][1]
    && (f.b[0][0] <= f.b[1][0] ? lon >= f.b[0][0] && lon <= f.b[1][0] : lon >= f.b[0][0] || lon <= f.b[1][0])
    && d3.geoContains(f.feature, [lon, lat]));
  const zin = insideOf(feats);
  // 묶음마다 촘촘한 격자를 한 번만 만들고, 켠 묶음끼리 합침
  const zoneMask = () => {
    const masks = on.map((z) => {
      if (!MASK_CACHE.has(z)) MASK_CACHE.set(z, fineMask(insideOf(ZONES[z].ids.map((id) => ZONE_FEATS.get(id)).filter(Boolean))));
      return MASK_CACHE.get(z);
    });
    if (!masks.length) return null;
    const u = masks[0].slice(); for (const m of masks.slice(1)) for (let i = 0; i < u.length; i++) u[i] |= m[i];
    return u;
  };
  const build = (key, tyIn) => {
    if (!BLOCKED_CACHE.has(key)) {
      if (BLOCKED_CACHE.size > 30) BLOCKED_CACHE.clear();
      const zm = zoneMask();
      let mask;
      if (tyIn) { mask = fineMask(tyIn); if (zm) for (let i = 0; i < mask.length; i++) mask[i] |= zm[i]; } else mask = zm;
      BLOCKED_CACHE.set(key, makeBlocked((lon, lat) => zin(lon, lat) || (tyIn ? tyIn(lon, lat) : false), mask));
    }
    return BLOCKED_CACHE.get(key);
  };
  if (!ty) { BLOCKED = build(ZONE_KEY, null); return; }
  // 공항 주변 150km는 열어 둠 (태풍이 공항 가까이 와도 출발·도착은 할 수 있다고 보고 계산, 대신 경고를 띄움)
  const near = (lon, lat) => [ORIGIN, DEST].some((p) => d3.geoDistance([lon, lat], [p.lon, p.lat]) * 6371 < 150);
  const legIn = (h0, h1) => { const c = circlesContain(sweptCircles(ty, h0, h1)); return (lon, lat) => !near(lon, lat) && c(lon, lat); };
  TY_RAW = circlesContain(sweptCircles(ty, h, h + To + 2 + Tb));
  LEGS = { out: build(ZONE_KEY + '|out', legIn(h, h + To + 0.5)), back: build(ZONE_KEY + '|back', legIn(h + To + 2, h + To + 2 + Tb + 0.5)) };
  BLOCKED = LEGS.out;
}
// 방향마다 피해야 할 하늘 (태풍은 시간에 따라 움직이므로 가는 편과 오는 편이 다름)
const blockedFor = (a) => (LEGS ? (a.code === ORIGIN.code ? LEGS.out : LEGS.back) : BLOCKED);
function closedFor(a, b) {
  const BL = blockedFor(a);
  if (!BL) return null;
  const key = ['closed', ZONE_KEY, a.code, b.code, state.tas, state.jet, state.month, state.alt].join('|');
  if (!fastCache.has(key)) {
    // 영공이 열려 있을 때의 가장 빠른 길이 닫힌 하늘을 지나지 않으면 그 길을 그대로 쓴다
    const open = openFor(a, b);
    const free = open.points.every((p) => !BL.contains(((p.lon + 540) % 360) - 180, p.lat));
    fastCache.set(key, free ? open : (avoidRoute(a, b, state.tas, windFn(), altitudeFactor(state.alt), BL) || 'none'));
  }
  const r = fastCache.get(key);
  return r === 'none' ? null : r;
}
// 닫힌 하늘을 지나는지
const lonN = (lon) => ((lon + 540) % 360) - 180;
const crosses = (pts, BL = BLOCKED) => !!BL && pts.some((p) => BL.contains(lonN(p.lon), p.lat));
// 영공이 닫혔을 때의 최단 경로: 닫힌 하늘을 지나면, 바람이 없다고 보고(= 거리만 따져서) 돌아가는 가장 짧은 길
function shortPts(a, b, n = 200, closed = state.closed) {
  const pts = shapePoints(a, b, n);
  const BL = blockedFor(a);
  if (!(closed && BL)) return pts;
  const key = ['short', ZONE_KEY, a.code, b.code, state.alt, state.tas].join('|');
  if (!fastCache.has(key)) {
    fastCache.set(key, crosses(pts, BL) ? (avoidRoute(a, b, state.tas, () => 0, altitudeFactor(state.alt), BL) || 'free') : 'free');
  }
  const r = fastCache.get(key);
  return r === 'free' ? pts : r.points;
}
// 위험한 하늘을 피하지 않았을 때의 길 (비교용): 지금 경로 방식 그대로, 닫힌 하늘을 무시하고 계산
function unsafePts(a, b) {
  if (!(state.closed && BLOCKED)) return null;
  const p = state.routeMode === 'fast' ? openFor(a, b).points : shapePoints(a, b, 200);
  return crosses(p, blockedFor(a)) ? p : null;
}
// 지금 규칙(영공 닫힘/열림)에서의 가장 빠른 길
function fastFor(a, b) {
  return (state.closed && closedFor(a, b)) || openFor(a, b);
}

// 한 노선의 모든 숫자
function routeNumbers(dest, origin = ORIGIN) {
  const pts = shapePoints(origin, dest, 120);
  const f = altitudeFactor(state.alt);
  const segKm = state.shape === 'wgs84' ? ellipsoidKm : greatCircleKm;
  const w = windFn();
  const out = flightHours(pts, state.tas, w, segKm, f);
  const back = flightHours(reversed(pts), state.tas, w, segKm, f);
  const sphere = greatCircleKm(origin, dest);
  const ell = ellipsoidKm(origin, dest);
  const surface = state.shape === 'wgs84' ? ell : sphere;
  return { pts, sphere, ell, map: mapStraightKm(origin, dest), surface, flown: surface * f, out, back };
}

// ---------- 지도 ----------
const flat = d3.select('#flat');
const globe = d3.select('#globe');
const flatProj = d3.geoMercator();
const globeProj = d3.geoOrthographic().scale(175).translate([200, 200]).clipAngle(90);
let routeRotation = [0, 0, 0];

function resetGlobe() {
  const d = DEST;
  const mid = greatCirclePoints(ORIGIN, d, 2)[1];
  routeRotation = [-mid.lon, -mid.lat * 0.8, 0];
}

globe.call(d3.drag().on('drag', (e) => {
  if (state.view !== 'route') return;
  routeRotation = [routeRotation[0] + e.dx * 0.4, Math.max(-90, Math.min(90, routeRotation[1] - e.dy * 0.4)), 0];
  drawGlobe();
}));

const asLine = (pts) => ({ type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) });
function drawNight(g, path, sun, total, step = 1) {
  for (const l of nightLayers(sun, total, 80, 99, step)) g.append('path').datum(l.shape).attr('d', path).attr('fill', '#0b1a33').attr('opacity', l.a);
}
const nightCircle = (sun) => d3.geoCircle().center([sun.lon + 180, -sun.lat]).radius(90)();

let flatWind = null, globeWind = null;
function drawWindLayers() {
  if (!state.showWind) return;
  const w = windNow();
  if (flatWind) flatWind.set(windPaths(PARTS, w, flatProj, null, [640, 400]));
  if (globeWind) {
    const r = globeProj.rotate(), c = [-r[0], -r[1]];
    globeWind.set(windPaths(PARTS, w, globeProj, (lo, la) => d3.geoDistance([lo, la], c) < Math.PI / 2 - 0.02, null));
  }
}

function drawFlat() {
  const d = DEST;
  const gc = shortPts(ORIGIN, d, 200);
  // 경로마다 경도를 ±360° 맞춰서 날짜변경선 근처에서도 같은 쪽에 그려지게 함
  const meanLon = (pts) => d3.mean(pts, (p) => p.lon);
  const ref = meanLon(gc);
  const align = (pts) => { const k = Math.round((meanLon(pts) - ref) / 360); return pts.map((p) => ({ lat: p.lat, lon: p.lon - 360 * k })); };
  const st = align(mapStraightPoints(ORIGIN, d));
  const fo = align(fastFor(ORIGIN, d).points), fb = align(fastFor(d, ORIGIN).points);
  const un = unsafePts(ORIGIN, d), uo = un ? align(un) : null;
  const all = gc.concat(st, fo, fb, uo || []);
  const centerLon = (d3.min(all, (p) => p.lon) + d3.max(all, (p) => p.lon)) / 2;
  flatProj.rotate([-centerLon, 0]).center([0, 0]);
  flatProj.fitExtent([[40, 40], [600, 360]], { type: 'MultiPoint', coordinates: all.map((p) => [p.lon, p.lat]) });
  const path = d3.geoPath(flatProj);
  const toXY = (pts) => d3.line()(pts.map((p) => flatProj([p.lon, p.lat])));

  flat.selectAll('*').remove();
  flat.append('rect').attr('width', 640).attr('height', 400).attr('fill', 'var(--sea)').attr('rx', 10);
  flat.append('path').datum(d3.geoGraticule10()).attr('d', path).attr('fill', 'none').attr('stroke', '#cfd8e3').attr('stroke-width', 0.6);
  if (land) flat.append('path').datum(land).attr('d', path).attr('fill', 'var(--land)');
  if (CLOSED_FEATURES && state.closed) flat.append('path').datum(CLOSED_FEATURES).attr('d', path).attr('fill', 'var(--rose)').attr('opacity', 0.35).attr('stroke', 'var(--rose)').attr('stroke-width', 1);
  if (COUNTRIES) flat.append('path').datum(COUNTRIES.borders).attr('d', path).attr('fill', 'none').attr('stroke', '#8f8572').attr('stroke-width', 0.6).attr('stroke-linejoin', 'round');
  if (activeTyphoon()) drawTyphoon(flat, flatProj, path, activeTyphoon(), state.typhoon.h, typhoonWindow());
  drawNight(flat.append('g').attr('class', 'night'), path, sunAt(new Date(state.time)), 0.32, 0.5);
  flatWind = state.showWind ? windLayer(flat, { width: 1.3 }) : null;
  flat.append('path').attr('d', toXY(st)).attr('fill', 'none').attr('stroke', 'var(--red)').attr('stroke-width', 2.5).attr('stroke-dasharray', '6 5');
  flat.append('path').attr('d', toXY(gc)).attr('fill', 'none').attr('stroke', 'var(--blue)').attr('stroke-width', 3);
  flat.append('path').attr('d', toXY(fb)).attr('fill', 'none').attr('stroke', 'var(--green)').attr('stroke-width', 3).attr('stroke-dasharray', '2 6').attr('stroke-linecap', 'round');
  flat.append('path').attr('d', toXY(fo)).attr('fill', 'none').attr('stroke', 'var(--orange)').attr('stroke-width', 3);
  if (uo) {
    flat.append('path').attr('d', toXY(uo)).attr('fill', 'none').attr('stroke', 'var(--violet)').attr('stroke-width', 2.8).attr('stroke-dasharray', '9 5');
    const m = flatProj([uo[Math.floor(uo.length / 2)].lon, uo[Math.floor(uo.length / 2)].lat]);
    flat.append('text').attr('x', m[0]).attr('y', m[1] - 9).attr('text-anchor', 'middle').attr('font-size', 12).attr('font-weight', 700)
      .attr('fill', 'var(--violet)').attr('paint-order', 'stroke').attr('stroke', '#fff').attr('stroke-width', 3).text('피하지 않으면 (위험)');
  }
  drawWindLayers();
  if (COUNTRIES) drawCountryLabels(flat, COUNTRIES, flatProj, { box: [640, 400], size: 11, avoid: airportBoxes(flatProj, d, 640) });
  drawAirports(flat, flatProj, d);
}

function updateFlatNight() {
  const g = flat.select('g.night'); g.selectAll('*').remove(); drawNight(g, d3.geoPath(flatProj), sunAt(new Date(state.time)), 0.32, 0.5);
}

function drawGlobe() {
  const d = DEST;
  const sun = sunAt(new Date(state.time));
  const rot = state.view === 'space' ? spaceView(sun) : routeRotation;
  globeProj.rotate(rot);
  const path = d3.geoPath(globeProj);
  globe.selectAll('*').remove();
  if (state.view === 'space') globe.append('rect').attr('width', 400).attr('height', 400).attr('rx', 10).attr('fill', '#0e1726');
  globe.append('path').datum({ type: 'Sphere' }).attr('d', path).attr('fill', 'var(--sea)').attr('stroke', '#b9c4d2');
  globe.append('path').datum(d3.geoGraticule10()).attr('d', path).attr('fill', 'none').attr('stroke', '#cfd8e3').attr('stroke-width', 0.6);
  if (land) globe.append('path').datum(land).attr('d', path).attr('fill', 'var(--land)');
  if (CLOSED_FEATURES && state.closed) globe.append('path').datum(CLOSED_FEATURES).attr('d', path).attr('fill', 'var(--rose)').attr('opacity', 0.35).attr('stroke', 'var(--rose)').attr('stroke-width', 1);
  if (COUNTRIES) globe.append('path').datum(COUNTRIES.borders).attr('d', path).attr('fill', 'none').attr('stroke', '#8f8572').attr('stroke-width', 0.5).attr('stroke-linejoin', 'round');
  if (activeTyphoon()) drawTyphoon(globe, globeProj, path, activeTyphoon(), state.typhoon.h, typhoonWindow(), { label: false, visible: (lo, la) => d3.geoDistance([lo, la], [-rot[0], -rot[1]]) < Math.PI / 2 });
  drawNight(globe.append('g'), path, sun, 0.4);
  globeWind = state.showWind ? windLayer(globe, { width: 1.2 }) : null;
  drawWindLayers();
  globe.append('path').datum({ type: 'LineString', coordinates: [[-180, 0], [-90, 0], [0, 0], [90, 0], [180, 0]] }).attr('d', path).attr('fill', 'none').attr('stroke', '#e0a030').attr('stroke-width', 1);
  globe.append('path').datum(asLine(mapStraightPoints(ORIGIN, d, 400))).attr('d', path).attr('fill', 'none').attr('stroke', 'var(--red)').attr('stroke-width', 2.5).attr('stroke-dasharray', '6 5');
  globe.append('path').datum(asLine(shortPts(ORIGIN, d, 200))).attr('d', path).attr('fill', 'none').attr('stroke', 'var(--blue)').attr('stroke-width', 3);
  globe.append('path').datum(asLine(fastFor(d, ORIGIN).points)).attr('d', path).attr('fill', 'none').attr('stroke', 'var(--green)').attr('stroke-width', 3).attr('stroke-dasharray', '2 6').attr('stroke-linecap', 'round');
  globe.append('path').datum(asLine(fastFor(ORIGIN, d).points)).attr('d', path).attr('fill', 'none').attr('stroke', 'var(--orange)').attr('stroke-width', 3);
  const gun = unsafePts(ORIGIN, d);
  if (gun) globe.append('path').datum(asLine(gun)).attr('d', path).attr('fill', 'none').attr('stroke', 'var(--violet)').attr('stroke-width', 2.5).attr('stroke-dasharray', '8 5');
  if (COUNTRIES) {
    const gc = [-rot[0], -rot[1]];
    drawCountryLabels(globe, COUNTRIES, globeProj, { size: 10, visible: (lo, la) => d3.geoDistance([lo, la], gc) < Math.PI / 2 - 0.35, avoid: airportBoxes(globeProj, d, 400, rot) });
  }
  drawAirports(globe, globeProj, d, rot);
  if (state.view === 'space') drawAxisAndSun(sun);
  $('viewNote').textContent = state.view === 'space'
    ? '공전 궤도면 옆에서 본 지구입니다. 태양은 오른쪽에 있고, 자전축(점선)은 궤도면에 대해 23.44° 기울어져 있습니다. 시간을 빠르게 흘려 자전과 계절 변화를 보세요.'
    : '주황색 선은 적도, 어두운 부분은 지금 밤인 지역입니다.';
}

function drawAxisAndSun(sun) {
  const c = [200, 200];
  const np = globeProj([0, 90]);
  const dx = np[0] - c[0], dy = np[1] - c[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, L = 215;
  globe.append('line').attr('x1', c[0] - ux * L).attr('y1', c[1] - uy * L).attr('x2', c[0] + ux * L).attr('y2', c[1] + uy * L)
    .attr('stroke', '#fff').attr('stroke-width', 1.5).attr('stroke-dasharray', '5 4');
  globe.append('text').attr('x', c[0] + ux * 192 + 6).attr('y', c[1] + uy * 192).attr('fill', '#fff').attr('font-size', 13).text('북극 · 자전축');
  globe.append('circle').attr('cx', 386).attr('cy', 200).attr('r', 9).attr('fill', '#f6c445');
  globe.append('text').attr('x', 392).attr('y', 386).attr('fill', '#f6c445').attr('font-size', 13).attr('text-anchor', 'end').text('태양은 오른쪽 방향 →');
}

// 공항 이름이 들어갈 자리: 나라 이름이 여기를 피하도록
function airportBoxes(proj, d, width, rot) {
  const out = [];
  for (const a of [ORIGIN, d]) {
    if (rot && d3.geoDistance([a.lon, a.lat], [-rot[0], -rot[1]]) > Math.PI / 2) continue;
    const [x, y] = proj([a.lon, a.lat]);
    const w = a.name.length * 14 + 10, right = x > width - 110;
    out.push(right ? [x - w, y - 24, x + 8, y + 8] : [x - 8, y - 24, x + w, y + 8]);
  }
  return out;
}

function drawAirports(svg, proj, d, rot) {
  for (const a of [ORIGIN, d]) {
    if (rot && d3.geoDistance([a.lon, a.lat], [-rot[0], -rot[1]]) > Math.PI / 2) continue;
    const [x, y] = proj([a.lon, a.lat]);
    const width = +svg.attr('viewBox').split(' ')[2];
    const nearRight = x > width - 110; // 오른쪽 끝이면 이름을 점 왼쪽에 표시
    svg.append('circle').attr('cx', x).attr('cy', y).attr('r', 5).attr('fill', 'var(--ink)').attr('stroke', '#fff');
    svg.append('text').attr('x', nearRight ? x - 8 : x + 8).attr('y', y - 8)
      .attr('text-anchor', nearRight ? 'end' : 'start').attr('paint-order', 'stroke').attr('stroke', '#fff').attr('stroke-width', 3)
      .text(a.name).attr('font-size', 14).attr('font-weight', 700).attr('fill', 'var(--ink)');
  }
}

// ---------- 시간 ----------
function drawTime(full = false) {
  const sun = sunAt(new Date(state.time));
  $('clock').textContent = new Date(state.time).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', second: state.speed <= 1 ? '2-digit' : undefined });
  const hemi = sun.lat >= 0 ? '북위' : '남위';
  const season = sun.lat > 15 ? '북반구 여름 쪽' : sun.lat < -15 ? '북반구 겨울 쪽' : '봄·가을 쪽';
  $('sunInfo').textContent = `태양이 머리 위에 있는 곳: ${hemi} ${Math.abs(sun.lat).toFixed(1)}° (${season}) · 자전축 기울기 ${(sun.eps * 180 / Math.PI).toFixed(2)}°`;
  if (document.activeElement !== $('when')) $('when').value = toLocalInput(state.time);
  if (full) { drawFlat(); drawGlobe(); } else { updateFlatNight(); drawGlobe(); }
}

let lastReal = performance.now(), lastDraw = 0, lastScene = 0, lastWind = 0;
function tick(now) {
  const dt = now - lastReal;
  state.time += dt * state.speed;
  lastReal = now;
  const every = state.speed <= 1 ? 1000 : 60;
  if (state.speed > 0 && now - lastDraw > every) { lastDraw = now; drawTime(); }
  if (flight.playing && flight.profile) {
    if (flight.progress >= 1) {
      if (!flight.waitUntil) flight.waitUntil = now + 1500; // 도착 후 잠깐 쉬기
      else if (now > flight.waitUntil) {
        if (flight.dir === 'round' && flight.leg === 'out') {
          // 왕복: 도착하고 2시간 뒤 같은 비행기로 돌아옴
          const arrive = flight.departure + flight.profile.total * 3600000;
          flight.legBase = flight.profile.total + 2;
          flight.leg = 'back'; buildProfile();
          flight.progress = 0; flight.departure = arrive + 2 * 3600000; flight.waitUntil = 0;
        } else if (!flight.ended) {
          flight.ended = true; flight.playing = false; syncPlay(); showEnd();
        }
      }
    } else {
      flight.progress = Math.min(1, flight.progress + dt / (flight.duration * 1000));
    }
    if (now - lastScene > 33) { lastScene = now; drawScene(); }
  }
  // 바람 입자는 비행기가 멈춰 있어도 계속 흐른다
  if (state.showWind && now - lastWind > 33) {
    PARTS.step(windNow(), Math.min(0.1, (now - lastWind) / 1000));
    lastWind = now;
    drawWindLayers();
    if (!(flight.playing && flight.profile)) drawScene();
  }
  requestAnimationFrame(tick);
}

// ---------- 결과 ----------
function update() {
  WIND_NOW = null;
  if (activeTyphoon()) applyZones();
  const d = DEST;
  $('tasVal').textContent = `${state.tas} km/h`;
  $('windVal').textContent = `${state.jet} km/h`;
  $('altVal').textContent = `${state.alt} km`;
  document.querySelectorAll('.destName').forEach((el) => (el.textContent = d.name));

  const r = routeNumbers(d);
  $('dist').innerHTML = `
    <dt>평면 지도 위 직선 (항정선)</dt><dd>${km(r.map)}</dd>
    <dt>완전한 구 위의 최단 경로</dt><dd>${km(r.sphere)}</dd>
    <dt>실제 지구 모양 위의 최단 경로</dt><dd>${km(r.ell)}</dd>
    <dt>순항 고도 ${state.alt}km에서 실제로 나는 거리</dt><dd>${km(r.flown)}</dd>`;
  const slower = r.back > r.out ? '오는 편' : '가는 편';
  const oo = openFor(ORIGIN, d), ob = openFor(d, ORIGIN), co = closedFor(ORIGIN, d), cb = closedFor(d, ORIGIN);
  $('time').innerHTML = `
    <dt>바람이 없을 때</dt><dd>${hm(r.flown / state.tas)}</dd>
    <dt>${ORIGIN.name} → ${d.name}</dt><dd>${hm(r.out)}</dd>
    <dt>${d.name} → ${ORIGIN.name}</dt><dd>${hm(r.back)}</dd>
    <dt>왕복 시간 차이</dt><dd>${hm(Math.abs(r.back - r.out))} (${slower}이 더 오래 걸림)</dd>
    ${!state.closed ? `<dt class="fast">가장 빠른 길 · 가는 편</dt><dd class="fast">${hm(oo.hours)} <small>(최단 경로보다 ${minutes(oo.hours - r.out)}, 거리 ${signedKm(oo.km - r.flown)})</small></dd>
    <dt class="fast">가장 빠른 길 · 오는 편</dt><dd class="fast">${hm(ob.hours)} <small>(최단 경로보다 ${minutes(ob.hours - r.back)}, 거리 ${signedKm(ob.km - r.flown)})</small></dd>`
    : `<dt>영공이 열려 있을 때 가장 빠른 길 · 가는 편</dt><dd>${hm(oo.hours)} <small>(거리 ${km(oo.km)})</small></dd>
    <dt>영공이 열려 있을 때 가장 빠른 길 · 오는 편</dt><dd>${hm(ob.hours)} <small>(거리 ${km(ob.km)})</small></dd>
    ${co && cb ? `<dt class="fast">영공이 닫혔을 때 우회 · 가는 편</dt><dd class="fast">${hm(co.hours)} <small>(열려 있을 때보다 ${minutes(co.hours - oo.hours)}, 거리 ${signedKm(co.km - oo.km)})</small></dd>
    <dt class="fast">영공이 닫혔을 때 우회 · 오는 편</dt><dd class="fast">${hm(cb.hours)} <small>(열려 있을 때보다 ${minutes(cb.hours - ob.hours)}, 거리 ${signedKm(cb.km - ob.km)})</small></dd>`
    : `<dt class="fast">영공이 닫혔을 때</dt><dd class="fast"><small>${BLOCKED ? '출발지나 도착지가 닫힌 영공 안에 있어 계산할 수 없습니다.' : '지도 데이터를 불러오는 중입니다.'}</small></dd>`}`}`;

  if (BLOCKED) {
    const hit = crosses(shapePoints(ORIGIN, DEST, 120), blockedFor(ORIGIN)) || crosses(shapePoints(DEST, ORIGIN, 120), blockedFor(DEST)) || crosses(openFor(ORIGIN, DEST).points, blockedFor(ORIGIN)) || crosses(openFor(DEST, ORIGIN).points, blockedFor(DEST));
    const inZone = [ORIGIN, DEST].find((a) => state.closed && CLOSED_FEATURES && CLOSED_FEATURES.features.some((f) => d3.geoContains(f, [a.lon, a.lat])));
    const tyAirport = TY_RAW ? [ORIGIN, DEST].find((a) => TY_RAW(lonN(a.lon), a.lat)) : null;
    $('closedHint').innerHTML = !state.closed ? ''
      : inZone ? `<b class="rose">${inZone.name} 공항이 닫힌 하늘 안에 있어서 우회 경로를 계산할 수 없습니다.</b>`
      : hit ? `<b class="rose">이 노선은 위험한 하늘(${zoneNames().join(", ")})을 피해 돌아갑니다.</b> 지도·지구본·비행 장면의 선이 모두 우회 경로로 바뀌었습니다.${tyAirport ? ` <b class="rose">다만 ${tyAirport.name} 공항이 태풍 폭풍 반경 안에 들어가는 때가 있어서, 실제로는 결항되거나 늦춰질 수 있습니다.</b>` : ''}`
      : activeTyphoon() && !Object.values(state.zones).some(Boolean) ? `<b>지금 고른 순간의 태풍 ${activeTyphoon().name}은(는) 이 노선(${ORIGIN.name}–${DEST.name})을 막지 않습니다.</b> 위의 슬라이더로 태풍의 시점을 바꾸거나, 태풍 아래의 가까운 노선 버튼을 눌러 보세요.`
      : `<b>이 노선(${ORIGIN.name}–${DEST.name})은 원래 닫힌 하늘을 지나지 않아서 달라지지 않습니다.</b> 이런 노선을 골라 보세요: <button type="button" data-to="LHR">런던</button> <button type="button" data-to="HEL">헬싱키</button> <button type="button" data-to="CDG">파리</button> <button type="button" data-to="FRA">프랑크푸르트</button> <button type="button" data-to="IST">이스탄불</button> <button type="button" data-to="DXB">두바이</button>`;
    $('closedHint').querySelectorAll('button[data-to]').forEach((btn) => (btn.onclick = () => setAirports(null, btn.dataset.to)));
  }
  buildProfile();
  $('trip').innerHTML = tripHTML(tripNow(), tripOpts());
  if (flight.ended) showEnd();
  drawScene();
  drawBudget(d, r);
  drawFlat();
  drawGlobe();
  drawTable();
  drawWindChart(r);
  updateEstimate();
}

function drawBudget(d, r) {
  const v = state.tas;
  const items = [
    { name: '평면 지도 직선 → 둥근 지구 최단 경로', dKm: r.sphere - r.map, why: '지구가 둥글다는 것만 반영해도 거리가 가장 크게 줄어듭니다.' },
    { name: '완전한 구 → 실제 지구 모양 (WGS84)', dKm: r.ell - r.sphere, why: `적도 반지름 ${EARTH.a.toFixed(1)}km, 극 반지름 ${EARTH.b.toFixed(1)}km. 지구가 약간 납작해서 생기는 차이입니다.` },
    { name: `순항 고도 ${state.alt}km 반영`, dKm: r.flown - r.surface, why: `반지름이 ${state.alt}km 커진 원 위를 날기 때문에 거리가 (6371 + ${state.alt}) ÷ 6371배로 늘어납니다.` },
    { name: '지구 자전', dKm: 0, why: `공기도 지구와 함께 돌기 때문에 비행시간에 직접 영향이 없습니다. 만약 공기가 함께 돌지 않는다면 ${ORIGIN.name} 위도에서는 시속 약 ${Math.round(rotationSpeedKmh(ORIGIN.lat)).toLocaleString('ko-KR')}km의 바람이 부는 것과 같아서, 서쪽으로는 비행기가 나아갈 수조차 없습니다.` },
  ];
  const windOut = r.out - r.flown / v, windBack = r.back - r.flown / v;
  const rows = items.map((it) => ({ ...it, h: it.dKm / v }));
  rows.push({ name: `지구의 바람 · 가는 편`, h: windOut, why: '' });
  rows.push({ name: `지구의 바람 · 오는 편`, h: windBack, why: '동서로 오가는 노선에서는 바람이 다른 요소보다 훨씬 크게 비행시간을 바꿉니다. 그래서 실제 항로는 최단 경로보다 바람을 우선합니다.' });
  const oo = openFor(ORIGIN, d), ob = openFor(d, ORIGIN), co = state.closed && closedFor(ORIGIN, d), cb = state.closed && closedFor(d, ORIGIN);
  rows.push({ name: '바람을 타는 가장 빠른 길로 바꾸면 · 가는 편', h: oo.hours - r.out, why: '' });
  rows.push({ name: '바람을 타는 가장 빠른 길로 바꾸면 · 오는 편', h: ob.hours - r.back, why: '거리는 조금 늘어나도, 뒷바람이 강한 곳은 찾아가고 맞바람이 강한 곳은 피해서 시간을 줄입니다.' });
  if (co && cb) {
    rows.push({ name: '영공이 닫혀 돌아가면 · 가는 편', h: co.hours - oo.hours, why: '' });
    rows.push({ name: '영공이 닫혀 돌아가면 · 오는 편', h: cb.hours - ob.hours, why: '닫힌 하늘을 피하는 길 중에서도 바람을 고려해 가장 빠른 길을 고른 결과입니다. 그래도 지구 모양이나 고도보다 훨씬 큰 차이가 납니다.' });
  }
  const max = Math.max(...rows.map((x) => Math.abs(x.h)), 1e-9);
  $('budget').innerHTML = rows.map((x) => `
    <div class="brow">
      <span>${x.name}</span>
      <div><div class="bar ${x.h === 0 ? 'zero' : x.h > 0 ? 'red' : ''}" style="width:${(Math.abs(x.h) / max) * 100}%"></div></div>
      <span class="val">${x.dKm !== undefined ? signedKm(x.dKm) + ' · ' : ''}${minutes(x.h)}</span>
      ${x.why ? `<span class="why">${x.why}</span>` : ''}
    </div>`).join('');
}

function updateEstimate() {
  const d = DEST;
  const v = (id) => parseFloat($(id).value) || 0;
  const out = v('outH') + v('outM') / 60;
  const back = v('backH') + v('backM') / 60;
  if (!(out > 0 && back > 0)) { $('estimate').textContent = '시간을 입력하면 결과가 나옵니다.'; return; }
  const dist = shapeKm(ORIGIN, d) * altitudeFactor(state.alt);
  const e = estimateFromActual(dist, out, back, v('taxi'));
  if (!e) { $('estimate').textContent = '지상 이동 시간이 비행시간보다 깁니다. 값을 확인하세요.'; return; }
  $('estimate').innerHTML = `
    가는 편 평균 속도 <b>${Math.round(e.vOut)} km/h</b> · 오는 편 평균 속도 <b>${Math.round(e.vBack)} km/h</b><br>
    → 비행기 자체 속도 약 <b>${Math.round(e.tas)} km/h</b>, 가는 편 기준 평균 ${e.wind >= 0 ? '뒷바람' : '맞바람'} 약 <b>${Math.abs(Math.round(e.wind))} km/h</b><br>
    <small>최단 경로 거리(${km(dist)})로 계산했습니다. 실제 항로는 이보다 길어서 실제 속도는 조금 더 빠릅니다.</small><br>
    <button id="apply" type="button">이 노선에 맞게 비행기 속도와 제트기류 세기 맞추기</button>`;
  $('apply').onclick = () => {
    $('tas').value = state.tas = Math.max(750, Math.min(950, Math.round(e.tas / 10) * 10));
    // 모델의 왕복 시간 차이가 실제와 같아지는 제트기류 세기를 이분법으로 찾음
    const target = (back - out);
    let lo = 0, hi = 400;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2; state.jet = mid;
      const r = routeNumbers(DEST);
      (r.back - r.out < target) ? (lo = mid) : (hi = mid);
    }
    state.jet = Math.round((lo + hi) / 2 / 10) * 10;
    $('wind').value = Math.min(300, state.jet);
    update();
  };
}

// 노선 유형: 처음 진행 방향으로 동쪽행·서쪽행·남북 구분
function routeKind(a, b) {
  const az = bearing(a, b);
  const east = Math.sin(az * Math.PI / 180);
  return Math.abs(east) < 0.5 ? '남북' : east > 0 ? '동쪽으로 출발' : '서쪽으로 출발';
}
function drawTable() {
  const list = [DEST, ...TABLE_CODES.map((c) => BY_CODE.get(c)).filter((d) => d && d.code !== DEST.code && d.code !== ORIGIN.code)];
  const rows = list.map((d, i) => {
    const r = routeNumbers(d);
    return `<tr class="${i === 0 ? 'current' : ''}" data-code="${d.code}">
      <td>${d.name}</td><td>${routeKind(ORIGIN, d)}</td><td>${km(r.flown)}</td><td>${km(r.map)}</td>
      <td>${hm(r.out)}</td><td>${hm(r.back)}</td><td>${hm(Math.abs(r.back - r.out))}</td><td class="fastcell">…</td><td class="fastcell">…</td>${state.closed ? '<td class="fastcell">…</td><td class="fastcell">…</td>' : ''}</tr>`;
  }).join('');
  $('table').innerHTML = `<tr><th>목적지</th><th>방향</th><th>최단 경로 (설정 반영)</th><th>지도 직선 거리</th>
    <th>가는 편</th><th>오는 편</th><th>차이</th><th>가장 빠른 길 가는 편</th><th>가장 빠른 길 오는 편</th>${state.closed ? '<th>영공 닫힘 · 가는 편</th><th>영공 닫힘 · 오는 편</th>' : ''}</tr>${rows}`;
  // 가장 빠른 길은 계산이 조금 걸려서, 입력이 멈춘 뒤 한 줄씩 채움
  clearTimeout(drawTable.timer);
  drawTable.timer = setTimeout(() => {
    const rowsEl = [...document.querySelectorAll('#table tr[data-code]')];
    const step = () => {
      const tr = rowsEl.shift(); if (!tr) return;
      const d = BY_CODE.get(tr.dataset.code), cells = tr.querySelectorAll('.fastcell');
      cells[0].textContent = hm(openFor(ORIGIN, d).hours); cells[1].textContent = hm(openFor(d, ORIGIN).hours);
      if (state.closed) {
        const co = closedFor(ORIGIN, d), cb = closedFor(d, ORIGIN);
        cells[2].textContent = co ? hm(co.hours) : '–'; cells[3].textContent = cb ? hm(cb.hours) : '–';
      }
      setTimeout(step, 0);
    };
    step();
  }, 250);
}

// 위도별 바람 그래프: 세계 평균(대서양, 경도 0°)과 동아시아(동경 155°)
function drawWindChart(r) {
  const svg = d3.select('#windchart'), W = 360, H = 300, m = { l: 46, r: 14, t: 14, b: 34 };
  svg.selectAll('*').remove();
  const w = windFn();
  const lats = d3.range(-90, 90.1, 2);
  const maxU = Math.max(60, d3.max(lats, (la) => w(la, 155)));
  const x = d3.scaleLinear([-40, maxU * 1.05], [m.l, W - m.r]);
  const y = d3.scaleLinear([-90, 90], [H - m.b, m.t]);
  const lat0 = d3.min(r.pts, (p) => p.lat), lat1 = d3.max(r.pts, (p) => p.lat);
  svg.append('rect').attr('x', m.l).attr('width', W - m.l - m.r).attr('y', y(lat1)).attr('height', Math.max(2, y(lat0) - y(lat1))).attr('fill', '#2563c9').attr('opacity', 0.1);
  svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', m.t).attr('y2', H - m.b).attr('stroke', '#9aa3b2');
  for (const la of [-60, -30, 0, 30, 60]) {
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(la)).attr('y2', y(la)).attr('stroke', '#e2ddd2');
    svg.append('text').attr('x', m.l - 6).attr('y', y(la) + 4).attr('text-anchor', 'end').attr('font-size', 11).attr('fill', '#6b7280').text(la === 0 ? '적도' : `${Math.abs(la)}°${la > 0 ? 'N' : 'S'}`);
  }
  const line = (lon) => d3.line().x((la) => x(w(la, lon))).y((la) => y(la))(lats);
  svg.append('path').attr('d', line(0)).attr('fill', 'none').attr('stroke', '#9aa3b2').attr('stroke-width', 2.5);
  svg.append('path').attr('d', line(155)).attr('fill', 'none').attr('stroke', '#d1495b').attr('stroke-width', 2.5);
  svg.append('text').attr('x', x(0) - 4).attr('y', H - 12).attr('text-anchor', 'end').attr('font-size', 11).attr('fill', '#6b7280').text('← 동풍');
  svg.append('text').attr('x', x(0) + 4).attr('y', H - 12).attr('font-size', 11).attr('fill', '#6b7280').text('서풍(편서풍) →');
}

// ---------- 시작 ----------
$('from').value = apLabel(ORIGIN); $('to').value = apLabel(DEST);
resetGlobe();
update();
drawTime(true);
requestAnimationFrame(tick);
d3.json('data/land-110m.json')
  .then((topo) => { land = topojson.feature(topo, topo.objects.land); scene.setLand(land); update(); })
  .catch(() => { /* 지도 데이터를 못 받아도 계산은 그대로 동작 */ });
d3.json('data/countries-110m.json')
  .then((topo) => {
    const want = new Set(Object.values(ZONES).flatMap((z) => z.ids));
    COUNTRIES = prepareCountries(topo);
    ZONE_FEATS = new Map(topojson.feature(topo, topo.objects.countries).features
      .filter((f) => want.has(String(f.id))).map((f) => [String(f.id), { feature: f, b: d3.geoBounds(f) }]));
    $('closedNote').textContent = '닫힌 하늘을 격자로 나누는 중입니다…';
    setTimeout(() => {
      applyZones();
      $('closedNote').textContent = '체크한 붉은 구역을 지나지 않는 길 중에서 가장 짧은 길과, 바람까지 고려한 가장 빠른 길을 찾습니다. 모두 끄면 하늘이 모두 열려 있다고 보고 계산합니다.';
      fastCache.clear(); update();
    }, 30);
  })
  .catch(() => { $('closedNote').textContent = '나라 경계 데이터를 불러오지 못했습니다. 인터넷 연결을 확인하세요.'; });
