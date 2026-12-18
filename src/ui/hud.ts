// Markup for the interface. app (main.ts) owns behaviour; this file only builds DOM and returns refs.
import { NEXT } from '../flags';
import { nextMarkup, wireNext } from './hudNext';

export function buildHud(root: HTMLElement) {
  root.innerHTML = NEXT ? nextMarkup() : classicMarkup();
  const refs: Record<string, HTMLElement> = {};
  root.querySelectorAll<HTMLElement>('[data-ref]').forEach((n) => { refs[n.dataset.ref!] = n; });
  if (NEXT) wireNext(refs);
  return refs;
}

function classicMarkup() {
  return `
  <div class="intro" data-ref="loader">
    <div class="intro-word" aria-hidden="true"><span>Milano</span></div>
    <div class="intro-meta">
      <span data-ref="loadStage">Downloading the map</span>
      <span class="intro-pct"><b data-ref="loadPct">0</b>%</span>
    </div>
    <div class="intro-rule"><i data-ref="loadBar"></i></div>
    <p class="intro-coord">45.4642° N &nbsp; 9.1900° E</p>
  </div>

  <div class="scrim scrim-top" aria-hidden="true"></div>
  <div class="scrim scrim-bottom" aria-hidden="true"></div>
  <div class="scrim scrim-right" aria-hidden="true"></div>

  <header class="top">
    <a class="wordmark" href="#" data-ref="home" aria-label="Milano Autopilot">
      <em>Milano</em><span>Autopilot</span>
    </a>
    <nav class="modes" aria-label="Mode" data-ref="modes">
      <button data-mode="autopilot" aria-pressed="true"><sup>01</sup>Autopilot</button>
      <button data-mode="evolve" aria-pressed="false"><sup>02</sup>Evolve</button>
      <button data-mode="drive" aria-pressed="false"><sup>03</sup>Drive</button>
      <i class="modes-ink" data-ref="modesInk" aria-hidden="true"></i>
    </nav>
    <div class="top-links"><button class="about-link" data-ref="modelBtn">Model card</button><button class="about-link" data-ref="aboutBtn">About</button></div>
  </header>

  <div class="toggles" role="group" aria-label="View">
    <button data-ref="overview" aria-pressed="false"><i></i>City view</button>
    <button data-ref="follow" aria-pressed="true"><i></i>Follow car</button>
    <button data-ref="night" aria-pressed="false"><i></i>Night</button>
    <button data-ref="sensors" aria-pressed="true"><i></i>Sensors</button>
    <button data-ref="place" aria-pressed="false" title="Then click a street (P)"><i></i>Place car</button>
    <button data-ref="sound" aria-pressed="true" title="The car's sound (M)" hidden><i></i>Sound</button>
  </div>

  <section class="hud" data-ref="hud" aria-live="off">
    <div class="hud-drive" data-ref="driveHud">
      <div class="speed"><span data-ref="speed">0</span><small>km/h</small><small class="gear" data-ref="gear"></small><small class="limit" data-ref="limit" hidden></small></div>
      <div class="street" data-ref="street">—</div>
      <div class="trip-line"><span class="arrow">→</span> <span data-ref="dest">—</span><span class="sep">·</span><span data-ref="remain">—</span><span class="sep" data-ref="etaSep">·</span><span data-ref="eta"></span></div>
      <div class="hair"><i data-ref="tripBar"></i></div>
      <dl class="tally">
        <div><dt>Trips</dt><dd data-ref="trips">0</dd></div>
        <div><dt>Driven</dt><dd data-ref="km">0.0 km</dd></div>
        <div><dt>Incidents</dt><dd data-ref="crashes">0</dd></div>
      </dl>
    </div>

    <div class="hud-evo" data-ref="evoBox" hidden>
      <div class="gen-label">Generation</div>
      <div class="speed"><span data-ref="gen">1</span></div>
      <div class="street"><span data-ref="alive">0</span> still on the road</div>
      <div class="trip-line">Trip <span data-ref="evoTrip">1</span><span class="sep">·</span><span data-ref="evoClock">0 s</span></div>
      <canvas class="chart" data-ref="chart" aria-label="Best progress per generation"></canvas>
      <div class="evo-actions">
        <div class="seg" role="group" aria-label="Simulation speed" data-ref="speedSeg">
          <button data-speed="1" aria-pressed="true">1×</button>
          <button data-speed="4" aria-pressed="false">4×</button>
          <button data-speed="12" aria-pressed="false">12×</button>
          <button data-speed="999" aria-pressed="false" title="As many simulation steps as fit in each frame">Max</button>
        </div>
        <button class="text-btn" data-ref="nextGen">Next generation</button>
      </div>
      <div class="evo-actions">
        <button class="text-btn quiet" data-ref="restartScratch">Restart from random</button>
        <button class="text-btn quiet" data-ref="restartPilot">Start from trained</button>
      </div>
      <button class="cta" data-ref="adopt" disabled><span>Hand the wheel to the best network</span><i>→</i></button>
      <button class="text-btn quiet restore" data-ref="restore" hidden>Restore the trained network</button>
    </div>
  </section>

  <aside class="where" data-ref="where" aria-label="Destinations">
    <button class="where-head" data-ref="whereToggle" aria-expanded="true"><em>Where to</em><span data-ref="whereCount"></span></button>
    <ol class="where-list" data-ref="line"></ol>
  </aside>

  <aside class="brain" data-ref="brain" aria-label="Neural network">
    <div class="brain-head">
      <span data-ref="netLabel">Neural network · live</span>
      <span class="dim">27 · 24 · 2</span>
    </div>
    <div class="net-host" data-ref="netHost"></div>
    <p class="brain-note" data-ref="netNote"></p>
  </aside>

  <div class="drive-help" data-ref="driveHelp" hidden>
    <span class="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>
    <span>Drive with the keys or a gamepad: S held at a stop reverses, space is the handbrake, R puts you back on the street, M is the sound. The network rides along; its bars show what it would do.</span>
    <div class="touch-pad" data-ref="touchPad">
      <button data-k="left" aria-label="Steer left">←</button>
      <button data-k="brake" aria-label="Brake">Brake</button>
      <button data-k="gas" aria-label="Accelerate">Go</button>
      <button data-k="right" aria-label="Steer right">→</button>
    </div>
  </div>

  <div class="caption" data-ref="toast" role="status" aria-live="polite"></div>
  <div class="cursor-tip" data-ref="tip" aria-hidden="true"></div>
  <div class="labels" data-ref="labels" aria-hidden="true"></div>

  <footer class="credits">
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
    <span class="perf" data-ref="perf" hidden></span>
  </footer>

  <dialog class="about" data-ref="about" aria-labelledby="about-title">
    <form method="dialog"><button class="close" aria-label="Close">Close</button></form>
    <p class="about-kicker">About this piece</p>
    <h2 id="about-title"><em>A network</em> that learned the streets of Milan</h2>
    <div class="about-grid">
      <section>
        <h3><sup>01</sup>The city</h3>
        <p>About 4 × 4 km of central Milan, from the Darsena to Stazione Centrale: <span data-ref="nBuildings">12,500</span> buildings,
        <span data-ref="nStreets">5,300</span> streets with their one-way rules, the tram lines and
        <span data-ref="nTrees">15,000</span> trees, plus the traffic lights, stop signs and zebra crossings exactly where they are mapped. All of it comes from OpenStreetMap; trees inside parks are placed procedurally.
        Building heights come from the map where they're tagged and are estimated where they aren't.</p>
      </section>
      <section>
        <h3><sup>02</sup>The driver</h3>
        <p>A 27 · 24 · 2 neural network. It sees seven distance rays (road edge or another car), the same seven rays again for cars only, its own speed, two angles toward
        the planned route, its offset from the lane, the distance left, a radar reading of the car ahead on its lane and of the nearest car anywhere in its path (gap and closing speed for each) and,
        for the next red light or stop sign, how far away the stop line is and how hard it would have to brake, and how soon a vehicle crossing its way reaches its lane. It outputs steering and throttle or brake. No rule tells it to slow down
        before a corner or to stop at a red.</p>
      </section>
      <section>
        <h3><sup>03</sup>How it learned</h3>
        <p>Neuro-evolution. Populations of networks drive random trips across the city. The ones that get furthest, stay in lane
        and arrive soonest become the parents of the next generation, with small mutations. The network you see was evolved
        offline on this street graph and tested on trips it never saw. <em>Evolve</em> runs the same process live in your browser.</p>
      </section>
      <section>
        <h3><sup>04</sup>What it is not</h3>
        <p>An A* planner on the street graph picks the route, so the network decides how to drive, not where. The other cars follow
        simple traffic rules and obey the same lights. Signal timings are invented, since OpenStreetMap maps where lights are, not
        when they change. There are no pedestrians. When the network does crash or runs a red, you'll see it, it's counted, and the car
        restarts nearby.</p>
      </section>
    </div>
    <p class="credit-line">Built on the ideas of the <a href="https://github.com/gniziemazity/virtual-world" target="_blank" rel="noopener">Virtual World</a>
      self-driving car course by Radu Mariescu-Istodor, rewritten from scratch in TypeScript and WebGL.
      Map data © OpenStreetMap contributors, ODbL.</p>
    <p class="credit-line">3D models from Sketchfab under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>,
      modified (reduced, rescaled, recoloured):
      <a href="https://sketchfab.com/3d-models/fiat-500-x-outlaw-f412bdec4b494692b9d5d9c03f4178ad" target="_blank" rel="noopener">Fiat 500 x Outlaw</a> by Subin,
      <a href="https://sketchfab.com/3d-models/torre-velasca-be109e894acc462caa901ea35d8c9d23" target="_blank" rel="noopener">Torre Velasca</a> by fox_emperor,
      <a href="https://sketchfab.com/3d-models/fiat-abarth-500-b59a403dfa1d40318c1126e658f87c19" target="_blank" rel="noopener">Fiat Abarth 500</a> by Luquita,
      <a href="https://sketchfab.com/3d-models/2011-fiat-punto-888037316bf8471c96014aeec9975f1d" target="_blank" rel="noopener">2011 Fiat Punto</a> by tonielpro520,
      <a href="https://sketchfab.com/3d-models/toyota-prius-2012-04eaf6b288cc466785365b7d985e3b29" target="_blank" rel="noopener">Toyota Prius 2012</a> by Doz3.
      Tram: <a href="https://sketchfab.com/3d-models/kaohsiung-circular-light-rail-caf-urbos-3-9f95a3e59ed3441a8a58e2b6f0486360" target="_blank" rel="noopener">CAF Urbos 3</a> by JoTrain (Sketchfab Free Standard licence), repainted.
      Street models (CC BY 4.0, reworked): <a href="https://sketchfab.com/3d-models/vespa-hp-5431bb42de5743088c849ba080e7ac33" target="_blank" rel="noopener">vespa_HP</a> by fox_amelie, <a href="https://sketchfab.com/3d-models/vespa-150-highpoly-7ca014ea716c4439bbc504ecdcd33629" target="_blank" rel="noopener">Vespa 150 highpoly</a> by Alex_Z, <a href="https://sketchfab.com/3d-models/3december-2021-scooter-39b7d1dd59434817aaab9f72b358d061" target="_blank" rel="noopener">3December 2021 - Scooter</a> by Jack Kelly, <a href="https://sketchfab.com/3d-models/vino-2205f4e69bc64df3aab03c71ab9d7492" target="_blank" rel="noopener">Vino</a> by minghauLoh, <a href="https://sketchfab.com/3d-models/three-cylinder-naked-street-bike-0897a975845647919728095d117a6255" target="_blank" rel="noopener">Three Cylinder Naked Street Bike</a> by Jamie Hamel-Smith, <a href="https://sketchfab.com/3d-models/motorcycle-693e83d86e1e4e5b95e4314dbdd95d40" target="_blank" rel="noopener">Motorcycle</a> by Silas6, <a href="https://sketchfab.com/3d-models/classic-motorcycle-4b76c94d593b4dc297d91c5c545193da" target="_blank" rel="noopener">Classic Motorcycle</a> by Mora, <a href="https://sketchfab.com/3d-models/cafe-racer-c02dec85ac0541b8ab6dd56098706b50" target="_blank" rel="noopener">Cafe Racer</a> by Andrei Milin, <a href="https://sketchfab.com/3d-models/bicycle-e559f6bccecf44a2b73e1da8ffce6b66" target="_blank" rel="noopener">bicycle</a> by CvO, <a href="https://sketchfab.com/3d-models/retro-peugot-bicycle-ee74fcdacb694abfb444cbcc5954526a" target="_blank" rel="noopener">Retro Peugot Bicycle</a> by flewfatoo, <a href="https://sketchfab.com/3d-models/dirt-bicycle-3d-model-5ebd3720da554fa2a60e0fa280c5ae7a" target="_blank" rel="noopener">Dirt bicycle 3D Model</a> by Javier Martín Hidalgo, <a href="https://sketchfab.com/3d-models/tolix-style-bistro-dining-chairs-red-f2423b51fe2141e8857d3f1fa26b33ec" target="_blank" rel="noopener">Tolix Style Bistro Dining Chairs Red</a> by allenbranch, <a href="https://sketchfab.com/3d-models/table-01-242e2d554da84fa6971355b0b71153df" target="_blank" rel="noopener">TABLE 01</a> by LitoStudio, <a href="https://sketchfab.com/3d-models/canarian-cafe-table-6e9f73510e3340e38838c40bcadb0d2f" target="_blank" rel="noopener">Canarian Cafe - Table</a> by Lanzaman, <a href="https://sketchfab.com/3d-models/white-outdoor-umbrella-d6c9705a4f8e421ea473196ab9910088" target="_blank" rel="noopener">White outdoor Umbrella</a> by Ngo.Phuoc.Truong, <a href="https://sketchfab.com/3d-models/ikea-wooden-crate-4c5d81d4b18644df9f9f2959f198f186" target="_blank" rel="noopener">IKEA Wooden Crate</a> by szymon.burek, <a href="https://sketchfab.com/3d-models/fruit-crate-c26b14724fa7479f9e2dfb7a59ae9163" target="_blank" rel="noopener">Fruit Crate</a> by dgeraci. The hire bicycle and Milan's own street pieces (bin, posts, panettone, drinking fountain, stop pole, shelter, docks, pavement board, planters, bench) were modelled for Corso.</p>
  </dialog>`;
}

export function fmtDistance(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.max(0, Math.round(m / 10) * 10)} m`;
}
