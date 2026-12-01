# What Sex Is This?

*Nature is absolutely filthy.*

A party game for one shared phone. A performer mimes how a mystery organism mates, without knowing what it is, while their team guesses. Then comes the reveal: a natural history plate explaining what they just did.

Vanilla JS and Vite. No backend, no accounts. Everything is stored on the phone in `localStorage`.

## Run it

```bash
npm run dev:what-sex-is-this
```

Opens on port 5191, and `host: true` makes it reachable from a phone on the same Wi-Fi. Or use the `what-sex-is-this` preview config.

| Command (run in this folder) | What it does |
| --- | --- |
| `npm run dev` | Dev server. Edits to content and new assets reload automatically. |
| `npm run import -- <file> --replace` | Imports a ChatGPT card export into `content/specimens/` (see CONTENT.md). |
| `npm run check` | Validates every specimen record: errors, warnings, distribution. |
| `npm run manifest` | Regenerates `ILLUSTRATIONS.md` and `assets/specimens/manifest.json`. |
| `npm run build` | Checks content (fails on errors), then builds to `dist/what-sex-is-this`. |

## Where things are

```
assets/                    public files, served as-is (see ASSETS.md)
  brand/                   wordmark etc. (optional)
  specimens/               one illustration per specimen: 001-anglerfish.webp
  audio/                   optional sound cues
artwork/                   full-size masters and zips (gitignored, not published)
content/
  specimen.schema.json     JSON Schema for a record
  specimens/               one JSON record per specimen (see CONTENT.md)
  imports/                 raw exports from the editorial studio
  archive/                 replaced records (never loaded)
briefs/                    briefs sent to the editorial studio
scripts/                   check-content, build-manifest, import-chatgpt
src/
  lib/                     game engine, matching, validation, content loading
  screens/                 home, setup, how to play, play, collection, studio
ILLUSTRATIONS.md           generated illustration manifest and briefs
DECISIONS.md               assumptions and design decisions
```

## Routes

- `#/`: home
- `#/setup`, `#/how-to-play`, `#/play`
- `#/specimens`: the collection (discovered specimens only), `#/specimens/001` for a shareable plate
- `#/studio`: the Content Studio, `#/studio/001` for one card, `#/studio/import` to test a pasted record

## Working with the editorial studio

Content and art are produced outside this repo. The handover:

1. **Content:** ChatGPT's card export goes in `content/imports/` and runs through `npm run import` (see [CONTENT.md](CONTENT.md)). A single record can also be pasted into `#/studio/import` to check and preview it.
2. **Illustrations:** following [ASSETS.md](ASSETS.md) and the briefs in [ILLUSTRATIONS.md](ILLUSTRATIONS.md). Drop the file into `assets/specimens/`.
3. Run `npm run check` and `npm run manifest`, then deploy.

None of this needs a code change.
