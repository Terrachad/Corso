# Brand files: sources and licences

Everything in this folder was drawn for Corso except what is listed here.

## Fonts

| File | Source | Licence | Size |
|---|---|---|---|
| `src/ui/fonts/bodoni-moda-latin-opsz-normal.woff2` | npm `@fontsource-variable/bodoni-moda` 5.3.1, `files/bodoni-moda-latin-opsz-normal.woff2` (Bodoni Moda, Indestructible Type) | SIL Open Font Licence 1.1 | 46,260 bytes |
| `src/ui/fonts/bodoni-moda-latin-opsz-italic.woff2` | npm `@fontsource-variable/bodoni-moda` 5.3.1, `files/bodoni-moda-latin-opsz-italic.woff2` | SIL Open Font Licence 1.1 | 53,756 bytes |

These two carry the optical-size axis (6 to 96), which the static files the app already had do not: the speed
figure and the loader word are set from the display end of it.

The wordmark's outlines (`tools/brand/wordmark.json`, and every file here that shows the word *Corso* or
*Milano*) were traced from Bodoni Moda italic 400 at optical sizes 96 and 28 and from Schibsted Grotesk 500
(npm `@fontsource-variable/schibsted-grotesk` 5.3.1, SIL Open Font Licence 1.1). The Schibsted Grotesk file
itself was used only for tracing and is not stored in the project; the app sets Schibsted Grotesk from the
`@fontsource/schibsted-grotesk` package it already depended on.

## Tools used to make the files, not shipped

| Package | Source | Licence | Use |
|---|---|---|---|
| `fontkit` | npm | MIT | Tracing the wordmark's outlines (`tools/brand/outline-wordmark.mjs`) |

## Drawn here

The mark, the icons (`icons/`), the lockups, the favicon, the app icons and the social cards are original
drawings made from the mark's geometry (`src/brand.ts`). No icon library is used.
