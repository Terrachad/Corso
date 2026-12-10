# Corso: models audit and shopping list

Date: 2026-12-08. Scope: every model the app draws except the trees (another session is growing them) and the
world itself (facades, streets, sky). Read-only: nothing in `src/`, `public/` or `tools/` was changed.

Evidence came from four places:
- the GLB files, read byte by byte: triangles per node and per material, material factors, maps, image sizes;
- the code that loads and draws them;
- the saved frames in `review/`;
- Sketchfab's public data for every candidate:
  - `api.sketchfab.com/v3/models/<uid>` and `/v3/search` (licence, downloadable, faces, textures, GLB size);
  - `sketchfab.com/i/models/<uid>` and `/textures` (source file name, quad/triangle split, texture names);
  - the 1024 px preview, looked at for every model listed below.

---

## 1. Shopping list (for the owner's download)

**Rules applied.**
- No photo scans; nothing old or toy-like; modern; CC0 or CC-BY only. Nothing below has another licence.
- For each model listed: the API record and the source data were read, and the preview image was looked at. The
  rest of each page was not read. The owner downloads; credits are listed in 1.5.
- **Seven of the eleven have no textures** (A3, A4, A5 and all of tier B). They will look flat-coloured, the owner's
  own reason for rejecting a model, until the car material pass in `modelFleet.ts` lands (section 5). That pass is
  in `src/`, which the world session holds. Only A1, A2, A6 and A7 bring their own surfaces.
- No vehicle that needs a visible rider: scooters and bikes are dropped (owner, 2026-12-08). The bus and the
  van have large windscreens, so give their glass the same dark tint as the cars, and the empty driver's seat will
  not read.

**What "authored" means.** Many free car models on Sketchfab are files taken out of games and re-uploaded under
CC-BY, which the uploader has no right to grant.
- **Authored (tier A):** quads in the source mesh; texture sets named by a modelling tool (Substance, C4D,
  Blender); a description of how it was made.
- **Taken from games:** pure triangles and engine file names: `.dds` textures, `Shared_*`,
  `Meshes/untitled/uniqueid`, `texgen_N`.
- **Tier B:** origin not shown, but nothing better exists for those cars.

### 1.1 Tier A: authored, recommended

GLB size is the archive size the API reports for the GLB download.

**A1. Dacia Duster** (2nd gen, 2018–24): compact SUV, private car.
- Title and author: "Dacia Duster Low Poly", solid3DDD.
- Link: https://sketchfab.com/3d-models/dacia-duster-low-poly-ea275644cd634593b6a97eacf0ede405
- Licence: CC-BY 4.0.
- Triangles: 31,084 (mid-poly despite the name).
- Textures: 10, max 2048, full PBR set (base colour, normal, metallic, roughness).
- GLB: 18.1 MB.
- **Why it beats what we have:** a current car with real PBR paint and lamps. Our cars are 2011–12 designs with
  flat or matte materials.

**A2. Toyota Corolla E180 EU** (2014, pre-facelift): white taxi and private saloon.
- Title and author: "2014 Toyota Corolla E180 EU (with interior)", Armored Wave.
- Link: https://sketchfab.com/3d-models/2014-toyota-corolla-e180-eu-with-interior-36f95efb0585464cae43a25a3b3392e8
- Licence: CC-BY 4.0.
- Triangles: 84,408. The author gives ~30k exterior and ~55k interior; we drop the interior.
- Textures: 30, max 4096, PBR.
- GLB: 75.0 MB.
- **Why it beats what we have:** replaces the 2012 Prius taxi, which is of unclear origin and has black lamps. It is
  a Toyota hybrid-era saloon, like Milan's white taxis.
- **Borderline against "no old cars":** a 2014 design. The owner decides; A3 and B3 are older still.

**A3. Volkswagen Up!** (2011–23): city car.
- Title and author: "VolksWagen UP!", esprit3d.website.
- Link: https://sketchfab.com/3d-models/volkswagen-up-65d0be2f60fe49e6bb7a016efc8e5cb3
- Licence: CC-BY 4.0.
- Triangles: 77,549.
- Textures: none (22 materials).
- GLB: 4.8 MB.
- **Why it beats what we have:** a clean, authored small city car. It takes the place of the Punto.
- **Borderline against "no old cars":** a 2011 design (facelifted 2016), the same era as the Punto. The owner
  decides.

**A4. Tesla Model 3** (2017–): electric car.
- Title and author: "Tesla Model 3", David_Holiday.
- Link: https://sketchfab.com/3d-models/tesla-model-3-123c10f376ec4f18b93c73afc382808b
- Licence: CC-BY 4.0.
- Triangles: 27,012.
- Textures: none (21 materials).
- GLB: 1.1 MB.
- **Why it beats what we have:** the one current EV with clean origin. Light, and plain enough that our own paint,
  glass and lamp materials will carry it.

**A5. Fiat Ducato** (2014): the van.
- Title and author: "2014 Fiat Ducato", razor24.
- Link: https://sketchfab.com/3d-models/2014-fiat-ducato-8a651ad182414bb0a8b6c6d8d5bd7c01
- Licence: CC-BY 4.0.
- Triangles: 35,486.
- Textures: none (18 materials; "Made in Blender 2.79").
- GLB: 1.3 MB.
- **Why it beats what we have:** a very common van in Italy (check the claim that it is the most common), in its
  current shape. Today the only van is the toy box
  in `cars.glb`, seen only before the real models load.

**A6. MAN Lion's City 12G**: the city bus, to be painted in ATM's livery.
- Title and author: "MAN Lion's City 12G (EfficiencyHybrid)", KarpWorkz.
- Link: https://sketchfab.com/3d-models/man-lions-city-12g-efficiencyhybrid-f4910577387c491bb37832d4abb1b01e
- Licence: CC-BY 4.0.
- Triangles: 68,550.
- Textures: 13, max 2048. 92 materials: merge them in Blender.
- GLB: 6.0 MB.
- **Why it beats what we have:** the app has no bus at all. This is a modern European 12 m low-floor bus.
- It is not an ATM type. Iveco E-Way is sourced as an ATM type; Solaris and Mercedes are **check**. No authored,
  downloadable model of any of them was found, and both free Citaro / Urbino uploads come from a bus-simulator
  game.

**A7. Iveco Daily** (2014): alternative van.
- Title and author: "Iveco Daily Van 2014", Max (Max-7215).
- Link: https://sketchfab.com/3d-models/iveco-daily-van-2014-30003fba5b074d6eb7bc74fd5e1e7d19
- Licence: **CC-BY 4.0, plus the author's note** "This model is not free of rights. You must inform me of your
  usage."
- Triangles: 89,823.
- Textures: 60 (35 in the GLB), max 4096, Substance PBR.
- GLB: **249.4 MB**.
- **Why it beats what we have:** the best-made model here, and Italian (Iveco). But it comes with the extra condition
  and the size.
- The preview shows its doors open: check that the doors are separate objects.

### 1.2 Tier B: the Italian core, origin not shown (owner decides)

Milan's streets are Fiat Panda, Fiat 500, Lancia Ypsilon and Alfa Romeo. No authored, current, downloadable model
of any of them exists on Sketchfab today:
- every Panda and 500 found is old, a scan, taken from a game, or NonCommercial;
- there is no current Ypsilon at all;
- every Giulia, Stelvio and Tonale is taken from a game or NonCommercial.

These four are the best of what remains. Their CC-BY label cannot be shown to be valid.

**B1. Fiat Panda** (3rd gen, 2012–24): the most common car in Italy.
- Title and author: "Fiat Panda MK3 Since 2011", Merc_TV.
- Link: https://sketchfab.com/3d-models/fiat-panda-mk3-since-2011-937ce0e375b54b4f9c8120f257df3787
- Licence: CC-BY 4.0.
- Triangles: 29,685.
- Textures: none (25 materials).
- GLB: 1.6 MB.
- **Why it would beat what we have:** it is *the* Milan car.
- **Doubt:** triangles only, vertex colours, source file named `am5panda`. The same uploader's Audi A3 MK1 and Clio
  MK4 carry game texture names.

**B2. Fiat 500** (2015 facelift): replaces the Abarth.
- Title and author: "Fiat 500 GT 2017-2023", Merc_TV.
- Link: https://sketchfab.com/3d-models/fiat-500-gt-2017-2023-5d5031022b1248c7ab87399ae1b4c21f
- Licence: CC-BY 4.0.
- Triangles: 191,391 (decimate to ~36k).
- Textures: none (28 materials).
- GLB: 7.3 MB.
- **Why it would beat what we have:** the shipped Fiat 500 is a file taken from a racing game (section 2).
- **Doubt:** the same as B1.

**B3. Alfa Romeo Giulietta** (2010–20): Milan's own brand.
- Title and author: "Alfa Romeo Giulietta 2010", 3DDomino.
- Link: https://sketchfab.com/3d-models/alfa-romeo-giulietta-2010-32a03e40a00443b98d096662df0724af
- Licence: CC-BY 4.0.
- Triangles: 316,114 (decimate).
- Textures: one tyre texture (15 materials).
- GLB: 11.5 MB.
- **Why it would beat what we have:** Alfa Romeo was founded in Milan, and none is on the streets today.
- **Doubt:** triangles only and no description; it looks like a stock-model sample.
- **Borderline against "no old cars":** a 2010 design, built until 2020.

**B4. Peugeot 2008** (2020): small SUV, a common segment in Italy (sales rank: check).
- Title and author: "2020 Peugeot 2008", David_Holiday.
- Link: https://sketchfab.com/3d-models/2020-peugeot-2008-93efd164d3374295a8ac04c36e329429
- Licence: CC-BY 4.0.
- Triangles: 361,568 (decimate).
- Textures: 30 colour swatches of 1–16 px (44 materials).
- GLB: 27.9 MB.
- **Why it would beat what we have:** the most current design on the list.
- **Doubt:** no quads, 283,608 stray line elements, swatch textures named `_2020_Peugeot_e-2008_*`: converted from
  another source. This uploader's Tesla (A4) is authored; this one is not shown to be.

### 1.3 Totals

| Set | Models | Triangles (source; `modern_cars.py` caps each car at 36k and 1024 textures) | Download |
|---|---|---|---|
| A1–A6 | 4 cars, 1 van, 1 bus | 324,089 | 106.3 MB |
| A1–A7 | + the Daily | 413,912 | 355.7 MB |
| B1–B4 | 4 cars | 898,758 | 48.3 MB |
| All 11 | 8 cars, 2 vans, 1 bus | 1,312,670 | 404.0 MB |

With A1–A6 plus B1–B4 the fleet is 8 modern cars, 1 van and 1 bus. With tier A only it is 4 cars, none of them
Italian. If tier B is refused, the alternative is buying one to three commercial models (Panda, 500, a current Alfa)
with a clear licence. Not verified here.

### 1.4 What was searched and not taken

**Street furniture: no download beats a rebuild.** What is free and authored is generic or foreign:
- **Lamps:** Victorian lamps; a concrete-pole rural street light ("Street light", Mehdi Shahsavan; preview seen).
- **Signals:** "Alt/Avanti Pedestrian Signals from Italy" (Signalrenders, CC-BY) is the only Italian signal. Its own
  description calls it a vintage 1960s–80s type that has been going out since the 1980s. Not modern.
- **Benches, bins, bike racks:** judged from titles and search data only, not previews. Their titles read generic
  UK, US or game-styled.
- Milan's objects need building to Milan's designs (section 6): the suspended lamp, the *pastorale*, the modern
  LED pole, current Italian signal heads, the ATM *palina*, the *panettone*, bins, the inverted-U bike hoop.

**Trees: none.**
- "Platano Tree" (gelmi.com.br, CC-BY, 143,586 tris) is authored, but it is a thin autumn tree, not a Milan plane.
- "Linden tree" (Georgeous, CC-BY, 46,236 tris, LOD0/1 plus impostors) is a good lime. Note it only in case the
  grown limes fall short:
  https://sketchfab.com/3d-models/linden-tree-c0c3aa73cc9945d2a36c01a0d8d6d4bb

**Cars, vans and buses rejected:**
- **Taken from games:**
  - Giulia QV (Galaxy Car Showroom);
  - Golf 8 GTI, Mini, Kona and Giulietta (Mona x Supercars);
  - Clio MK4 (Merc_TV);
  - the "Bus Simulator: Original" Citaro and Urbino;
  - the Citaro uploaded by zapkolenko07 (`citybus_*.dds`).
- **Origin unknown:**
  - tonielpro520's bulk uploads from January 2026 (Smart 2010, e500, Tonale, Clio 2024, Captur, Sprinter …).
    The source files are `_obj` with `Carro_*` materials and `.bmp` textures, like the shipped Punto. They are not
    proof of a game, since the Punto and Smart sources have quads, but no author's process is shown.
  - The Smart 2010 is also the 2007–14 generation.
- **Old:**
  - "Jeep KJ Renegade": the 2002–07 Liberty, not the current Renegade;
  - Sprinter 2006, the Savelliy Sprinter (2013–18), Kia Optima, Hyundai ix35, the 2001 Yaris, every 1990s hatch.
- **Generated:** Mercedes C W206 (Maroi): one baked atlas, a hex-prefixed source file.
- **Scans:** Honda SH 125 (no normals, one material on 4096 atlases), the Kangoo and MG ZS "3D scanned" uploads.
- **NonCommercial or NoDerivs:** every Ddiaz Design / OUTPISTON car, the Smart SubD.
- **Copies of the same rip under new names:** the RADMATTER12 Kona, the karaman.arman Sportage.
- **Stylised:** "Generic Town Bus" (made in a phone app), the hand-painted street-props pack.

### 1.5 Credit lines for `models/CREDITS.md` (when downloaded)

These use the existing format.

- **Dacia Duster Low Poly** by [solid3DDD](https://sketchfab.com/solid3ddd), https://sketchfab.com/3d-models/dacia-duster-low-poly-ea275644cd634593b6a97eacf0ede405, licence: CC Attribution (http://creativecommons.org/licenses/by/4.0/).
- **2014 Toyota Corolla E180 EU (with interior)** by [Armored Wave](https://sketchfab.com/armoredwave), https://sketchfab.com/3d-models/2014-toyota-corolla-e180-eu-with-interior-36f95efb0585464cae43a25a3b3392e8, licence: CC Attribution (http://creativecommons.org/licenses/by/4.0/).
- **VolksWagen UP!** by [esprit3d.website](https://sketchfab.com/Shogos_esprit), https://sketchfab.com/3d-models/volkswagen-up-65d0be2f60fe49e6bb7a016efc8e5cb3, licence: CC Attribution (http://creativecommons.org/licenses/by/4.0/).
- **Tesla Model 3** by [David_Holiday](https://sketchfab.com/David_Holiday), https://sketchfab.com/3d-models/tesla-model-3-123c10f376ec4f18b93c73afc382808b, licence: CC Attribution (http://creativecommons.org/licenses/by/4.0/).
- **2014 Fiat Ducato** by [razor24](https://sketchfab.com/razor24), https://sketchfab.com/3d-models/2014-fiat-ducato-8a651ad182414bb0a8b6c6d8d5bd7c01, licence: CC Attribution (http://creativecommons.org/licenses/by/4.0/).
- **MAN Lion's City 12G (EfficiencyHybrid)** by [KarpWorkz](https://sketchfab.com/karpworkz), https://sketchfab.com/3d-models/man-lions-city-12g-efficiencyhybrid-f4910577387c491bb37832d4abb1b01e, licence: CC Attribution (http://creativecommons.org/licenses/by/4.0/).
- If chosen: **Iveco Daily Van 2014** by [Max](https://sketchfab.com/Max-7215), https://sketchfab.com/3d-models/iveco-daily-van-2014-30003fba5b074d6eb7bc74fd5e1e7d19, licence: CC Attribution (http://creativecommons.org/licenses/by/4.0/). The author asks to be told about use.
- If chosen, tier B in the same format, with the links in 1.2. Profiles: Merc_TV https://sketchfab.com/szymonpasterczyk,
  3DDomino https://sketchfab.com/3DDomino, David_Holiday https://sketchfab.com/David_Holiday.

**Not fully verified.**
- Texture sharpness: previews only.
- Whether any door, bonnet or wheel is posed open: the Daily's doors are open in its preview.
- The size of the "original format" archives: the API gives only the GLB size.
- The tier B origins, as stated.
- The text of Sketchfab's "Free Standard" licence (the shipped tram uses it): it did not load as text here. Its help
  pages say it covers all media, commercial or not, derivative works, no credit needed. The owner should read
  `sketchfab.com/licenses` once, for the clause on distributing the file itself, because the GLB is served to every
  visitor.

---

## 2. In one page: what reads as toy, and the fix plan

The toy look in the models has three causes.

1. **Lamps are dead and often black.** No car, the hero included, has an emissive lamp. On the traffic and parked
   cars, `fixGlass()` in `src/render/modelFleet.ts` turns every lamp lens into the same opaque dark window glass.
   That glass covers the lamp housings, so tail lights read as black holes (`review/p5-motion-a-1.jpg`, the parked
   Priuses).
2. **Materials are flat or wrong.**
   - The Punto is matte everywhere (all 16 materials roughness 1, metalness 0): its "chrome" is grey chalk, its red
     lamps are pure `#FF0000`.
   - The Fiat 500's paint is a non-metal mirror (roughness 0) with no clear coat, and its rims are matte plastic.
   - Street furniture and the fallback cars go through `loadCarModels()` (`src/render/vehicles.ts`). It throws every
     material away and keeps one vertex colour per part on a single `MeshStandardMaterial`. Glass, steel, rubber and
     the lamp "glow" share one roughness, and nothing emits light.
3. **Wrong objects for Milan.**
   - The tram is a Kaohsiung CAF Urbos 3 hue-shifted to white with orange diagonals, the Kaohsiung logo still on
     its nose. Milan's trams are *giallo Milano*.
   - The give-way sign is a plain white triangle; the stop sign is a red octagon without its legend.
   - Bollards stand every 6 m (49,593); one lamp type stands everywhere; Milan's suspended lamps are missing.

**Licence risk in what ships.** `cars/fiat_500.glb` (about 42% of moving traffic, plus parked cars) is built from
"Fiat Abarth 500" by Luquita. Its source carries the marks of a file taken from a racing game:
- `.DDS` textures with Italian studio names (`Cockpit_LR.DDS`, `Gomma_unica_BASE.dds`, `DAMAGE_GLASS_color.dds`);
- source file `unpacked-abarth500`, under a `500_Fiat_LOD_A.fbx` root;
- `rimblur` and damage-glass objects.

The Punto and the Prius are of **unknown origin**, not proven game files:
- **Punto:** `Carro_*` materials and `.bmp` textures, but 6,606 quads in its source.
- **Prius:** triangles only, textures named `Fwiperay95s41` and `Bootok0041`.

**Fix plan, one line each:**
- **Traffic and parked cars:** (a) now: real lamp lenses with emissive lamps, clear-coat paint, chrome, rubber,
  plates, dirt, contact shadow. Then (c): replace with section 1.
- **The Outlaw (kept):** (a): textures at 1024 (on disk), emissive lamps, smoked glass that shows the cabin.
- **Tram:** (b): *giallo Milano* livery mask in `tram.py`, logo out, interior cut (59% of its triangles). Later, a
  Ventotto built in Blender.
- **Signals, lamps, signs, tram poles, ATM stop, shelter, bollards, bins:** (b): rebuilt as Milan's own, with UVs
  and real materials; the loader must stop flattening them.
- **`cars.glb` and the procedural cars:** no work; they are fallbacks. Hide traffic until the real models load.
- **Torre Velasca:** keep. Low-priority (a): window roughness.

---

## 3. Inventory

Triangles are given per level of detail (LOD), because the file totals include the mid and far copies. "As
rendered" is what reaches the screen after the loader.

### 3.1 GLB models

| Model | File / loader | Triangles | Materials in the file | As rendered | Textures | On screen |
|---|---|---|---|---|---|---|
| **Fiat 500 (Abarth)** traffic + parked | `public/models/cars/fiat_500.glb` (4.57 MB) · `ModelFleet` (`modelFleet.ts`), `ParkedCars` | near 36,301 (body 27,029 + 4 wheels × 2,318); mid 19,710 (10,438 + the same full wheels); far 12,291 | 18 PBR: paint `CAR_Livrea` (rough 0, metal 0, base factor 0.38 over the shared 1024 atlas), `CAR_PLASTICA` metal 0.66, rims metal 0 rough 0.87, tyres rough 0.99, the windows and both `Vetro_Fanali_*` lens materials BLEND, `CAR_Griglia` BLEND; no emissive, no clear coat | every BLEND or glass-named material becomes one opaque `darkGlass` (0x15181c, metal 0.55): windows **and lamp lenses**. Paint = factor × atlas × instance colour | 13 WebP: one 1024 atlas, the rest 128–512 | traffic: up to 130 cars desktop / 70 phone in a 540 m (phone 420 m) bubble, ~42% this model (`modelOf`). Parked: the 24 nearest within 130 m. LOD near < 35 m, mid < 110 m (phone 22 / 70); parked near < 18 m, mid < 70 m; lite tier: far copy only |
| **Fiat Punto (2011)** | `cars/punto.glb` (4.54 MB) · same | near 33,101 (18,685 + 4 × 3,604); mid 24,211; far 15,559 | 16, **all roughness 1, metalness 0**: paint `Carro_Pintura`, "chrome" `Carro_Cromado` (grey 0.49), red lamps (0.99, 0, 0), three glass materials BLEND 0.3 | the same glass swap (the red tail-lamp glass becomes dark glass) | 1024 JPG on the tyre, a 32 px PNG | ~38% of traffic; parked |
| **Toyota Prius (2012)** | `cars/prius.glb` (3.29 MB) · same | near 19,068 (15,240 + 4 × 957); mid 12,913; far 11,259 | 23: paint `Color.002` (flat, rough 0, no texture), body atlas rough 1; lamp materials and a badge BLEND | lamps and badge become dark glass | 10 WebP, 32–1024 px | ~20% of traffic, 70% of them white taxis; parked |
| **The Outlaw** (hero, kept) | `hero.glb` (4.48 MB) · `loadHeroModel`, paint fix in `main.ts` (`?v=next`) | 73,976 (body 55,012) | 26 PBR; paint parts metal 1 rough 1 + MR maps (code makes them lacquer); `Chrome` 21,503 tris; glass and lenses use transmission | transmission dropped: windows smoked at 0.55 opacity, headlamp glass 0.28, rear and indicator lenses 0.85; **no emissive** | 28 × **512** WebP. The source on disk has 1024; the Sketchfab original has 4096 | 1 |
| **Tram** (CAF Urbos 3, Kaohsiung) | `tram.glb` (7.70 MB) · `TramView`, five modules | 49,483; **interior 29,023 = 59%**; exterior 16,730 | 9: exterior metal 1 rough 1 + MR + normal; windows BLEND 0.37; lights emissive (always on) | as in the file | 11 PNG (10 × 1024; 5.5 MB of PNG). The source has up to 4096 | 10 trams (8 lite), capacity 12 |
| **`cars.glb`** (`tools/blender/cars.py`) | `loadCarModels` → `Fleet` | hatch 6,624 / sedan 6,186 / van 5,214 / taxi 6,306 / hero 22,377; `_lo` copies 1.25–1.4k | 14 flat factors, no textures; `lamp` grey, nothing emissive | **flattened**: vertex colours on one material (rough 0.36, metal 0.18) | 0 | only traffic before the real models load, the translucent "ghosts" (up to 260, **no wheels**), and the hero fallback |
| **`furniture.glb`** (`tools/blender/furniture.py`) | `loadCarModels` → `getModel()` | signal 1,268 · lamp 948 · shelter 924 | 12 flat factors; exported **without UVs** | **flattened**: signal on one material (rough 0.5, metal 0.35); lamp "glow" bowl is a pale vertex colour, not emissive; **the whole shelter at opacity 0.92** | 0 | signals: one per measured approach; lamps: one every ~30 m on road class ≤ 4; shelters: one per mapped bus stop. Runtime counts, not measured: no browser |
| **Torre Velasca** | `landmarks/torre_velasca.glb` (3.10 MB) · `placeLandmarks` | 42,522 | 1 (MASK alpha, rough 0.5), tinted 0xeedfd2 | as in the file | 2 × 1024 WebP; source 2048 | 1 |

### 3.2 Models built in code

| Model | Where | What | On screen |
|---|---|---|---|
| Signal lamps | `streetFurniture.ts` | unlit spheres (r 0.11, 8×5), three per head | 3 × signals |
| Stop sign | same, `signs()` | 8-sided disc on a post, red, emissive 0.15, **no legend, no border** | per stop approach |
| Give-way sign | same | 3-sided disc, **one off-white colour, no red border** | per give-way approach |
| Bollards | `streetLife.ts` (`?v=next`) | 8-sided post + ball, iron | **49,593** (every 6 m, both kerbs) |
| Bins | same | post + 10-sided can, green | 6,156 |
| Tram poles | `tramWires.ts` (`?v=next`) | 7 m tapered tube + base + ball | 3,355 |
| Chimneys | `props.ts` → `city.ts` | box + cap + pot, Lambert | every pitched roof (world session) |
| Fallbacks | `vehicles.ts` lofted cars, `props.ts` `lampPost()` / `busShelter()`, box signal | | only if a GLB fails |

The raw downloads in `models/` are sources, or were rejected earlier (see `models/CREDITS.md`).

---

## 4. Judgement: why each reads as a toy

**Traffic and parked cars.** The worst offenders: they are many, and they sit at the camera.
- **Black lamps.** The lens swap above. `p5-motion-a-1.jpg` shows black rear clusters on the parked Priuses.
- **Dead at night.** No emissive lamps, so at night (`p5-n.jpg`) cars are dark shapes behind a ground decal.
- **Paint.** Chalk (Punto, roughness 1) or a flat mirror (Fiat, Prius: roughness 0, no clear coat). The nearest
  Prius in that frame reads as chrome. The Fiat's base factor of 0.38 multiplies the tint, so a "white" 500 reaches
  only 38% of its atlas: check that white reads white.
- **Metals.** Wrong: the Punto's chrome and the Fiat's rims are non-metals; the Fiat's black plastic is metal 0.66.
- **Opaque cabins.** The interiors were dropped, so every cabin is a black box.
- **No contact shadow.** Only the hero has one.
- **Old designs.** The Punto and Prius are 14–15 years old.
- **Origin.** Strong evidence the Abarth (Fiat 500) was taken from a game. The Punto and Prius are of unknown origin
  (section 2).
- **LODs save little.** Near > mid > far holds on all three, but the mid copy keeps the full wheels: the Punto's mid
  is 24.2k against 33.1k near. The far copies are 11–16k, although `modern_cars.py` sets `FAR_TRIS = 3500`. The
  far copy reuses the mid parts undecimated. A performance issue, not a look issue.

**The Outlaw.** Materials only (the owner keeps it).
- At 512 px its decals and plate blur in the chase view: compare the "STOP" sticker in `p4-H.jpg`, enlarged.
- The rear window is a black mirror.
- The lamps never light (`p5-n.jpg`).
- Paint and chrome are already right since pass 3.

**Tram.**
- **Livery.** It matches no Milan tram (`after-setts-junction.jpg`, enlarged: white with orange swooshes, the "K"
  logo on the nose).
- **Interior.** More than half of its triangles are an interior behind 37%-opaque windows.
- **Textures.** 1024 PNG.
- **Shape.** A modern five-module low-floor tram with a pantograph is a fair stand-in for a Sirio or Tramlink once
  repainted.

**Signals.**
- The shape is right: hood, black backplate with a white border, push-button box.
- But flattened to one roughness, and the lit aspects are balls standing proud of the lens.
- In `p4-S.jpg` (enlarged) the poles read olive-brown.
- No pedestrian heads, no tram heads, no mast arms.

**Street lamp.**
- A fair swan-neck silhouette (`p5-motion-a-1.jpg`), but the bowl is a flat pale plate that never glows.
- One type for every street.
- No suspended lamps.

**Signs.** The missing legend on the stop sign and the missing red border on the give-way sign read as placeholders
at once.

**Bollards and bins.**
- Generic, untextured, and at an unreal density.
- Milan's concrete *panettone* is absent.

**Tram poles.** Plain tubes: no brackets, collars, lamp arms or wall anchors.

**Bus shelter.** A generic box, 92% opaque as a whole. Not an ATM shelter.

**`cars.glb`.** Toy by construction, but seen only for seconds and in the ghost overlay. The ghosts have no wheels.

**Torre Velasca.** Authored (quads in the source), not a scan. Fine at its distances.

**Chimneys.** Fine from above. Tiled caps would be truer; this belongs to the world session.

---

## 5. Fix per model

(a) material upgrade in code · (b) rebuild procedurally or in Blender · (c) replace with a download.

| Model | Fix | What exactly |
|---|---|---|
| fiat_500, punto, prius | **(a), then (c)** | In `modelFleet.ts`:<br>• **Lenses.** Classify by name: lamp lenses become a clear, slightly tinted, glossy layer over a visible housing, never `darkGlass`. Housings get an emissive mask: warm heads, red tails, brake brighter on deceleration (the sim knows the speed), driven by `uNight`.<br>• **Paint.** `MeshPhysicalMaterial`, clear coat 1 (clearcoat roughness ~0.05), base roughness 0.35–0.45; base factor 1 so the tint is the colour.<br>• **Chrome.** metal 1, rough ~0.1.<br>• **Rims.** metal 0.85, rough 0.3.<br>• **Rubber.** rough 0.85, near black.<br>• **Plastics.** rough 0.6, metal 0.<br>• **Glass.** Opaque, but with strong Fresnel reflection and a faint seat silhouette.<br>• **Plates.** Italian EU plates: one canvas texture.<br>• **Dirt.** A grime gradient up the sills.<br>• **Contact shadow.** An instanced blob under every car.<br>• **LODs.** In `modern_cars.py`: decimate the wheels for the mid copy; actually apply `FAR_TRIS` to the far copy.<br>Then replace with section 1. |
| The Outlaw | **(a)** | `hero_outlaw.py` `TEX = 1024` for the paint, plate and decal maps, desktop tier. All 28 maps at 1024 is roughly 150 MB decoded. Emissive `Headlamp_Refl`, `RearLight` (night + brake), `Indiactor_Front`, `SpoilerLight`. Windows ~0.45 with its own interior visible. |
| Tram | **(b)** | `tram.py`: a *giallo Milano* livery mask on the exterior atlas instead of the hue shift; check a Sirio photo for the window band and roof. Kaohsiung logo painted out. Interior cut to ~5k or a lit card. WebP or KTX2 textures. Tail lamps.<br>Later: the **Ventotto** in Blender. 13.9 m, two-tone yellow and cream, brown skirts, Bo'Bo', pantograph. No free model exists, and it says Milan on its own. |
| Signal | **(b)** | `furniture.py`, with UVs and real materials:<br>• vehicle heads with real lenses and an emissive lens material (driven by instance colour) instead of the spheres;<br>• three-aspect pedestrian heads;<br>• the tram white-bar head;<br>• the yellow push-button box;<br>• a mast-arm variant. |
| Street lamps | **(b)** | A family, chosen by street:<br>• suspended over the carriageway (centre streets; hung from the tram span wires where trams run);<br>• *pastorale* (historic streets, parks);<br>• modern steel pole with a flat LED head (viali, ring roads).<br>Emissive glass at night. |
| Stop and give-way | **(b)** | Canvas faces:<br>• STOP: red octagon, white border, white legend.<br>• Give-way: inverted triangle, white field, red border.<br>Galvanised pole with a clamp. |
| Bollards, bins | **(b)** + rule | The *panettone*. Cast-iron posts only at corners and crossings (rule in `streetLife.ts`). A Milan bin. |
| Tram poles | **(b)** | Collared tube, bracket arm, lamp brackets, wall anchors in narrow streets (`tramWires.ts`). |
| Stops | **(b)** | The ATM *palina* with its flag and a display box. An ATM shelter in which only the glass is transparent. |
| `cars.glb`, procedural cars | none | Do not draw traffic until `modelTraffic.ready`. The ghost overlay is a design call. |
| Torre Velasca | (a), later | Lower roughness on the curtain wall. |

---

## 6. Milan street furniture: reference

Sourced facts carry their source. The rest is Italian practice from memory, marked **check**: confirm it against a
street photo before modelling. Look at Wikimedia Commons (`Category:Street_lights_in_Milan`,
`Category:Street_furniture_in_Milan`) and Mapillary, for looking only.

**Trams.**
- **Ventotto (serie 1500).** About 150 of 502 still run. Since December 2008 being repainted "bitonale
  giallo-crema", with brown fender skirts since 2010. Earlier liveries: green, then the 1970s "arancio
  ministeriale". 13.89 × 2.35 × 3.23 m, Bo'Bo', pantograph since 1978. Source: it.wikipedia, *Tram ATM serie 1500*.
- **Sirio (serie 7100).** AnsaldoBreda, 35 m, low-floor. Grey-green at first; re-wrapped "nella livrea giallo
  Milano" in 2021–22. Source: it.wikipedia, *Tram ATM serie 7100*.
- **Tramlink (serie 7700).** Stadler, 25.4 m. In service on lines 7 and 31 since 20 February 2025. Livery:
  **check**. Source: it.wikipedia, *Tram ATM serie 7700*.

**Street lighting.**
- About 150,000 light points, LED since 2015 (Il Giorno). Light colour by street: **check**.
- **Check:** lamps hung on span wires (*tesate*) over the carriageway, anchored to facades or to the tram span
  wires. Common in central streets, and the most "Milan" lighting element.
- **Check:** the *pastorale*: a pole whose top bends over like a crook, with a hanging lantern or bell.
  Historic streets and parks.
- **Check:** tall galvanised or grey steel poles (8–12 m) with flat LED heads on the viali and ring roads.
- **Check:** candelabra and lanterns in the landmark squares. Landmark pieces, not street rules.

**Signals.**
- Italian rules: the *Regolamento* of the Codice della strada (DPR 495/1992), the articles on *lanterne
  semaforiche*. **Check** each point.
- **Vehicle heads.** Three aspects, red on top. Black or dark grey hooded housings, often with a black contrast
  panel; border colour to check.
- **Mounting.** A short pole at the stop line; a repeater across the junction; a mast arm over wide approaches.
- **Pedestrian heads.** **Three** aspects (red, yellow, green figure). Yellow push-button boxes.
- **Trams.** White-bar heads on black. Grey galvanised poles.

**Stops.**
- The ATM *palina* shows the stop name and the lines; many stops have an electronic arrival display. ATM has been
  fitting "smart" shelters with displays and USB sockets (Milan press, 2022). Design and typeface: **check**.
- Tram stops on wide streets are island platforms (*salvagente*) with a shelter and railings.
- **Buses.** ATM aims for about 1,200 electric buses by 2030. Iveco Bus is delivering 153 E-Way 12 m buses.
  Bus livery: **check**.

**Pavement furniture.**
- **Check:** the concrete *panettone* (a low grey dome, ~0.6–0.8 m) is Milan's own bollard. Cast-iron posts with a
  cap also exist.
- Bins, the inverted-U bike hoop, BikeMi docks, the *edicola*: designs to **check**.

---

## 7. The `SHOPPING.md` list of 2026-11-25, re-checked

| # | Model | Today | Verdict | Evidence |
|---|---|---|---|---|
| 1 | Fiat Panda MK3, Merc_TV | CC-BY, 29,685, 1.6 MB | tier B (B1) | section 1.2 |
| 2 | Renault Clio MK4, Merc_TV | CC-BY, 47,601 | reject | `2013_renault_clio_cup_cab.png`, `carcommon.png`, `TCe_120_M.png` |
| 3 | "Jeep KJ Renegade Painted" | CC-BY, 74,384 | reject | the 2002–07 Liberty (KJ) in Renegade trim; preview shows round lamps |
| 4 | Alfa Giulia QV, Galaxy Car Showroom | CC-BY, 66,157 | reject | `Car_AlfaRomeo_GiuliaQV_2016_*`, `Shared_Tire_Race02_N`, a Land Rover texture inside |
| 5 | VW Golf 8 GTI, Mona x Supercars | CC-BY, 120,641 | reject | `Meshesuntitleduniqueid…` texture names |
| 6 | Mini Cooper S, same | CC-BY, 110,938 | reject | `texgen_N` texture names |
| 7 | Mercedes C W206, Maroi | CC-BY, 49,230 | reject | one baked atlas `Image_0_0`, hex-prefixed source: a generated mesh |
| 8 | Tesla Model 3, David_Holiday | CC-BY, 27,012 | keep (A4) | 7,762 quads in the source |
| 9 | Smart ForTwo 2010, tonielpro520 | CC-BY, 195,090 | reject | 2007–14 generation; origin unknown (`Carro_*.bmp`, `_obj` source) |
| 10 | Dacia Duster, solid3DDD | CC-BY, 31,084 | keep (A1) | quads, named PBR set |
| 11 | Fiat Ducato 2014, razor24 | CC-BY, 35,486 | keep (A5) | quads, Blender |
| 12 | Citaro, "Bus Simulator: Original" | CC-BY | reject | a game's name in the title |
| 13 | Vespa Primavera 50 | CC-BY | dropped | owner: no scooters (needs a rider); also textured as a rusted wreck |
| 14 | Honda SH 125 | CC-BY | dropped | owner: no scooters; also the pattern of a scan |
| 15 | PBR Street Props Pack | CC-BY | reject | hand-painted stylised textures |
| 16 | Modern Bus Stop Shelter, Ottto3d | CC-BY | reject | generic, not ATM |
| 17 | Modern Bench 1 | CC-BY | reject | generic |
| 18 | Trash Can, Lyskilde | CC-BY | reject | generic low-poly |
| opt | Sprinter 2006, Max | CC-BY + note | reject | old |
| opt | Solaris Urbino 12, "Bus Simulator: Original" | CC-BY | reject | a game's name in the title |

---

## 8. Order of work

`src/` is held by the world session, so every (a) fix in `src/` waits for it or goes through it.
`tools/blender/*.py` can start now. But until `loadCarModels()` stops flattening `furniture.glb` to vertex colours,
better furniture will still render with one roughness and no light. That loader change is the first `src/` item.

**Now, with no download and no `src/` edit**

1. `hero_outlaw.py`: `TEX = 1024` for the paint, plate and decal maps (desktop tier), re-exported.
2. `tram.py`: *giallo Milano* mask, logo out, interior cut, WebP or KTX2. Check a Sirio photo first.
3. `furniture.py` rebuilt as a set, with UVs and named glass, lens, emissive, steel and paint materials:
   - signal heads: vehicle, three-aspect pedestrian, tram white-bar; the button box; a mast arm;
   - three lamps;
   - stop and give-way faces;
   - the ATM *palina* and shelter;
   - the *panettone*, the cast-iron post, a bin, the bike hoop;
   - a tram pole with a bracket and a wall anchor.

   Check each against a photo (section 6).
4. One page of reference photos per item, for the owner to confirm what is "Milan".

**With the world session (`src/`)**

5. Loaders keep materials; signal lamps become emissive lens geometry; the spheres go.
6. The car material pass in `modelFleet.ts` (section 5). The biggest visible gain per hour, and it carries over to
   the new downloads unchanged.
7. Hero lamps and window opacity.
8. New furniture placed by rule: suspended lamps by street width and class; *panettoni* and posts at corners and
   crossings only; tram brackets; sign faces.
9. No traffic drawn until the real models are ready.

**After the owner's yes**

10. Downloads through `modern_cars.py`: 36k cap, 1024 textures, drop the Corolla interior, merge the MAN's 92
    materials, tint the bus and van windscreens. Credits added.
11. Retire `fiat_500.glb` (Abarth), `punto.glb` and `prius.glb`. Traffic mix:
    - Panda and 500 first (if tier B is taken);
    - white Corolla taxis;
    - Duster, Up!, Tesla, 2008, Giulietta;
    - Ducato or Daily vans;
    - the MAN bus on bus lines.
12. The Ventotto, a separate modelling piece.

## 9. Owner decisions

1. **Tier B** (Panda, 500, Giulietta, 2008 of unproven origin), a purchase, or tier A only.
2. **The shipped Fiat 500 (Abarth)**: strong evidence it was taken from a racing game. Keep it until it is replaced,
   or pull it now. The Punto and Prius are of unknown origin.
3. **Borderline ages:** the Corolla (2014), Up! (2011) and Giulietta (2010) against the "no old cars" rule.
4. **The Iveco Daily**: tell the author and download 249 MB, or take the Ducato.
5. **Read Sketchfab's licence page once** for the "Free Standard" tram.

---

## 10. Build record (2026-12-10): cars on one atlas, the hero on one material, tree rows

Sections 1 to 9 are the audit of 2026-12-08 and stand as written. This section is what was built after it, on
branch `models`. Everything is behind `?v=next` and behind its own switch; without a switch the app loads the
classic files and draws them as before. 10.1 to 10.3 were written before the first load in the app; where 10.6
(the app sitting) says otherwise, 10.6 is the later word.

### 10.1 Traffic and parked cars: one atlas a car (`?v=next&cars=atlas`)

**Why.** Pass 8 counted the cars at A at about 160 of the scene's 517 draw calls (parked 90, traffic 35, hero 35).
A model was 15 to 21 materials and four wheel sets, so a near car was 20 to 30 draws.

**What a car is now** (`tools/blender/car_atlas.py`, from the same sources as before, `models/*.glb`):

| Level | Draws | What is in it |
|---|---|---|
| near | 2 | one mesh: panels, lamps, cabin, underbody and the four wheels; one see-through mesh: windows and lamp lenses |
| mid | 1 | body on fewer triangles, glass closed and opaque, four lighter wheels |
| far | 1 | under 2,500 triangles, its own 256 px textures baked from the near copy; also the shadow stand-in |

- **Wheels** are part of the body's mesh and roll and steer in the vertex shader (a per-vertex axle point and
  front/rear flag, a per-car roll and steer angle). One wheel is unwrapped and baked; the other three are the
  same mesh at their axles.
- **The cabin** (lining seen from inside only, seats, dashboard, wheel on the left) is built in Blender from the
  glass's shape, as `carLamps.ts` built it at load, and baked into the atlas. The car is drawn single-sided so
  the lining's near wall is not there.
- **Textures per car:** colour 1024 (and a 2048 copy behind `cars=atlas2k`); occlusion, roughness and metalness 1024; a mask at 512 (red: paint, green:
  lamp). The far copy has the same three at 256.
- **The finish is set by what a part is**, read from its material's name, not by the source file (the Punto's
  materials were all roughness 1, the Fiat's paint roughness 0):
  - paint: the car's own colour where the mask says so, roughness 0.42 under a clear coat (0.06), flakes in the
    base layer within about 3 m of the lens;
  - chrome and mirrors: metal, roughness 0.08; rims metal 0.9, roughness 0.3; tyres 0.86; plastics 0.62;
  - glass: dark tint with a real reflection, see-through at the near level;
  - lamps: housings glow with the night through the mask (heads warm, 0.18 by day; tails red), clear lenses
    over them; parked cars keep theirs dark.
- **Occlusion is baked** (48 samples, the other three wheels and the ground in place), so sills, arches and
  panel gaps darken in ambient light.
- A flat paint is baked white so the tint is the colour (a "white" Prius was 0.3 grey-green at the near level
  before: its paint factor multiplied the tint). The Fiat's painted livery keeps its stripes and its mirror caps:
  paint is where its picture is light and unsaturated.

**In the app** (`src/render/models/atlasCar.ts`, `modelFleet.ts`, `parkedCars.ts`): each car file is loaded once
and shared by the traffic and the parked fleet (the classic path loads and decodes each twice). `ModelFleet`'s
interface is unchanged, so `main.ts` is not edited. Parked cars use near to 20 m, mid to 45 m, far beyond;
traffic keeps `main.ts`'s 24 and 42 m. The one-mesh flat-colour copy is not used for atlas cars: the far copy
is one draw already and has its windows, lamps and grille in its texture.

**Counts.**

| | Fiat 500 | Punto | Prius |
|---|---|---|---|
| triangles near / mid / far, atlas | 39,324 / 8,669 / 2,400 | 28,583 / 8,845 / 2,399 | 19,352 / 7,735 / 2,393 |
| triangles near / mid / far, classic | 36,301 / 19,710 / 12,291 | 33,101 / 24,211 / 15,559 | 19,068 / 12,913 / 11,259 |
| draws near / mid / far, atlas | 2 / 1 / 1 | 2 / 1 / 1 | 2 / 1 / 1 |
| draws near, classic (materials + 4 wheel sets + cabin) | about 30 | about 25 | about 33 |
| download, atlas (GLB + six textures) | 2.6 MB | 2.3 MB | 2.1 MB |
| download, classic | 4.8 MB | 4.8 MB | 3.4 MB |

- Draw calls for cars, by construction: at most 4 per model per fleet in a frame (near 2, mid 1, far 1), so 24
  for three models in two fleets, plus 3 shadow stand-ins, against about 125 counted at A. Not yet counted in
  the app.
- Texture memory, computed (RGBA8 with mip chain), at the 2048 colour atlas: 22.4 + 5.6 + 1.4 MB a car, 1.0 MB
  for the far set: about 30 MB a car, 91 MB for three (the default is now 1024: 13.6 MB a car, 40 MB; see 10.6). The classic files come to roughly 55 MB (estimated from their image sizes, each
  loaded twice). **This is up by about 36 MB.** The 2048 colour atlas is the cost: at 1024 the Fiat's stripe
  lettering was mush at 6 m (`review/ca-fiat_500-front.png` is the 2048 bake). `--base 1024` brings the total
  to 40 MB; block-compressed textures would bring 91 MB to about 23 MB and are the better cut.
- Bake time: 25 to 31 s a car on the CPU.

**Renders** (Cycles, CPU, 32 to 48 samples, a 22 degree warm sun; `tools/blender/car_atlas_render.py`), all
looked at: `review/ca-punto-lods.png`, `ca-fiat_500-lods.png` (near, mid, far side by side, red),
`ca-punto-front.png`, `ca-fiat_500-front.png`, `ca-prius-front.png`, `ca-prius-rear.png` (near, 6 m, white),
`ca-fiat_500-faces.png` (back faces in magenta: none on a body from outside; the far Fiat shows a slit at a door
edge). `ca-punto-faces.png` and `ca-prius-faces.png` were rendered and not opened. Cycles shows the atlas, the
shapes and the lacquer; it does not show the app's glass, flakes, lamps at night or the wheels rolling.

**Still wrong or not verified** (as written before the app sitting; see 10.6 for what has since run, the
normals and the Fiat's plate).
- Nothing above has run in the app: the loader, the shader patches (tint by mask, clear coat by mask, lamps,
  flakes, the wheels' roll), the shadow stand-in and the counts are all unverified. `tsc` passes.
- The far copy is lumpy seen closer than about 30 m (it is used from 42 and 45 m). The Fiat's far copy has a
  slit at a door edge.
- Door panels on the Punto and the Prius show uneven highlights: the source meshes are coarse there, and
  welding the vertices for the unwrap dropped their split normals.
- No car has a number plate. The Prius source's plate texture reads "SAN ANDREAS"; no plate part is on the
  body, so it is not seen. Italian plates are to be added in the bake.
- The Prius has clear tail-lamp lenses over a grey housing: no red by day. No taxi roof sign.
- The atlas is about half empty in places (many small charts); a tighter unwrap would sharpen everything.
- Night, the other looks and the lite tier were not looked at. The lite tier and the classic app do not use
  the atlas cars.
- The models themselves are unchanged: section 9's open questions on their origin and age stand.

### 10.2 The hero on one material (`?v=next&hero=atlas`)

The Outlaw is 26 materials and 35 draws. `src/render/models/heroAtlas.ts` merges, at load, every opaque part of
a node (the body, each wheel set) into one mesh on one material. Nothing is baked or resampled:
- the materials' textures are set side by side at their own size in three sheets (colour, metal-roughness,
  normal), each inside a 16 px border of its own repeat;
- what differed between materials is carried per vertex: colour, roughness and metalness factors, clear coat,
  how strongly it mirrors, lamp;
- the paint settings `main.ts` gives the separate materials under the redesign (clear coat on the paint, chrome
  that mirrors) are written into those per-vertex values, and the crash tint is a uniform, so `main.ts` needs no
  edit;
- windows and lenses stay as they are; a part whose texture repeats over more than three squares (the bumpers)
  keeps its own material.

Expected: about 9 draws for 35 (body 1, bumpers 1, four see-through materials, three wheel sets). Texture
memory: three sheets of 2176 px, about 76 MB with mips against about 39 MB for the 28 separate maps.
**Not verified at all:** it has not been loaded. "No visible change" needs a pixel comparison of the same held
moment with and without the switch; until that is done the switch stays off.

**Mirrored decals.** The race number and decals read mirrored on the car's far side (`review/w1-k2.jpg`): the
model maps both sides onto one picture. A fix needs a second, un-mirrored copy of those decals and new UVs on
one side, which changes the model; left as it is, by the owner's rule on the hero.

### 10.3 Tree rows

- A row tree fitted into a tight spot (scale down to 0.63) keeps at least 0.95 of its height: it gets narrower,
  not shorter, so its lowest leaves on the road side stay over 5.5 m (`avenueTrees.ts`). Not seen in the app.
- `LAMP_CLEAR` was re-read against the grown trees, measured from `trees-near.glb` (the furthest wood from the
  stem per metre of height, six row variants): 0.9 m at 4 m, 1.4 m at 5 m, 2.3 m at 6 m, 5.9 m at 7 m, 5.8 to
  9.3 m from 8 m up. At 5.0 m a lamp's shaft is clear of every limb up to 7 m; its head (8.6 m up) is in the
  crown's outer wood. Clearing the head would take 8.5 m and two trees in five. The value stays 5.0; the cure
  is lamps hung over the roadway on planted streets (the furniture milestone).
- `treeFeet(trees)` lists each row tree's foot (x, z, trunk and flare radius) for the world's tree pits.
- Not started: the crown as a vase over the road, the far crowns' white speckle, bark pale high up, dithered
  cross-fades between levels and into the impostor.

### 10.4 Not started

Street furniture (the whole of milestone 2). Two notes for it from the world lead: with `?world=drops` the
pavement ramps down to 4 cm at each zebra end over 1.45 m, so furniture and trees must take their height from
the pavement surface or stay out of the ramps (zebra ends are exported from `src/city/roadMarks.ts`).

### 10.6 In the app (2026-12-10, one sitting, 1891 x 884, `sera`, the pane hidden)

Loads: `?v=next&still` (classic), `&cars=atlas2k`, `&cars=atlas&hero=atlas` (four times, a new tab each). All came
up; no shader or WebGL error in the console (only 403s for the fonts, which the worktree's junctioned
`node_modules` causes on the review server).

**Counted with `__milano.census()`, held frames:**

| | classic | atlas |
|---|---|---|
| parked cars at A: draw calls / triangles | 133 / 438k | 11 / 284k |
| parked cars at K (9 m from the hero, from the road side) | 113 / 418k | 8 to 9 / 290k to 348k |
| hero car | 35 / 74k | 9 / 74k (`hero=atlas`) |

Traffic was 2 to 3 calls in every load (few cars about, and the classic ones in their one-mesh copy), so it is
not compared. The whole frame's calls were not read (`renderer.info` reads zero between frames); the bench has
them.

**Frames, looked at:** `review/m1-a-atlas2k.jpg` (A: the parked rows read as real cars, glass dark with the cabin
faint behind it), `m1-k-atlas2k.jpg` (K: a white Prius, a dark Punto and a red Fiat at 10 to 15 m, in shade),
an earlier K from the pavement side (cars across the street at 25 to 40 m in their mid and far copies read as
cars; overwritten by the later K), `m1-cars-k-compare.png` (classic / atlas 1024 / atlas 2048, enlarged twice),
`m1-hero-k-compare.png` (classic / merged / difference x8). Taken, seen only as crops in those sheets:
`m1-a-classic.jpg`, `m1-k-classic.jpg`, `m1-a-atlas-hero.jpg`, `m1-k-atlas-hero.jpg`. `m1-t-atlas2k.jpg` and
`m1-hero-a-compare.png` were not opened.

**What the frames said, and what was changed after them (the changes are not yet seen in the app):**
- 1024 against 2048 colour at 12 to 15 m: the Fiat's stripe lettering is a little crisper at 2048 and nothing
  else differs. **1024 is the default** (`cars=atlas`, about 40 MB for three cars against about 55 MB classic);
  2048 is `cars=atlas2k` (about 91 MB).
- The dark Punto looked dirty: blotches and pale lines at door edges. The weld for the unwrap had dropped the
  sources' normals: they are taken back from an unwelded copy now, the occlusion is baked with 128 samples and
  applied at 0.55. `review/ca-punto-front.png` (Cycles, dark paint) is after that.
- The Fiat's headlamps read as switched on by day (0.18 of a white housing): 0.04 now.
- The Fiat's plate read "ASSETTO CORSA" (the source's own picture; section 2's licence note stands). Its white
  field is repainted in the bake as an Italian plate with an invented number, the same on every Fiat
  (`review/ca-fiat_500-rear.png` is before the plate was given more atlas area: its letters were a smear).
- Far copy: across the street at 25 to 40 m nothing lumpy was seen; parked cars switch to it at 45 m, traffic at
  42 m (`main.ts`). Not watched in motion.
- The cars the classic and the atlas loads park in a given bay differ (the model is picked by the order the
  files arrive in), so the sheets compare neighbours, not the same car.

**The hero, merged.** Three faults were found against the classic frame and fixed: the sheets were put together
on a 2D canvas (which blends maps that carry alpha), the paint was given a clear coat the file's standard
materials never take, and each part's reflections were scaled by an `envMapIntensity` the renderer does not use
with the scene's environment. After the three, the flank at K matches to the eye; the lower body and wheels
still differ by a mean of 10 of 255 over the crop, with the rims a shade paler. Part of that is the two loads'
different neighbours in the reflections; the rims are not explained (the sheets were filtered at anisotropy 4
against the maps' 1; set to 1 since, not re-checked). **Not proven unchanged: the switch stays off.** The proof
needs both heroes in one load at one held moment, which the switch as built cannot give (it is read at load).

**Second sitting, one load** (`?v=next&cars=atlas`, the later bake; no console error): after seven seconds of
driving, a traffic Prius moving at 7.5 m/s seen from 9 m (`review/m2-traffic.jpg`, looked at): its wheels sit in
their arches, so the roll in the vertex shader holds; the steer was not seen (a straight). Its dark paint was
blotchy: the coat at roughness 0.06 mirrors tree and sky sharply, and every facet of these coarse panels shows
as a streak. Tried on the held frame (`m2-traffic-coat-compare.png`, looked at: as built / coat roughness 0.22
and occlusion 0.35 / the coat also at 0.35 strength): the second reads clean and still lacquered. Now in the
code: coat 0.6 at roughness 0.22, occlusion 0.35. A streak stays on the Prius's front door (the source mesh's
own normals there). `m2-k-atlas.jpg` was taken and not opened. The classic cars were not put beside these again,
so "as clean as classic" is not yet shown.

**Not done in the app:** a drive (wheels rolling, level changes in motion), night (lamps), the lite tier, the
other looks, the row trees' height clamp, timing of any kind.

### 10.5 How to run

- Bake: `blender -b --factory-startup --python tools/blender/car_atlas.py -- [fiat_500|punto|prius] [--base 1024]`.
  Headless, CPU only, Idle priority, 8 GB of commit headroom first.
- Judge: `blender -b --factory-startup --python tools/blender/car_atlas_render.py -- <name> review/<file>.png
  --view lods|front|rear|side|top [--tint r,g,b] [--faces]`.

### 10.7 Hand-off (the sitting stopped here: its context was long)

State: branch `models` in the worktree `D:\v.o-wt\portfolio-projects\corso-models` (junctions to the main
checkout for `node_modules`, `public/models`, `public/textures`, `models`, `review`). The car outputs are in
`public/models/cars` beside the classic files. Blender jobs: headless, CPU, Idle priority, 8 GB of commit
headroom at the start, one at a time. App loads: the desk lock first (`tools/perf/desk-lock.sh`), a review
server from the worktree on its own port (`vite ... --config vite.review.config.ts --port 5192`), a new tab per
load, 1891 x 884.

In order:
1. **Cars, last look.** One load with `?v=next&cars=atlas`: the dark Punto after the normals fix, the Fiat's plate
   from behind, headlamps by day, then a drive from A (wheels rolling and steering, the level changes at 20 / 45 m
   parked and 24 / 42 m traffic) and one night frame (lamps through the mask). Then hand the coordinator the
   bench run. The default flips only when the atlas cars read at least as clean as the classic ones close up at
   K, at A and in motion (the coordinator, on `m1-cars-k-compare.png`: the dark Punto blotchy, the Fiat's paint
   with orange patches; both frames are from before the normals fix).
2. **Hero.** Two things to settle first: the merged body casts a shadow from every part (64k triangles in the
   census against 56k: the classic path casts only parts over 0.6 m), and no classic-against-classic pair was
   taken, so the reflection probe's state between two loads may be part of the difference (force the probe before
   each shot). Then prove or drop: load both heroes in one page (call `mergeHero` on a clone and swap the two at one
   held moment), compare pixel by pixel with grain off. The rims are the open difference; if it will not go to
   zero, keep the 35 draws.
3. **Cars, what is still wrong:** no plates on the Punto and the Prius (no plate part in the sources: add a small
   quad front and rear in the bake); the Prius's tail lamps have no red; a taxi sign for the white Prius; a
   tighter unwrap (the atlas is about half empty); block-compressed textures; a contact shadow under every car
   (the look plan's item 9).
4. **Trams** were not touched: 28 draws, the Kaohsiung livery and logo, an interior that is 59% of the triangles
   (section 5). The same bake would take them to a few draws and is where the *giallo Milano* livery goes.
5. **Street furniture** (milestone 2), in the brief's order: tram poles and span wires, lamps hung over the
   roadway (which also cures the lamp heads in the plane crowns, 10.3), signals and signs, panettoni, bins, the
   edicola, bike racks, ATM shelters. `furniture.py` exports without UVs and `loadCarModels()` flattens it to
   vertex colours: both go first (section 8). Heights from the pavement surface, not 15 cm (10.4).
6. **Trees:** the crown as a vase over the road (generator), the far crowns' speckle (the leaf cards' lit term on
   far copies), bark pale high up, dithered cross-fades between levels and into the impostor.

---

## 11. Build record (2026-12-10, second models sitting): the cars cleaned, the street kit, tree hand-overs

Continues section 10 on branch `models`. Everything is behind `?v=next`. Frames are in `review/` (`n0` to `n5`);
each one named here was looked at unless it says otherwise. Nothing here was timed.

### 11.1 Atlas cars: what was wrong, and what the bake does now (`tools/blender/car_atlas.py`)

The first classic against atlas pair of this sitting, same bays in both loads (`review/n1-ka-classic.jpg`,
`n1-ka-atlas.jpg`, `n1-kb-classic.jpg`, `n1-kb-atlas.jpg`, the drive as sheets `n1-mo-classic.jpg`,
`n1-mo-atlas.jpg`): the atlas cars were **not** as clean as classic. Two faults, both in the bake:

- **Dents and blotches on every panel** (the white Punto's doors at 6 m, the dark Prius's wing). Not the coat and
  not the occlusion: the normals. Blender holds a custom normal relative to the faces round its vertex, so every
  cut by material, every weld for the unwrap and every join bent the normals along its border, and the copy taken
  to restore them from had already been cut. The source's normals are now read once at import as plain numbers
  (a corner attribute), carried through every step, and written back on the near copy at export. Parts made in
  the bake (cabin, plates) keep their own. Before and after in Cycles, same view and dark paint:
  `n0-punto-rear.png` against `n2-punto-rear.png`.
- **Smeared flanks from 20 m** (`n1-kb-crop-atlas.jpg`: the white and the red Prius across the street). The mid
  copy was the body simplified on the near copy's atlas, which is many small charts: collapsing edges dragged the
  picture across chart borders. The mid copy now has its own unwrap and its own 512 px set (`<name>.mid.base`,
  `.fx`, `.mask`), baked from the near copy as the far copy's is, and its normals are worked out afresh with
  creases at 40 degrees (`n2-prius-lods.png`: near, mid, far side by side).

Also in the bake:
- **Italian plates** on the Punto and the Prius, front (360 x 110 mm) and rear (520 x 110 mm): a thin box found
  by casting at the body on the centre line, stood 4 mm proud of the furthest point it covers and leant as the
  body leans, so it cannot fight the bumper for depth. The face is drawn as flat shapes (white field, the two
  blue bands, twelve stars and I, the ring and MI, black characters in Blender's built-in font) and read back
  as a picture; invented numbers, one per model (`FK 284LM`, `GD 615RT`). The plates are in the near and mid
  meshes and baked into the far copy's picture (`n2-punto-front.png`, `n2-punto-rear.png`). The Fiat keeps the
  repainted plate of section 10.6.
- **The Prius's tail lamps**: its clear lenses behind the rear axle are now red lenses (a red see-through part at
  the near level, baked red for mid and far, lit at night through the mask).
- The unwrap no longer corrects for the aspect of a material's picture (the plates' is 4.7 to 1 and came out a
  strip 20 px wide).
- `car_atlas.py` no longer runs on import, so `furniture.py` can use its bake helpers.

In the app: `atlasCar.ts` loads the mid set (`midTex`), `modelFleet.ts` gives the mid copy its own material (the
same program, so no new shader). A bay's model is picked by name, not by which file arrived first, so two loads
park the same cars (`modelFleet.ts`).

Cost against section 10's atlas cars: draws unchanged (near 2, mid 1, far 1 a model and fleet). Texture memory
+4.2 MB a car for the mid set (three 512 px maps with mips), 12.6 MB for three: about 53 MB in all against about
55 MB classic. Download +0.28 MB a car. Triangles: near +20 (plates), mid about +300.

### 11.2 The street kit (`tools/blender/furniture.py -- --kit`, `src/render/models/streetKit.ts`)

Milan's street furniture on one atlas, drawn in three calls.

**The parts** (modelled by rule in Blender from the same builders as the classic signal, lamp and shelter, which
are in the kit too): `tram_pole` (7 m tapered steel pole: cast base, collar, clamp ring, finial), `hung_lamp`
(the lantern on a span wire), `lampione`, `signal`, `shelter`, `bollard` (cast-iron post), `panettone` (the
concrete dome), `bin` (the green litter bin with its hood), `rack` (five bike hoops), `edicola` (a kiosk with its
covers and awning), and six Italian signs on galvanised poles: `sign_stop`, `sign_precedenza`, `sign_sosta`,
`sign_pedoni`, `sign_trenta`, `sign_dritto` (faces drawn as flat shapes and read back as pictures, as the plates
are). Renders: `review/n3-kit-tall.png`, `n3-kit-kerb.png`.

**The bake.** Every part is unwrapped at one density (signs three times that), packed into one atlas, and baked
on the CPU: occlusion (96 samples, each part standing alone on a floor), colour with blotches of grime and a
darker foot, roughness and metalness by material, a glow mask for lamp bowls and an opacity for the shelter's
glass. Files: `street-kit.glb`, `street-kit.base.webp` (1024), `.fx.webp` (512: occlusion, roughness, metalness),
`.mask.webp` (256: glow, opacity).

**One draw for many kinds** (`KitBatch`). An instanced mesh draws one geometry, so a kind of prop used to be a
draw call. A batch's geometry holds all of its parts, each vertex tagged with its part's number; each copy says
which part it is in the red of its instance colour (which the distance culler already carries); the vertex
shader throws the other parts' triangles out of the clip volume, in the shadow pass too. Two batches: `kit-tall`
(tram pole, hung lamp, lampione, signal, edicola) and `kit-kerb` (bollard, panettone, bin, rack, the six signs).
The shelter is a third draw (its glass is see-through). The cost of the trick is vertex work: every copy runs
all of its batch's vertices.

**Rules** (all placement by rule, re-counted on the roadway: `stats.onRoad` must be 0):
- every part goes 12 cm into the pavement and stands at 15 cm, so where `?world=drops` ramps the pavement down
  to 4 cm nothing floats;
- tram streets are lit from their own overhead: at every second pole a lantern hangs from the span wire, 0.42 of
  the way to the track, no two within 24 m; lamp posts keep 26 m from a lantern (`tramWires.ts`,
  `nightLights.ts`: the overhead is now laid out before the lamps, and the lanterns have their night pools);
- cast-iron posts no longer line every kerb every 6 m (49,593 of them): a panettone at the corner and posts for
  the next 12 m (6 m on a side street) at each end of a street that meets a junction (`streetLife.ts`);
- the bin about every 48 m as before; a no-parking sign 17 m into one main street in three, a 30 sign at the
  start of a 30 km/h street; stop and give-way signs where they were, now the kit's;
- five bike hoops where the pavement is 3.6 m wide or more (walls from `build.walls`), about one street side in
  eight; an edicola by a junction of main streets where the pavement is 5.6 m or more, 350 m apart at least.

**In `main.ts`** (the lines are few and marked): the kit is loaded with the other models under `?v=next`
(`?kit=0` keeps the older props, for comparison); two batches are handed to `StreetFurniture`, `tramOverhead`,
`streetLamps` and `streetLife`; the overhead is laid out before the lamps; the two batches are built and given
to the culler. `tramWires.ts`, `streetLife.ts` and `nightLights.ts` were not on this lead's list: the first two
are this milestone's subject; in `nightLights.ts` only the lamps' placement and the posts' model changed.

**Draw calls, by construction** (to be counted in the app): before, when all are in sight: signal poles 1,
signal lamps 1, stop signs 2, give-way signs 2, shelters 1, lamp posts 1, pools 1, tram poles 1, wires 1,
bollards 1, bins 1: 14. Now: signal lamps 1, shelters 1, pools 1, wires 1, `kit-tall` 1, `kit-kerb` 1: 6.
Texture memory +7.4 MB (5.6 + 1.4 + 0.35 with mips). Download +0.4 MB.

### 11.3 Trees (`planeTrees.ts`, `avenueTrees.ts`)

- **Hand-overs.** Within a few metres of a switch distance (34 m, 100 m and the impostor's) a row tree is drawn
  at both levels, and each level's material keeps its share of the pixels of one screen pattern, weighted by the
  distance from the eye to the tree's foot: the two always add up to one whole tree. Each level has its own
  material (the same program) reading its band; the sorter lists a tree at both levels one sort step sooner than
  its hand-over begins. Only where detail goes by the eye's distance (`CULL.lod` with a view); shadows are cast
  by the stand-ins as before and do not fade. Cost: no new draw; more near and mid copies in the lists (the near
  list reaches 43 m, not 34).
- **Far crowns' speckle**: from 60 to 150 m a leaf card goes matt, keeps only the crown's rounded normal and
  takes the mean of its lit pane.
- **Bark high up** is darker and greener from 4.5 to 11 m.
- `LAMP_CLEAR` stays 5.0 (section 10.3); on tram streets the posts are gone (11.2).
- Not started: the crown as a vase over the road (the generator), a fade for park trees (`Forest`).

### 11.4 In the app (one sitting, three loads, 1891 x 884, `?v=next&lw=all&still`, `sera`)

Loads: `&cars=atlas` (kit on), `&cars=atlas&kit=0` (the older props), `&cars=atlas` again after the kit's tones
were lifted. In each every program linked (`__mk.broken()` empty) and the console held only the review server's
403s for the fonts. The first load of the sitting (before the re-bake) was the classic and atlas pair of 11.1.

**Cars: the frames the default was flipped on.** Same bays, same moment, classic above, atlas below:
`review/n5-cars-k-pair.jpg` (the white Punto at 6 m, the far row at 25 to 40 m: the Punto's doors are clean, the
mid copies across the street hold their flanks, white cars are white where classic's were mint) and
`n5-cars-ka-pair.jpg` (the dark Prius at 9 m: smooth doors and wing, a red tail lamp, where classic is a black
mirror with a streak at the roof line). The drive from A, twelve frames a second apart: `n5-mo.jpg` against
`n1-mo-classic.jpg`. On these `CAR_ATLAS` is now the default under `?v=next`; `?cars=classic` draws the old
files. What classic still does better: its rims read silver in shade, the atlas rims near black (metalness 0.9
with nothing bright to mirror); its dark paint is glossier. Parked cars at A: 10 to 11 calls (classic: 133).

**Not shown for the cars:** traffic close up after the re-bake (wheels steering on a turn), the plates and the
Fiat's lamps at 3 m in the app (seen in Cycles only: `n2-*.png`), night on a moving car, the lite tier (which
now takes the atlas cars' far copy too), `cars=atlas2k`.

**The kit.** `n5-kit-sheet.jpg` (twelve close views: hung lamp, signal, edicola, lampione, panettone, bin, rack,
signs, tram pole) against `n4-kit-sheet-old.jpg` (the same cameras, older props); `n5-h.jpg` against
`n4-h-old.jpg`; night: `n5-night-pair.jpg` (a lantern lit over the tram street with its pool; the hero by parked
cars). Counted in the app (`stats`): 3,355 tram poles, 777 lanterns, 6,603 cast-iron posts (48,919 before),
2,257 panettoni, 6,101 bins, 119 racks, 21 edicole, 267 signs by the new rules; 0 on a roadway.
`census()` at H: the older props 7 calls and 30k triangles, the kit 2 calls and 108k triangles (41k tall, 67k
kerb); at A 2 calls and 160k. The triangles are the price of one draw for many kinds: say so to whoever times it.

**What the kit frames say is still wrong:**
- the iron reads near black in shade even after the lift (a material colour of 1.35 on the atlas); the bake's
  iron wants to be lighter at the source and the lift removed;
- an edicola stands on a park's edge (`n5-kit-sheet.jpg`, third cell): the rule asks for room and for no wall,
  not for paving. It wants `surfAt` (paving only);
- the stop, give-way and no-parking faces were not caught face on in the app (seen in `n3-kit-kerb.png`);
- a tram pole stands hard against a house corner (`n4-tram1.jpg`): the older placement, not changed;
- the bollard, the panettone and the dark parts were not judged close in open sun;
- no levels of detail: a kit part far away is drawn whole, and every copy pays for its batch's other parts;
- shelters were not looked at in the app; the lantern's span wire is the tram's (no wire of its own).

**Trees.** With the hand-overs on, 90 frames at 1/30 s from A: the mean change between frames runs 5.4 to 9.8
with no spike (the strip of crops was too large to save: the figures are the only evidence of the hand-over
itself), and the drive sheet `n5-mo.jpg` shows whole trees in every frame. Not shown: a hand-over caught mid-way at full
size, the impostor hand-over at 320 m, the far crowns' speckle and the bark from a far view (`c1-far.jpg`'s
camera), any of it at night or in another look.

### 11.5 Hand-off

Branch `models`, worktree `corso-models`, review server `vite --config vite.models.config.ts` (port 5192, its own
dependency cache; the file is local, not in the repository). Blender from Git Bash through PowerShell
(`Start-Process ... -PassThru`, then `PriorityClass = 'Idle'`): `cmd //c start /LOW` hung.

In order:
1. **Kit, to finish:** lighter iron in the bake (then drop the material's 1.35), the edicola on paving only,
   signs and shelters face on in the app, a far level for the two batches (or a shorter reach for the kerb one),
   the kit in open sun and at night across a whole junction. Then the rest of the brief: Italian signal heads
   on arms over wide junctions, the hung lamps on streets without trams (span wires need house-front anchors:
   `build.walls` has no heights), ATM stop poles.
2. **Cars:** brighter rims (metalness 0.55 in `finish_of`), a plate number per car (one per model now: two
   Puntos side by side show the same plate), a taxi sign, block-compressed textures, the contact shadow.
3. **Trees:** the crown as a vase over the road (`plane_trees.py`), the hand-over for park trees, the far views
   named above. `treeFeet()` is untouched.
4. **Trams** (28 calls at A in `census()`): untouched; the car atlas bake would take them to a few draws.
5. **Hero:** as section 10.7 left it; `hero=atlas` stays off.

### 11.6 The last load (the branch rebased on main, `?v=next&lw=all&still&world=drops`, then the app without `?v=next`)

- Both loads came up; every program linked; the console held no error. Without `?v=next` the older props and
  the classic cars are drawn as before (`review/n6-classic-app.jpg`, taken and not opened).
- The hand-over bands read 34, 100 and 320 m with half-widths 3, 8 and 16 (not switched off), and at A 48 tree
  copies were drawn for 39 trees: nine stood in two lists. `review/n6-fade.jpg` (opened): from inside a crown in
  a hand-over the leaves show the screen pattern as a fine stipple and nothing shows through them. That stipple
  is the price; a hand-over seen from the street at full size is still not on file.
- **Three checks were tried and their crops missed** (the camera's target sits low in the frame, the crops took
  the middle): the dark Punto and the Fiat close up in the app (`n6-cars-close.jpg` shows their roofs only), a
  post at a zebra end with the dropped kerbs, and a kit part's shadow in open sun (`n6-kit-checks.jpg`: the
  signal reads well close up, in shade). So: the dark Punto and the Fiat are judged clean in Cycles only
  (`n2-punto-front.png`, `n2-punto-rear.png`, `n2-fiat_500-rear.png`); that the shadow pass throws out the other
  parts of a batch rests on no frame showing a wrong shadow, not on one showing a right one; nothing floating
  at a ramp rests on the 12 cm root, not on a frame.
- The kiosks are held back (`EDICOLE` in `streetLife.ts`) until their rule tests what they stand on.

---

## 12. Build record (2026-12-10, third models sitting): materials in the shader, the kit's rules, park trees, trams

Continues section 11 on branch `models`. No Blender work in this sitting: everything below is shader, placement
rule or runtime code. Frames are in `review/` (`md1` to `md4`); each one named here was looked at unless it says
otherwise. Loads at 1891 x 884, `?v=next&look=sera&still`, a new tab each.

### 12.1 Materials (milestone 1)

Three loads: the tree as section 11 left it with the new code behind uniforms (tuned on held frames), the classic
cars (`&cars=classic`), and the new code with the chosen values. The same six views in each (`md1-before-*`,
`md1-classic-*`, `md1-after-*`; the views are `{ cam: [x, z, distance, polar, azimuth] }`: v1 -627.6, -1176, 7,
1.45, 205; v2 -609, -1156, 7, 1.45, 25; v3 1270.5, 1329, 6.5, 1.4, 232; k0 -627.5, -1184.5, 4.5, 1.38, 170;
k1 -615.1, -1172.9, 9, 1.3, 200; k2 -681, -1171, 12, 1.25, 20). Every program linked in each load.

**Atlas cars' rims** (`atlasCar.ts`). The bake gives rims metalness 0.9 at roughness 0.3: a metal is only as
bright as what it mirrors, and in a street in shade that is the street, so the rims read near black where the
classic ones (grey paint, metalness 0, roughness 0.85) read silver. No re-bake: the shader finds rim texels by
their baked finish (metalness 0.76 to 0.84 and up, roughness 0.17 to 0.44, not paint), which no other part has
(chrome is 0.08, the discs 0.7, lamp housings 0.16), and draws them as silver paint under lacquer: metalness 0.25,
roughness 0.4, colour x1.1. Where the selector lands, painted red: `md1-rims-a.jpg` (the Fiat's and the Punto's
wheels, nothing else in the crop); measured on the atlases offline, it takes the wheel faces and the rim barrels
at all three levels. Result: `md1-cars-v1.jpg` (classic / atlas as built / after): the rims now read silver in
shade, as classic's do.

**Dark paint** (`atlasCar.ts`). Section 10.6 softened the coat to 0.6 at roughness 0.22 when the bake's bent
normals streaked every panel; section 11.1 fixed the normals, so the coat goes back to full strength at roughness
0.08, the base layer under it from 0.42 to 0.3, and the far copy (no coat) from 0.22 to 0.16. Tried on held
frames at 0.12, 0.07 and 0.035 (`md1-paint-a.jpg`); 0.08 chosen. After: `md1-cars-v1.jpg` (the dark Punto now
mirrors the canopy and sky on its bonnet and roof; classic's Punto is matte black: its source paint is roughness
1), `md1-cars-v3.jpg` (a blue Punto at H: metallic and lacquered where as built read as matte plastic and classic
as flat navy), `md1-cars-v2.jpg` (a dark Fiat and a red Prius). What a sharper coat shows: a canopy's dapple on
roofs and bonnets under the plane trees (`md1-kit-k0.jpg`, the orange roof in the foreground) and a mottled
reflection on the grey Fiat's livery door; read as reflection, not dirt, at these sizes. Night (`md1-night.jpg`):
nothing wrong; the reflections are dimmer with the environment. Across the 20 and 45 m switches
(`md1-lods-a.jpg`, still): no step in gloss between near, mid and far seen; not watched in motion.

**The kit's iron** (`streetKit.ts`). The bake gave paint on iron a metalness of 0.2 to 0.6 (iron 0.55, cast iron
0.5, the bin's green 0.25), so half its colour went and the rest mirrored the street: black in shade even with
every colour lifted by 1.35 (`n5-kit-sheet.jpg`). Now painted texels (metalness 0.12 to 0.7) are dielectric,
lifted by 1.3 and kept at a luminance of 0.04 or more (a black-grey paint; cast iron's bake is about 0.013);
galvanised steel (0.75, 0.8) stays metal, and the 1.35 on everything is gone, so sign faces, concrete and glass
are as baked (a white face at 1.35 was an albedo over 1). Where it lands: the selector in red in `md1-kit-1.jpg`
(lamp post and bollard). After: `md1-kit-k1z.jpg` (a lampione and a bollard in shade, 1.5x: dark green paint with
its form, where as built was a black cut-out) and `md1-kit-k2.jpg` (a tram pole and a bollard in sun: olive-grey
paint, not black-brown). `md1-kit-k0.jpg` missed its bollard (a parked car in front).

**Cost.** Draw calls, textures, downloads: none. Programs: the same count (keys `car-atlas-v2`, `street-kit-v2`).
Per fragment: a few compares and multiplies.

**A side effect not looked at.** The kit's lamp bowls glow by `diffuseColor` times the mask, and the old 1.35 on
every colour was in that product, so lanterns, lampioni and the shelter's advert now glow about a quarter less,
by day and at night (for the world lead, who lights the kit's lamps). Galvanised poles, the racks and the
panettoni lost the 1.35 as well and were not judged after.

**Not shown:** cars in open sun close up (every car view this sitting was in shade or half shade: the low sun
leaves the streets' floors in shade); the traffic cars' materials were not set to the "as built" values in the
before frames (only the parked ones), so a moving car in those frames is already "after".

### 12.2 The street kit (milestone 2)

Two loads: `?v=next&look=sera&still&world=drops` (the kiosk rule's first form), then plain with the rules below.

**Kiosks** (`streetLife.ts`, `main.ts` one line, marked). The rule found room behind the kerb and no house front,
and put one on a park's lawn (`n5-kit-sheet.jpg`). The ground's surface ids (`build.worker.ts`): 3 is sidewalk,
plaza and parking (parking reads as roadway to the raster), 5 the footpaths, 2 parks, pitches and gardens, 4
water; the sidewalk is a band of a few metres, and behind it the ground is 0 (so is a kerb). Paving everywhere
under the kiosk placed none, so the test is: the centre on 3 or 5, and nothing of the plinth (a ring of 1.9 m)
or the walkers at its counter (2.4 m further from the kerb) on 2 or 4. Also 15 m from a mapped bus stop (one
stood against a shelter). `EDICOLE` is gone; the kiosks are on under `?v=next`: 15 (21 by the old rule).
Every one on one sheet, from the street at three quarters: `md2-kiosks.jpg` (first form; all on pavement or a
plaza, none on grass; the one by the shelter is cell 11, gone since). The final set is 15 too, so at least one
kiosk the bus-stop test let in was never looked at: it rests on the surface test alone.

**Shelters** (`streetFurniture.ts`, `main.ts` one line, marked). Face on (`md2-shelters.jpg`): the open side
and bench face the street, the ATM roof band, the glass and the side panel read. But 43 of the 323 stood with
their centre inside a house and 51 more had their back within a metre of a front. A shelter now needs its
footprint (3.7 by 1.6 m) clear of every house and its back 0.3 m from a front; where the pavement has no room
the stop has no shelter. Counted in the second load: 237 shelters, 86 skipped, none inside a house, all on
surface 3; `md2-shelters-after.jpg` (eight face on).

**Signs face on** (`md2-signs.jpg`): stop, give-way, no-parking and 30 read right, face to the street. Counted:
68 stop, 197 give-way, 69 no-parking, 198 30-signs (`sign_pedoni` and `sign_dritto` have no rule yet).

**Shadows.** In `sera` the low sun leaves almost every kit part in the houses' shade (`md2-sun.jpg`: a lamp post
and a bin by a park, a lamp post at a kerb; no clear shadow of their own). For the test the sun was raised to
55 degrees in the page (`LOOKS.sera`, put back after): `md2-shadow-hi.jpg`. The hung lantern throws a round
shadow on the setts, the poles thin lines; no shadow of another part of the batch anywhere, so the depth pass's
pick holds. Not seen in the real `sera` sun.

**Posts at zebra ends** (`?world=drops`). 636 kit copies stand within 2.2 m of one of the 7,448 zebra ends
(`build.roadMarks.crossings`). The 24 of them within 400 m of the camera at H were measured by a ray down onto
the pavement mesh: its top under them is 0.040 to 0.150 m, and a part's foot is at 0.03 (it stands at 0.15 and
goes 12 cm in). None floats; at the lowest ramp a foot is 1 cm into the pavement. `md2-zebra-feet.jpg` (close
views; several cameras landed in houses) shows feet in contact where they are in frame.

**Levels of detail.** The parts were made non-indexed at load; indexed, a copy of `kit-tall` runs 2,786
vertices in place of 6,816 and one of `kit-kerb` 2,081 in place of 4,872, for the same triangles and calls
(`census()`: at A 36 tall and 48 kerb copies, 82k and 78k triangles; at H 19 and 41). A cheaper far part set is
not done: the batch draws every part's vertices for every copy, so a far set means a second draw per batch,
and what is left to save after indexing is under about 0.1 M vertex runs a frame at A and H. A shorter reach
for the kerb batch (now 176 m in the chase view) is the free cut if the bench asks for one.

**Cost.** Draw calls: none added. Vertex work of the kit: down 2.3 to 2.4 times. Load: the shelter and kiosk
tests are a few thousand point tests at boot (not timed).

### 12.3 Trees (milestone 3)

**Park trees** (`props.ts` `Forest`, `planeTrees.ts`, `main.ts` one line, marked). The parks' grown planes and
limes now take their detail by the eye's distance, like the rows, and hand over by the rows' dithered fade on
bands of their own: near to mid at 45 m (half width 3), mid to the cards at 130 m (half width 8). The fading
materials are new materials on the rows' textures and programs (`fade.on(bands)`); the cards that take over
use a copy of the cards' material with the fade. By construction (not counted against a before): no mesh is
added, but a kind with trees inside a band draws both of its levels, and the faded cards are one more program
(`leaf-cards-v6-fade`: 8 calls in a park view after; no census was taken before).
- A park tree walked through its 45 m hand-over, a metre a frame (`md3-park-walk.jpg`, top with the fade,
  bottom without): the change from mid to near is spread over about six frames; nothing is missing or doubled.
- What changed with it: by the eye's distance the near copy now begins 45 m from the eye, where it began about
  45 m from the view's centre (about 63 m from the eye at the chase camera). So park trees between 45 and 63 m
  from the eye are the mid copy now (top row, first frames: a darker, coarser crown). Fewer near copies; if the
  look wants them back, the distances are `grownR` and want +18 m.
- A still at the 130 m band (`md3-park-band130.jpg`): the same with and without.
- Frame-to-frame change over 150 frames of a camera moving through the park: no spike with or without the fade
  (the camera's own motion is the whole signal at this measure).

**The rows' hand-over in motion** (the live harness, main's code: `_corso-models-tools/jobs-handover.json`, a
drive from A with the eye's distance to every row tree recorded each frame; eight full window frames 6 to 13 s
in: `md3-ho-1.jpg` to `md3-ho-8.jpg`; crops at the trees then in a band: `md3-ho-sheet.jpg`). At 34 m (frame 5)
and 100 m (frames 1, 4, 6) the trees mid-way are whole, and the crowns' edges against the sky carry the screen
pattern as a fine dot (frame 4, the right-hand crown, is the clearest). At 320 m every tree in the band was
behind houses in these frames: the impostor hand-over is still not on file. Load 41 s on the harness, no error.

### 12.4 Trams (milestone 4)

The tram (`tram.glb`, a CAF Urbos 100) is painted for Kaohsiung: white with orange chevrons
(`md4-tram-side.jpg`, left). It reads as a real modern tram in form and in motion, but not as a Milan one. Under
`?v=next` its white paint and chevrons are now laid in a warm yellow (237, 181, 27) in the shader, the picture's
shading kept; the window band, roof gear, glass and signs stay (`tramView.ts`). The test was tried on the
textures offline first: the source's white is a cool 200/216/232, so the white test takes light, grey to
blue-grey texels and not the mid-grey roof. Frames: `md4-tram-side.jpg`, `md4-tram-front.jpg` (own livery |
yellow, the same held moment), `md4-tram-motion.jpg` (six steps of 0.6 s: the modules hold together on the
curve; several of these cameras landed behind a house). No tram was near A in these loads (238 m and more).
Cost, by construction and not counted: no call or texture added; the exterior materials compile under the key
`tram-livery-v1` (the program count was not read after).
The constants were tuned through a uniform and then written in; the written form was not loaded again.
Not done: the tram's 28 calls (that wants the bake), its interior, a tram at night.

**Not loaded this sitting:** the tree as rebased on main for the merge, the app without `?v=next`, the lite tier.

### 12.5 Hand-off

Branch `models`, worktree `corso-models`, review server `vite --config vite.models.config.ts` (port 5192, its own
cache, `fs.strict` off; the file is local). Page helpers outside the repository in
`D:\v.o-wt\portfolio-projects\_corso-models-tools` (`rv.js`, `m2.js`, `views1.js`, `pairs.mjs`); they need the
look lead's `mk.js` loaded first. This sitting's frames are `md1-` to `md4-` (another sitting uses `q1-`).

In order:
1. **Cars:** one look at a car close up in full sun (none was found in `sera`'s streets), and the gloss across
   the 20 and 45 m switches in motion. Then section 11.5's list: a plate number per car, a taxi sign,
   block-compressed textures, the contact shadow (the last three want the bake).
2. **Kit:** the impostor of a kiosk's counter side (its orientation was not judged), `sign_pedoni` and
   `sign_dritto` rules, signal heads on arms over wide junctions, hung lamps on streets without trams, ATM stop
   poles where a shelter has no room (86 stops now have nothing).
3. **Trees:** decide the parks' near distance by eye (45 or 63 m, 12.3); the impostor hand-over at 320 m seen in
   a view where the band is not behind houses.
4. **Trams:** the bake (a few draws, the yellow in the atlas), a tram at A in motion on the live harness once
   this branch is merged.
