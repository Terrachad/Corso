// The loader's kerb line: it runs under the word, rounds the corner on the mark's radius and climbs, drawn as
// far as the map has been built. The app reports progress by scaling the load bar; the line reads it there.

/** how long the line takes to close most of the gap to a new progress value */
const KERB_SETTLE_MS = 260;
/** how far up the page the line climbs after the corner, as a share of the page height */
const KERB_CLIMB = 0.34;
/** the corner: 3.4% of the page width, held between 40 and 64 px */
const kerbRadius = (pageWidth: number) => Math.min(64, Math.max(40, pageWidth * 0.034));

export function drawKerb(loader: HTMLElement, svg: SVGSVGElement, bar: HTMLElement) {
  const bed = svg.querySelector<SVGPathElement>('.c-kerb-bed')!;
  const line = svg.querySelector<SVGPathElement>('.c-kerb-line')!;
  const car = svg.querySelector<SVGCircleElement>('.c-kerb-car')!;
  const word = loader.querySelector<HTMLElement>('.c-loader-word')!;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // body.review is the app's own switch for frames without motion (?still, ?cam)
  const still = () => reduce.matches || document.body.classList.contains('review');
  let length = 0, target = 0, shown = 0, last = 0, running = false;

  const lay = () => {
    const page = loader.getBoundingClientRect();
    if (!page.width) return;
    const r = kerbRadius(page.width), edge = parseFloat(getComputedStyle(loader).paddingRight);
    const y = Math.round(word.getBoundingClientRect().bottom - page.top) + 0.5;
    const x = page.width - edge;
    const d = `M0 ${y}H${x - r}A${r} ${r} 0 0 0 ${x} ${y - r}V${y - r - page.height * KERB_CLIMB}`;
    svg.setAttribute('viewBox', `0 0 ${page.width} ${page.height}`);
    bed.setAttribute('d', d);
    line.setAttribute('d', d);
    length = line.getTotalLength();
    place();
  };
  const place = () => {
    line.style.strokeDashoffset = String(1 - shown);
    // (before the line has been laid there is no path to stand the dot on: asking an empty path for a point throws)
    if (!length) return;
    const p = line.getPointAtLength(shown * length);
    car.setAttribute('cx', p.x.toFixed(1));
    car.setAttribute('cy', p.y.toFixed(1));
  };
  const step = (now: number) => {
    if (!loader.isConnected) { stop(); return; }
    shown += (target - shown) * (1 - Math.exp(-(now - last) / KERB_SETTLE_MS));
    last = now;
    if (target - shown < 0.0005) shown = target;
    place();
    if (shown < target) requestAnimationFrame(step); else running = false;
  };
  const read = () => {
    const v = /scaleX\(([\d.]+)\)/.exec(bar.style.transform);
    if (!v) return;
    target = Math.max(target, Math.min(1, Number(v[1])));
    if (still()) { shown = target; place(); return; }
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(step); }
  };

  const progress = new MutationObserver(read);
  progress.observe(bar, { attributes: true, attributeFilter: ['style'] });
  const size = new ResizeObserver(lay);
  size.observe(loader);
  const stop = () => { progress.disconnect(); size.disconnect(); };
  document.fonts.ready.then(lay);
  lay();
}
