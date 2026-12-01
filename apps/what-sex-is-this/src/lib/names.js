// Type-ahead vocabulary for fast guessing. It mixes every answer and decoy in
// the collection with a few hundred other organisms, so a suggestion never
// hints at the answer: typing "an" offers anglerfish, ant, antelope, anaconda…
import { ALL } from './content.js'
import { normalise } from './match.js'

const COMMON = `aardvark, adder, albatross, alligator, alpaca, anaconda, anemone, angelfish, ant, anteater, antelope, ape, armadillo,
axolotl, baboon, badger, bandicoot, barnacle, barracuda, bat, bear, beaver, bed bug, bee, beetle, bilby, bison, black widow,
blackbird, blue tit, blue whale, boa constrictor, bonobo, bowerbird, buffalo, bullfrog, bumblebee, butterfly, buzzard, camel,
cane toad, capybara, caracal, cat, caterpillar, catfish, centipede, chameleon, cheetah, chicken, chimpanzee, chinchilla, cicada,
clam, cobra, cockatoo, cockroach, cod, condor, coral, cormorant, cow, coyote, crab, crane, crayfish, cricket, crocodile, crow,
cuckoo, cuttlefish, daddy long legs, damselfly, deer, dingo, dog, dolphin, donkey, dormouse, dove, dragonfly, duck, dung beetle,
eagle, earthworm, earwig, echidna, eel, elephant, elephant seal, elk, emu, falcon, ferret, fiddler crab, finch, firefly, flamingo,
flatworm, flea, flounder, fly, fox, frog, fruit fly, gazelle, gecko, gerbil, gibbon, gila monster, giraffe, gnat, gnu, goat,
goldfish, goose, gorilla, grasshopper, great white shark, grouse, guinea pig, gull, hamster, hare, hawk, hedgehog, heron,
hippopotamus, honeybee, hornbill, hornet, horse, housefly, hummingbird, hyena, ibis, iguana, impala, jackal, jaguar, jellyfish,
kangaroo, kingfisher, kiwi, koala, komodo dragon, krill, ladybird, lamprey, lemming, lemur, leopard, limpet, lion, lizard, llama,
lobster, locust, lyrebird, macaque, magpie, mallard, manatee, mandrill, manta ray, mayfly, meerkat, millipede, mink, mole,
monkey, moorhen, moose, mosquito, moth, mouse, mudskipper, mussel, narwhal, newt, nightingale, octopus, okapi, orangutan, orca,
ostrich, otter, owl, oyster, panda, pangolin, parrot, peacock, pelican, penguin, pheasant, pig, pigeon, pike, piranha, platypus,
polar bear, porcupine, porpoise, prawn, puffin, python, quail, rabbit, raccoon, rat, rattlesnake, raven, red panda, reindeer,
remora, rhinoceros, robin, salamander, salmon, scorpion, sea cucumber, sea lion, sea slug, sea urchin, seahorse, seal, shark,
sheep, shrew, shrimp, skunk, sloth, slug, snail, sparrow, sponge, squid, squirrel, starfish, stick insect, stickleback, stingray,
stoat, stork, sugar glider, swallow, swan, swordfish, tapir, tarantula, tasmanian devil, termite, tick, tiger, toad, tortoise,
toucan, trout, tuna, turkey, turtle, vulture, wallaby, walrus, warthog, wasp, water flea, weasel, weaver bird, whale, wildebeest,
wild boar, wolf, wolverine, wombat, woodlouse, woodpecker, worm, wren, yak, zebra, zebrafish,
acorn, bamboo, banana, bluebell, cactus, carnivorous plant, daffodil, dandelion, date palm, fern, fly agaric, foxglove,
honeysuckle, ivy, lavender, lichen, lily, mistletoe, moss, mould, mushroom, nettle, oak, olive, orchid, pitcher plant,
pomegranate, poppy, rafflesia, rose, seaweed, strawberry, sunflower, sundew, toadstool, truffle, tulip, venus flytrap, yeast`

function titleCase(s) {
  return s.replace(/\b([a-z])/g, m => m.toUpperCase()).replace(/\b(Of|And)\b/g, w => w.toLowerCase())
}

const pool = new Map()
const add = name => {
  const key = normalise(name)
  if (key && !pool.has(key)) pool.set(key, name)
}
COMMON.split(',').map(s => s.trim()).filter(Boolean).forEach(n => add(titleCase(n)))
for (const s of ALL) {
  add(s.answer)
  s.multipleChoice?.forEach(add)
}

export const VOCABULARY = [...pool.values()].sort((a, b) => a.localeCompare(b))

export function suggest(query, limit = 5) {
  const q = normalise(query)
  if (q.length < 2) return []
  const starts = []
  const words = []
  for (const name of VOCABULARY) {
    const n = normalise(name)
    if (n.startsWith(q)) starts.push(name)
    else if (n.split(' ').some(w => w.startsWith(q))) words.push(name)
  }
  return [...starts, ...words].slice(0, limit)
}
