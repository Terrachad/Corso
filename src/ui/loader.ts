// The loader, painted by the page's first script (src/loadEarly.ts) so the name is on screen while the app
// itself still loads; the interface (hud.ts) takes it over as it is. When the map file has been read, the plan
// of the city is drawn behind the word, outward from where the car will start, as far as the city is built.
import './tokens.css';
import './loader.css';
import { BRAND } from '../brand';
import { drawKerb, readProgress } from './kerb';
import type { Plan } from './plan';

const LOADER = `
  <div class="c-loader" data-ref="loader" aria-busy="true">
    <div class="c-loader-plan" data-ref="loaderPlan" aria-hidden="true"></div>
    <p class="c-loader-place">${BRAND.place}<span>${BRAND.coordinates}</span></p>
    <div class="c-loader-word" aria-hidden="true"><span>${BRAND.name}</span></div>
    <svg class="c-kerb" data-ref="kerb" aria-hidden="true" focusable="false">
      <path class="c-kerb-bed" pathLength="1"/><path class="c-kerb-line" pathLength="1"/><circle class="c-kerb-goal" r="6"/><circle class="c-kerb-car" r="7"/>
    </svg>
    <p class="c-loader-meta" role="progressbar" aria-label="Building the city" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-ref="loadMeta">
      <span data-ref="loadStage">Downloading the map</span>
      <span class="c-loader-pct"><b data-ref="loadPct">0</b> %</span>
    </p>
    <i data-ref="loadBar" hidden></i>
  </div>`;

/** The loader, once: painted the first time this is called, returned as it is after that. */
export function paintLoader(root = document.getElementById('app')): HTMLElement | null {
  const had = document.querySelector<HTMLElement>('.c-loader');
  if (had || !root) return had;
  document.body.classList.add('v-next');
  if (new URLSearchParams(location.search).get('fx') === '0') document.body.classList.add('fx-off');
  root.insertAdjacentHTML('afterbegin', LOADER);
  const loader = root.querySelector<HTMLElement>('.c-loader')!;
  const bar = loader.querySelector<HTMLElement>('[data-ref="loadBar"]')!;
  const meta = loader.querySelector<HTMLElement>('[data-ref="loadMeta"]')!;
  // (the line is decoration: if it cannot be drawn, the page loads without it)
  try { drawKerb(loader, loader.querySelector('svg.c-kerb') as SVGSVGElement, bar); } catch (e) { console.error(e); }
  readProgress(bar, (v) => meta.setAttribute('aria-valuenow', String(Math.round(v * 100))));
  return loader;
}

/** the city's plan on the loader: metres to the page's height, and how far round the start it shows (share of the shorter side) */
const PLAN_METRES_HIGH = 1800;
const PLAN_REACH = 0.78;

/**
 * The plan on the loader: the canvas set behind the word round the car's start, the houses drawn out from it as the
 * build goes on, and the kerb line sent there (data-goal): the point the dive opens round.
 */
export function showPlanOnLoader(loader: HTMLElement, plan: Plan, bar: HTMLElement) {
  const host = loader.querySelector<HTMLElement>('.c-loader-plan');
  if (!host || !loader.isConnected) return;
  const { canvas } = plan;
  const lay = () => {
    const w = loader.clientWidth, h = loader.clientHeight;
    if (!w || !h) return;
    // the start sits right of the word on a wide page, in the upper half on a narrow one, so neither the word nor
    // the figures stand on it; the plan fades out round it before any edge of the map could show
    const k = h / PLAN_METRES_HIGH / plan.ppm;
    const wide = w > h;
    const sx = Math.round(wide ? w * 0.7 : w * 0.62), sy = Math.round(wide ? h * 0.36 : h * 0.3);
    const [px, py] = plan.px(plan.focus[0], plan.focus[1]);
    canvas.style.transform = `translate(${(sx - px * k).toFixed(1)}px,${(sy - py * k).toFixed(1)}px) scale(${k.toFixed(4)})`;
    host.style.transformOrigin = `${sx}px ${sy}px`;
    const mask = `radial-gradient(circle ${Math.round(Math.min(w, h) * PLAN_REACH)}px at ${sx}px ${sy}px, #000 35%, transparent)`;
    host.style.setProperty('mask-image', mask);
    host.style.setProperty('-webkit-mask-image', mask);
    loader.dataset.goal = `${sx},${sy}`;
  };
  host.append(canvas);
  host.classList.add('in');
  lay();
  new ResizeObserver(lay).observe(loader);
  // drawn outward as the city is built: the nearest houses at once, the furthest when the build is done
  let target = 0;
  readProgress(bar, (v) => { target = v; });
  const from = target;
  const step = () => {
    if (!loader.isConnected || loader.classList.contains('done')) return;
    const share = Math.min(1, Math.max(0, (target - from) / Math.max(0.05, 0.95 - from)));
    const r = target >= 0.95 ? Infinity : 160 + share * share * plan.reach;
    plan.drawTo(r);
    if (!plan.done) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
