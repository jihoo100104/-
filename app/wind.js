// wind.js — 바람을 눈으로 보이게: 바람을 타고 흘러가는 작은 입자(꼬리 달린 점)
//  입자는 위도·경도 위에 있고, 그 자리의 바람(동서 방향 성분)만큼 매 순간 옆으로 흘러간다.
//  서풍(서→동)은 주황, 동풍(동→서)은 청록, 바람이 셀수록 진하고 꼬리가 길다.

const KM_PER_DEG = 111.2;
const HOURS_PER_SEC = 1.6;   // 화면에서 1초 = 바람이 1.6시간 동안 가는 거리 (보기 좋게 빠르게)
const TAIL_HOURS = 1.4;      // 꼬리 길이 = 바람이 1.4시간 동안 가는 거리

export function createParticles(n = 1100, seed = 11) {
  const rand = d3.randomLcg(seed);
  const spawn = (p = {}) => {
    p.lat = (Math.asin(2 * rand() - 1) * 180) / Math.PI * 0.92; // 넓이에 고르게 (극 가까이는 조금 덜)
    p.lon = rand() * 360 - 180;
    p.life = 2 + rand() * 4;
    p.age = rand() * p.life;
    return p;
  };
  const list = d3.range(n).map(() => spawn());
  return {
    list,
    step(windAt, dtSec) {
      for (const p of list) {
        p.age += dtSec;
        if (p.age > p.life) { spawn(p); p.age = 0; continue; }
        const u = windAt(p.lat, p.lon);
        p.lon += (u * HOURS_PER_SEC * dtSec) / (KM_PER_DEG * Math.max(0.15, Math.cos((p.lat * Math.PI) / 180)));
        if (p.lon > 180) p.lon -= 360; else if (p.lon < -180) p.lon += 360;
      }
    },
  };
}

// 화면에 그릴 경로 문자열: 세기별 4묶음 (서풍 약·강, 동풍 약·강)
//  proj: d3 투영, visible(lon, lat): 보이는지, box: [w, h] 화면 밖은 버림
export function windPaths(parts, windAt, proj, visible, box, scale = 1) {
  const out = { wl: '', ws: '', el: '', es: '' };
  for (const p of parts.list) {
    if (visible && !visible(p.lon, p.lat)) continue;
    const u = windAt(p.lat, p.lon);
    if (Math.abs(u) < 8) continue;
    const dl = (u * TAIL_HOURS) / (KM_PER_DEG * Math.max(0.15, Math.cos((p.lat * Math.PI) / 180)));
    const a = proj([p.lon - dl * scale, p.lat]), b = proj([p.lon, p.lat]);
    if (!a || !b || !isFinite(a[0]) || !isFinite(b[0])) continue;
    if (box && (b[0] < 0 || b[1] < 0 || b[0] > box[0] || b[1] > box[1])) continue;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 200) continue; // 날짜변경선을 넘는 꼬리는 버림
    // 나타날 때와 사라질 때 투명하게 하는 대신 꼬리를 짧게: 나이에 따라 길이 조절
    const fade = Math.min(1, p.age / 0.6, (p.life - p.age) / 0.6);
    const ax = b[0] + (a[0] - b[0]) * fade, ay = b[1] + (a[1] - b[1]) * fade;
    const seg = `M${ax.toFixed(1)},${ay.toFixed(1)}L${b[0].toFixed(1)},${b[1].toFixed(1)}`;
    const key = (u > 0 ? 'w' : 'e') + (Math.abs(u) > 110 ? 's' : 'l');
    out[key] += seg;
  }
  return out;
}

// SVG 그룹 하나에 바람 경로 4개를 만들고, 매 프레임 d만 바꿔서 그린다
export function windLayer(parent, opts = {}) {
  const g = parent.append('g').attr('class', 'windlayer').attr('pointer-events', 'none');
  const w = opts.width || 1.4;
  const styles = {
    wl: ['#e8873a', 0.45, w], ws: ['#ff6a1a', 0.9, w * 1.5],
    el: ['#2a9d8f', 0.5, w], es: ['#13b3a0', 0.9, w * 1.5],
  };
  const paths = {};
  for (const [k, [c, o, sw]] of Object.entries(styles)) {
    paths[k] = g.append('path').attr('fill', 'none').attr('stroke', opts.light ? lighten(c) : c)
      .attr('stroke-opacity', o).attr('stroke-width', sw).attr('stroke-linecap', 'round');
  }
  return {
    g,
    set(d) { for (const k in paths) paths[k].attr('d', d[k] || null); },
  };
}

function lighten(c) {
  return { '#e8873a': '#ffc38a', '#ff6a1a': '#ffd0a0', '#2a9d8f': '#8ff0e0', '#13b3a0': '#b5fff2' }[c] || c;
}

// 비행기에 대한 바람: 앞뒤 성분(+ 뒷바람, − 맞바람)과 옆 성분(+ 오른쪽으로 미는 바람)
//  진행 방위각 θ(북쪽에서 시계 방향), 바람은 동쪽으로 u
//  앞 방향 = (sin θ, cos θ),  오른쪽 방향 = (cos θ, −sin θ)  (동, 북 성분)
export function windOnPlane(u, headingDeg) {
  const t = (headingDeg * Math.PI) / 180;
  return { along: u * Math.sin(t), cross: u * Math.cos(t) };
}
