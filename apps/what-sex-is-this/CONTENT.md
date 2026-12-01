# Specimen content format

Each specimen is one JSON file in `content/specimens/`, named `<id>-<slug>.json` (e.g. `005-bee-orchid.json`). The game loads every file in that folder at build time. In dev, it reloads as soon as you save.

The formal schema is [`content/specimen.schema.json`](content/specimen.schema.json). Editors that understand JSON Schema (e.g. VS Code) will autocomplete and flag mistakes, because every record points at it with `"$schema"`.

## Importing from the editorial studio (ChatGPT)

ChatGPT exports cards as a single JSON array in its own flat format (`performanceInstructions` as one string, `options`/`correctAnswer`, `minPerformers`/`maxPerformers`, `imageFilename` and so on). Don't hand-convert it:

```bash
npm run import -- content/imports/chatgpt-specimens.json --replace
```

This writes one record per card into `content/specimens/` in the format below and overwrites existing records with the same id. With `--replace`, it also moves any record not in the export to `content/archive/<date>/`, which the game never loads. Then run `npm run check` and `npm run manifest`.

What the importer maps:

| ChatGPT field | Record field |
| --- | --- |
| `category` "marine life", "insects and arachnids", "reptiles and amphibians"… | `marine`, `insects`, `reptiles`… |
| `difficulty` easy / medium / hard | `easy` / `moderate` / `obscure` |
| `minPerformers`, `maxPerformers` (null = "or more") | `performance.performers`, `performance.maxPerformers` |
| `performanceInstructions` (string) | `performance.instructions`, split into sentences |
| `safetyNote` | `performance.restrictions` |
| `options`, `correctAnswer` | `multipleChoice`, `answer` |
| `reveal`, `humorousObservation` | `reveal.explanation`, `reveal.observation` |
| `facts` (optional, list) | `reveal.facts` |
| `imageFilename` | `illustration.file`; the slug is taken from it |
| `artworkStatus` pending / pilot_created | `illustration.status` not-started / in-progress |
| `verificationStatus` pending / verified | `verification.status` unverified / verified; `status` draft / approved |
| `reviewNotes` | `verification.notes` |
| `scientificSources` | `sources` |

The importer also guesses `taxonRank` from the shape of the Latin name. That decides italics: *Hippocampus* spp., but Ceratioidei in roman. Add `taxonRank` to a card to override it.

Optional fields ChatGPT can add to its export, and the importer passes them through: `facts` (one or two fun facts), `nearMisses`, `rejectedAnswers`, `themes`, `packs`, `taxonRank`. The richer record format also has an `illustration` brief (`composition`, `anatomy`, `behaviour`, `framing`), but the importer doesn't map one from the export yet. Add briefs to the records directly to fill ILLUSTRATIONS.md.

## Current content

The cards in `content/specimens/` come from ChatGPT's revision of 2026-12-01 (`origin: "chatgpt"`): 33 records, of which 006, 026 and 029 are `retired`, leaving 30 in play. All are `draft` and `unverified`. Each has facts, sources and review notes. The game prints *"Provisional entry. These facts have not yet been checked."* on every reveal until a card's `verification.status` is `verified`, and the validator refuses an `approved` card that isn't verified.

To retire a card in a ChatGPT export, add `"status": "retired"` to it. It stays in the file and keeps its id, but it's never dealt or shown in the collection.

Earlier versions are in `content/archive/<date>/` and `content/imports/chatgpt-specimens-2026-11-30.json`.

## Fields

| Field | Required | Notes |
| --- | --- | --- |
| `id` | ✓ | Three digits, unique, permanent. Never reuse an id; retire instead. |
| `slug` | ✓ | kebab-case. Used for the JSON and image filenames. |
| `status` | ✓ | `draft` · `in-review` · `approved` · `retired`. Retired records are never dealt. |
| `origin` | | Who wrote it. |
| `title` | ✓ | The humorous card title. Must not identify the organism. |
| `commonName` | ✓ | Shown on the reveal. |
| `scientificName`, `taxonRank` | ✓ | Rank controls italics (genus, species and subspecies are italic). |
| `category` | ✓ | `mammals` · `marine` · `insects` (& arachnids) · `birds` · `plants` (& fungi) · `reptiles` (& amphibians). |
| `difficulty` | ✓ | `easy` · `moderate` · `obscure`: how recognisable the organism is, not how hard it is to act. |
| `themes` | | Free tags: `courtship`, `deception`, `sex-change`, `asexual-reproduction`… |
| `performance` | ✓ | `performers` (minimum number), `maxPerformers` (optional upper limit; `null` means "or more"), `instructions` (list of lines, six at most), `restrictions` (list, can be empty). |
| `alternativePerformance` | | Same shape, for fewer performers. Used automatically when the group is too small for the main version. |
| `clue` | ✓ | Level 2. Narrows it down: habitat, appearance, family. Don't name it. |
| `answer` | ✓ | Short canonical answer, spelled exactly as in `multipleChoice`. |
| `multipleChoice` | ✓ | Exactly four: the answer plus three plausible decoys. A decoy must not be an accepted answer (e.g. don't use "Fallow deer" when "deer" is accepted). |
| `acceptedAnswers` | ✓ | Other answers that score. The answer and common name are always accepted. Typos, plurals, spaces and "the/a" are forgiven automatically, so list genuinely different names (`greenfly` for aphid), not misspellings. |
| `rejectedAnswers` | | Answers that contain an accepted one but are wrong (`mantis shrimp`). |
| `nearMisses` | | `{ "match": [...], "response": "…" }`. A free hint for close guesses ("Spider, yes. Which one?"). |
| `reveal.explanation` | ✓ | Two to four sentences on the actual behaviour. Plain English. |
| `reveal.facts` | | One or two surprising facts. Optional, but the studio flags cards without any. |
| `reveal.observation` | ✓ | The deadpan closing line. |
| `illustration` | ✓ | `file` (`<id>-<slug>.webp`), `status`, and the brief: `composition`, `anatomy` (list), `behaviour`, `orientation`, `framing`. Feeds ILLUSTRATIONS.md. |
| `sources` | ✓ | `{ citation, url?, kind, status: to-check|checked|rejected, supports? }`. Can be empty, but the studio will flag it. |
| `verification` | ✓ | `status`: `unverified` · `partially-verified` · `verified`; `verifiedBy`, `verifiedOn`, `notes`. |
| `packs` | | Expansion packs the card could belong to. `core` is the base game. |

## Writing rules the validator checks

- The title, clue and instructions must not contain the answer or any accepted answer.
- Typing the `answer` must score.
- Decoys must not score as free text.
- Warnings, not errors: more than six instruction lines, lines over 130 characters, more than two facts, no sources, unchecked sources, unverified science.

Run `npm run check` for the full report, or open `#/studio`.

## Tone

British, dry, adult, occasionally sweary. The humour comes from describing real behaviour in human terms: bad dates, clingy partners, grand gestures. Instructions are physical, short and mimed. Nobody touches anybody or takes anything off. The science should be interesting on its own.

## Example record

```json
{
  "$schema": "../specimen.schema.json",
  "id": "001",
  "slug": "anglerfish",
  "status": "approved",
  "origin": "editorial-studio",
  "title": "The clingy boyfriend",
  "commonName": "Deep-sea anglerfish",
  "scientificName": "Ceratioidei",
  "taxonRank": "suborder",
  "category": "marine",
  "difficulty": "moderate",
  "themes": ["sexual-parasitism", "unusual-strategy"],
  "performance": {
    "performers": 2,
    "instructions": [
      "Find a partner considerably larger than you.",
      "Pretend to bite them.",
      "Attach yourself to them. Permanently.",
      "Gradually give up all hope of an independent existence.",
      "Large partner: carry on with your life as if nothing has happened."
    ],
    "restrictions": ["Mime the bite. Stay a polite inch apart."]
  },
  "alternativePerformance": null,
  "clue": "I live where sunlight never reaches.",
  "answer": "Anglerfish",
  "multipleChoice": ["Anglerfish", "Lamprey", "Remora", "Gulper eel"],
  "acceptedAnswers": ["anglerfish", "angler fish", "angler", "deep sea anglerfish", "ceratioid", "sea devil"],
  "nearMisses": [
    { "match": ["fish", "deep sea fish"], "response": "Fish, yes. Which one?" },
    { "match": ["monkfish"], "response": "Right family. Wrong neighbourhood. Go deeper." }
  ],
  "reveal": {
    "explanation": "In several families of deep-sea anglerfish, the tiny male finds a female by smell, bites into her and never lets go. Their tissues fuse and they come to share a blood supply.",
    "facts": [
      "Some females have been found carrying several permanently attached males at once.",
      "To make the merger possible, some species appear to have lost parts of the immune system that would normally reject foreign tissue."
    ],
    "observation": "And you thought your ex was clingy."
  },
  "illustration": {
    "file": "001-anglerfish.webp",
    "status": "commissioned",
    "composition": "A large female in three-quarter side view, one or two tiny males fused to her underside, plus an inset of the attachment point.",
    "anatomy": ["Illicium and luminous esca", "Males at true relative scale", "Male fused by the jaws to the female's skin"],
    "behaviour": "Permanent sexual parasitism.",
    "orientation": "portrait",
    "framing": "Female fills the upper two-thirds; inset roundel lower right."
  },
  "sources": [
    {
      "citation": "Pietsch, T. W. (2005). Dimorphism, parasitism, and sex revisited: modes of reproduction among deep-sea ceratioid anglerfishes. Ichthyological Research, 52, 207–236.",
      "url": null,
      "kind": "paper",
      "status": "checked",
      "supports": "Male attachment, fusion, multiple males"
    }
  ],
  "verification": { "status": "verified", "verifiedBy": "Editorial studio", "verifiedOn": "2026-12-01", "notes": "" },
  "packs": ["core", "deep-sea", "terrible-relationships"]
}
```

(This example shows what an approved record looks like. The real anglerfish card in the repo is now `007-anglerfish.json`, from ChatGPT, and still unverified.)

## Adding a specimen

1. Take the next free id (`031`).
2. Write the record and paste it into `#/studio/import` to check and preview it.
3. Save it as `content/specimens/031-<slug>.json`.
4. `npm run check`, then `npm run manifest` to add it to the illustration manifest.

The collection, deck and studio pick it up with no code changes. A new `category` value does need adding to `src/lib/taxonomy.js` and the schema.
