// Brother 32's four-pole ladder filter, zero-delay feedback, in two characters.
//
// clean:  the original ladder. It saturates once, at its input, and every
//         stage is linear.
// analog: every stage saturates the way a transistor ladder does: each pole
//         moves by tanh(in) − tanh(out), not in − out (Huovilainen's model).
//         That extra distortion makes harmonics above the audio band, so this
//         mode runs at twice the sample rate with a halfband filter either
//         side, upsampling the input and downsampling the output, so they
//         don't fold back down (alias).
//
// Plain JS with no audio-thread globals, so it can be tested in Node.

const TAPS = 31 // halfband FIR length: odd, centre tap at 15

// A windowed-sinc lowpass at a quarter of the 2× rate (the 1× Nyquist),
// normalised to unity gain at DC.
function halfband(n) {
  const c = (n - 1) / 2
  const h = new Float64Array(n)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const t = i - c
    const sinc = t === 0 ? 0.5 : Math.sin((Math.PI * t) / 2) / (Math.PI * t)
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (n - 1)) // Blackman
    h[i] = sinc * w
    sum += h[i]
  }
  for (let i = 0; i < n; i++) h[i] /= sum
  return h
}
const H = halfband(TAPS)
// Polyphase split of H for upsampling: even taps make the even 2× samples, odd taps the odd ones
const HALF = (TAPS + 1) / 2
const H_EVEN = Float64Array.from({ length: HALF }, (_, j) => H[2 * j] * 2)
const H_ODD = Float64Array.from({ length: HALF }, (_, j) => (2 * j + 1 < TAPS ? H[2 * j + 1] * 2 : 0))

export class Ladder {
  constructor() {
    this.L = new Float64Array(4) // the four integrators' states
    this.y = new Float64Array(4) // the four stage outputs
    this.upBuf = new Float64Array(HALF) // last HALF input samples, newest at upPos
    this.upPos = 0
    this.downBuf = new Float64Array(TAPS) // last TAPS 2× output samples
    this.downPos = 0
  }

  // One ladder step at whatever rate g was worked out for. Returns the
  // saturated input u (the high-pass output needs it).
  step(uIn, g, k, analog) {
    const L = this.L
    const y = this.y
    const G = g / (1 + g)
    const b = 1 / (1 + g)
    // Solve the feedback with the linear ladder's prediction of its own output
    const S = G * G * G * b * L[0] + G * G * b * L[1] + G * b * L[2] + b * L[3]
    const G4 = G * G * G * G
    const u = Math.tanh(uIn - (k * (G4 * uIn + S)) / (1 + k * G4))
    let xi = u
    for (let st = 0; st < 4; st++) {
      const v = analog ? (Math.tanh(xi) - Math.tanh(L[st])) * G : (xi - L[st]) * G
      y[st] = v + L[st]
      L[st] = y[st] + v
      xi = y[st]
    }
    return u
  }

  out(u, hp) {
    const y = this.y
    return hp ? u - 4 * y[0] + 6 * y[1] - 4 * y[2] + y[3] : y[3]
  }

  // uIn: the mixer, already driven. fc in Hz, k the feedback (0 to ~4.5).
  process(uIn, fc, k, hp, analog, sr) {
    if (!analog) {
      const u = this.step(uIn, Math.tan((Math.PI * fc) / sr), k, false)
      return this.out(u, hp)
    }

    // Upsample: push the input, make two 2× samples from the polyphase halves
    const ub = this.upBuf
    this.upPos = (this.upPos + 1) % HALF
    ub[this.upPos] = uIn
    let a = 0
    let c = 0
    for (let j = 0, i = this.upPos; j < HALF; j++, i = i === 0 ? HALF - 1 : i - 1) {
      a += H_EVEN[j] * ub[i]
      c += H_ODD[j] * ub[i]
    }

    // Run the ladder twice at 2×, then downsample
    const g = Math.tan((Math.PI * fc) / (2 * sr))
    const db = this.downBuf
    let u = this.step(a, g, k, true)
    this.downPos = (this.downPos + 1) % TAPS
    db[this.downPos] = this.out(u, hp)
    u = this.step(c, g, k, true)
    this.downPos = (this.downPos + 1) % TAPS
    db[this.downPos] = this.out(u, hp)
    let o = 0
    for (let j = 0, i = this.downPos; j < TAPS; j++, i = i === 0 ? TAPS - 1 : i - 1) o += H[j] * db[i]
    return o
  }
}
