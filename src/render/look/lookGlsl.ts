/**
 * Shader text for the packed material arrays (see lookTextures.ts). NOT YET WIRED IN and never compiled:
 * written while another sitting held the browser. WebGL 2 (sampler2DArray, textureGrad).
 *
 * `lookHex`: one material layer laid without a repeat the eye can follow. The plane is cut into a hexagon
 * lattice; each lattice point carries its own offset into the picture, and a fragment blends the three nearest
 * (after Mikkelsen, Practical Real-Time Hex-Tiling, JCGT 2022). Three reads per texture instead of one, with
 * the picture's own derivatives so the seams between offsets do not pick the wrong mip. Offsets only, no turn:
 * setts, slabs, tiles and shutters keep their direction.
 * `lookOne`: the same layer read once, for surfaces far enough away that a repeat cannot be followed.
 */
export const LOOK_GLSL = /* glsl */ `
  struct LookSample { vec3 color; float height; vec3 normal; float rough; float aux; };

  vec2 lookHash2(ivec2 p) {
    vec2 q = vec2(p);
    vec3 a = fract(vec3(q.xyx) * vec3(0.1031, 0.1030, 0.0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.xx + a.yz) * a.zy);
  }
  LookSample lookUnpack(vec4 c, vec4 n) {
    LookSample s;
    s.color = c.rgb; s.height = c.a;
    vec2 xy = n.rg * 2.0 - 1.0;
    s.normal = vec3(xy, sqrt(max(1.0 - dot(xy, xy), 0.0)));
    s.rough = n.b; s.aux = n.a;
    return s;
  }
  LookSample lookOne(sampler2DArray texC, sampler2DArray texN, vec2 uv, float layer) {
    return lookUnpack(texture(texC, vec3(uv, layer)), texture(texN, vec3(uv, layer)));
  }
  // uv in repeats of the picture; sharp: 1 blends softly, 8 keeps each patch nearly whole (stone wants it high)
  LookSample lookHex(sampler2DArray texC, sampler2DArray texN, vec2 uv, float layer, float sharp) {
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    // (a lattice cell is about a third of a repeat across)
    vec2 st = uv * 3.4641016;
    vec2 sk = vec2(st.x - 0.57735027 * st.y, 1.15470054 * st.y);
    ivec2 base = ivec2(floor(sk));
    vec3 t = vec3(fract(sk), 0.0);
    t.z = 1.0 - t.x - t.y;
    float s = step(0.0, -t.z), s2 = 2.0 * s - 1.0;
    vec3 w = vec3(-t.z * s2, s - t.y * s2, s - t.x * s2);
    int si = int(s);
    ivec2 v1 = base + ivec2(si, si), v2 = base + ivec2(si, 1 - si), v3 = base + ivec2(1 - si, si);
    vec2 u1 = uv + lookHash2(v1), u2 = uv + lookHash2(v2), u3 = uv + lookHash2(v3);
    w = pow(w, vec3(sharp));
    w /= w.x + w.y + w.z;
    vec4 c = w.x * textureGrad(texC, vec3(u1, layer), dx, dy) + w.y * textureGrad(texC, vec3(u2, layer), dx, dy) + w.z * textureGrad(texC, vec3(u3, layer), dx, dy);
    vec4 n = w.x * textureGrad(texN, vec3(u1, layer), dx, dy) + w.y * textureGrad(texN, vec3(u2, layer), dx, dy) + w.z * textureGrad(texN, vec3(u3, layer), dx, dy);
    return lookUnpack(c, n);
  }
  // b over a where b stands higher: the border between two materials follows their relief (mortar fills the
  // joints first, tarmac laps round the stones) instead of a straight fade. t: 0 all a .. 1 all b
  LookSample lookBlend(LookSample a, LookSample b, float t, float soft) {
    float ha = a.height + (1.0 - t), hb = b.height + t;
    float top = max(ha, hb) - soft;
    float wa = max(ha - top, 0.0), wb = max(hb - top, 0.0);
    float k = wb / (wa + wb);
    LookSample s;
    s.color = mix(a.color, b.color, k); s.height = mix(a.height, b.height, k);
    s.normal = normalize(mix(a.normal, b.normal, k)); s.rough = mix(a.rough, b.rough, k); s.aux = mix(a.aux, b.aux, k);
    return s;
  }
  // a layer's colour bound to the city's palette: the picture gives the variation round its own mean
  // (mean: the layer's mean colour from look.json), the palette gives the colour. keep: how much of the
  // picture's own hue stays (0 tone only .. 1 the photograph as it is)
  vec3 lookTint(vec3 color, vec3 mean, vec3 palette, float keep) {
    float l = dot(color, vec3(0.2126, 0.7152, 0.0722)) / max(dot(mean, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
    return mix(palette * l, palette * color / max(mean, vec3(1e-3)), keep);
  }
  // a decal: p in metres from the decal's centre, already turned to its axes; size in metres. Returns colour
  // times coverage in rgb and coverage in a (lay it as under * (1.0 - a) + rgb); n.rg the normal's x,y,
  // n.b roughness, n.a metal. Nothing is read outside the decal's square.
  vec4 lookDecal(sampler2DArray texC, sampler2DArray texN, vec2 p, float size, float layer, out vec4 n) {
    vec2 uv = p / size + 0.5;
    vec2 dx = dFdx(p) / size, dy = dFdy(p) / size;
    n = vec4(0.5, 0.5, 1.0, 0.0);
    if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return vec4(0.0);
    n = textureGrad(texN, vec3(uv, layer), dx, dy);
    return textureGrad(texC, vec3(uv, layer), dx, dy);
  }
`;
