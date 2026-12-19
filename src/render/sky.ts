import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';
import { LAMP_FIELD } from './world/lampField';
import { GROUND_GLSL, uGround, uGroundBox } from './world/groundTex';
import { EDGE_FOG, edgeFogUniforms, setEdgeFogBounds, setEdgeFogKeep } from './edgeFog';

// The sky and the air of the redesign (?v=next).
//  - skyMaterial: a clear late-afternoon sky. Deep zenith, a pale horizon that warms toward the sun, the sun's
//    disc inside its glow, fair-weather cumulus lit from the sun's side and thin cirrus above them.
//  - AirEffect: aerial perspective after the scene is drawn. Haze thickens with distance and thins with height,
//    and it glows where the view runs toward the sun, so the far end of a street dissolves into light.
//  - streetProbe: what a car's paint and a window pane mirror. Sky above, a ragged line of sunlit and shaded
//    house fronts around the horizon and the dark street below, rendered once into the environment map.

export interface SkyUniforms {
  uNight: { value: number };
  uHorizon: { value: THREE.Color }; uZenith: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 }; uSunCol: { value: THREE.Color }; uGlow: { value: number };
  uTime: { value: number };
}

export function skyMaterial(u: SkyUniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: u as unknown as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform float uNight; uniform vec3 uHorizon; uniform vec3 uZenith; varying vec3 vDir;
      uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uGlow; uniform float uTime;
      float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(17.1, 9.2); a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        float s = max(dot(d, uSunDir), 0.0);
        // clear air: blue from the zenith down to a few degrees above the roofs, then a pale band at the horizon
        // that is cool away from the sun and warm and bright toward it
        float low = pow(1.0 - y, 9.0), mid = pow(1.0 - y, 2.5);
        vec3 day = mix(uZenith, mix(uZenith, vec3(0.3, 0.5, 0.86), 0.75) * 1.25, mid);
        vec3 band = mix(vec3(0.66, 0.8, 1.0) * 1.35, uHorizon * vec3(2.3, 1.85, 1.35), pow(s, 4.0));
        day = mix(day, band, low);
        day = mix(day, uHorizon * 1.5, pow(s, 6.0) * mid * 0.5);
        vec3 sunC = uSunCol * uGlow;
        day += sunC * (0.1 * pow(s, 8.0) + 0.9 * pow(s, 40.0) + 3.0 * pow(s, 500.0));
        day += sunC * 110.0 * smoothstep(0.99992, 0.99997, s);
        // fair-weather cumulus on one sheet: bright where the sun reaches them, grey-blue underneath
        float up = smoothstep(0.03, 0.2, d.y);
        vec2 q = d.xz / (d.y + 0.32);
        vec2 drift = vec2(uTime * 0.004, uTime * 0.0015);
        vec2 cp = q * 2.3 + drift + 4.0;
        float c = fbm(cp);
        float body = smoothstep(0.55, 0.66, c) * up * (1.0 - 0.85 * pow(s, 1.5));
        float c2 = fbm(cp + uSunDir.xz * 0.22);                       // a step toward the sun: thinner there means lit
        float lit = clamp(0.55 + (c - c2) * 6.0, 0.0, 1.0) * (0.65 + 0.35 * smoothstep(0.52, 0.78, c));
        vec3 cloudShade = mix(uZenith, vec3(0.62, 0.66, 0.74), 0.72) * 1.15;
        vec3 cloudLit = mix(vec3(1.0), uSunCol, 0.45) * (2.1 + 2.0 * pow(s, 6.0));
        day = mix(day, mix(cloudShade, cloudLit, lit), body * 0.9);
        // thin cirrus above them
        float ci = fbm(vec2(q.x * 0.7, q.y * 4.0) + 9.0) * fbm(q * 1.3 + 2.0);
        day = mix(day, vec3(1.6, 1.55, 1.5) * (1.0 + 0.6 * pow(s, 4.0)), smoothstep(0.22, 0.44, ci) * up * 0.2 * (1.0 - body));
        // below the horizon (seen in reflections only): the haze the city stands in
        day = mix(day, mix(vec3(0.6, 0.66, 0.74), uHorizon, 0.5) * 1.1, smoothstep(0.0, -0.08, d.y));
        vec3 night = mix(vec3(0.085, 0.09, 0.12), vec3(0.015, 0.02, 0.04), pow(y, 0.5));
        gl_FragColor = vec4(mix(day, night, uNight), 1.0);
      }`,
  });
}

/**
 * The colour of air too deep to see through, along `dir`: the clear sky a degree above the horizon at that
 * bearing, softened. The air pass closes to it and the dome wears it below the horizon, so the far ground, the
 * horizon and the sky above it are one surface without a line.
 */
export const FAR_AIR = /* glsl */ `
vec3 farAir(sampler2D airPano, vec3 dir) {
  return textureLod(airPano, vec2(fract(atan(dir.z, dir.x) / 6.2831853), 0.027), 3.4).rgb;
}`;

const BLACK = new THREE.Color(0, 0, 0);

const air = /* glsl */ `
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uHaze;
uniform vec3 uSunCol;
uniform float uDensity;   // extinction per metre at street level
uniform float uFall;      // how fast the haze thins with height (1/m)
uniform float uHigh;      // the clear air above the haze: extinction per metre, the same at every height in sight
uniform float uGlow;
uniform sampler2D uPano;
uniform float uPanoMix;
uniform float uFarAir;    // 1: the air's colour is the sky's own at the horizon (with the far city); 0: as it was tuned before
uniform vec2 uEdge;       // where what is drawn ends: the air closes between these two distances on the ground (m)
uniform vec2 uMist;       // a low layer in the streets: extinction per metre at the ground, and how fast it thins with height (1/m)
uniform vec3 uSunAir;     // the sun's glow on the air toward it: its colour and strength (0: none)
uniform float uDust;      // how fast that glow builds along a sunlit ray (1/m)
uniform vec2 uVeil;       // share of deep air that takes the sky overhead for its colour instead of the horizon, and that colour's gain
uniform float uReach;     // how far along a ray the shadow map is read for the shafts (m)
uniform float uBeam;      // the strength of the lit air between shadows near the camera (the shafts themselves)
uniform float uShafts;    // 1: the glow is cut where the air near the camera stands in shadow (the sun's own shadow map)
uniform sampler2D uShadow;
uniform mat4 uShadowM;
uniform sampler2D uLamps;  // the street lamps' light on the ground, the whole map from above (world/lampField.ts)
uniform vec4 uLampBox;     // its corner (x, z) and one over its width and depth
uniform vec3 uLampCol;     // the lamps' colour times their strength now (0 by day)
uniform vec2 uLampK;       // the lamps' light on its own (the share that lights even the darkest tarmac), and the street haze it lights (per metre)
uniform vec4 uHero;        // the followed car's headlamps: x, z and its heading as a direction (x, z)
uniform vec4 uHeroCol;     // their colour times their strength now (0 by day or with the lamps off), and the share the haze gives back a metre
uniform vec3 uSunUv;       // where the sun stands on the screen (uv) and how far it is in front of the camera (0: behind)
uniform vec3 uRays;        // rays from the sun past what stands before it: strength, the screen's height a ray is followed for, the screen's width over its height
${FAR_AIR}
${EDGE_FOG}
${GROUND_GLSL}
/** the followed car's low beams at P: wide forward, cut off just above the lamps' height, brightest just under the cut */
float heroBeam(vec3 P) {
  vec2 f = uHero.zw, sd = vec2(-f.y, f.x);
  float sum = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 at = uHero.xy + f * 1.8 + sd * (k == 0 ? 0.56 : -0.56);
    vec3 v = P - vec3(at.x, 0.68 + fieldH(at), at.y);
    float d2 = dot(v, v), d = sqrt(d2);
    vec3 u = v / max(d, 1e-3);
    float fw = dot(u.xz, f) / max(length(u.xz), 1e-3);
    // (a low beam reaches further on the near side of the road, to the right)
    float spread = smoothstep(0.7, 0.97, fw - 0.05 * dot(u.xz, sd));
    float cut = 1.0 - smoothstep(-0.012, 0.02, u.y);
    sum += spread * cut * (0.3 + 0.7 * smoothstep(-0.14, -0.02, u.y)) / (1.0 + d2 / 30.0);
  }
  return sum;
}
// The air at the map's end in this sky's light. The mist: half its own gold, half the sky's colour low on that
// bearing, warmed, so it is brightest and most orange toward the sun and deeper away from it; seen from above it is
// its own deeper gold. The haze of distance (\`far\`: its share of the two): the sky's own colour low on that bearing,
// so the far ground, the horizon and the sky are one surface; seen from above, the same a little deeper and warmer.
// At night both are a dark amber.
vec3 fogLight(vec3 dir, float far) {
  vec3 own = edgeFogColour(dir, 1.0), low = farAir(uPano, dir);
  float level = smoothstep(-0.3, 0.0, dir.y);
  vec3 mist = mix(own, low * vec3(1.16, 1.0, 0.8), 0.5 * uPanoMix * level);
  vec3 haze = mix(own, low * mix(vec3(0.9, 0.8, 0.66), vec3(1.0), level), uPanoMix);
  return mix(mist, haze, far);
}
float viewDistOf(float d) { vec4 v = uInvProj * vec4(0.0, 0.0, d * 2.0 - 1.0, 1.0); return -v.z / v.w; }

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  // (only the sky itself, drawn at the far plane: the plain 30 km off is a few millionths short of it. Where the
  // map ends the fog bank stands against it: ./edgeFog.ts)
  if (depth >= 0.9999999) {
    vec4 sv = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0); sv /= sv.w;
    vec3 sd = normalize((uCamWorld * vec4(sv.xyz, 1.0)).xyz - uCamPos);
    vec2 sf = edgeFog(uCamPos, sd, 1e9, fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))));
    outputColor = vec4(mix(inputColor.rgb, fogLight(sd, sf.y), sf.x), inputColor.a);
    return;
  }
  vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = uInvProj * ndc;
  view /= view.w;
  vec3 world = (uCamWorld * vec4(view.xyz, 1.0)).xyz;
  vec3 ray = world - uCamPos;
  float dist = length(ray);
  vec3 dir = ray / max(dist, 1e-3);
  // haze that thins exponentially with height, integrated along the ray: the density at the ray's two ends, so no
  // exponent is ever positive (as the density at the camera times a growth along the ray, a high camera's ray down to
  // the street overflowed in the low mist, exp(159), and the whole haze came out undefined: none from 1 km up)
  float y0 = max(uCamPos.y, 0.0), y1 = max(world.y, 0.0);
  float dy = dir.y * dist * uFall;
  float od = uDensity * (abs(dy) > 1e-3 ? (exp(-uFall * y0) - exp(-uFall * y1)) / (uFall * dir.y) : exp(-uFall * y0) * dist) + uHigh * dist;
  float my = dir.y * dist * uMist.y;
  od += uMist.x * (abs(my) > 1e-3 ? (exp(-uMist.y * y0) - exp(-uMist.y * y1)) / (uMist.y * dir.y) : exp(-uMist.y * y0) * dist);
  float f = 1.0 - exp(-od);
  // (nothing is drawn past the far edge: the air is closed just inside it)
  f = max(f, smoothstep(uEdge.x, uEdge.y, length(ray.xz)));
  float s = max(dot(dir, uSunDir), 0.0);
  vec3 base = inputColor.rgb;
  // (the surface as the night's own light left it: street lamps and headlamps each add to it, neither multiplies the other)
  vec3 unlit = base;
  // The street lamps: what is drawn here was lit by the night's moon and sky alone, so its own colour times the
  // lamps' light on it stands for the surface lit by them (stone keeps its joints, tarmac its patches). Whole on
  // the ground, fading up a house front to above the lamps' heads; roofs and crowns over them take none.
  if (uLampCol.r > 0.0) {
    float e = texture2D(uLamps, (world.xz - uLampBox.xy) * uLampBox.zw).r;
    // (the field's light cubed: the lamps of a street, 20 to 30 m apart, summed to a level wash in which no pool read.
    // Cubed, a pool is bright for four metres round the spot under its lamp and gone in eight: between two lamps the
    // street is dark again, and from a car's height each lamp has its own pool)
    float pool = e * e;
    // (heights over the street: the world's height less the ground's there, world/groundTex.ts)
    float overG = world.y - fieldH(world.xz);
    float lamp = pool * pool * pool * (1.0 - smoothstep(5.0, 14.0, overG));
    // (a surface that faces up and stands over the street, a roof, a canopy, a shelter's top, is over the lamps or
    // beside them, never under them: it takes none. Its slope from the depth round the pixel)
    vec3 nW = normalize(cross(dFdy(world), dFdx(world)));
    if (dot(nW, ray) > 0.0) nW = -nW;
    // (a thin thing, a span wire across the street or along a front, a pole's edge: nearer than the pixels on both
    // sides of it. The slope read from the depth is noise there, a block of four pixels at a time, and lit by it a
    // wire came out a row of bright dashes that crawled as the car drove. Such a pixel takes no lamp light: the wire
    // stays the thin dark line it is drawn as. The test is on the depth as stored, which runs straight across any
    // flat surface however steeply it is seen, so a wall or the far street is never taken for a wire; four reads)
    {
      float wc = 1.0 - depth;
      float wx = 0.5 * ((1.0 - readDepth(uv - vec2(texelSize.x, 0.0))) + (1.0 - readDepth(uv + vec2(texelSize.x, 0.0))));
      float wy = 0.5 * ((1.0 - readDepth(uv - vec2(0.0, texelSize.y))) + (1.0 - readDepth(uv + vec2(0.0, texelSize.y))));
      lamp *= 1.0 - smoothstep(0.004, 0.012, max(abs(wc - wx), abs(wc - wy)) / max(wc, 1e-7));
    }
    lamp *= 1.0 - smoothstep(0.35, 0.6, nW.y) * smoothstep(3.0, 4.5, overG);
    // (a house front beside a lamp takes under half of what the pavement under it does, less the higher it is and
    // none above the third storey: taken whole by its plan, a row of lit fronts was a street at dusk, not at night)
    float wall = 1.0 - smoothstep(0.35, 0.6, abs(nW.y));
    lamp *= mix(1.0, 0.45 * (1.0 - smoothstep(1.0, 9.0, overG)), wall);
    // (and a little of it on its own, or the darkest tarmac would show no pool at all)
    // (what already shines, a lamp's head, a tail lamp, a lit pane, the planned line, takes none of it)
    lamp *= 1.0 - smoothstep(0.25, 0.9, max(base.r, max(base.g, base.b)));
    base += unlit * uLampCol * lamp + uLampCol * (max(uLampK.x, 0.0022) * lamp);
  }
  // The followed car's headlamps on what stands before them (the same way as the street lamps: the surface's own
  // night colour times their light, with a share on its own), and in the haze of their beams over the first 30 m
  if (uHeroCol.r > 0.0) {
    float hb = heroBeam(world) * (1.0 - smoothstep(0.25, 0.9, max(unlit.r, max(unlit.g, unlit.b))));
    base += unlit * uHeroCol.rgb * hb + uHeroCol.rgb * (0.004 * hb);
  }
  // The lamps' light in the street's haze: a glow under each lamp, read at eight places along the first 64 m
  // (at night only; where the field is dark it adds nothing)
  vec3 lampAir = vec3(0.0);
  if (uLampCol.r > 0.0 && uLampK.y > 0.0) {
    float reachL = min(dist, 64.0), jl = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.00583715, 0.06711056)))), g = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 p = uCamPos + dir * (reachL * (float(i) + jl) / 8.0);
      float e = texture2D(uLamps, (p.xz - uLampBox.xy) * uLampBox.zw).r, h = max(p.y - fieldH(p.xz), 0.0) / 8.5;
      // (brighter toward the lamp's head, gone a little above it; squared, as the pools are shaped, so the haze glows
      // under each lamp and not along the whole street)
      float L = e * e;
      g += L * L * (1.0 + 1.5 * h * h) * (1.0 - smoothstep(1.0, 1.3, h));
    }
    lampAir = uLampCol * (uLampK.y * g * reachL / 8.0);
  }
  if (uHeroCol.r > 0.0 && uHeroCol.a > 0.0) {
    float reachH = min(dist, 30.0), jh = fract(0.5 + 52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), g = 0.0;
    for (int i = 0; i < 8; i++) g += heroBeam(uCamPos + dir * (reachH * (float(i) + jh) / 8.0));
    lampAir += uHeroCol.rgb * (uHeroCol.a * g * reachH / 8.0);
  }
  // (toward the sun the air is the brightest thing in the frame: over a street's length it is held back, so
  // house fronts against the light keep their tone; over the plain it is whole)
  if (uFarAir > 0.5) f *= mix(1.0, 0.78, smoothstep(0.35, 0.95, s) * (1.0 - smoothstep(2500.0, 9000.0, dist)));
  vec3 col = uHaze + uSunCol * uGlow * (0.3 * pow(s, 4.0) + 0.7 * pow(s, 24.0));
  // the computed sky: far things dissolve into the sky that stands behind them, a little above the horizon and
  // well blurred (a coarse level of the panorama), so the end of a street takes the colour of its own sky. Lifted
  // away from the sun (open shade is never black from above), held back toward it (house fronts must not wash out)
  // (looking down from high up the air is lit from above and seen against the ground, not against the horizon's
  // glow: it is a darker veil, or the whole city turns to dust)
  vec3 deep = farAir(uPano, dir) * mix(1.0, 0.7, smoothstep(0.05, 0.6, -dir.y));
  // (a look whose horizon is not its light, the afterglow of the blue hour: away from the sun the air is lit by
  // the sky overhead, and takes that colour instead of the horizon's orange)
  if (uVeil.x > 0.0) deep = mix(deep, textureLod(uPano, vec2(fract(atan(dir.z, dir.x) / 6.2831853), 0.7), 7.0).rgb * uVeil.y, uVeil.x * (1.0 - 0.85 * pow(s, 3.0)));
  if (uPanoMix > 0.0) col = mix(col, uFarAir > 0.5 ? deep : textureLod(uPano, vec2(fract(atan(dir.z, dir.x) / 6.2831853), 0.07), 3.4).rgb * mix(1.45, 0.8, smoothstep(0.35, 0.95, s)), uPanoMix);
  vec3 outc = mix(base, col, f);
  // The sun's glow on the air: dust lit from behind adds the sun's own colour toward it, building along the
  // sunlit length of the ray (so it is warm, never the white of deep air, and a street against the light glows
  // before its far end closes). Where the air near the camera stands in shadow it adds nothing: under a row of
  // trees the lit air between the crowns shows as shafts. Twelve reads of the sun's shadow map over the first
  // 130 m, each pixel starting at its own depth.
  if (uSunAir.r > 0.0) {
    float ph = 0.45 * pow(s, 3.0) + 0.55 * pow(s, 24.0);
    if (ph > 0.002) {
      float lit = dist, beam = 0.0;
      if (uShafts > 0.5) {
        float reach = min(dist, uReach);
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float n = 0.0;
        for (int i = 0; i < 12; i++) {
          vec4 sc = uShadowM * vec4(uCamPos + dir * (reach * (float(i) + j) / 12.0), 1.0);
          vec3 q = sc.xyz / sc.w;
          bool inside = q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0;
          n += inside && dot(texture2D(uShadow, q.xy), vec4(0.99609375, 0.0038909912, 0.000015199184, 0.000000059371814)) < q.z - 0.0006 ? 0.0 : 1.0;
        }
        // (the shade takes half of the glow off the near air, and the lit air between the shadows stands out of it as beams: the street's own dust, thicker than the air above the roofs)
        lit = dist - 0.5 * reach * (1.0 - n / 12.0);
        beam = uBeam * (n / 12.0) * (reach / uReach);
      }
      // (past ten kilometres the sky's own glow stands behind it: the far ground must meet the horizon without a line)
      outc += uSunAir * (ph * (1.0 - exp(-uDust * lit)) * (1.0 - smoothstep(6000.0, 20000.0, dist)) + beam * (0.3 * pow(s, 2.0) + 0.7 * pow(s, 12.0)));
    }
  }
  // Rays: the sun's light in the air between the eye and what stands before it, where the way to the sun on the
  // screen is open (sky, or far enough to be haze): crowns, roofs and wires against the light break it into rays.
  // Sixteen reads of the depth along the line to the sun, each pixel starting at its own place; the nearest weigh most.
  // (from the high views everything in sight is far enough to count as open, and the rays came out as one pale
  // wedge laid over the roofs: they are the street's, gone between 300 and 900 m up)
  if (uRays.x > 0.0 && uSunUv.z > 0.0 && uCamPos.y < 900.0) {
    vec2 toSun = uSunUv.xy - uv;
    float sd = length(toSun * vec2(uRays.z, 1.0));
    float fall = exp(-sd * sd * 2.0) * uSunUv.z;
    if (fall > 0.01) {
      vec2 st = toSun / max(sd, 1e-4) * (min(sd, uRays.y) / 16.0);
      float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      // (an open place on the way lets light through as brightly as the sky stands there: only the sky round the
      // sun is light enough to make a ray, so the bright end of a street below the sun does not glow as one)
      float open = 0.0;
      for (int i = 0; i < 16; i++) {
        vec2 q = uv + st * (float(i) + j);
        float d = readDepth(clamp(q, 0.0, 1.0)), near = length((uSunUv.xy - q) * vec2(uRays.z, 1.0));
        open += (d >= 0.9999999 ? 1.0 : smoothstep(600.0, 2500.0, viewDistOf(d))) * exp(-near * near * 22.0);
      }
      outc += uSunAir * (uRays.x * (open / 16.0) * fall * (1.0 - exp(-dist / 70.0)) * (1.0 - smoothstep(300.0, 900.0, uCamPos.y)));
    }
  }
  // where the map ends, the warm fog bank (./edgeFog.ts) over all of it
  vec2 ef = edgeFog(uCamPos, dir, dist, fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))));
  outputColor = vec4(mix(outc + lampAir, fogLight(dir, ef.y), ef.x), inputColor.a);
}`;

export class AirEffect extends Effect {
  constructor(private camera: THREE.PerspectiveCamera) {
    super('AirEffect', air, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uInvProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
        ['uSunDir', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
        ['uHaze', new THREE.Uniform(new THREE.Color(0xd9d2c8))],
        ['uSunCol', new THREE.Uniform(new THREE.Color(0xffffff))],
        ['uDensity', new THREE.Uniform(0.0011)],
        ['uFall', new THREE.Uniform(1 / 140)],
        ['uGlow', new THREE.Uniform(1)],
        ['uPano', new THREE.Uniform(null)],
        ['uPanoMix', new THREE.Uniform(0)],
        ['uEdge', new THREE.Uniform(new THREE.Vector2(1e8, 2e8))],
        ['uHigh', new THREE.Uniform(0)], ['uFarAir', new THREE.Uniform(0)],
        ['uMist', new THREE.Uniform(new THREE.Vector2(0, 1 / 30))], ['uSunAir', new THREE.Uniform(new THREE.Color(0, 0, 0))], ['uDust', new THREE.Uniform(0.003)],
        ['uGround', uGround], ['uGroundBox', uGroundBox],
        ['uLamps', new THREE.Uniform(null)], ['uLampBox', new THREE.Uniform(new THREE.Vector4(0, 0, 1, 1))], ['uLampCol', new THREE.Uniform(new THREE.Color(0, 0, 0))],
        ['uLampK', new THREE.Uniform(new THREE.Vector2(0, 0))], ['uHero', new THREE.Uniform(new THREE.Vector4(0, 0, 1, 0))], ['uHeroCol', new THREE.Uniform(new THREE.Vector4(0, 0, 0, 0))], ['uSunUv', new THREE.Uniform(new THREE.Vector3())], ['uRays', new THREE.Uniform(new THREE.Vector3(0, 0.45, 1))],
        // (no bank until the map's edges are given: setEdgeFog)
        ...edgeFogUniforms(null),
        ['uShafts', new THREE.Uniform(0)], ['uBeam', new THREE.Uniform(0.8)], ['uReach', new THREE.Uniform(130)], ['uVeil', new THREE.Uniform(new THREE.Vector2(0, 1))], ['uShadow', new THREE.Uniform(null)], ['uShadowM', new THREE.Uniform(new THREE.Matrix4())],
      ]),
    });
  }
  setSize() { /* resolution independent */ }
  update() {
    this.uniforms.get('uInvProj')!.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.get('uCamWorld')!.value.copy(this.camera.matrixWorld);
    (this.uniforms.get('uCamPos')!.value as THREE.Vector3).setFromMatrixPosition(this.camera.matrixWorld);
    const hero = LAMP_FIELD.hero, hu = this.uniforms.get('uHero')!.value as THREE.Vector4;
    hu.set(hero.x, hero.y, Math.cos(hero.z), Math.sin(hero.z));
    const hc = this.uniforms.get('uHeroCol')!.value as THREE.Vector4;
    if (hero.w > 0) hc.copy(this.heroCol); else hc.set(0, 0, 0, 0);
    const rays = this.uniforms.get('uRays')!.value as THREE.Vector3;
    if (rays.x > 0) {
      // (the sun's place on the screen, and how squarely the camera faces it: rays fade out as it leaves the view behind)
      const sun = this.uniforms.get('uSunDir')!.value as THREE.Vector3, at = this.uniforms.get('uSunUv')!.value as THREE.Vector3;
      const p = this.fwd.copy(this.uniforms.get('uCamPos')!.value as THREE.Vector3).addScaledVector(sun, 1000).project(this.camera);
      this.camera.getWorldDirection(this.fwd2);
      at.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, THREE.MathUtils.smoothstep(this.fwd2.dot(sun), 0.15, 0.55));
      rays.z = this.camera.aspect;
    }
  }
  private fwd = new THREE.Vector3(); private fwd2 = new THREE.Vector3();
  /** rays from the sun past crowns and roofs (0: none) and how far along the screen a ray is followed (screen heights) */
  setRays(strength: number, reach = 0.45) { const r = this.uniforms.get('uRays')!.value as THREE.Vector3; r.x = strength; r.y = reach; }
  /** the air closes between `from` and `to` metres from the camera, on the ground */
  setEdge(from: number, to: number) { (this.uniforms.get('uEdge')!.value as THREE.Vector2).set(from, to); }
  setPanorama(t: THREE.Texture | null) { this.uniforms.get('uPano')!.value = t; }
  /** the haze's fall with height (1/m), the low layer in the streets (per metre at the ground, its height in m), how fast the sun's glow builds (1/m) */
  setLayers(fall: number, mist: [number, number], dust: number, beam = 0.8, veil: [number, number] = [0, 1]) {
    this.uniforms.get('uBeam')!.value = beam; (this.uniforms.get('uVeil')!.value as THREE.Vector2).set(veil[0], veil[1]);
    this.uniforms.get('uFall')!.value = fall; (this.uniforms.get('uMist')!.value as THREE.Vector2).set(mist[0], 1 / mist[1]); this.uniforms.get('uDust')!.value = dust;
  }
  /** the sun's glow on the air: its colour times its strength */
  setSunAir(c: THREE.Color, k: number) { (this.uniforms.get('uSunAir')!.value as THREE.Color).copy(c).multiplyScalar(k); }
  /** the sun's shadow map and its matrix, for the shafts (null: the glow is whole) */
  setShadow(light: THREE.DirectionalLight | null) {
    const map = light?.shadow.map?.texture ?? null;
    this.uniforms.get('uShadow')!.value = map; this.uniforms.get('uShafts')!.value = map ? 1 : 0;
    if (map) (this.uniforms.get('uShadowM')!.value as THREE.Matrix4).copy(light!.shadow.matrix);
  }
  /** the street lamps' light: the picture of it over the map, where the map lies, and the lamps' colour times their strength (black: none) */
  setLamps(t: THREE.Texture | null, box: THREE.Vector4, c: THREE.Color) {
    this.uniforms.get('uLamps')!.value = t; (this.uniforms.get('uLampBox')!.value as THREE.Vector4).copy(box);
    (this.uniforms.get('uLampCol')!.value as THREE.Color).copy(t ? c : BLACK);
  }
  private heroCol = new THREE.Vector4();
  /** the followed car's headlamps: their colour times their strength now (black: off), and the share of it their beams' haze gives back a metre */
  setHeadlamps(c: THREE.Color, haze: number) { this.heroCol.set(c.r, c.g, c.b, haze); }
  /** the lamps' light on its own on the darkest ground, and the share of it the street's haze gives back a metre */
  setLampAir(floor: number, haze: number) { (this.uniforms.get('uLampK')!.value as THREE.Vector2).set(floor, haze); }
  /** where the map ends (min x, min z, max x, max z, m): the warm fog bank there (./edgeFog.ts) */
  setEdgeFog(bounds: [number, number, number, number], keep: readonly (readonly [number, number])[] = []) { setEdgeFogBounds(this.uniforms, bounds); setEdgeFogKeep(this.uniforms, bounds, keep); }
  /** the bank's colour now (linear) and the way to the sun */
  edgeFogLight(c: THREE.Color, sun: THREE.Vector3) { (this.uniforms.get('uFogCol')!.value as THREE.Color).copy(c); (this.uniforms.get('uFogSun')!.value as THREE.Vector3).copy(sun); }
  /** the far city is drawn: the air above the haze counts (extinction per metre), and deep air is the horizon's colour */
  setFar(high: number) { this.uniforms.get('uHigh')!.value = high; this.uniforms.get('uFarAir')!.value = 1; }
  set(sunDir: THREE.Vector3, haze: THREE.Color, sun: THREE.Color, density: number, glow: number) {
    (this.uniforms.get('uSunDir')!.value as THREE.Vector3).copy(sunDir);
    (this.uniforms.get('uHaze')!.value as THREE.Color).copy(haze);
    (this.uniforms.get('uSunCol')!.value as THREE.Color).copy(sun);
    this.uniforms.get('uDensity')!.value = density;
    this.uniforms.get('uGlow')!.value = glow;
  }
}

/**
 * What stands around a car in any street, for reflections: the dark roadway below and a ragged ring of house
 * fronts 5 to 22 m high, sunlit on the side that faces the sun. Added to the scene the sky dome is rendered from.
 */
export function streetProbe(sunDir: THREE.Vector3, sunCol: THREE.Color) {
  const g = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(3000, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.11, 0.105, 0.1) }));
  ground.position.y = -1.4;
  g.add(ground);
  const N = 96, R = 16;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const lit = new THREE.Color(0.62, 0.55, 0.45).multiply(sunCol).multiplyScalar(0.9), shade = new THREE.Color(0.2, 0.19, 0.2);
  let h = 14;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    // a house every few steps, each its own height; a gap now and then where a street leaves
    if (i % 5 === 0) h = 5 + ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * 17;
    const gap = i % 23 > 19 ? 0.08 : 1;
    const x = Math.cos(a) * R, z = Math.sin(a) * R;
    // the wall faces inward: it is lit when the sun stands behind the viewer looking at it
    const facing = -(Math.cos(a) * sunDir.x + Math.sin(a) * sunDir.z);
    const c = shade.clone().lerp(lit, THREE.MathUtils.smoothstep(facing, -0.1, 0.7));
    pos.push(x, -1.4, z, x, -1.4 + h * gap, z);
    col.push(c.r * 0.7, c.g * 0.7, c.b * 0.7, c.r, c.g, c.b);
    if (i < N) { const b = i * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  return g;
}
