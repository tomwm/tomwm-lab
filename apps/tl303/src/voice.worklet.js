// TL-303's voice and sequencer, sample by sample, on the audio thread: one
// saw/square VCO, a four-pole ladder with a high-passed feedback path (so it
// keeps its low end at high resonance, as the original's diode ladder does),
// a filter envelope, an accent circuit, slide, and a 16-step note sequencer.
// Every patch-bay jack is a signal here, in volts.
//
// Messages in: params, pattern (an edit, used at once), select (a new pattern,
// used from the next bar while running), run, reset, hit (audition a note),
// routes, and the patch bus's own (see bus-worklet.js).
// Messages out: step, running, sig.

import { BusIO } from '../../dfal/src/bus-worklet.js'
import { curve, C2 } from './curves.js'

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
const LN1000 = Math.log(1000)
const decayCoef = (seconds) => Math.exp(-LN1000 / (Math.max(0.005, seconds) * sampleRate)) // −60 dB over `seconds`
const tauCoef = (seconds) => Math.exp(-1 / (seconds * sampleRate))

// PolyBLEP: rounds off a waveform's jumps so the VCO doesn't alias
function blep(t, dt) {
  if (t < dt) {
    t /= dt
    return t + t - t * t - 1
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt
    return t * t + t + t + 1
  }
  return 0
}

// Four one-pole stages (trapezoidal), run at twice the sample rate. The
// feedback is taken from the last stage through a gentle high-pass, which is
// what keeps the bass from thinning out as the resonance goes up.
class AcidLadder {
  constructor() {
    this.s = new Float64Array(4)
    this.y4 = 0
    this.lp = 0 // the low end of y4, subtracted from the feedback
    this.prev = 0
    this.kLp = 1 - Math.exp((-2 * Math.PI * 90) / (2 * sampleRate))
  }
  process(x, fc, k) {
    const g = Math.tan((Math.PI * clamp(fc, 20, sampleRate * 0.45)) / (2 * sampleRate))
    const G = g / (1 + g)
    const s = this.s
    let out = 0
    for (let j = 0; j < 2; j++) {
      const inp = j === 0 ? 0.5 * (this.prev + x) : x
      this.lp += (this.y4 - this.lp) * this.kLp
      let xi = Math.tanh(inp - k * (this.y4 - this.lp))
      for (let st = 0; st < 4; st++) {
        const v = (xi - s[st]) * G
        const y = v + s[st]
        s[st] = y + v
        xi = y
      }
      this.y4 = xi
      out += xi
    }
    this.prev = x
    return out * 0.5 * (1 + k * 0.3)
  }
}

class Edge {
  constructor() {
    this.high = false
  }
  // 1 on a rising edge, -1 on a falling edge, else 0
  edge(v) {
    if (!this.high && v > 1.5) {
      this.high = true
      return 1
    }
    if (this.high && v < 0.7) {
      this.high = false
      return -1
    }
    return 0
  }
}

const SMOOTHED = ['tempo', 'transpose', 'drive', 'volume', 'tune', 'cutoff', 'res', 'envMod', 'decay', 'accent']
const SLIDE_TAU = 0.045 // seconds: the original's slide is a fixed RC glide

class TL303Voice extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    const { ins, outs, outTypes, params, pattern } = processorOptions
    this.io = new BusIO(this.port, ins, outs, outTypes)
    this.IN = this.io.IN
    this.OUT = this.io.OUT
    this.x = new Float64Array(ins.length)
    this.o = new Float64Array(outs.length)
    this.p = { ...params }
    this.s = { ...params }
    this.pattern = pattern
    this.pending = null
    this.routes = ins.map(() => [])
    this.patched = new Uint8Array(ins.length)
    this.edges = { gateIn: new Edge(), accentIn: new Edge(), slideIn: new Edge(), clockIn: new Edge(), runStop: new Edge(), resetIn: new Edge() }

    // Sequencer
    this.running = false
    this.step = -1
    this.phase = 0
    this.stepLen = 0.125 * sampleRate
    this.sinceClock = 0
    this.clockPulse = 0
    this.gateTimer = -1 // samples until the gate closes; -1 for "held"
    this.slideHold = false // the last step slides into this one

    // Voice
    this.gate = false
    this.acc = false
    this.target = 0 // semitones above C2, before tune and transpose
    this.pitch = 0
    this.gliding = false
    this.ph = 0
    this.meg = 0 // filter envelope
    this.accCap = 0 // the accent circuit's capacitor: repeated accents build up
    this.amp = 0
    this.peak = 0
    this.filter = new AcidLadder()
    this.dcX = 0
    this.dcY = 0

    this.port.onmessage = ({ data }) => this.message(data)
  }

  message(m) {
    if (this.io.message(m)) return
    switch (m.type) {
      case 'params':
        Object.assign(this.p, m.params)
        break
      case 'pattern':
        this.pattern = m.pattern
        break
      case 'select':
        if (this.running) this.pending = m.pattern
        else this.pattern = m.pattern
        break
      case 'routes':
        this.routes = m.routes.map((list) => list.map((id) => this.OUT[id]))
        this.patched = Uint8Array.from(m.patched)
        break
      case 'run':
        this.setRunning(m.on)
        break
      case 'reset':
        this.step = -1
        this.phase = this.running ? 1 : 0
        this.port.postMessage({ type: 'step', step: -1, t: currentTime })
        break
      case 'hit':
        this.noteOn(m.semis, !!m.accent, false)
        this.gateTimer = Math.round(sampleRate * 0.22)
        break
    }
  }

  setRunning(on) {
    if (on === this.running) return
    this.running = on
    if (on) {
      this.step = -1
      this.phase = 1 // the first step plays straight away
      this.slideHold = false
    } else {
      this.gate = false
      this.gateTimer = -1
      if (this.pending) {
        this.pattern = this.pending
        this.pending = null
      }
    }
    this.port.postMessage({ type: 'running', on })
  }

  // A new note: legato (glide, envelopes left alone) or a fresh one
  noteOn(semis, acc, legato) {
    this.target = semis
    this.acc = acc || (this.patched[this.IN.accentIn] && this.edges.accentIn.high)
    if (legato && this.gate) {
      this.gliding = true
      return
    }
    this.gliding = false
    this.pitch = semis
    this.gate = true
    this.meg = 1
    this.peak = 1
  }

  // Play one step of the pattern
  advance(t) {
    let i = this.step + 1
    if (i >= this.pattern.length) {
      i = 0
      if (this.pending) {
        this.pattern = this.pending
        this.pending = null
      }
    }
    this.step = i
    const P = this.pattern
    const g = P.gate[i]
    if (g === 1) this.noteOn(P.note[i] + 12 * P.oct[i], !!P.acc[i], this.slideHold)
    else if (g === 0) this.gate = false
    // A tie (2) leaves the note sounding, if one is

    // The gate closes half way through the step, unless this step slides or
    // the next is a tie
    const next = P.gate[(i + 1) % P.length]
    const held = g !== 0 && (P.slide[i] || next === 2)
    this.slideHold = g !== 0 && !!P.slide[i]
    this.gateTimer = g === 0 ? -1 : held ? -1 : Math.max(1, Math.round(this.stepLen * 0.5))
    this.clockPulse = Math.round(sampleRate * 0.005)
    this.port.postMessage({ type: 'step', step: i, t })
  }

  process(_inputs, outputs) {
    const out = outputs[0][0]
    const N = out.length
    const sr = sampleRate
    const { IN, OUT, x, o, p, s, edges } = this
    const t0 = currentTime

    for (const k of SMOOTHED) s[k] += (p[k] - s[k]) * 0.25
    const square = p.wave === 'square'
    const transpose = curve.transpose(p.transpose)
    const tune = curve.tune(s.tune)
    const kSlide = 1 - tauCoef(SLIDE_TAU)
    const kAtt = 1 - tauCoef(0.0015)
    const kRel = 1 - tauCoef(0.006)
    const kPeak = decayCoef(4)
    const kMegAcc = decayCoef(0.2)
    const cutoffOct = Math.log2(curve.cutoff(s.cutoff))
    // The accent circuit's capacitor charges faster with the resonance down
    const kCap = 1 - tauCoef(0.012 + s.res * 0.09)

    for (let n = 0; n < N; n++) {
      const t = t0 + n / sr

      // ---- Inputs: cables in this window, then from other windows
      for (let i = 0; i < x.length; i++) {
        const r = this.routes[i]
        let val = 0
        for (let j = 0; j < r.length; j++) val += o[r[j]]
        x[i] = val
      }
      this.io.addRemote(x, t)
      const pat = this.patched

      // ---- Sequencer
      if (pat[IN.accentIn]) edges.accentIn.edge(x[IN.accentIn])
      if (pat[IN.slideIn]) edges.slideIn.edge(x[IN.slideIn])
      if (pat[IN.runStop] && edges.runStop.edge(x[IN.runStop]) === 1) this.setRunning(!this.running)
      if (pat[IN.resetIn] && edges.resetIn.edge(x[IN.resetIn]) === 1) {
        this.step = -1
        this.phase = 1
      }
      if (pat[IN.clockIn]) {
        this.sinceClock++
        if (edges.clockIn.edge(x[IN.clockIn]) === 1) {
          if (this.sinceClock > 8) this.stepLen = this.sinceClock
          this.sinceClock = 0
          if (this.running) this.advance(t)
        }
      } else if (this.running) {
        const bpm = curve.bpm(s.tempo) * 2 ** clamp(x[IN.tempoCv], -4, 4)
        this.stepLen = (15 / bpm) * sr
        this.phase += 1 / this.stepLen
        if (this.phase >= 1) {
          this.phase -= Math.floor(this.phase)
          this.advance(t)
        }
      }
      if (this.gateTimer > 0 && --this.gateTimer === 0) {
        this.gate = false
        this.gateTimer = -1
      }

      // ---- Gate input: another synth playing this one
      if (pat[IN.gateIn]) {
        const e = edges.gateIn.edge(x[IN.gateIn])
        const sliding = pat[IN.slideIn] && edges.slideIn.high
        if (e === 1) {
          this.noteOn(0, false, sliding)
          this.gateTimer = -1
        } else if (e === -1) this.gate = false
      }
      const extSlide = pat[IN.slideIn] && edges.slideIn.high

      // ---- Pitch, with slide
      if (this.gliding || extSlide) {
        this.pitch += (this.target - this.pitch) * kSlide
        if (Math.abs(this.target - this.pitch) < 0.002) {
          this.pitch = this.target
          this.gliding = false
        }
      } else this.pitch = this.target
      const semis = this.pitch + transpose
      const oct = (semis + tune) / 12 + clamp(x[IN.pitchCv], -6, 6)
      const f = clamp(C2 * 2 ** oct, 5, sr * 0.45)

      // ---- VCO: saw, or a square made from it
      const dt = f / sr
      this.ph += dt
      if (this.ph >= 1) this.ph -= 1
      const ph = this.ph
      let vco
      if (square) {
        const ph2 = ph < 0.5 ? ph + 0.5 : ph - 0.5
        vco = (ph < 0.5 ? 0.9 : -0.9) + 0.9 * (blep(ph, dt) - blep(ph2, dt))
      } else vco = 2 * ph - 1 - blep(ph, dt)

      // ---- Envelopes. The filter envelope runs from each new note whether
      // or not the gate is held; accented notes use the shortest decay.
      const acc = this.acc
      const decay = curve.decay(clamp(s.decay + x[IN.decayCv] / 5, 0, 1))
      this.meg *= acc ? kMegAcc : decayCoef(decay)
      this.accCap += ((acc ? this.meg : 0) - this.accCap) * kCap
      this.peak *= kPeak
      this.amp += ((this.gate ? this.peak : 0) - this.amp) * (this.gate ? kAtt : kRel)

      // ---- Filter
      const envMod = curve.envMod(clamp(s.envMod + x[IN.envModCv] / 5, 0, 1))
      const fcOct = cutoffOct + envMod * this.meg * (acc ? 0.7 : 1) + s.accent * this.accCap * 2.8 + clamp(x[IN.cutoffCv], -8, 8)
      const k = curve.res(clamp(s.res + x[IN.resCv] / 5, 0, 1))
      const vcf = this.filter.process(vco * 0.85 + x[IN.extIn] / 5, 2 ** fcOct, k)

      // ---- VCA, accent, drive
      const gain = 0.6 + (acc ? 0.35 + s.accent * 0.45 : 0)
      const vca = vcf * this.amp * gain
      const g = curve.drive(s.drive)
      const y = Math.tanh(vca * g) / Math.tanh(g)

      // ---- Outputs, in volts
      o[OUT.vcaOut] = clamp(y * 5, -10, 10)
      o[OUT.vcfOut] = clamp(vcf * 5, -10, 10)
      o[OUT.vcoOut] = vco * 5
      o[OUT.pitchOut] = semis / 12
      o[OUT.gateOut] = this.gate ? 5 : 0
      o[OUT.accentOut] = this.gate && acc ? 5 : 0
      o[OUT.slideOut] = this.gliding ? 5 : 0
      o[OUT.envOut] = this.meg * 5
      o[OUT.clockOut] = this.clockPulse > 0 ? 5 : 0
      if (this.clockPulse > 0) this.clockPulse--

      const sp = Math.tanh(y * s.volume * 0.9) * 0.92
      this.dcY = sp - this.dcX + 0.9995 * this.dcY
      this.dcX = sp
      out[n] = this.dcY

      this.io.collect(o, t)
    }
    return true
  }
}

registerProcessor('tl303-voice', TL303Voice)
