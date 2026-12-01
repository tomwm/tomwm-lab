# Assets

All externally produced assets live in `assets/`, which Vite serves as-is. The app finds out what's there when it starts up, so **adding or replacing a file never needs a code change**. In dev, the page reloads as soon as a file is added or removed. In production, the file appears on the next deploy.

```
assets/
  brand/        wordmark and other brand marks
  specimens/    one illustration per specimen, plus manifest.json (generated)
  audio/        optional sound cues
content/
  specimens/    one JSON record per specimen (see CONTENT.md)
```

## Specimen illustrations: `assets/specimens/`

| | |
| --- | --- |
| **Filename** | Starts with the three-digit id and a hyphen: `021-albatross.webp` or `021-black-footed-albatross.webp` both work. The app finds the image by its id. The full list is in [ILLUSTRATIONS.md](ILLUSTRATIONS.md). |
| **Format** | WebP, quality 85–90. PNG, JPEG and AVIF also work: a file with the same name stem but a different extension is picked up. |
| **Dimensions** | 1024 × 1536 px or larger, 2:3 portrait (what the studio delivers). The plate frame is 2:3; other shapes are letterboxed on parchment, never cropped. |
| **File size** | Aim for 600 KB or less. It loads over a pub's 4G. |
| **Background** | Plain warm ivory (`#F2EBDC`) or transparent. |
| **Contents** | Artwork only. No border, frame, paper texture, text, labels, numbering or Latin names: the app sets all typography and decoration itself, so the artwork stays reusable for print. |
| **Print master** | Keep a lossless master (TIFF/PNG, at least 3000 × 4000) in `artwork/` (gitignored and never published), not in `assets/`, which goes out with the site. The web file is a derivative. |

Where it's used: the reveal plate (shown at up to ~480 px wide, 2× on retina), the collection grid (thumbnail), shared specimen pages and the studio. The game never shows an illustration before the reveal.

**To add or replace:** drop the file in with the right name, overwriting the old one. Then run `npm run manifest` to mark it delivered, and optionally set `illustration.status` in the record to `delivered` or `approved`.

**Missing artwork:** a neutral engraved-style frame with the plate number and Latin name is shown instead. The game works the same.

## Brand: `assets/brand/`

| File | Used for | Spec |
| --- | --- | --- |
| `wordmark.svg` (or `.png`/`.webp`) | Home screen, replacing the typeset wordmark | Light on dark (the home screen is near-black). SVG preferred. About 3:2, scaled to the column width (~340 px on a phone). |

Until a wordmark is supplied, the home screen sets "WHAT SEX IS THIS?" in Inter Tight Black. That's a placeholder, not a logo.

## Audio: `assets/audio/` (optional)

If a file with one of these names exists, it replaces the built-in synthesised tone. Any of `.mp3`, `.m4a`, `.ogg` or `.wav` works.

| File stem | When |
| --- | --- |
| `go` | Clock starts |
| `warning` | Ten seconds left |
| `timeup` | Time's up, or a team gives up |
| `correct` | Correct answer, or a successful steal |
| `wrong` | Wrong guess |

Keep them short (under a second) and quiet. Players can turn sound off in setup or the game menu.

## Fonts

Inter Tight (game) and EB Garamond (plates) are bundled from npm (`@fontsource-variable/*`, SIL Open Font License), so the game works offline and makes no third-party requests. Swapping fonts means changing `--sans` and `--serif` in `src/style.css`.
