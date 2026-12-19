import { GROUND_GLSL } from '../world/groundTex';
import { LOOK_GLSL } from './lookGlsl';
import { LOOK } from './lookKit';
import { BARE_PARS, BARE_WALL, TOWER_WALL, STATION_WALL, GRAND_HALL_WALL, BRICK_HALL_WALL } from './bareGlsl';
import { TYPES_PARS, TYPED_HEAD, TYPED_OPENING, TYPED_BODY, TYPED_BASE, CHURCH_WALL } from './typesGlsl';

/**
 * The house fronts of the look work (?lw=walls): the wall shader of src/render/facadeMaterial.ts written again on
 * the packed building array and the grime masks. The rules of what a bay holds are the same bytes and the same
 * thresholds as src/city/facadeRules.ts (openingAt): nothing here moves an opening, so the relief the worker
 * builds (sills, hoods, balconies) still sits on it.
 *
 * What is new against the older path:
 *  - each house draws its render from one of five photographed layers, bound to its palette colour;
 *  - dirt by mask: runs under sills, courses and the cornice, damp standing at the foot, soot under the eaves,
 *    blotches a storey wide; how much of each is the house's age;
 *  - the base's courses are cut in: the joint is a channel with sides and a floor found along the view ray, lit
 *    where the sun's ray clears its lip; a house has blocks or plain bands;
 *  - surrounds, shutter leaves and window frames stand out or sit back by a few centimetres (the mask is taken
 *    twice along the view ray) and throw their thin shadow;
 *  - louvres with the dark under each slat moving with the eye; glass as a mirror with a ripple by pane, lace,
 *    drapes or a blind behind some, lit by the sun as cloth;
 *  - closed shops and street doors from the photographed shutter and wood layers.
 *
 * Every read of the arrays at a point found along a ray uses the wall's own gradients (gdx, gdy), so no seam
 * of a wrong mip runs round a reveal.
 */
export const WALLS_PARS = /* glsl */ `
${GROUND_GLSL}
  uniform sampler2DArray uBuildC; uniform sampler2DArray uBuildN; uniform sampler2D uGrime;
  ${LOOK_GLSL}
  // the five renders of the building array: mean colour (linear) and metres a repeat
  const vec3 RMEAN[5] = vec3[5](vec3(0.3404, 0.2622, 0.1879), vec3(0.1369, 0.0979, 0.0575), vec3(0.4074, 0.3663, 0.351), vec3(0.1838, 0.1565, 0.1125), vec3(0.634, 0.499, 0.3587));
  const float RREP[5] = float[5](3.0, 2.0, 2.0, 1.8, 3.0);
  // how much of each picture's own contrast and relief a front takes (the worn ones are photographs of ruins: a hint is enough)
  const float RKEEP[5] = float[5](0.8, 0.3, 0.8, 0.22, 0.6);
  LookSample bRead(vec2 uv, float layer, vec2 dx, vec2 dy) {
    return lookUnpack(textureGrad(uBuildC, vec3(uv, layer), dx, dy), textureGrad(uBuildN, vec3(uv, layer), dx, dy));
  }
  float lumw(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  // a louvred leaf seen along a ray of slope sy into the wall: its tone, and how far the slats' faces lean up
  float slats(float y, float sy, float aa, out float ny) {
    float keep = 1.0 - smoothstep(0.006, 0.018, aa);
    float f = fract((y + clamp(sy, -2.0, 2.0) * 0.012) / 0.052);
    // (the dark under a slat ends at the next slat's edge: that edge is a pixel wide, not a step)
    float gap = (1.0 - smoothstep(0.1, 0.3, f)) * clamp(f * 0.052 / max(aa, 1e-4), 0.0, 1.0);
    ny = 0.5 * keep;
    return mix(0.8, mix(1.05, 0.36, gap), keep);
  }
  // the glass of a window: 1 on a pane, 0 on the frame, the mullion and the transom (g from the opening's centre)
  float paneMask(vec2 g, vec2 oh, float fr, float aa, bool shop, float yT) {
    float m = inRect(g, vec2(0.0), oh - fr, aa);
    float bx = shop ? abs(abs(g.x) - oh.x * 0.36) : abs(g.x);
    float bars = max(1.0 - smoothstep(0.021, 0.021 + aa, bx), 1.0 - smoothstep(0.019, 0.019 + aa, abs(g.y - yT)));
    return m * (1.0 - bars);
  }
  // the base's courses: 1 in a joint. xs along the wall, y up, both in metres; bands: no upright joints
  float jointAt(vec2 p, float bands, float jw, float aa) {
    float jy = (0.5 - abs(fract(p.y / 0.46) - 0.5)) * 0.46;
    float xs = p.x + mod(floor(p.y / 0.46), 2.0) * 0.55;
    float jx = mix((0.5 - abs(fract(xs / 1.1) - 0.5)) * 1.1, 1.0, bands);
    return 1.0 - smoothstep(jw - aa, jw + aa, min(jy, jx));
  }
  ${LOOK.blind ? BARE_PARS : ''}
  ${TYPES_PARS}
`;

// (FACADE_NO_OPENINGS, FACADE_NO_BARE, FACADE_NO_ROOFS: a program for the triangles that never take that path, so it
// is built without it: facadeMaterial.ts, facadeParts)
export const WALLS_COLOR = /* glsl */ `#include <color_fragment>
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2)); // sRGB palette -> linear
  float kind = floor(vFacade.w + 0.5);
  vec3 Nw = normalize(vNw);
  vec3 Tw = abs(Nw.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(Nw.z, 0.0, -Nw.x));
  vec3 Bw = normalize(cross(Nw, Tw));
  vec3 Vw = normalize(vWorld - cameraPosition);
  vec3 Vt = vec3(dot(Vw, Tw), dot(Vw, Bw), dot(Vw, Nw));
  vec3 St = vec3(dot(uSunDir, Tw), dot(uSunDir, Bw), dot(uSunDir, Nw));
  float sunZ = max(St.z, 0.03);
  vec2 sunSlope = St.xy / sunZ;                  // where a ray toward the sun moves, per metre out from the wall
  float sunUp = St.z > 0.0 ? 1.0 : 0.0;
  if (kind < 3.5 || kind > 29.5) {
    // ---------------- walls
    float um = dot(vWorld.xz, Tw.xz), vm = vWorld.y;
    vec2 wuv = vec2(um, vm), gdx = dFdx(wuv), gdy = dFdy(wuv);
    vec3 tint = diffuseColor.rgb;
    float tz = max(-Vt.z, 0.06);
    vec2 dxy = Vt.xy / tz;                         // where the view ray moves, per metre into the wall
    float aaY = fwidth(vFacade.y);
    float aaW = max(length(gdx), length(gdy));     // metres of wall under a pixel
    // one house, one render: the layer, its place in the picture and its age all from the house's own colour and row
    float seedRow = ${LOOK.blind ? '' : 'kind > 29.5 ? 0.0 : '}mod(floor(vFac2.x + 0.5), 64.0);
    float house = hash12(floor(tint.rg * 255.0 + 0.5) + seedRow * 3.0);
    float age = hash12(vec2(house * 91.0, 7.0));
    int li = house < 0.34 ? 0 : house < 0.6 ? 4 : house < 0.8 ? 2 : house < 0.93 ? 1 : 3;
    float rep = RREP[li];
    LookSample pl = bRead(wuv / rep + house * 13.0, float(li), gdx / rep, gdy / rep);
    vec3 rel = mix(vec3(1.0), clamp(pl.color / RMEAN[li], 0.4, 1.8), RKEEP[li]);
    float grain = lumw(rel);
    // dirt masks: blotches a storey wide; runs and damp read once along the foot (r, g runs; b damp)
    float blot = textureGrad(uGrime, wuv / 9.0 + house * 5.0, gdx / 9.0, gdy / 9.0).a;
    // (the foot's height over the ground where it is: the street is not level, world/groundTex.ts)
    float foot = vWorld.y - fieldH(vWorld.xz);
    vec3 footM = textureGrad(uGrime, vec2(um / 3.4 + house * 3.0, 1.0 - clamp(foot / 2.4, 0.004, 0.996)), vec2(gdx.x / 3.4, -gdx.y / 2.4), vec2(gdy.x / 3.4, -gdy.y / 2.4)).rgb;
    vec3 wallCol = tint * mix(vec3(grain), rel, 0.3);
    vec3 wallN = vec3(pl.normal.xy * 0.8 * RKEEP[li], 1.0);
    float wallRough = clamp(pl.rough + 0.12, 0.55, 1.0);
    float wallSun = 1.0, wallAo = mix(1.0, pl.aux, 0.6 * RKEEP[li]);
    vec3 stone = vec3(0.66, 0.62, 0.55) * (0.8 + 0.2 * grain);
    vec3 dirt = vec3(0.2, 0.185, 0.165);           // what rain leaves: a warm grey, never black
    vec3 openCol = vec3(0.0), openN = vec3(0.0, 0.0, 1.0), openEmit = vec3(0.0);
    float openRough = 0.9, openMetal = 0.0, openSun = 1.0, openEnv = 1.0, cov = 0.0;
    float runs = 0.0;                              // how much dirt rain has carried down to this point
    if (kind < 2.5${LOOK.blind ? ' && vFac2.w > -0.5' : ''}) {
#ifndef FACADE_NO_OPENINGS
      // (the wall's height to the millimetre, as groundH below: read straight off the interpolated attribute, a wall of
      // exactly 5.4 m came out a hair over or under it pixel by pixel, and the soot and the shade under its eave came and
      // went in patches along the top of the wall as the camera moved)
      float top = floor(vFacade.z * 1000.0 + 0.5) / 1000.0, y = vFacade.y;
      // (above the row and the wall's salt the attribute carries what the house is: src/city/facadeTypes.ts)
      float fx0 = floor(vFac2.x + 0.5);
      float salt = mod(floor(fx0 / 64.0), 64.0);${TYPED_HEAD}
      // (the ground floor's height and the bay's width to the millimetre, as the worker wrote them: read straight off
      // the interpolated attribute, a ground floor of exactly 3 m came out a hair over or under it pixel by pixel, and
      // the bay was a shop in one pixel and a barred window in the next: a fine speckle over every such shopfront)
      float floors = floor(vFac2.y + 0.5), groundH = floor(vFac2.z * 1000.0 + 0.5) / 1000.0, bayW = floor(vFac2.w * 1000.0 + 0.5) / 1000.0;
      float floorH = floors > 0.5 ? (top - groundH) / floors : 1.0;
      float s, fy, H, fy0;
      if (y < groundH || floors < 0.5) { s = 0.0; fy = y; H = groundH; fy0 = 0.0; }
      else {
        float k = min((y - groundH) / floorH, floors - 0.001);
        s = floor(k) + 1.0; fy0 = groundH + floor(k) * floorH; fy = y - fy0; H = floorH;
      }
      float bay = floor(vFacade.x);
      float fu = (vFacade.x - bay - 0.5) * bayW;
      float aaX = fwidth(vFacade.x) * max(bayW, 1.0);
      float aa = max(aaX, aaY);
      vec2 P = vec2(fu, fy);
      // ---- what this bay of this storey holds (src/city/facadeRules.ts, openingAt)
      ivec2 kq = ivec2(int(mod(bay + salt, 64.0)), int(seedRow));
      vec4 K = floor(texelFetch(uBays, kq, 0) * 255.0 + 0.5);
      vec4 C = floor(texelFetch(uBays, ivec2(kq.x, int(mod(seedRow + 13.0 + s * 7.0, 64.0))), 0) * 255.0 + 0.5);
      float okind = 0.0, hw = 0.0, y0 = 0.0, y1 = 0.0, dep = 0.0, closed = 0.0;
      if (bayW >= 2.0 && typed) {${TYPED_OPENING}
      } else if (bayW >= 2.0) {
        if (s < 0.5) {
          if (H >= 2.6) {
            if (K.b < 36.0) { okind = 4.0; hw = min(1.05, bayW * 0.5 - 0.4); y0 = 0.03; y1 = min(H - 0.55, 3.3); dep = 0.45; }
            else if (K.b < shopLim && H >= 3.0) { okind = 3.0; hw = bayW * 0.5 - 0.4; y0 = 0.14; y1 = H - 0.95; dep = 0.32; closed = step(C.r, 55.5); }
            else { okind = 5.0; hw = 0.5; y0 = 1.25; y1 = min(H - 0.6, 2.85); dep = 0.22; }
          }
        } else if (kind > 1.5) {
          float bal = step(K.g, 63.5);
          okind = 1.0 + bal; hw = min(bayW * 0.5 - 0.45, 1.25); y0 = mix(0.95, 0.1, bal); y1 = min(H - 0.45, 2.5); dep = 0.14; closed = step(C.r, 63.5);
        } else {
          float lim = kind > 0.5 ? (s < 1.5 ? 180.0 : 105.0) : 30.0;
          float bal = step(K.g, lim - 0.5);
          okind = 1.0 + bal; hw = bayW < 2.6 ? 0.5 : 0.58; y0 = mix(0.95, 0.1, bal); y1 = min(H - 0.5, 2.75); dep = 0.22; closed = step(C.r, 79.5);
        }
      }
      bool palazzo = typed ? TE.x > 0.5 : kind < 1.5;
      // what shuts a window (1 louvred shutters, 2 a blind) and the base (0 by the style, 1 rusticated through two storeys, 2 slabs, 3 none)
      float shut = typed ? TD.z : (kind < 1.5 ? 1.0 : 2.0), baseM = typed ? TD.x : 0.0;
      // shutters: Milan's greens, browns and greys by house, each leaf faded a little differently
      vec3 shutterCol = kind < 0.5 ? mix(vec3(0.05, 0.105, 0.065), vec3(0.1, 0.16, 0.105), K.r / 255.0) : mix(vec3(0.115, 0.085, 0.06), vec3(0.17, 0.15, 0.13), K.r / 255.0);
      shutterCol = mix(shutterCol, vec3(lumw(shutterCol) * 1.7 + 0.02), age * 0.5);
      shutterCol *= 0.86 + 0.28 * hash12(vec2(bay, s) + seedRow);
      // the render itself: faded and greyed with age, mended in fresher patches, stained in blotches
      wallCol *= mix(1.06, 0.82, age);
      wallCol = mix(wallCol, vec3(lumw(wallCol)) * vec3(1.03, 1.0, 0.95), age * 0.3);
      float mend = smoothstep(0.66, 0.7, rnoise(vec2(um * 0.33, vm * 0.27) + seedRow)) * step(0.4, age);
      wallCol = mix(wallCol, tint * mix(1.0, grain, 0.4) * 1.07, mend * 0.6);
      // (a stain of the same depth reads twice as heavy on a cream front as on an ochre one)
      float pale = 1.0 - 0.5 * smoothstep(0.22, 0.55, lumw(tint));
      wallCol = mix(wallCol, wallCol * 0.76 + dirt * 0.05, blot * (0.15 + 0.45 * age) * pale);
      vec3 trim = palazzo ? stone : tint * 1.08 * mix(1.0, grain, 0.6);
${TYPED_BODY}

      // ---- the wall around the openings
      if ((s < 0.5 || (baseM > 0.5 && baseM < 1.5 && s < 1.5)) && floors > 0.5) {
        if (baseM > 2.5) {
          // (no base of its own: the wall runs to the ground)
        } else if (baseM > 1.5) {${TYPED_BASE}
        } else if (palazzo) {
          // rusticated base: courses 46 cm high, the joint a channel 3 cm wide and 3.5 cm deep. A house has
          // blocks, breaking joint, or plain bands (bugnato liscio)
          float bands = step(0.55, fract(house * 17.0));
          float jw = 0.02, jd = 0.04;
          float keep = 1.0 - smoothstep(0.02, 0.07, aa);
          vec2 pb = vec2(um, y);
          float row = floor(y / 0.46);
          float xs = um + mod(row, 2.0) * 0.55;
          float block = hash12(vec2(row, floor(xs / 1.1) * (1.0 - bands)) + seedRow);
          vec3 face = mix(tint, stone, 0.62) * (0.8 + 0.22 * block) * mix(vec3(grain), rel, 0.3);
          face = mix(face, face * 0.74 + dirt * 0.05, blot * (0.2 + 0.4 * age) * pale);
          float inJ = jointAt(pb, bands, jw, aa);
          // down the channel along the view ray: its floor if the ray gets there, else the side of a block
          float floorSeen = jointAt(pb + dxy * jd, bands, jw, aa);
          float sideLit = clamp(0.55 - 0.6 * dot(normalize(dxy + 1e-4), normalize(St.xy + 1e-4)) * (1.0 - St.z), 0.15, 1.0);
          vec3 inCol = mix(face * sideLit * 0.8, dirt * 0.6 + face * 0.12, floorSeen);
          // the sun reaches into the channel only where its ray clears the lip
          float lit = jointAt(pb + dxy * jd * floorSeen + sunSlope * jd * mix(0.5, 1.0, floorSeen), bands, jw, aa);
          wallCol = mix(face, inCol, inJ * keep) * (1.0 - 0.06 * (1.0 - keep));
          wallSun *= 1.0 - inJ * keep * (1.0 - lit) * 0.95;
          // each block's arris: the lip above a joint leans down, the one below leans up
          float jy = (0.5 - abs(fract(y / 0.46) - 0.5)) * 0.46;
          float lip = smoothstep(jw + 0.07, jw, jy) * (1.0 - inJ) * sign(fract(y / 0.46) - 0.5);
          wallN.y += keep * lip * 0.6;
          // (open shade has its light from above too: the upper arris pale, the lower one dull)
          wallCol *= 1.0 + keep * lip * 0.14;
          wallN.xy += keep * pl.normal.xy * 0.6;
          wallRough = 0.82;
          wallAo *= 1.0 - 0.35 * inJ * keep;
        } else {
          wallCol = mix(tint, vec3(0.5, 0.48, 0.45), 0.5) * mix(vec3(grain), rel, 0.3);
          float jx = (0.5 - abs(fract(um / 1.2) - 0.5)) * 1.2;
          wallCol *= 1.0 - 0.35 * (1.0 - smoothstep(0.006, 0.006 + aa, jx)) * (1.0 - smoothstep(0.03, 0.09, aa));
          wallRough = 0.6;
        }
        // the street's own dirt: a ground floor is a shade darker than the storeys above it
        wallCol *= 0.93;
        // the fascia zone over a shopfront
        if (okind > 2.5 && okind < 3.5 && osub < 3.5 && fy > y1 + 0.1 && fy < y1 + 0.7 && abs(fu) < hw) wallCol *= 0.8;
      } else if (palazzo && top - y < 0.5) {
        // frieze under the cornice
        wallCol = stone * 0.96;
      }
      // rain's runs from the cornice and from each course, by the mask (v runs down from the ledge)
      {
        float under = top - y;
        float led = palazzo && floors > 0.5 && s > 0.5 ? min(under, (H - fy) + (s < floors - 0.5 ? 0.0 : 99.0)) : under;
        vec2 ruv = vec2(um / 3.1 + house * 7.0, clamp(led / 2.6, 0.004, 0.996));
        vec2 rm = textureGrad(uGrime, ruv, vec2(gdx.x / 3.1, -gdx.y / 2.6), vec2(gdy.x / 3.1, -gdy.y / 2.6)).rg;
        runs = max(runs, mix(rm.r, rm.g, step(0.5, fract(house * 29.0))) * (1.0 - smoothstep(1.2, 2.6, led)));
        // soot gathers under the eaves
        wallCol = mix(wallCol, wallCol * 0.7 + dirt * 0.04, (0.25 + 0.4 * age) * (1.0 - smoothstep(0.0, 1.6, under)) * step(5.3995, top));
      }

      if (okind > 0.5) {
        // stone surround (palazzi) or a rendered band (post-war): it stands 3 cm proud, shows its edge and throws a line of shadow
        float band = okind > 3.5 || osub > 3.5 ? 0.0 : okind > 2.5 ? 0.1 : palazzo ? 0.13 : typed && TC.w > 1.5 ? 0.035 : 0.06;
        vec2 bc = vec2(0.0, (y0 + y1) * 0.5), bh = vec2(hw + band, (y1 - y0) * 0.5 + band);
        float proud = 0.03 * (1.0 - smoothstep(0.02, 0.08, aa));
        float inFace = inRect(P - dxy * proud, bc, bh, aa), inFoot = inRect(P, bc, bh, aa);
        float inS = max(inFace, inFoot) * step(0.01, band);
        vec3 bandCol = trim * (okind > 2.5 ? 0.82 : 1.0) * mix(0.72, 1.0, inFace);
        wallSun *= 1.0 - (1.0 - inS) * inRect(P + sunSlope * proud, bc, bh, aa) * step(0.01, band) * 0.9;
        wallCol = mix(wallCol, bandCol, inS);
        wallN = mix(wallN, vec3(pl.normal.xy * 0.4, 1.0), inS);
        // shutters folded back against the wall, each side of an open window: a leaf 4 cm thick
        float sw = min(hw, bayW * 0.5 - hw - 0.1);
        if (palazzo && shut > 0.5 && shut < 1.5 && okind < 2.5 && closed < 0.5 && sw > 0.25) {
          float sx = hw + 0.035 + sw * 0.5;
          vec2 sc = vec2(sx, (y0 + y1) * 0.5), sh = vec2(sw * 0.5, (y1 - y0) * 0.5);
          float thick = 0.04 * (1.0 - smoothstep(0.02, 0.08, aa));
          vec2 Pf = P - dxy * thick;
          float front = inRect(vec2(abs(Pf.x), Pf.y), sc, sh, aa);
          float leaf = max(front, inRect(vec2(abs(P.x), P.y), sc, sh, aa));
          float ny;
          float lv = slats(Pf.y, dxy.y, aaY, ny);
          vec2 fq = vec2(abs(abs(Pf.x) - sc.x), abs(Pf.y - sc.y));
          float frame = 1.0 - inRect(fq, vec2(0.0), sh - 0.055, aa) * (1.0 - (1.0 - smoothstep(0.03, 0.03 + aa, abs(Pf.y - sc.y))));
          vec3 leafCol = shutterCol * mix(lv, 0.92, frame) * mix(0.6, 1.0, front);
          wallCol = mix(wallCol, leafCol, leaf);
          wallN = mix(wallN, vec3(0.0, ny * (1.0 - frame), 1.0), leaf);
          wallRough = mix(wallRough, 0.5, leaf);
          // their shadow on the plaster
          vec2 q = P + sunSlope * thick;
          wallSun *= 1.0 - (1.0 - leaf) * inRect(vec2(abs(q.x), q.y), sc, sh, aa) * 0.92;
          runs *= 1.0 - leaf;
        }
        // the sill's (or a balcony slab's) shadow below the opening, the hood's above it
        if (okind < 1.5 || okind > 4.5) {
          // rain carries the sill's dirt down the wall: two runs from its ends, a wash between
          float below = y0 - 0.08 - P.y;
          if (below > 0.0 && abs(P.x) < hw + 0.3) {
            vec2 suv = vec2((P.x / (hw + 0.3)) * 0.4 + hash12(vec2(bay, s) + seedRow), clamp(below / 1.5, 0.004, 0.996));
            vec2 sm = textureGrad(uGrime, suv, vec2(gdx.x * 0.4 / (hw + 0.3), -gdx.y / 1.5), vec2(gdy.x * 0.4 / (hw + 0.3), -gdy.y / 1.5)).rg;
            float ends = smoothstep(hw - 0.12, hw + 0.1, abs(P.x)) * (1.0 - smoothstep(hw + 0.16, hw + 0.3, abs(P.x)));
            runs = max(runs, (0.8 * max(sm.r, sm.g) + 0.75 * ends * (0.4 + 0.6 * sm.g) + 0.22 * step(abs(P.x), hw + 0.16)) * (1.0 - smoothstep(0.3, 1.4, below)));
          }
          vec2 q = P + sunSlope * 0.11;
          wallSun *= 1.0 - inRect(q, vec2(0.0, y0 - 0.04), vec2(hw + 0.16, 0.04), aa) * 0.92;
        }
        if (palazzo && s > 0.5 && s < 1.5 && okind < 2.5 && !(typed && TC.z > 0.5 && TC.z < 1.5)) {
          vec2 q = P + sunSlope * 0.13;
          wallSun *= 1.0 - inRect(q, vec2(0.0, y1 + 0.25), vec2(hw + 0.24, 0.05), aa) * 0.92;
        }
      }
      // a balcony slab's shadow on the wall beneath it
      if (s < floors - 0.5 && bayW >= 2.0 && St.y > 0.02 && floors > 0.5) {
        float sa = s + 1.0;
        float limA = typed ? (K.r < TC.x ? (sa < 1.5 ? TB.z : floor(TB.z * 0.5)) : 0.0) : kind > 1.5 ? 64.0 : kind > 0.5 ? (sa < 1.5 ? 180.0 : 105.0) : 30.0;
        if (K.g < limA) {
          float hwA = typed ? min(bayW * 0.5 - TA.x, TA.y) : kind > 1.5 ? min(bayW * 0.5 - 0.45, 1.25) : (bayW < 2.6 ? 0.5 : 0.58);
          float t = (H - 0.1 - P.y) / St.y;            // metres along the sun ray to the slab's underside
          float outAt = St.z * t, xAt = P.x + St.x * t;
          float hit = step(0.0, outAt) * (1.0 - smoothstep(0.86, 0.94, outAt)) * (1.0 - smoothstep(hwA + 0.46, hwA + 0.54, abs(xAt)));
          wallSun *= 1.0 - hit * sunUp;
          // and the slab drips where it meets the wall
          runs = max(runs, 0.5 * footM.g * (1.0 - smoothstep(0.0, 0.9, H - 0.1 - P.y)) * step(abs(P.x), hwA + 0.5));
        }
      }
      // courses and the cornice shade the wall beneath them
      if (palazzo && floors > 0.5 && groundH > 0.0) {
        float below = groundH - 0.14 - y;
        wallSun *= 1.0 - step(0.0, below) * (1.0 - smoothstep(0.1 * sunSlope.y, 0.1 * sunSlope.y + aaY + 0.01, below));
        if (s > 0.5 && s < floors - 0.5) {
          float b2 = (H - 0.07) - fy;
          wallSun *= 1.0 - step(0.0, b2) * (1.0 - smoothstep(0.05 * sunSlope.y, 0.05 * sunSlope.y + aaY + 0.01, b2));
        }
      }
      // (the lines half a millimetre off 5.4 m: a wall of exactly 5.4 m stays on one side of them whatever the card rounds)
      if (kind < 2.5 && top > 5.4005) {
        float below = top - y;
        wallSun *= 1.0 - (1.0 - smoothstep(0.5 * sunSlope.y, 0.5 * sunSlope.y + aaY + 0.04, below));
        // and the eaves keep the sky off it
        wallAo *= 0.62 + 0.38 * smoothstep(0.0, 1.3, below);
      }
      // the dirt rain carried: darker, greyer, matt
      wallCol = mix(wallCol, wallCol * 0.5 + dirt * 0.12, clamp(runs, 0.0, 1.0) * (0.35 + 0.55 * age));
      // the foot: a plinth, then splash and damp standing up the wall as the mask has it
      if (foot < 0.6) wallCol = mix(wallCol, vec3(0.4, 0.39, 0.37) * (0.7 + 0.4 * grain), palazzo ? 0.75 : 0.5);
      float damp = footM.b * (1.0 - smoothstep(1.0, 2.4, foot));
      wallCol = mix(wallCol, wallCol * 0.52 + dirt * 0.1, clamp(damp * (0.5 + 0.5 * age) + (0.16 + 0.2 * age) * (1.0 - smoothstep(0.0, 1.1, foot)), 0.0, 1.0));
      wallRough = mix(wallRough, 0.97, clamp(runs + damp, 0.0, 1.0) * 0.6);

      // ---- the opening itself
      vec2 oc = vec2(0.0, (y0 + y1) * 0.5), oh = vec2(hw, (y1 - y0) * 0.5);
      cov = okind > 0.5 ? inRect(P, oc, oh, aa) : 0.0;
      // (a round head: the opening's top is a half circle on its full width)
      if (typed && ((okind < 2.5 && (TC.z > 1.5 || (TC.z > 0.5 && s < 1.5))) || osub > 3.5) && P.y > y1 - hw) cov *= clamp(0.5 - (length(P - vec2(0.0, y1 - hw)) - hw) / max(aa, 1e-4), 0.0, 1.0);
      if (cov > 0.0) {
        if (closed > 0.5 && okind < 2.5) dep = 0.06;
        // (far away the box flattens: its sides are below a pixel, and parallax would only add noise)
        vec2 dv = dxy * (1.0 - smoothstep(0.12, 0.4, aa));
        vec2 Q = P + dv * dep;
        vec2 lo = oc - oh, hi = oc + oh;
        bool back = Q.x > lo.x && Q.x < hi.x && Q.y > lo.y && Q.y < hi.y;
        float d0;      // depth of the point seen
        vec2 R;        // where it is, across the opening
        if (!back) {
          float tx = dv.x > 1e-5 ? (hi.x - P.x) / dv.x : dv.x < -1e-5 ? (lo.x - P.x) / dv.x : 1e6;
          float ty = dv.y > 1e-5 ? (hi.y - P.y) / dv.y : dv.y < -1e-5 ? (lo.y - P.y) / dv.y : 1e6;
          d0 = clamp(min(tx, ty), 0.0, dep);
          R = P + dv * d0;
          bool side = tx < ty;
          openN = side ? vec3(-sign(dv.x), 0.0, 0.0) : vec3(0.0, -sign(dv.y), 0.0);
          // reveal: the wall's own render turned in; the sill is stone, and dirty where water stands
          bool sill = !side && dv.y < 0.0;
          openCol = (sill ? stone * (0.86 + 0.2 * footM.r) : (okind > 2.5 ? trim * 0.8 : mix(tint * grain * mix(1.06, 0.82, age), trim, palazzo ? 0.6 : 0.2))) * (0.6 + 0.4 * (1.0 - d0 / dep));
          // (a reveal sees mostly the wall opposite, not the sky: its fill is warm)
          openCol *= vec3(1.0, 0.93, 0.8) * 0.85;
          openRough = 0.85;
        } else {
          d0 = dep; R = Q;
          vec2 g = R - oc;                       // across the back plane, from its centre
          float edge = min(oh.x - abs(g.x), oh.y - abs(g.y));
          float ao = 0.5 + 0.5 * smoothstep(0.0, 0.25, edge);
          if (okind < 2.5 && closed > 0.5) {
            if (shut < 1.5) {
              // closed persiane: two leaves, louvred, a rail across the middle of each
              float ny;
              float lv = slats(R.y, dv.y, aaY, ny);
              float gap = 1.0 - smoothstep(0.0, 0.01 + aa, abs(g.x));
              vec2 fq = vec2(abs(abs(g.x) - oh.x * 0.5), abs(g.y));
              float frame = 1.0 - inRect(fq, vec2(0.0), vec2(oh.x * 0.5 - 0.055, oh.y - 0.055), aa) * smoothstep(0.03, 0.03 + aa, abs(g.y));
              openCol = shutterCol * mix(lv, 0.92, frame) * (1.0 - 0.75 * gap) * ao;
              openN = vec3(0.0, ny * (1.0 - frame), 1.0);
              openRough = 0.5;
            } else {
              // a roller blind, down
              float slat = fract(R.y / 0.055);
              float keep = 1.0 - smoothstep(0.009, 0.022, aa);
              // (the saw's drop back to the next slat is a pixel wide)
              float saw = slat * clamp((1.0 - slat) * 0.055 / max(aa, 1e-4), 0.0, 1.0);
              openCol = mix(vec3(0.5, 0.52, 0.48), vec3(0.34, 0.4, 0.33), step(128.0, C.g)) * mix(0.92, 0.74 + 0.36 * saw, keep) * (0.9 + 0.2 * hash12(vec2(bay, s))) * ao;
              openN = vec3(0.0, (saw - 0.5) * 0.9 * keep, 1.0);
              openRough = 0.6;
            }
          } else if (okind > 3.5 && okind < 4.5) {
            // street door: two leaves in the photographed wood, panelled, under a transom
            vec3 wood = mix(vec3(0.15, 0.085, 0.045), vec3(0.035, 0.08, 0.055), step(150.0, C.g));
            LookSample wd = bRead(vec2(R.x, R.y) + C.rg / 255.0, 8.0, gdx, gdy);
            float wl = clamp(lumw(wd.color) / 0.085, 0.5, 1.7);
            float gap = 1.0 - smoothstep(0.0, 0.012 + aa, abs(g.x));
            vec2 pp = vec2(abs(g.x) - oh.x * 0.5, mod(g.y + oh.y, 1.05) - 0.525);
            float panel = inRect(pp, vec2(0.0), vec2(oh.x * 0.5 - 0.13, 0.4), aa);
            float pin = inRect(pp + dv * 0.02, vec2(0.0), vec2(oh.x * 0.5 - 0.13, 0.4), aa);
            openCol = wood * wl * (1.0 - 0.7 * gap) * mix(1.0, mix(0.55, 0.9, pin), panel) * ao;
            openN = vec3(wd.normal.xy * 0.5, 1.0);
            openRough = 0.4;
          } else if (osub > 3.5) {
            // an arcade's arch (a stadium's ring): an iron gate of bars 12 cm apart under a rail, and behind it a dark
            // passage going back under the stands, its vault and floor lit only near the mouth
            float keepA = 1.0 - smoothstep(0.02, 0.07, aa);
            float barA = max(1.0 - smoothstep(0.014, 0.014 + aa, abs(fract(g.x / 0.12) - 0.5) * 0.12), 1.0 - smoothstep(0.03, 0.03 + aa, abs(g.y - (oh.y - oh.x - 0.25)))) * keepA;
            float deepA = 0.5 + 0.5 * (1.0 - smoothstep(-oh.y, oh.y * 0.4, g.y));
            vec3 passA = mix(tint * 0.16, vec3(0.05, 0.045, 0.04), 0.5) * deepA * ao;
            openCol = mix(passA, vec3(0.035, 0.034, 0.032), barA * 0.92);
            openRough = mix(0.9, 0.45, barA); openMetal = 0.5 * barA;
            openEmit = vec3(1.0, 0.6, 0.28) * 0.04 * uNight * (1.0 - barA) * deepA;
          } else if (okind > 2.5 && okind < 3.5 && closed > 0.5) {
            // a shop shut behind its roller shutter, from the photographed ones
            float dark = step(170.0, C.g), h1s = C.b / 255.0;
            float m = mix(2.0, 1.37, dark);
            LookSample rs = bRead(vec2(R.x, R.y) / m + C.gb / 255.0, 6.0 + dark, gdx / m, gdy / m);
            // (each painted its own colour once: grey, green, a blue-grey, cream)
            vec3 coat = h1s < 0.3 ? vec3(1.0) : h1s < 0.55 ? vec3(0.78, 0.9, 0.8) : h1s < 0.8 ? vec3(0.86, 0.92, 1.0) : vec3(1.15, 1.08, 0.92);
            openCol = rs.color * coat * mix(vec3(1.7), vec3(3.2), dark) * ao;
            openN = vec3(rs.normal.xy, 1.0);
            openRough = clamp(rs.rough, 0.35, 0.8); openMetal = 0.15;
          } else {
            // ---- glazing: the frame, the glass 3 cm behind its face, then the room
            bool shop = okind > 2.5 && okind < 3.5;
            float fr = shop ? 0.07 : 0.055;
            float yT = shop ? 2.25 - oh.y : oh.y - 0.55;
            bool grid = typed && !shop && TC.w > 0.5;
            float pFace = grid ? paneGrid(g, oh, fr, aa, TC.w) : paneMask(g, oh, fr, aa, shop, yT);
            float pBack = grid ? paneGrid(g + dv * 0.03, oh, fr, aa, TC.w) : paneMask(g + dv * 0.03, oh, fr, aa, shop, yT);
            float glass = pFace * pBack;
            // a stall riser under a shop window
            float riser = shop && osub < 0.5 ? (1.0 - smoothstep(0.42, 0.42 + aa, R.y - y0)) * step(oh.x * 0.36, abs(g.x)) : 0.0;
            vec3 frameCol = shop ? vec3(0.05, 0.055, 0.05) : grid ? (palazzo ? vec3(0.6, 0.57, 0.5) : mix(vec3(0.1, 0.095, 0.09), vec3(0.3, 0.27, 0.22), step(0.5, fract(house * 37.0)))) : palazzo ? mix(vec3(0.5, 0.45, 0.37), vec3(0.2, 0.13, 0.08), step(200.0, K.a)) : vec3(0.26, 0.25, 0.24);
            frameCol = mix(frameCol, trim * 0.7, riser) * mix(0.55, 1.0, 1.0 - pFace * (1.0 - pBack));
            glass *= 1.0 - riser;
            // the room: follow the ray on to its walls
            float rw = bayW * 0.5, rdep = shop ? 6.0 : 4.2;
            vec3 ro = vec3(R.x, R.y, 0.0), rd = vec3(dv, 1.0);
            float tX = rd.x > 1e-5 ? (rw - ro.x) / rd.x : rd.x < -1e-5 ? (-rw - ro.x) / rd.x : 1e6;
            float tY = rd.y > 1e-5 ? (H - ro.y) / rd.y : rd.y < -1e-5 ? (0.0 - ro.y) / rd.y : 1e6;
            float tr = min(rdep, min(tX, tY));
            vec3 hp = ro + rd * tr;
            float h1 = C.b / 255.0, h2 = C.a / 255.0;
            vec3 paint = h1 < 0.3 ? vec3(0.78, 0.74, 0.66) : h1 < 0.55 ? vec3(0.74, 0.66, 0.48) : h1 < 0.8 ? vec3(0.62, 0.66, 0.68) : vec3(0.66, 0.46, 0.36);
            if (shop) paint = vec3(0.44, 0.42, 0.39) + 0.12 * paint;
            vec3 room;
            // (night) how a shop's own lamps reach the point seen: downlights in the ceiling's grid of 1.5 x 1.7 m, each
            // a pool on the floor and a scallop down the wall behind it; by day the street's light fills the room evenly
            float lit = 1.0;
            vec2 lampAt = (fract(vec2(hp.x / 1.5, hp.z / 1.7)) - 0.5) * vec2(1.5, 1.7);
            if (tr >= rdep - 1e-3) {
              float drop = H - hp.y;
              // (a downlight throws a scallop down the wall behind it: a cone with a hard rim that opens as it falls,
              // brightest just under its lamp. Soft and wide, as first drawn, the scallops ran together into an even wash)
              float cone = 1.0 - smoothstep(-0.06, 0.06, abs(lampAt.x) - 0.38 * max(drop - 0.22, 0.0));
              lit = 0.18 + cone * (0.5 + 2.2 * exp(-drop * 0.9)) * step(0.22, drop);
              room = paint * 0.8;
              if (shop && osub < 0.5) {
                // shelving along the back wall: uprights, boards 40 cm apart, and on each board the stock of one
                // trade standing side by side, each thing its own height, in that trade's two colours
                float keepS = 1.0 - smoothstep(0.018, 0.05, aa);
                float bx = hp.x + rw, board = floor(hp.y / 0.4), fyb = hp.y - board * 0.4;
                vec2 it = vec2(floor(bx / 0.11), board);
                float inShelf = step(0.38, hp.y) * step(hp.y, 2.42);
                float ih = 0.1 + 0.22 * hash12(it + C.rg);
                float fxb = fract(bx / 0.11) * 0.11;
                float item = smoothstep(0.035 - aa, 0.035 + aa, fyb) * (1.0 - smoothstep(0.035 + ih - aa, 0.035 + ih + aa, fyb)) * smoothstep(0.015 - aa, 0.015 + aa, min(fxb, 0.11 - fxb) + 0.008) * step(0.18, hash12(it + 9.0));
                vec3 tradeA = h1 < 0.33 ? vec3(0.3, 0.15, 0.06) : h1 < 0.66 ? vec3(0.5, 0.44, 0.33) : vec3(0.15, 0.23, 0.2);
                vec3 tradeB = h1 < 0.33 ? vec3(0.1, 0.18, 0.09) : h1 < 0.66 ? vec3(0.42, 0.19, 0.13) : vec3(0.5, 0.47, 0.4);
                vec3 goods = mix(tradeA, tradeB, smoothstep(0.35, 0.65, hash12(it + C.gb))) * (0.65 + 0.6 * hash12(it + 3.0));
                vec3 unit = mix(mix(paint * 0.42, mix(tradeA, tradeB, 0.5) * 0.7, 0.55), mix(paint * 0.42, goods, item), keepS);
                // (each board shades what stands under it; the boards and uprights are dark wood)
                unit *= 1.0 - 0.4 * keepS * smoothstep(0.2, 0.4, fyb);
                float wood = max(1.0 - smoothstep(0.035 - aa, 0.035 + aa, fyb), 1.0 - smoothstep(0.03 - aa, 0.03 + aa, abs(fract(bx / 0.92) - 0.5) * 0.92)) * keepS;
                room = mix(paint * (0.6 + 0.3 * smoothstep(0.0, 3.2, hp.y)), mix(unit, vec3(0.13, 0.085, 0.05), wood), inShelf);
              } else room *= 0.8 + 0.2 * step(0.5, hash12(floor(hp.xy * vec2(0.9, 0.7)) + C.rg));     // a door, a picture, a cupboard
            } else if (tY < tX) {
              if (rd.y > 0.0) room = shop ? vec3(0.62) + 5.0 * smoothstep(0.2, 0.08, length((fract(vec2(hp.x / 1.5, hp.z / 1.7)) - 0.5) * vec2(1.5, 1.7))) : vec3(0.8);
              else { room = shop ? vec3(0.34, 0.32, 0.3) * (0.8 + 0.2 * step(0.5, fract(hp.x * 1.6 + 0.5 * floor(hp.z * 1.6)))) : vec3(0.3, 0.22, 0.15); lit = 0.2 + 1.3 * exp(-dot(lampAt, lampAt) / 0.3); }
            } else { room = paint * 0.62; lit = 0.25 + 0.9 * exp(-pow(lampAt.y / (0.2 + 0.42 * (H - hp.y)), 2.0)) * exp(-(H - hp.y) * 0.5); }
            if (shop && osub < 0.5) {
              float tc = rd.z > 0.0 ? 1.1 : 1e6;
              vec3 cpnt = ro + rd * tc;
              // (at night its front is in its own shade, its top under the lamps: a dark shape against the lit wall)
              if (tc < tr && cpnt.y < 1.0 && abs(cpnt.x) > oh.x * 0.36) { room = mix(vec3(0.2, 0.15, 0.1), paint * 0.9, step(0.92, cpnt.y) + 0.4 * step(0.5, hash12(floor(cpnt.xy * vec2(2.0, 3.0)) + C.gb))); tr = tc; lit = 0.16 + 0.9 * step(0.92, cpnt.y); }
            }
            // (a shop keeps its lamps on through the day: half of their pools and scallops show under the street's own light)
            if (shop) room *= mix(mix(1.0, lit, 0.5), lit, uNight);
            float fall = exp(-tr * (shop ? 0.1 : 0.42));
            // what hangs behind the glass, by the bay's own byte: lace across it all, drapes drawn part way in
            // from both sides, a blind part way down, or nothing
            float lace = (!shop && C.g > 200.0) ? 1.0 : 0.0;
            float drape = (!shop && C.g > 90.0 && C.g <= 200.0) ? step(oh.x * (0.25 + 0.6 * h2), abs(g.x)) : 0.0;
            float blind = (!shop && C.g > 40.0 && C.g <= 90.0) ? step(oh.y * (0.9 - 1.3 * h2), g.y) : 0.0;
            // (folds 7 to 14 cm apart and a blind's 5 cm slats: both give way to their mean before they fall under three pixels)
            float foldK = 1.0 - smoothstep(mix(0.02, 0.01, lace), mix(0.05, 0.026, lace), aa);
            float fold = 0.78 + 0.22 * foldK * sin(g.x * mix(46.0, 90.0, lace) + 2.0 * sin(g.y * 3.0));
            vec3 cloth = mix(vec3(0.74, 0.7, 0.62), vec3(0.86, 0.84, 0.8), lace) * fold;
            cloth = mix(cloth, mix(vec3(0.7, 0.66, 0.56), vec3(0.42, 0.46, 0.4), step(0.5, h1)) * (0.95 + 0.05 * (1.0 - smoothstep(0.007, 0.018, aa)) * sign(fract(g.y / 0.05) - 0.5) * clamp(min(abs(fract(g.y / 0.05) - 0.5), 0.5 - abs(fract(g.y / 0.05) - 0.5)) * 0.05 / max(aa, 1e-4), 0.0, 1.0)), blind);
            float hung = clamp(max(max(lace * 0.8, drape), blind), 0.0, 1.0) * (1.0 - smoothstep(0.1, 0.4, aa) * 0.5);
            // by day a room is far darker than the street; a shop has its lights on; at night some rooms are lit
            // which rooms are lit after dark: a share by what the house is, each room keeping its own hours (it
            // changes its mind every two to six minutes, never two together, the lamp coming up over a few seconds)
            float hRoom = hash12(vec2(bay, s) + seedRow * 1.7), perR = 120.0 + 240.0 * hash12(vec2(s, bay) + seedRow * 0.37);
            float turnR = uTime / perR + hRoom * 7.0, litShare = typed ? TD.w : 0.45;
            float litRoom = mix(step(hash12(vec2(hRoom * 91.0, floor(turnR) - 1.0)), litShare), step(hash12(vec2(hRoom * 91.0, floor(turnR))), litShare), smoothstep(0.0, 3.0, fract(turnR) * perR));
            float day = shop ? 0.5 : 0.12;
            // (a hall's or a store's glass is a whole wall of light: a third less, or it burns out white; an office's lamps are fewer too)
            // each room's own lamp: tungsten, an amber shade, a warmer white or a deep amber, and its own level (a third of
            // them one small lamp in a corner). Offices, schools and wards are lit evenly by warm tubes. Nothing here
            // is over a half before the tone curve, which washes any brighter colour out toward white; never a cool lamp.
            float hTint = hash12(vec2(hRoom * 37.0, seedRow + 5.0)), hLvl = hash12(vec2(seedRow + 9.0, hRoom * 61.0));
            vec3 lampCol = hTint < 0.4 ? vec3(1.0, 0.42, 0.1) : hTint < 0.72 ? vec3(1.0, 0.33, 0.05) : hTint < 0.9 ? vec3(1.0, 0.52, 0.2) : vec3(1.0, 0.26, 0.03);
            float lampLvl = hLvl < 0.34 ? 0.3 : hLvl < 0.78 ? 0.6 : 1.0;
            if (typed && !palazzo) { lampCol = mix(vec3(1.0, 0.5, 0.19), vec3(1.0, 0.58, 0.26), step(0.5, hTint)); lampLvl = 0.55 + 0.3 * hLvl; }
            // (a shop's own: most of halogen's warm white, some amber, a few paler)
            if (shop) lampCol = h1 < 0.6 ? vec3(1.0, 0.52, 0.2) : h1 < 0.85 ? vec3(1.0, 0.4, 0.1) : vec3(1.0, 0.62, 0.3);
            // (as night falls each room's lamp comes on at its own moment, uLamps: the app's slower clock of the night)
            float lampOn = shop ? uNight : smoothstep(0.0, 0.07, uLamps - 0.9 * hash12(vec2(hRoom * 13.0, seedRow + 2.0)));
            float lamp = shop ? (osub > 0.5 ? 0.2 : 0.34) : litRoom * lampLvl * (0.3 + 0.07 * h2);
            // (at night a shop is a warm room under its lamps, not a grey sheet, and the depth of the room kept, since
            // its lamps light the back as much as the front; its brightest, the lamps themselves, held under the clip)
            if (shop) { fall = mix(fall, exp(-tr * 0.06), uNight); room = mix(room, room / (1.0 + 0.75 * max(room.r, max(room.g, room.b))), uNight); }
            vec3 inside = room * fall * (day * (1.0 - uNight) * mix(vec3(1.0), lampCol, shop ? 0.4 : 0.0) + lamp * lampOn * 1.6 * lampCol);
            // (lit cloth glows from the room at night)
            // (what the glass mirrors it does not let through: the room fades as the pane is seen more along itself)
            float fres = pow(1.0 - clamp(-Vt.z, 0.0, 1.0), 5.0);
            openEmit = (inside * (1.0 - hung) * (1.0 - 0.9 * fres) + cloth * hung * lamp * lampOn * 1.6 * lampCol) * glass;
            // a pane is a mirror (with metalness 1 its colour is the mirror's strength, and it has no diffuse);
            // cloth behind it takes the sun as cloth does
            openCol = mix(frameCol * ao, mix(vec3(shop ? 0.07 : 0.2), cloth * ao, hung), glass);
            openRough = mix(0.5, mix(mix(0.05, 0.45, smoothstep(0.08, 0.5, aa)), 0.85, hung * 0.9), glass);
            openMetal = glass * (1.0 - hung);
            // old glass is never flat: each pane leans its own way and ripples
            vec2 paneId = vec2(bay * 2.0 + step(0.0, g.x), s * 2.0 + step(yT, g.y)) + seedRow;
            vec2 lean = (vec2(hash12(paneId), hash12(paneId + 5.0)) - 0.5) * (shop ? 0.003 : 0.012) + (shop ? 0.0003 : 0.0015) * vec2(sin(R.y * 7.0 + paneId.x), cos(R.x * 6.0 + paneId.y));
            openN = normalize(vec3(lean * glass * (1.0 - hung) * (1.0 - smoothstep(0.05, 0.25, aa)), 1.0));
            openEnv = 1.0;
            // the street in the glass. The probe was taken beside the car, not at this pane: the mirror ray is
            // followed to the fronts across the street (the street is twice as wide as the car is far from this
            // wall) or to the roadway, and the probe is read toward that point from where it stood. Above the
            // roofs opposite it is the sky, which has no place
            {
              vec3 nG = normalize(Tw * openN.x + Bw * openN.y + Nw * openN.z);
              vec3 Rw = reflect(Vw, nG);
              float across = clamp(2.0 * dot(uFocus - vWorld, Nw), 9.0, 44.0);
              float tH = min(across / max(dot(Rw, Nw), 0.02), Rw.y < -1e-3 ? (vWorld.y - fieldH(vWorld.xz)) / -Rw.y : 1e6);
              vec3 hit = vWorld + Rw * tH;
              vec3 seen = normalize(hit - vec3(uFocus.x, uFocus.y + 0.1, uFocus.z));
              // (far from the car the probe says nothing about this street: there the ray's own direction again)
              gMirror = normalize(mix(seen, Rw, max(smoothstep(14.0, 24.0, hit.y - uFocus.y + 1.5), smoothstep(70.0, 130.0, distance(vWorld.xz, uFocus.xz)))));
            }
            // a grille over a ground-floor window
            if (okind > 4.5) {
              float keep = 1.0 - smoothstep(0.02, 0.07, aa);
              float bar = max(1.0 - smoothstep(0.012, 0.012 + aa, abs(fract(P.x / 0.13) - 0.5) * 0.13), 1.0 - smoothstep(0.012, 0.012 + aa, abs(fract(P.y / 0.45) - 0.5) * 0.45)) * keep;
              openCol = mix(openCol, vec3(0.03), bar); openEmit *= 1.0 - bar; openRough = mix(openRough, 0.5, bar); openMetal *= 1.0 - bar;
            }
          }
        }
        // the sun reaches a point inside the opening only where its ray clears the opening's edge
        vec2 E = R + sunSlope * d0;
        openSun = sunUp * inRect(E, oc, oh, aa + 0.02 * d0);
      }
#endif
    } else {
#ifndef FACADE_NO_BARE
      // plain walls and stone trim: the same render, the cornice with its mouldings
      ${LOOK.blind ? `// (the look work) walls without openings: a party wall (its bays negative: length and the neighbour's height
      // packed), or a plain wall of brick, stone or render (what it is built of rides above the building's row)
      if ((kind < 2.5 && vFac2.w < -0.5) || (kind > 29.5 && vFacade.z > 0.5 && abs(Nw.y) < 0.5)) {
        float pk = floor(-vFac2.w + 0.5);
        float bareMat = kind < 2.5 ? 0.0 : floor((vFac2.x + 0.5) / 64.0);
        float bareLen = kind < 2.5 ? mod(pk, 2048.0) / 8.0 : vFac2.w;
        float bareFrom = kind < 2.5 ? floor(pk / 2048.0) / 4.0 : 0.0;
        // (a church's walls, 6 brick and 7 stone: the bare wall of that brick or stone, then its windows, portal and rose)
        bool church = bareMat > 5.5;
        if (church) bareMat -= 5.0;
        ${BARE_WALL}
        if (church && vFac2.z > 50000.0) {${CHURCH_WALL}
        }
      } else if (kind > 2.5 && kind < 3.5 && abs(Nw.y) < 0.5 && vFac2.y < -2.5) {
        ${BRICK_HALL_WALL}
      } else if (kind > 2.5 && kind < 3.5 && abs(Nw.y) < 0.5 && vFac2.y < -1.5) {
        ${GRAND_HALL_WALL}
      } else if (kind > 2.5 && kind < 3.5 && abs(Nw.y) < 0.5 && vFac2.y < -0.5) {
        ${STATION_WALL}
      } else if (kind > 2.5 && kind < 3.5 && abs(Nw.y) < 0.5) {
        ${TOWER_WALL}
      } else` : ''}
      if (kind > 29.5 && vFacade.z < 0.5 && vFacade.y > 0.0 && abs(Nw.y) < 0.5) {
        float yy = vFacade.y;
        float line = (1.0 - smoothstep(0.0, 0.02 + aaY, abs(yy - 0.17))) + (1.0 - smoothstep(0.0, 0.02 + aaY, abs(yy - 0.4)));
        wallCol *= 1.0 - 0.4 * clamp(line, 0.0, 1.0) * (1.0 - smoothstep(0.03, 0.1, aaY));
        wallCol *= 0.9 + 0.1 * smoothstep(0.17, 0.4, yy);
        // soot and runs on the cornice's own face
        wallCol = mix(wallCol, wallCol * 0.6 + dirt * 0.08, 0.35 * blot);
      } else if (abs(Nw.y) < 0.5) {
        wallCol = mix(wallCol, wallCol * 0.74 + dirt * 0.05, blot * (0.25 + 0.6 * age));
        float damp = footM.b * (1.0 - smoothstep(1.0, 2.4, foot));
        wallCol = mix(wallCol, wallCol * 0.52 + dirt * 0.1, clamp(damp * (0.5 + 0.5 * age) + 0.2 * (1.0 - smoothstep(0.0, 1.1, foot)), 0.0, 1.0));
      }
#endif
    }
    // (a plain wall's second number, where it has one: the light a passage through the house leaves it, src/city/passages.ts)
    if (kind > 29.5 && vFac2.y > 0.0) wallCol *= vFac2.y;
    diffuseColor.rgb = mix(wallCol * wallAo, openCol, cov);
    gTn = normalize(mix(wallN, openN, cov));
    gRough = mix(wallRough, openRough, cov);
    gMetal = openMetal * cov;
    gSun = mix(wallSun, openSun, cov);
    gEnv = mix(1.0, openEnv, cov);
    gEmit = openEmit * cov;
    // light thrown back by the sunlit side of the street, onto walls that face away from the sun
    vec2 sh = normalize(uSunDir.xz + 1e-4);
    gEmit += diffuseColor.rgb * vec3(1.0, 0.86, 0.68) * 0.15 * max(0.0, -dot(Nw.xz, sh)) * (1.0 - uNight) * (1.0 - cov);
  } else if (kind < 29.5) {
#ifndef FACADE_NO_ROOFS
    // ---------------- roofs
    gRoof = kind < 23.5 ? 1.0 : 0.0;
    vec2 c = vFacade.xy;
    float bseed = fract(vFacade.z * 7.31 + kind * 0.13);
    // (value noise read finer than about two pixels only beats against them: each scale gives way to its mean
    // before it gets there)
    float fwM = max(fwidth(vWorld.x), fwidth(vWorld.z));
    float k09 = 1.0 - smoothstep(0.25, 0.5, fwM * 0.9), k19 = 1.0 - smoothstep(0.25, 0.5, fwM * 1.9), k05 = 1.0 - smoothstep(0.25, 0.5, fwM * 0.5);
    float weather = 0.84 + 0.22 * rnoise(vWorld.xz * 0.11 + bseed * 37.0) + 0.08 * k09 * (rnoise(vWorld.xz * 0.9) - 0.5);
    if (kind < 21.5) {
      // coppi from the packed array at their true size, laid along the eave. A roof is one of two makes (the
      // photographed new tile or the old, lichened one), keeps its own clay, and has been patched, sooted and
      // grown over in its own places; far away the tiles' relief gives way before it can glitter
      vec2 ruv = kind < 20.5 ? c : vWorld.xz;
      float old = step(0.45, fract(bseed * 5.3));
      float rm = mix(2.5, 1.4, old);   // (the old tile's picture holds about seven tiles across, not the four metres its source states)
      vec2 tuv = ruv / rm + bseed * 3.0;
      float lay = 9.0 + old;
      // (a tile is a fifth of a metre across: its rows beat against the pixels as a weave once two of them share
      // one. Before that the picture is read two levels coarser, which keeps its tone and its drifts and lets
      // the rows go)
      float fwT = max(fwidth(ruv.x), fwidth(ruv.y));
      float far = smoothstep(0.03, 0.075, fwT * 1.4 / rm);
      // (seen along the roof the filter stretches and keeps the rows sharp across the short way: they beat as
      // soft bands. So the coarser read is taken round, as wide every way as the pixel is long on the roof)
      vec2 tgx = dFdx(tuv), tgy = dFdy(tuv);
      float wide = max(length(tgx), length(tgy)) * 5.66;
      tgx = mix(tgx, vec2(wide, 0.0), far); tgy = mix(tgy, vec2(0.0, wide), far);
      LookSample t = lookUnpack(textureGrad(uBuildC, vec3(tuv, lay), tgx, tgy), textureGrad(uBuildN, vec3(tuv, lay), tgx, tgy));
      // (the photograph is lit unevenly across itself, so laid edge to edge its copies made a grid of squares a
      // shade apart every 1.4 or 2.5 m, and seen along a roof the grid beat as bands. Near, the tiles are taken
      // against the picture's own mean over a quarter of it (the 4 x 4 level of 1024); where the rows have gone to
      // their mean the picture has nothing left to give but that grid, and gives way: what varies at the scale of a
      // roof is the world's noise below)
      vec3 local = textureLod(uBuildC, vec3(tuv, lay), 8.0).rgb;
      vec3 rel = mix(clamp(t.color / max(local, vec3(0.004)), 0.35, 2.0), vec3(1.0), far);
      float nearT = 1.0 - smoothstep(0.02, 0.09, fwT);
      vec3 clay = diffuseColor.rgb * (0.78 + 0.34 * fract(bseed * 11.7));
      clay = mix(clay, vec3(lumw(clay)) * vec3(1.12, 0.97, 0.84), 0.3 + 0.25 * old);        // sun-bleached, dusty
      ${LOOK.roofs ? `// (the look work, ?lw=roofs) no two roofs of one clay: from above the city read as one orange. All stay
      // warm: two in five are a deeper burnt umber, one in five darker still, a few keep a fresh red-orange
      float famR = fract(bseed * 23.7), darkR = fract(bseed * 41.3);
      clay = mix(clay, vec3(lumw(clay)) * vec3(1.22, 0.8, 0.52), smoothstep(0.3, 0.95, famR) * 0.45);
      clay *= mix(1.0, 0.74, smoothstep(0.6, 1.0, darkR));
      clay = mix(clay, clay * vec3(1.14, 0.94, 0.8), step(famR, 0.15) * 0.7);` : ''}
      clay *= mix(vec3(lumw(rel)), rel, 0.35) * mix(1.0, t.aux, 0.6);
      ${LOOK.roofs ? `// what a tiled slope keeps once its rows have gone to their mean: runs of tiles of another firing or another
      // year, under a metre wide and many metres up the slope, and broader bands along it. Without them a roof seen
      // from a hundred metres and more was one flat colour. They give way in their turn before they can beat
      if (kind < 20.5) {
        float fwS = max(fwidth(c.x), fwidth(c.y));
        float runS = rnoise(vec2(c.x * 1.3, c.y * 0.09) + bseed * 53.0) - 0.5, bandS = rnoise(vec2(c.x * 0.33, c.y * 0.55) + bseed * 17.0) - 0.5;
        clay *= 1.0 + 0.24 * runS * (1.0 - smoothstep(0.3, 0.8, fwS)) + 0.14 * bandS * (1.0 - smoothstep(0.8, 2.0, fwS));
      }` : ''}
      // relaid patches in a fresher clay; soot and lichen in drifts, heavier toward the eave where water stands
      float relaid = smoothstep(0.62, 0.7, rnoise(vWorld.xz * 0.16 + bseed * 11.0));
      clay = mix(clay, clay * vec3(1.16, 1.03, 0.9), relaid * 0.6);
      float drift = smoothstep(0.35, 0.8, mix(0.5, rnoise(vWorld.xz * vec2(0.5, 0.21) + bseed * 37.0), k05) * 0.7 + 0.3 * mix(0.5, rnoise(vWorld.xz * 1.9), k19));
      float eave = kind < 20.5 ? 1.0 - smoothstep(0.0, 2.2, c.y) : 0.0;
      clay = mix(clay, clay * 0.5 + vec3(0.02, 0.022, 0.016), clamp(drift * (0.3 + 0.45 * fract(bseed * 3.1)) + eave * 0.3, 0.0, 0.8));
      diffuseColor.rgb = clay * weather;
      gTn = normalize(vec3(t.normal.xy * 1.2 * nearT, 1.0));
      gRough = clamp(t.rough + 0.1 * (1.0 - nearT), 0.65, 1.0);
      ${LOOK.rooflights ? `// roof lights in the slopes of the attics that are lived in (two roofs in five): a pane of 0.8 by 1.2 m in a
      // lead frame, one to a few along the slope, between the rafters. They mirror the sky
      if (kind < 20.5 && fract(bseed * 17.3) > 0.6) {
        vec2 cellL = vec2(3.9, 3.2), gL = c / cellL, idL = floor(gL), fL = (fract(gL) - 0.5) * cellL;
        if (c.y > 1.3 && hash12(idL + bseed * 91.0) > 0.8) {
          float aaL = max(fwidth(c.x), fwidth(c.y)), farL = 1.0 - smoothstep(0.5, 1.1, aaL);
          float frameL = inRect(fL, vec2(0.0), vec2(0.47, 0.68), aaL) * farL, paneL = inRect(fL, vec2(0.0), vec2(0.39, 0.6), aaL) * farL;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.14), frameL);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.024, 0.032), paneL);
          gRough = mix(gRough, 0.06, paneL);
          gTn = normalize(mix(gTn, vec3(0.0, 0.0, 1.0), frameL));
        }
      }` : ''}
    } else if (kind < 22.5) {
      // a terrace: warm gravel, or (a red tint, src/city/buildingsNext.ts COTTO_ROOFS) square cotto paving, 30 cm
      // tiles each of its own firing with pale joints, set to the house's own turn
      if (vFacade.z < -0.5) {
        // a stadium's tiers (src/city/buildingsNext.ts, a stand's top): c.y metres back from the field. Steps 0.8 m
        // deep, each tread pale stone worn darker where feet go, the riser below its edge in shade, a joint between
        // slabs every 1.2 m along. Further off a line of shade every third step, then their mean; the tiers lighter
        // toward the back, where they stand higher in the sun
        float fwT = fwidth(c.y), keepT = 1.0 - smoothstep(0.12, 0.35, fwT), keep3 = 1.0 - smoothstep(0.5, 1.4, fwT);
        float u = fract(c.y / 0.8);
        float riser = 1.0 - smoothstep(0.26 - fwT, 0.3 + fwT, u);
        float lip = (1.0 - smoothstep(0.0, 0.05 + fwT, abs(u - 0.3))) * keepT;
        float slab = 1.0 - smoothstep(0.0, 0.02 + fwM, abs(fract((vWorld.x + vWorld.z) / 1.2) - 0.5) * 1.2);
        float u3 = fract(c.y / 2.4), line3 = 1.0 - smoothstep(0.0, 0.25 + fwT, min(u3, 1.0 - u3) * 2.4);
        float worn = 0.92 + 0.12 * rnoise(vWorld.xz * 0.7 + bseed * 13.0);
        float stepT = mix(1.04, 0.52, riser) * (1.0 + 0.12 * lip) * (1.0 - 0.18 * slab);
        float midT = 0.88 * (1.0 - 0.3 * line3 * keep3);
        diffuseColor.rgb *= weather * worn * mix(midT, stepT, keepT) * (0.9 + 0.14 * smoothstep(0.0, 9.0, c.y));
        gRough = 0.85;
      } else if (diffuseColor.r > diffuseColor.g * 2.15) {
        float turn = bseed * 1.5708;
        vec2 ct = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * vWorld.xz / 0.3;
        float fwC = max(fwidth(ct.x), fwidth(ct.y)), keepC = 1.0 - smoothstep(0.25, 0.6, fwC);
        vec2 jt = abs(fract(ct) - 0.5);
        float joint = (1.0 - smoothstep(0.45 - fwC, 0.47, max(jt.x, jt.y))) ;
        float fired = hash12(floor(ct) + bseed * 91.0);
        diffuseColor.rgb *= weather * mix(1.0, (0.86 + 0.26 * fired) * mix(0.62, 1.0, joint), keepC) * mix(0.95, 1.0, keepC);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.8, 0.84, 0.8), 0.5 * smoothstep(0.55, 0.8, rnoise(vWorld.xz * 0.35 + bseed * 11.0)));
        gRough = 0.8;
      } else
      diffuseColor.rgb *= weather * (0.95 + 0.08 * (1.0 - smoothstep(0.25, 0.5, fwM * 2.7)) * (rnoise(vWorld.xz * 2.7) - 0.5));
    } else if (kind < 23.5) {
      float seam = fract(vWorld.x / 0.6);
      float fw2 = fwidth(vWorld.x / 0.6);
      diffuseColor.rgb *= weather * (1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.08 + fw2, seam)) * (1.0 - smoothstep(0.2, 0.5, fw2)));
      gRough = 0.5; gMetal = 0.5;
    } else if (kind > 25.5) {
      // a glazed roof on posts (src/city/canopies.ts, Cadorna's canopy over its square): c.x metres along its frame,
      // c.y across it. Panes 1.25 m along and 1.6 m up the slope between steel bars in the frame's colour; from above
      // the glass gives back the sky, from below the sky shows through it, and at night the lamps under it light it
      float fwG = max(fwidth(c.x), fwidth(c.y));
      float keepG2 = 1.0 - smoothstep(0.12, 0.5, fwG);
      float barG = max(1.0 - smoothstep(0.04, 0.04 + fwG, abs(fract(c.x / 1.25 + 0.5) - 0.5) * 1.25), 1.0 - smoothstep(0.04, 0.04 + fwG, abs(fract(c.y / 1.6 + 0.5) - 0.5) * 1.6)) * keepG2;
      bool belowG = Nw.y < 0.0;
      vec3 glassG = belowG ? vec3(0.6, 0.67, 0.69) : vec3(0.13, 0.17, 0.18) * weather;
      diffuseColor.rgb = mix(glassG, diffuseColor.rgb * 0.55, mix(0.35, barG, keepG2));
      gRough = mix(0.08, 0.5, barG); gMetal = mix(belowG ? 0.0 : 0.35, 0.5, barG);
      gEmit += (belowG ? vec3(0.5, 0.56, 0.6) * 0.35 * (1.0 - uNight) + vec3(1.0, 0.85, 0.62) * 0.12 * uNight : vec3(1.0, 0.82, 0.58) * 0.05 * uNight) * (1.0 - barG);
    } else if (kind > 24.5) {
      // the underside of a roof on posts (src/city/canopies.ts): c.x metres along its frame, c.y across it, vFacade.z
      // its width. A painted soffit; rows of lamps along it 1.6 m in from its long edges (one down the middle of a
      // narrow one), each 1.2 m long every 2.4 m, lit at night and throwing their light over the soffit round them
      float wS = max(vFacade.z, 1.0);
      float fwS = max(fwidth(c.x), fwidth(c.y));
      float dS = wS < 4.5 ? abs(c.y - wS * 0.5) : min(abs(c.y - 1.6), abs(c.y - (wS - 1.6)));
      float lampS = (1.0 - smoothstep(0.1, 0.1 + fwS, dS)) * (1.0 - smoothstep(0.6, 0.6 + fwS, abs(fract(c.x / 2.4) - 0.5) * 2.4));
      float poolS = exp(-dS * dS * 0.35);
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.9 + 0.1 * weather), vec3(0.84, 0.83, 0.8), lampS);
      gRough = mix(0.85, 0.3, lampS);
      gEmit += vec3(1.0, 0.66, 0.34) * (1.1 * lampS + 0.1 * poolS) * uNight + diffuseColor.rgb * vec3(1.0, 0.72, 0.42) * 0.1 * poolS * uNight;
    } else {
      // a train shed's vault (src/city/buildingsNext.ts): c.x metres along it, c.y along its arc from the springing,
      // vFacade.z the whole arc. Iron ribs every 14.4 m, purlins every 2.6 m of arc, glass over the middle half of the
      // arc in panes 1.2 m wide, zinc either side; the glass lit from under at night. A rib widens to a pixel from
      // afar instead of going; the finer iron gives way to its mean
      float fwV = max(fwidth(c.x), fwidth(c.y));
      float keepV = 1.0 - smoothstep(0.15, 0.6, fwV);
      float rib = 1.0 - smoothstep(0.3, 0.3 + fwV, abs(fract(c.x / 14.4 + 0.5) - 0.5) * 14.4);
      float pur = (1.0 - smoothstep(0.05, 0.05 + fwV, abs(fract(c.y / 2.6 + 0.5) - 0.5) * 2.6)) * keepV;
      float bar = (1.0 - smoothstep(0.03, 0.03 + fwV, abs(fract(c.x / 1.2 + 0.5) - 0.5) * 1.2)) * keepV;
      float ac = c.y / max(vFacade.z, 1.0);
      float glassV = smoothstep(0.24, 0.26, ac) * (1.0 - smoothstep(0.74, 0.76, ac));
      float ironV = max(rib, max(pur, bar * glassV));
      vec3 zincV = vec3(0.17, 0.175, 0.18) * weather;
      diffuseColor.rgb = mix(mix(zincV, vec3(0.05, 0.055, 0.06), glassV), vec3(0.035, 0.034, 0.033), ironV);
      float paneV = glassV * (1.0 - ironV);
      gRough = mix(0.5, 0.08, paneV); gMetal = mix(0.4, 0.0, paneV);
      // (at night the glass is lit from the platforms under it: a dim warm glow through sooted panes, brighter over
      // the rows of lamps along the tracks and in pools along them. Lit evenly at 0.08 it was the brightest thing in
      // the frame and read as a pale roof, whatever the moon, the sky or the lamps did)
      float underV = 0.45 + 0.55 * smoothstep(0.3, 0.9, 0.5 + 0.5 * cos(6.2831853 * c.x / 9.6)) * smoothstep(0.2, 0.8, 0.5 + 0.5 * cos(6.2831853 * c.y / 7.8));
      float sootV = 0.55 + 0.45 * rnoise(vec2(c.x / 5.0, c.y / 2.2) + bseed * 17.0);
      gEmit += vec3(1.0, 0.62, 0.3) * 0.07 * underV * sootV * paneV * uNight;
    }
#endif
  }`;
