// Preview harness (review/ is not shipped): the real interface markup and styles over a saved frame of the
// app, without the 3D app. Values typed in here are stand-ins for what main.ts writes while driving.
import '../../../src/styles.css';
import '@fontsource/bodoni-moda/400.css';
import '@fontsource/bodoni-moda/400-italic.css';
import '@fontsource/bodoni-moda/500.css';
import '@fontsource/schibsted-grotesk/400.css';
import '@fontsource/schibsted-grotesk/500.css';
import '@fontsource/schibsted-grotesk/600.css';
import { buildHud } from '../../../src/ui/hud';
import { NetworkView } from '../../../src/ui/networkView';
import { createModelCard } from '../../../src/ui/modelCard';
import { Brain } from '../../../src/sim/brain';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'drive';
const next = q.get('v') === 'next';
if (next) document.body.classList.add('v-next');
const scene = document.getElementById('scene') as HTMLCanvasElement;
scene.style.background = `url(/review/${q.get('bg') ?? 'k1-a'}.jpg) center / cover`;
if (state === 'loader') document.body.classList.add('review');
const ui = buildHud(document.getElementById('app')!);
// ?t=<ms> holds the loader word at that moment of its rise
if (q.has('t')) {
  const word = ui.loader.querySelector<HTMLElement>('.c-loader-word span, .intro-word span')!;
  word.style.setProperty('animation', 'c-rise 1300ms cubic-bezier(0.2, 0.9, 0.1, 1) both paused', 'important');
  word.style.setProperty('animation-delay', `-${q.get('t')}ms`, 'important');
}
const places = ['Arco della Pace', "Sant'Ambrogio", 'Darsena', 'Parco Sempione', 'Castello Sforzesco', 'Colonne di San Lorenzo', 'Porta Garibaldi', 'Pinacoteca di Brera', 'Teatro alla Scala', 'Torre UniCredit', 'Galleria Vittorio Emanuele II', 'Piazza Gae Aulenti', 'Bosco Verticale', 'Duomo di Milano', 'Piazza San Babila', 'Giardini Montanelli', 'Stazione Centrale', 'Porta Venezia'];
for (const p of places) {
  const li = document.createElement('li'), b = document.createElement('button');
  b.textContent = p;
  b.setAttribute('aria-current', String(p === 'Porta Venezia'));
  li.append(b);
  ui.line.append(li);
}
ui.whereCount.textContent = `${places.length} places`;
const net = new NetworkView();
ui.netHost.append(net.canvas);
const brainToggle = document.createElement('button');
brainToggle.innerHTML = '<i></i>Network';
brainToggle.setAttribute('aria-pressed', 'false');
ui.overview.parentElement!.append(brainToggle);
brainToggle.hidden = !matchMedia('(max-width: 760px)').matches;
ui.speed.textContent = '38';
ui.street.textContent = 'Viale Monte Nero';
ui.dest.textContent = 'Porta Venezia';
ui.remain.textContent = '1.4 km';
ui.eta.textContent = '~2:55';
ui.tripBar.style.transform = 'scaleX(0.42)';
ui.trips.textContent = '3';
ui.km.textContent = '4.2 km';
ui.netNote.textContent = 'Seven rays measure free road ahead; two inputs aim at the route. Lines are weights: orange positive, blue negative.';
const active = ui.modes.querySelector<HTMLElement>('button[aria-pressed="true"]')!;
const ink = () => { ui.modesInk.style.width = `${active.offsetWidth}px`; ui.modesInk.style.transform = `translateX(${active.offsetLeft}px)`; };
document.fonts.ready.then(ink);

const load = Number(q.get('p') ?? 1);
ui.loadStage.textContent = q.get('stage') ?? 'Paving streets';
ui.loadPct.textContent = String(Math.round(load * 100));
ui.loadBar.style.transform = `scaleX(${load})`;
if (state !== 'loader') { ui.loader.remove(); document.body.classList.add('ready', 'review'); }
await document.fonts.ready;
if (state === 'where') ui.whereToggle?.click();
if (state === 'net') ui.netToggle?.click();
if (state === 'brain') document.body.classList.add('show-brain');
if (state === 'caption') { ui.toast.innerHTML = '<b>To Porta Venezia</b><span>1.4 km by road</span>'; ui.toast.classList.add('show'); }
if (state === 'evolve') { ui.evoBox.hidden = false; ui.driveHud.hidden = true; ui.gen.textContent = '14'; ui.alive.textContent = '212 of 320'; ui.evoTrip.textContent = '2, 840 m'; ui.evoClock.textContent = '18 of 60 s'; }
if (state === 'drivemode') ui.driveHelp.hidden = false;
if (state === 'about') (ui.about as HTMLDialogElement).showModal();
if (state === 'model') createModelCard(document.body).open();

const file = await fetch('/brains/milano.json').then((r) => r.json());
const brain = Brain.fromJSON(file.brain) ?? new Brain();
const input = new Float32Array(brain.layout[0]).map((_, i) => Math.abs(Math.sin(i * 1.7)) * 0.9);
brain.act[0].set(input);
brain.forward();
const draw = () => net.draw(brain);
draw();
setTimeout(draw, 700);
