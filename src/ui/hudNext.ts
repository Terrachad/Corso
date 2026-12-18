// The markup of ?v=next. It carries the same refs as the classic markup in hud.ts, so the app drives either one.
import './next.css';
import { BRAND, markSvg } from '../brand';
import { drawKerb } from './kerb';

const SOURCES = `
    <p>Built on the ideas of the <a href="https://github.com/gniziemazity/virtual-world" target="_blank" rel="noopener">Virtual World</a>
      self-driving car course by Radu Mariescu-Istodor, rewritten from scratch in TypeScript and WebGL.
      Map data © OpenStreetMap contributors, ODbL.</p>
    <p>3D models from Sketchfab under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>,
      modified (reduced, rescaled, recoloured):
      <a href="https://sketchfab.com/3d-models/fiat-500-x-outlaw-f412bdec4b494692b9d5d9c03f4178ad" target="_blank" rel="noopener">Fiat 500 x Outlaw</a> by Subin,
      <a href="https://sketchfab.com/3d-models/torre-velasca-be109e894acc462caa901ea35d8c9d23" target="_blank" rel="noopener">Torre Velasca</a> by fox_emperor,
      <a href="https://sketchfab.com/3d-models/fiat-abarth-500-b59a403dfa1d40318c1126e658f87c19" target="_blank" rel="noopener">Fiat Abarth 500</a> by Luquita,
      <a href="https://sketchfab.com/3d-models/2011-fiat-punto-888037316bf8471c96014aeec9975f1d" target="_blank" rel="noopener">2011 Fiat Punto</a> by tonielpro520,
      <a href="https://sketchfab.com/3d-models/toyota-prius-2012-04eaf6b288cc466785365b7d985e3b29" target="_blank" rel="noopener">Toyota Prius 2012</a> by Doz3.
      Tram: <a href="https://sketchfab.com/3d-models/kaohsiung-circular-light-rail-caf-urbos-3-9f95a3e59ed3441a8a58e2b6f0486360" target="_blank" rel="noopener">CAF Urbos 3</a> by JoTrain (Sketchfab Free Standard licence), repainted.
      Street models (CC BY 4.0, reworked): <a href="https://sketchfab.com/3d-models/vespa-hp-5431bb42de5743088c849ba080e7ac33" target="_blank" rel="noopener">vespa_HP</a> by fox_amelie, <a href="https://sketchfab.com/3d-models/vespa-150-highpoly-7ca014ea716c4439bbc504ecdcd33629" target="_blank" rel="noopener">Vespa 150 highpoly</a> by Alex_Z, <a href="https://sketchfab.com/3d-models/3december-2021-scooter-39b7d1dd59434817aaab9f72b358d061" target="_blank" rel="noopener">3December 2021 - Scooter</a> by Jack Kelly, <a href="https://sketchfab.com/3d-models/vino-2205f4e69bc64df3aab03c71ab9d7492" target="_blank" rel="noopener">Vino</a> by minghauLoh, <a href="https://sketchfab.com/3d-models/three-cylinder-naked-street-bike-0897a975845647919728095d117a6255" target="_blank" rel="noopener">Three Cylinder Naked Street Bike</a> by Jamie Hamel-Smith, <a href="https://sketchfab.com/3d-models/motorcycle-693e83d86e1e4e5b95e4314dbdd95d40" target="_blank" rel="noopener">Motorcycle</a> by Silas6, <a href="https://sketchfab.com/3d-models/classic-motorcycle-4b76c94d593b4dc297d91c5c545193da" target="_blank" rel="noopener">Classic Motorcycle</a> by Mora, <a href="https://sketchfab.com/3d-models/cafe-racer-c02dec85ac0541b8ab6dd56098706b50" target="_blank" rel="noopener">Cafe Racer</a> by Andrei Milin, <a href="https://sketchfab.com/3d-models/bicycle-e559f6bccecf44a2b73e1da8ffce6b66" target="_blank" rel="noopener">bicycle</a> by CvO, <a href="https://sketchfab.com/3d-models/retro-peugot-bicycle-ee74fcdacb694abfb444cbcc5954526a" target="_blank" rel="noopener">Retro Peugot Bicycle</a> by flewfatoo, <a href="https://sketchfab.com/3d-models/dirt-bicycle-3d-model-5ebd3720da554fa2a60e0fa280c5ae7a" target="_blank" rel="noopener">Dirt bicycle 3D Model</a> by Javier Martín Hidalgo, <a href="https://sketchfab.com/3d-models/tolix-style-bistro-dining-chairs-red-f2423b51fe2141e8857d3f1fa26b33ec" target="_blank" rel="noopener">Tolix Style Bistro Dining Chairs Red</a> by allenbranch, <a href="https://sketchfab.com/3d-models/table-01-242e2d554da84fa6971355b0b71153df" target="_blank" rel="noopener">TABLE 01</a> by LitoStudio, <a href="https://sketchfab.com/3d-models/canarian-cafe-table-6e9f73510e3340e38838c40bcadb0d2f" target="_blank" rel="noopener">Canarian Cafe - Table</a> by Lanzaman, <a href="https://sketchfab.com/3d-models/white-outdoor-umbrella-d6c9705a4f8e421ea473196ab9910088" target="_blank" rel="noopener">White outdoor Umbrella</a> by Ngo.Phuoc.Truong, <a href="https://sketchfab.com/3d-models/ikea-wooden-crate-4c5d81d4b18644df9f9f2959f198f186" target="_blank" rel="noopener">IKEA Wooden Crate</a> by szymon.burek, <a href="https://sketchfab.com/3d-models/fruit-crate-c26b14724fa7479f9e2dfb7a59ae9163" target="_blank" rel="noopener">Fruit Crate</a> by dgeraci. The hire bicycle and Milan's own street pieces (bin, posts, panettone, drinking fountain, stop pole, shelter, docks, pavement board, planters, bench) were modelled for Corso.</p>`;

export function nextMarkup() {
  return `
  <div class="c-loader" data-ref="loader">
    <div class="c-loader-plan" data-ref="loaderPlan" aria-hidden="true"></div>
    <p class="c-loader-place">${BRAND.place}<span>${BRAND.coordinates}</span></p>
    <div class="c-loader-word" aria-hidden="true"><span>${BRAND.name}</span></div>
    <svg class="c-kerb" data-ref="kerb" aria-hidden="true" focusable="false">
      <path class="c-kerb-bed" pathLength="1"/><path class="c-kerb-line" pathLength="1"/><circle class="c-kerb-goal" r="6"/><circle class="c-kerb-car" r="7"/>
    </svg>
    <p class="c-loader-meta">
      <span data-ref="loadStage">Downloading the map</span>
      <span class="c-loader-pct"><b data-ref="loadPct">0</b> %</span>
    </p>
    <i data-ref="loadBar" hidden></i>
  </div>

  <header class="c-top">
    <a class="c-brand" href="#" data-ref="home" aria-label="${BRAND.name}, ${BRAND.place}: back to the car">
      ${markSvg('text', 'c-brand-mark')}<em>${BRAND.name}</em><span>${BRAND.place}</span>
    </a>
    <nav class="c-modes" aria-label="Mode" data-ref="modes">
      <button data-mode="autopilot" aria-pressed="true">Autopilot</button>
      <button data-mode="evolve" aria-pressed="false">Evolve</button>
      <button data-mode="drive" aria-pressed="false">Drive</button>
      <i class="c-modes-ink" data-ref="modesInk" aria-hidden="true"></i>
    </nav>
    <div class="c-links"><button data-ref="modelBtn">Model card</button><button data-ref="aboutBtn">About</button></div>
  </header>

  <div class="c-views" role="group" aria-label="View">
    <button data-ref="overview" data-icon="city" aria-pressed="false"><i></i>City</button>
    <button data-ref="follow" data-icon="follow" aria-pressed="true"><i></i>Follow</button>
    <button data-ref="night" data-icon="night" aria-pressed="false"><i></i>Night</button>
    <button data-ref="sensors" data-icon="perception" aria-pressed="false"><i></i>Perception</button>
    <button data-ref="place" data-icon="place" aria-pressed="false" title="Then click a street (P)"><i></i>Place</button>
    <button data-ref="sound" data-icon="sound" aria-pressed="true" title="The car's sound (M)" hidden><i></i>Sound</button>
  </div>

  <section class="c-hud" data-ref="hud" aria-live="off">
    <div class="c-drive" data-ref="driveHud">
      <p class="c-figure"><span data-ref="speed">0</span><small>km/h</small><small class="c-gear" data-ref="gear"></small><small class="c-limit" data-ref="limit" hidden></small></p>
      <p class="c-street" data-ref="street">—</p>
      <p class="c-trip"><i class="c-turn" aria-hidden="true"></i><span data-ref="dest">—</span><span class="c-sep">·</span><span data-ref="remain">—</span><span class="c-sep" data-ref="etaSep">·</span><span data-ref="eta"></span></p>
      <div class="c-hair"><i data-ref="tripBar"></i></div>
      <dl class="c-tally">
        <div><dt>Trips</dt><dd data-ref="trips">0</dd></div>
        <div><dt>Driven</dt><dd data-ref="km">0.0 km</dd></div>
        <div><dt>Incidents</dt><dd data-ref="crashes">0</dd></div>
      </dl>
    </div>

    <div class="c-evo" data-ref="evoBox" hidden>
      <p class="c-figure"><span data-ref="gen">1</span><small>generation</small></p>
      <p class="c-street"><span data-ref="alive">0</span> still on the road</p>
      <p class="c-trip">Trip <span data-ref="evoTrip">1</span><span class="c-sep">·</span><span data-ref="evoClock">0 s</span></p>
      <canvas class="c-chart" data-ref="chart" aria-label="Best progress per generation"></canvas>
      <div class="c-evo-row">
        <div class="c-seg" role="group" aria-label="Simulation speed" data-ref="speedSeg">
          <button data-speed="1" aria-pressed="true">1×</button>
          <button data-speed="4" aria-pressed="false">4×</button>
          <button data-speed="12" aria-pressed="false">12×</button>
          <button data-speed="999" aria-pressed="false" title="As many simulation steps as fit in each frame">Max</button>
        </div>
        <button class="c-text-btn" data-ref="nextGen">Next generation</button>
      </div>
      <div class="c-evo-row">
        <button class="c-text-btn c-quiet" data-ref="restartScratch">Restart from random</button>
        <button class="c-text-btn c-quiet" data-ref="restartPilot">Start from trained</button>
      </div>
      <button class="c-hand" data-ref="adopt" disabled>Hand the wheel to the best network<i class="c-turn" aria-hidden="true"></i></button>
      <button class="c-text-btn c-quiet" data-ref="restore" hidden>Restore the trained network</button>
    </div>
  </section>

  <aside class="c-where" data-ref="where" aria-label="Destinations">
    <button class="c-where-head" data-ref="whereToggle" aria-expanded="false"><em>Where to</em><span data-ref="whereCount"></span></button>
    <ul class="c-where-list" data-ref="line"></ul>
  </aside>

  <aside class="c-net" data-ref="brain" aria-label="Neural network">
    <button class="c-net-head" data-ref="netToggle" aria-expanded="false">
      <span data-ref="netLabel">Neural network · live</span><span class="c-net-layout" data-layout></span>
    </button>
    <div class="c-net-host" data-ref="netHost"></div>
    <p class="c-net-note" data-ref="netNote"></p>
  </aside>

  <div class="c-help" data-ref="driveHelp" hidden>
    <p><span class="c-keys">W, A, S, D or the arrows drive; S at a stop reverses, space is the handbrake, R puts you back on the street, M mutes. </span>The network rides along; its bars show what it would do.</p>
    <div class="c-pad" data-ref="touchPad">
      <button data-k="left">Left</button>
      <button data-k="brake">Brake</button>
      <button data-k="gas">Go</button>
      <button data-k="right">Right</button>
    </div>
  </div>

  <div class="c-caption" data-ref="toast" role="status" aria-live="polite"></div>
  <div class="c-tip" data-ref="tip" aria-hidden="true"></div>
  <div class="c-labels" data-ref="labels" aria-hidden="true"></div>

  <footer class="c-credits">
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
    <span data-ref="perf" hidden></span>
  </footer>

  <dialog class="c-sheet" data-ref="about" aria-labelledby="about-title">
    <form method="dialog"><button class="c-close">Close</button></form>
    <h2 id="about-title"><em>${BRAND.name}</em> ${BRAND.pitch}</h2>
    <section>
      <h3>The city</h3>
      <p>About 4 × 4 km of central Milan, from the Darsena to Stazione Centrale: <span data-ref="nBuildings">12,500</span> buildings,
      <span data-ref="nStreets">5,300</span> streets with their one-way rules, the tram lines and
      <span data-ref="nTrees">15,000</span> trees, plus the traffic lights, stop signs and zebra crossings where they are mapped. All of it comes from OpenStreetMap; trees inside parks are placed by rule.
      Building heights come from the map where they are tagged and are estimated where they are not.</p>
    </section>
    <section>
      <h3>The driver</h3>
      <p>A <span data-layout></span> neural network. It reads seven distance rays to the road edge or another car, the same seven rays again for cars only, its own speed, two angles toward
      the planned route, its offset from the lane and the distance left. A radar reading gives the gap and closing speed of the car ahead on its lane and of the nearest car anywhere in its path.
      For the next red light or stop sign it gets the distance to the stop line and how hard it would have to brake, and how soon a vehicle crossing its way reaches its lane.
      Two numbers come out: steering, and throttle or brake.</p>
    </section>
    <section>
      <h3>How it learned</h3>
      <p>By evolution. Populations of networks drive random trips across the city. The ones that get furthest, stay in lane
      and arrive soonest become the parents of the next generation, with small mutations. The network at the wheel was evolved
      offline on this street graph and tested on trips it never saw. <em>Evolve</em> runs the same process live in your browser.</p>
    </section>
    <section>
      <h3>What it is not</h3>
      <p>A route planner on the street graph picks the streets, so the network decides how to drive, not where. The other cars follow
      simple traffic rules and obey the same lights. Signal timings are invented, since OpenStreetMap maps where lights are, not
      when they change. There are no pedestrians. When the network crashes or runs a red light you see it, it is counted, and the car
      restarts nearby.</p>
    </section>
    <footer class="c-sources">${SOURCES}</footer>
  </dialog>`;
}

/** The tab takes the mark and the paper; the classic app's head is left as it was. */
function brandHead() {
  const link = (rel: string, href: string, type?: string) => {
    const l = document.createElement('link');
    l.rel = rel;
    l.href = new URL(href, document.baseURI).href;
    if (type) l.type = type;
    document.head.append(l);
  };
  link('icon', 'brand/favicon.svg', 'image/svg+xml');
  link('apple-touch-icon', 'brand/app-icon-180.png');
  link('manifest', 'brand/site.webmanifest');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#efe8da');
  document.querySelector('meta[name="description"]')?.setAttribute('content', BRAND.pitch);
}

/** What the new markup does by itself: the two panels that open, and the loader's kerb line. */
export function wireNext(refs: Record<string, HTMLElement>) {
  brandHead();
  // "Where to" opens from its heading; the network card from anywhere on it
  const opens = (head: HTMLElement, target: HTMLElement) => target.addEventListener('click', () => {
    const open = head.getAttribute('aria-expanded') !== 'true';
    head.setAttribute('aria-expanded', String(open));
    head.parentElement!.classList.toggle('c-open', open);
  });
  opens(refs.whereToggle, refs.whereToggle);
  opens(refs.netToggle, refs.brain);
  drawKerb(refs.loader, refs.kerb as unknown as SVGSVGElement, refs.loadBar);
}
