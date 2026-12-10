# Corso: brand and interface

The guidelines, written as checks. A check passes or fails by what is on screen or in the code. The owner's
standing brief (`F:\Porfolio-projects\design-language\BRIEF.md`) is the bar; where this file and
`design/DIRECTION.md` §3 disagree, the brief wins and the difference is named here.

Everything described is behind `?v=next`. The classic app keeps its own markup and stylesheet.

## 1. The idea

**One line.** The line a kerb draws round a corner is the line the network learns to hold.

**The signature mechanic, in one sentence.** You pick a place, a line is drawn to it, and you watch a small
network hold that line through real junctions; the same stroke draws the mark, the loader, the planned line
on the street and the trip's progress.

- Check: nothing else on a screen competes with the line. The loader has the word and the line; the drive has
  the picture and the line; the sheets are paper and text.

## 2. The mark

A **C** drawn as a kerb: one stroke that runs straight, rounds two corners on a 3.5 m radius and runs on, with
the car as a signal-orange dot on its upper end.

- The radius is the map pipeline's: `tools/build-map.mjs`, `KERB_RADIUS = 350` (cm). Every junction in the
  city is rounded with it.
- The drawing is in metres (`src/brand.ts`, `MARK`): 8.4 wide, 10.5 high (three radii), the lower arm one
  radius longer than the upper.
- The dot sits where Bodoni puts the ball of an *r* or an *s*, so the mark and the wordmark share a detail.

| Cut | Use | Kerb | Dot radius |
|---|---|---|---|
| `display` | 96 px and up | 0.28 m, the width of a real kerb stone | 0.65 m |
| `text` | 24 to 96 px: the header, lockups, app icon | 0.75 m | 1.1 m |
| `small` | under 24 px: favicon, tab | 1.35 m | 1.9 m |

**Alternatives drawn and why this one** (`review/brand/mark-alternatives.png`, each at 120, 32 and 16 px beside
the wordmark):
- A, one corner (the literal reading of DIRECTION §3): reads as a hook or a Greek gamma, not a C. Rejected.
- B, two corners with the dot in the mouth: reads as a C, but the dot floats and the shape is close to a
  record or power symbol.
- C, two corners with the dot on the upper end: **chosen.** Reads as a C at 16 px, the dot has a place
  (the end of the kerb, the ball terminal), and the hairline cut sits with Bodoni's own hairlines.
- D, the same with a long lower run: more street, less C; at 16 px it reads as an L.
- E, a round arc with a terminal dot: a generic C; the kerb geometry is gone.

Checks:
- The mark is never redrawn: it is generated from `MARK` (`tools/brand/assets.ts`, `markSvg()` in
  `src/brand.ts`).
- Clear space on every side: one corner radius (a third of the mark's height).
- The dot is always signal orange. The kerb is ink on paper or film white on the picture, nothing else.
- Not below 12 px high. Not rotated, outlined, filled or set on a busy part of a picture without the film cut.

## 3. The wordmark and lockups

*Corso* in Bodoni Moda italic 400, tracking −0.02 em, outlined at optical size 96 so no file depends on an
installed font (`tools/brand/wordmark.json`, made by `tools/brand/outline-wordmark.mjs`).

- **Lockup** (`lockup.svg`): the mark stands on the baseline at cap height, one corner radius from the word.
- **Lockup with place** (`lockup-place.svg`): *Milano* in Schibsted Grotesk 500 at 26% of the word's size on
  the same baseline.
- In the app's header the word is live text at 32 px with the `text` cut of the mark at 22 px.
- Check: the word is never set in another face, in capitals, or in roman.

## 4. Colour

Tuned to the picture's hot, low light: the paper and the film white are warm, and the only saturated colour in
the interface is the one the street already carries as the planned line.

| Token | Value | Job |
|---|---|---|
| `--c-paper` | `#efe8da` | The loader and the sheets. Warm plaster, never over the picture. |
| `--c-paper-2` | `#e4dccb` | Figure grounds inside a sheet. |
| `--c-ink` | `#1a1510` | Type and the kerb on paper. 14.9 : 1 on paper. |
| `--c-ink-2` | `#4a4136` | Running text on paper. 8.2 : 1. |
| `--c-ink-3` | `#6b6052` | Secondary text on paper. 5.0 : 1. |
| `--c-film` | `#fbf4e6` | Type and icons on the picture. |
| `--c-film-2` | `#e0d6c3` | Secondary type on the picture (opaque, so the picture does not tint it). |
| `--c-shade` | `22, 15, 9` | The warm dark of letter shadows, the frame's edges and the network panel. |
| `--c-signal` | `#ff5b14` | **The network at work.** See the audit below. |
| `--c-stone` `#b9b2a6`, `--c-porfido` `#8f6f66`, `--c-ocra` `#d8b26a`, `--c-cotto` `#a85a3c` | | Granite, porphyry, giallo Milano, roof clay: for charts and second series. Porphyry is the Model card's second series (3.7 : 1 on paper, bars only). |

**Accent audit.** Orange means "the network at work": where its car is, the line it holds, what it is
computing. Every place it appears under `?v=next`:
1. The dot of the mark (the car), in every file in `public/brand/`.
2. The dot at the head of the loader's kerb line.
3. The planned line on the street (the 3D overlay, `RouteLine`).
4. The trip's progress line under the street name.
5. The dot beside the current destination in "Where to".
6. The live network: weights carrying signal, active neurons, the steer and throttle bars.
7. The trained network's series in the Model card's charts and diagrams (`#e4510e`, darkened for paper).

What is deliberately not orange: the focus ring, the active mode's underline, pressed view icons, the "Hand
the wheel" button, section numbers (removed), incident captions (stated in words). In the classic app these
were orange; there the accent did about ten jobs.

- Check: a new use of orange must be one of the seven or mean the same thing.
- Open: in the live network, negative weights are steel blue (`COOL` in `networkView.ts`). It is a second
  hue inside one panel, kept because the app's note says "orange positive, blue negative" and that sentence
  lives in `main.ts`.

**Type on the picture.** No paper scrims (DIRECTION §1, cause 8). Each letter carries a close shadow, as a
film's subtitles do (`--c-subtitle`), and the frame darkens at its top 132 px and bottom 240 px like a lens
does. Measured on saved frames (relative luminance under each block): the top centre of the frame reaches
0.71 at camera S and 0.87 peak at H (sky), where film white alone has 1.3 : 1.
- This is a difference from DIRECTION §3 ("no full-width scrims; a short gradient only under the text
  block"). Patches under each block were built first and looked like smudges on the sky
  (rejected on `ui-drive-bright`). The edge darkening is dark, not paper, and leaves the middle untouched.
- Not met: a guaranteed 4.5 : 1 for 16 px type over a white cloud. The honest fix is type that takes its
  colour from the picture under it (see section 11, request 3).

## 5. Type

Two families, as the owner chose: **Bodoni Moda** and **Schibsted Grotesk**. No monospace.

- Bodoni Moda is loaded as a variable font with its optical-size axis (`src/ui/fonts/`): the loader word and
  sheet headings take the display end automatically.
- Bodoni's figures 1 and 4 are hairline stems by design. On the picture the speed figure is pinned to optical
  size 14 and the Model card's figures to 20, so they hold.

| Token | Size | Face | Use |
|---|---|---|---|
| `--s-label` | 12 px | Grotesk 400/500 | Units, counts, legends, the network card, sources |
| `--s-text` | 14 px | Grotesk 400/500 | Interface text, trip line, list items, buttons |
| `--s-text-l` | 16 px | Grotesk 400/500 | Modes, links, running text in sheets |
| `--s-title-s` | 24 px | Bodoni italic | "Where to", landmark names, sheet sub-heads |
| `--s-title` | 32 px (26 on phones) | Bodoni italic | The wordmark, the street name, captions |
| `--s-display` | 56 px (40 on phones) | Bodoni roman, italic for the first phrase | Sheet headings, Model card figures |
| `--s-figure` | 84 to 148 px (76 on phones) | Bodoni roman | Speed, generation |
| `--s-poster` | 112 to 440 px | Bodoni italic | The loader word only |

Checks:
- Every `font` in `src/ui/next.css` uses a token. (One exception by construction: view labels on phones are
  hidden with `font-size: 0`, because the app appends its own text node.)
- Bodoni is never set below 24 px. Italic for names (the word, streets, places, captions); roman for figures.
- **One kind of label.** DIRECTION §3 asked for 10 to 12 px tracked capitals; the brief counts those as a
  tell. Labels are 12 px sentence case, untracked, and there is one style of them.
- Interface text is sentence case. Italian for places; English for everything else.
- Figures in running interface text are tabular.

## 6. Motion

Every move has a name, a duration and a curve in `src/ui/next.css` (`--t-*`, `--curve-*`) or in
`src/ui/kerb.ts`. No `ease`, `ease-in-out` or library default is used.

| Move | Duration | Curve | What it means |
|---|---|---|---|
| The word rises | `--t-rise` 1300 ms | `--curve-rise` (0.2, 0.9, 0.1, 1) | The name arrives from under the line |
| The kerb line draws | settles in `KERB_SETTLE_MS` 260 ms per step | exponential approach | The map is this far built |
| The paper lifts | `--t-lift` 1050 ms | `--curve-lift` (0.7, 0, 0.18, 1) | The page leaves; the film starts. Ends inside the 1400 ms the app allows before it removes the loader |
| The interface arrives | `--t-arrive` 720 ms, `--t-step` 80 ms apart, `--d-arrive` 16 px, after `--t-wait` 620 ms | `--curve-arrive` (0.16, 0.84, 0.24, 1) | Reading order: word, modes, links, places, speed, network, views, credit |
| The mode underline travels | `--t-ink` 520 ms | `--curve-ink` (0.3, 0.7, 0.1, 1) | The same line moves to the mode you chose |
| A panel opens ("Where to", the network) | `--t-open` 460 ms | `--curve-open` (0.22, 0.8, 0.16, 1) | It unfolds from its heading |
| A sheet enters | `--t-sheet` 640 ms, 48 px | `--curve-arrive` | Paper slides in from the right edge |
| A caption sets | `--t-caption` 560 ms | `--curve-arrive` | A subtitle |
| Hover and press | `--t-touch` 180 ms | `--curve-touch` (0.3, 0, 0.2, 1) | Colour only |
| The trip line advances | `--t-trip` 300 ms | linear | Matches the app's update step |
| Reduced motion | `--t-fade` 200 ms | `--curve-fade` (0.4, 0, 0.6, 1) | Every travel above becomes a fade; the line jumps to its value |

- Nothing loops. One move at a time.
- **Not yet done by eye.** The brief asks for values "chosen by watching". These were chosen on paper and
  checked on held frames (`loader-rise`, `loader-70`); they have not been watched in motion. That needs an app
  slot and is the first thing to do with one.

## 7. Icons

Drawn from the mark (`public/brand/icons/`, 24 px grid): stroke 1.5 px, corners on a 3.5 px radius (the mark's
radius at one pixel to the metre), and a filled dot wherever the car is the subject.

| Icon | Drawing |
|---|---|
| City | Four kerb corners of a crossroads seen from above, the car in the middle |
| Follow | A viewfinder of four rounded corners round the car |
| Night | A crescent and one dot |
| Perception | Three rays leaving the car |
| Place | Four ticks round the point where the car is set down |
| Network | Three inputs, two outputs, their weights |
| Turn | A line that rounds a corner into an arrow: "to", in the trip line and on the hand-over button |

- No icon library. A new icon starts from the mark's stroke, radius and dot.
- They are used as CSS masks (`src/ui/icons.css`, written by `tools/brand/icons.mjs`), so they take the text
  colour.
- Check: a pressed view is marked by the kerb line over its icon, not by colour.

## 8. Voice

Plain, exact, first-hand. Short sentences. Numbers from the Model card, not adjectives.

- The driver is "the network" or "a small neural network". It is evolved; it learns to drive. No other name
  for it is used anywhere: interface, case study, documents, comments, commits.
- Incidents are stated, not softened.
- Every number on screen comes from the running app or from `public/stats`. The network's layout is read from
  the live network (`networkView.ts` fills every `[data-layout]`); it is not typed in.
- No section numbers, no greeting, no feature lists.

## 9. Layout

**Desktop (the owner's window, 1891 × 884).** The picture runs edge to edge.
- Top left: mark and wordmark, *Milano*. Top centre: Autopilot, Evolve, Drive. Top right: Model card, About.
- Lower left: speed, street, destination with distance and time, the progress line, three tallies.
- Right edge: "Where to", closed to its heading until hovered, focused or clicked; the list unfolds under it.
- Lower right: the network, small (204 px) until clicked, then 356 px with the input names and the note.
- Bottom centre: one row of five view icons with their labels. Captions set just above it.
- About and the Model card are paper sheets that slide in from the right and leave the street visible.

**Phone (designed at 390 × 844).** Not the desktop shrunk.
- Top: mark and wordmark, the two links; the modes on a second row.
- Right edge, thumb height: the view icons as a column, with a Network toggle.
- Bottom: speed and street; under them the places as one strip that scrolls sideways.
- The network opens across the width above the speed. Sheets are full screen. Drive mode shows a four-button pad.

**The loader.** Paper; *Milano* and the coordinates top left; the word rising from the line; the kerb line
running under it, rounding the corner and climbing the right edge, drawn as far as the map is built, with
the car at its head; the stage and the percentage under the line.

## 10. Files

| Path | What |
|---|---|
| `src/brand.ts` | The name, the pitch, the mark's geometry and cuts |
| `src/ui/hudNext.ts`, `src/ui/next.css`, `src/ui/kerb.ts`, `src/ui/icons.css` | The interface of `?v=next` |
| `src/ui/hud.ts`, `src/styles.css` | The classic interface, unchanged in look |
| `public/brand/mark-*.svg`, `wordmark*.svg`, `lockup*.svg` | The mark in three cuts, the word, the lockups; `-film` is the light version |
| `public/brand/favicon.svg`, `app-icon*.{svg,png}`, `site.webmanifest` | Tab and home-screen icons |
| `public/brand/card-og.png`, `card-square.png` | Social cards, 1200 × 630 and 1080 × 1080 |
| `public/brand/icons/` | The icon drawings |
| `public/brand/CREDITS.md` | Sources and licences |
| `tools/brand/` | `assets.ts` (vectors), `render.mjs` (PNG), `icons.mjs`, `outline-wordmark.mjs`, `templates/card.html`, and the preview harness with `previews.mjs` |

## 11. Where it stands

**Checked** on headless, software-rendered frames of the real markup and styles over saved frames of the app
(`tools/brand/harness`; the values in them are typed in, so they are mechanics, not captures):
`review/brand/ui-drive.png`, `ui-drive-bright.png`, `ui-where.png`, `ui-net.png`, `ui-caption.png`,
`ui-evolve.png`, `ui-about.png`, `ui-model.png`, `loader-rise.png`, `loader-70.png`, `phone-drive.png`,
`phone-brain.png`, `phone-drivemode.png`, `phone-loader.png`, `phone-about.png`, `classic-drive.png`.

**Seen in the running app** (2026-12-10, one short sitting from this branch at 1891 × 884 and at the
375 × 812 phone preset, hardware rendering, no console errors):
- `?v=next` and `?v=next&lw=all`: the loader runs to the picture; the interface arrives over the opening
  descent; speed, street, destination and the progress line follow the moving car; "Where to" opens on hover;
  Night and Perception switch; About and the Model card open and close; the layout reads 27 · 24 · 2 from the
  live network; the app's own Network button sits in the views column on the phone layout.
- The edge darkening on the live picture, by day and at night: it reads as the frame's own falloff, not as a
  band. Kept as built (coordinator's ruling, to be judged again at camera S).
- The classic app without the flag: its own loader, title and interface, unchanged.

**Fixed after that sitting and not seen in the app since:** the network card opening from a click anywhere on
it, its redraw while it changes size (it was stretched until the app's next redraw), and its arrival on phones
(it waited a second before showing).

**Not verified.**
- No move has been watched for its timing (section 6): the sitting checked that things work, not how they feel.
- Camera S and A by name, the pointer tip, landmark labels in the city view, Evolve and Drive in the app.
- No real phone (the preset only). No keyboard pass by hand.

**The brief's pre-ship list.**
- [x] The signature mechanic fits in one sentence.
- [x] The accent has one meaning (one open point: the blue of negative weights).
- [x] No tell from the brief's section 2 on screen: no glass, glow, pills, mono labels, numbered lists,
  key caps, stock icons, default easing, placeholder copy. The network panel is one flat dark panel with square
  corners and no shadow.
- [x] In the code: no divider or concept comments, no debug globals, no wording about tools. Comments left in
  the new files name a source, a browser quirk or a measured reason.
- [x] All figures real. The interface's come from the running app; the Model card reads `public/stats`,
  regenerated on 2026-12-10 for the shipped network (27 inputs, 722 weights).
- [x] Every move is a named constant; reduced motion is handled. [ ] Chosen by watching.
- [x] Icons, favicon and app icon come from the mark.
- [x] Only working controls are rendered ("Where to" and the network heading now open and close).
- [ ] Checked at 1891 × 884 with a real pointer, and on his phones.
- [ ] Frames sent to the owner; look approved.
- [ ] One performance sitting. Cost so far: no blur, no backdrop filter, two fixed gradients, CSS masks for
  seven icons, two font files (100 KB).

**Deferred by choice: `index.html`.** It is shared with the classic app, so its title, description, theme
colour, icons and social card tags are untouched; under `?v=next` the script sets the tab icon, manifest, theme
colour and description (`hudNext.ts`). When `?v=next` becomes the default they move into `index.html`, with the
card's absolute URL once the address is live.

**Requests for `src/main.ts`** (not mine to edit; each is optional and the interface works without it).
1. *The first ten seconds* (DIRECTION §3): the street name setting at 3 to 7 s and the perception caption at
   7 to 10 s need the app's clock. A `body` class per phase (`intro-drive`, `intro-perception`) set by the app
   is enough; the styles can then be written here.
2. *The note under the network* says "orange positive, blue negative". If negative weights become stone
   instead of blue, that sentence changes with them.
3. *Type that reads the picture.* If the renderer can give the mean brightness under the top bar and the lower
   left (a few pixels of a tiny target, a few times a second), two classes on `body` would let type switch to
   ink over a white sky. That would let the edge darkening go.
4. *When `?v=next` becomes the default:* the static Bodoni imports in `main.ts` can go, since the variable
   files cover them.
5. *The loader's progress* is read from the load bar's transform (`kerb.ts`). If `setLoad` ever stops scaling
   that element, the line stops; a call to an exported function would be sturdier.
