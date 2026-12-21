// scene.js — 우주에서 지구를 가까이 보며 비행기가 날아가는 장면
import { bearing, destinationPoint, sunAt, nightLayers } from './geo.js';
import { windPaths, windLayer, windOnPlane } from './wind.js';
import { drawCountryLabels } from './countries.js';
import { drawTyphoon, typhoonAt, tyTimeText } from './typhoon.js';

const W = 960, H = 540;
const GLOBE = { cx: 480, cy: 900, r: 750 }; // 지구 중심을 화면 아래에 두어 둥근 지평선이 보이게 함
const CAM_ANGLE = 45; // 비행기에서 45° 떨어진 지점을 지구본 중심으로 → 비행기는 지평선 아래쪽에 보임

// 작은 여객기 모양 (오른쪽을 향함)
const PLANE = 'M14 0 L4 -1.6 L-2 -9 L-5 -9 L-1 -1.6 L-8 -1.4 L-11 -4.5 L-13 -4.5 L-11 0 L-13 4.5 L-11 4.5 L-8 1.4 L-1 1.6 L-5 9 L-2 9 L4 1.6 Z';

export function createScene(svgEl, hudEl, env = {}) {
  // env: { windAt(): 바람 함수, parts: 바람 입자, show(): 바람을 보일지, tas(): 비행기 속도 }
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
    const closedShape = env.closed ? env.closed() : null;
    if (closedShape) world.append('path').datum(closedShape).attr('d', path).attr('fill', '#d6336c').attr('opacity', 0.45).attr('stroke', '#ff8fb3').attr('stroke-width', 1);
    const cinfo = env.countries ? env.countries() : null;
    if (cinfo) world.append('path').datum(cinfo.borders).attr('d', path).attr('fill', 'none').attr('stroke', '#d8e4c8').attr('stroke-opacity', 0.55).attr('stroke-width', 0.8);
    // 밤 그림자: 경계에서 조금씩 어두워지는 어스름 띠
    for (const l of nightLayers(sun, 0.68, 80, 100, 1)) world.append('path').datum(l.shape).attr('d', path).attr('fill', '#020814').attr('opacity', l.a);
    if (cinfo) {
      const cc = [center.lon, center.lat];
      // 화면 정보 상자(왼쪽 위)가 가리는 자리는 비워 둠
      const sr = svgEl.getBoundingClientRect(), hr = hudEl.getBoundingClientRect(), k = W / (sr.width || W);
      const hudBox = hr.width ? [(hr.left - sr.left) * k - 6, (hr.top - sr.top) * k - 6, (hr.right - sr.left) * k + 6, (hr.bottom - sr.top) * k + 6] : [0, 0, 380, 240];
      drawCountryLabels(world, cinfo, proj, { box: [W, H], size: 13, fill: '#eef3e6', halo: '#1b2a1a', avoid: [hudBox], visible: (lo, la) => d3.geoDistance([lo, la], cc) < Math.PI / 2 - 0.12 });
    }
    // 태풍: 비행하는 동안 실제 기록대로 움직임
    const tyNow = env.typhoon ? env.typhoon(t) : null;
    if (tyNow) {
      const cc2 = [center.lon, center.lat];
      drawTyphoon(world, proj, path, tyNow.ty, tyNow.h, 0, { dark: true, spin: (tyNow.h * 360) % 360, visible: (lo, la) => d3.geoDistance([lo, la], cc2) < Math.PI / 2 - 0.02 });
    }
    const windAt = env.windAt ? env.windAt() : null;
    if (windAt && env.parts && env.show && env.show()) {
      const c = [center.lon, center.lat];
      windLayer(world, { light: true, width: 1.6 }).set(windPaths(env.parts, windAt, proj, (lo, la) => d3.geoDistance([lo, la], c) < Math.PI / 2 - 0.02, [W, H]));
    }

    const coords = profile.points.map((p) => [p.lon, p.lat]);
    const flown = coords.slice(0, pos.i).concat([[pos.lon, pos.lat]]);
    // 위험한 하늘을 피하지 않았다면 갔을 길 (보라 점선)
    const unsafe = env.unsafe ? env.unsafe() : null;
    if (unsafe) {
      world.append('path').datum({ type: 'LineString', coordinates: unsafe.map((p) => [p.lon, p.lat]) }).attr('d', path)
        .attr('fill', 'none').attr('stroke', '#c4a5ff').attr('stroke-opacity', 0.9).attr('stroke-width', 2.2).attr('stroke-dasharray', '9 6');
      const mid = unsafe[Math.floor(unsafe.length / 2)];
      if (d3.geoDistance([mid.lon, mid.lat], [center.lon, center.lat]) < Math.PI / 2 - 0.05) {
        const [mx, my] = proj([mid.lon, mid.lat]);
        world.append('text').attr('x', mx).attr('y', my - 10).attr('text-anchor', 'middle').attr('font-size', 13).attr('font-weight', 700)
          .attr('fill', '#d9c6ff').attr('paint-order', 'stroke').attr('stroke', '#1a1030').attr('stroke-width', 3).text('피하지 않으면 (위험)');
      }
    }
    world.append('path').datum({ type: 'LineString', coordinates: coords }).attr('d', path)
      .attr('fill', 'none').attr('stroke', '#ffffff').attr('stroke-opacity', 0.45).attr('stroke-width', 1.5).attr('stroke-dasharray', '4 6');
    // 지나온 길은 그 구간의 바람에 따라 색칠: 뒷바람(빨라짐) 초록, 맞바람(느려짐) 빨강, 거의 없음 노랑
    const cls = (w) => (w > 20 ? 'tail' : w < -20 ? 'head' : 'calm');
    const COL = { tail: '#6dffa8', head: '#ff7d7d', calm: '#ffe7a3' };
    let run = [coords[0]], cur = cls(profile.windAlong[1] || 0);
    const flush = () => { if (run.length > 1) world.append('path').datum({ type: 'LineString', coordinates: run }).attr('d', path).attr('fill', 'none').attr('stroke', COL[cur]).attr('stroke-width', 3).attr('stroke-linecap', 'round'); };
    for (let i = 1; i < flown.length; i++) {
      const c = cls(profile.windAlong[Math.min(i, profile.windAlong.length - 1)] || 0);
      if (c !== cur) { run.push(flown[i]); flush(); run = [flown[i - 1], flown[i]]; cur = c; }
      else run.push(flown[i]);
    }
    flush();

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
    // 비행기에 부는 바람: 앞뒤(빨라짐·느려짐)와 옆(밀림)
    const tas = env.tas ? env.tas() : 830;
    const u = windAt ? windAt(pos.lat, pos.lon) : 0;
    const wp = windOnPlane(u, pos.heading);
    const crab = Math.asin(Math.max(-0.9, Math.min(0.9, wp.cross / tas))) * 180 / Math.PI; // 기수를 바람 쪽으로 트는 각도
    const ar = (ang * Math.PI) / 180, rx = -Math.sin(ar), ry = Math.cos(ar); // 화면에서 진행 방향의 오른쪽
    const push = (wp.cross / tas) * 150; // 옆으로 밀린 정도 (눈에 보이게 크게 그림)
    const px = x + rx * push, py = y + ry * push;
    if (!planeHidden) {
      if (Math.abs(push) > 1.5) {
        world.append('line').attr('x1', x).attr('y1', y).attr('x2', px).attr('y2', py)
          .attr('stroke', '#ffd166').attr('stroke-width', 1.6).attr('stroke-dasharray', '3 3');
      }
      world.append('ellipse').attr('cx', px).attr('cy', py + 16).attr('rx', 10).attr('ry', 3).attr('fill', '#000').attr('opacity', 0.25);
      world.append('path').attr('d', PLANE).attr('transform', `translate(${px},${py}) rotate(${ang - crab}) scale(1.1)`)
        .attr('fill', '#ffffff').attr('stroke', '#0b1a33').attr('stroke-width', 0.8);
      // 바람 화살표: 비행기 위쪽에, 바람이 부는 방향으로
      if (Math.abs(u) > 8) {
        const e1 = proj([pos.lon + 0.5, pos.lat]);
        let ex = e1[0] - x, ey = e1[1] - y; const el = Math.hypot(ex, ey) || 1; ex /= el; ey /= el;
        const sgn = u > 0 ? 1 : -1, L = 14 + Math.min(60, Math.abs(u) / 3.2);
        const cx = px - rx * 34, cy = py - ry * 34;
        const x1 = cx - ex * sgn * L / 2, y1 = cy - ey * sgn * L / 2, x2 = cx + ex * sgn * L / 2, y2 = cy + ey * sgn * L / 2;
        const col = wp.along > 20 ? '#6dffa8' : wp.along < -20 ? '#ff7d7d' : '#ffd166';
        const hx = -ex * sgn, hy = -ey * sgn;
        world.append('path').attr('d', `M${x1},${y1}L${x2 + hx * 6},${y2 + hy * 6}`)
          .attr('stroke', col).attr('stroke-width', 3).attr('fill', 'none').attr('stroke-linecap', 'round');
        world.append('path').attr('d', `M${x2 - hx * 3},${y2 - hy * 3}L${x2 + hx * 10 - hy * 7},${y2 + hy * 10 + hx * 7}L${x2 + hx * 10 + hy * 7},${y2 + hy * 10 - hx * 7}Z`)
          .attr('fill', col);
        world.append('text').attr('x', px - rx * 62).attr('y', py - ry * 62 + 4).attr('text-anchor', 'middle').attr('fill', col).attr('font-size', 12).attr('font-weight', 700)
          .attr('paint-order', 'stroke').attr('stroke', '#03060f').attr('stroke-width', 3).text(`바람 ${Math.round(Math.abs(u))} km/h`);
      }
    }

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
      ${env.barrels ? `<span>쓴 항공유 ${Math.round(env.barrels(t)).toLocaleString('ko-KR')} 배럴 / 이번 편 ${Math.round(env.barrels(profile.total)).toLocaleString('ko-KR')} 배럴</span>` : ''}
      <span>땅에 대한 속도 <b class="${w > 20 ? 'tailc' : w < -20 ? 'headc' : ''}">${Math.round(g)} km/h</b> = 비행기 속도 ${Math.round(tas)} ${w >= 0 ? '+' : '−'} 바람 ${Math.abs(Math.round(w))}</span>
      <span class="gauge" title="땅에 대한 속도"><i class="${w > 20 ? 'tail' : w < -20 ? 'head' : ''}" style="width:${Math.min(100, g / 12)}%"></i><em style="left:${tas / 12}%"></em></span>
      <span>${Math.abs(w) < 20 ? '앞뒤 바람이 거의 없음' : w > 0 ? `<b class="tailc">뒷바람 +${Math.round(w)} km/h → 빨라짐</b>` : `<b class="headc">맞바람 ${Math.round(w)} km/h → 느려짐</b>`}</span>
      <span>${Math.abs(wp.cross) < 15 ? '옆바람이 거의 없음' : `<b class="crossc">옆바람 ${Math.round(Math.abs(wp.cross))} km/h → ${wp.cross > 0 ? '오른쪽' : '왼쪽'}으로 밀림</b> · 기수를 ${wp.cross > 0 ? '왼쪽' : '오른쪽'}으로 ${Math.abs(crab).toFixed(0)}° 틀어 경로 유지`}</span>
      ${tyNow && typhoonAt(tyNow.ty, tyNow.h) ? (() => { const ts = typhoonAt(tyNow.ty, tyNow.h), dk = d3.geoDistance([ts.lon, ts.lat], [pos.lon, pos.lat]) * 6371; return `<span class="${dk < ts.dangerKm + 150 ? 'headc' : ''}">태풍 ${tyNow.ty.name} 중심까지 ${Math.round(dk).toLocaleString('ko-KR')} km (폭풍 반경 ${Math.round(ts.dangerKm)} km) · 실제 ${tyTimeText(ts.time)}의 모습</span>`; })() : ''}
      <span>아래 지역: ${day ? '낮' : '밤'} · ${now.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} (한국 시간)</span>`;
  }

  return { draw, follow, setLand: (l) => { land = l; }, onModeChange: (f) => { onMode = f; } };
}
