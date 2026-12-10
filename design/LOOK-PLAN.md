# Corso: the look plan

Phase A, 2026-12-10. Written without the app running: another sitting held the browser, so nothing here was
seen live, nothing was measured in the app, and no shader in `src/render/look/` has been compiled. Every cost
below is arithmetic from the source and is marked as such. DIRECTION.md stays the record of what is built; this
file is the audit of how it looks, the references, the plan, and what is prepared for it.

The owner, today: "Fix the world too, improve it, make it more real, download anything you need, all to the
awwwards and game dev standards." Before that: "still ugly", "graphics are still horrible".

## 1. Audit

Frames opened at full size for this audit: `review/c1-a.jpg`, `c1-t.jpg`, `c1-far.jpg`, `c1-s.jpg`, `c1-h.jpg`,
`c1-z.jpg`, `c1-m.jpg`, `r1-arrow.jpg`, `p7-tree-t2.jpg`, `p6b-n.jpg` (night, half size), and the sheets
`c1-sh-compare.jpg`, `c1-mzd-compare.jpg`. Not opened: `c1-d.jpg` (seen only in the sheet), every `p5*`, the
other `p6*`, `r1-*` and `p7-*` frames. Display values below are 8-bit sRGB read from the saved JPEGs
(mean of a rectangle), not from the app.

### 1.1 The five things that make it look fake, worst first

1. **The values are wrong before any surface is.** All figures are display values read from the saved frames
   (each rectangle was cropped and looked at), not scene light. The roadway has two states and neither is
   tarmac. Away from the sun it is near black whether lit or not: 32,30,26 in the sun at Z and 14,13,10 in the
   car's shadow beside it; 31,30,26 under the trees at A; 18,18,16 at T, where 60% of the frame sits under a
   fifth of the range and the black parked car has no shape. That is 0.6 to 1.5% of the display's linear
   range for a surface that should sit near 10 to 15% in sun. Toward the sun it flips to a warm tan sheet
   (122,101,73 at H, 163,142,118 far down A) with the car's shadow at 14,13,11 on it: thirty to one. Where
   the step can be read on one surface it is not the fault: 3.3:1 on the tarmac at Z, 5.4:1 on the setts at S.
   The level and the glare are. Everything is also warm: the frame mean of `c1-a` is 66,59,42, the sky in
   `c1-s` is 176,184,181 (grey-green, not blue), a zebra's white is 139,127,107, a pavement 75,62,42 (khaki),
   sunlit setts 128,80,24 (orange). Shade is never cool, so the sun never reads as warm.
   Mechanism: candidates read from the source, their shares not established (that needs the app). The
   binder albedo is 0.076 (`ROAD.uRoadA`) and the two photographed tarmac sets are darker still and brown.
   AgX already holds a contrast curve and the grade adds 1.27 on top with a knee at 0.16 (`looks.ts`), which
   presses whatever is dark toward black. The ambient is a hemisphere light (`stage.ts:25`; `sera`: sky
   `b2c6e4` at 1.05, ground `80786c`) against a sun of 7.2, about 3.0 on level ground, patched by a 1.8 times
   lift on the roadway (`ROAD.uSkyFill`) and a 2.2 times lift of the environment (`stage.ts:48`); by those
   constants the lights alone do not explain the blackness, so the tone chain and the albedo are the first
   suspects. The tan sheet toward the sun is the mirror term plus the haze glow on a dark surface. The warm
   cast has three sources pushing one way: the sun colour (`ffd9ae`), the ground bounce colour, the grade.
   A real Milan street in winter sun: tarmac is a mid-dark grey in sun and a readable blue-grey in shade,
   with patches visible in both; toward the sun it brightens and keeps its texture; the sunlit side of the
   street is cream, not orange.
2. **The ground has no material at the distance the camera sees it.** From the follow camera the nearest
   ground is about 8 m away, where a pixel covers some 7 mm, and most of the frame is 15 to 60 m away. The
   tarmac's detail is finer than that, so what is left is view-aligned streaking (`c1-a`, `c1-t`, `c1-h`: the
   known anisotropic smear of grain under a pixel) on a single tone. Nothing sits at the scale that reads at
   20 m: patches a metre across, trench scars, darker wheel paths, pale drying edges, stains. Setts at S
   (`c1-s`) are orange (128,80,24 in sun) and their fans read about a car wide: the set in use
   (`patterned_cobblestone`, 2.5 m by its source) is laid at 3.3 m a repeat, a third too large, and its colour
   is a yellow-brown country stone. Kerbs are a flat near-white band with a painted joint
   (`c1-a`, `c1-z`); the pavements are one blank khaki plane with nothing on them (`c1-z`, `r1-arrow`); the
   tram bed (`c1-h`) is clean bands with no stone edge to the rail.
   A real street: porphyry cubes of 6 to 10 cm in arcs about a metre wide, violet-red to grey-brown, dark
   joints, polished on the wheel lines; granite kerbs 25 to 30 cm wide, mid-grey, stepped, chipped, with a
   dark gutter line at their foot; pavements of poured asphalt with patches, chewing gum, cut trenches and
   tree pits, or long granite slabs in the centre; rails in a concrete or granite band with tar joints.
3. **House fronts are clean, flat and all of one make.** The plaster is one saturated tone per house with fine
   grain only (`c1-t`: the yellow front reads 70,61,48 in shade, nearly the same hue as the road); there is no
   staining at the scale of a storey, no darker foot, no streak that reads at 30 m, no repair. The bugnato is a
   printed pattern: joints are drawn and shaded but the courses do not catch light as relief (`c1-t`, `c1-h`).
   Glass is a grey panel (`c1-h`, the shop windows on the right: no sky, no street, no depth), and the rooms
   behind shop glass are blocks of flat colour (`c1-t`, the two shops right of centre; `p7-tree-t2`). Every
   block is the same kit at the same age, so a street reads as generated (`c1-z`, `c1-s`).
   A real 1900s Milan front: ochre or cream render faded unevenly, grey to a metre above the pavement from
   splash and damp, dark runs under every sill and balcony slab, a base in stone or cement courses with real
   shadow in the joints, shutters in three or four states, dark glass that carries the bright side of the
   street and the sky, shops with deep lit rooms, signs, stickers, roller shutters with graffiti and rust.
4. **From above and far away it is a model.** `c1-far`: every roof is the same salmon at the same age, lit flat;
   the horizon is a cut-out band with a hard pale edge; the haze does not deepen with distance in steps the eye
   can follow. `c1-m`: the roof tiles alias into a moire and are drawn several times too large. Tree crowns
   carry white speckle (already on pass 8's list).
   A real roofscape: coppi in three or four clays, darkened by soot and lichen toward the north side, pale
   mortar ridges, flat roofs, terraces, zinc, skylights, aerials; distance turns it blue-grey in layers.
5. **The street is empty and nothing sits on it.** Cars in shade have no dark contact under them (`c1-t`: the
   red and black cars float; in `c1-a` the parked row has no shadow line at the kerb), paint is flat plastic,
   and between the trees there is nothing: no signs, bins, bicycles, scooters, posts, people or leaves
   (`c1-a`, `c1-z`, `r1-arrow`). Night (`p6b-n`) is near black with lit windows only.

### 1.2 By subject

| Subject | What reads as fake | Why (mechanism) | What the real street has |
|---|---|---|---|
| **Facades: plaster** | One flat saturated tone per house; yellow goes mustard-brown in shade | Colour from the palette times a fine grain (`facadeMaterial.ts:137`: the photo set gives grain only, two fetches); the ageing terms are low-contrast noise; no mask at storey scale; the frame's warm cast | Render faded and patched, 10 to 20% tone drift across a front, darker and greyer below 1.2 m, streaks under sills |
| **Facades: base** | Bugnato looks printed | Joints are drawn analytically with a shade term; no height, no parallax, no self-shadow; same stone colour as trim | Courses 30 to 45 cm with 2 to 4 cm chamfered joints in shadow; stone or grey cement, dirtier than the wall |
| **Facades: windows** | Grey panes; no depth from the follow camera | The pane mirrors the sky only where its ray clears the roofs, else a dark grey (`:426`, `:429`); the probe's reflection is damped by `gEnv`; reveals are shallow | Dark glass with a bright, slightly wavy image of the far side; reveals 25 to 40 cm; curtains, blinds |
| **Facades: shops** | Coloured blocks behind glass | The room is ray-boxed and its stock is hashed colour cells (`:385` to `:410`) | Deep lit rooms, shelves, counters, lamps, a person; glass with lettering and stickers |
| **Tarmac** | Black slab with streaks; warm tan in sun | Albedo 0.076; detail only under a pixel; wear terms (`roadLayer.ts`) subtle and matt; anisotropic sampling of grain | Grey 0.10 to 0.14, patched, trenched, cracked and sealed, polished in the wheel paths, paler at the edges |
| **Setts** | Orange, fans a third too large | `patterned_cobblestone` (2.5 m) at 3.3 m a repeat, its yellow-brown colour kept at 72%, under a warm sun and grade | Porphyry cubes 6 to 10 cm, arcs about 1 m wide, violet-red-grey; granite cubes greyer |
| **Pavements** | Blank khaki planes | One procedural tone (`yard()`), no layer at human scale, no objects | Poured asphalt with patches and gum, or granite slabs; tree pits, covers, drop kerbs |
| **Kerbs** | White painted band | Flat albedo near 0.6, a drawn joint, no step face detail | Grey granite 25 to 30 cm wide, joints every 1 to 1.5 m, chipped arris, dirty gutter |
| **Markings** | Worn evenly, some too clean (`c1-z` zebra) | One wear function for all paint | Worn in the wheel paths, bright at the edges, over-painted, yellow temporary lines |
| **Tram track** | Clean stripes, mirror-bright rail | Rail as a painted metal band; no groove, no setts or concrete edge detail | Grooved rail (head about 56 mm, groove 36 mm), tar joint, setts or concrete band, rust in the groove |
| **Sun and shade** | Ground near black in sun and shade alike, 30:1 toward the sun; soft, blobby tree shadow | Level and tone chain (1.1, item 1); one 4096 map fitted to a wide area | A step of about 4:1 to 6:1 at a readable level; crisp near, soft far; leaf shadow dappled |
| **Ambient and sky** | Shade is warm and dead; sky grey-green | Hemisphere light, not the sky; one colour up, one down; warm grade | Blue skylight in shade, warm bounce from the sunlit side; sky blue at zenith, pale at the horizon |
| **Reflections** | Glass and car paint dull | Probe damped, roughness high, few glossy surfaces | Glass, paint, rails, wet patches carry the bright side |
| **Grade** | Crushed, low-key, olive | AgX plus contrast 1.27 plus knee; warmth | Open shadows, neutral greys, colour in the facades only |
| **Atmosphere** | Flat veil, cut-out horizon | Depth haze of one colour; skyline band drawn against the sky | Haze brightest toward the sun, bluer away from it; far blocks lose contrast in steps |
| **Trees** (pass 8 owns the files) | Bark is camouflage at high contrast; crowns speckle white far away; shadow is a blob | Bark plates as a two-tone mask; alpha-tested leaves under mip bias; shadow map texel | Plane bark in soft olive, cream and grey; a dappled shade |
| **Street furniture** | Almost none; bollards only | Few kinds, sparse rules | Signs, parking meters, bins, bicycles, scooters, panettoni, kiosks, lamp posts with boxes |
| **Vehicles** | Flat paint, no contact shadow, float in shade | No clearcoat, ambient occlusion radius tuned to buildings, shadow map too coarse under a car | Clearcoat with the sky in it, black contact under the sills, dirt on the lower panels |

## 2. References

Links only; no reference picture is stored in the repository or shipped. The Commons categories were checked
to exist; their pictures were not opened one by one, so each note says what to look for there.

### 2.1 Milan

- Viali and bastioni with plane trees:
  [Bastioni di Porta Venezia](https://commons.wikimedia.org/wiki/Category:Bastioni_di_Porta_Venezia_%28Milan%29),
  [Viale Monte Nero](https://commons.wikimedia.org/wiki/Category:Viale_Monte_Nero_%28Milan%29),
  [Viale Bianca Maria](https://commons.wikimedia.org/wiki/Category:Viale_Bianca_Maria_%28Milan%29),
  [Viale Vittorio Veneto](https://commons.wikimedia.org/wiki/Category:Viale_Vittorio_Veneto_%28Milan%29),
  [Viale Luigi Majno](https://en.wikipedia.org/wiki/Viale_Luigi_Majno): section of the avenue, rows, parked
  cars under the trees, the light under the canopy.
- 1900s fronts: [Art Nouveau architecture in Milan](https://commons.wikimedia.org/wiki/Category:Art_Nouveau_architecture_in_Milan),
  [Balconies in Milan](https://commons.wikimedia.org/wiki/Category:Balconies_in_Milan),
  [Casa di ringhiera](https://commons.wikimedia.org/wiki/Category:Casa_di_ringhiera),
  [Rustication in Italy](https://commons.wikimedia.org/wiki/Category:Rustication_%28architecture%29_in_Italy),
  [Bugnato](https://it.wikipedia.org/wiki/Bugnato), [Liberty a Milano](https://it.wikipedia.org/wiki/Liberty_a_Milano),
  [Window shutters in Lombardy](https://commons.wikimedia.org/wiki/Category:Window_shutters_in_Lombardy):
  plaster colours and their ageing, the base, ironwork, shutters.
- Setts, masselli, slabs, kerbs: [Sett-paved streets in Milan](https://commons.wikimedia.org/wiki/Category:Sett-paved_streets_in_Milan),
  [Via Dante](https://commons.wikimedia.org/wiki/Category:Via_Dante_%28Milan%29),
  [Corso di Porta Ticinese](https://commons.wikimedia.org/wiki/Category:Corso_di_Porta_Ticinese_%28Milan%29),
  [Piazza della Scala](https://commons.wikimedia.org/wiki/Category:Piazza_della_Scala_%28Milan%29),
  [Pavé](https://it.wikipedia.org/wiki/Pav%C3%A9), [Cordolo](https://it.wikipedia.org/wiki/Cordolo),
  [Domus on the removal of Milan's pavé](https://www.domusweb.it/en/news/2024/11/21/cobblestones-replacement-streets-milan-red-concrete.html),
  [setts and cubes, laying in fans](https://pavingexpert.com/setts01).
- Tram track in paving: [Tram tracks in Milan](https://commons.wikimedia.org/wiki/Category:Tram_tracks_in_Milan),
  [Trams in Corso Magenta](https://commons.wikimedia.org/wiki/Category:Trams_in_Corso_Magenta_%28Milan%29),
  [Via Torino](https://commons.wikimedia.org/wiki/Category:Via_Torino_%28Milan%29),
  [Rete tranviaria di Milano](https://it.wikipedia.org/wiki/Rete_tranviaria_di_Milano),
  [grooved rail profiles](https://rails.arcelormittal.com/profiles/tram-rails/).
- Tarmac, covers, markings: [Manhole covers in Milan](https://commons.wikimedia.org/wiki/Category:Manhole_covers_in_Milan),
  [Patched asphalt roads](https://commons.wikimedia.org/wiki/Category:Patched_asphalt_roads) (not Milan),
  [Road markings in Italy](https://commons.wikimedia.org/wiki/Category:Road_markings_in_Italy),
  [Parking road markings in Italy](https://commons.wikimedia.org/wiki/Category:Parking_road_markings_in_Italy).
- Furniture: [Street furniture in Milan](https://commons.wikimedia.org/wiki/Category:Street_furniture_in_Milan),
  [Drinking fountains in Milan](https://commons.wikimedia.org/wiki/Category:Drinking_fountains_in_Milan),
  [Street lights in Milan](https://commons.wikimedia.org/wiki/Category:Street_lights_in_Milan),
  [Tram stops in Milan](https://commons.wikimedia.org/wiki/Category:Tram_stops_in_Milan),
  [Kiosks in Milan](https://commons.wikimedia.org/wiki/Category:Kiosks_in_Milan),
  [Bikemi](https://commons.wikimedia.org/wiki/Category:Bikemi_Milano),
  [Traffic bollards in Italy](https://commons.wikimedia.org/wiki/Category:Traffic_bollards_in_Italy),
  [Domus on Milan's benches and the panettone](https://www.domusweb.it/en/news/gallery/2019/11/29/urban-inventory-the-iconic-benches-of-milan.html).

Sizes a source states (and how good the source is): porphyry cubes in classes 4/6, 6/8, 8/10, 10/12 cm, 6/8
and up under traffic (producers' pages); fan radius about ten cube widths (a British rule of thumb, no Italian
source found); Milan granite kerbs 12 to 20 cm by 25 to 27 cm in section (a price list quoting the city's 2017
list, read from a search summary only); masselli about 30 by 50 cm and 20 cm thick (a newspaper); tram gauge
1445 mm (it.wikipedia); grooved rail 60R1 head 55 to 56 mm, groove 36 mm (the maker's table; nothing ties that
profile to Milan). Not found: the exposed height of a Milan kerb, the panettone's dimensions.

### 2.2 Techniques

- Interior mapping: [van Dongen 2008](https://www.proun-game.com/Oogst3D/CODING/InteriorMapping/InteriorMapping.pdf),
  [his 2018 note](https://joostdevblog.blogspot.com/2018/09/interior-mapping-real-rooms-without.html),
  [Forza Horizon 4's window shader](https://www.gamedeveloper.com/design/game-tech-deep-dive-a-window-into-playground-games-latest-shader-development)
  (pre-rendered rooms in atlases, layers per window, a flat fallback far away).
- Tiling: [Mikkelsen, Practical Real-Time Hex-Tiling](https://jcgt.org/published/0011/03/05/) and
  [its demo](https://github.com/mmikk/hextile-demo), [Heitz and Neyret 2018](https://hal.science/hal-01824773),
  [Burley 2019](https://jcgt.org/published/0008/04/02/), [Quilez on texture repetition](https://iquilezles.org/articles/texturerepetition/).
- Macro variation and terrain layering: [Ghost Recon Wildlands terrain](https://www.gdcvault.com/play/1024029/-Ghost-Recon-Wildlands-Terrain),
  [Far Cry 5 terrain](https://www.gdcvault.com/play/1025480/Terrain-Rendering-in-Far-Cry).
- Decals in a forward renderer: [id Tech 6, The devil is in the details](https://www.advances.realtimerendering.com/s2016/Siggraph2016_idTech6.pdf),
  [MJP on decals](https://therealmjp.github.io/posts/bindless-texturing-for-deferred-rendering-and-decals/).
- Parallax: [Tatarchuk 2006](https://www.advances.realtimerendering.com/s2006/Tatarchuk-POM.pdf).
- Shadows: [Cascaded Shadow Maps](https://learn.microsoft.com/en-us/windows/win32/dxtecharts/cascaded-shadow-maps),
  [three.js CSM example](https://threejs.org/examples/webgl_shadowmap_csm.html),
  [Bend Studio's screen-space shadows](https://www.bendstudio.com/blog/inside-bend-screen-space-shadows/).
- Sky and ambient: [PMREMGenerator](https://threejs.org/docs/pages/PMREMGenerator.html),
  [Hosek and Wilkie](https://cgg.mff.cuni.cz/projects/SkylightModelling/),
  [Preetham 1999](https://courses.cs.duke.edu/fall01/cps124/resources/p91-preetham.pdf),
  [Forza Horizon 3's skies](https://www.gdcvault.com/play/1024091/Shoot-for-the-Sky-The).
- Tone: [AgX](https://github.com/sobotka/AgX), [Khronos PBR Neutral](https://github.com/KhronosGroup/ToneMapping),
  [ACES](https://github.com/aces-aswf/aces-core).
- Air: [Hillaire 2020](https://diglib.eg.org/items/8a3e5350-18b3-46bd-9274-3add5af88c75) and
  [its slides](https://blog.selfshadow.com/publications/s2020-shading-course/hillaire/s2020_pbs_hillaire_slides.pdf),
  [Quilez on fog](https://iquilezles.org/articles/fog/).
- Temporal anti-aliasing: [Karis 2014](https://de45xmedrsdbp.cloudfront.net/Resources/files/TemporalAA_small-59732822.pdf),
  [pmndrs postprocessing](https://github.com/pmndrs/postprocessing), [realism-effects](https://github.com/0beqz/realism-effects).
- Compressed textures: [KTX-Software](https://github.com/KhronosGroup/KTX-Software/releases),
  [`ktx create`](https://github.khronos.org/KTX-Software/ktxtools/ktx_create.html),
  [KTX Artist Guide](https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md),
  [KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html),
  [CompressedArrayTexture](https://threejs.org/docs/pages/CompressedArrayTexture.html).
- The bar, cities built by rule: [Procedurally Crafting Manhattan for Marvel's Spider-Man](https://gdcvault.com/play/1025765),
  [city building in The Division](https://80.lv/articles/division-pt-1),
  [Building Blocks: Artist Driven Procedural Buildings](https://gdcvault.com/play/1012219/Building-Blocks-Artist-Driven-Procedural).

## 3. The plan

Three facts from DIRECTION.md 9.4j shape the ranking. Draw calls, not triangles, are the likely bound (624 in
the scene pass at A, 274 in the shadow pass), so changes that live inside the existing ground, road-layer and
wall shaders come first: they add no draw. The ground material already binds nine photo samplers besides the
shadow map and the environment, and sixteen is the floor a WebGL 2 device guarantees, so more ground materials
means texture arrays, not more samplers. And the drive still hitches, so nothing here may decode a picture or
build mips on the main thread.

Costs: "fetches" are texture reads per fragment on the surface named, counted from the source as it stands
and from the new shader text; memory is texels times bytes times 1.33 for the mip chain, with BC7 at 1 byte a
texel; none of it measured.

| # | Change | Technique | What it fixes (1.1) | Cost, estimated |
|---|---|---|---|---|
| 1 | **Values first**: the sky as the ambient, the sun to sky ratio of a real clear winter day, measured albedos, the grade re-tuned | Image-based ambient from the sky the app already computes and prefilters (`stage.ts:337`), in place of the hemisphere light and the two lifts; working albedo targets (from general practice, no source cited here; to be checked against a chart): tarmac 0.10 to 0.14, porphyry 0.14 to 0.20, granite 0.30 to 0.40, ochre render 0.42 to 0.52, cream 0.55 to 0.65, worn paint 0.55; AgX kept, grade contrast down toward 1.08, warmth to 0, shade left cool; working targets read off a frame: sunlit tarmac at 10 to 15% of the display's linear range, ground sun to shade about 4:1 to 6:1, a grey card at 45 to 50% | 1 | No draw, no sampler, no texture. One light fewer per fragment. Files: `looks.ts`, the look-applying part of `stage.ts`, constants in `streetMaterial.ts` |
| 2 | **The ground as real materials at the scale the camera sees** | Ten photographed layers in two texture arrays (colour + height, normal + roughness + occlusion), hex tiling so no repeat can be followed, height-blended borders between materials, a macro layer every 10 to 40 m (patches, sections, drying) from the cracked and fresh tarmac layers, colour still bound to the palette through each layer's stored mean | 2 | No draw. Samplers 9 down to 2. Fetches on tarmac: 9 now (two placements of three maps, two mean lookups, one weathering) to 8 (hex tiling 3 x 2, macro layer 1 x 2). Memory: 50 MB now (9 maps of 1024 squared as RGBA8) to 28 MB (2 arrays of 10 layers, BC7); file size on disk in section 4 |
| 3 | **Decals in the road layer**: covers, grates, broken tarmac, and by rule oil, gum, leaf litter | The road layer already places covers and drains by hash along the street; each becomes a lookup into a 9-layer decal array (colour + coverage, normal + roughness + metal) inside the same blended ribbon | 2, 5 | No draw. 2 samplers on the road layer. 2 fetches only inside a decal's cell (a branch), 0 elsewhere. 6 MB |
| 4 | **Wall grime by mask, plaster by house** | One mask texture (rain streaks, rising damp, blotches) mapped by storey and bay so runs start under sills and slabs and damp stands at the foot; eleven building layers in two arrays so each house draws its render, base stone, roller shutter and roof from its own layer; base and trim take real stone | 3 | No draw. Samplers on walls 6 down to 3. Fetches on plaster: 5 now to about 7 (hex 3 x 2 near, 1 x 2 far, + 1 mask). Memory: 33 MB now to 31 MB for arrays + 1.4 MB mask |
| 5 | **Kerbs, gutters, pavement detail** | Granite layer on the kerb with joints by length along it, a dark gutter line and a dirt fade at its foot, pavement asphalt layer with patches and trench scars; tree pits as earth | 2 | No draw; inside #2's arrays. Visual geometry only, no drivable vertex |
| 6 | **Bugnato and cornices as relief** | Parallax from the height function the shader already has for the courses (one extra evaluation), self-shadow of the joint from the sun's direction in tangent space; real relief stays for the nearest houses | 3 | No draw, no texture. A few arithmetic ops on the base storey only |
| 7 | **Glass that mirrors the street; shops as rooms** | Glass: full probe reflection with Fresnel, a slight ripple per pane, the interior darkened by it. Shops: interior mapping with pre-rendered rooms (an atlas of six to eight rooms baked in Blender: back wall, side walls, floor, ceiling as one cross image each), a counter layer in front, lit at night | 3 | No draw. 1 sampler, 1 fetch inside a shop opening. Atlas 2048 x 1024, 2.8 MB. Not yet baked |
| 8 | **Roofs** | Two tile layers from #4's arrays at the true 20 cm lap, roughness raised in the far mips so tiles turn matt instead of glittering, a soot and lichen mask by slope direction, tone by roof over a wider range, ridges | 4 | No draw; in #4's arrays. The moire should go with the baked mips; to be confirmed on `c1-m`'s view |
| 9 | **Contact**: cars and props sit on the ground | An analytic soft shadow under each car in the road layer or one instanced quad per car kind; ambient occlusion radius for the street scale | 5 | 0 or 1 draw; no texture |
| 10 | **Air** | The existing depth haze given a sun-side glow and a cool far side, a height term, the skyline band faded into it | 4 | No draw; a few ops in the existing full-screen pass |
| 11 | **Street life by rule** (DIRECTION.md 9.5 step 2) | Instanced props: signs, bins, bicycles, scooters, panettoni, parking meters | 5 | One draw per kind per cell: this is the only item that adds calls, so it waits for pass 8's budget |
| 12 | **Shadows** | First the cheap part: fit the one map to the view, stabilise it, a blocker-distance blur so near shadows are crisp. Cascades only if that fails | 1 | Cascades would repeat the shadow pass (274 calls at A) per cascade and need every chained `onBeforeCompile` material patched; ranked low for that reason. A far cascade redrawn every fourth frame is the fallback |
| 13 | **Temporal anti-aliasing** | Jittered projection, history with neighbourhood clamp, velocity for cars | 2 (the streaking) | A full-screen pass and a velocity target; `stage.ts`'s frame loop belongs to pass 8. Ranked last: #2 and #8 remove most of what it would hide |

Not in the table because it is infrastructure: **KTX2** (UASTC + Zstandard, mips inside the file, transcoded off
the main thread by three's own loader and the transcoder that ships in `node_modules/three`). It is what makes
#2 to #4 possible within the sampler floor, cuts their memory to a quarter of RGBA8, and takes JPEG decoding
and mip building off the main thread, which is where pass 8 is hunting hitches.

A fixed HDRI is not used as the ambient: the director cuts between suns, and a photograph of one sky would not
follow. The computed sky stays the source, to be calibrated against published daylight figures (none is cited here yet).

Trees are pass 8's (speckle, bark tone, level-of-detail fades). What the look needs from them is in 1.2.

## 4. What is prepared

See `public/textures/CREDITS.md` for every downloaded file. Tools: `tools/look/fetch-assets.mjs` (downloads the
sets listed in `tools/look/assets.json` to `models/textures-src/`, outside the build),
`tools/look/build-textures.mjs` (packs them), `tools/look/write-credits.mjs` (writes the credits file from the
download log). The encoder is the Khronos `ktx` tool 4.4.2, unpacked (not installed) beside the repository
with the image library `sharp`, in `../_milano-look-tools`; nothing was added to this project's `package.json`
or `node_modules`.

### 4.1 Downloads

74 files, 279.6 MB, all CC0: 57 from Poly Haven (18 sets, 108.2 MB; each checked against the md5 its index
gives) and 17 archives from ambientCG (171.4 MB). They sit in `models/textures-src/` (ignored, not in the
build). Chosen from the two sites' indexes by looking at each preview, then at each colour map after download.
Tools: KTX-Software 4.4.2 (6.1 MB) and `sharp` (20 MB installed), outside the repository. Nothing at 4K: at the
follow camera's nearest ground a pixel covers about 7 mm and a 1024 layer over 2 m gives 2 mm, so 2K sources
packed at 1024 are already finer than the screen; a street-level camera closer than 3 m would be the case for
a 2048 ground array (same script, one number).

### 4.2 Built (`public/textures/look/`, 46.4 MB, every file validated by `ktx validate`)

| File | What | On disk | On the GPU as BC7 (computed) |
|---|---|---|---|
| `ground_c.ktx2`, `ground_n.ktx2` | 10 layers, 1024 | 10.8 + 10.7 MB | 27.9 MB |
| `building_c.ktx2`, `building_n.ktx2` | 11 layers, 1024 | 10.3 + 10.4 MB | 30.7 MB |
| `decal_c.ktx2`, `decal_n.ktx2` | 9 layers, 512 | 1.5 + 1.6 MB | 6.3 MB |
| `grime.ktx2` | 4 masks, 1024 | 1.0 MB | 1.4 MB |
| `look.json` | layer names, repeat in metres, mean colour, mean roughness | | |

Looked at after encoding (a layer and a mip of each array, transcoded back to pictures): setts and their
normals, the granite, the cracked tarmac at mip 2, the slab normals at mip 3, the stained render, the roof
normals at mip 4, two covers, a break (colour, coverage and both laid over grey), the grate's normal layer, the
masks at levels 0, 5, 6 and 9 (the damp reaches the last row at each). They decode as packed. Not looked at: every other
layer and level; anything in the app.

| # | Layer | Set | Repeat, m | Mean colour (linear) / roughness |
|---|---|---|---|---|
| **ground** | | | | |
| 0 | tarmac_fine | asphalt_03 | 2.05 | 0.085, 0.058, 0.040 / 0.79 |
| 1 | tarmac_worn | worn_asphalt | 2 | 0.065, 0.042, 0.029 / 0.88 |
| 2 | tarmac_cracked | asphalt_02 | 3 | 0.112, 0.110, 0.098 / 0.77 |
| 3 | tarmac_fresh | asphalt_track | 2 | 0.017, 0.013, 0.013 / 0.83 |
| 4 | pavement_asphalt | asphalt_06 | 3 | 0.310, 0.269, 0.215 / 0.57 |
| 5 | yard_concrete | gravel_concrete_03 | 2.1 | 0.104, 0.104, 0.088 / 0.86 |
| 6 | setts_porphyry | PavingStones050 | 1.45 (est.) | 0.148, 0.118, 0.102 / 0.70 |
| 7 | setts_grey | PavingStones048 | 1.55 (est.) | 0.194, 0.183, 0.163 / 0.73 |
| 8 | slabs_granite | PavingStones128 | 2.4 (est.) | 0.361, 0.337, 0.278 / 0.53 |
| 9 | granite_grain | Granite002A | 1 (est.) | 0.490, 0.469, 0.444 / 0.02 |
| **building** | | | | |
| 0 | render_smooth | beige_wall_001 | 3 | 0.340, 0.262, 0.188 / 0.62 |
| 1 | render_old | yellow_plaster_02 | 2 | 0.137, 0.098, 0.058 / 0.88 |
| 2 | render_painted | painted_plaster_wall | 2 | 0.407, 0.366, 0.351 / 0.92 |
| 3 | render_fallen | worn_plaster_wall | 1.8 | 0.184, 0.157, 0.113 / 0.97 |
| 4 | render_stained | concrete_wall_003 | 3 | 0.634, 0.499, 0.359 / 0.62 |
| 5 | stone_base | granite_tile_03 | 1.8 | 0.132, 0.107, 0.087 / 0.90 |
| 6 | shutter_roller | painted_metal_shutter | 2 | 0.218, 0.231, 0.242 / 0.63 |
| 7 | shutter_roller_dark | worn_shutter | 1.37 | 0.057, 0.047, 0.038 / 0.73 |
| 8 | wood | wood_shutter | 1 | 0.190, 0.069, 0.019 / 0.85 |
| 9 | coppi | clay_roof_tiles_02 | 2.5 | 0.311, 0.086, 0.027 / 0.92 |
| 10 | coppi_old | roof_09 | 4 | 0.256, 0.187, 0.131 / 0.75 |
| **decal** | | | | |
| 0 to 4 | cover_round_cast, cover_round_filled, cover_square_filled, cover_double, drain_grate | ManholeCover001, 008, 011, 007, Grate002 | 0.75 to 1.2 (est.) | |
| 5 to 8 | break_a to break_d | AsphaltDamageSet002, its four pieces | 0.9 (est.) | |

What the numbers already say: the two tarmac sets in the app are brown by their own colour (0.085, 0.058, 0.040),
which is why the roadway was bound to the palette; the cracked set is a true neutral grey at 0.11 and can lend
its colour. The granite's photographed roughness is that of a polished slab (0.02) and must be set in the
shader (a flamed kerb is about 0.6). The porphyry set's mean, 0.148, 0.118, 0.102, is the violet-brown the
setts at S should have had. Repeats marked est. were read off the pictures (cubes and slabs counted), not
stated by the source.

Known limits of what is built: 46 MB is a heavy download for a web page (the seven JPEG sets it replaces are
59 MB on disk, of which the app fetches the 1K files only); the options, to be weighed on real frames, are a
higher rate-distortion setting, ETC1S for the colour arrays, or fewer layers. A decal's colour is stored times its coverage (looked at over grey after encoding: no dark fringe); its mip
levels are box-filtered across the whole picture, so the last few fade toward nothing, and the lookup clamps
to the decal's square. The five cover and grate decals are photographs with a relief derived by
photogrammetry (ambientCG's own description): flat ground objects, not buildings or landmarks, but the
owner's line against photo scans is his to draw, so they are flagged for a ruling; the four breaks are
photographs with approximated maps. Two covers carry foreign foundry lettering (credits file, Notes). The streak and damp masks
were made to repeat sideways by a cross-fade over 16% of their width; that seam was not looked at up close.
The room atlas for #7 is not baked.

### 4.3 Code, not wired in

`src/render/look/lookTextures.ts`: loads the arrays and the manifest through three's KTX2 loader. It
type-checks with the project (`tsc --noEmit` passes); it has never run. It needs the two transcoder files
from `node_modules/three/examples/jsm/libs/basis/` served under `basis/`.
`src/render/look/lookGlsl.ts`: shader text, never compiled: `lookHex` (hex tiling of an array layer),
`lookOne`, `lookBlend` (height blend), `lookTint` (a layer bound to a palette colour through its stored mean),
`lookDecal`.

## 5. First steps once the browser is free

1. **Values (#1), on A, T, S, Z and H before anything else.** A grey card and a white card in the scene by a
   debug switch. First separate the causes, changing nothing else: the same frames with the grade at identity,
   then with the tone curve off, then with the lights as they are on a card of known albedo, so the share of
   the albedo, the lights and the tone chain in the black roadway is read, not assumed. Only then: the sky's
   own environment as the ambient in place of the hemisphere light and the two lifts, albedos to the targets,
   the grade re-tuned until sunlit tarmac sits at 10 to 15% and the card at 45 to 50%. Judged
   against `c1-a`, `c1-t`, `c1-s`, `c1-z` side by side. It changes every later judgement, so it goes first.
2. **Load the arrays and move the roadway, setts, pavements and kerbs onto them (#2, #5)**, one surface at a
   time behind a switch (`?look=`), with the compile of `lookGlsl.ts` as the first proof and a frame-interval
   reading (pass 8's bench) before and after each surface. Setts at S first: it is the frame with the largest
   error (orange, oversized).
3. **Decals and wall grime (#3, #4)**: covers, grates and breaks in the road layer; the mask and the render
   layers by house on the walls, on T and H.

Then #6 to #10 in order, each with its before and after frame and its cost read from the bench.

## 6. Phase B, first sitting (2026-12-10)

What was built and seen is DIRECTION.md 9.4l. What it changes in this plan:

- **#1 turned out to be one cause.** The separation with cards showed the grade's contrast line (through half of
  the linear display value) did nearly all of it; the lights and AgX measured sound. The hemisphere light and
  the lifts stay. Section 1.1's item 1 named the grade as a candidate; the albedo and the lights were not it.
- **Hex tiling is for pictures without a pattern.** Fans of setts and courses of slabs are laid plainly and
  broken by tone and relaid fields; the lattice is used where lines repeat (cracks) or nothing does (poured
  asphalt, concrete).
- **The switch is `?lw=`**, not `?look=`.
- Done behind switches: #1 (values), #2 for setts, tarmac, slabs and yard concrete, #3 (decals, colour only),
  #5 (kerbs, pavements). Not started: #4 (wall grime, render by house), #6 to #13, the room atlas, the download
  budget by tier.
- Next, in order: the rest of the ground onto the arrays (tram streets, masselli, strips) so the old sets can
  go; the walls (#4); then the air at H (#10) and the roofs (#8).

## 7. Phase B, second sitting (2026-12-10)

The owner on the first sitting's sheets: "It lost that sweet hot look." What was built and seen is
DIRECTION.md 9.4m. What it changes in this plan:

- **The grade is `?lw=hot` now** (`values` kept for comparison; `?lw=all` gives `hot`). The target for mood is
  the old frames, not a neutral chart: low exposure, a pivot at half of the display's scale, the curve per
  channel so warm tones deepen, the golden sun, a thinner air. Section 1.1's "everything is warm" and the
  grade row of 1.2 ("neutral greys, colour in the facades only") no longer stand as goals: the readable
  shade does, the neutrality does not.
- #10 (air) is partly answered for H by the thinner air under `hot`.
- Next, in order, unchanged: the rest of the ground onto the arrays (tram streets, masselli, lawn and gravel,
  granite strips, the tram bed), then the walls (#4), then decals from the driving camera and a drive watched
  as a contact sheet.
- Done since (9.4m, second milestone): the rest of the ground is on the array behind `stone` and `park` (the
  array has 12 layers now), and the old street JPEG sets are no longer fetched with the ground switches on.
  Next: the walls (#4: grime masks and render by house, which also retires the last two JPEG sets), then
  decals from the driving camera and a drive watched as a contact sheet.

## 8. Phase B, third sitting (2026-12-10)

What was built and seen is DIRECTION.md 9.4o. What it changes in this plan:

- #4, #6 and #8 are done behind `?lw=walls` (render by house, dirt by mask, the base cut in, roofs in two makes),
  and #7 in part: glass with cloth behind it, and shops as drawn shelving in place of a baked room atlas. The
  atlas is still the better answer for a shop seen from the pavement; it is not baked.
- The wall path is its own shader text (`src/render/look/wallsGlsl.ts`); the older one stays until the switch
  becomes the default, then goes with the two JPEG sets.
- `roof_09`'s stated 4 m is wrong for its picture (about seven tiles across): it is laid at 1.4 m.
- Next, in order: the walls in motion (the fades of louvres, joints, shelves and tiles) and at night; the glass
  against a perfect mirror at H; then the lawn and parks (variation, blades or shells near the camera, path
  edges, the gravel paths, not yet seen in any frame); then decals from the driving camera and a drive as a
  contact sheet, with the covers' lettering judged.

## 9. Phase B, fourth sitting (2026-12-10)

What was built and seen is DIRECTION.md 9.4q. What it changes in this plan:

- Motion is judged with `review/mk.js`: strips of consecutive frames and a half-pixel shift map. On the fronts
  only the railings crawled; they now keep bars a pixel and a half wide. Thin lines everywhere still step: that
  is temporal anti-aliasing's (9.5 step 7).
- Glass follows the mirror ray to the street before reading the probe. A sharper or nearer probe is `stage.ts`.
- Far roofs read the tile picture coarser; fading its contrast instead cost them their colour.
- The lawn and paths, the lids and the setts' far relief are done, and after the bench the look is the default
  under `?v=next` (`?lw=none` for the look before it, `?lw=-walls` to turn one off).
- The ground's colour depends on where the car is first placed in a load (9.4q): shoot A first until it is fixed.
- Next: the older branches and JPEG sets out once the owner has seen the default; round lids and breaks found and
  judged; the fans and the tram bed in motion; shop rooms at night; the facade kit's second pass (9.5 step 3).

## 10. Phase B, fifth sitting (2026-12-10)

What was built and seen is DIRECTION.md 9.4s. What it changes in this plan:

- Walls without openings have their own branch of the wall shader (`bareGlsl.ts`, `?lw=blind`): party walls above a
  neighbour's roof, bare brick, dressed stone, yard walls. The "huge flat orange plane" was the Castello.
- The worker says what such a wall is (length, neighbour's height, material) in attributes the older shader ignores.
- The Castello has merlons (geometry), its outworks are brick, its round towers stone.
- Offline tools: `_milano-look-tools/scan/walls.ts` and `blind.ts` (a census of wall quads by class, run on the map
  with `npx tsx`), `mk.js` gained `wallAt` (which wall a pixel shows), `lids`, `cam`, `face`.
- Open: the style 3 towers (flat slabs); the Castello's roofs and court windows; far roofs banding seen obliquely.

## 11. Phase B, sixth sitting (2026-12-10)

What was built and seen is DIRECTION.md 9.4u. What it changes in this plan:

- The style 3 towers have a curtain wall (`TOWER_WALL`, under `blind`): storeys, spandrels, mullions, mirror glass,
  a few blinds, a few offices lit at night. Open: crowns, entrance storeys, the Pirelli's own plan.
- The patch of the fifth sitting is in: shops lit by their lamps at night (a small change), far roofs read round
  (banding softer, not gone), round lids at worn iron's tone (they read from the car).
- Walls, roofs and relief take the stream's edge fade (`STREAM_FADE`). Its motion is not yet seen.
- Open: strips on tram streets (no wear or covers there), the `blue` look's ground (load `?look=blue`; `shot`
  does not hold a look for a view that places the car), grime close up, the fans and tram bed in motion, the setts.

## 12. Phase B, seventh sitting (2026-12-10)

What was built and seen is DIRECTION.md 9.4v. What it changes in this plan:

- The stream's edge fade is seen working (held near with `mk.js` `fade()`): blocks dither out to the far city's
  prisms. Its shadows need nothing in a street view; in a climb a block's shadow can outrun its prism for a moment.
- Tram streets carry wear, covers and drains on the tarmac beside the bed; nothing is drawn on a bed.
- Roofs: the coppi photograph's uneven light made a grid (near) and bands (far); the picture is now read against
  its own mean and gives way at range. Every photographed layer laid edge to edge can do this: look for it on the
  render (walls) and the ground layers before calling a repeat "the pattern".
- Setts: cube by cube on a violet grey. The blue hour: on the pivot curve, readable. Shops at night: scallops.
- Open: light from lit shops onto the pavement (night lights); the grime mask's second read is written, not needed
  yet; tram-street wear doubled where two ways overlap; towers' crowns, the Pirelli.
