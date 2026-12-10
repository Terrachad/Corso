// The Model card: what the network is, how it learned and how well it drives, in plain words and measured
// numbers. Data: public/stats/model.json (tools/stats/model-card.ts) and public/stats/training.json
// (tools/stats/training-history.ts, refreshed after every training run).
import { NEXT } from '../flags';

const ORANGE = '#e4510e'; // steering / the network (validated with the dataviz palette checker on --paper)
// throttle / second series: under ?v=next the porphyry of the city palette, so orange stays the only accent
const BLUE = NEXT ? '#8f6f66' : '#2f6fa8';
// section numbers belong to the classic sheet; the sections have no order
const num = (n: string) => (NEXT ? '' : `<sup>${n}</sup>`);

interface Model {
  network: { layout: number[]; weights: number; inputs: string[]; population?: number | null };
  testTrips: { trained: Trips; untrained: Trips; note: string };
  city: { seeds: number; minutesEach: number; km: number; incidents: number; perKm: number; byCause: { cause: string; n: number }[]; repeatSpots: number };
  importance: { input: string; steer: number; throttle: number }[];
  style: { km: number; movingKmh: number; shareStanding: number; laneOffsetRms: number; swervesPerKm: number; samples: number };
}
interface Trips { trips: number; arrived: number; crashed: number; ranRed: number; stalled: number; tightArrived: number; tightTrips: number; otherArrived: number; otherTrips: number; meanTripSeconds: number; meanKmh: number }
interface Training {
  totals: { runs: number; generations: number; hours: number };
  runs: { name: string; note: string; gens: number; seconds: number; baseline: number | null; champion: number | null; validationTrips: number; tight: boolean;
    series: { gen: number[]; best: number[] }; validation: { gen: number[]; champion: number[] } }[];
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const fmt = (n: number, d = 0) => n.toLocaleString('en', { maximumFractionDigits: d, minimumFractionDigits: d });

export function createModelCard(host: HTMLElement) {
  const dlg = document.createElement('dialog');
  dlg.className = NEXT ? 'c-sheet c-model' : 'about model-card';
  dlg.setAttribute('aria-labelledby', 'mc-title');
  dlg.innerHTML = `
    <form method="dialog"><button class="${NEXT ? 'c-close' : 'close'}">Close</button></form>
    ${NEXT ? '' : '<p class="about-kicker">Model card</p>'}
    <h2 id="mc-title"><em>How well</em> it drives, in numbers</h2>
    <div class="mc-body"><p class="mc-loading">Loading the measurements…</p></div>
    <div class="mc-tip" role="status" aria-live="polite" hidden></div>`;
  host.appendChild(dlg);
  const body = dlg.querySelector<HTMLElement>('.mc-body')!;
  const tip = dlg.querySelector<HTMLElement>('.mc-tip')!;
  let loaded = false;

  // one tooltip for every mark: data-tip on the element
  dlg.addEventListener('pointermove', (e) => {
    const t = (e.target as Element).closest<SVGElement | HTMLElement>('[data-tip]');
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t.getAttribute('data-tip');
    tip.hidden = false;
    const r = dlg.getBoundingClientRect();
    tip.style.left = `${Math.min(e.clientX - r.left + 14, r.width - 240)}px`;
    tip.style.top = `${e.clientY - r.top + dlg.scrollTop + 14}px`;
  });
  dlg.addEventListener('pointerleave', () => { tip.hidden = true; });

  async function open() {
    dlg.showModal();
    if (loaded) return;
    try {
      const [m, t] = await Promise.all([
        fetch(new URL('stats/model.json', document.baseURI)).then((r) => r.json()) as Promise<Model>,
        fetch(new URL('stats/training.json', document.baseURI)).then((r) => r.json()) as Promise<Training>,
      ]);
      body.innerHTML = render(m, t);
      loaded = true;
    } catch {
      body.innerHTML = '<p>The measurements could not be loaded.</p>';
    }
  }
  return { open, dialog: dlg };
}

function render(m: Model, t: Training) {
  const tr = m.testTrips.trained, un = m.testTrips.untrained;
  const [ni, nh, no] = m.network.layout;
  return `
  <div class="mc-tiles">
    ${tile(`${tr.arrived}<small>/${tr.trips}</small>`, 'test trips finished', `on routes it never trained on · an untrained network finishes ${un.arrived}`)}
    ${tile(fmt(m.city.perKm, 2), 'incidents per km', `${m.city.incidents} in ${fmt(m.city.km)} km of city driving with traffic`)}
    ${tile(fmt(t.totals.generations), 'generations of evolution', `${fmt(t.totals.hours, 1)} hours of training on a desktop CPU`)}
    ${tile(fmt(m.network.weights), 'numbers it learned', `${ni} inputs · ${nh} hidden neurons · ${no} outputs`)}
  </div>

  <section class="mc-sec">
    <h3>${num('01')}In plain words</h3>
    <div class="mc-explain">
      ${explain('It sees', `Seven invisible rays measure how far the kerb is, like a bat’s sonar. It also knows where its route goes, how fast it is going, whether a light is red, and how far away the car ahead is. That’s ${ni} numbers, read 30 times a second.`, svgSees())}
      ${explain('It thinks', `Those ${ni} numbers flow through ${nh} neurons. Each one adds up its inputs with its own weights and passes the result on. Two numbers come out: how much to steer and how much to accelerate or brake. Nothing about driving is programmed in.`, svgThinks())}
      ${explain('It learns', `Nobody taught it. ${m.network.population ? `${fmt(m.network.population)} random drivers` : 'A population of random drivers'} each tried the same trips, and the best few became parents of the next generation, with small random changes. Repeat that ${fmt(t.totals.generations)} times and good driving appears. This is called neuro-evolution.`, svgLearns())}
      ${explain('It is tested fairly', `It is judged on ${tr.trips} trips it has never seen, with traffic on half of them and a tight corner on half. A network that only memorised its training routes would fail here. It finishes ${tr.arrived}; an untrained one finishes ${un.arrived}.`, svgTested(tr.arrived, un.arrived, tr.trips))}
    </div>
  </section>

  <section class="mc-sec">
    <h3>${num('02')}Learning over time</h3>
    <p class="mc-lede">Test trips finished by the best network so far, across every training run. Each run started from the previous run's best network, after a change to what the car can sense or to how it is tested.</p>
    ${lineage(t)}
    <p class="mc-foot">The test got harder at "Tight corners": half of the trips now include a bend tighter than 6 m, so the line restarts there on the new, harder scale. Hover a dot for that run’s story. Each run is plotted on the test as it stood when that run was made; the figure at the top is the network that ships, on the test as it stands today: ${tr.arrived} of ${tr.trips}.</p>
  </section>

  <section class="mc-sec mc-two">
    <div>
      <h3>${num('03')}Test trips</h3>
      ${tripBars(tr, un)}
    </div>
    <div>
      <h3>${num('04')}In the city</h3>
      <p class="mc-lede">${m.city.seeds} drives of ${m.city.minutesEach} minutes across the city with traffic: ${fmt(m.city.km)} km. Every incident is logged and its cause is classified.</p>
      ${causeBars(m.city)}
    </div>
  </section>

  <section class="mc-sec">
    <h3>${num('05')}What it pays attention to</h3>
    <p class="mc-lede">On ${fmt(m.style.samples)} real driving moments, each input was replaced by its average to see how much the decision changes. Longer bars mean the network relies on that input more.</p>
    ${importance(m.importance)}
  </section>

  <section class="mc-sec">
    <h3>${num('06')}Honest limits</h3>
    <ul class="mc-limits">
      <li><b>It weaves.</b> It swerves sharply about ${fmt(m.style.swervesPerKm)} times per km of straight road, often towards a side-street opening. Training never rewarded smooth steering; a retrain that does is planned.</li>
      <li><b>It doesn't choose the route.</b> A classic A* planner picks the streets. The network only drives them.</li>
      <li><b>The world is simplified.</b> There are no pedestrians or cyclists. Traffic lights are mapped where they really are, but their timings are invented.</li>
      <li><b>When it fails, you see it.</b> Every crash and red light is counted in the corner of the screen. The car restarts close by.</li>
    </ul>
    <p class="mc-foot">Driving style on a 40-minute cruise: ${fmt(m.style.movingKmh)} km/h average while moving, ${fmt(m.style.shareStanding * 100)}% of the time standing (lights, queues), ${fmt(m.style.laneOffsetRms, 2)} m typical distance from the lane line.</p>
  </section>`;
}

const tile = (big: string, label: string, sub: string) => `<div class="mc-tile"><b>${big}</b><span>${label}</span><small>${sub}</small></div>`;
const explain = (h: string, p: string, svg: string) => `<article><div class="mc-fig" aria-hidden="true">${svg}</div><h4>${h}</h4><p>${p}</p></article>`;

// ---------------------------------------------------------------- tiny explainer diagrams
function svgSees() {
  const rays = [-75, -45, -20, 0, 20, 45, 75].map((d, i) => {
    const a = ((d - 90) * Math.PI) / 180, len = [40, 52, 70, 78, 70, 52, 40][i];
    return `<line x1="60" y1="70" x2="${(60 + Math.cos(a) * len).toFixed(1)}" y2="${(70 + Math.sin(a) * len).toFixed(1)}" stroke="${ORANGE}" stroke-width="1.5" stroke-linecap="round" opacity="${0.45 + i % 2 * 0.3}"/>`;
  }).join('');
  return `<svg viewBox="0 0 120 84">${rays}<rect x="53" y="64" width="14" height="18" rx="4" fill="#17140f"/></svg>`;
}
function svgThinks() {
  const col = (x: number, n: number, h: number) => Array.from({ length: n }, (_, i) => [x, 8 + (i + 0.5) * (h / n)]);
  const a = col(14, 6, 68), b = col(60, 5, 68), c = col(106, 2, 68);
  let l = '';
  for (const p of a) for (const q of b) l += `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="#17140f" stroke-opacity="0.18"/>`;
  for (const p of b) for (const q of c) l += `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="${ORANGE}" stroke-opacity="0.45"/>`;
  const dots = [...a, ...b].map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="#17140f"/>`).join('') + c.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${ORANGE}"/>`).join('');
  return `<svg viewBox="0 0 120 84">${l}${dots}</svg>`;
}
function svgLearns() {
  let s = '';
  for (let g = 0; g < 4; g++) for (let i = 0; i < 7; i++) {
    const best = i < 2;
    s += `<circle cx="${16 + i * 15}" cy="${12 + g * 20}" r="${best ? 4.2 : 3.2}" fill="${best ? ORANGE : '#17140f'}" opacity="${best ? 1 : 0.25 + g * 0.12}"/>`;
  }
  return `<svg viewBox="0 0 120 84">${s}</svg>`;
}
function svgTested(a: number, u: number, n: number) {
  const w = 96;
  return `<svg viewBox="0 0 120 84">
    <rect x="12" y="20" width="${w}" height="12" rx="2" fill="#17140f" opacity="0.08"/><rect x="12" y="20" width="${(w * a) / n}" height="12" rx="2" fill="${ORANGE}"/>
    <rect x="12" y="52" width="${w}" height="12" rx="2" fill="#17140f" opacity="0.08"/><rect x="12" y="52" width="${Math.max(2, (w * u) / n)}" height="12" rx="2" fill="#17140f" opacity="0.5"/>
    <text x="12" y="15" font-size="8" fill="#3a352d">trained</text><text x="12" y="47" font-size="8" fill="#3a352d">untrained</text></svg>`;
}

// ---------------------------------------------------------------- charts
function lineage(t: Training) {
  const W = 920, H = 260, L = 44, R = 16, T = 18, B = 46;
  const total = t.runs.reduce((p, r) => p + r.gens, 0);
  const x = (g: number) => L + (g / total) * (W - L - R);
  const y = (v: number) => T + (1 - v / 48) * (H - T - B);
  let off = 0, path = '', bands = '', marks = '', labels = '';
  let last: number | null = null;
  t.runs.forEach((r, i) => {
    const x0 = x(off), x1 = x(off + r.gens);
    bands += `<rect x="${x0.toFixed(1)}" y="${T}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${H - T - B}" fill="#17140f" opacity="${i % 2 ? 0.035 : 0}"/>`;
    // run name under the axis (skipped when the band is too narrow to hold it)
    if (x1 - x0 > 60) labels += `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${H - B + 18}" text-anchor="middle" class="mc-ax">${esc(r.name)}</text>`;
    const pts: [number, number][] = [];
    if (r.baseline !== null) pts.push([off, r.baseline]);
    r.validation.gen.forEach((g, k) => pts.push([off + g, r.validation.champion[k]]));
    if (!pts.length && last !== null) pts.push([off, last]);
    // the line breaks where the test itself changed (a harder set is not comparable to the old one)
    pts.forEach(([g, v], k) => {
      const move = !path || (k === 0 && i > 0 && r.tight !== t.runs[i - 1].tight);
      path += `${move ? 'M' : 'L'}${x(g).toFixed(1)},${y(v).toFixed(1)} `;
      last = v;
    });
    const end = pts[pts.length - 1];
    if (end) marks += `<circle cx="${x(end[0]).toFixed(1)}" cy="${y(end[1]).toFixed(1)}" r="9" fill="transparent" data-tip="${esc(r.name)}: ${r.baseline ?? '?'} → ${end[1]} of ${r.validationTrips} test trips in ${fmt(r.gens)} generations (${fmt(r.seconds / 3600, 1)} h). ${esc(r.note)}"/><circle cx="${x(end[0]).toFixed(1)}" cy="${y(end[1]).toFixed(1)}" r="4" fill="${ORANGE}" stroke="#efeae2" stroke-width="2" pointer-events="none"/>`;
    off += r.gens;
  });
  const grid = [0, 12, 24, 36, 48].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#17140f" stroke-opacity="${v ? 0.08 : 0.25}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="mc-ax">${v}</text>`).join('');
  return `<figure class="mc-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Test trips finished by the best network across ${t.runs.length} training runs, rising from ${t.runs[0].baseline} to ${t.runs[t.runs.length - 1].champion} of 48.">
    ${bands}${grid}<path d="${path}" fill="none" stroke="${ORANGE}" stroke-width="2" stroke-linejoin="round"/>${marks}${labels}
    <text x="${L}" y="${T - 6}" class="mc-ax">test trips finished (of 48)</text>
    <text x="${W - R}" y="${H - 6}" text-anchor="end" class="mc-ax">${fmt(total)} generations →</text></svg>
    <details class="mc-table"><summary>Show as a table</summary><table><thead><tr><th>Run</th><th>Generations</th><th>Hours</th><th>Test trips, start → end</th></tr></thead><tbody>
    ${t.runs.map((r) => `<tr><td>${esc(r.name)}</td><td>${fmt(r.gens)}</td><td>${fmt(r.seconds / 3600, 1)}</td><td>${r.baseline ?? '–'} → ${r.champion ?? '–'} of ${r.validationTrips}${r.tight ? ' (harder set)' : ''}</td></tr>`).join('')}
    </tbody></table></details></figure>`;
}

function hbar(rows: { label: string; v: number; max: number; tip: string; color?: string; text: string }[], w = 380, labelW = 150) {
  const rowH = 28, H = rows.length * rowH + 6;
  return `<svg viewBox="0 0 ${w} ${H}" class="mc-hbar" role="img">${rows.map((r, i) => {
    const bw = Math.max(3, ((w - labelW - 56) * r.v) / r.max);
    const yy = 4 + i * rowH;
    return `<g data-tip="${esc(r.tip)}"><rect x="0" y="${yy}" width="${w}" height="${rowH - 2}" fill="transparent"/>
      <text x="0" y="${yy + 16}" class="mc-lab">${esc(r.label)}</text>
      <rect x="${labelW}" y="${yy + 6}" width="${bw.toFixed(1)}" height="12" rx="2" fill="${r.color ?? ORANGE}"/>
      <text x="${(labelW + bw + 8).toFixed(1)}" y="${yy + 16}" class="mc-val">${r.text}</text></g>`;
  }).join('')}</svg>`;
}

function tripBars(tr: Trips, un: Trips) {
  const n = tr.trips;
  return `<p class="mc-lede">${n} held-out trips, 0.5–1.4 km each, through the real street network.</p>` + hbar([
    { label: 'Trained: finished', v: tr.arrived, max: n, text: `${tr.arrived} of ${n}`, tip: `Trained network: finished ${tr.arrived} of ${n} test trips, average ${fmt(tr.meanKmh)} km/h` },
    { label: '…with a tight bend', v: tr.tightArrived, max: tr.tightTrips, text: `${tr.tightArrived} of ${tr.tightTrips}`, tip: `Trips with a bend tighter than 6 m: ${tr.tightArrived} of ${tr.tightTrips} finished` },
    { label: '…without', v: tr.otherArrived, max: tr.otherTrips, text: `${tr.otherArrived} of ${tr.otherTrips}`, tip: `Other trips: ${tr.otherArrived} of ${tr.otherTrips} finished` },
    { label: 'Trained: crashed', v: tr.crashed, max: n, text: `${tr.crashed}`, tip: `Crashes on the test trips: ${tr.crashed}; red lights run: ${tr.ranRed}` },
    { label: 'Untrained: finished', v: un.arrived, max: n, color: '#6f685d', text: `${un.arrived} of ${n}`, tip: `A network with random weights finishes ${un.arrived} of ${n}: it mostly sits still or wanders.` },
  ]);
}

function causeBars(c: Model['city']) {
  const max = Math.max(...c.byCause.map((b) => b.n), 1);
  const nice = (s: string) => s.replace(/^collision: side\/crossing$/, 'Hit at a crossing').replace(/^collision: ran into the car ahead$/, 'Hit the car ahead').replace(/^off-road: bend taken too fast$/, 'Bend too fast').replace(/^off-road: /, 'Off road: ').replace(/^signal: /, 'Red light: ');
  return hbar(c.byCause.map((b) => ({ label: nice(b.cause), v: b.n, max, text: `${b.n}`, tip: `${nice(b.cause)}: ${b.n} of ${c.incidents} incidents (${b.cause})` }))) +
    `<p class="mc-foot">${c.repeatSpots === 0 ? 'No spot failed twice.' : `${c.repeatSpots} spots failed more than once.`} A safety bar of 0.25 incidents per km is checked after every training run.</p>`;
}

function importance(rows: Model['importance']) {
  const sorted = [...rows].sort((a, b) => b.steer + b.throttle - (a.steer + a.throttle));
  const max = Math.max(...sorted.map((r) => Math.max(r.steer, r.throttle)));
  const W = 760, rowH = 22, labelW = 110, H = sorted.length * rowH + 8, bwMax = (W - labelW - 80) / 2;
  const bars = sorted.map((r, i) => {
    const yy = 4 + i * rowH;
    const s = (bwMax * r.steer) / max, th = (bwMax * r.throttle) / max;
    return `<g data-tip="${esc(r.input)}: ${fmt(r.steer * 100, 1)}% of the steering decision, ${fmt(r.throttle * 100, 1)}% of the throttle decision">
      <rect x="0" y="${yy}" width="${W}" height="${rowH}" fill="transparent"/>
      <text x="0" y="${yy + 15}" class="mc-lab">${esc(r.input)}</text>
      <rect x="${labelW}" y="${yy + 5}" width="${Math.max(2, s).toFixed(1)}" height="11" rx="2" fill="${ORANGE}"/>
      <rect x="${labelW + bwMax + 40}" y="${yy + 5}" width="${Math.max(2, th).toFixed(1)}" height="11" rx="2" fill="${BLUE}"/></g>`;
  }).join('');
  return `<figure class="mc-chart"><div class="mc-legend"><span><i style="background:${ORANGE}"></i>steering</span><span><i style="background:${BLUE}"></i>throttle and brake</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Share of each decision explained by each input">
    ${bars}</svg>
    <details class="mc-table"><summary>Show as a table</summary><table><thead><tr><th>Input</th><th>Steering</th><th>Throttle / brake</th></tr></thead><tbody>
    ${sorted.map((r) => `<tr><td>${esc(r.input)}</td><td>${fmt(r.steer * 100, 1)}%</td><td>${fmt(r.throttle * 100, 1)}%</td></tr>`).join('')}
    </tbody></table></details></figure>`;
}
