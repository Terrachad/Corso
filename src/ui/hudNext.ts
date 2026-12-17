// The markup of ?v=next. It carries the same refs as the classic markup in hud.ts, so the app drives either one;
// what the new interface does by itself (the title, the hand-over, the network's view, the menu) is
// src/ui/shell.ts.
import './next.css';
import './phone.css';
import { BRAND, markSvg } from '../brand';

const REPO = 'https://github.com/Terrachad/Corso';

const SOURCES = `
    <p>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, ODbL.
      Heights of the small buildings the map leaves without one: Comune di Milano, topographic database (DBT 2020), CC BY.
      Textures: CC0 sets from Poly Haven and ambientCG.</p>
    <p>3D models from Sketchfab under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>,
      modified (reduced, rescaled, recoloured):
      <a href="https://sketchfab.com/3d-models/fiat-500-x-outlaw-f412bdec4b494692b9d5d9c03f4178ad" target="_blank" rel="noopener">Fiat 500 x Outlaw</a> by Subin,
      <a href="https://sketchfab.com/3d-models/torre-velasca-be109e894acc462caa901ea35d8c9d23" target="_blank" rel="noopener">Torre Velasca</a> by fox_emperor,
      <a href="https://sketchfab.com/3d-models/fiat-abarth-500-b59a403dfa1d40318c1126e658f87c19" target="_blank" rel="noopener">Fiat Abarth 500</a> by Luquita,
      <a href="https://sketchfab.com/3d-models/2011-fiat-punto-888037316bf8471c96014aeec9975f1d" target="_blank" rel="noopener">2011 Fiat Punto</a> by tonielpro520,
      <a href="https://sketchfab.com/3d-models/toyota-prius-2012-04eaf6b288cc466785365b7d985e3b29" target="_blank" rel="noopener">Toyota Prius 2012</a> by Doz3.
      Tram: <a href="https://sketchfab.com/3d-models/kaohsiung-circular-light-rail-caf-urbos-3-9f95a3e59ed3441a8a58e2b6f0486360" target="_blank" rel="noopener">CAF Urbos 3</a> by JoTrain (Sketchfab Free Standard licence), repainted.</p>
    <p>Type: Bodoni Moda and Schibsted Grotesk, SIL Open Font License. Built on the ideas of the
      <a href="https://github.com/gniziemazity/virtual-world" target="_blank" rel="noopener">Virtual World</a> course by Radu Mariescu-Istodor,
      rewritten from scratch in TypeScript and WebGL.</p>
    <p>Made by Vladyslav Olshevkyi, 2026. <a href="${REPO}" target="_blank" rel="noopener">The code and its decisions</a>.</p>`;

const icon = (name: string) => `<i data-icon="${name}" aria-hidden="true"></i>`;

export function nextMarkup() {
  return `
  <section class="c-title" data-ref="title" aria-labelledby="c-title-word" hidden>
    <p class="c-title-place">${BRAND.place}<span>${BRAND.coordinates}</span></p>
    <h1 class="c-title-word" id="c-title-word" data-ref="titleWord"><span>${BRAND.name}</span></h1>
    <div class="c-title-foot">
      <p class="c-title-pitch">The centre of Milan, built from the map. A small network evolved on these streets drives them: ride along, or take the wheel from it.</p>
      <div class="c-title-go" role="group" aria-label="Start">
        <button data-go="autopilot"><b>Autopilot</b><span>Ride along with the network</span></button>
        <button data-go="drive"><b>Drive</b><span>Take the wheel</span></button>
        <button data-go="evolve"><b>Evolve</b><span>Breed your own driver</span></button>
      </div>
      <p class="c-title-keys">Enter rides along. W or the up arrow takes the wheel.</p>
    </div>
  </section>

  <header class="c-top">
    <a class="c-brand" href="#" data-ref="home" aria-label="${BRAND.name}, ${BRAND.place}: back to the car">
      ${markSvg('text', 'c-brand-mark')}<em data-ref="brandWord">${BRAND.name}</em><span>${BRAND.place}</span>
    </a>
    <nav class="c-modes" aria-label="Mode" data-ref="modes">
      <button data-mode="autopilot" aria-pressed="true">Autopilot</button>
      <button data-mode="evolve" aria-pressed="false">Evolve</button>
      <button data-mode="drive" aria-pressed="false">Drive</button>
      <i class="c-modes-ink" data-ref="modesInk" aria-hidden="true"></i>
    </nav>
    <div class="c-links">
      <button data-ref="modelBtn">Model card</button><button data-ref="aboutBtn">About</button><button data-ref="menuBtn" aria-haspopup="dialog">Menu</button>
    </div>
  </header>

  <section class="c-hud" data-ref="hud" aria-label="The drive">
    <div class="c-drive" data-ref="driveHud">
      <p class="c-wheel" data-ref="wheel">
        <span data-ref="wheelWho">The network drives</span>
        <button class="c-wheel-btn" data-ref="wheelBtn"><span data-ref="wheelDo">Take the wheel</span> <small>Enter</small></button>
      </p>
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

  <aside class="c-instruments" aria-label="Instruments">
    <section class="c-net" data-ref="brain" aria-label="The network's view">
      <button class="c-net-head" data-ref="netToggle" aria-expanded="false" aria-controls="c-net-body">
        <span data-ref="netLabel">The network's view</span><span class="c-net-layout" data-layout></span><span class="c-net-more" data-ref="netMore">Open</span>
      </button>
      <div class="c-net-body" id="c-net-body">
        <div class="c-scope" data-ref="scope">
          <p class="c-scope-read"><span data-ref="scSteer">Steering straight on</span><span data-ref="scPedal">Coasting</span></p>
          <p class="c-scope-read c-scope-mine" data-ref="scMine"></p>
        </div>
        <div class="c-net-host" data-ref="netHost"></div>
        <p class="c-net-note" data-ref="netNote"></p>
      </div>
    </section>
    <section class="c-where" data-ref="where" aria-label="Where to">
      <button class="c-where-head" data-ref="whereToggle" aria-expanded="false" aria-controls="c-where-list"><em>Where to</em><span data-ref="whereCount"></span></button>
      <ul class="c-where-list" id="c-where-list" data-ref="line" aria-label="Places"></ul>
    </section>
  </aside>

  <div class="c-views" role="group" aria-label="View">
    <button data-ref="overview" data-icon="city" aria-pressed="false" title="C">${icon('city')}City</button>
    <button data-ref="follow" data-icon="follow" aria-pressed="true" title="F">${icon('follow')}Follow</button>
    <button data-ref="night" data-icon="night" aria-pressed="false" title="N">${icon('night')}Night</button>
    <button data-ref="sensors" data-icon="perception" aria-pressed="false" title="V">${icon('perception')}Rays</button>
    <button data-ref="place" data-icon="place" aria-pressed="false" title="Then click a street (P)">${icon('place')}Place</button>
    <button data-ref="sound" data-icon="sound" aria-pressed="true" title="The car's sound (M)" hidden>${icon('sound')}Sound</button>
  </div>

  <div class="c-help" data-ref="driveHelp" hidden>
    <p><span class="c-keys">W, A, S, D or the arrows drive; S at a stop reverses, space is the handbrake, R puts you back on the street, M mutes. Enter hands the wheel back. </span>The network rides along: its view shows what it would do.</p>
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

  <dialog class="c-sheet c-menu" data-ref="menu" aria-labelledby="menu-title">
    <form method="dialog"><button class="c-close">Close</button></form>
    <h2 id="menu-title"><em>${BRAND.name}</em> Menu</h2>
    <section>
      <h3>Who drives</h3>
      <div class="c-menu-modes" role="group" aria-label="Mode">
        <button data-menu-mode="autopilot" aria-pressed="true"><b>Autopilot</b><span>The network drives; its view is on screen.</span></button>
        <button data-menu-mode="drive" aria-pressed="false"><b>Drive</b><span>You drive; the network rides along.</span></button>
        <button data-menu-mode="evolve" aria-pressed="false"><b>Evolve</b><span>A population learns in your browser.</span></button>
      </div>
    </section>
    <section>
      <h3>View</h3>
      <div class="c-menu-toggles">
        <button data-menu-click="overview" aria-pressed="false">City view</button>
        <button data-menu-click="night" aria-pressed="false">Night</button>
        <button data-menu-click="sensors" aria-pressed="false">Rays on the street</button>
        <button data-menu-click="follow" aria-pressed="true">Follow the car</button>
        <button data-menu-sound aria-pressed="true">Sound</button>
      </div>
    </section>
    <section class="c-menu-place">
      <h3>Put the car on a street</h3>
      <div class="c-menu-put">
        <label for="c-put">Place</label>
        <select id="c-put" data-ref="putSelect"></select>
        <button class="c-menu-act" data-ref="putBtn">Put it there</button>
      </div>
      <button class="c-menu-act c-menu-pick" data-menu-place>Or pick a street on the picture</button>
      <p class="c-menu-hint">The car faces the way you are looking. P does the same from the keyboard.</p>
    </section>
    <section class="c-menu-keys">
      <h3>Keys</h3>
      <dl class="c-keylist">
        <div><dt>Enter</dt><dd>Take the wheel, or hand it back</dd></div>
        <div><dt>W, A, S, D or the arrows</dt><dd>Drive; in Autopilot they take the wheel at once</dd></div>
        <div><dt>Space</dt><dd>Handbrake</dd></div>
        <div><dt>R</dt><dd>Back on the street</dd></div>
        <div><dt>1, 2, 3</dt><dd>Autopilot, Evolve, Drive</dd></div>
        <div><dt>C, F, N, P</dt><dd>City view, follow, night, place the car</dd></div>
        <div><dt>M</dt><dd>Sound, in Drive</dd></div>
        <div><dt>Esc</dt><dd>This menu, or close what is open</dd></div>
      </dl>
    </section>
    <section class="c-menu-more">
      <button class="c-menu-act" data-menu-open="model">Model card</button>
      <button class="c-menu-act" data-menu-open="about">About</button>
      <a class="c-menu-act" href="${REPO}" target="_blank" rel="noopener">Source</a>
    </section>
  </dialog>

  <dialog class="c-sheet" data-ref="about" aria-labelledby="about-title">
    <form method="dialog"><button class="c-close">Close</button></form>
    <h2 id="about-title"><em>${BRAND.name}</em> A network learned to drive Milan. You can take the wheel.</h2>
    <section>
      <h3>The city</h3>
      <p>About 4 × 4 km of central Milan, from the Darsena to Stazione Centrale, built in your browser from OpenStreetMap:
      <span data-ref="nBuildings">12,500</span> buildings, <span data-ref="nStreets">5,300</span> streets with their widths,
      one-way rules and turn bans, the tram lines, and the traffic lights, stop signs and crossings where they are mapped.
      Streets, kerbs and houses come from the map; rules place the <span data-ref="nTrees">15,000</span> trees, the lamps
      and the street furniture. Heights come from the map where they are tagged and are estimated where they are not.</p>
    </section>
    <section>
      <h3>The driver</h3>
      <p>A <span data-layout></span> neural network: 722 numbers. It reads seven distance rays to the kerb or another
      car, the same rays again for cars only, its speed, the route ahead, its place in the lane, the next stop line and
      how hard it would have to brake for it, and a radar for the cars round it. Two numbers come out: steering, and
      throttle or brake. A route planner picks the streets; the network does the driving.</p>
    </section>
    <section>
      <h3>How it learned</h3>
      <p>By evolution, in a simulated Milan: these streets, with their lights, traffic and trams. Populations of networks
      drive random trips; those that get furthest, keep their lane and arrive soonest become the parents of the next
      generation, with small mutations. The network at the wheel was chosen on trips it had never driven.
      <em>Evolve</em> runs the same process here, in your browser, and lets you hand the wheel to the best of yours.</p>
    </section>
    <section>
      <h3>What it is not</h3>
      <p>It is not a finished driver. It weaves on straight roads and sometimes stalls, and when it crashes or runs a red
      light the screen says so, counts it and starts it again nearby. The other cars follow simple rules. Signal timings
      are invented, because the map records where lights stand, not when they change. There are no pedestrians. Nothing
      runs on a server: the city, the traffic and the network run on your machine.</p>
    </section>
    <footer class="c-sources">${SOURCES}</footer>
  </dialog>`;
}
