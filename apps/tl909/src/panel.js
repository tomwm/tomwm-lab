// TL-909's front panel: the voices, their knobs, the sequencer rows and the
// patch-bay jacks. Knob curves here must match voice.worklet.js.

const pct = (v) => `${Math.round(v * 100)}%`
const time = (s) => (s >= 1 ? `${s.toFixed(2)} s` : `${Math.round(s * 1000)} ms`)
const semis = (x) => {
  const n = Math.round((x - 0.5) * 24)
  return n === 0 ? '0 st' : `${n > 0 ? '+' : '−'}${Math.abs(n)} st`
}

export const curve = {
  bpm: (x) => 40 + x * 200, // 40 to 240 bpm
  shuffle: (x) => Math.round(x * 6), // 0 to 6, as on the original
  tune: (x) => 2 ** ((x - 0.5) * 2), // ±1 octave
  bdDecay: (x) => 0.08 + x * x * 1.4,
  tomDecay: (x) => 0.08 + x * x * 0.9,
  chDecay: (x) => 0.02 + x * x * 0.18,
  ohDecay: (x) => 0.12 + x * x * 1.3,
}

// The voices, in panel order. key is the sequencer row and jack prefix.
export const VOICES = [
  { key: 'bd', name: 'Bass drum', short: 'BD' },
  { key: 'sd', name: 'Snare drum', short: 'SD' },
  { key: 'lt', name: 'Low tom', short: 'LT' },
  { key: 'mt', name: 'Mid tom', short: 'MT' },
  { key: 'ht', name: 'Hi tom', short: 'HT' },
  { key: 'rs', name: 'Rim shot', short: 'RS' },
  { key: 'cp', name: 'Hand clap', short: 'CP' },
  { key: 'ch', name: 'Closed hat', short: 'CH' },
  { key: 'oh', name: 'Open hat', short: 'OH' },
  { key: 'cr', name: 'Crash', short: 'CR' },
  { key: 'rd', name: 'Ride', short: 'RD' },
]
export const ROWS = [...VOICES.map((v) => v.key), 'ac'] // ac: total accent

const lvl = (id, label = 'Level', def = 0.75) => ({ id, label, def, format: pct })

export const SECTIONS = [
  {
    id: 'master',
    title: 'Master',
    controls: [
      { id: 'tempo', label: 'Tempo', def: 0.425, format: (x) => `${Math.round(curve.bpm(x))} bpm` },
      { id: 'shuffle', label: 'Shuffle', def: 0, format: (x) => String(curve.shuffle(x)) },
      { id: 'accent', label: 'Accent', def: 0.6, format: pct },
      { id: 'volume', label: 'Volume', def: 0.7, format: pct },
    ],
  },
  {
    id: 'bd',
    title: 'Bass drum',
    controls: [
      { id: 'bdTune', label: 'Tune', def: 0.5, format: pct },
      lvl('bdLevel', 'Level', 0.85),
      { id: 'bdAttack', label: 'Attack', def: 0.5, format: pct },
      { id: 'bdDecay', label: 'Decay', def: 0.45, format: (x) => time(curve.bdDecay(x)) },
    ],
  },
  {
    id: 'sd',
    title: 'Snare drum',
    controls: [
      { id: 'sdTune', label: 'Tune', def: 0.5, format: semis },
      { id: 'sdTone', label: 'Tone', def: 0.5, format: pct },
      { id: 'sdSnappy', label: 'Snappy', def: 0.6, format: pct },
      lvl('sdLevel'),
    ],
  },
  {
    id: 'toms',
    title: 'Toms',
    controls: [
      { id: 'ltTune', label: 'Low tune', def: 0.5, format: semis },
      { id: 'ltDecay', label: 'Low decay', def: 0.5, format: (x) => time(curve.tomDecay(x)) },
      lvl('ltLevel', 'Low level', 0.7),
      { id: 'mtTune', label: 'Mid tune', def: 0.5, format: semis },
      { id: 'mtDecay', label: 'Mid decay', def: 0.5, format: (x) => time(curve.tomDecay(x)) },
      lvl('mtLevel', 'Mid level', 0.7),
      { id: 'htTune', label: 'Hi tune', def: 0.5, format: semis },
      { id: 'htDecay', label: 'Hi decay', def: 0.5, format: (x) => time(curve.tomDecay(x)) },
      lvl('htLevel', 'Hi level', 0.7),
    ],
  },
  {
    id: 'rscp',
    title: 'Rim and clap',
    controls: [lvl('rsLevel', 'Rim level', 0.6), lvl('cpLevel', 'Clap level', 0.7)],
  },
  {
    id: 'hats',
    title: 'Hi-hats',
    controls: [
      lvl('hhLevel', 'Level', 0.65),
      { id: 'chDecay', label: 'Closed decay', def: 0.45, format: (x) => time(curve.chDecay(x)) },
      { id: 'ohDecay', label: 'Open decay', def: 0.45, format: (x) => time(curve.ohDecay(x)) },
    ],
  },
  {
    id: 'cym',
    title: 'Cymbals',
    controls: [
      lvl('crLevel', 'Crash level', 0.55),
      { id: 'crTune', label: 'Crash tune', def: 0.5, format: semis },
      lvl('rdLevel', 'Ride level', 0.5),
      { id: 'rdTune', label: 'Ride tune', def: 0.5, format: semis },
    ],
  },
]

export const CONTROLS = SECTIONS.flatMap((s) => s.controls)
export const DEFAULTS = Object.fromEntries(CONTROLS.map((c) => [c.id, c.def]))

// A pattern: rows of 16 steps (0 off, 1 on), a length and a scale.
export const STEPS = 16
export const PATTERN_NAMES = ['A', 'B', 'C', 'D']

const row = (s) => [...s].map((c) => (c === 'x' ? 1 : 0))
const blank = () => Object.fromEntries(ROWS.map((r) => [r, Array(STEPS).fill(0)]))
const make = (rows, length = 16) => ({ length, rows: { ...blank(), ...Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, row(v)])) } })

export const DEFAULT_PATTERNS = [
  make({
    bd: 'x...x...x...x...',
    cp: '....x.......x...',
    ch: 'x.x.x.x.x.x.x.x.',
    oh: '..x...x...x...x.',
    ac: 'x...x...x...x...',
  }),
  make({
    bd: 'x...x...x...x..x',
    sd: '....x.......x...',
    rs: '..x....x..x.....',
    ch: 'xxx.xxx.xxx.xxx.',
    oh: '...x...x...x...x',
    rd: 'x.x.x.x.x.x.x.x.',
    ac: '....x.......x...',
  }),
  make({
    bd: 'x..x..x...x.....',
    sd: '....x.......x.xx',
    lt: '..............x.',
    mt: '.............x..',
    ht: '............x...',
    ch: 'x.x.x.x.x.x.x.x.',
    cr: 'x...............',
    ac: 'x...x.......x...',
  }),
  make({
    bd: 'x.......x.......',
    sd: '....x.......x...',
    cp: '....x.......x...',
    ch: '..x...x...x...x.',
    ac: '....x.......x...',
  }),
]
export const EMPTY_PATTERN = () => ({ length: 16, rows: blank() })

// The patch bay. Signals are in volts (see dfal/src/bus.js).
const trigIn = (v) => ({ id: `${v.key}Trig`, label: `${v.short} trig`, dir: 'in', type: 'gate', help: `A rising edge plays the ${v.name.toLowerCase()}, alongside the sequencer. Hold Accent in high to accent it` })
export const JACKS = [
  ...VOICES.map(trigIn),
  { id: 'accentIn', label: 'Accent', dir: 'in', type: 'gate', help: 'While high, every hit (sequenced or triggered) is accented' },
  { id: 'clockIn', label: 'Clock', dir: 'in', type: 'gate', help: 'Each rising edge moves the sequencer on a 16th step; the tempo knob and shuffle are ignored' },
  { id: 'runStop', label: 'Run / stop', dir: 'in', type: 'gate', help: 'A rising edge starts or stops the sequencer' },
  { id: 'resetIn', label: 'Reset', dir: 'in', type: 'gate', help: 'A rising edge sends the sequencer back to step 1' },
  { id: 'bdPitch', label: 'BD pitch', dir: 'in', type: 'cv', help: '1 V per octave, added to the bass drum tune' },
  { id: 'bdDecayCv', label: 'BD decay', dir: 'in', type: 'cv', help: 'Adds to the bass drum decay: 5 V is a full turn' },
  { id: 'sdPitch', label: 'SD pitch', dir: 'in', type: 'cv', help: '1 V per octave, added to the snare tune' },
  { id: 'tomPitch', label: 'Tom pitch', dir: 'in', type: 'cv', help: '1 V per octave, added to all three toms' },
  { id: 'hatDecayCv', label: 'Hat decay', dir: 'in', type: 'cv', help: 'Adds to both hi-hat decays: 5 V is a full turn' },
  { id: 'tempoCv', label: 'Tempo', dir: 'in', type: 'cv', help: '+1 V doubles the tempo, −1 V halves it' },

  { id: 'mixOut', label: 'Mix', dir: 'out', type: 'audio', help: 'Every voice not patched out on its own, before the volume knob. ±5 V' },
  { id: 'bdOut', label: 'BD', dir: 'out', type: 'audio', help: 'The bass drum alone. Patching it takes it out of the mix, as on the original' },
  { id: 'sdOut', label: 'SD', dir: 'out', type: 'audio', help: 'The snare alone. Patching it takes it out of the mix' },
  { id: 'tomOut', label: 'Toms', dir: 'out', type: 'audio', help: 'The three toms. Patching it takes them out of the mix' },
  { id: 'rcOut', label: 'RS / CP', dir: 'out', type: 'audio', help: 'Rim shot and clap. Patching it takes them out of the mix' },
  { id: 'hhOut', label: 'Hats', dir: 'out', type: 'audio', help: 'Both hi-hats. Patching it takes them out of the mix' },
  { id: 'cyOut', label: 'Cymbals', dir: 'out', type: 'audio', help: 'Crash and ride. Patching it takes them out of the mix' },
  { id: 'bdTrigOut', label: 'BD trig', dir: 'out', type: 'gate', help: 'A 5 ms, 5 V pulse each time the bass drum plays (10 V when accented)' },
  { id: 'sdTrigOut', label: 'SD trig', dir: 'out', type: 'gate', help: 'A pulse each time the snare plays (10 V when accented)' },
  { id: 'tomTrigOut', label: 'Tom trig', dir: 'out', type: 'gate', help: 'A pulse each time any tom plays' },
  { id: 'rsTrigOut', label: 'RS trig', dir: 'out', type: 'gate', help: 'A pulse each time the rim shot plays' },
  { id: 'cpTrigOut', label: 'CP trig', dir: 'out', type: 'gate', help: 'A pulse each time the clap plays' },
  { id: 'chTrigOut', label: 'CH trig', dir: 'out', type: 'gate', help: 'A pulse each time the closed hat plays' },
  { id: 'ohTrigOut', label: 'OH trig', dir: 'out', type: 'gate', help: 'A pulse each time the open hat plays' },
  { id: 'cyTrigOut', label: 'Cym trig', dir: 'out', type: 'gate', help: 'A pulse each time the crash or ride plays' },
  { id: 'accentOut', label: 'Accent', dir: 'out', type: 'gate', help: '5 V for the length of each accented step' },
  { id: 'clockOut', label: 'Clock', dir: 'out', type: 'gate', help: 'A 5 ms pulse on every 16th step' },
  { id: 'bdEnvOut', label: 'BD env', dir: 'out', type: 'cv', help: 'The bass drum\'s level envelope, 0 to 5 V: a ducking or sidechain source' },
  { id: 'stepOut', label: 'Step CV', dir: 'out', type: 'cv', help: 'The current step as a voltage: 0 V on step 1 rising to 1 V per 4 steps' },
]
