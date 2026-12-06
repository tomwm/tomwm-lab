// TL-909's eleven voices and its 16-step sequencer, sample by sample, on the
// audio thread. Everything is synthesised (the original's hats and cymbals were
// samples; here they come from banks of detuned square waves and noise).
// Every patch-bay jack is a signal here, in volts.
//
// Messages in: params, pattern (an edit, used at once), select (a new pattern,
// used from the next bar while running), run, reset, hit (audition a voice),
// routes, outs, and the patch bus's own (see bus-worklet.js).
// Messages out: step, running, sig.

import { BusIO } from '../../dfal/src/bus-worklet.js'

const curve = {
  bpm: (x) => 40 + x * 200,
  shuffle: (x) => Math.round(x * 6),
  tune: (x) => 2 ** ((x - 0.5) * 2),
  bdDecay: (x) => 0.08 + x * x * 1.4,
  tomDecay: (x) => 0.08 + x * x * 0.9,
  chDecay: (x) => 0.02 + x * x * 0.18,
  ohDecay: (x) => 0.12 + x * x * 1.3,
}
const VOICES = ['bd', 'sd', 'lt', 'mt', 'ht', 'rs', 'cp', 'ch', 'oh', 'cr', 'rd']
const TRIG_OUT = { bd: 'bdTrigOut', sd: 'sdTrigOut', lt: 'tomTrigOut', mt: 'tomTrigOut', ht: 'tomTrigOut', rs: 'rsTrigOut', cp: 'cpTrigOut', ch: 'chTrigOut', oh: 'ohTrigOut', cr: 'cyTrigOut', rd: 'cyTrigOut' }
const TOM_HZ = { lt: 95, mt: 135, ht: 190 }
const HAT_HZ = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0]
const RIDE_HZ = [256.0, 330.4, 412.7, 590.5, 678.2, 891.3]

const TAU = Math.PI * 2
const LN1000 = Math.log(1000)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
const decayCoef = (seconds) => Math.exp(-LN1000 / (Math.max(0.005, seconds) * sampleRate)) // −60 dB over `seconds`
const tauCoef = (seconds) => Math.exp(-1 / (seconds * sampleRate))

// Two-pole state-variable filter (Simper's trapezoidal form)
class SVF {
  constructor(fc, q) {
    this.ic1 = 0
    this.ic2 = 0
    this.set(fc, q)
  }
  set(fc, q) {
    const g = Math.tan((Math.PI * clamp(fc, 10, sampleRate * 0.45)) / sampleRate)
    this.k = 1 / q
    this.a1 = 1 / (1 + g * (g + this.k))
    this.a2 = g * this.a1
    this.a3 = g * this.a2
  }
  tick(v0) {
    const v3 = v0 - this.ic2
    const v1 = this.a1 * this.ic1 + this.a2 * v3
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3
    this.ic1 = 2 * v1 - this.ic1
    this.ic2 = 2 * v2 - this.ic2
    this.lp = v2
    this.bp = v1
    this.hp = v0 - this.k * v1 - v2
    return v2
  }
}

// Six square waves at inharmonic ratios: the metallic source for hats and cymbals
class Metal {
  constructor(freqs) {
    this.freqs = freqs
    this.ph = new Float64Array(freqs.length).map(() => Math.random())
  }
  tick(scale) {
    let v = 0
    const sr = sampleRate
    for (let i = 0; i < 6; i++) {
      let p = this.ph[i] + (this.freqs[i] * scale) / sr
      p -= p | 0
      this.ph[i] = p
      v += p < 0.5 ? 1 : -1
    }
    return v / 6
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

const SMOOTHED = ['tempo', 'accent', 'volume', 'bdTune', 'bdLevel', 'bdAttack', 'bdDecay', 'sdTune', 'sdTone', 'sdSnappy', 'sdLevel',
  'ltTune', 'ltDecay', 'ltLevel', 'mtTune', 'mtDecay', 'mtLevel', 'htTune', 'htDecay', 'htLevel', 'rsLevel', 'cpLevel',
  'hhLevel', 'chDecay', 'ohDecay', 'crLevel', 'crTune', 'rdLevel', 'rdTune']

class TL909Voice extends AudioWorkletProcessor {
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
    this.outPatched = new Uint8Array(outs.length)
    this.trigEdges = VOICES.map(() => new Edge())
    this.edges = { accentIn: new Edge(), clockIn: new Edge(), runStop: new Edge(), resetIn: new Edge() }

    // Sequencer
    this.running = false
    this.step = -1
    this.pp = 0 // phase through a pair of 16ths (shuffle delays the second)
    this.half = 0
    this.stepLen = 0.125 * sampleRate // samples, for the accent gate
    this.sinceClock = 0
    this.clockPulse = 0
    this.accentHold = 0
    this.trigCount = new Float64Array(outs.length)
    this.trigVolts = new Float64Array(outs.length)

    // Voices: each has a level envelope `e` and its own extras
    this.v = {
      bd: { e: 0, pe: 0, ce: 0, ph: 0, vel: 0, lp: new SVF(1800, 0.7) },
      sd: { e: 0, ne: 0, ph1: 0, ph2: 0, pe: 0, vel: 0, hp: new SVF(1200, 0.7), lp: new SVF(7000, 0.7) },
      lt: { e: 0, pe: 0, ne: 0, ph: 0, vel: 0 },
      mt: { e: 0, pe: 0, ne: 0, ph: 0, vel: 0 },
      ht: { e: 0, pe: 0, ne: 0, ph: 0, vel: 0 },
      rs: { e: 0, ph1: 0, ph2: 0, vel: 0, hp: new SVF(2500, 0.7) },
      cp: { t: 1e9, vel: 0, bp: new SVF(1150, 2.2) },
      ch: { e: 0, vel: 0 },
      oh: { e: 0, vel: 0, choke: false },
      cr: { e: 0, vel: 0 },
      rd: { e: 0, vel: 0 },
    }
    this.hatMetal = new Metal(HAT_HZ)
    this.crMetal = new Metal(HAT_HZ.map((f) => f * 1.32))
    this.rdMetal = new Metal(RIDE_HZ.map((f) => f * 1.5))
    this.hatHp = new SVF(7200, 0.9)
    this.hatBp = new SVF(10000, 0.8)
    this.crHp = new SVF(4800, 0.8)
    this.rdHp = new SVF(3600, 1.1)
    this.tomLp = new SVF(900, 0.7)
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
      case 'outs':
        this.outPatched = Uint8Array.from(m.patched)
        break
      case 'run':
        this.setRunning(m.on)
        break
      case 'reset':
        this.step = -1
        this.pp = this.running ? 1 : 0
        this.half = 0
        this.port.postMessage({ type: 'step', step: -1, t: currentTime })
        break
      case 'hit':
        this.hit(m.key, !!m.accent)
        break
    }
  }

  setRunning(on) {
    if (on === this.running) return
    this.running = on
    if (on) {
      this.step = -1
      this.pp = 1 // the first step plays straight away
      this.half = 0
    } else if (this.pending) {
      this.pattern = this.pending
      this.pending = null
    }
    this.port.postMessage({ type: 'running', on })
  }

  // Play one step of the pattern
  advance(t) {
    let next = this.step + 1
    if (next >= this.pattern.length) {
      next = 0
      if (this.pending) {
        this.pattern = this.pending
        this.pending = null
      }
    }
    this.step = next
    const rows = this.pattern.rows
    const acc = !!rows.ac[next] || (this.patched[this.IN.accentIn] && this.edges.accentIn.high)
    for (const key of VOICES) if (rows[key][next]) this.hit(key, acc)
    if (rows.ac[next]) this.accentHold = Math.round(this.stepLen * 0.5)
    this.clockPulse = Math.round(sampleRate * 0.005)
    this.port.postMessage({ type: 'step', step: next, t })
  }

  hit(key, acc) {
    const s = this.s
    const v = this.v[key]
    if (!v) return
    // The Accent knob sets how much louder accented hits are than the rest
    v.vel = acc ? 1 : 1 - s.accent * 0.45
    const out = this.OUT[TRIG_OUT[key]]
    this.trigCount[out] = Math.round(sampleRate * 0.005)
    this.trigVolts[out] = acc ? 10 : 5
    switch (key) {
      case 'bd':
        v.e = 1
        v.pe = 1
        v.ce = 1
        v.ph = 0.25 // starts at the top of the wave for a harder knock
        break
      case 'sd':
        v.e = 1
        v.ne = 1
        v.pe = 1
        v.lp.set(2500 + s.sdTone * 9500, 0.7)
        break
      case 'lt':
      case 'mt':
      case 'ht':
        v.e = 1
        v.pe = 1
        v.ne = 1
        break
      case 'rs':
        v.e = 1
        v.ph1 = 0
        v.ph2 = 0
        break
      case 'cp':
        v.t = 0
        break
      case 'ch':
        v.e = 1
        this.v.oh.choke = true // a closed hat cuts off an open one
        break
      case 'oh':
        v.e = 1
        v.choke = false
        break
      case 'cr':
      case 'rd':
        v.e = 1
        break
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0][0]
    const N = out.length
    const sr = sampleRate
    const { IN, OUT, x, o, p, s, edges, v } = this
    const t0 = currentTime

    // Per-block coefficients
    for (const k of SMOOTHED) s[k] += (p[k] - s[k]) * 0.25
    const xHatDecay = clamp(x[IN.hatDecayCv] / 5, -1, 1)
    const kBd = decayCoef(curve.bdDecay(clamp(s.bdDecay + x[IN.bdDecayCv] / 5, 0, 1)))
    const kSd = decayCoef(0.16)
    const kSn = decayCoef(0.12 + s.sdSnappy * 0.18)
    const kTom = { lt: decayCoef(curve.tomDecay(s.ltDecay)), mt: decayCoef(curve.tomDecay(s.mtDecay)), ht: decayCoef(curve.tomDecay(s.htDecay)) }
    const kCh = decayCoef(curve.chDecay(clamp(s.chDecay + xHatDecay, 0, 1)))
    const kOh = v.oh.choke ? tauCoef(0.006) : decayCoef(curve.ohDecay(clamp(s.ohDecay + xHatDecay, 0, 1)))
    const kCr = decayCoef(1.8)
    const kRd = decayCoef(1.3)
    const kRs = decayCoef(0.045)
    const kBdP = tauCoef(0.016)
    const kBdC = tauCoef(0.0018)
    const kTomP = tauCoef(0.05)
    const kTomN = tauCoef(0.012)
    const kSdP = tauCoef(0.012)
    const crScale = curve.tune(s.crTune)
    const rdScale = curve.tune(s.rdTune)
    const cpDecay = 1 / (0.0035 * sr)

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
      const accHigh = pat[IN.accentIn] && edges.accentIn.high
      if (pat[IN.runStop] && edges.runStop.edge(x[IN.runStop]) === 1) this.setRunning(!this.running)
      if (pat[IN.resetIn] && edges.resetIn.edge(x[IN.resetIn]) === 1) {
        this.step = -1
        this.pp = 1
        this.half = 0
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
        const swing = (curve.shuffle(p.shuffle) / 6) * 0.17 // of a pair of steps: up to a near-triplet feel
        this.pp += 1 / (2 * this.stepLen)
        if (this.pp >= 1) {
          this.pp -= Math.floor(this.pp)
          this.half = 0
          this.advance(t)
        } else if (this.half === 0 && this.pp >= 0.5 + swing) {
          this.half = 1
          this.advance(t)
        }
      }

      // ---- Trigger inputs play voices too
      for (let i = 0; i < VOICES.length; i++) {
        const j = IN[`${VOICES[i]}Trig`]
        if (pat[j] && this.trigEdges[i].edge(x[j]) === 1) this.hit(VOICES[i], accHigh)
      }

      const noise = Math.random() * 2 - 1

      // ---- Bass drum: a sine swept down from about four times its pitch, with a click
      const bd = v.bd
      let bdSig = 0
      if (bd.e > 1e-5) {
        const f = 48 * curve.tune(s.bdTune) * 2 ** clamp(x[IN.bdPitch], -4, 4) * (1 + 3.2 * bd.pe * bd.pe + 0.6 * bd.pe)
        bd.ph += f / sr
        bd.ph -= Math.floor(bd.ph)
        const body = Math.sin(TAU * bd.ph) * bd.e
        const click = bd.lp.tick(noise) * 2.2 * bd.ce * s.bdAttack + bd.ce * s.bdAttack * 0.9
        bdSig = Math.tanh((body * 1.5 + click) * 1.1) * bd.vel * s.bdLevel * 1.3
        bd.e *= kBd
        bd.pe *= kBdP
        bd.ce *= kBdC
      }

      // ---- Snare: two detuned sines and filtered noise ("snappy")
      const sd = v.sd
      let sdSig = 0
      if (sd.e > 1e-5 || sd.ne > 1e-5) {
        const tune = curve.tune(s.sdTune) * 2 ** clamp(x[IN.sdPitch], -4, 4) * (1 + 0.25 * sd.pe)
        sd.ph1 += (180 * tune) / sr
        sd.ph2 += (330 * tune) / sr
        sd.ph1 -= Math.floor(sd.ph1)
        sd.ph2 -= Math.floor(sd.ph2)
        const body = (Math.sin(TAU * sd.ph1) * 0.65 + Math.sin(TAU * sd.ph2) * 0.35) * sd.e * (1.1 - s.sdTone * 0.5)
        sd.hp.tick(noise)
        const nz = sd.lp.tick(sd.hp.hp) * sd.ne * s.sdSnappy * 1.6
        sdSig = Math.tanh(body + nz) * sd.vel * s.sdLevel
        sd.e *= kSd
        sd.ne *= kSn
        sd.pe *= kSdP
      }

      // ---- Toms: sines bending down a little, with a breath of noise
      let tomSig = 0
      const tomCv = 2 ** clamp(x[IN.tomPitch], -4, 4)
      const tomNoise = this.tomLp.tick(noise)
      for (const key of ['lt', 'mt', 'ht']) {
        const tm = v[key]
        if (tm.e < 1e-5) continue
        const f = TOM_HZ[key] * curve.tune(s[`${key}Tune`]) * tomCv * (1 + 0.45 * tm.pe)
        tm.ph += f / sr
        tm.ph -= Math.floor(tm.ph)
        tomSig += (Math.sin(TAU * tm.ph) * tm.e + tomNoise * 0.35 * tm.ne) * tm.vel * s[`${key}Level`]
        tm.e *= kTom[key]
        tm.pe *= kTomP
        tm.ne *= kTomN
      }

      // ---- Rim shot: two short resonances and a tick
      const rs = v.rs
      let rcSig = 0
      if (rs.e > 1e-5) {
        rs.ph1 += 480 / sr
        rs.ph2 += 1660 / sr
        rs.ph1 -= Math.floor(rs.ph1)
        rs.ph2 -= Math.floor(rs.ph2)
        const tick = rs.hp.tick(noise) * (rs.e > 0.6 ? 1 : 0)
        rcSig += Math.tanh((Math.sin(TAU * rs.ph1) * 0.6 + Math.sin(TAU * rs.ph2) * 0.8 + tick * 0.5) * rs.e * 1.8) * rs.vel * s.rsLevel * 0.8
        rs.e *= kRs
      }

      // ---- Hand clap: band-passed noise, four quick bursts then a short tail
      const cp = v.cp
      if (cp.t < 0.35 * sr) {
        const tt = cp.t / sr
        let env
        if (tt < 0.033) {
          const since = tt - Math.floor(tt / 0.011) * 0.011
          env = Math.exp(-since * sr * cpDecay)
        } else env = 0.75 * Math.exp(-(tt - 0.033) / 0.07)
        rcSig += cp.bp.tick(noise) * env * 2.4 * cp.vel * s.cpLevel
        cp.t++
      }

      // ---- Hi-hats: the metal bank plus noise, high-passed
      const ch = v.ch
      const oh = v.oh
      let hhSig = 0
      if (ch.e > 1e-5 || oh.e > 1e-5) {
        const metal = this.hatMetal.tick(1) * 0.7 + noise * 0.3
        this.hatHp.tick(metal)
        const bright = this.hatBp.tick(this.hatHp.hp) * 0.4 + this.hatHp.hp
        hhSig = bright * (ch.e * ch.vel * 1.1 + oh.e * oh.vel) * s.hhLevel * 1.4
        ch.e *= kCh
        oh.e *= kOh
        if (oh.e < 1e-4) oh.choke = false
      }

      // ---- Cymbals: their own metal banks, longer and wider
      const cr = v.cr
      const rd = v.rd
      let cySig = 0
      if (cr.e > 1e-5) {
        this.crHp.tick(this.crMetal.tick(crScale) * 0.6 + noise * 0.45)
        cySig += this.crHp.hp * cr.e * cr.vel * s.crLevel * 1.5
        cr.e *= kCr
      }
      if (rd.e > 1e-5) {
        this.rdHp.tick(this.rdMetal.tick(rdScale) * 0.85 + noise * 0.12)
        cySig += this.rdHp.hp * rd.e * rd.vel * s.rdLevel * 1.4
        rd.e *= kRd
      }

      // ---- Outputs, in volts. A patched individual output leaves the mix.
      const op = this.outPatched
      const mix = (op[OUT.bdOut] ? 0 : bdSig) + (op[OUT.sdOut] ? 0 : sdSig) + (op[OUT.tomOut] ? 0 : tomSig) +
        (op[OUT.rcOut] ? 0 : rcSig) + (op[OUT.hhOut] ? 0 : hhSig) + (op[OUT.cyOut] ? 0 : cySig)
      o[OUT.mixOut] = clamp(mix * 5, -10, 10)
      o[OUT.bdOut] = bdSig * 5
      o[OUT.sdOut] = sdSig * 5
      o[OUT.tomOut] = clamp(tomSig * 5, -10, 10)
      o[OUT.rcOut] = clamp(rcSig * 5, -10, 10)
      o[OUT.hhOut] = clamp(hhSig * 5, -10, 10)
      o[OUT.cyOut] = clamp(cySig * 5, -10, 10)
      for (const id of ['bdTrigOut', 'sdTrigOut', 'tomTrigOut', 'rsTrigOut', 'cpTrigOut', 'chTrigOut', 'ohTrigOut', 'cyTrigOut']) {
        const k = OUT[id]
        o[k] = this.trigCount[k] > 0 ? this.trigVolts[k] : 0
        if (this.trigCount[k] > 0) this.trigCount[k]--
      }
      o[OUT.accentOut] = this.accentHold > 0 ? 5 : 0
      o[OUT.clockOut] = this.clockPulse > 0 ? 5 : 0
      o[OUT.bdEnvOut] = bd.e * 5
      o[OUT.stepOut] = this.step < 0 ? 0 : this.step / 4
      if (this.accentHold > 0) this.accentHold--
      if (this.clockPulse > 0) this.clockPulse--

      const sp = Math.tanh(mix * s.volume * 0.9) * 0.92
      this.dcY = sp - this.dcX + 0.9995 * this.dcY
      this.dcX = sp
      out[n] = this.dcY

      this.io.collect(o, t)
    }
    return true
  }
}

registerProcessor('tl909-voice', TL909Voice)
