# Decisions and assumptions

A running record. Newest at the bottom of each section.

## Problems found in the brief, and what I did

1. **Multi-performer cards strip the guessing team.** If a team of three sends two people to perform, one person is left guessing. *Decision:* extra performers can come from **any** team, and the card says so ("Recruit one more performer from any team… Leave at least one of your team to guess"). Nobody knows the answer, so borrowing opponents doesn't leak anything.
2. **Team sizes are unknown.** The game needs them to drop cards nobody can perform. *Decision:* setup asks for **total players** (one stepper, default 6, minimum 2 per team) rather than per-team rosters. A card can use up to *players − 1* performers. When there aren't enough, its `alternativePerformance` is used, and failing that it's left out.
3. **The countdown starts during the handover.** If the clock started when the performer tapped Ready, they'd lose seconds passing the phone. *Decision:* a 3-second "Hand the phone to…" countdown, then the clock starts on the guessers' screen.
4. **Free text during a physical game.** *Decision:* type-ahead suggestions drawn from about 290 organism names (every answer and decoy, plus hundreds of others), so suggestions never point to the answer. Tapping a suggestion submits it. Matching forgives typos (scaled to length), plurals, spacing, articles and surrounding words. Wrong guesses cost nothing. Optional `nearMisses` give free nudges ("Spider, yes. Which one?").
5. **The app can be wrong about an answer.** *Decision:* the reveal has a small "We said it. Give [team] the points" link that awards the points for the level the team was on. It's hidden after a wrong final multiple-choice answer, which can't be disputed.
6. **Level 3 after level 1?** The brief implies a progression. *Decision:* clues are sequential. You need the clue before you can ask for the four options.
7. **What does the stealing team guess from?** *Decision:* the four options, minus any the active team has already got wrong. It's one tap and needs no typing. Worth 1 point. With three or four teams, the next team in playing order steals.
8. **"All night long" (30 rounds) uses the whole collection.** Skips would empty the deck. *Decision:* rounds are always a multiple of the team count, capped at what the deck can supply (4 teams get 28). Skipped cards, which were never revealed, go back into the deck as a last resort. Only a fully revealed deck can end a game early.
9. **Repeat games on the same phone.** *Decision:* each game deals specimens this phone hasn't revealed before first, then ones it has.
10. **Spoilers in the collection.** *Decision:* the collection only shows what this phone has revealed. Undiscovered entries show a number and "Undiscovered". A shared specimen link to an unseen specimen shows a spoiler gate first.
11. **Accidental reveals.** The answer and artwork only appear on the reveal. Illustrations aren't even requested before then. "Give up" needs two taps. "End this game" needs two taps.
12. **Refreshes and back-swipes.** Game state is saved after every action, including the timer's end time. Coming back resumes exactly where you were, and the home screen offers "Resume game".

## Product decisions

- **Stack:** vanilla JS and Vite, matching the rest of the lab. No framework, no backend, no accounts, no analytics. State in `localStorage`.
- **Content is data:** one JSON file per specimen, validated by a shared validator in the app, the CLI and the build (the build refuses records with errors). It's reusable for print, a companion app or a daily challenge without touching the game.
- **Assets are discovered, not configured:** a small Vite plugin lists `assets/` at startup, so the app never requests a missing file and a new one just appears.
- **Wake lock** keeps the screen on during the countdown and performance, where the browser supports it.
- **Haptics** via `navigator.vibrate` (Android; iOS Safari doesn't support it). Sound uses quiet WebAudio tones, replaceable with files.
- **Points:** 3 blind / 2 with clue / 1 multiple choice / 1 steal. Correct answers end the round at once; the clock does not reset on a clue.
- **Skip:** on the card screen only, unlimited, no explanation, no points. During the performance the equivalent is "We give up".
- **Playtest data:** each finished round records outcome, level, time and skips per specimen on the device, shown in the Content Studio with a 1–5 rating and notes field.
- **The Content Studio** is at `#/studio`, linked quietly from the home footer. It shows everything, so it's a tool for you, not players.
- **Not built (deliberately):** daily challenge, image export of a plate (sharing is a link plus the Web Share sheet), packs selection UI. The content model already carries `packs`, `themes` and `difficulty` for these.

## Content decisions

- **2026-11-30:** ChatGPT's 30 cards replaced Claude's provisional set. They're converted by `scripts/import-chatgpt.mjs`, so later exports go in the same way. Claude's drafts are archived in `content/archive/2026-11-30/`.
- The new set also matches the brief's category split (6/6/6/4/4/4). Difficulty is 7 easy / 14 moderate / 9 obscure. The brief asked for 9 / 12 / 9.
- ChatGPT's format has no fun facts, illustration briefs or sources. Facts became optional (a warning, not an error), and the reveal simply leaves the facts list out.
- Performer ranges ("1-2", "3+") are supported: the minimum decides whether a card can be dealt, and the card tells the performer they may recruit more.
- Ids were reassigned (anglerfish was 001 and is now 007), so the app clears saved discoveries, playtest numbers and any half-played game once (`CONTENT_EPOCH` in `src/lib/store.js`). From now on, ids should stay permanent.
- Typo tolerance was tightened for 8-letter words after "Boxfish" was accepted as a typo of "blowfish".

- **2026-12-01:** 25 illustrations delivered (1024×1536 WebP, about 0.5 MB each). Files are named after the species (`021-black-footed-albatross.webp`), so records now take the delivered filename and only the id prefix is checked. The importer does the same, so a re-import keeps them. Full-size PNG masters and the zips moved to `artwork/` (gitignored, never published): inside `assets/` they'd have added about 200 MB to the site. The last five (007, 009, 013, 019, 023) arrived the same day, so all 30 have art.
- **2026-12-01, content review (Tom approved all of it):** every card should be about sex, courtship or which sex an animal is (the title's double meaning, as with the clownfish). Seven cards had drifted into pregnancy, birth, parenting or territory, and two themes appeared three times each. What changes:
  - **Retired** (their ids are never reused, so saved discoveries and notes can't point at the wrong animal): 006 hippo (dung-flinging is territorial), 026 strawberry (runners are cloning, and repeat the dandelion), 029 Darwin's frog (parenting, and the answer "Frog" was too easy).
  - **New:** 031 a mammal chosen by ChatGPT to replace the hippo, 032 a newt (courtship display), 033 cuckoo-pint ("willy lily", which traps flies overnight and releases them covered in pollen). The category split stays 6/6/6/4/4/4.
  - **Rewritten, same organism:** 005 kangaroo (from paused pregnancies to males boxing for mates, with the three vaginas as the fact), 009 seahorse (lead with the courtship dance, stop at the egg handover), 017 burying beetle (the pair mating on the carcass, not building a nursery), 023 bee orchid (British bee orchids mostly pollinate themselves, so that becomes the punchline), 024 fig (the fig wasps' sex life inside the fig; the answer stays Fig, and "fig wasp" is accepted), 030 Surinam toad (the somersaulting pair, not the babies).
  - **New pictures:** 005, 030, 031, 032, 033. The rest keep theirs.
  - **Already flagged, in the same brief:** 022's title and clue, and 013's clue, give the answer away. Every card should gain one or two fun facts and at least one source.
  - **Who does what:** ChatGPT writes the cards and draws the pictures together, so each picture matches its text and the science comes from one editorial source. It sends back the full card file (all 33, with the three retired ones marked `"status": "retired"`), which `npm run import -- <file> --replace` brings in. The importer passes the retired status through.
  - The brief is in `briefs/2026-12-01-chatgpt-revisions.md`.

- **2026-12-01, revision imported:** ChatGPT's revised file (33 cards, 006, 026 and 029 retired) is now `content/imports/chatgpt-specimens.json`. The 2026-11-30 file is kept beside it, and the records it replaced are in `content/archive/2026-12-01/`. Every change matches the brief, and no other card's text changed. The new cards are 031 hooded seal, 032 smooth newt and 033 cuckoo-pint. All 30 active cards now have facts, sources and review notes, and all are still unverified. The category split is 6/6/6/4/4/4; difficulty is 6 easy / 13 moderate / 11 obscure. The masters, previous images, zip and prompts went to `artwork/revision-2026-12-01/`.
- **Fix made on import:** on 031, "seal" is accepted, so typing the decoy "Elephant seal" scored. Added `rejectedAnswers` for ten other seals to the card in the import file, and the importer now passes `rejectedAnswers` through, as CONTENT.md already said it did.

## Issues in the ChatGPT set to send back

- **009 seahorse:** the picture still shows newborns, which the new text deliberately stops short of (ChatGPT's own note says so).
- **017 burying beetle:** the picture still shows nursery preparation, not mating. It's acceptable, but it doesn't match the new card.
- **031 hooded seal:** ask ChatGPT to keep the `rejectedAnswers` list in future exports, or the "Elephant seal" bug comes back.
- **017's clue** ("named after my unusual approach to funerals") is close to a giveaway.
- Three instruction lines are over 130 characters (009 line 4, 030 line 3, 032 line 2). It's cosmetic, but they're long to read mid-performance.

## Open questions for you

- The working title wordmark is typeset in Inter Tight Black as a placeholder until the real one arrives.
- Should extra performers be allowed from opposing teams (current), or only from the performer's own team?
