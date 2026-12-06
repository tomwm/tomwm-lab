// TL-303's front panel: its knobs, the pattern format and default patterns,
// and the patch-bay jacks. Knob curves live in curves.js, shared with the voice.

import { curve } from './curves.js'

const pct = (v) => `${Math.round(v * 100)}%`
const time = (s) => (s >= 1 ? `${s.toFixed(2)} s` : `${Math.round(s * 1000)} ms`)
const hz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(1)} kHz` : `${Math.round(f)} Hz`)
const signed = (n, unit) => (n === 0 ? `0 ${unit}` : `${n > 0 ? '+' : '−'}${Math.abs(n)} ${unit}`)

export const SECTIONS = [
  {
    id: 'master',
    title: 'Master',
    controls: [
      { id: 'tempo', label: 'Tempo', def: 0.45, format: (x) => `${Math.round(curve.bpm(x))} bpm` },
      { id: 'transpose', label: 'Transpose', def: 0.5, format: (x) => signed(curve.transpose(x), 'st') },
      { id: 'drive', label: 'Drive', def: 0.15, format: pct },
      { id: 'volume', label: 'Volume', def: 0.7, format: pct },
    ],
  },
  {
    id: 'vco',
    title: 'VCO',
    controls: [
      { id: 'wave', label: 'Waveform', type: 'switch', def: 'saw', options: [['saw', 'Saw'], ['square', 'Square']] },
      { id: 'tune', label: 'Tuning', def: 0.5, format: (x) => signed(Math.round(curve.tune(x) * 10) / 10, 'st') },
    ],
  },
  {
    id: 'vcf',
    title: 'Filter and envelope',
    controls: [
      { id: 'cutoff', label: 'Cutoff', def: 0.32, format: (x) => hz(curve.cutoff(x)) },
      { id: 'res', label: 'Resonance', def: 0.7, format: pct },
      { id: 'envMod', label: 'Env mod', def: 0.55, format: pct },
      { id: 'decay', label: 'Decay', def: 0.35, format: (x) => time(curve.decay(x)) },
      { id: 'accent', label: 'Accent', def: 0.65, format: pct },
    ],
  },
]

export const CONTROLS = SECTIONS.flatMap((s) => s.controls)
export const DEFAULTS = Object.fromEntries(CONTROLS.map((c) => [c.id, c.def]))

// ---- Patterns -------------------------------------------------------------------
// A pattern is { length, note, oct, acc, slide, gate }, each an array of 16:
//   note 0 to 12 (C to the C above), oct −1 / 0 / +1, acc and slide 0 / 1,
//   gate 0 rest, 1 note, 2 tie (holds the note before it).
// A slide on a step glides into the next note without restarting the envelopes.

export const STEPS = 16
export const PATTERN_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B', 'C']
export const BLACK = new Set([1, 3, 6, 8, 10])

export const EMPTY_PATTERN = () => ({
  length: STEPS,
  note: Array(STEPS).fill(0),
  oct: Array(STEPS).fill(0),
  acc: Array(STEPS).fill(0),
  slide: Array(STEPS).fill(0),
  gate: Array(STEPS).fill(0),
})
export const validPattern = (p) =>
  p && ['note', 'oct', 'acc', 'slide', 'gate'].every((k) => Array.isArray(p[k]) && p[k].length === STEPS) && p.length >= 1 && p.length <= STEPS

// Written as 16 tokens: a note name (C, C#, Eb…, ^ for the top C) or ~ for a
// tie or . for a rest, then any of + (octave up), - (down), a (accent), s (slide).
const NOTE = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, '^': 12 }
function make(text, length = STEPS) {
  const p = EMPTY_PATTERN()
  p.length = length
  text.trim().split(/\s+/).forEach((tok, i) => {
    if (tok === '.') return
    let mods
    if (tok[0] === '~') {
      p.gate[i] = 2
      p.note[i] = p.note[i - 1] ?? 0
      p.oct[i] = p.oct[i - 1] ?? 0
      mods = tok.slice(1)
    } else {
      const m = /^([A-G][#b]?|\^)(.*)$/.exec(tok)
      p.gate[i] = 1
      p.note[i] = NOTE[m[1]]
      mods = m[2]
    }
    for (const c of mods) {
      if (c === '+') p.oct[i] = 1
      if (c === '-') p.oct[i] = -1
      if (c === 'a') p.acc[i] = 1
      if (c === 's') p.slide[i] = 1
    }
  })
  return p
}

// A small seeded generator, so patterns E to H start the same for everyone
function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const SCALES = [
  [0, 3, 5, 7, 10, 12], // minor pentatonic
  [0, 1, 3, 5, 7, 8, 10], // phrygian
  [0, 2, 3, 5, 7, 8, 10], // natural minor
  [0, 3, 6, 7, 10], // with a flat fifth
]
export function randomPattern(rand = Math.random) {
  const p = EMPTY_PATTERN()
  const scale = SCALES[Math.floor(rand() * SCALES.length)]
  for (let i = 0; i < STEPS; i++) {
    const r = rand()
    if (i > 0 && r < 0.18) continue // rest
    if (i > 0 && p.gate[i - 1] && r < 0.26) {
      p.gate[i] = 2 // tie
      p.note[i] = p.note[i - 1]
      p.oct[i] = p.oct[i - 1]
      continue
    }
    p.gate[i] = 1
    // Lean on the root
    p.note[i] = rand() < 0.4 ? 0 : scale[Math.floor(rand() * scale.length)]
    const o = rand()
    p.oct[i] = o < 0.14 ? 1 : o < 0.24 ? -1 : 0
    p.acc[i] = rand() < 0.28 ? 1 : 0
    p.slide[i] = rand() < 0.2 ? 1 : 0
  }
  return p
}

export const DEFAULT_PATTERNS = [
  make('C-a C ~ C+s C Eb- G-s G C+a . Bb- C C-a ~ F#s G'),
  make('A-a A- A+s A- . A- Ga A-s E . A- A+a A- Cs D A-'),
  make('Ca . Eb C+as C . G Bb Ca . Eb+s F C . Gas Bb'),
  make('E-a E- E Gs A E- B-s B- E-a D E- Ds E E- ~ G'),
  ...[303, 909, 1987, 4242].map((seed) => randomPattern(mulberry(seed))),
]

// ---- Patch bay. Signals are in volts (see dfal/src/bus.js). --------------------

export const JACKS = [
  { id: 'pitchCv', label: '1V/oct', dir: 'in', type: 'cv', help: 'Adds to the pitch, 1 V per octave. With Gate, another synth can play TL-303: patch its pitch and gate here' },
  { id: 'gateIn', label: 'Gate', dir: 'in', type: 'gate', help: 'A rising gate plays a note (at C plus the 1V/oct input), held while high, alongside the sequencer' },
  { id: 'accentIn', label: 'Accent', dir: 'in', type: 'gate', help: 'While high, every new note (sequenced or gated) is accented' },
  { id: 'slideIn', label: 'Slide', dir: 'in', type: 'gate', help: 'While high, the pitch glides and new gates don\'t restart the envelopes' },
  { id: 'cutoffCv', label: 'Cutoff', dir: 'in', type: 'cv', help: '1 V per octave, added to the cutoff' },
  { id: 'resCv', label: 'Res', dir: 'in', type: 'cv', help: 'Adds to the resonance: 5 V is a full turn' },
  { id: 'envModCv', label: 'Env mod', dir: 'in', type: 'cv', help: 'Adds to the env mod knob: 5 V is a full turn' },
  { id: 'decayCv', label: 'Decay', dir: 'in', type: 'cv', help: 'Adds to the decay knob: 5 V is a full turn' },
  { id: 'extIn', label: 'Ext audio', dir: 'in', type: 'audio', help: 'Into the filter alongside the VCO, through the VCA: try a drum mix. ±5 V' },
  { id: 'clockIn', label: 'Clock', dir: 'in', type: 'gate', help: 'Each rising edge moves the sequencer on a 16th step; the tempo knob is ignored. TL-909\'s Clock out fits' },
  { id: 'runStop', label: 'Run / stop', dir: 'in', type: 'gate', help: 'A rising edge starts or stops the sequencer' },
  { id: 'resetIn', label: 'Reset', dir: 'in', type: 'gate', help: 'A rising edge sends the sequencer back to step 1' },
  { id: 'tempoCv', label: 'Tempo', dir: 'in', type: 'cv', help: '+1 V doubles the tempo, −1 V halves it' },

  { id: 'vcaOut', label: 'Out', dir: 'out', type: 'audio', help: 'The finished sound, after drive and before the volume knob. ±5 V' },
  { id: 'vcfOut', label: 'VCF', dir: 'out', type: 'audio', help: 'The filter, before the VCA' },
  { id: 'vcoOut', label: 'VCO', dir: 'out', type: 'audio', help: 'The raw saw or square, ±5 V' },
  { id: 'pitchOut', label: 'Pitch', dir: 'out', type: 'cv', help: 'The note after slide, 1 V per octave, 0 V is C2 (Brother 32\'s 1V/oct input matches)' },
  { id: 'gateOut', label: 'Gate', dir: 'out', type: 'gate', help: '5 V while a note is held' },
  { id: 'accentOut', label: 'Accent', dir: 'out', type: 'gate', help: '5 V while an accented note is held' },
  { id: 'slideOut', label: 'Slide', dir: 'out', type: 'gate', help: '5 V while the pitch is gliding into a slid note' },
  { id: 'envOut', label: 'Env', dir: 'out', type: 'cv', help: 'The filter envelope, 0 to 5 V' },
  { id: 'clockOut', label: 'Clock', dir: 'out', type: 'gate', help: 'A 5 ms pulse on every 16th step' },
]
