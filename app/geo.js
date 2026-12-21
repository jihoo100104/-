// geo.js — 둥근 지구 위의 거리와 바람 모델 (계산만 담당)
// 단위: 거리 km, 속도 km/h, 시간 h, 각도는 입력·출력 모두 도(°)

const R = 6371; // 지구 평균 반지름 (km)
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// ① 대권 거리: 지구 중심을 지나는 평면으로 자른 큰 원(대원) 위의 호의 길이
//    호의 길이 = 반지름 × 중심각  (수행평가의 부채꼴 호의 길이와 같은 생각)
//    중심각은 하버사인 공식으로 구한다.
export function greatCircleKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  const centralAngle = 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  return R * centralAngle;
}

// 대권 항로 위의 점들 (지구 중심에서 본 두 방향 사이를 고르게 나눔)
export function greatCirclePoints(a, b, n = 200) {
  const φ1 = rad(a.lat), λ1 = rad(a.lon), φ2 = rad(b.lat), λ2 = rad(b.lon);
  const d = greatCircleKm(a, b) / R;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);
    pts.push({ lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) });
  }
  return unwrap(pts);
}

// ② 평면 지도(메르카토르) 위의 직선 = 항정선(나침반 방향을 한 번도 바꾸지 않는 길)
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2));
const lonDiff = (a, b) => ((b.lon - a.lon + 540) % 360) - 180; // 날짜변경선을 넘는 짧은 쪽

export function mapStraightKm(a, b) {
  const dφ = rad(b.lat - a.lat);
  const dψ = mercY(b.lat) - mercY(a.lat);
  const q = Math.abs(dψ) > 1e-12 ? dφ / dψ : Math.cos(rad(a.lat));
  return R * Math.hypot(dφ, q * rad(lonDiff(a, b)));
}

export function mapStraightPoints(a, b, n = 200) {
  const y1 = mercY(a.lat), y2 = mercY(b.lat), dl = lonDiff(a, b);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const y = y1 + (y2 - y1) * f; // 메르카토르 좌표에서는 정말로 일차함수(직선)
    pts.push({ lat: deg(2 * Math.atan(Math.exp(y)) - Math.PI / 2), lon: a.lon + dl * f });
  }
  return pts;
}

// 경도를 이어 붙여 날짜변경선(±180°)에서 끊기지 않게 함
function unwrap(pts) {
  for (let i = 1; i < pts.length; i++) {
    while (pts[i].lon - pts[i - 1].lon > 180) pts[i].lon -= 360;
    while (pts[i].lon - pts[i - 1].lon < -180) pts[i].lon += 360;
  }
  return pts;
}

// ⑤ 실제 지구 모양: 완전한 구가 아니라 적도 쪽이 볼록한 회전타원체 (WGS84)
//    적도 반지름 6,378.137km, 극 반지름 약 6,356.752km, 편평률 1/298.257223563
//    타원체 위 최단 경로(측지선)는 GeographicLib 라이브러리로 계산한다.
const WGS84 = () => window.geodesic.Geodesic.WGS84;
export const EARTH = { a: 6378.137, b: 6356.752, f: 1 / 298.257223563 };

export function ellipsoidKm(a, b) {
  return WGS84().Inverse(a.lat, a.lon, b.lat, b.lon).s12 / 1000;
}

export function ellipsoidPoints(a, b, n = 200) {
  const line = WGS84().InverseLine(a.lat, a.lon, b.lat, b.lon);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const p = line.Position((line.s13 * i) / n);
    pts.push({ lat: p.lat2, lon: p.lon2 });
  }
  return unwrap(pts);
}

// ⑥ 순항 고도: 비행기는 지표면이 아니라 약 10~12km 위를 난다.
//    반지름이 R에서 R + h로 커지면 같은 중심각의 호도 (R + h) / R 배만큼 길어진다.
export const altitudeFactor = (hKm) => 1 + hKm / R;

// ⑦ 태양의 위치: 자전축이 23.44° 기울어진 채 공전하므로 태양이 머리 위에 오는 위도(적위)가 계절마다 바뀐다.
//    천문 연감의 간단한 계산식 (정확도 약 0.01°)
export function sunAt(date) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545; // 2000년 1월 1일 낮 12시(UTC)부터 지난 날수
  const L = 280.46 + 0.9856474 * n; // 태양의 평균 황경
  const g = rad(357.528 + 0.9856003 * n); // 평균 근점 이각
  const lam = rad(L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)); // 황경
  const eps = rad(23.439 - 0.0000004 * n); // 자전축 기울기
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)); // 적경
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam)); // 적위 = 태양이 머리 위에 있는 위도
  const gmst = rad(280.46061837 + 360.98564736629 * n); // 지구가 얼마나 자전했는지 (항성시)
  const lon = (((deg(ra - gmst) % 360) + 540) % 360) - 180; // 태양이 머리 위에 있는 경도
  return { lat: deg(dec), lon, lam, eps, gmst };
}

// 우주(공전 궤도면)에서 지구를 옆으로 바라보는 카메라: 태양은 오른쪽, 자전축은 실제로 기울어진 채 보인다.
// 반환값은 d3 지구본 회전값 [λ, φ, γ]
export function spaceView(sun) {
  const { lam, eps, gmst } = sun;
  const L = lam - Math.PI / 2; // 태양에서 90° 떨어진 방향에서 바라봄
  const c = [Math.cos(L), Math.cos(eps) * Math.sin(L), Math.sin(eps) * Math.sin(L)];
  const u = [0, -Math.sin(eps), Math.cos(eps)]; // 공전 궤도면의 북쪽 = 화면 위쪽
  const toEarth = ([x, y, z]) => [x * Math.cos(gmst) + y * Math.sin(gmst), -x * Math.sin(gmst) + y * Math.cos(gmst), z];
  const ce = toEarth(c), ue = toEarth(u);
  const lon = Math.atan2(ce[1], ce[0]), lat = Math.asin(ce[2]);
  const N = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
  const E = [-Math.sin(lon), Math.cos(lon), 0];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const roll = Math.atan2(dot(ue, E), dot(ue, N));
  return [-deg(lon), -deg(lat), deg(roll)];
}

// 대기가 지구와 함께 돌지 않는다고 상상하면, 그 위도의 땅이 공기 속을 움직이는 속도
export const rotationSpeedKmh = (lat) => ((2 * Math.PI * EARTH.a) / 23.9345) * Math.cos(rad(lat));

// 두 점 사이 진행 방향(방위각): 북쪽 0°, 동쪽 90°, 시계 방향
export function bearing(a, b) {
  const φ1 = rad(a.lat), φ2 = rad(b.lat), dλ = rad(b.lon - a.lon);
  const y = Math.sin(dλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

// ③ 바람 모델: 순항 고도(약 10km)에서 위도별로 부는 평균 바람 (동서 방향 성분)
//    windAt(lat) > 0 이면 서풍(서→동, 편서풍·제트기류), < 0 이면 동풍(동→서)
//    땅에 대한 속도 = 비행기 자체 속도 + (바람 중 진행 방향과 같은 쪽 성분)
//    진행 방향의 동쪽 성분 = sin(방위각)
export function flightHours(points, tas, windAt, segKm = greatCircleKm, factor = 1) {
  return flightProfile(points, tas, windAt, segKm, factor).total;
}

// 지구 전체의 바람 (순항 고도, 동서 방향 성분)
//  - 제트기류(편서풍): 남·북반구 중위도. 겨울 반구에서 더 강하고 적도 쪽으로 내려오며, 여름 반구에서는 약해지고 극 쪽으로 올라감
//  - 동아시아~서태평양(일본 부근)은 겨울에 제트기류가 세계에서 가장 강한 곳이라 따로 세기를 더함
//  - 적도 부근: 약한 동풍,  극지방: 약한 서풍 (제트기류의 꼬리)
//  jet: 겨울철 제트기류 중심의 평균 세기(km/h), month: 1~12
export function windProfile(jet, month, tropical = 18) {
  const season = Math.cos((2 * Math.PI * (month - 1)) / 12); // 북반구 1월 = 1(겨울), 7월 = −1(여름)
  const hemi = (s) => ({
    center: 32 + 12 * (1 - s) / 2, // 겨울 32°, 여름 44°
    strength: jet * (0.75 + 0.25 * s), // 여름에는 겨울의 절반
    asia: (1 + s) / 2, // 동아시아 강화는 겨울에 가장 큼
  });
  const N = hemi(season), S = hemi(-season);
  return (lat, lon = 0) => {
    const h = lat >= 0 ? N : S;
    let boost = 1;
    if (lat >= 0) {
      const dl = ((lon - 155 + 540) % 360) - 180; // 동경 155° 부근(일본 동쪽 바다)에서 가장 강함
      boost += 0.6 * h.asia * Math.exp(-((dl / 35) ** 2));
    }
    const jetPart = h.strength * boost * Math.exp(-(((Math.abs(lat) - h.center) / 14) ** 2));
    const tropPart = -tropical * Math.exp(-((lat / 13) ** 2));
    return jetPart + tropPart;
  };
}

// ④ 거꾸로 계산: 실제 왕복 비행시간 → 비행기 속도와 평균 바람
//    가는 속도 vE = D / tE,  오는 속도 vW = D / tW
//    비행기 속도 ≈ (vE + vW) / 2,   바람 ≈ (vE − vW) / 2
//    taxiMin: 시간표 시간에 들어 있는 지상 이동(활주로까지 이동) 시간
export function estimateFromActual(distanceKm, hoursOut, hoursBack, taxiMin = 30) {
  const tOut = hoursOut - taxiMin / 60;
  const tBack = hoursBack - taxiMin / 60;
  if (!(tOut > 0 && tBack > 0)) return null;
  const vOut = distanceKm / tOut;
  const vBack = distanceKm / tBack;
  return { vOut, vBack, tas: (vOut + vBack) / 2, wind: (vOut - vBack) / 2 };
}

// ⑧ 비행 장면용: 경로 위 각 지점까지 걸린 시간과 거리, 그 구간의 땅에 대한 속도
export function flightProfile(points, tas, windAt, segKm = greatCircleKm, factor = 1) {
  const hours = [0], kms = [0], ground = [tas], windAlong = [0];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i];
    const seg = segKm(p, q) * factor;
    const along = windAt((p.lat + q.lat) / 2, (p.lon + q.lon) / 2) * Math.sin(rad(bearing(p, q)));
    const g = Math.max(100, tas + along);
    hours.push(hours[i - 1] + seg / g);
    kms.push(kms[i - 1] + seg);
    ground.push(g);
    windAlong.push(along);
  }
  return { points, hours, kms, ground, windAlong, total: hours[hours.length - 1], totalKm: kms[kms.length - 1] };
}

// 출발점에서 방위각 θ로 중심각 δ만큼 간 점 (구 기준, 화면 카메라 위치를 정할 때 사용)
export function destinationPoint(p, bearingDeg, angleDeg) {
  const φ1 = rad(p.lat), λ1 = rad(p.lon), θ = rad(bearingDeg), δ = rad(angleDeg);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: deg(φ2), lon: deg(λ2) };
}

// ⑨ 가장 빠른 길 찾기
//  대권항로(최단 경로)를 기준으로, 경로의 가운데를 남쪽이나 북쪽으로 휘게 만든 후보 경로를 많이 만든다.
//  옆으로 비킨 거리 d(s) = A·sin(πs) + B·sin(2πs)   (s: 출발 0 ~ 도착 1, 단위 km)
//   - A: 경로 전체를 한쪽으로 휘게 하는 정도 (+ 왼쪽 / − 오른쪽, 진행 방향 기준)
//   - B: 앞부분과 뒷부분을 서로 반대쪽으로 휘게 하는 정도 (S자 모양)
//  모든 후보의 비행시간을 계산해서 가장 짧은 것을 고른다 = 비행시간 함수의 최솟값 찾기
export function offsetRoute(a, b, A, B, n = 60) {
  const base = greatCirclePoints(a, b, n);
  return base.map((p, i) => {
    const s = i / n;
    const d = A * Math.sin(Math.PI * s) + B * Math.sin(2 * Math.PI * s);
    if (Math.abs(d) < 1e-6) return { ...p };
    const q = i < n ? base[i + 1] : base[i - 1];
    const heading = i < n ? bearing(p, q) : (bearing(q, p) + 360) % 360;
    return destinationPoint(p, heading - 90, deg(d / R)); // 진행 방향의 왼쪽(−90°)이 + 방향
  });
}

export function fastestRoute(a, b, tas, windAt, factor = 1) {
  const L = greatCircleKm(a, b);
  const maxA = Math.min(2500, L * 0.3), maxB = Math.min(1200, L * 0.15);
  const time = (A, B) => flightProfile(offsetRoute(a, b, A, B, 48), tas, windAt, greatCircleKm, factor).total;
  let best = { A: 0, B: 0, t: time(0, 0) };
  const stepA = maxA / 10, stepB = maxB / 4;
  for (let A = -maxA; A <= maxA + 1e-6; A += stepA)
    for (let B = -maxB; B <= maxB + 1e-6; B += stepB) {
      const t = time(A, B);
      if (t < best.t) best = { A, B, t };
    }
  // 가장 좋았던 곳 근처를 더 촘촘하게 다시 찾기
  for (let k = 0; k < 2; k++) {
    const sa = stepA / (k === 0 ? 4 : 16), sb = stepB / (k === 0 ? 4 : 16), c = { ...best };
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++) {
        const A = Math.max(-maxA, Math.min(maxA, c.A + i * sa)), B = Math.max(-maxB, Math.min(maxB, c.B + j * sb));
        const t = time(A, B);
        if (t < best.t) best = { A, B, t };
      }
  }
  const points = offsetRoute(a, b, best.A, best.B, 200);
  const prof = flightProfile(points, tas, windAt, greatCircleKm, factor);
  return { A: best.A, B: best.B, points: unwrap(points), hours: prof.total, km: prof.totalKm, profile: prof };
}

// ⑩ 닫힌 하늘(금지 구역)을 피하는 가장 빠른 길
//  지구 표면을 위도·경도 1.5° 간격의 격자로 나누고, 금지 구역 안의 점은 지우고,
//  남은 점들을 잇는 길 중 '비행시간'이 가장 짧은 길을 다익스트라 방법으로 찾는다.
//  그다음 지그재그를 펴서(가능하면 점을 건너뛰어) 실제 항로처럼 매끄럽게 만든다.
const STEP = 1.5, LAT0 = -60, LAT1 = 88;
const NLAT = Math.round((LAT1 - LAT0) / STEP) + 1, NLON = Math.round(360 / STEP);
const idx = (i, j) => i * NLON + (((j % NLON) + NLON) % NLON);
const node = (k) => ({ lat: LAT0 + Math.floor(k / NLON) * STEP, lon: -180 + (k % NLON) * STEP });

// 금지 구역을 0.5° 간격의 촘촘한 격자로도 기록한다 (좁은 통로를 놓치지 않으려고)
const FSTEP = 0.5, FNLAT = Math.round((LAT1 - LAT0) / FSTEP) + 1, FNLON = Math.round(360 / FSTEP);
export function fineMask(contains) {
  const m = new Uint8Array(FNLAT * FNLON);
  for (let i = 0; i < FNLAT; i++) for (let j = 0; j < FNLON; j++) m[i * FNLON + j] = contains(-180 + j * FSTEP, LAT0 + i * FSTEP) ? 1 : 0;
  return m;
}
// contains(lon, lat) → true면 금지. 촘촘한 격자 한 칸(약 50km)만큼 둘레를 더 막아서 경계에 바짝 붙어 가지 않게 함
export function makeBlocked(contains, raw = fineMask(contains)) {
  const F = new Uint8Array(raw.length);
  for (let i = 0; i < FNLAT; i++) for (let j = 0; j < FNLON; j++) {
    let v = 0;
    for (let di = -1; di <= 1 && !v; di++) for (let dj = -1; dj <= 1 && !v; dj++) {
      const ii = i + di; if (ii < 0 || ii >= FNLAT) continue;
      v = raw[ii * FNLON + (((j + dj) % FNLON) + FNLON) % FNLON];
    }
    F[i * FNLON + j] = v;
  }
  const at = (lat, lon) => {
    const i = Math.round((lat - LAT0) / FSTEP); if (i < 0 || i >= FNLAT) return false;
    const j = ((Math.round((lon + 180) / FSTEP) % FNLON) + FNLON) % FNLON;
    return F[i * FNLON + j] === 1;
  };
  const grid = new Uint8Array(NLAT * NLON);
  for (let k = 0; k < grid.length; k++) { const p = node(k); grid[k] = at(p.lat, p.lon) ? 1 : 0; }
  // 격자의 두 점을 잇는 짧은 선이 금지 구역을 스치는지 0.25° 간격으로 확인
  const edgeFree = (p, q) => {
    let dl = q.lon - p.lon; if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
    const n = Math.ceil(Math.max(Math.abs(q.lat - p.lat), Math.abs(dl)) / 0.25);
    for (let s = 1; s < n; s++) if (at(p.lat + ((q.lat - p.lat) * s) / n, p.lon + (dl * s) / n)) return false;
    return true;
  };
  return { grid, at, contains, edgeFree };
}

function segFree(a, b, blocked) {
  const d = greatCircleKm(a, b), n = Math.max(2, Math.ceil(d / 60));
  const pts = greatCirclePoints(a, b, n);
  return pts.every((p) => !blocked.contains(p.lon, p.lat));
}

function segTime(a, b, tas, windAt, factor) {
  const d = greatCircleKm(a, b) * factor;
  const m = greatCirclePoints(a, b, 2)[1];
  const along = windAt(m.lat, m.lon) * Math.sin(rad(bearing(a, b)));
  return d / Math.max(100, tas + along);
}

export function avoidRoute(a, b, tas, windAt, factor, blocked) {
  if (blocked.contains(a.lon, a.lat) || blocked.contains(b.lon, b.lat)) return null;
  const N = NLAT * NLON, START = N, GOAL = N + 1;
  const dist = new Float64Array(N + 2).fill(Infinity), prev = new Int32Array(N + 2).fill(-1);
  const ptOf = (k) => (k === START ? a : k === GOAL ? b : node(k));
  // 출발·도착 공항을 주변 격자점(약 400km 안)과 잇기
  const near = (p) => {
    const out = [], i0 = Math.round((p.lat - LAT0) / STEP), j0 = Math.round((p.lon + 180) / STEP);
    for (let di = -3; di <= 3; di++) for (let dj = -6; dj <= 6; dj++) {
      const i = i0 + di; if (i < 0 || i >= NLAT) continue;
      const k = idx(i, j0 + dj); if (blocked.grid[k]) continue;
      if (greatCircleKm(p, node(k)) < 400) out.push(k);
    }
    return out;
  };
  const goalNear = new Set(near(b));
  // 작은 이진 힙
  const heap = []; const push = (k, d) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  dist[START] = 0; push(START, 0);
  const MOVES = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 2], [1, -2], [-1, 2], [-1, -2], [2, 1], [2, -1], [-2, 1], [-2, -1]];
  while (heap.length) {
    const [d, k] = pop();
    if (d > dist[k]) continue;
    if (k === GOAL) break;
    const p = ptOf(k);
    let nbrs;
    if (k === START) nbrs = near(a);
    else {
      const i = Math.floor(k / NLON), j = k % NLON;
      nbrs = [];
      for (const [di, dj] of MOVES) { const ii = i + di; if (ii < 0 || ii >= NLAT) continue; const kk = idx(ii, j + dj); if (!blocked.grid[kk] && (!blocked.edgeFree || blocked.edgeFree(p, node(kk)))) nbrs.push(kk); }
      if (goalNear.has(k)) nbrs.push(GOAL);
    }
    for (const kk of nbrs) {
      const nd = d + segTime(p, ptOf(kk), tas, windAt, factor);
      if (nd < dist[kk]) { dist[kk] = nd; prev[kk] = k; push(kk, nd); }
    }
  }
  if (!isFinite(dist[GOAL])) return null;
  let path = []; for (let k = GOAL; k !== -1; k = prev[k]) path.push(ptOf(k)); path.reverse();
  // 지그재그 펴기: 앞으로 건너뛰어도 금지 구역을 지나지 않고 시간이 늘지 않으면 건너뜀
  const smooth = [path[0]]; let i = 0;
  while (i < path.length - 1) {
    let best = i + 1;
    for (let j = Math.min(path.length - 1, i + 40); j > i + 1; j--) {
      if (!segFree(path[i], path[j], blocked)) continue;
      let tDirect = segTime(path[i], path[j], tas, windAt, factor), tPath = 0;
      for (let q = i; q < j; q++) tPath += segTime(path[q], path[q + 1], tas, windAt, factor);
      if (tDirect <= tPath * 1.002) { best = j; break; }
    }
    smooth.push(path[best]); i = best;
  }
  // 선분마다 대원으로 촘촘하게
  let pts = [smooth[0]];
  for (let q = 0; q < smooth.length - 1; q++) {
    const n = Math.max(2, Math.ceil(greatCircleKm(smooth[q], smooth[q + 1]) / 80));
    pts = pts.concat(greatCirclePoints(smooth[q], smooth[q + 1], n).slice(1));
  }
  const prof = flightProfile(pts, tas, windAt, greatCircleKm, factor);
  return { points: unwrap(pts), hours: prof.total, km: prof.totalKm, profile: prof, waypoints: smooth };
}

// 밤 그림자를 부드럽게: 해가 지는 경계(90°) 앞뒤로 얇은 원을 여러 겹 겹쳐서
//  경계에서 멀어질수록 조금씩 어두워지게 한다 (해 질 녘·새벽의 어스름)
export function nightLayers(sun, total = 0.6, from = 80, to = 99, step = 1) {
  const n = Math.round((to - from) / step) + 1;
  const a = 1 - Math.pow(1 - total, 1 / n); // n겹이 모두 겹친 한밤중 = total
  const anti = [sun.lon + 180, -sun.lat];
  const out = [];
  for (let r = to; r >= from - 1e-9; r -= step) out.push({ shape: d3.geoCircle().center(anti).radius(r).precision(2)(), a });
  return out;
}
