// Lighting looks: one object sets the sun (angle, colour, strength), the sky and ground bounce, the haze,
// the sky gradient, the shadow tint and a light colour grade applied after tone mapping.
// Night mode blends from whichever look is active towards the night values in Stage.setNight.
import * as THREE from 'three';
import { Effect } from 'postprocessing';
import { LOOK } from './look/lookKit';

export interface Look {
  name: string;
  /** sun: degrees from north (clockwise) and above the horizon */
  sunAzimuth: number; sunElevation: number; sun: number; sunIntensity: number;
  sky: number; ground: number; hemiIntensity: number;
  haze: number;
  /** sky gradient, linear RGB as the sky shader uses it */
  horizon: [number, number, number]; zenith: [number, number, number];
  aoColor: number; aoIntensity: number;
  /** `pivot`: the contrast as a curve about this display value (0..1, as the eye reads it); without it, the older line */
  /** `chan`: share of that curve taken channel by channel (deepens colour in the darks, as film does); `shade`, `light`: balance of the dark and the bright end */
  grade: { warmth: number; saturation: number; contrast: number; lift: number; gain: number; pivot?: number; chan?: number; shade?: [number, number, number]; light?: [number, number, number] };
  /** filmic tone curve instead of the neutral one */
  filmic?: boolean;
  /** haze: metres added to the camera distance where it starts and where it is full (defaults 400 and 2600) */
  hazeNear?: number; hazeFar?: number;
  /** strength of the sun's glow in the sky (0: a plain gradient) */
  sunGlow?: number;
  /** daytime bloom around the brightest things (the sun's disc, its glint on rails and glass) */
  glare?: number;
  /** how much the scene reflects the sky (cars, glass, polished stone); 0: no reflections */
  reflect?: number;
  /** haze of the redesign's air: extinction per metre at street level (src/render/sky.ts) */
  airDensity?: number;
  /** the computed sky (src/render/skyBake.ts): share of it under cumulus, brightness, and which clouds */
  cloud?: number; skyGain?: number; cloudSeed?: [number, number];
  /** this look's own sky and air, over the defaults (src/render/world/atmosphere.ts) */
  atm?: Partial<import('./world/atmosphere').Atmosphere>;
  /** (the model repository's light rule, streams/LIGHT.md) what an 18% grey card facing the sun reads before tone
   *  mapping: the exposure is set from it once the look is on (main.ts `card`). Without it the exposure is 1 */
  card?: number;
}

export const LOOKS: Record<string, Look> = {
  // the current afternoon, kept as the reference
  afternoon: {
    name: 'Pomeriggio', sunAzimuth: 297, sunElevation: 32, sun: 0xffe7c9, sunIntensity: 3.9,
    sky: 0xd8e0e7, ground: 0xa69882, hemiIntensity: 1.95, haze: 0xe6dccd,
    horizon: [0.93, 0.87, 0.78], zenith: [0.42, 0.58, 0.74], aoColor: 0x2b2118, aoIntensity: 1.55,
    grade: { warmth: 0, saturation: 1, contrast: 1, lift: 0, gain: 1 },
    cloud: 0.3, cloudSeed: [8.1, 4.4],
  },
  // golden hour: a low sun rakes the streets, long shadows, warm light against cool shade
  golden: {
    name: 'Ora d’oro', sunAzimuth: 285, sunElevation: 12, sun: 0xffb36b, sunIntensity: 5.2,
    sky: 0x9fb6d6, ground: 0x8a6a4e, hemiIntensity: 1.25, haze: 0xf0c8a0,
    horizon: [0.96, 0.74, 0.52], zenith: [0.33, 0.47, 0.66], aoColor: 0x241a2a, aoIntensity: 1.7,
    grade: { warmth: 0.06, saturation: 1.12, contrast: 1.1, lift: 0.012, gain: 1.02 },
  },
  // la nebbia: Milan's soft grey light, no hard shadows, quiet colour, an editorial calm
  fog: {
    name: 'Nebbia', sunAzimuth: 200, sunElevation: 55, sun: 0xf3efe8, sunIntensity: 1.35,
    sky: 0xe1e6ea, ground: 0xb5b0a6, hemiIntensity: 2.9, haze: 0xd8dbdc,
    horizon: [0.86, 0.87, 0.87], zenith: [0.70, 0.75, 0.79], aoColor: 0x1d2228, aoIntensity: 1.9,
    grade: { warmth: -0.025, saturation: 0.82, contrast: 1.06, lift: 0.02, gain: 1.0 },
    // (a closed deck)
    cloud: 0.97, skyGain: 3.2, cloudSeed: [2.2, 6.1],
  },
  // blue hour: the sun just gone, a deep blue sky, the city's lights coming on
  blue: {
    name: 'Ora blu', sunAzimuth: 292, sunElevation: 3, sun: 0xff9a6a, sunIntensity: 1.1,
    sky: 0x5b74a6, ground: 0x2a2630, hemiIntensity: 1.35, haze: 0x6a7698,
    horizon: [0.80, 0.55, 0.42], zenith: [0.10, 0.17, 0.36], aoColor: 0x0d1020, aoIntensity: 1.5,
    grade: { warmth: -0.02, saturation: 1.08, contrast: 1.12, lift: 0.0, gain: 1.06 },
    cloud: 0.22, skyGain: 3, cloudSeed: [5.5, 7.7],
  },
  // a low winter sun (the redesign's look): 25° up, just west of south. Milan's long streets run a little off that
  // line, so the sun rakes one side of each at a shallow angle (every reveal, sill and balcony throws a long shadow),
  // lies along the roadway and the rails, and leaves the other side in open shade lit by the bounce; a clear sky
  // with fair-weather cloud, haze that glows toward the sun, a filmic curve and a firm grade
  sera: {
    name: 'Sole d’inverno', sunAzimuth: 188, sunElevation: 25, sun: 0xffd9ae, sunIntensity: 7.2,
    sky: 0xb2c6e4, ground: 0x80786c, hemiIntensity: 1.05, haze: 0xd9d2c8,
    horizon: [1.0, 0.86, 0.7], zenith: [0.07, 0.19, 0.5], aoColor: 0x0a0a12, aoIntensity: 3.0,
    grade: { warmth: 0.01, saturation: 1.04, contrast: 1.27, lift: 0.0, gain: 1.07 },
    filmic: true, hazeNear: 30, hazeFar: 1700, sunGlow: 1, reflect: 1.0, glare: 0.3, airDensity: 0.0006,
  },
};
// the same air later in the day: the sun lower and further west, for streets that run east to west (the director
// may cut to it between places; it is never blended while driving)
LOOKS.vespro = { ...LOOKS.sera, name: 'Tardo pomeriggio', sunAzimuth: 250, sunElevation: 20, sun: 0xffc890, sunIntensity: 7.6 };

// The look work (?lw=values): the redesign's two suns under a grade that pivots at mid-grey (GradeEffect), a
// sun a little less orange (the old grade's crush of the blue channel was most of the warmth in the picture,
// and with it gone the lamp-coloured sun read as sodium light), no added warmth.
if (LOOK.values) {
  const grade = { warmth: 0, saturation: 1.15, contrast: 1.5, lift: 0, gain: 1.18, pivot: 0.43 };
  Object.assign(LOOKS.sera, { sun: 0xffe2c0, grade });
  Object.assign(LOOKS.vespro, { sun: 0xffdcb4, grade });
}
// The look work (?lw=hot; it wins over `values`): the low golden sun as it was drawn, under the pivot curve
// instead of the line that crushed the shade. Most of the old picture's heat was that line working channel by
// channel (blue fell first, so every warm tone deepened), and a curve taken on the brightest channel holds the
// hue and loses it. So here the curve is taken on each channel, about a pivot at half of the display's own
// scale and from a lower exposure: sunlit plaster and tiles deepen as they did, and a power about the pivot
// reaches zero only at zero, so the shade keeps its detail. The bright end is balanced a little warmer, the
// bounce from the ground is a little warmer, the air thinner.
// ?lw=hotb: the second take, the hue held along the curve and the warmth from balance and saturation alone.
if (LOOK.hot) {
  const grade: Look['grade'] = LOOK.hotb
    ? { warmth: 0.045, saturation: 1.5, contrast: 1.9, lift: 0, gain: 0.78, pivot: 0.5, chan: 0, light: [1.02, 1, 0.97] }
    : { warmth: 0.012, saturation: 1.3, contrast: 1.9, lift: 0, gain: 0.78, pivot: 0.5, chan: 1, light: [1.02, 1, 0.97] };
  Object.assign(LOOKS.sera, { sun: 0xffd9ae, ground: 0x8a7a66, airDensity: 0.00035, grade });
  Object.assign(LOOKS.vespro, { sun: 0xffc890, ground: 0x8a7a66, airDensity: 0.00035, grade });
  // the blue hour under the same curve: with the older line its shade (all of it, the sun being down) fell to black
  // and the thick air turned the whole city to an orange murk from above. A brighter, greyer sky light, a warm
  // bounce from the stone and the lamps, the last sun on the roofs, a thin air, and the hot curve a little warmer
  // than neutral: a slate-blue street under warm fronts and a glowing end of the street
  Object.assign(LOOKS.blue, {
    hemiIntensity: 2.3, sky: 0x7e88ac, ground: 0x7a5c44, sunIntensity: 2.2, airDensity: 0.00035, filmic: true,
    grade: { warmth: 0.035, saturation: 1.22, contrast: 1.7, lift: 0, gain: 0.95, pivot: 0.5, chan: 0.8, light: [1.03, 1, 0.96] },
  });
}
// clear daylight for the light rule of the model repository (streams/LIGHT.md, "The game"): the sun at mid-morning in
// spring or autumn, 35 degrees up in the south-east, its light white, and the exposure set so a grey card facing it
// reads 0.72 before tone mapping. Only on asking (?look=mattina): the evening looks keep their own light
LOOKS.mattina = { ...LOOKS.sera, name: 'Mattina', sunAzimuth: 135, sunElevation: 35, sun: 0xffffff, ground: 0x86827a, horizon: [0.92, 0.92, 0.9], grade: { ...LOOKS.sera.grade, warmth: 0 }, card: 0.72 };
const ONE = new THREE.Vector3(1, 1, 1);
/** Light grade on the tone-mapped image: warmth (+ amber / − blue), saturation, contrast, lift and gain. */
export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', /* glsl */ `
      uniform float uWarmth; uniform float uSat; uniform float uContrast; uniform float uLift; uniform float uGain; uniform float uToe; uniform float uKnee; uniform float uPivot; uniform float uChan; uniform vec3 uShade; uniform vec3 uLight;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        if (uPivot > 0.0) {
          // (the look work, ?lw=values) The older grade below draws its contrast as a line through 0.5 of the
          // LINEAR display value, which is three quarters of the way up the range as the eye reads it: everything
          // darker than a sunlit wall was pushed down, a street in shade to a hundredth. Here the contrast is a
          // curve in the display's own (gamma) scale about a pivot near mid-grey: darks and lights are spread
          // away from it, black stays black, white stays white, and nothing is cut.
          c *= uGain;
          c *= vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.25, 1.0 - uWarmth);
          float lw = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = max(mix(vec3(lw), c, uSat), 0.0);
          // the curve is taken on the brightest channel and the colour scaled with it: hues hold in the darks
          float m = clamp(max(c.r, max(c.g, c.b)), 1e-5, 1.0);
          float g = pow(m, 1.0 / 2.2);
          float g2 = g < uPivot ? uPivot * pow(g / uPivot, uContrast) : 1.0 - (1.0 - uPivot) * pow((1.0 - g) / (1.0 - uPivot), uContrast);
          vec3 held = c * (pow(g2, 2.2) / m);
          if (uChan > 0.0) {
            // (?lw=hot) the same curve on each channel: a warm dark gets warmer and deeper, never cut (a power
            // about the pivot reaches zero only at zero)
            vec3 gc = pow(clamp(c, 1e-5, 1.0), vec3(1.0 / 2.2));
            vec3 lo = uPivot * pow(gc / uPivot, vec3(uContrast)), hi = 1.0 - (1.0 - uPivot) * pow((1.0 - gc) / (1.0 - uPivot), vec3(uContrast));
            held = mix(held, pow(mix(lo, hi, step(uPivot, gc)), vec3(2.2)), uChan);
          }
          c = held;
          // balance of the dark end and of the bright end (both 1: nothing)
          c *= mix(uShade, uLight, smoothstep(0.12, 0.7, pow(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0), 1.0 / 2.2)));
          c += uLift * (1.0 - c);
          outputColor = vec4(clamp(c, 0.0, 1.0), inputColor.a);
          return;
        }
        c *= vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.25, 1.0 - uWarmth);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        // (the redesign: the same line down to a knee, then a toe that reaches black only at black. The straight
        // line alone cut every value under a tenth to zero one channel at a time, so a street in open shade went
        // black and anything dark and faintly warm went red-brown)
        vec3 lin = (c - 0.5) * uContrast + 0.5;
        // the toe is taken on the brightest channel and the colour scaled with it, so a dark tone keeps its hue
        // (channel by channel, a toe this steep turns every dark warm grey to rust)
        float m = clamp(max(c.r, max(c.g, c.b)), 1e-4, 1.0);
        float y0 = max((uKnee - 0.5) * uContrast + 0.5, 0.02);   // (never at or under zero, whatever a look's contrast)
        vec3 toe = c * (y0 * pow(m / uKnee, uContrast * uKnee / y0) / m);
        c = mix(lin, mix(toe, lin, smoothstep(uKnee * 0.6, uKnee * 1.5, m)), uToe);
        c = c * uGain + uLift * (1.0 - c);
        outputColor = vec4(clamp(c, 0.0, 1.0), inputColor.a);
      }`, {
      uniforms: new Map<string, THREE.Uniform>([
        ['uWarmth', new THREE.Uniform(0)], ['uSat', new THREE.Uniform(1)], ['uContrast', new THREE.Uniform(1)],
        ['uLift', new THREE.Uniform(0)], ['uGain', new THREE.Uniform(1)], ['uToe', new THREE.Uniform(0)], ['uKnee', new THREE.Uniform(0.16)], ['uPivot', new THREE.Uniform(0)],
        ['uChan', new THREE.Uniform(0)], ['uShade', new THREE.Uniform(new THREE.Vector3(1, 1, 1))], ['uLight', new THREE.Uniform(new THREE.Vector3(1, 1, 1))],
      ]),
    });
  }
  /** `soft`: the contrast as a curve with a toe and a shoulder (the redesign) rather than a straight line */
  set(g: Look['grade'], night: number, soft = false) {
    const d = 1 - night;
    this.uniforms.get('uToe')!.value = soft ? 1 : 0;
    this.uniforms.get('uPivot')!.value = g.pivot ?? 0;
    this.uniforms.get('uChan')!.value = (g.chan ?? 0) * d;
    // (toward night the balance goes back to none)
    (this.uniforms.get('uShade')!.value as THREE.Vector3).fromArray(g.shade ?? [1, 1, 1]).lerp(ONE, night);
    (this.uniforms.get('uLight')!.value as THREE.Vector3).fromArray(g.light ?? [1, 1, 1]).lerp(ONE, night);
    this.uniforms.get('uWarmth')!.value = g.warmth * d;
    this.uniforms.get('uSat')!.value = 1 + (g.saturation - 1) * d;
    this.uniforms.get('uContrast')!.value = 1 + (g.contrast - 1) * d;
    this.uniforms.get('uLift')!.value = g.lift * d;
    this.uniforms.get('uGain')!.value = 1 + (g.gain - 1) * d;
  }
}

/** Unit vector towards the sun in the city frame (x east, y up, z south). */
export function sunVector(look: Look, out = new THREE.Vector3()) {
  const az = THREE.MathUtils.degToRad(look.sunAzimuth), el = THREE.MathUtils.degToRad(look.sunElevation);
  // azimuth from north, clockwise: north is -z, east is +x
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}
