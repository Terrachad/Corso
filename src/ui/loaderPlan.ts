// The plan on the loader: once the map file has been read, the city's houses are drawn behind the word, outward from
// where the car will start, as far as the city has been built; the kerb line climbs to that point (data-goal).
import type { CityMap } from '../city/build.worker';
import { readProgress } from './kerb';
import { Plan } from './plan';

/** how sharp the plan is drawn (canvas pixels per metre), on a desktop and on a phone */
const PLAN_PPM_DESKTOP = 0.5;
const PLAN_PPM_PHONE = 0.34;
/** metres to the page's height, and how far round the start it shows (share of the shorter side) */
const PLAN_METRES_HIGH = 1800;
const PLAN_REACH = 0.78;

/** Draws the plan on the loader, if the loader is still up; a loader already gone is left alone. */
export function planOnLoader(map: CityMap, start: readonly [number, number], phone: boolean, loader: HTMLElement, bar: HTMLElement) {
  const host = loader.querySelector<HTMLElement>('.c-loader-plan');
  if (!host || !loader.isConnected || loader.classList.contains('done')) return;
  const bounds = map.meta.bounds.map((v) => v / 10);
  const plan = new Plan(map.houses, bounds, start, phone ? PLAN_PPM_PHONE : PLAN_PPM_DESKTOP);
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
