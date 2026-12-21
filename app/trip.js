// trip.js — 왕복 비행 정리: 시간, 항공유(배럴), 이산화탄소, 피로도
//  모두 '대략 이 정도'를 보여 주는 간단한 모델이다.

// 항공유: 보잉 777-300ER은 순항할 때 시간당 약 7~8톤을 쓴다 (무게에 따라 다름) → 7.5톤으로 놓음
export const FUEL = {
  plane: '보잉 777-300ER',
  kgPerHour: 7500,
  kgPerLiter: 0.8,          // 제트 연료 밀도 약 0.8 kg/L
  litersPerBarrel: 158.987, // 1배럴 = 약 159 L
  co2PerKg: 3.16,           // 연료 1kg을 태우면 이산화탄소 약 3.16kg (ICAO 기준값)
};
export const KG_PER_BARREL = FUEL.kgPerLiter * FUEL.litersPerBarrel; // 약 127 kg

export const fuelKg = (hours) => hours * FUEL.kgPerHour;
export const barrels = (hours) => fuelKg(hours) / KG_PER_BARREL;

// 시차: 경도 15°마다 1시간 (실제 시간대와는 조금 다를 수 있음)
//  + 동쪽으로 가면 몸시계를 앞당겨야 함, − 서쪽
export function clockShift(a, b) {
  let d = b.lon - a.lon;
  d = ((d + 540) % 360) - 180;
  return d / 15;
}

// 피로도 지수 (0~100, 간단한 추정)
//  비행 1시간마다 4점 + 시차 1시간마다 4점 (동쪽으로 가서 몸시계를 앞당기면 1.5배)
//  동쪽 여행의 시차 적응이 더 힘들다는 점을 반영
export function fatigue(hours, shift) {
  const flightPart = hours * 4;
  const lagPart = Math.abs(shift) * 4 * (shift > 0 ? 1.5 : 1);
  return { score: Math.min(100, flightPart + lagPart), flightPart, lagPart };
}
export const fatigueWord = (s) => (s < 40 ? '가벼움' : s < 70 ? '보통' : s < 90 ? '큼' : '매우 큼');
// 흔히 쓰는 어림: 시차 1시간마다 동쪽은 약 1일, 서쪽은 약 2/3일이면 적응
export const recoveryDays = (shift) => Math.abs(shift) * (shift > 0 ? 1 : 2 / 3);

const tripHm = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}시간 ${String(m % 60).padStart(2, '0')}분`; };
const tripN0 = (x) => Math.round(x).toLocaleString('ko-KR');

// 배럴 아이콘: 한 개 = per 배럴, 마지막 extra개는 더 쓴 몫으로 빨갛게
const BARREL = (cls) => `<svg class="bbl ${cls}" viewBox="0 0 12 16" aria-hidden="true"><rect x="1" y="1" width="10" height="14" rx="2.5"/><path d="M1 5.5h10M1 10.5h10"/></svg>`;
function barrelRow(n, per, extraFrom) {
  const k = Math.round(n / per);
  let s = '';
  for (let i = 0; i < k; i++) s += BARREL(i >= extraFrom ? 'extra' : '');
  return s;
}

// legs: [{ name, from, to, hours, km }] (가는 편, 오는 편)
export function tripSummary(legs) {
  const L = legs.map((l) => {
    const shift = clockShift(l.from, l.to);
    return { ...l, bbl: barrels(l.hours), kg: fuelKg(l.hours), shift, fat: fatigue(l.hours, shift) };
  });
  const [o, b] = L;
  const total = { hours: o.hours + b.hours, bbl: o.bbl + b.bbl, kg: o.kg + b.kg };
  const more = o.hours > b.hours ? o : b, less = more === o ? b : o;
  return { legs: L, total, more, less, diffH: more.hours - less.hours, diffBbl: more.bbl - less.bbl };
}

export function tripHTML(sum, { title = '', button = false, compare = null, compareLabel = '' } = {}) {
  const [o, b] = sum.legs;
  const PER = 25; // 아이콘 하나 = 25배럴
  const minK = Math.round(Math.min(o.bbl, b.bbl) / PER);
  const row = (l) => `
    <div class="trow">
      <div class="tname"><b>${l.name}</b><small>${tripHm(l.hours)} · ${tripN0(l.km)} km</small></div>
      <div class="tbbl">${barrelRow(l.bbl, PER, minK)}</div>
      <div class="tval"><b>${tripN0(l.bbl)}</b> 배럴<small>${(l.kg / 1000).toFixed(1)}톤 · CO₂ ${(l.kg * FUEL.co2PerKg / 1000).toFixed(0)}톤</small></div>
    </div>`;
  const fat = (l) => `
    <div class="fcell">
      <span>${l.name}</span>
      <div class="fbar"><i style="width:${l.fat.score}%"></i></div>
      <b>${Math.round(l.fat.score)}</b> <small>${fatigueWord(l.fat.score)} · 비행 ${Math.round(l.fat.flightPart)} + 시차 ${Math.round(l.fat.lagPart)}</small>
      <small>시차 약 ${Math.abs(l.shift).toFixed(1)}시간 (${l.shift > 0 ? '몸시계를 앞당김 · 동쪽' : '몸시계를 늦춤 · 서쪽'}) · 적응에 약 ${recoveryDays(l.shift).toFixed(0)}일</small>
    </div>`;
  return `
    ${title ? `<p class="tend">${title}</p>` : ''}
    ${compare ? detourHTML(compare, sum, compareLabel) : ''}
    <div class="tgrid">
      <div class="tbox"><span>왕복 비행시간</span><b>${tripHm(sum.total.hours)}</b><small>${sum.more.name}이 ${tripHm(sum.diffH)} 더 김</small></div>
      <div class="tbox"><span>왕복 항공유</span><b>${tripN0(sum.total.bbl)} 배럴</b><small>${sum.more.name}이 ${tripN0(sum.diffBbl)}배럴 더 씀</small></div>
      <div class="tbox"><span>왕복 이산화탄소</span><b>${(sum.total.kg * FUEL.co2PerKg / 1000).toFixed(0)}톤</b><small>항공유 ${(sum.total.kg / 1000).toFixed(0)}톤을 태움</small></div>
    </div>
    <div class="trows">${row(o)}${row(b)}</div>
    <p class="tnote">배럴 하나 = 25배럴 · <span class="extra-t">빨간 배럴</span> = 더 오래 걸린 편이 더 쓴 항공유</p>
    <div class="fgrid">${fat(o)}${fat(b)}</div>
    <p class="tnote">항공유: ${FUEL.plane} 시간당 약 ${FUEL.kgPerHour / 1000}톤으로 계산 (1배럴 ≈ ${Math.round(KG_PER_BARREL)} kg). 피로도: 비행 1시간마다 4점 + 시차 1시간마다 4점(동쪽으로 가면 1.5배)으로 만든 간단한 지수입니다.</p>
    ${button ? '<button id="again" type="button" class="again">다시 비행하기</button>' : ''}`;
}

// 영공 우회 전(열림)과 후(닫힘) 비교
function detourHTML(before, after, label = '') {
  const co2 = (kg) => (kg * FUEL.co2PerKg) / 1000;
  const sign = (x, f) => (x >= 0 ? '+' : '−') + f(Math.abs(x));
  const rows = [0, 1].map((i) => {
    const b = before.legs[i], a = after.legs[i];
    return `<tr><td>${a.name}</td><td>${tripHm(b.hours)} → <b>${tripHm(a.hours)}</b></td><td class="up">${sign(a.hours - b.hours, tripHm)}</td>
      <td>${tripN0(b.bbl)} → <b>${tripN0(a.bbl)}</b></td><td class="up">${sign(a.bbl - b.bbl, tripN0)}</td><td class="up">${sign(co2(a.kg - b.kg), (x) => x.toFixed(0))}톤</td></tr>`;
  }).join('');
  const dH = after.total.hours - before.total.hours, dB = after.total.bbl - before.total.bbl, dKg = after.total.kg - before.total.kg;
  const PER = 25, nb = Math.round(before.total.bbl / PER);
  return `
    <div class="detour">
      <p class="dtitle">위험한 하늘을 피해 돌아가면 (우회 전 → 우회 후)${label ? ` · ${label}` : ''}</p>
      <div class="tgrid">
        <div class="tbox dbox"><span>늘어난 왕복 시간</span><b>${sign(dH, tripHm)}</b><small>${tripHm(before.total.hours)} → ${tripHm(after.total.hours)}</small></div>
        <div class="tbox dbox"><span>더 쓴 항공유</span><b>${sign(dB, tripN0)} 배럴</b><small>${tripN0(before.total.bbl)} → ${tripN0(after.total.bbl)} 배럴 (${(dKg / 1000).toFixed(1)}톤)</small></div>
        <div class="tbox dbox"><span>더 나온 이산화탄소</span><b>${sign(co2(dKg), (x) => x.toFixed(0))}톤</b><small>왕복 한 번마다</small></div>
      </div>
      <div class="trows">
        <div class="trow"><div class="tname"><b>우회 전</b><small>하늘이 모두 열려 있을 때</small></div><div class="tbbl">${barrelRow(before.total.bbl, PER, 1e9)}</div><div class="tval"><b>${tripN0(before.total.bbl)}</b> 배럴</div></div>
        <div class="trow"><div class="tname"><b>우회 후</b><small>위험한 하늘을 피할 때</small></div><div class="tbbl">${barrelRow(after.total.bbl, PER, nb)}</div><div class="tval"><b>${tripN0(after.total.bbl)}</b> 배럴</div></div>
      </div>
      <table class="dtable"><tr><th>편</th><th>비행시간</th><th>늘어남</th><th>항공유 (배럴)</th><th>늘어남</th><th>CO₂</th></tr>${rows}</table>
      <p class="tnote">왕복 배럴 그림의 <span class="extra-t">빨간 배럴</span> = 위험한 하늘을 피해 돌아가느라 더 쓴 항공유</p>
    </div>`;
}
