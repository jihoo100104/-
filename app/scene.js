// scene.js — 우주에서 지구를 가까이 보며 비행기가 날아가는 장면
import { bearing, destinationPoint, sunAt } from './geo.js';

const W = 960, H = 540;
const GLOBE = { cx: 480, cy: 900, r: 750 }; // 지구 중심을 화면 아래에 두어 둥근 지평선이 보이게 함
const CAM_ANGLE = 45; // 비행기에서 45° 떨어진 지점을 지구본 중심으로 → 비행기는 지평선 아래쪽에 보임

// 작은 여객기 모양 (오른쪽을 향함)
const PLANE = 'M14 0 L4 -1.6 L-2 -9 L-5 -9 L-1 -1.6 L-8 -1.4 L-11 -4.5 L-13 -4.5 L-11 0 L-13 4.5 L-11 4.5 L-8 1.4 L-1 1.6 L-5 9 L-2 9 L4 1.6 Z';

export function createScene(svgEl, hudEl) {
  const svg = d3.select(svgEl);
  const proj = d3.geoOrthographic().scale(GLOBE.r).translate([GLOBE.cx, GLOBE.cy]).clipAngle(90);
  const path = d3.geoPath(proj);
  let land = null;

  // 고정 배경: 우주, 별, 대기의 빛
  const defs = svg.append('defs');
  const glow = defs.append('radialGradient').attr('id', 'atmo').attr('gradientUnits', 'userSpaceOnUse')
    .attr('cx', GLOBE.cx).attr('cy', GLOBE.cy).attr('r', GLOBE.r + 60);
  glow.append('stop').attr('offset', GLOBE.r / (GLOBE.r + 60)).attr('stop-color', '#6fb6ff').attr('stop-opacity', 0.55);
  glow.append('stop').attr('offset', 1).attr('stop-color', '#6fb6ff').attr('stop-opacity', 0);
  svg.append('rect').attr('width', W).attr('height', H).attr('fill', '#03060f');
  const rand = d3.randomLcg(7);
  const stars = d3.range(260).map(() => [rand() * W, rand() * H, rand() * 1.3 + 0.2, rand() * 0.7 + 0.3]);
  svg.append('g').selectAll('circle').data(stars).join('circle')
    .attr('cx', (d) => d[0]).attr('cy', (d) => d[1]).attr('r', (d) => d[2]).attr('fill', '#fff').attr('opacity', (d) => d[3]);
  const glowCircle = svg.append('circle').attr('fill', 'url(#atmo)');
  const world = svg.append('g');
  svg.append('text').attr('x', W - 14).attr('y', H - 14).attr('text-anchor', 'end').attr('fill', '#9fb3d1').attr('font-size', 13)
    .text('끌어서 돌리기 · 휠이나 두 손가락으로 확대');

  // ---------- 자유 시점: 끌어서 돌리기, 휠·두 손가락으로 확대 ----------
  const FREE = { cx: W / 2, cy: H / 2, base: 380 };
  let mode = 'follow', freeRot = [0, 0, 0], lastT = d3.zoomIdentity, lastArgs = null, onMode = () => {};
  const zoom = d3.zoom().scaleExtent([0.6, 5])
    .filter((e) => (e.type === 'wheel' ? mode === 'free' : !e.button))
    .on('start', (e) => { if (e.sourceEvent && mode === 'follow') enterFree(); })
    .on('zoom', (e) => {
      const t = e.transform;
      if (t.k === lastT.k) {
        const degPerPx = 57.3 / (FREE.base * t.k);
        freeRot = [freeRot[0] + (t.x - lastT.x) * degPerPx, Math.max(-89, Math.min(89, freeRot[1] - (t.y - lastT.y) * degPerPx)), 0];
      }
      lastT = t;
      if (lastArgs) draw(...lastArgs);
    });
  svg.call(zoom).on('dblclick.zoom', null).style('touch-action', 'none').style('cursor', 'grab');

  function enterFree() {
    // 지금 비행기가 있는 곳을 화면 가운데에 두고 시작
    const r = proj.rotate();
    freeRot = lastPos ? [-lastPos.lon, -lastPos.lat, 0] : [r[0], r[1], 0];
    mode = 'free';
    onMode(mode);
  }
  function follow() {
    mode = 'follow';
    lastT = d3.zoomIdentity;
    svg.call(zoom.transform, d3.zoomIdentity);
    onMode(mode);
    if (lastArgs) draw(...lastArgs);
  }
  let lastPos = null;

  function positionAt(profile, t) {
    const { hours, points } = profile;
    let i = d3.bisectRight(hours, t);
    i = Math.max(1, Math.min(points.length - 1, i));
    const f = (t - hours[i - 1]) / (hours[i] - hours[i - 1] || 1);
    const p = points[i - 1], q = points[i];
    return { i, f, lat: p.lat + (q.lat - p.lat) * f, lon: p.lon + (q.lon - p.lon) * f, heading: bearing(p, q) };
  }

  function draw(profile, progress, departure, label) {
    lastArgs = [profile, progress, departure, label];
    const t = profile.total * progress;
    const pos = positionAt(profile, t);
    lastPos = pos;
    let center;
    if (mode === 'follow') {
      // 카메라: 비행기 오른쪽 45° 지점을 중심으로 → 화면에서 비행기는 왼쪽→오른쪽으로 날고, 위쪽이 지평선
      center = destinationPoint(pos, pos.heading + 90, CAM_ANGLE);
      proj.scale(GLOBE.r).translate([GLOBE.cx, GLOBE.cy]).rotate([-center.lon, -center.lat, bearing(center, pos)]);
    } else {
      proj.scale(FREE.base * lastT.k).translate([FREE.cx, FREE.cy]).rotate(freeRot);
      center = { lon: -freeRot[0], lat: -freeRot[1] };
    }
    const [gx, gy] = proj.translate(), gr = proj.scale();
    glowCircle.attr('cx', gx).attr('cy', gy).attr('r', gr * 1.08);
    d3.select(svgEl).select('#atmo').attr('cx', gx).attr('cy', gy).attr('r', gr * 1.08)
      .select('stop').attr('offset', 1 / 1.08);
    const now = new Date(departure + t * 3600000);
    const sun = sunAt(now);

    world.selectAll('*').remove();
    world.append('path').datum({ type: 'Sphere' }).attr('d', path).attr('fill', '#1d4f86');
    world.append('path').datum(d3.geoGraticule10()).attr('d', path).attr('fill', 'none').attr('stroke', '#ffffff').attr('stroke-opacity', 0.08);
    if (land) world.append('path').datum(land).attr('d', path).attr('fill', '#6f8f5a').attr('stroke', '#a9c08f').attr('stroke-width', 0.5);
    world.append('path').datum(d3.geoCircle().center([sun.lon + 180, -sun.lat]).radius(90)()).attr('d', path).attr('fill', '#020814').attr('opacity', 0.62);
    world.append('path').datum(d3.geoCircle().center([sun.lon + 180, -sun.lat]).radius(96)()).attr('d', path).attr('fill', '#020814').attr('opacity', 0.15);

    const coords = profile.points.map((p) => [p.lon, p.lat]);
    const flown = coords.slice(0, pos.i).concat([[pos.lon, pos.lat]]);
    world.append('path').datum({ type: 'LineString', coordinates: coords }).attr('d', path)
      .attr('fill', 'none').attr('stroke', '#ffffff').attr('stroke-opacity', 0.45).attr('stroke-width', 1.5).attr('stroke-dasharray', '4 6');
    world.append('path').datum({ type: 'LineString', coordinates: flown }).attr('d', path)
      .attr('fill', 'none').attr('stroke', '#ffe7a3').attr('stroke-width', 2.5).attr('stroke-linecap', 'round');

    // 출발·도착 공항
    for (const a of [profile.points[0], profile.points[profile.points.length - 1]]) {
      if (d3.geoDistance([a.lon, a.lat], [center.lon, center.lat]) > Math.PI / 2) continue;
      const [x, y] = proj([a.lon, a.lat]);
      world.append('circle').attr('cx', x).attr('cy', y).attr('r', 4).attr('fill', '#fff');
    }

    // 비행기: 경로의 조금 앞 지점을 화면에 투영해 진행 방향 각도를 구함
    const planeHidden = d3.geoDistance([pos.lon, pos.lat], [center.lon, center.lat]) > Math.PI / 2;
    const [x, y] = proj([pos.lon, pos.lat]);
    const ahead = positionAt(profile, Math.min(profile.total, t + profile.total * 0.004) || 0);
    const [x2, y2] = proj([ahead.lon, ahead.lat]);
    const ang = Math.hypot(x2 - x, y2 - y) > 0.01 ? (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI : 0;
    if (!planeHidden) world.append('ellipse').attr('cx', x).attr('cy', y + 16).attr('rx', 10).attr('ry', 3).attr('fill', '#000').attr('opacity', 0.25);
    if (!planeHidden) world.append('path').attr('d', PLANE).attr('transform', `translate(${x},${y}) rotate(${ang}) scale(1.1)`)
      .attr('fill', '#ffffff').attr('stroke', '#0b1a33').attr('stroke-width', 0.8);

    // 화면 정보
    const k = pos.i;
    const g = profile.ground[k], w = profile.windAlong[k];
    const day = d3.geoDistance([pos.lon, pos.lat], [sun.lon, sun.lat]) < Math.PI / 2;
    const fmt = (h) => `${Math.floor(h)}시간 ${String(Math.floor((h % 1) * 60)).padStart(2, '0')}분`;
    const latS = `${pos.lat >= 0 ? '북위' : '남위'} ${Math.abs(pos.lat).toFixed(1)}°`;
    const lonN = ((pos.lon + 540) % 360) - 180;
    const lonS = `${lonN >= 0 ? '동경' : '서경'} ${Math.abs(lonN).toFixed(1)}°`;
    const kmDone = profile.kms[k - 1] + (profile.kms[k] - profile.kms[k - 1]) * pos.f;
    hudEl.innerHTML = `
      <b>${label}</b>
      <span>비행 ${fmt(t)} / ${fmt(profile.total)}</span>
      <span>${latS} · ${lonS} · 고도 순항</span>
      <span>남은 거리 ${Math.round(profile.totalKm - kmDone).toLocaleString('ko-KR')} km</span>
      <span>땅에 대한 속도 ${Math.round(g)} km/h (${Math.abs(w) < 1 ? '바람 영향 없음' : w > 0 ? `뒷바람 +${Math.round(w)}` : `맞바람 ${Math.round(w)}`})</span>
      <span>아래 지역: ${day ? '낮' : '밤'} · ${now.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} (한국 시간)</span>`;
  }

  return { draw, follow, setLand: (l) => { land = l; }, onModeChange: (f) => { onMode = f; } };
}
