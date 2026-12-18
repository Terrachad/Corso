# Corso: brand and interface (notes)

**Status, 18 December 2026: notes only, none of it in the app.** The owner turned down every change to the
interface he saw: the minimap ("horrible"), two phone layouts and their menus, three menu studies, and the title
with its choice between driving and Autopilot ("it sucks"). His ruling: main's interface (as at 1b6c2e0) is the
base on every screen, phones and desktop. The app now runs that interface, with two things kept from this work:

- **the network card's drawing** (`src/ui/networkView.ts`): the owner liked the redesign's live network ("The
  network anim was nice") but wants no extra panel ("we don't need it on desktop"), so its qualities go into main's
  own card, which keeps its place, size and opening. Every weight stays a hairline (orange +, steel −), laid once per
  network and size; over it the strongest signals now (weight times what flows in) are drawn bright, each with a pulse
  running toward the answers, fading in and out as they join or leave that set; the answers are words, "Steering 12%
  left" and "Throttle 94%" or "Brake", in Bodoni when open. Inputs are named only where their rows have room. A
  drawing reads no layout (its size comes from an observer); its cost has been timed on the desktop only.
- **the open card on a turned phone** (844 x 390, 780 x 360) stood over the drive's help and the places and covered
  most of the street; it now keeps under them, a little shorter and without its note (`src/ui/next.css`, heights only).
- **the open card on an upright phone shorter than about 840 visible pixels** ran over the mode switch; it now keeps
  under it (`src/ui/next.css`, its height only). On a real phone the browser's bars take height, so this shortens
  the card on most phones, not only small ones.
- **passing place names keep off the top bar** (`src/main.ts`): a name hangs above its point and only the point was
  kept off the panels, so on a turned phone a name could sit over Model card; a name now shows only where none of it
  touches the brand, the modes or the links.
- **the loader's kerb line never stands its dot on an empty path** (`src/ui/kerb.ts`), which would stop the page
  for a visitor who asks for reduced motion.

Owner rules recorded on the way, still in force: no map in the interface, ever (§7); phones keep main's layout with
the column of buttons down the right edge, the four boxed Left, Brake, Go, Right and the big speed figure; no
title or choice screen before the drive. What follows is the redesign as it was written, kept as notes for any
proposal put to him later; it is not a description of the app.

## 1. The concept

**One line.** The wheel changes hands.

**The signature mechanic, in one sentence.** One key passes the wheel between you and a network evolved on these
streets, in the middle of the street, and what it sees stays on screen either way.

- Enter hands the car over where it is, at the speed it is going. In Autopilot, touching a driving key takes the
  wheel at once, as touching the wheel takes it back from a real car's lane keeping. The title's two first choices are the
  same two hands.
- While the network drives, its view (its seven rays, the cars it sees, the route it is asked to hold, its steering
  and pedal) is drawn round the car at true scale. While you drive, the same view shows what it would do beside
  what you do.
- Check: the hand-over works from the keyboard, from the wheel's button, from the mode switch, from the menu and
  from the title, and never waits for an animation.

**Every element has a job.**

| Element | Where it is | Its job |
|---|---|---|
| The dot | The mark, the loader's line, the network's view, the wheel's line | The car with the network at work. Orange, and nothing else is orange. A ring when you hold the wheel and the network only rides along. |
| The line | The loader (runs to where the car starts), the route on the street and in the network's view, the trip's progress | The way the car is asked to hold. |
| The plan | The loader only | Where the car will start: the city's houses from the map file, the streets left open, opened round the start by the dive. |
| Paper | The loader, "Where to", the menu, About, the Model card | What you read and choose. Always cut square. |
| Film | Type and lines on the picture | What you watch while it moves. |

## 2. The competitors and the edge (scan of 17 December 2026)

| Product | What it does well | What it does not do |
|---|---|---|
| Bruno Simon, folio 2025 ([case study, 11 March 2026](https://www.awwwards.com/brunos-portfolio-case-study.html)) | A toy car in a toy world: menus built as 3D objects, one click sound played at varied rates, spatial sound, respawn points, achievements, every input (keys, touch, pad) | No real place; no driver but you |
| Slow Roads ([PC Gamer, 25 September 2026](https://www.pcgamer.com/au/games/this-chill-procgen-driving-game-has-a-very-clever-ui-feature/), [Steam](https://store.steampowered.com/app/3431300/)) | Endless procedural roads; autodrive, or assisted steering or speed only; a quiet interface with its settings behind one control; a calm answer to the racing line | Its autodrive is a scripted lane follower that cannot be looked into or retrained; the roads are invented |
| Roadarium ([three.js forum, 10 October 2026](https://discourse.threejs.org/t/roadarium-drive-the-real-streets-of-119-cities-in-your-browser/95169)) | 119 real cities from OpenStreetMap, traffic, trams and pedestrians, the country's driving side, a replay of what went wrong after a mistake | No other driver to hand the car to, as far as its page says |
| Messenger, Abeto ([case study, 15 January 2026](https://www.awwwards.com/messenger.html)) | Type drawn on the GPU, no tutorials, a soundscape per area, one finger on a phone | Not a drive; a small invented planet |
| Neuro-evolution demos ([self-parking car evolution](https://www.github.com/trekhleb/self-parking-car-evolution), [NeuroDrive](https://dev.to/harishkotra/building-neurodrive-a-browser-native-self-driving-car-that-learns-by-evolution-gog), the [Virtual World](https://github.com/gniziemazity/virtual-world) course) | They show learning happen in the browser | Tracks and car parks, debug interfaces, no hand-over |

**The basics they all offer, and Corso's:** driving by keys, touch and pad (R puts the car back); sound and its
switch; a title; settings; an about page with credits; phone layouts. Several show a corner map; Corso does not
(section 7).

**The edge.** None of them lets you take the wheel from a driver you can see into, in a real city, and hand it back
in the same street; and none lets you breed that driver in the page and give it the wheel. Corso does all three,
and the mechanic above is that edge.

Studied, never copied: no layout, colour or wording of theirs is used.

## 3. The mark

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

Checks:
- The mark is never redrawn: it is generated from `MARK` (`tools/brand/assets.ts`, `markSvg()` in `src/brand.ts`).
- Clear space on every side: one corner radius (a third of the mark's height).
- The dot is always signal orange. The kerb is ink on paper or film white on the picture, nothing else.
- Not below 12 px high. Not rotated, outlined or filled.

## 4. The wordmark

*Corso* in Bodoni Moda italic 400, tracking −0.02 em, outlined at optical size 96 so no file depends on an
installed font (`tools/brand/wordmark.json`, made by `tools/brand/outline-wordmark.mjs`).

- **Lockup** (`lockup.svg`): the mark stands on the baseline at cap height, one corner radius from the word.
- **Lockup with place** (`lockup-place.svg`): *Milano* in Schibsted Grotesk 500 at 26% of the word's size.
- On the loader and the title the word is live text at poster size; in the header, 32 px beside the `text` cut.
  The title's word travels into the header's (section 8): it is one word, in two places.
- Check: the word is never set in another face, in capitals, or in roman.

## 5. Colour

Tuned to the picture's hot, low light: the paper and the film white are warm, and the only saturated colour in
the interface is the one the street already carries as the planned line. All tokens: `src/ui/tokens.css`.

| Token | Value | Job |
|---|---|---|
| `--c-paper` | `#efe8da` | The loader, "Where to", the sheets. Warm plaster. |
| `--c-paper-2` | `#e4dccb` | Figure grounds in a sheet; a hovered place in the list. |
| `--c-ink` | `#1a1510` | Type and the kerb on paper; the loader's plan at 11%. 14.9 : 1 on paper. |
| `--c-ink-2` | `#4a4136` | Running text on paper. 8.2 : 1. |
| `--c-ink-3` | `#6b6052` | Secondary text on paper. 5.0 : 1. |
| `--c-film` | `#fbf4e6` | Type, lines and icons on the picture. |
| `--c-film-2` | `#e0d6c3` | Secondary type on the picture (opaque, so the picture does not tint it). |
| `--c-shade` | `22, 15, 9` | The warm dark of letter shadows, the frame's edges and the open network's ground. |
| `--c-signal` | `#ff5b14` | **The network at work.** See the audit. |
| `--c-stone` `#b9b2a6`, `--c-porfido` `#8f6f66`, `--c-ocra` `#d8b26a`, `--c-cotto` `#a85a3c` | | Granite, porphyry, giallo Milano, roof clay: charts and second series in the Model card only. |

**Accent audit.** Orange means "the network at work": where its car is, the line it holds, what it is
computing. Every place it appears:
1. The dot of the mark, in every file in `public/brand/`.
2. The head of the loader's line, travelling to where the car starts.
3. The planned line on the street (`RouteLine`) and in the network's view.
4. The trip's progress line, while the network drives (film white while you do).
5. The dot of the wheel's line: filled while the network drives, a ring while it rides along.
6. The car in the network's view; the rays' hits; the network's steering mark and pedal.
7. The title's first choice, Autopilot, the network's own.
8. The dot beside the current destination in "Where to".
9. The live network: weights carrying signal, active neurons, the output bars; the Model card's network series.

What is deliberately not orange: the focus ring, the active mode's underline, pressed view icons, your own marks
in the network's view, the "Hand the wheel" button, incident captions (stated in words).

- Check: a new use of orange must mean the network at work.
- Open: in the live network, negative weights are steel blue (`COOL` in `networkView.ts`), a second hue inside one
  panel, kept because the note under it says "orange positive, blue negative".

**Type on the picture.** No paper scrims under text. Each letter carries a close shadow as a film's subtitles do
(`--c-subtitle`), and the frame darkens at its top and its foot like a lens does; under the title the foot's
falloff rises to 62% of the window. The open network gets a flat dark ground because 27 names must read over any
street.

## 6. Type

Two families, as the owner chose: **Bodoni Moda** and **Schibsted Grotesk**. No monospace.

- Bodoni Moda is loaded as a variable font with its optical-size axis (`src/ui/fonts/`).
- Bodoni's figures 1 and 4 are hairline stems by design. On the picture the speed figure is pinned to optical
  size 14 and the Model card's figures to 20, so they hold.

| Token | Size | Face | Use |
|---|---|---|---|
| `--s-label` | 12 px | Grotesk 400/500 | Units, counts, the wheel's line, the network's readout, legends |
| `--s-text` | 14 px | Grotesk 400/500 | Interface text, trip line, list items, buttons |
| `--s-text-l` | 16 px | Grotesk 400/500 | Modes, links, the title's pitch, running text in sheets |
| `--s-title-s` | 24 px | Bodoni italic | "Where to", landmark names, the menu's modes |
| `--s-title` | 32 px (26 on phones) | Bodoni italic | The header's word, the street, captions, the title's choices |
| `--s-display` | 56 px (40 on phones) | Bodoni roman, italic for the first phrase | Sheet headings, Model card figures |
| `--s-figure` | 84 to 148 px (72 on phones) | Bodoni roman | Speed, generation |
| `--s-poster` | 112 to 440 px | Bodoni italic | The word, on the loader and the title only |

Checks:
- Every `font` in `src/ui/next.css` uses a token.
- Bodoni is never set below 24 px. Italic for names (the word, streets, places, captions, modes on the title and in
  the menu); roman for figures.
- One kind of label: 12 px sentence case, untracked. No tracked capitals.
- Interface text is sentence case. Italian for places; English for everything else.

## 7. The plan, and no map

**Rule (the owner, 17 December 2026): there is no map in the interface.** No minimap, no corner map, no plan
among the instruments, and no other map widget in their place. The way is shown in the HUD's own language:
- the planned line on the street, drawn by the world (`RouteLine`);
- the trip line: the destination's name, the distance left and the time, with its progress line under it;
- the route ahead in the network's view, in the car's own frame (34 m).
Nothing more is added unless driving needs it; if it ever does, it is a direction and a distance in words and the
mark's line, never a map.

The plan exists once, on the loader: the city's houses filled and its streets left open, drawn in the page from
the map file the moment the map has been read (`src/ui/plan.ts`), never a picture.
- One canvas, north up, at 0.5 px a metre (0.34 on phones). The houses are drawn nearest first from where the car
  starts, a slice a frame (never more than 4 ms), so the city spreads out as it is built.
- Ink at 11% behind the word, faded out round the start before any edge of the map shows. The loader's line runs
  to the start, and the dive opens the plan round it as the camera stands there. The canvas is let go once the
  title is left.

## 8. Motion

Every move has a name, a duration and a curve, in `src/ui/tokens.css` (`--t-*`, `--curve-*`) or as a named
constant in `src/ui/`. No `ease`, `ease-in-out` or library default is used. Input never waits for a move: every
state is set at once and the moves only show it.

| Move | Duration | Curve | What it means |
|---|---|---|---|
| The word rises | `--t-rise` 1300 ms | `--curve-rise` (0.2, 0.9, 0.1, 1) | The name arrives from under the line |
| The line draws | settles in `KERB_SETTLE_MS` 260 ms per step | exponential | The city is this far built; the line reaches the start when it is done |
| The dive | `--t-dive` 1200 ms | `--curve-dive` (0.62, 0, 0.3, 1) | The paper clears and the plan opens nine-fold round the start, where the camera stands: from the map into the street |
| The title's camera | `TITLE_SWING_S` 4.5 s, then a 26 s sway of 0.32 rad | cubic out, sine | It comes round from behind the car to its front: the car drives on toward you |
| The lens | `SHIFT_BACK` 2.4/s | exponential | The car stands clear of the title's word, and comes back to the middle as the title is left |
| The word settles | `--t-settle` 900 ms | `--curve-settle` (0.5, 0, 0.12, 1) | The title's word travels into the header and becomes it |
| The interface arrives | `--t-arrive` 720 ms, `--t-step` 70 ms apart, `--d-arrive` 16 px, after `--t-wait` 380 ms | `--curve-arrive` (0.16, 0.84, 0.24, 1) | Reading order: word, modes, the drive, the instruments, the views, the credit |
| The wheel passes | `--t-wheel` 420 ms | `--curve-ink` | The wheel's dot fills or empties; the trip's line changes colour |
| The mode underline travels | `--t-ink` 520 ms | `--curve-ink` (0.3, 0.7, 0.1, 1) | The same line moves to the mode you chose |
| A panel opens | `--t-open` 460 ms | `--curve-open` (0.22, 0.8, 0.16, 1) | "Where to" and the whole network unfold from their headings |
| A sheet enters | `--t-sheet` 640 ms, 48 px | `--curve-arrive` | Paper slides in from the right edge |
| A caption sets | `--t-caption` 560 ms | `--curve-arrive` | A subtitle |
| Hover and press | `--t-touch` 180 ms | `--curve-touch` (0.3, 0, 0.2, 1) | Colour and a line only |
| The trip line advances | `--t-trip` 300 ms | linear | Matches the app's update step |

- Nothing loops but the title's sway, which stops at the first input.
- `?fx=0` turns every move off (`body.fx-off`); everything still works (section 13).
- The values were chosen on held frames and short clips; the owner judges them in motion.

## 9. Sound cues

Made in the page as they play (`src/ui/cues.ts`, Web Audio, no files): soft struck tones, a sine and its octave,
at 0.16 of full level. Each says something the screen also says. Silent until the page has been touched, and off
with the menu's Sound.

| Cue | Sound | When |
|---|---|---|
| Take | G4 then C5, 90 ms apart, a fourth up | The wheel comes to you |
| Give | C5 then G4, a fourth down | The wheel goes back to the network |
| Arrived | C5, E5, G5, 110 ms apart | The car arrives |
| Incident | Two low triangle tones, 98 and 92.5 Hz | A crash, a red light, a stall |
| Choose | One short tick near G6, its pitch varied by 8% | A sheet opens; the title is left for the same mode |

The car's own engine and tyres are the drive's (`src/render/driveAudio.ts`) and share the same switch.

## 10. Icons

Drawn from the mark (`public/brand/icons/`, 24 px grid): stroke 1.5 px, corners on a 3.5 px radius, a filled dot
wherever the car is the subject. City, Follow, Night, Perception (the rays), Place, Network, Turn. Used as CSS
masks (`src/ui/icons.css`), so they take the text colour. Every icon carries its word beside it.

## 11. Voice

Plain, exact, first-hand. Short sentences. Numbers from the running app or `public/stats`, not adjectives.

- The driver is "the network". It was evolved; it learned to drive. No other name for it is used anywhere.
- The same words for the same things: **Autopilot** (the network drives), **Drive** (you drive), **Evolve**
  (a population learns), **the wheel** (who drives), **Take the wheel** and **Hand it back**, **the network's
  view**, **Where to**, **Place**.
- Incidents are stated, not softened. No greeting, no section numbers, no feature lists.

## 12. Layout

**Desktop (the owner's window, 1891 × 884).** The picture runs edge to edge.
- Top: the mark and *Corso Milano* (back to the car); Autopilot, Evolve, Drive; Model card, About, Menu.
- Lower left, the drive: the wheel's line (who drives, and the button that passes it), speed with gear and the
  street's limit in Drive, the street, the trip with distance and time, its progress, three tallies.
- Lower right, the instruments: the network's view (264 px), and under it "Where to", whose list of places opens
  above its heading on paper.
- Bottom centre: the views (City, Follow, Night, Rays, Place, and Sound in Drive); captions just above.
- The sheets slide in from the right and leave the street visible.

**The title.** The loader's grid, so the word stands where the loader's stood: *Milano* and the coordinates top
left, the word at poster size, a hairline across the window where the loader's line ran, then the pitch and the
three choices, each with what it does, and the two keys in words. The camera's lens is moved so the car stands
right of the word (above it on a tall window).

**Phone, held upright or turned (`src/ui/phone.css`).** A layout of its own, not the desktop made smaller. The
owner kept two things from the first pass: the modes as buttons on the left under the word, and the big speed
figure. Everything else follows three rules:
- **The road ahead carries nothing.** The middle of the picture, above and ahead of the car, is left clear; held
  upright, the camera's lens is lifted 11% of the window (`PHONE_UPRIGHT_LIFT` in `src/ui/shell.ts`) so the car
  stands above the drive at the foot.
- **The thumbs press one row, at the foot.** Autopilot: Where to on the left, Take the wheel on the right (the one
  solid button, film on the picture). Drive: Left and Right under the left thumb, Brake and Go under the right,
  52 px high; Hand it back stays beside "You drive".
- **What is read sits at the edges.** Who drives, the speed, the street and the way, above the thumb row; the
  network's view in the top right corner (Open shows the whole network); captions top left under the modes.
- The views, Model card and About are in the menu; there is no map (section 7). Where to opens its places as a
  sheet of paper above the thumb row. About and the Model card are full screen.
- **The menu** comes up from the foot as a sheet of paper (turned: a column at the right edge, under the right
  thumb). Who drives is three rows the width of the sheet, the one at the wheel marked with the network's rule; the
  look is tiles two by two, each a word and its switch; placing the car starts with a tap on the street, then the
  list of places; Model card, About and Source share the last row. One dark bar at the foot closes it and stays in
  view while the sheet scrolls; a tap on the picture above it, Back and Esc close it too. The keys are left out:
  a phone has none.
- Turned (height under 500 px): the drive is a column on the left, the thumb row runs the full width, the title's
  word is held to 40% of the height and its choices stand in one row.
- Checked at 360 × 780, 390 × 844 and 844 × 390 in the browser; real phones come later.

## 13. Function first

- **Keyboard alone.** Enter passes the wheel (or rides along from the title); W, A, S, D or the arrows drive, and in
  Autopilot take the wheel; 1, 2, 3 the modes; C, F, N, P, V the views; R back on the street; M the sound in Drive;
  Esc ends the title, closes an open panel, or opens the menu. Every control is a real button, link or field, in a
  reading order, with a visible focus line. The menu holds a keyboard way to place the car (a list of places).
- **One way out.** Esc, Back and a tap on the picture round a sheet do the same: every sheet is one step in the
  page's history (`shell.ts`, `history`), however many sheets were passed through.
- **No input waits.** The title is left on any key, click, drag or wheel on the street, and the input acts in the
  same frame; the word's move plays after the state has changed.
- **Effects off.** `?fx=0` turns every CSS move and the camera's title moves off; every flow above still works.
- **Real elements.** The network's names and figures, the readouts and every label are text in the page; the
  canvases draw lines and dots only.
- **Phone sizes.** Every function on desktop is reachable by finger on a phone: the views and placing by a tap are
  in the menu. What the thumbs press is 44 to 52 px high.
- **Nothing decorative can stop the page.** The loader's line and the title are drawn inside guards: if either
  fails, the page still becomes ready.

## 14. Files

| Path | What |
|---|---|
| `src/brand.ts` | The name, the pitch, the mark's geometry and cuts |
| `src/ui/tokens.css` | Every token: colour, type, space, motion; the effects switch |
| `src/ui/loader.ts`, `loader.css`, `kerb.ts` | The loader, painted from the page's first script; its line and its plan |
| `src/ui/plan.ts` | The loader's plan: the houses from the map file |
| `src/ui/shell.ts` | The title and its lens, the hand-over, the network's view in the frame, the menu, the keys, Esc and Back |
| `src/ui/scope.ts` | The network's view |
| `src/ui/networkView.ts` | The whole network, with its names in the page |
| `src/ui/cues.ts` | The sound cues |
| `src/ui/hudNext.ts`, `next.css`, `icons.css` | The markup and the styles of `?v=next` |
| `src/ui/phone.css` | The phone's own layout, held upright or turned |
| `src/ui/hud.ts`, `src/styles.css` | The classic interface, unchanged in look |
| `public/brand/` | The mark in three cuts, the word, the lockups, icons for tab and home screen, social cards, icon drawings, credits |
| `tools/brand/` | The vectors and renders of the brand files; `jobs/` holds the browser sittings for the interface |

## 15. Where it stands

**Seen in the running app** (17 December 2026, `tools/perf/live-bench.mjs` at 1891 × 884, hardware rendering, no
errors marked): the loader with its plan and line; the dive; the title over the live city; Enter riding along; W
taking the wheel in Autopilot; Enter handing it back; Esc opening and closing the menu; "Where to"; the whole
network; About opened and closed by Back.

**By keyboard alone with `?fx=0`** (1891 × 884): no moves running at the title; Tab and Shift+Tab through the
title's choices; Enter on Drive; W and D drive; Enter hands back; Tab through the interface; Esc opens the menu
with focus on Close; Tab stays inside it; Esc closes it; menu to About to Back leaves no sheet open; 3 and 1
switch modes. The first such sitting found that the loader's line could stop the page from loading when moves
are off (or for a visitor who asks for less motion); fixed.

**At phone sizes in the browser** (360 × 780, 390 × 844, 844 × 390): the title, Autopilot, Drive, Where to, the
whole network, Evolve and the menu, each beside the phone interface as it stands on main.

**Not verified yet:** the owner's eye on the phone layout and the menu; a real phone's touch; the moves watched at
full frame rate by the owner; the classic app beside it.

**Hooks used outside the interface's files** (each one line, listed so their owners can see them):
- `src/loadEarly.ts`: paints the loader (`paintLoader()`) from the page's first script.
- `src/main.ts`: `shell?.map(...)` when the map is in; `shell?.attach(...)` after the world's events are heard;
  `shell?.modeChanged(m)` at the end of `setMode`; `shell?.frame(dt, pose)` before the camera moves;
  `shell?.update()` with the read-outs; `shell?.reveal()` when the loader is done.
- The title's camera uses the rig's public fields (`setAzimuth`, `frame`, `follow`). The lens is the camera's own
  view offset, set from `src/ui/shell.ts`: the title moves the car clear of the word (15% of the width, 16% of the
  height on a tall window), and a phone held upright lifts it 11% for good; `?still` and `?cam` keep the camera's
  own lens. No file under `src/render/` changed.
