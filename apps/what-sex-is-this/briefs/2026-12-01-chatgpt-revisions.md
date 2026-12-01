I've reviewed the 30 cards and all 30 illustrations in the game. The rule for every card is: it must be about **sex, courtship or which sex the animal is** (the title's double meaning, like the clownfish changing sex). Seven cards drifted into pregnancy, birth, parenting or territory instead, and two themes appear three times each. Please revise the set as below.

## 1. Retire three cards

Keep them in the file, unchanged, but add `"status": "retired"` to each. Don't reuse their ids.

- **006 Hippopotamus:** dung-flinging is territorial, not sexual (your own review note said so).
- **026 Garden strawberry:** runners are cloning, and repeat the dandelion's "no partner needed" joke.
- **029 Southern Darwin's frog:** it's about carrying the young, and the answer "Frog" made the clue level too easy.

## 2. Add three new cards

- **031: a mammal, to replace the hippo.** Your choice of species. It must be about sex or courtship itself, be something a performer can mime without touching anyone, and not repeat a mammal already in the set (porcupine, giraffe, echidna, antechinus, kangaroo).
- **032: a newt.** The male's courtship display (tail-fanning and wafting scent at the female), ending in the sperm packet he leaves for her. Pick the species (smooth newt or great crested newt, for example). Category: reptiles and amphibians.
- **033: cuckoo-pint, *Arum maculatum*** (also called lords-and-ladies, or "willy lily"). It traps flies overnight and lets them go dusted in pollen. Category: plants.

This keeps the category split at mammals 6, marine 6, insects 6, birds 4, plants 4, reptiles and amphibians 4.

## 3. Rewrite six cards (same organism, same id)

- **005 Red kangaroo:** drop the paused pregnancy. Make it about males boxing each other for access to females. Use the female's three vaginas (two for sperm, a central one for birth) in the reveal.
- **009 Seahorse:** lead with the pair's daily courtship dance and end at the egg handover into the male's pouch, which is the mating. Drop the mimed birth.
- **017 Burying beetle:** make it about the pair mating on the carcass they've claimed, not about preparing a nursery.
- **023 Bee orchid:** British bee orchids mostly pollinate themselves, which undercuts "Catfished". Make that the punchline: it dresses up as a bee, the bees stopped coming, so it sorted itself out.
- **024 Fig:** make it about the fig wasps' sex life inside the fig. Wingless males hatch first, mate with the females (often their sisters) before those have hatched, chew an exit hole for them and die inside. Keep the answer as "Fig" and the category as plants, and add "fig wasp" to `acceptedAnswers`.
- **030 Surinam toad:** make it about the pair's underwater somersaults during mating, with the eggs pressed into the female's back at each turn. Drop the babies emerging.

## 4. Fix two cards that give the answer away

- **022 Indian peafowl:** the title "Full peacock mode" tells the performer the answer, so change it. The clue ("hundreds of apparent eyes on my feathers") also gives it away; make it narrow things down without naming the feature.
- **013 Praying mantis:** the clue ("front legs look as though I'm praying") gives it away. Change it.

## 5. For every card

- Add `"facts"`: one or two surprising fun facts, each one sentence.
- Add at least one entry in `"scientificSources"`.
- Check every rewritten or new card against its sources and say what you checked in `"reviewNotes"`. Leave `"verificationStatus": "pending"` unless the card is fully checked.
- Titles, clues and instructions must never contain the answer or any of the `acceptedAnswers`.
- Instructions are mimed, with no touching and no clothes off.

## What to send back

**A. One JSON file** containing all 33 cards (the 30 existing, including the three retired ones, plus 031–033), in exactly the same format as before:

`id`, `title`, `category`, `performers`, `minPerformers`, `maxPerformers`, `difficulty`, `performanceInstructions`, `clue`, `options`, `correctAnswer`, `acceptedAnswers`, `commonName`, `scientificName`, `reveal`, `humorousObservation`, `imageFilename`, `artworkStatus`, `verificationStatus`, `scientificSources`, `reviewNotes`, `safetyNote`, plus the new `facts` and, on the three retired cards only, `status`.

Leave every card not listed above as it is, apart from adding facts and sources.

**B. Five new illustrations**, matching the existing 30 exactly in style, palette, paper tone and level of detail:

- `005-red-kangaroo.webp`: two males boxing, a female nearby. No joey, no embryo.
- `030-surinam-toad.webp`: a pair mid-somersault in the water, eggs on the female's back. No young emerging.
- `031-<species>.webp`: the new mammal, showing the behaviour on its card.
- `032-<species>.webp`: a male newt displaying to a female.
- `033-cuckoo-pint.webp`: the plant in flower, with a few small flies.

Each one: 1024 × 1536 px (2:3 portrait), WebP, under about 700 KB, with a full-size PNG master. No text, labels, numbers, borders or frames. The filename must start with the card's id and a hyphen. Nothing explicit: the existing set's level of decency is right.
