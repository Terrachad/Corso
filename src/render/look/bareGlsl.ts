/**
 * Walls without openings (?lw=blind, part of the wall shader of wallsGlsl.ts): the party wall that shows above a
 * lower neighbour's roof (frontespizio cieco), the bare brick of a fortress or a church, dressed stone, and the low
 * rendered walls of yards and sheds. Before this they were one flat tint with a blotch.
 *
 * What a bare wall is given, all of it drawn in the wall's own fragment (no draw call, no picture of its own):
 *  - render that has weathered in fields some metres across, never the same twice along a wall (value noise in
 *    world metres: a tiled mask would repeat along sixty metres with no window to hide it);
 *  - render fallen away where water gets behind it (toward the foot, the top and the line of the neighbour's
 *    roof), the brick under it in true courses, the render's broken edge two centimetres proud with its shadow;
 *  - mends: rectangles of newer cement render, greyer, smoother, not yet stained;
 *  - rain: dark runs from the coping, long and short, and pale washed lanes between them;
 *  - soot under the coping, splash above the neighbour's roof, damp at the foot;
 *  - on a party wall with room for it, the ghost of a painted sign: a panel and one word, worn nearly through;
 *  - brick: courses of 7 cm, headers and stretchers breaking joint, each brick its own firing, the putlog holes
 *    of a Lombard wall in their rows, pale salts low down, soot high up;
 *  - stone: ashlar courses with fine joints, each block its own tone, a dark crust where rain does not reach.
 * Every pattern gives way to its mean before it nears two pixels (aa: metres of wall under a pixel).
 */
export const BARE_PARS = /* glsl */ `
  uniform sampler2D uSigns;
  // a box cut into the wall: what the view ray meets inside the opening at P (local metres), the opening's centre oc
  // and half size oh, its depth dep, the ray's slide across per metre in dv: (1 the back plane, 0 a reveal; the depth
  // met; where across)
  vec4 boxSeen(vec2 P, vec2 oc, vec2 oh, float dep, vec2 dv) {
    vec2 Q = P + dv * dep, lo = oc - oh, hi = oc + oh;
    if (Q.x > lo.x && Q.x < hi.x && Q.y > lo.y && Q.y < hi.y) return vec4(1.0, dep, Q);
    float tx = dv.x > 1e-5 ? (hi.x - P.x) / dv.x : dv.x < -1e-5 ? (lo.x - P.x) / dv.x : 1e6;
    float ty = dv.y > 1e-5 ? (hi.y - P.y) / dv.y : dv.y < -1e-5 ? (lo.y - P.y) / dv.y : 1e6;
    float d0 = clamp(min(tx, ty), 0.0, dep);
    return vec4(0.0, d0, P + dv * d0);
  }
  // where the render still holds (below thr) and where it has fallen (above): fields of 6 m, 2 m and 40 cm
  float fallField(vec2 p, float hs) {
    return 0.5 * rnoise(p * 0.17 + hs * 7.0) + 0.3 * rnoise(p * 0.55 + hs * 3.0) + 0.14 * rnoise(p * 2.3 + hs) + 0.06 * rnoise(p * 9.0);
  }
  // brickwork: bricks 25 x 5.5 cm in courses of 7 cm, breaking joint. base: the clay's colour. Its joints and
  // each brick's own firing give way to the wall's mean before a course nears two pixels
  vec3 brickwork(vec2 p, float aa, float hs, vec3 base, out float relief) {
    vec3 mortar = vec3(0.47, 0.41, 0.33);
    float keep = 1.0 - smoothstep(0.014, 0.034, aa);
    float row = floor(p.y / 0.07);
    float xs = p.x + mod(row, 2.0) * 0.135 + hash12(vec2(row, hs * 31.0)) * 0.04;
    vec2 id = vec2(floor(xs / 0.27), row);
    float jy = (0.5 - abs(fract(p.y / 0.07) - 0.5)) * 0.07, jx = (0.5 - abs(fract(xs / 0.27) - 0.5)) * 0.27;
    float joint = 1.0 - clamp((min(jy, jx) - 0.006) / max(aa, 1e-4) + 0.5, 0.0, 1.0);
    float h1 = hash12(id + hs * 17.0), h2 = hash12(id + 41.0);
    // most bricks near the clay's colour, a few over-fired to a dark plum, a few under-fired and pale; a load
    // from one firing was laid together, so the tone drifts in clusters of a dozen bricks
    vec3 one = base * (0.84 + 0.32 * h1) * (0.9 + 0.2 * rnoise(id * vec2(0.3, 0.12) + hs * 5.0));
    one = mix(one, base * vec3(0.6, 0.5, 0.5), step(0.94, h2));
    one = mix(one, base * vec3(1.2, 1.16, 1.02) + 0.015, step(h2, 0.06));
    vec3 mean = mix(base * 0.97, mortar, 0.2);
    relief = joint * keep;
    return mix(mean, mix(one, mortar, joint), keep);
  }
`;

/**
 * The bare wall's own colour, relief and light. Reads what the wall shader has set up before it (wuv, um, vm, gdx,
 * gdy, aaW, tint, house, age, rel, grain, pl, dirt, stone, foot, footM, dxy, sunSlope, St) and writes wallCol,
 * wallN, wallRough, wallSun, wallAo. `bareMat`: 0 a party wall, 1 brick, 2 stone, 3 a low rendered wall, 4 rusticated
 * stone (the Castello's round towers), 5 the Duomo's front (over dressed stone, GOTHIC_FRONT);
 * `bareLen`: the wall's length; `bareFrom`: the height of the neighbour's roof (0: the wall shows from its foot).
 */
/**
 * The Duomo's front (src/city/buildingsNext.ts: its outline's front walls and its bands' front ends, all in one
 * plane): metres across from the nave's middle line (vFacade.x) and up from the ground (vFacade.y). Six buttress piers
 * where the map's outline has them stand 1.9 m proud, 8, 19.2 and 30.4 m either side, 6.7, 3.3 and 6.3 m wide (their
 * faces paler, a line of shadow down the side away from the sun, statues in niches up them every 3.2 m); five portals
 * in the bays between, the middle one 5.8 by 10.5 m under a pediment, the others 3.4 by 7.2 m, bronze doors 0.9 m deep
 * in their reveals; pointed windows in every bay, two to an outer bay, one tall to an inner bay and another over the
 * aisles' roofs, the middle bay's great window rising over the aisles' and the nave's walls; string courses at 13.6 m
 * and under the aisles' coping. Pointed heads are equilateral; the glass lit warm at night. Writes over the dressed
 * stone: wallCol, wallN, wallAo, and the openings' values.
 */
const GOTHIC_FRONT = /* glsl */ `
        float xF = vFacade.x, aF = abs(xF), yF = yB;
        float aaF = max(aaW, 1e-4), keepF = 1.0 - smoothstep(0.06, 0.3, aaW);
        vec2 dvF = vec2(dxy.x * alongB * sign(xF + 1e-4), dxy.y);
        // the piers
        float pc = aF < 12.7 ? 7.95 : aF < 24.6 ? 19.15 : 30.35, pw = aF < 12.7 ? 3.35 : aF < 24.6 ? 1.65 : 3.15, pd = aF - pc;
        float pier = 1.0 - smoothstep(pw - aaF, pw + aaF, abs(pd));
        float pSide = (1.0 - smoothstep(0.0, 0.22 + aaF, abs(abs(pd) - pw))) * keepF;
        float lit = sign(pd) * sign(xF + 1e-4) * alongB * sign(sunSlope.x + 1e-4);
        wallCol *= (1.0 + 0.07 * pier) * (1.0 - 0.34 * pSide * step(lit, 0.0)) * (1.0 + 0.12 * pSide * step(0.0, lit));
        wallN = mix(wallN, normalize(vec3(sign(pd) * sign(xF + 1e-4) * alongB, 0.0, 1.0)), pSide * 0.6);
        // statues in niches up the piers: a pointed recess 0.8 m wide, 1.9 m tall, every 3.2 m from 4 m
        float nyF = mod(yF - 4.0, 3.2), niche = 0.0;
        if (pier > 0.5 && yF > 4.0 && yF < topB - 1.5) {
          vec2 q = vec2(pw > 3.0 ? abs(pd) - 1.6 : pd, nyF - 0.3);
          float sN = min(q.y, q.y < 1.4 ? 0.4 - abs(q.x) : min(0.8 - length(q - vec2(-0.4, 1.4)), 0.8 - length(q - vec2(0.4, 1.4))));
          niche = clamp(sN / aaF + 0.5, 0.0, 1.0) * keepF;
          // (a statue: a figure 0.26 m wide narrowing to its head, lit on the side toward the sun)
          float wS = q.y > 1.3 ? 0.07 : 0.13 - 0.03 * smoothstep(0.2, 1.2, q.y);
          float statue = (1.0 - smoothstep(wS, wS + 0.04, abs(q.x))) * step(0.12, q.y) * step(q.y, 1.5) * niche;
          vec3 figure = wallCol * (0.95 + 0.25 * sign(q.x) * sign(sunSlope.x + 1e-4) * alongB);
          wallCol = mix(wallCol, mix(wallCol * 0.32, figure, statue), niche);
        }
        // string courses: a moulding 0.35 m deep at 13.6 m, and the coping of each step
        float sc = (1.0 - smoothstep(0.17 - aaF, 0.17 + aaF, abs(yF - 13.6))) + (1.0 - smoothstep(0.0, 0.3 + aaF, underB));
        wallCol *= 1.0 + 0.08 * clamp(sc, 0.0, 1.0);
        wallCol *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.08 + aaF, abs(yF - 13.42))) * keepF;
        // the bays: their middles across, the openings in each
        float bc = aF < 7.95 ? 0.0 : aF < 19.15 ? 14.4 : 24.0, bx = aF - bc;
        bool mid = aF < 7.95, inner = aF >= 7.95 && aF < 19.15;
        // a portal
        float hwP = mid ? 2.9 : 1.7, tP = mid ? 10.5 : 7.2;
        vec2 PP = vec2(bx, yF);
        float portal = inRect(PP, vec2(0.0, tP * 0.5 + 0.05), vec2(hwP, tP * 0.5), aaF);
        float frameP = inRect(PP, vec2(0.0, tP * 0.5 + 0.35), vec2(hwP + 0.55, tP * 0.5 + 0.35), aaF) * (1.0 - portal);
        // its pediment: a triangle 1.8 m high over the frame
        float pedY = yF - (tP + 0.7);
        float ped = clamp(((hwP + 0.9) * (1.0 - pedY / 1.8) - abs(bx)) / aaF + 0.5, 0.0, 1.0) * step(0.0, pedY) * step(pedY, 1.8);
        wallCol = mix(wallCol, wallCol * 1.08, max(frameP, ped));
        wallCol *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.07 + aaF, abs(pedY))) * step(abs(bx), hwP + 0.9) * keepF;
        // the pointed windows: in the outer bays two (at 1.6 m either side of the middle), one in an inner bay,
        // over the aisles another; the middle bay's great window from 15.5 m to the nave's wall
        float hwL, y0L, spL, xL = bx;
        if (mid) { hwL = yF < 26.0 ? 2.3 : 3.0; y0L = yF < 26.0 ? 15.5 : 27.5; spL = yF < 26.0 ? 20.9 : 36.0; }
        else if (inner) { hwL = 1.2; y0L = yF < 26.0 ? 15.0 : 27.5; spL = yF < 26.0 ? 21.0 : 31.4; }
        else { hwL = 0.85; y0L = 15.5; spL = 22.0; xL = abs(bx) - 1.6; }
        vec2 PL = vec2(xL, yF);
        float headL = min(2.0 * hwL - length(PL - vec2(-hwL, spL)), 2.0 * hwL - length(PL - vec2(hwL, spL)));
        float sL = min(yF - y0L, yF < spL ? hwL - abs(xL) : headL);
        float lanc = clamp(sL / aaF + 0.5, 0.0, 1.0);
        // (a moulded frame round each, 0.3 m, paler)
        float frameL = clamp((sL + 0.3) / aaF + 0.5, 0.0, 1.0) * (1.0 - lanc);
        wallCol = mix(wallCol, wallCol * 1.1, frameL);
        // the marble lace: over the walls above the portals' string course, and up the gable, blind tracery in rows of
        // narrow lancets 0.9 m apart and 3.4 m tall, each a shallow pointed recess with a pale rim, and on the piers
        // above the niches the same at half the size; it gives way as a lancet nears four pixels
        {
          float pitchL = pier > 0.5 ? 0.45 : 0.9, hL = pier > 0.5 ? 1.7 : 3.4;
          float lx = (fract(xF / pitchL) - 0.5) * pitchL, ly = mod(yF - 13.8, hL);
          float hwT = pitchL * 0.32, spT = hL - hwT * 1.7;
          vec2 PT = vec2(lx, ly - 0.15);
          float headT = min(2.0 * hwT - length(PT - vec2(-hwT, spT)), 2.0 * hwT - length(PT - vec2(hwT, spT)));
          float sT = min(PT.y, PT.y < spT ? hwT - abs(PT.x) : headT);
          // (a lancet 0.9 m wide is 17 pixels across from the piazza's middle: whole down to twelve, gone at four)
          float keepT = 1.0 - smoothstep(0.08 * pitchL, 0.25 * pitchL, aaW);
          float onT = step(13.8, yF) * step(yF, topB - 0.6) * (1.0 - frameL) * (1.0 - lanc) * keepT * (pier > 0.5 ? step(topB - 9.0, yF) : 1.0);
          float recess = clamp(sT / aaF + 0.5, 0.0, 1.0), rim = clamp((sT + 0.06) / aaF + 0.5, 0.0, 1.0) * (1.0 - recess);
          wallCol *= mix(1.0, mix(1.0 + 0.1 * rim, 0.84, recess), onT);
          wallAo *= 1.0 - 0.18 * recess * onT;
        }
        float glassF = lanc;
        if (glassF > 0.0 || portal > 0.0) {
          // tracery: a mullion, a transom at the spring, a ring in the head; in the great windows two mullions
          float mul = mid ? min(abs(xL), abs(abs(xL) - hwL * 0.5)) : abs(xL);
          float trac = max(1.0 - smoothstep(0.06, 0.06 + aaF, mul), 1.0 - smoothstep(0.06, 0.06 + aaF, abs(yF - spL)));
          trac = max(trac, (1.0 - smoothstep(0.07, 0.07 + aaF, abs(length(PL - vec2(0.0, spL + hwL * 0.9)) - hwL * 0.45))) * step(spL, yF));
          trac *= keepF * lanc;
          vec3 glass = vec3(0.05, 0.048, 0.046);
          // a portal: bronze doors in a reveal 0.9 m deep, panelled
          vec4 seenP = boxSeen(PP, vec2(0.0, tP * 0.5 + 0.05), vec2(hwP, tP * 0.5), 0.9, dvF);
          float panel = (1.0 - smoothstep(0.03, 0.03 + aaF, (0.5 - abs(fract(seenP.z / (hwP * 0.5)) - 0.5)) * hwP * 0.5)) * keepF;
          vec3 bronze = vec3(0.075, 0.06, 0.045) * (0.85 + 0.3 * step(0.5, fract(seenP.w / 1.6)));
          vec3 door = seenP.x > 0.5 ? mix(bronze, bronze * 0.5, panel) : tint * (0.55 + 0.35 * (1.0 - seenP.y / 0.9));
          float isP = portal * (1.0 - glassF);
          openCol = mix(mix(glass, tint * 0.85, trac), door, isP);
          openRough = mix(mix(0.12, 0.8, trac), seenP.x > 0.5 ? 0.45 : 0.8, isP);
          openMetal = isP * (seenP.x > 0.5 ? 0.6 : 0.0);
          openSun = mix(0.3, seenP.x > 0.5 ? 0.0 : 0.5, isP);
          openEmit = vec3(1.0, 0.74, 0.45) * (0.12 * glassF * (1.0 - trac) + 0.05 * isP) * uNight;
          cov = max(max(glassF, portal), cov) * mix(1.0, 0.6, 1.0 - keepF);
        }
`;

export const BARE_WALL = /* glsl */ `
      // (the wall's height to the millimetre: read straight off the interpolated attribute, a wall of exactly 5.4 or 11 m
      // came out a hair over or under it pixel by pixel, and its coping or its cordon came and went in patches)
      float topB = floor(vFacade.z * 1000.0 + 0.5) / 1000.0, yB = vFacade.y, underB = topB - yB;
      float hs = house + seedRow * 0.137;
      // (a party wall's metres run from either end: the word is read from the street's side)
      float alongB = dFdx(vFacade.x) * gdx.x + dFdy(vFacade.x) * gdy.x < 0.0 ? -1.0 : 1.0;
      vec2 wp = wuv + hs * 53.0;
      // fields with no repeat: 22 m and 7 m for the weather, a column's worth for the rain
      float f22 = rnoise(wp * 0.045), f7 = rnoise(wp * 0.14 + 9.0), f2 = rnoise(wp * 0.5 + 3.0);
      float colA = rnoise(vec2(um * 0.42 + hs * 11.0, 0.5)), colB = rnoise(vec2(um * 2.3 + hs * 5.0, 1.5)), colC = rnoise(vec2(um * 8.0, vm * 0.12 + 2.5));
      // (the photographed render repeats every two or three metres, and on a wall without a window the eye finds the
      // repeat: it is read a second time, turned and at another size, and the two change places in fields of 3 m)
      {
        float rep2 = rep * 1.37;
        LookSample pl2 = bRead(wuv.yx / rep2 + hs * 3.0, float(li), gdx.yx / rep2, gdy.yx / rep2);
        float swap = smoothstep(0.35, 0.65, rnoise(wp * 0.31 + 17.0));
        rel = mix(rel, mix(vec3(1.0), clamp(pl2.color / RMEAN[li], 0.4, 1.8), RKEEP[li]), swap);
        rel = mix(vec3(1.0), rel, 0.7);
        grain = lumw(rel);
      }
      float above = max(yB - bareFrom, 0.0);            // metres above the neighbour's roof (or the ground)
      float nearK = 1.0 - smoothstep(0.03, 0.09, aaW);   // decimetre things drawn
      // rain from the coping: each column runs its own length; dark where dirt is carried, pale where it is washed
      float runLen = 1.2 + 7.0 * colA * colA + 1.5 * f7;
      float lane = smoothstep(0.42, 0.75, colB * 0.7 + colC * 0.3 * nearK + 0.15 * nearK);
      float fromTop = (1.0 - smoothstep(0.0, runLen, underB)) * (0.55 + 0.45 * smoothstep(0.0, 0.5, underB));
      float darkRun = lane * fromTop * (0.5 + 0.5 * colA);
      float paleRun = smoothstep(0.55, 0.8, 1.0 - colB) * (1.0 - smoothstep(0.0, runLen * 0.7, underB)) * smoothstep(0.1, 0.6, underB);
      // (the photographed runs give the near view its detail; their repeat along the wall is broken by the columns)
      vec2 ruvB = vec2(um / 3.1 + house * 7.0, clamp(underB / 3.4, 0.004, 0.996));
      vec2 rmB = textureGrad(uGrime, ruvB, vec2(gdx.x / 3.1, -gdx.y / 3.4), vec2(gdy.x / 3.1, -gdy.y / 3.4)).rg;
      darkRun = max(darkRun, mix(rmB.r, rmB.g, step(0.5, fract(house * 29.0))) * (1.0 - smoothstep(1.6, 3.4, underB)) * smoothstep(0.25, 0.6, colA + 0.25));
      float soot = (1.0 - smoothstep(0.0, 1.1 + 1.2 * f7, underB)) * (0.3 + 0.4 * age);
      float splash = bareFrom > 0.5 ? (1.0 - smoothstep(0.0, 0.5 + 1.1 * f2, above)) * smoothstep(-1.2, 0.0, yB - bareFrom) : 0.0;
      float dampB = bareFrom > 0.5 ? 0.0 : clamp(footM.b * (1.0 - smoothstep(1.0, 2.4, foot)) * (0.5 + 0.5 * age) + 0.22 * (1.0 - smoothstep(0.0, 1.1, foot)), 0.0, 1.0);
      if (bareMat < 0.5 || (bareMat > 2.5 && bareMat < 3.5)) {
        // ---- render over brick
        float old = bareMat > 2.5 ? 0.35 + 0.65 * age : 0.45 + 0.55 * age;     // a wall nobody looks at is never fresh
        vec3 render = tint * mix(vec3(grain), rel, 0.3) * mix(1.02, 0.8, old);
        render = mix(render, vec3(lumw(render)) * vec3(1.05, 1.0, 0.92), 0.2 + 0.3 * old);
        // weathered in fields: bleached where the sun and rain reach, darker where it stays damp
        render *= 0.8 + 0.4 * f22;
        render = mix(render, render * vec3(0.8, 0.77, 0.72), smoothstep(0.45, 0.8, f7) * (0.35 + 0.4 * old));
        render = mix(render, render * 0.76 + dirt * 0.05, blot * (0.2 + 0.5 * old) * (1.0 - 0.5 * smoothstep(0.22, 0.55, lumw(tint))));
        // mends: rectangles of newer cement render in their own cells of 6.5 x 4.5 m, about two cells in five
        vec2 mc = floor(wp / vec2(6.5, 4.5));
        vec4 mh = vec4(hash12(mc + 3.0), hash12(mc + 17.0), hash12(mc + 29.0), hash12(mc + 43.0));
        vec2 mpos = (wp / vec2(6.5, 4.5) - mc - 0.5) * vec2(6.5, 4.5) - (mh.xy - 0.5) * vec2(2.4, 1.4);
        mpos += (vec2(rnoise(wp * 2.1), rnoise(wp * 2.1 + 7.0)) - 0.5) * 0.22;
        float mend = inRect(mpos, vec2(0.0), vec2(0.7 + 1.3 * mh.z, 0.5 + 1.0 * mh.w), max(aaW, 0.012)) * step(mh.x, 0.42);
        vec3 cement = mix(mix(tint, vec3(0.38, 0.34, 0.28), 0.72) * (0.86 + 0.3 * mh.y), render * 1.1 + 0.01, step(0.72, mh.z)) * (0.92 + 0.08 * grain);
        // where it has fallen: sooner toward the foot, under the coping and above the neighbour's roof
        float thr = mix(0.74, 0.62, old) - 0.1 * (1.0 - smoothstep(0.0, 2.6, bareFrom > 0.5 ? above : foot)) - 0.05 * (1.0 - smoothstep(0.0, 1.5, underB));
        float ew = max(aaW * 0.25, 0.006);
        float ff = fallField(wp, hs);
        float gone = smoothstep(thr - ew, thr + ew, ff) * (1.0 - mend);
        // the render stands 2 cm proud of the brick: its broken edge is seen from the side and shades the brick beside it
        float thick = 0.022 * nearK;
        float goneBack = thick > 0.0 ? smoothstep(thr - ew, thr + ew, fallField(wp + dxy * thick, hs)) * (1.0 - mend) : gone;
        float litB = thick > 0.0 ? smoothstep(thr - ew, thr + ew, fallField(wp + dxy * thick + sunSlope * thick, hs)) : 1.0;
        float bareBrick = gone * goneBack, lipB = gone * (1.0 - goneBack);
        float bumpB;
        vec3 brick = brickwork(wuv + dxy * thick, aaW, hs, vec3(0.34, 0.115, 0.058) * (0.8 + 0.4 * f7), bumpB);
        // (old brick behind render keeps a skin of lime)
        brick = mix(brick, vec3(0.5, 0.44, 0.36), 0.18 + 0.2 * rnoise(wp * 1.3));
        wallCol = mix(render, cement, mend * 0.8);
        // a rim of raw, paler render round each wound, where the paint went first
        wallCol = mix(wallCol, wallCol * 1.12 + 0.02, (smoothstep(thr - 0.045, thr - ew, ff) - gone) * 0.5 * nearK * (1.0 - mend));
        wallCol = mix(wallCol, brick, bareBrick);
        wallCol = mix(wallCol, vec3(0.56, 0.5, 0.42) * (0.75 + 0.3 * grain), lipB);
        wallSun *= 1.0 - bareBrick * (1.0 - litB) * 0.9;
        wallAo *= 1.0 - 0.25 * bareBrick;
        wallN = mix(vec3(pl.normal.xy * 0.8 * RKEEP[li], 1.0), vec3(0.0, bumpB * 0.25, 1.0), bareBrick);
        wallRough = mix(mix(clamp(pl.rough + 0.14, 0.6, 1.0), 0.8, mend), 0.96, bareBrick);
        // rain and dirt lie on everything that is old; a mend has had less of it
        float fresh = 1.0 - 0.4 * mend;
        wallCol = mix(wallCol, wallCol * 1.16 + vec3(0.02, 0.018, 0.014), paleRun * 0.4 * fresh * (1.0 - bareBrick));
        wallCol = mix(wallCol, wallCol * 0.48 + dirt * 0.12, clamp(darkRun * (0.45 + 0.5 * old) + soot + splash * 0.6, 0.0, 0.85) * fresh);
        wallCol = mix(wallCol, wallCol * 0.52 + dirt * 0.1, dampB);
        wallRough = mix(wallRough, 0.97, clamp(darkRun + dampB + soot, 0.0, 1.0) * 0.6);
        // ---- a painted sign from before the war: a panel and a word, where the wall has ten metres and four clear
        if (bareMat < 0.5 && bareLen > 9.0 && topB - bareFrom > 3.6 && fract(hs * 37.0) < 0.34) {
          float sw = min(bareLen - 2.4, 13.0), shh = sw / 8.0;
          vec2 sc = vec2(bareLen * (0.38 + 0.24 * fract(hs * 71.0)), mix(max(bareFrom + shh * 0.5 + 0.9, topB - 1.0 - shh * 0.5 - 2.0 * fract(hs * 13.0)), topB - 0.9 - shh * 0.5, step(topB - bareFrom, 5.0)));
          vec2 sp = (vec2(vFacade.x, yB) - sc) / vec2(sw, shh) * vec2(alongB, 1.0);
          if (abs(sp.x) < 0.56 && abs(sp.y) < 0.75) {
            float row = floor(fract(hs * 97.0) * 32.0);
            vec2 suv = vec2(sp.x + 0.5, (row + clamp(sp.y + 0.5, 0.04, 0.96)) / 64.0);
            float ink = textureGrad(uSigns, suv, vec2(gdx.x / sw, gdx.y / shh / 64.0), vec2(gdy.x / sw, gdy.y / shh / 64.0)).r * step(abs(sp.x), 0.5) * step(abs(sp.y), 0.5);
            float panel = inRect(sp * vec2(sw, shh), vec2(0.0), vec2(sw * 0.53, shh * 0.68), max(aaW, 0.01));
            float border = panel - inRect(sp * vec2(sw, shh), vec2(0.0), vec2(sw * 0.53 - 0.09, shh * 0.68 - 0.09), max(aaW, 0.01));
            // what is left of the paint: worn through in patches, most where the rain runs
            float left = smoothstep(0.3, 0.62, 0.55 * rnoise(wp * 0.8 + 21.0) + 0.3 * rnoise(wp * 3.7) + 0.15 * rnoise(wp * 14.0) + 0.12 - 0.3 * darkRun) * (1.0 - bareBrick) * (1.0 - mend);
            bool darkPanel = fract(hs * 53.0) < 0.5;
            vec3 ground = darkPanel ? vec3(0.07, 0.1, 0.13) + 0.05 * tint : vec3(0.62, 0.56, 0.42);
            vec3 letter = darkPanel ? vec3(0.66, 0.6, 0.47) : fract(hs * 59.0) < 0.5 ? vec3(0.3, 0.06, 0.04) : vec3(0.05, 0.06, 0.08);
            wallCol = mix(wallCol, mix(wallCol, ground, 0.55), panel * left * 0.8);
            wallCol = mix(wallCol, mix(wallCol, letter, 0.75), max(ink, border * 0.8) * left * 0.85);
          }
        }
      } else if (bareMat < 1.5) {
        // ---- bare brick: a fortress, a church, a campanile
        float bumpB;
        // (the palette's brick is the colour of a wall in open shade: in this sun it bleaches to salmon, so the clay is taken deeper)
        vec3 clay = tint * vec3(0.64, 0.55, 0.5) * (0.8 + 0.4 * f22) * mix(vec3(1.0), vec3(1.1, 0.97, 0.88), f7);
        wallCol = brickwork(wuv, aaW, hs, clay, bumpB);
        // lifts of the work: every metre and a half or so the next day's bricks, from another firing; whole
        // stretches relaid paler, others gone dark
        float lift = floor(yB / 1.47 + 0.3 * rnoise(vec2(um * 0.08, 0.0)));
        wallCol *= 1.0 + (0.22 * hash12(vec2(lift, seedRow)) - 0.11) * smoothstep(0.25, 0.6, rnoise(vec2(um * 0.06 + lift * 3.7, hs)));
        float relaid = smoothstep(0.58, 0.66, rnoise(wp * vec2(0.07, 0.19) + 5.0));
        wallCol = mix(wallCol, wallCol * vec3(1.22, 1.16, 1.05) + 0.014, relaid * 0.6);
        wallCol = mix(wallCol, wallCol * vec3(0.72, 0.68, 0.7), smoothstep(0.6, 0.75, rnoise(wp * vec2(0.11, 0.06) + 31.0)) * 0.6);
        // a tall wall stands on a battered foot that ends in a stone cordon: below it the brick is darker and damp
        // (a fortress's: a church's wall rises plain from its plinth, and the cordon read as a pale stripe across it)
        float cordon = 0.0;
        if (topB > 11.0 && !church) {
          float hC = min(6.4, topB * 0.33) + 0.6 * fract(hs * 43.0);
          float inC = 1.0 - smoothstep(0.17 - aaW, 0.17 + aaW, abs(yB - hC));
          cordon = inC;
          float foot2 = smoothstep(hC + 0.17, hC - 0.3, yB);
          wallCol = mix(wallCol, wallCol * vec3(0.74, 0.72, 0.7), foot2 * (0.55 + 0.45 * f7));
          // the cordon sheds its water down the foot
          darkRun = max(darkRun, lane * foot2 * (1.0 - smoothstep(0.0, 1.0 + 3.0 * colA, hC - yB)) * 0.9);
          wallSun *= 1.0 - (1.0 - inC) * step(yB, hC) * (1.0 - smoothstep(0.17 + 0.09 * sunSlope.y, 0.17 + 0.09 * sunSlope.y + aaW + 0.01, hC - yB)) * 0.9;
        }
        // putlog holes: where the scaffold's poles went into the wall, left open, in rows 1.5 m apart
        {
          float hrow = floor(yB / 1.47);
          vec2 hc = vec2(um / 2.3 + 0.5 * mod(hrow, 2.0) + hash12(vec2(hrow, seedRow)) * 0.3, yB / 1.47);
          vec2 hi = floor(hc);
          vec2 hd = (fract(hc) - 0.5) * vec2(2.3, 1.47) - vec2((hash12(hi + seedRow) - 0.5) * 0.7, (hash12(hi + 11.0) - 0.5) * 0.14);
          float keepH = 1.0 - smoothstep(0.035, 0.11, aaW);
          float hole = inRect(hd + dxy * 0.03 * nearK, vec2(0.0), vec2(0.07, 0.075), aaW) * step(1.2, yB) * step(1.0, underB) * step(0.3, hash12(hi + 7.0));
          wallCol = mix(wallCol, vec3(0.018, 0.014, 0.012), hole * keepH * 0.92);
          wallAo *= 1.0 - 0.2 * hole * (1.0 - keepH);
          // each hole weeps a little
          darkRun = max(darkRun, 0.5 * (1.0 - smoothstep(0.05, 0.1, abs(hd.x))) * step(hd.y, 0.0) * (1.0 - smoothstep(0.0, 0.6, -hd.y)) * keepH * step(0.4, hash12(hi + 23.0)));
        }
        // salts bloom pale low on the wall; lime runs from the coping; soot and rain's dirt above
        float salts = smoothstep(0.45, 0.7, f2 * 0.5 + rnoise(wp * 1.7) * 0.3 + rnoise(wp * 7.0) * 0.2) * (1.0 - smoothstep(0.4, 3.2 + 2.0 * f7, bareFrom > 0.5 ? above : foot));
        wallCol = mix(wallCol, wallCol * 1.3 + vec3(0.1, 0.085, 0.065), salts * (0.25 + 0.3 * rnoise(wp * 19.0) * nearK));
        wallCol = mix(wallCol, vec3(0.52, 0.46, 0.38), paleRun * 0.3);
        wallCol = mix(wallCol, wallCol * 0.45 + dirt * 0.1, clamp(darkRun * 0.9 + soot * 1.3 + splash * 0.6, 0.0, 0.88));
        wallCol = mix(wallCol, wallCol * 0.55 + dirt * 0.08, dampB);
        wallN = vec3(pl.normal.xy * 0.25, 1.0); wallN.y += bumpB * 0.3 * sign(fract(wuv.y / 0.07) - 0.5);
        wallRough = 0.94;
        wallAo *= 1.0 - 0.3 * bumpB * (1.0 - cordon);
        // the cordon itself: a round of grey stone, lit on its back, dull under
        vec3 cordonCol = vec3(0.3, 0.275, 0.24) * (0.8 + 0.25 * grain) * (0.82 + 0.3 * f2);
        wallCol = mix(wallCol, cordonCol, cordon);
        wallN = mix(wallN, vec3(0.0, clamp((yB - (min(6.4, topB * 0.33) + 0.6 * fract(hs * 43.0))) / 0.17, -1.0, 1.0) * 0.8, 1.0), cordon);
        wallRough = mix(wallRough, 0.8, cordon);
      } else {
        // ---- dressed stone: courses 46 cm high, blocks of their own length and tone, a fine joint. Rusticated (the
        // Castello's round towers): courses of 62 cm, blocks of 1.25 m breaking joint, measured round the tower (the
        // wall's metres along its outline: a round tower is short edges, each with its own tangent), a deep joint, and
        // each block's face rough and chamfered back to it, so the low sun draws every course
        bool rustS = bareMat > 3.5 && bareMat < 4.5;
        float chS = rustS ? 0.62 : 0.46, bw = rustS ? 1.25 : 0.95;
        float rowS = floor(yB / chS);
        float xsS = rustS ? vFacade.x + 0.5 * bw * mod(rowS, 2.0) : um + hash12(vec2(rowS, seedRow)) * 1.3;
        vec2 bid = vec2(floor(xsS / bw), rowS);
        float jyS = (0.5 - abs(fract(yB / chS) - 0.5)) * chS, jxS = (0.5 - abs(fract(xsS / bw) - 0.5)) * bw;
        float keepS = 1.0 - smoothstep(0.02, 0.07, aaW);
        float jointS = (1.0 - clamp((min(jyS, jxS) - (rustS ? 0.03 : 0.004)) / max(aaW, 1e-4) + 0.5, 0.0, 1.0)) * (rustS ? max(keepS, 0.35) : keepS);
        float bt = hash12(bid + seedRow);
        // (no photographed render here: its stains are a plasterer's, and they repeat)
        wallCol = tint * (0.93 + 0.1 * rnoise(wp * 13.0) * nearK + 0.06 * rnoise(wp * 3.1)) * (0.86 + 0.2 * f22) * (1.0 + keepS * (0.16 * bt - 0.08));
        wallCol = mix(wallCol, wallCol * vec3(1.04, 0.97, 0.86), step(0.7, bt) * keepS * 0.5);
        wallCol = mix(wallCol, wallCol * 0.5 + dirt * 0.1, jointS * 0.8);
        // the dark crust of a city's air where rain never washes, washed lanes where it does
        float crust = smoothstep(0.4, 0.75, f7 * 0.6 + f2 * 0.4) * (0.25 + 0.45 * (1.0 - smoothstep(0.0, 5.0, underB)));
        wallCol = mix(wallCol, wallCol * 0.55 + dirt * 0.1, clamp(crust + darkRun * 0.7 + soot * 0.8 + splash * 0.5, 0.0, 0.8));
        wallCol = mix(wallCol, wallCol * 1.1 + 0.02, paleRun * 0.35 * (1.0 - crust));
        wallCol = mix(wallCol, wallCol * 0.55 + dirt * 0.1, dampB);
        wallN = vec3(pl.normal.xy * 0.4, 1.0);
        wallRough = 0.8;
        wallAo *= 1.0 - 0.3 * jointS;
        if (rustS) {
          // the chamfer: within 14 cm of a joint the face turns toward it; the face itself pitted
          vec2 lS = vec2(fract(xsS / bw) - 0.5, fract(yB / chS) - 0.5) * vec2(bw, chS);
          vec2 eS = smoothstep(vec2(bw, chS) * 0.5 - 0.14, vec2(bw, chS) * 0.5 - 0.02, abs(lS)) * sign(lS) * keepS;
          wallN = normalize(vec3(eS.x * 0.85 * alongB + (rnoise(wp * 9.0) - 0.5) * 0.3 * nearK, eS.y * 0.85 + (rnoise(wp * 9.0 + 5.0) - 0.5) * 0.3 * nearK, 1.0));
          // (the towers' stone a warmer, deeper grey than dressed stone's: in the afternoon sun it read as pale silos)
          wallCol *= (0.92 + 0.12 * hash12(bid + 3.0)) * vec3(0.84, 0.8, 0.74);
          wallAo *= 1.0 - 0.25 * length(eS);
        }
      }
      if (bareMat > 4.5) {
        ${GOTHIC_FRONT}
      }
      // a wall too low for a cornice ends in a coping of cement or stone, a hand high, with its line of shadow
      if (topB < 5.3995 && bareMat > 0.5) {
        float cope = 1.0 - smoothstep(0.16 - aaW, 0.16 + aaW, underB);
        wallCol = mix(wallCol, vec3(0.44, 0.41, 0.36) * (0.8 + 0.25 * grain) * (0.75 + 0.25 * (1.0 - soot)), cope);
        wallSun *= 1.0 - (1.0 - cope) * (1.0 - smoothstep(0.16 + 0.04 * sunSlope.y, 0.16 + 0.04 * sunSlope.y + aaW + 0.01, underB)) * 0.9;
      }
      // the coping keeps the sky off the top of the wall
      wallAo *= 0.7 + 0.3 * smoothstep(0.0, 0.9, underB);
`;

/**
 * A tower's wall (style 3; under the same switch). It was a flat tint. Now a curtain wall: storeys of 3.6 m, a
 * spandrel panel in the tower's own colour under each band of glass, mullions every 1.5 m, the glass a mirror with
 * blinds down on some panes and offices lit at night; a parapet at the top. Mullions give way to their mean before
 * they near two pixels, the storeys before a storey does (a tower is mostly seen from a kilometre off).
 * Writes wallCol, wallRough and the opening's values (openCol, openRough, openMetal, openEmit, cov).
 */
export const TOWER_WALL = /* glsl */ `
      float yT3 = vFacade.y, flT = floor(yT3 / 3.6), fyT = yT3 - flT * 3.6;
      float bxT = um / 1.5, mxT = (0.5 - abs(fract(bxT) - 0.5)) * 1.5;
      float keepM = 1.0 - smoothstep(0.05, 0.2, aaW), keepF = 1.0 - smoothstep(0.7, 1.8, aaW);
      float parapet = 1.0 - smoothstep(1.1 - aaW, 1.1 + aaW, vFacade.z - yT3);
      float span = max(1.0 - smoothstep(1.05 - aaW, 1.05 + aaW, fyT), parapet);
      float aaT = max(aaW, 1e-4);
      float frameT = max(1.0 - clamp((mxT - 0.03) / aaT + 0.5, 0.0, 1.0), 1.0 - clamp((abs(fyT - 1.08) - 0.03) / aaT + 0.5, 0.0, 1.0)) * keepM;
      float glassT = (1.0 - span) * (1.0 - frameT);
      vec2 pidT = vec2(floor(bxT), flT) + seedRow;
      float hT1 = hash12(pidT), hT2 = hash12(pidT + 7.0), hT3 = hash12(vec2(flT, seedRow + 3.0));
      // the panel: enamelled or stone, each storey's a shade apart, rain's dirt under each sill line
      vec3 panelT = tint * (0.74 + 0.12 * hT3) * (0.92 + 0.08 * grain);
      panelT = mix(panelT, panelT * 0.7 + dirt * 0.05, (0.2 + 0.3 * age) * (1.0 - smoothstep(0.0, 0.5, 1.05 - fyT)) * (0.4 + 0.6 * blot) * (1.0 - parapet));
      wallCol = mix(panelT, tint * 0.3, frameT * (1.0 - span * 0.6));
      wallRough = 0.5;
      // a blind part way down on one pane in six, seen through the tinted glass (white, it made the wall a bar code)
      float shade = step(0.84, hT1) * step(3.6 - (0.4 + 1.6 * hT2), fyT);
      // (a mirror that gives back half the sky: at a fifth the towers stood black in the evening)
      openCol = mix(mix(vec3(0.5, 0.52, 0.54), tint * 0.6, 0.35) * (0.92 + 0.16 * hT2), vec3(0.3, 0.285, 0.25) * (0.85 + 0.3 * hT2), shade);
      openRough = mix(mix(0.07, 0.4, smoothstep(0.08, 1.0, aaW)), 0.5, shade);
      openMetal = 1.0 - 0.7 * shade;
      // offices lit at night: whole storeys, and panes here and there
      float litT = max(step(0.88, hT3) * step(0.3, hT1), step(0.9, hT2));
      // (tube light or lamp light, storey by storey; kept under the street's own windows so no tower is a lantern)
      openEmit = mix(vec3(1.0, 0.48, 0.16), vec3(1.0, 0.58, 0.26), step(0.5, fract(hT3 * 7.3))) * (0.1 + 0.16 * hT1) * litT * uNight * (1.0 - 0.6 * shade);
      // (seen from far a storey is under a pixel: the wall is its mean, six tenths glass)
      cov = mix(0.6 * (1.0 - parapet), glassT, keepF);
`;

/**
 * A station of the railway (its storeys' count -1, src/city/buildingsNext.ts): a 1960s hall in white concrete and
 * glass, as Porta Garibaldi's. A stone plinth; the hall glazed from it to 5 m (to its head where lower), mullions
 * every 1.6 m and a transom at 2.6 m; above, ribbon windows between white spandrels a storey apart; a white parapet.
 * Lit through at night, a warm hall.
 */
export const STATION_WALL = /* glsl */ `
      float yS = vFacade.y, topS = vFacade.z;
      float hallS = min(5.0, max(2.6, topS - 1.4));
      float parS = 1.0 - smoothstep(1.1 - aaW, 1.1 + aaW, topS - yS);
      float aaS = max(aaW, 1e-4);
      float keepS = 1.0 - smoothstep(0.12, 0.4, aaW), farS = 1.0 - smoothstep(0.7, 1.8, aaW);
      float bxS = um / 1.6, mxS = (0.5 - abs(fract(bxS) - 0.5)) * 1.6;
      float glassS, frameS;
      if (yS < hallS) {
        // the hall: glass from the plinth to its head, a transom at 2.6 m
        float plinth = 1.0 - smoothstep(0.35 - aaS, 0.35 + aaS, yS);
        frameS = max(1.0 - clamp((mxS - 0.08) / aaS + 0.5, 0.0, 1.0), 1.0 - clamp((abs(yS - 2.6) - 0.07) / aaS + 0.5, 0.0, 1.0)) * keepS;
        frameS = max(frameS, 1.0 - clamp((hallS - yS - 0.12) / aaS + 0.5, 0.0, 1.0));
        glassS = (1.0 - plinth) * (1.0 - frameS);
        wallCol = mix(tint * 0.86, vec3(0.42, 0.4, 0.37) * (0.9 + 0.1 * grain), plinth);
      } else {
        // above: a ribbon of glass in each 3.4 m storey, over a white spandrel 1.2 m high
        float fyS = mod(yS - hallS, 3.4);
        float band = (1.0 - smoothstep(1.2 - aaS, 1.2 + aaS, fyS)) + parS;
        frameS = (1.0 - clamp((mxS - 0.06) / aaS + 0.5, 0.0, 1.0)) * keepS;
        glassS = (1.0 - clamp(band, 0.0, 1.0)) * (1.0 - frameS);
        wallCol = tint * (0.94 + 0.06 * grain);
        wallCol = mix(wallCol, wallCol * 0.72 + dirt * 0.05, (0.15 + 0.25 * age) * (1.0 - smoothstep(0.0, 0.4, fyS - 1.2 + 0.4)) * (0.4 + 0.6 * blot) * (1.0 - parS));
      }
      wallCol = mix(wallCol, vec3(0.16, 0.16, 0.17), frameS * (1.0 - glassS));
      wallRough = 0.55;
      vec2 pidS = vec2(floor(bxS), floor((yS - hallS) / 3.4)) + seedRow;
      float hS1 = hash12(pidS), hS2 = hash12(pidS + 7.0);
      // clear glass: the hall's own dusk seen through it more than the sky given back (a mirror read as a blank grey
      // wall under the canopy); lit through at night, warm
      openCol = mix(vec3(0.17, 0.165, 0.155), tint * 0.3, 0.2) * (0.9 + 0.16 * hS2);
      openRough = mix(0.1, 0.35, smoothstep(0.08, 1.0, aaW));
      openMetal = 0.45;
      openEmit = vec3(1.0, 0.78, 0.5) * (yS < hallS ? 0.22 : 0.08 + 0.1 * step(0.6, hS1)) * uNight;
      cov = mix(0.55 * (1.0 - parS), glassS, farS);
`;

/**
 * A grand station hall (its storeys' count -2), as the Centrale's: pale stone laid in courses, rusticated below
 * 6 m, a row of tall arched bays 9 m apart cut 0.8 m deep (iron and glass in them, the halls behind), and rows of
 * windows over them, each cut 0.4 m into the stone inside a raised frame with a sill. On its front (its third
 * value: the front's middle) a portico: three great arches 3 m deep, the loggia dark behind them. Lit warm through
 * at night.
 */
export const GRAND_HALL_WALL = /* glsl */ `
      float yG = vFacade.y, topG = vFacade.z;
      // the measure along the wall: the straight run's, from its middle, or on the front (past 100,000) the front's,
      // from the portico's middle (the builder's third value: what to take from this wall's own measure)
      bool frontG = vFac2.z > 50000.0;
      float uG = um - (frontG ? vFac2.z - 100000.0 : vFac2.z);
      float aaG = max(aaW, 1e-4), keepG = 1.0 - smoothstep(0.05, 0.25, aaW), farG = 1.0 - smoothstep(0.9, 2.4, aaW);
      vec2 dvG = dxy * (1.0 - smoothstep(0.12, 0.4, aaW));
      // ashlar: courses 0.6 m high, joints every 1.4 m, staggered; deeper below 6 m
      float course = floor(yG / 0.6), cy = fract(yG / 0.6) * 0.6;
      float jx = fract((uG + course * 0.7) / 1.4) * 1.4;
      float joint = max(1.0 - clamp((min(cy, 0.6 - cy) - 0.012) / aaG + 0.5, 0.0, 1.0), 1.0 - clamp((min(jx, 1.4 - jx) - 0.012) / aaG + 0.5, 0.0, 1.0)) * keepG;
      float rustic = 1.0 - smoothstep(5.9, 6.1, yG);
      wallCol = tint * (0.93 + 0.09 * grain + 0.04 * (hash12(vec2(floor((uG + course * 0.7) / 1.4), course)) - 0.5));
      wallCol *= 1.0 - joint * mix(0.18, 0.4, rustic);
      wallCol = mix(wallCol, wallCol * 0.78 + dirt * 0.06, (0.2 + 0.3 * age) * blot * 0.6);
      wallRough = 0.75;
      vec3 revealG = tint * vec3(0.9, 0.86, 0.8);
      // the portico: on the front, three arches 10.5 m apart about its middle; the front's bays stand evenly either
      // side of it, a pier of 4.6 m between
      bool portico = frontG && abs(uG) < 15.75;
      float pitchG = portico ? 10.5 : 9.0, hwG = portico ? 4.0 : 2.4, depG = portico ? 3.0 : 0.8;
      float springG = portico ? clamp(topG * 0.45, 8.0, 16.0) : clamp(topG * 0.32, 5.0, 10.0);
      float uB = portico ? uG + pitchG * 0.5 : frontG ? abs(uG) - 17.0 : uG;
      // (the front's bays are measured outward from the portico: on its near side a view ray runs the other way along them)
      vec2 dvB = vec2(frontG && !portico && uG < 0.0 ? -dvG.x : dvG.x, dvG.y);
      float bayG = floor(uB / pitchG), dxG = uB - (bayG + 0.5) * pitchG;
      vec2 PG = vec2(dxG, yG);
      // the arch: a box to its spring and a round head; what is seen in it taken as in the box it stands in
      float rG = length(vec2(dxG, max(yG - springG, 0.0)));
      float inArch = (yG > 1.2 && yG < springG + hwG) ? (yG < springG ? hwG - abs(dxG) : hwG - rG) : -1.0;
      float openA = clamp(inArch / aaG + 0.5, 0.0, 1.0) * step(1.2, yG);
      float ringA = clamp((inArch + 0.45) / aaG + 0.5, 0.0, 1.0) * (1.0 - openA) * step(1.0, yG);
      wallCol *= 1.0 - 0.1 * ringA;
      // the windows over the arches: 1.4 by 2.2 m, every 4.5 m (over each arch and each pier), a storey of 3.8 m
      // apart, up to 1.8 m under the cornice; over the portico in the same storeys, three to an arch, from the first
      // storey clear of its arches' heads
      float atticY0 = clamp(topG * 0.32, 5.0, 10.0) + 2.4 + 1.6;
      float axA = portico ? fract((uG + 1.75) / 3.5) * 3.5 - 1.75 : fract((uB + 2.25) / 4.5) * 4.5 - 2.25;
      float rowA = floor((yG - atticY0) / 3.8), ayA = yG - atticY0 - rowA * 3.8;
      bool upper = yG > atticY0 - 0.4 && yG < topG - 1.6 && (!portico || atticY0 + rowA * 3.8 - 0.5 > springG + hwG + 0.6);
      vec2 PW = vec2(axA, ayA), ocW = vec2(0.0, 1.1), ohW = vec2(0.7, 1.1);
      float openW = upper && atticY0 + rowA * 3.8 + 2.2 < topG - 1.8 ? inRect(PW, ocW, ohW, aaG) : 0.0;
      // its frame: a raised band 0.28 m round it, lit on top, shadowed under; its sill a shelf 0.18 m deep
      float frameW = upper ? inRect(PW, ocW, ohW + 0.28, aaG) * (1.0 - openW) : 0.0;
      float sillW = upper ? inRect(PW, vec2(0.0, -0.36), vec2(0.95, 0.09), aaG) : 0.0;
      wallCol = mix(wallCol, tint * (1.08 + 0.04 * grain), frameW);
      // (its outer edge a fine shadow, so the frame stands off the wall)
      float edgeW = upper ? (inRect(PW, ocW, ohW + 0.31, aaG) - inRect(PW, ocW, ohW + 0.28, aaG)) : 0.0;
      wallCol *= 1.0 - 0.45 * edgeW;
      wallCol *= 1.0 - 0.25 * frameW * (1.0 - smoothstep(0.0, 0.06, PW.y + 0.28 - ocW.y + ohW.y));
      wallCol = mix(wallCol, tint * 1.08, sillW);
      wallCol *= 1.0 - 0.35 * (upper ? inRect(PW, vec2(0.0, ocW.y + ohW.y + 0.34), vec2(ohW.x + 0.28, 0.06), aaG) : 0.0);
      // what is seen in an opening: its reveal (the stone turned in, darker as it goes) or what stands at its back
      vec4 seenA = boxSeen(PG, vec2(0.0, (1.2 + springG + hwG) * 0.5), vec2(hwG, (springG + hwG - 1.2) * 0.5), depG, dvB);
      vec4 seenW = boxSeen(PW, ocW, ohW, 0.4, dvB);
      bool inW = openW > openA;
      vec4 seen = inW ? seenW : seenA;
      float depS = inW ? 0.4 : depG;
      vec3 backCol;
      float doorG = 0.0;
      if (inW) {
        // a window: dark glass, a mullion and a transom
        vec2 gW = seen.zw - ocW;
        float barW = max(1.0 - clamp((abs(gW.x) - 0.04) / aaG + 0.5, 0.0, 1.0), 1.0 - clamp((abs(gW.y - 0.35) - 0.04) / aaG + 0.5, 0.0, 1.0)) * keepG;
        backCol = mix(vec3(0.2, 0.19, 0.18), vec3(0.11, 0.1, 0.1), barW);
      } else if (portico) {
        // the loggia behind the portico: its back wall in shade, and in each arch a glazed hall door 3.2 m wide and
        // 6 m tall in a stone surround, its iron every 0.8 m across and 1.2 m up; lit from the hall at night
        vec2 gD = seen.zw;
        float doorD = inRect(gD, vec2(0.0, 3.0), vec2(1.6, 3.0), aaG);
        float surD = inRect(gD, vec2(0.0, 3.2), vec2(2.0, 3.4), aaG) * (1.0 - doorD);
        float mxD = (0.5 - abs(fract((gD.x + 1.6) / 0.8) - 0.5)) * 0.8, myD = (0.5 - abs(fract(gD.y / 1.2) - 0.5)) * 1.2;
        float ironD = max(1.0 - clamp((mxD - 0.04) / aaG + 0.5, 0.0, 1.0), 1.0 - clamp((myD - 0.04) / aaG + 0.5, 0.0, 1.0)) * keepG;
        backCol = mix(tint * mix(0.22, 0.32, surD), mix(vec3(0.15, 0.14, 0.13), vec3(0.07), ironD), doorD);
        doorG = doorD * (1.0 - ironD);
      } else {
        // iron and glass in an arch: mullions every 0.8 m, transoms every 1.1 m
        float mxG = (0.5 - abs(fract(seen.z / 0.8) - 0.5)) * 0.8, myG = (0.5 - abs(fract(seen.w / 1.1) - 0.5)) * 1.1;
        float ironG = max(1.0 - clamp((mxG - 0.035) / aaG + 0.5, 0.0, 1.0), 1.0 - clamp((myG - 0.035) / aaG + 0.5, 0.0, 1.0)) * keepG;
        backCol = mix(vec3(0.3, 0.29, 0.27), vec3(0.12, 0.12, 0.12), ironG);
      }
      openCol = seen.x > 0.5 ? backCol : revealG * (0.55 + 0.4 * (1.0 - seen.y / depS));
      openRough = seen.x > 0.5 ? 0.3 : 0.8;
      openMetal = seen.x > 0.5 && !portico ? 0.45 : 0.0;
      float winIx = portico ? floor((uG + 1.75) / 3.5) : floor((uB + 2.25) / 4.5);
      openEmit = seen.x > 0.5 ? vec3(1.0, 0.76, 0.48) * (inW ? 0.08 + 0.12 * step(0.55, hash12(vec2(winIx, rowA) + seedRow)) : portico ? 0.06 + 0.9 * doorG : 0.2) * uNight : vec3(0.0);
      float glassG = max(openA, openW);
      cov = mix(0.3, glassG, farG);
`;

/**
 * A hall of exposed brick (its storeys' count -3, src/city/stationSites.ts): the Triennale's Palazzo dell'Arte, 1933.
 * Red brick in courses of 8.5 cm, each brick its own shade, the joints a paler mortar that gives way to its mean from
 * afar; a stone plinth to 0.9 m and a stone coping 0.5 m deep at the top. A tall window a bay, the bays laid by the
 * builder (round a curved end as along one wall): the ground storey's 2 by 4.4 m, 1.2 m up, and over it a storey every
 * 5.4 m from 7 m, its window 1.6 by 3 m; each in a stone frame with a sill, steel glazing bars in three rows. Lit warm
 * through at night.
 */
export const BRICK_HALL_WALL = /* glsl */ `
      // (the hall's height to the millimetre, as the plain walls': a hall of exactly 4 m, or one whose windows just fit,
      // read a hair over or under it pixel by pixel, and its windows came and went in patches)
      float yB = vFacade.y, topB = floor(vFacade.z * 1000.0 + 0.5) / 1000.0;
      float aaB = max(aaW, 1e-4), farB = 1.0 - smoothstep(0.7, 2.0, aaW), keepB = 1.0 - smoothstep(0.05, 0.25, aaW);
      float crsB = floor(yB / 0.085), cyB = fract(yB / 0.085) * 0.085;
      float bxB = (um + crsB * 0.14) / 0.28, jxB = fract(bxB) * 0.28;
      float fineB = 1.0 - smoothstep(0.008, 0.03, aaW);
      float jointB = max(1.0 - clamp((min(cyB, 0.085 - cyB) - 0.007) / aaB + 0.5, 0.0, 1.0), 1.0 - clamp((min(jxB, 0.28 - jxB) - 0.007) / aaB + 0.5, 0.0, 1.0)) * fineB;
      float shadeB = hash12(vec2(floor(bxB), crsB) + seedRow);
      wallCol = tint * mix(1.0, 0.82 + 0.3 * shadeB, fineB) * (0.94 + 0.08 * grain);
      wallCol = mix(wallCol, vec3(0.66, 0.61, 0.54) * (0.9 + 0.1 * grain), jointB * 0.6 + 0.12 * (1.0 - fineB));
      wallCol = mix(wallCol, wallCol * 0.74 + dirt * 0.05, (0.15 + 0.3 * age) * blot * 0.6);
      wallRough = 0.85;
      vec3 stoneB = vec3(0.8, 0.76, 0.68) * (0.92 + 0.08 * grain);
      float plinthB = 1.0 - smoothstep(0.9 - aaB, 0.9 + aaB, yB);
      float copeB = smoothstep(topB - 0.5 - aaB, topB - 0.5 + aaB, yB);
      wallCol = mix(wallCol, stoneB, max(plinthB, copeB));
      // the windows: one a bay, as the builder lays them (vFacade.x counts bays along the wall, or round a curved end
      // laid as one; vFac2.w a bay's width), none in a blind wall; which storey, and the window's box in it
      float bwB = vFac2.w > 0.5 ? vFac2.w : 5.0;
      float uB = (fract(vFacade.x) - 0.5) * bwB;
      bool groundB = yB < 7.0;
      float rowB = groundB ? 0.0 : floor((yB - 7.0) / 5.4) + 1.0;
      float baseB = groundB ? 0.0 : 7.0 + (rowB - 1.0) * 5.4;
      vec2 PB = vec2(uB, yB - baseB);
      vec2 ocB = groundB ? vec2(0.0, 3.4) : vec2(0.0, 2.5), ohB = groundB ? vec2(1.0, 2.2) : vec2(0.8, 1.5);
      float fitsB = step(baseB + ocB.y + ohB.y + 0.4, topB - 0.5) * step(4.0, topB) * step(-0.5, vFac2.w) * step(2.2, bwB);
      float openB = inRect(PB, ocB, ohB, aaB) * fitsB;
      float frameB = (inRect(PB, ocB, ohB + 0.18, aaB) - openB) * fitsB;
      float sillB = inRect(PB, vec2(0.0, ocB.y - ohB.y - 0.24), vec2(ohB.x + 0.3, 0.07), aaB) * fitsB;
      wallCol = mix(wallCol, stoneB, max(frameB, sillB));
      wallCol *= 1.0 - 0.3 * inRect(PB, vec2(0.0, ocB.y - ohB.y - 0.34), vec2(ohB.x + 0.3, 0.04), aaB) * fitsB;
      // in the window: dark glass behind steel bars, two across and three up
      vec2 gB = PB - ocB;
      float mxB = (0.5 - abs(fract(gB.x / (ohB.x * 2.0 / 3.0) + 0.5) - 0.5)) * (ohB.x * 2.0 / 3.0);
      float myB = (0.5 - abs(fract(gB.y / (ohB.y * 2.0 / 3.0) + 0.5) - 0.5)) * (ohB.y * 2.0 / 3.0);
      float barB = max(1.0 - clamp((mxB - 0.035) / aaB + 0.5, 0.0, 1.0), 1.0 - clamp((myB - 0.035) / aaB + 0.5, 0.0, 1.0)) * keepB;
      vec2 pidB = vec2(floor(vFacade.x), rowB) + seedRow;
      openCol = mix(vec3(0.13, 0.13, 0.135) * (0.9 + 0.2 * hash12(pidB)), vec3(0.06, 0.06, 0.06), barB);
      openRough = mix(0.12, 0.5, barB);
      openMetal = 0.4;
      openEmit = vec3(1.0, 0.8, 0.55) * (0.1 + 0.14 * step(0.5, hash12(pidB + 3.0))) * (1.0 - barB) * uNight;
      cov = mix(0.22 * fitsB, openB, farB);
`;
