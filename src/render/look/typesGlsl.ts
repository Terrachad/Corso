import { TYPE_RULES } from '../../city/facadeRules';
import { FACADE_LAYERS } from './facadeLayers';

/**
 * The typed fronts (src/city/facadeTypes.ts): what the wall shader of wallsGlsl.ts needs to draw an office, a bank,
 * a school, a store, a hotel or a workshop as what it is, in the same fragment as a house's front (no draw call, no
 * material of its own: the type rides in the wall's attribute above the table's row and the wall's salt).
 *
 * The numbers are written out from TYPE_RULES, the table the geometry worker reads, so a bay holds the same thing
 * here and there; TYPED_OPENING is the copy of `typedOpening` in src/city/facadeRules.ts and must be kept in step
 * with it. Whatever is drawn finer than about two pixels gives way to its mean first (aa: metres under a pixel).
 */
const R = TYPE_RULES;
const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const rows = (pick: (r: NonNullable<(typeof R)[number]>) => number[]) =>
  `vec4[${R.length}](${R.map((r) => `vec4(${(r ? pick(r) : [0, 0, 0, 0]).map(f).join(', ')})`).join(', ')})`;

const FL = FACADE_LAYERS;
/** the layers of the typed fronts' array (public/textures/v2/facades, tools/look/build-textures.mjs facade) */
const LAYER = Object.fromEntries(FL.map((l, i) => [l.name, i.toFixed(1)])) as Record<'travertine' | 'limestone_slabs' | 'ashlar' | 'tiles' | 'brick' | 'panels', string>;

export const TYPES_PARS = /* glsl */ `
  uniform float uTime;
  // the stone, brick and cladding of the typed fronts: each layer's mean colour (linear) and metres a repeat
  uniform sampler2DArray uFacC;
  uniform sampler2DArray uFacN;
  const vec3 FMEAN[${FL.length}] = vec3[${FL.length}](${FL.map((l) => `vec3(${l.mean.join(', ')})`).join(', ')});
  const float FREP[${FL.length}] = float[${FL.length}](${FL.map((l) => f(l.metres)).join(', ')});
  LookSample fRead(vec2 uv, float layer, vec2 dx, vec2 dy) {
    return lookUnpack(textureGrad(uFacC, vec3(uv, layer), dx, dy), textureGrad(uFacN, vec3(uv, layer), dx, dy));
  }
  // per type (src/city/facadeRules.ts, TYPE_RULES): A pier, widest half window, sill, the head's gap; B the highest
  // head, the reveal, the balcony and the closed bytes; C the open byte, the ground floor, round heads, the glazing;
  // D the base, the wall's body, what shuts a window, the share lit at night; E a palazzo's trim, 1 where the type
  // has rules at all
  const vec4 TY_A[${R.length}] = ${rows((r) => [r.pier, r.hwMax, r.y0, r.headGap])};
  const vec4 TY_B[${R.length}] = ${rows((r) => [r.y1Max, r.dep, r.balcony, r.closed])};
  const vec4 TY_C[${R.length}] = ${rows((r) => [r.open, r.ground, r.arch, r.mull])};
  const vec4 TY_D[${R.length}] = ${rows((r) => [r.base, r.body, r.shut, r.lit])};
  const vec4 TY_E[${R.length}] = ${rows((r) => [r.classic ? 1 : 0, 1, 0, 0])};
  // the glass of a typed window: 1 on a pane, 0 on its frame and bars. A grid of panes about 0.85 m wide and 1.05 m
  // high (mull 1), uprights alone a ribbon's half bay apart (2), or one pane (3)
  float paneGrid(vec2 g, vec2 oh, float fr, float aa, float mull) {
    float m = inRect(g, vec2(0.0), oh - fr, aa);
    if (mull > 2.5) return m;
    float nx = max(1.0, floor(2.0 * oh.x / (mull > 1.5 ? 1.6 : 0.85) + 0.5)), wx = 2.0 * oh.x / nx;
    float bx = abs(fract((g.x + oh.x) / wx + 0.5) - 0.5) * wx;
    float bars = 1.0 - smoothstep(0.022, 0.022 + aa, bx);
    if (mull < 1.5) {
      float ny = max(1.0, floor(2.0 * oh.y / 1.05 + 0.5)), wy = 2.0 * oh.y / ny;
      bars = max(bars, 1.0 - smoothstep(0.02, 0.02 + aa, abs(fract((g.y + oh.y) / wy + 0.5) - 0.5) * wy));
    }
    // (bars thinner than a pixel leave the pane a shade darker, not a flicker)
    return m * (1.0 - bars * (1.0 - smoothstep(0.03, 0.09, aa)));
  }
`;

/** reads the wall's own numbers: declared where the wall shader has `fx0` (the attribute's whole number) */
export const TYPED_HEAD = /* glsl */ `
      float ftype = mod(floor(fx0 / 4096.0), 16.0), shopC = floor(fx0 / 65536.0);
      float shopLim = shopC < 0.5 ? 190.0 : 36.0 + floor((shopC - 1.0) * 214.0 / 15.0 + 0.5);
      int ti = int(ftype);
      vec4 TA = TY_A[ti], TB = TY_B[ti], TC = TY_C[ti], TD = TY_D[ti], TE = TY_E[ti];
      bool typed = TE.y > 0.5;
      float osub = 0.0;`;

/** what a typed front's bay holds: writes okind, hw, y0, y1, dep, closed, osub (inside `if (bayW >= 2.0)`) */
export const TYPED_OPENING = /* glsl */ `
        if (s < 0.5) {
          if (H >= 2.6) {
            float gm = TC.y;
            bool isShop = K.b < shopLim && H >= 3.0;
            if (gm > 0.5 && gm < 1.5) { okind = 3.0; hw = bayW * 0.5 - 0.22; y0 = K.b < 30.0 ? 0.03 : 0.1; y1 = H - 0.75; dep = 0.32; osub = K.b < 30.0 ? 2.0 : 1.0; }
            else if (gm > 2.5 && gm < 3.5) {
              if (K.b < 100.0) { okind = 3.0; hw = bayW * 0.5 - 0.25; y0 = 0.03; y1 = min(H - 0.5, 3.6); dep = 0.2; closed = 1.0; osub = 3.0; }
              else if (K.b < 130.0) { okind = 4.0; hw = min(1.05, bayW * 0.5 - 0.4); y0 = 0.03; y1 = min(H - 0.55, 3.3); dep = 0.45; }
              else { okind = 5.0; hw = 0.7; y0 = 1.9; y1 = min(H - 0.5, 2.7); dep = 0.15; }
            } else if (gm > 3.5 && K.b < 30.0) { okind = 3.0; hw = min(1.25, bayW * 0.5 - 0.4); y0 = 0.03; y1 = min(H - 0.6, 3.2); dep = 0.32; osub = 2.0; }
            else if (gm > 1.5 && gm < 2.5 && K.b < 30.0) { okind = 4.0; hw = min(1.3, bayW * 0.5 - 0.4); y0 = 0.03; y1 = min(H - 0.5, 3.8); dep = 0.5; }
            else if (gm < 0.5 && K.b < 36.0) { okind = 4.0; hw = min(1.05, bayW * 0.5 - 0.4); y0 = 0.03; y1 = min(H - 0.55, 3.3); dep = 0.45; }
            else if (isShop) { okind = 3.0; hw = bayW * 0.5 - 0.4; y0 = 0.14; y1 = H - 0.95; dep = 0.32; closed = step(C.r, 55.5); }
            else if (gm > 3.5) { okind = 3.0; hw = bayW * 0.5 - 0.22; y0 = 0.1; y1 = H - 0.75; dep = 0.32; osub = 1.0; }
            else if (gm > 1.5) { okind = 5.0; hw = 0.55; y0 = 1.3; y1 = min(H - 0.6, 3.1); dep = 0.3; }
            else { okind = 5.0; hw = 0.5; y0 = 1.25; y1 = min(H - 0.6, 2.85); dep = 0.22; }
          }
        } else if (K.r < TC.x) {
          float bal = step(K.g, (s < 1.5 ? TB.z : floor(TB.z * 0.5)) - 0.5);
          okind = 1.0 + bal; hw = min(bayW * 0.5 - TA.x, TA.y); y0 = mix(TA.z, 0.1, bal); y1 = min(H - TA.w, TB.x); dep = TB.y; closed = step(C.r, TB.w - 0.5);
        }`;

/**
 * The body of a typed wall, over the render the wall shader has laid (reads um, vm, wuv, gdx, gdy, y, fy, fu, H, s,
 * bay, bayW, aa, aaW, tint, grain, house, age, seedRow, blot, pale, dirt, baseM; writes wallCol, wallN, wallRough,
 * wallAo). Each from its photographed layer, bound to the wall's own colour as the renders are:
 *  1 stone cladding: travertine cut across its bed in slabs 1.2 m by 0.6 m breaking joint (every slab from another
 *    part of the block, hairline joints), or limestone slabs as photographed; a bank's wall over its rustication is
 *    ashlar; a red wall is clinker tile;
 *  2 a workshop's wall: old brick where it is red, ribbed concrete panels elsewhere;
 *  3 panels: one to a half bay and a storey, a shade apart, a fine joint between them and a slab's edge at each floor.
 * A red wall of render (body 0) is brick too: red fronts in Milan are.
 */
export const TYPED_BODY = /* glsl */ `
      // (a red wall: brick red, not an ochre or an orange render. The colour is linear here, so the test is far apart
      // from the palette's warmest plaster: green under 0.36 of red and blue under 0.18 of it)
      bool redWall = tint.r < 0.5 && tint.g < tint.r * 0.36 && tint.b < tint.r * 0.18;
      if (typed && TD.y > 2.5) {
        float halfBay = bayW * 0.5;
        vec2 idP = vec2(floor(fu / halfBay) + bay * 2.0, s);
        float jP = min((0.5 - abs(fract(fu / halfBay) - 0.5)) * halfBay, min(fy, H - fy));
        float jointP = (1.0 - clamp((jP - 0.008) / max(aa, 1e-4) + 0.5, 0.0, 1.0)) * (1.0 - smoothstep(0.02, 0.07, aa));
        vec3 panel = tint * (0.94 + 0.12 * hash12(idP + seedRow)) * (0.97 + 0.06 * grain);
        panel = mix(panel, panel * 0.84 + dirt * 0.03, blot * (0.1 + 0.25 * age));
        wallCol = mix(panel, panel * 0.42, jointP);
        wallN = vec3(0.0, 0.0, 1.0); wallRough = 0.42;
      } else if ((typed && TD.y > 0.5) || redWall) {
        float bodyM = typed ? TD.y : 0.0;
        float lay = bodyM > 1.5 ? (redWall ? ${LAYER.brick} : ${LAYER.panels}) : bodyM < 0.5 ? ${LAYER.brick} : redWall ? ${LAYER.tiles}
          : baseM > 0.5 && baseM < 1.5 ? ${LAYER.ashlar} : fract(house * 23.0) < 0.55 ? ${LAYER.travertine} : ${LAYER.limestone_slabs};
        int fl = int(lay);
        // (the ashlar's picture is twice as wide as high)
        vec2 fsc = vec2(1.0 / FREP[fl], (lay == ${LAYER.ashlar} ? 2.0 : 1.0) / FREP[fl]);
        vec2 fuv = wuv * fsc + house * 7.0;
        float jointS = 0.0;
        if (lay == ${LAYER.travertine}) {
          float rowS = floor(vm / 0.6), xsS = um + mod(rowS, 2.0) * 0.6 + house * 3.0;
          vec2 idS = vec2(floor(xsS / 1.2), rowS);
          float jS = min((0.5 - abs(fract(vm / 0.6) - 0.5)) * 0.6, (0.5 - abs(fract(xsS / 1.2) - 0.5)) * 1.2);
          jointS = (1.0 - clamp((jS - 0.004) / max(aaW, 1e-4) + 0.5, 0.0, 1.0)) * (1.0 - smoothstep(0.012, 0.04, aaW));
          fuv += vec2(hash12(idS + seedRow), hash12(idS + 7.0)) * 3.0;
        }
        LookSample fp = fRead(fuv, lay, gdx * fsc, gdy * fsc);
        vec3 frel = clamp(fp.color / FMEAN[fl], 0.4, 1.9);
        // (brick and tile keep their own play of colour, stone takes the wall's and keeps its figure)
        float own = lay >= ${LAYER.tiles} && lay <= ${LAYER.brick} ? 0.85 : lay == ${LAYER.ashlar} ? 0.35 : 0.6;
        wallCol = tint * mix(vec3(lumw(frel)), frel, own);
        wallCol = mix(wallCol, wallCol * 0.84 + dirt * 0.03, blot * (0.1 + 0.3 * age) * pale);
        wallCol = mix(wallCol, wallCol * 0.5, jointS * 0.8);
        wallN = vec3(fp.normal.xy * 0.9, 1.0);
        wallRough = clamp(fp.rough, 0.35, 1.0);
        wallAo = mix(1.0, fp.aux, 0.7);
      }`;

/**
 * A typed base of polished stone slabs (TD.x = 2): slabs 0.9 m wide to the height of the ground floor, a darker
 * stone than the wall's, fine joints; reads as the body does, writes wallCol, wallRough.
 */
export const TYPED_BASE = /* glsl */ `
          float xsB = um + house * 5.0, rowB = floor(y / 1.1);
          float jB = min((0.5 - abs(fract(xsB / 0.9 + mod(rowB, 2.0) * 0.5) - 0.5)) * 0.9, (0.5 - abs(fract(y / 1.1) - 0.5)) * 1.1);
          float jointB = (1.0 - clamp((jB - 0.004) / max(aaW, 1e-4) + 0.5, 0.0, 1.0)) * (1.0 - smoothstep(0.012, 0.04, aaW));
          vec3 baseStone = mix(tint * 0.62, vec3(0.3, 0.26, 0.22), 0.45) * (0.92 + 0.16 * hash12(vec2(floor(xsB / 0.9 + mod(rowB, 2.0) * 0.5), rowB) + seedRow)) * (0.9 + 0.2 * rnoise(vec2(um, y) * 5.0 + house));
          wallCol = mix(baseStone, baseStone * 0.5, jointB * 0.8);
          wallN = vec3(0.0, 0.0, 1.0); wallRough = 0.3;`;

/**
 * A church's walls (a bare wall of brick or stone, bareGlsl.ts, whose third number says it is a church's: the wall's
 * start along the outline over 100000, over 200000 on its front). Along every wall of 5 m and more, round-headed
 * windows high up, about 5 m apart, each in a stone surround with its glass set 0.35 m back, leaded, dim colour in
 * it, lit faintly from inside at night. On the front a portal (doors of dark wood under a stone tympanum, in a
 * surround) and over it a rose: a stone ring, twelve spokes and a hub. No shutters, no storeys.
 * Reads the bare wall's values (bareLen, um, aaW, dxy, sunSlope, sunUp, stone, tint, dirt); writes wallCol and the
 * opening's values.
 */
export const CHURCH_WALL = /* glsl */ `
        bool cFront = vFac2.z > 150000.0;
        float cLen = bareLen, cTop = vFacade.z, cy = vFacade.y;
        float cu = abs(vFacade.x - (vFac2.z - (cFront ? 200000.0 : 100000.0)));
        vec3 cStone = mix(stone, tint, 0.2) * 1.08;
        float keepC = 1.0 - smoothstep(0.1, 0.4, aaW);
        vec2 dvC = dxy * (1.0 - smoothstep(0.12, 0.4, aaW));
        if (cTop >= 7.5 && cLen >= 5.0) {
          // ---- the windows (on the front only either side of the portal, where the wall is wide)
          float nW = max(1.0, floor(cLen / 5.2 + 0.5)), spW = cLen / nW;
          vec2 Pw = vec2((fract(cu / spW) - 0.5) * spW, cy);
          float wy0 = max(3.4, cTop * 0.46), wy1 = min(cTop - 1.5, wy0 + max(2.4, cTop * 0.28));
          vec2 wc = vec2(0.0, (wy0 + wy1) * 0.5), wh = vec2(0.55, (wy1 - wy0) * 0.5);
          bool sideW = wy1 - wy0 > 1.8 && !(cFront && abs(cu - cLen * 0.5) < max(4.0, cLen * 0.22));
          // ---- the portal and the rose
          float pw = clamp(cLen * 0.1, 1.05, 2.1), ph = clamp(cTop * 0.3, 3.3, 6.5);
          float rr = clamp(min(cLen * 0.13, cTop * 0.11), 0.9, 2.6), ry = min(cTop - rr - 1.3, ph + 1.5 + rr + cTop * 0.1);
          vec2 Pf = vec2(cu - cLen * 0.5, cy);
          bool grand = cFront && cTop >= 9.0 && cLen >= 7.0;
          vec2 oc = wc, oh = wh, Po = Pw;
          float dep = 0.35, band = 0.16;
          bool portal = grand && abs(Pf.x) < pw + 0.5 && cy < ph + 0.5;
          if (portal) { oc = vec2(0.0, ph * 0.5); oh = vec2(pw, ph * 0.5); Po = Pf; dep = 0.6; band = 0.34; }
          if (portal || sideW) {
            // a round head on the opening and on its surround
            vec2 hc = vec2(oc.x, oc.y + oh.y - oh.x);
            float inO = inRect(Po, oc, oh, aaW) * (Po.y > hc.y ? clamp(0.5 - (length(Po - hc) - oh.x) / max(aaW, 1e-4), 0.0, 1.0) : 1.0);
            float inB = inRect(Po, oc, oh + band, aaW) * (Po.y > hc.y ? clamp(0.5 - (length(Po - hc) - oh.x - band) / max(aaW, 1e-4), 0.0, 1.0) : 1.0);
            wallCol = mix(wallCol, cStone * (0.9 + 0.1 * rnoise(Po * 6.0)), inB);
            wallSun *= 1.0 - (1.0 - inB) * inRect(Po + sunSlope * 0.04, oc, oh + band, aaW) * 0.6;
            if (inO > 0.0) {
              vec4 bs = boxSeen(Po, oc, oh, dep, dvC);
              vec2 g = bs.zw - oc;
              cov = inO;
              if (bs.x < 0.5) { openCol = mix(wallCol, cStone, 0.5) * (0.45 + 0.4 * (1.0 - bs.y / dep)) * vec3(1.0, 0.93, 0.8); openRough = 0.85; }
              else if (portal) {
                // two leaves of dark wood in boards, studded; over the springing a stone tympanum
                float tymp = step(oh.y - oh.x, g.y);
                float board = 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.012 + aaW, abs(fract(g.x / 0.22) - 0.5) * 0.22)) * keepC;
                float gap = 1.0 - smoothstep(0.0, 0.015 + aaW, abs(g.x));
                vec3 wood = vec3(0.1, 0.058, 0.03) * board * (1.0 - 0.7 * gap) * (0.85 + 0.3 * rnoise(vec2(g.x * 3.0, g.y * 40.0)));
                openCol = mix(wood, cStone * 0.82, tymp) * (0.55 + 0.45 * smoothstep(0.0, 0.5, min(oh.x - abs(g.x), oh.y - abs(g.y))));
                openRough = mix(0.5, 0.8, tymp);
              } else {
                // leaded glass: small panes, a few of them coloured, dark by day
                vec2 pane = floor(g / vec2(0.16, 0.22));
                float lead = max(1.0 - smoothstep(0.0, 0.01 + aaW, abs(fract(g.x / 0.16) - 0.5) * 0.16), 1.0 - smoothstep(0.0, 0.01 + aaW, abs(fract(g.y / 0.22) - 0.5) * 0.22)) * (1.0 - smoothstep(0.02, 0.06, aaW));
                vec3 hue = mix(vec3(0.5, 0.42, 0.25), mix(vec3(0.55, 0.16, 0.1), vec3(0.12, 0.2, 0.45), step(0.5, hash12(pane + 3.0))), step(0.72, hash12(pane)));
                openCol = mix(hue * 0.07, vec3(0.02), lead);
                openRough = 0.25; openMetal = 0.6 * (1.0 - lead);
                openEmit = hue * vec3(1.0, 0.8, 0.55) * 0.22 * uNight * (1.0 - lead);
              }
              openSun = sunUp * inRect(bs.zw + sunSlope * bs.y, oc, oh, aaW + 0.02);
            }
          }
          if (grand && ry - rr > ph + 0.9) {
            vec2 q = Pf - vec2(0.0, ry);
            float rad = length(q);
            float ring = clamp(0.5 - (rad - rr - 0.24) / max(aaW, 1e-4), 0.0, 1.0);
            float inR = clamp(0.5 - (rad - rr) / max(aaW, 1e-4), 0.0, 1.0);
            wallCol = mix(wallCol, cStone * (0.92 + 0.08 * rnoise(q * 5.0)), ring);
            if (inR > 0.0) {
              // tracery: twelve spokes from a hub, a ring half way out; glass between, 0.3 m back
              vec2 qb = q + dvC * 0.3;
              float rb = length(qb), ang = atan(qb.y, qb.x);
              float spoke = 1.0 - smoothstep(0.0, 0.05 + aaW, abs(fract(ang * 12.0 / 6.2831853) - 0.5) * 6.2831853 / 12.0 * rb);
              float trac = max(max(spoke, 1.0 - smoothstep(0.0, 0.05 + aaW, abs(rb - rr * 0.55))), 1.0 - smoothstep(rr * 0.16, rr * 0.16 + aaW, rb)) * keepC;
              float lip = 1.0 - clamp(0.5 - (rb - rr) / max(aaW, 1e-4), 0.0, 1.0);
              vec3 hue = mix(vec3(0.55, 0.16, 0.1), vec3(0.12, 0.2, 0.45), step(0.5, hash12(floor(vec2(ang * 12.0 / 6.2831853, rb / (rr * 0.275))))));
              cov = max(cov, inR);
              openCol = mix(mix(hue * 0.08, cStone * 0.8, trac), cStone * 0.5, lip);
              openRough = mix(0.25, 0.8, max(trac, lip)); openMetal = 0.6 * (1.0 - max(trac, lip));
              openEmit = hue * vec3(1.0, 0.8, 0.55) * 0.3 * uNight * (1.0 - max(trac, lip));
              openSun = sunUp * (1.0 - lip);
            }
          }
        }`;

