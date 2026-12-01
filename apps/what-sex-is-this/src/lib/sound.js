// Optional, subtle feedback. If a file named after the cue (e.g. correct.mp3)
// is in assets/audio it is played; otherwise a quiet synthesised tone is used.
import { audioUrl } from './content.js'

let ctx = null
let enabled = true
const files = {}

export function setSound(on) {
  enabled = on
}

// Browsers only allow audio after a tap, so unlock on the first one.
export function unlockAudio() {
  if (ctx) return
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  ctx = new AC()
  if (ctx.state === 'suspended') ctx.resume()
}

function tone(freq, start, dur, { type = 'sine', gain = 0.12, to = null } = {}) {
  const t = ctx.currentTime + start
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(g).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + dur + 0.05)
}

const SYNTH = {
  warning: () => { tone(880, 0, 0.12); tone(880, 0.18, 0.12) },
  timeup: () => { tone(392, 0, 0.35, { type: 'triangle', gain: 0.16 }); tone(262, 0.3, 0.6, { type: 'triangle', gain: 0.16 }) },
  correct: () => { tone(523, 0, 0.18); tone(659, 0.1, 0.18); tone(784, 0.2, 0.4) },
  wrong: () => tone(196, 0, 0.22, { type: 'triangle', gain: 0.1, to: 160 }),
  go: () => tone(660, 0, 0.15),
}

const HAPTIC = {
  warning: [60, 80, 60],
  timeup: [250],
  correct: [30, 40, 30, 40, 80],
  wrong: [120],
  go: [40],
}

export function cue(name) {
  if (navigator.vibrate && HAPTIC[name] && navigator.userActivation?.hasBeenActive !== false) {
    try { navigator.vibrate(HAPTIC[name]) } catch { /* not allowed */ }
  }
  if (!enabled) return
  const url = audioUrl(name)
  if (url) {
    const a = (files[name] ||= new Audio(url))
    a.currentTime = 0
    a.play().catch(() => {})
    return
  }
  if (!ctx) unlockAudio()
  if (ctx && SYNTH[name]) SYNTH[name]()
}

// Keep the screen awake during a performance, where supported.
let lock = null
export async function keepAwake(on) {
  try {
    if (on && !lock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen')
      lock.addEventListener('release', () => { lock = null })
    } else if (!on && lock) {
      await lock.release()
      lock = null
    }
  } catch {
    lock = null
  }
}
