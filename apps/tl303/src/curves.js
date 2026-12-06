// Knob curves, shared by the front panel (for the readouts) and the voice.
// Knobs run 0 to 1.

export const C2 = 65.406 // 0 V on the pitch jacks, as on Brother 32

export const curve = {
  bpm: (x) => 40 + x * 200, // 40 to 240 bpm
  tune: (x) => (x - 0.5) * 24, // ±12 semitones
  transpose: (x) => Math.round((x - 0.5) * 24), // ±12 semitones, in steps
  cutoff: (x) => 110 * 2 ** (x * 5.3), // about 110 Hz to 4.3 kHz, before the envelope
  envMod: (x) => x * 4.5, // octaves the filter envelope adds at its peak
  decay: (x) => 0.2 * 2 ** (x * 3.6), // 0.2 to about 2.4 s (accented notes always use the shortest)
  res: (x) => 3.9 * x ** 0.8, // filter feedback; near 3.9 it rings on its own
  drive: (x) => 0.5 + x * 9, // gain into the output saturator
}
