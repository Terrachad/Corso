// ?tune=1 in Drive: the car's main settings on sliders, its presets, the camera's, and what the car is doing (speed,
// gear, revs, the slide, each tyre's slip). "Copy" puts the settings on the clipboard as JSON. Loaded only with ?tune.
import type { HandDrive } from '../sim/handling';
import { PRESETS, type CarSpec } from '../sim/carPhysics';
import type { CameraRig } from '../render/cameraRig';

type Num = { key: keyof CarSpec; label: string; min: number; max: number; step: number };
const CAR_KNOBS: Num[] = [
  { key: 'mass', label: 'mass kg', min: 450, max: 1200, step: 10 },
  { key: 'rearShare', label: 'weight on the rear', min: 0.4, max: 0.7, step: 0.01 },
  { key: 'cgHeight', label: 'centre of mass m', min: 0.35, max: 0.7, step: 0.01 },
  { key: 'izz', label: 'yaw inertia', min: 400, max: 1400, step: 10 },
  { key: 'muF', label: 'front grip', min: 0.6, max: 1.3, step: 0.01 },
  { key: 'muR', label: 'rear grip', min: 0.6, max: 1.3, step: 0.01 },
  { key: 'anglePeak', label: 'front peak slip rad', min: 0.06, max: 0.22, step: 0.005 },
  { key: 'anglePeakR', label: 'rear peak slip rad', min: 0.06, max: 0.22, step: 0.005 },
  { key: 'loadSens', label: 'grip falls with load', min: 0, max: 0.3, step: 0.01 },
  { key: 'springF', label: 'front spring N/m', min: 8000, max: 45000, step: 500 },
  { key: 'springR', label: 'rear spring N/m', min: 8000, max: 60000, step: 500 },
  { key: 'bumpF', label: 'front bump', min: 500, max: 5000, step: 50 },
  { key: 'bumpR', label: 'rear bump', min: 500, max: 5000, step: 50 },
  { key: 'reboundF', label: 'front rebound', min: 500, max: 6000, step: 50 },
  { key: 'reboundR', label: 'rear rebound', min: 500, max: 6000, step: 50 },
  { key: 'arbF', label: 'front anti-roll', min: 0, max: 40000, step: 500 },
  { key: 'arbR', label: 'rear anti-roll', min: 0, max: 40000, step: 500 },
  { key: 'engineBrake', label: 'engine braking Nm', min: 0, max: 60, step: 1 },
  { key: 'final', label: 'final drive', min: 3, max: 8, step: 0.05 },
  { key: 'lsd', label: 'diff lock', min: 0, max: 1, step: 0.05 },
  { key: 'brakeF', label: 'front brake Nm', min: 200, max: 1200, step: 10 },
  { key: 'brakeR', label: 'rear brake Nm', min: 100, max: 900, step: 10 },
  { key: 'handbrake', label: 'handbrake Nm', min: 300, max: 3000, step: 50 },
  { key: 'lock', label: 'steering lock rad', min: 0.3, max: 0.8, step: 0.01 },
  { key: 'rackSpeed', label: 'hands rad/s', min: 0.4, max: 4, step: 0.05 },
  { key: 'casterTrail', label: 'caster trail m', min: 0, max: 0.08, step: 0.002 },
  { key: 'tyreTrail', label: 'tyre trail m', min: 0, max: 0.1, step: 0.002 },
  { key: 'centring', label: 'centring', min: 0, max: 1500, step: 10 },
  { key: 'feel', label: 'held key stops at grip', min: 0, max: 1.5, step: 0.05 },
  { key: 'feelWind', label: 'held key winds on', min: 0, max: 1, step: 0.05 },
  { key: 'keyGas', label: 'W to the floor s', min: 0, max: 0.6, step: 0.05 },
  { key: 'keyBrake', label: 'S to full s', min: 0, max: 0.6, step: 0.05 },
];
const AIDS: (keyof CarSpec)[] = ['abs', 'tcs', 'esc', 'speedLock'];

export class TunePanel {
  readonly el = document.createElement('aside');
  private inputs = new Map<string, HTMLInputElement>();
  private power = 1;
  private read: HTMLElement;
  private t = 0;

  constructor(private hand: HandDrive, private rig: CameraRig, root: HTMLElement) {
    const el = this.el;
    el.style.cssText = 'position:fixed;z-index:40;left:12px;top:120px;width:300px;max-height:calc(100vh - 140px);overflow:auto;padding:10px 12px;'
      + 'background:rgba(22,15,9,.86);color:#fbf4e6;font:400 12px/1.35 "Schibsted Grotesk",Arial,sans-serif;border-radius:4px';
    el.innerHTML = '<b style="font-weight:600">Car setup</b> <span style="opacity:.6">(T: next preset)</span>';
    const presets = document.createElement('div');
    presets.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 8px';
    PRESETS.forEach((p, i) => {
      const b = document.createElement('button');
      b.textContent = p.name; b.dataset.i = String(i);
      b.style.cssText = 'font:inherit;padding:3px 6px;border:1px solid rgba(251,244,230,.35);background:none;color:inherit;cursor:pointer';
      b.onclick = () => { this.hand.setSpec(PRESETS[i], i); this.power = 1; this.sync(); };
      presets.append(b);
    });
    el.append(presets);
    this.read = document.createElement('pre');
    this.read.style.cssText = 'margin:0 0 8px;font:500 11px/1.35 ui-monospace,monospace;white-space:pre-wrap';
    el.append(this.read);
    const row = (label: string, input: HTMLInputElement, out?: HTMLElement) => {
      const r = document.createElement('label');
      r.style.cssText = 'display:grid;grid-template-columns:1fr 96px 44px;gap:6px;align-items:center;margin:2px 0';
      const l = document.createElement('span'); l.textContent = label;
      r.append(l, input); if (out) r.append(out);
      el.append(r);
    };
    const slider = (key: string, label: string, min: number, max: number, step: number, set: (v: number) => void) => {
      const i = document.createElement('input'); i.type = 'range'; i.min = String(min); i.max = String(max); i.step = String(step);
      const o = document.createElement('span'); o.style.textAlign = 'right';
      i.oninput = () => { set(Number(i.value)); o.textContent = i.value; };
      this.inputs.set(key, i);
      row(label, i, o);
    };
    slider('power', 'power x', 0.4, 2.5, 0.05, (v) => { const base = this.base(); this.power = v; this.apply({ torque: base.torque.map((t) => t * v) }); });
    for (const k of CAR_KNOBS) slider(k.key, k.label, k.min, k.max, k.step, (v) => this.apply({ [k.key]: v } as Partial<CarSpec>));
    for (const a of AIDS) {
      const i = document.createElement('input'); i.type = 'checkbox';
      i.onchange = () => this.apply({ [a]: i.checked } as Partial<CarSpec>);
      this.inputs.set(a, i);
      row(`aid: ${a}`, i);
    }
    const T = rig.driveTune;
    el.append(Object.assign(document.createElement('b'), { textContent: 'Camera', style: 'display:block;margin-top:8px;font-weight:600' }));
    slider('cam.slip', 'shows the slide', 0, 1, 0.05, (v) => { T.slip = v; });
    slider('cam.lag', 'lag s', 0.03, 0.6, 0.01, (v) => { T.lag = v; });
    slider('cam.fov', 'lens per m/s', 0, 0.3, 0.01, (v) => { T.fovPerMs = v; });
    slider('cam.kick', 'pull kick', 0, 1, 0.05, (v) => { T.kick = v; });
    slider('cam.shake', 'shake', 0, 2, 0.05, (v) => { T.shake = v; });
    slider('cam.wide', 'lens at top speed deg', 0, 14, 0.5, (v) => { T.wide = v; });
    slider('cam.ahead', 'gaze into turns', 0, 1, 0.05, (v) => { T.ahead = v; });
    slider('cam.weight', 'carry past a hit m', 0, 1.5, 0.05, (v) => { T.weight = v; });
    const copy = document.createElement('button');
    copy.textContent = 'Copy settings'; copy.style.cssText = 'margin-top:8px;font:inherit;padding:4px 8px;border:1px solid rgba(251,244,230,.35);background:none;color:inherit;cursor:pointer';
    copy.onclick = () => void navigator.clipboard?.writeText(JSON.stringify({ car: this.hand.car.spec, camera: T }, null, 1));
    el.append(copy);
    // (a slider or a button lets go of the keys as soon as it has been used: W, A, S, D and space drive the car again,
    // never nudge a slider or press a preset twice)
    const letGo = () => setTimeout(() => { const a = document.activeElement as HTMLElement | null; if (a && el.contains(a)) a.blur(); }, 0);
    el.addEventListener('pointerup', letGo);
    el.addEventListener('change', letGo);
    el.addEventListener('click', letGo);
    root.append(el);
    this.sync();
  }

  /** the preset the settings came from */
  private base() { return PRESETS[Math.max(0, this.hand.preset)] ?? PRESETS[0]; }

  private apply(change: Partial<CarSpec>) {
    const spec = { ...this.hand.car.spec, ...change, name: 'Tuned' };
    const p = this.hand.preset;
    this.hand.setSpec(spec, -1);
    if (p >= 0) this.hand.preset = -1;
  }

  /** Shows the car's settings as they are (after a preset). */
  sync() {
    const s = this.hand.car.spec as unknown as Record<string, number | boolean>, T = this.rig.driveTune;
    for (const [k, i] of this.inputs) {
      if (i.type === 'checkbox') { i.checked = !!s[k]; continue; }
      const v = k === 'power' ? this.power : k.startsWith('cam.') ? ({ 'cam.slip': T.slip, 'cam.lag': T.lag, 'cam.fov': T.fovPerMs, 'cam.kick': T.kick, 'cam.shake': T.shake, 'cam.wide': T.wide, 'cam.ahead': T.ahead, 'cam.weight': T.weight } as Record<string, number>)[k] : (s[k] as number);
      i.value = String(v);
      const o = i.nextElementSibling as HTMLElement | null;
      if (o) o.textContent = String(v);
    }
  }

  /** Each frame in Drive: what the car is doing (four times a second). */
  update() {
    const now = performance.now();
    if (now - this.t < 250) return;
    this.t = now;
    const k = this.hand.car, d = (v: number) => (v * 57.2958).toFixed(1);
    this.read.textContent = `${k.spec.name}\n${(k.forward * 3.6).toFixed(0)} km/h  gear ${k.reversing ? 'R' : k.gear}  ${k.rpm.toFixed(0)} rpm\n`
      + `slide ${d(k.beta)} deg  yaw ${k.yawRate.toFixed(2)} rad/s  wheel ${d(k.steer)} deg\n`
      + `side ${(k.ay / 9.81).toFixed(2)} g  along ${(k.ax / 9.81).toFixed(2)} g\n`
      + `slip FL ${k.wheels[0].slip.toFixed(2)} FR ${k.wheels[1].slip.toFixed(2)} RL ${k.wheels[2].slip.toFixed(2)} RR ${k.wheels[3].slip.toFixed(2)}`;
  }
}
