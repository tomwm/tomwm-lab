import { createRack, store } from '../../dfal/src/rack.js'
import { buildControls } from '../../dfal/src/controls.js'
import { SECTIONS, DEFAULTS, DEFAULT_PATTERNS, EMPTY_PATTERN, PATTERN_NAMES, STEPS, NOTE_NAMES, BLACK, JACKS, validPattern, randomPattern } from './panel.js'
import workletUrl from './voice.worklet.js?worker&url'

const $ = (id) => document.getElementById(id)
const clone = (x) => JSON.parse(JSON.stringify(x))

let state
const rack = createRack({
  kind: 'tl303',
  title: 'TL-303',
  jacks: JACKS,
  workletUrl,
  processor: 'tl303-voice',
  options: () => ({ params: state.params, pattern: current() }),
  onVoice(m) {
    if (m.type === 'step') setTimeout(() => showStep(m.step), Math.max(0, rack.heardIn(m.t)))
    else if (m.type === 'running') showRunning(m.on)
  },
})
const { bus, post, say } = rack

const stateKey = () => `tl303.state.${bus.id}`
function loadState() {
  const saved = store.get(stateKey(), null)
  state = {
    params: { ...DEFAULTS, ...(saved?.params || {}) },
    patterns: DEFAULT_PATTERNS.map((d, i) => (validPattern(saved?.patterns?.[i]) ? saved.patterns[i] : clone(d))),
    sel: clamp(saved?.sel ?? 0, 0, PATTERN_NAMES.length - 1),
  }
}
function clamp(x, a, b) {
  return Math.min(b, Math.max(a, x | 0))
}
let saveTimer = null
function save() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => store.set(stateKey(), state), 200)
}
const current = () => state.patterns[state.sel]

// ---- Front panel ------------------------------------------------------------------

let panel = null
function setParam(id, v) {
  state.params[id] = v
  save()
  post({ type: 'params', params: { [id]: v } })
}

// ---- Step editor ------------------------------------------------------------------
// A piano roll of 13 keys (C to the C above) over 16 steps, then rows for the
// octave, gate (note, tie, rest), accent and slide.

const NOTE_ROWS = Array.from({ length: 13 }, (_, i) => 12 - i) // top C first
const keys = {} // note -> [cell]
const flags = {} // 'oct' | 'gate' | 'acc' | 'slide' -> [cell]
let painting = null // { row, value } while the pointer is down

function sendPattern() {
  save()
  post({ type: 'pattern', pattern: current() })
}

// The note a step sounds: its own, or for a tie, the note it holds
function sounding(p, i) {
  for (let j = i, n = 0; n < p.length; j = (j - 1 + p.length) % p.length, n++) {
    if (p.gate[j] === 1) return { note: p.note[j], oct: p.oct[j] }
    if (p.gate[j] === 0) return null
  }
  return null
}

async function audition(note, accent) {
  await rack.ensureAudio()
  post({ type: 'hit', semis: note, accent })
}

function setNote(i, note) {
  const p = current()
  p.note[i] = note
  p.gate[i] = 1
  showGrid()
  sendPattern()
  if (!running) audition(note + 12 * p.oct[i], !!p.acc[i])
}

function cell(label, col, extra = '') {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = `cell${Math.floor(col / 4) % 2 ? ' alt' : ''}${extra}`
  b.dataset.col = String(col)
  b.setAttribute('aria-label', `${label}, step ${col + 1}`)
  return b
}

function buildGrid() {
  const root = $('grid')
  root.append(Object.assign(document.createElement('span'), { className: 'corner' }))
  for (let i = 0; i < STEPS; i++) {
    const n = document.createElement('span')
    n.className = `num${i % 4 === 0 ? ' beat' : ''}`
    n.textContent = String(i + 1)
    n.dataset.col = String(i)
    root.append(n)
  }

  for (const note of NOTE_ROWS) {
    const label = document.createElement('button')
    label.type = 'button'
    label.className = `row-label key${BLACK.has(note) ? ' black' : ''}`
    label.innerHTML = `<b>${NOTE_NAMES[note]}${note === 12 ? '′' : ''}</b>`
    label.title = `Play ${NOTE_NAMES[note]} (Shift for an accent)`
    label.addEventListener('pointerdown', (e) => audition(note, e.shiftKey))
    root.append(label)
    keys[note] = []
    for (let i = 0; i < STEPS; i++) {
      const b = cell(NOTE_NAMES[note], i, ` note${BLACK.has(note) ? ' black' : ''}`)
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        const p = current()
        // Clicking a step's own note makes it a rest; anything else sets it
        if (p.gate[i] === 1 && p.note[i] === note) {
          p.gate[i] = 0
          showGrid()
          sendPattern()
          painting = null
        } else {
          setNote(i, note)
          painting = { row: 'note', value: note }
        }
      })
      b.addEventListener('pointerenter', () => {
        if (painting?.row === 'note' && !(current().gate[i] === 1 && current().note[i] === note)) setNote(i, note)
      })
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          b.dispatchEvent(new PointerEvent('pointerdown'))
          painting = null
        }
      })
      root.append(b)
      keys[note].push(b)
    }
  }

  const FLAG_ROWS = [
    { key: 'oct', short: 'OCT', name: 'Octave', title: 'Click to move a step up an octave, again for down, again for neither' },
    { key: 'gate', short: 'GATE', name: 'Gate', title: 'Note, tie (hold the note before) or rest' },
    { key: 'acc', short: 'ACC', name: 'Accent', title: 'Louder, with a sharper filter sweep' },
    { key: 'slide', short: 'SLD', name: 'Slide', title: 'Glide into the next note without restarting the envelopes' },
  ]
  for (const r of FLAG_ROWS) {
    const label = document.createElement('span')
    label.className = `row-label flag ${r.key}`
    label.innerHTML = `<b class="long">${r.name}</b><b class="short">${r.short}</b>`
    label.title = r.title
    root.append(label)
    flags[r.key] = []
    for (let i = 0; i < STEPS; i++) {
      const b = cell(r.name, i, ` flag ${r.key}`)
      b.title = r.title
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        const value = nextFlag(r.key, i)
        painting = { row: r.key, value }
        setFlag(r.key, i, value)
      })
      b.addEventListener('pointerenter', () => {
        if (painting?.row === r.key) setFlag(r.key, i, painting.value)
      })
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          setFlag(r.key, i, nextFlag(r.key, i))
        }
      })
      root.append(b)
      flags[r.key].push(b)
    }
  }

  window.addEventListener('pointerup', () => (painting = null))
  window.addEventListener('pointercancel', () => (painting = null))

  const len = $('length')
  for (let n = 1; n <= STEPS; n++) len.add(new Option(String(n), String(n)))
  len.addEventListener('change', () => {
    current().length = Number(len.value)
    showGrid()
    sendPattern()
  })
}

function nextFlag(key, i) {
  const p = current()
  if (key === 'oct') return p.oct[i] === 0 ? 1 : p.oct[i] === 1 ? -1 : 0
  if (key === 'gate') return (p.gate[i] + 1) % 3 // note → tie → rest
  return p[key][i] ? 0 : 1
}

function setFlag(key, i, value) {
  const p = current()
  if (p[key][i] === value) return
  p[key][i] = value
  showGrid()
  sendPattern()
}

const GATE_TEXT = ['·', '●', '—']
const OCT_TEXT = { '-1': '↓', 0: '', 1: '↑' }
function showGrid() {
  const p = current()
  for (let i = 0; i < STEPS; i++) {
    const off = i >= p.length
    const s = sounding(p, i)
    for (const note of NOTE_ROWS) {
      const b = keys[note][i]
      const own = p.gate[i] === 1 && p.note[i] === note
      const tied = p.gate[i] === 2 && s?.note === note
      b.setAttribute('aria-pressed', String(own))
      b.classList.toggle('tied', tied)
      b.classList.toggle('rest', p.gate[i] === 0)
      b.classList.toggle('off', off)
      b.textContent = own || tied ? OCT_TEXT[s.oct] : ''
    }
    const flag = (key, on, text) => {
      const b = flags[key][i]
      b.setAttribute('aria-pressed', String(on))
      b.classList.toggle('off', off)
      if (text != null) b.textContent = text
    }
    flag('oct', p.oct[i] !== 0, OCT_TEXT[p.oct[i]])
    flag('gate', p.gate[i] !== 0, GATE_TEXT[p.gate[i]])
    flags.gate[i].classList.toggle('tie', p.gate[i] === 2)
    flag('acc', !!p.acc[i])
    flag('slide', !!p.slide[i])
  }
  $('length').value = String(p.length)
  $('pattern-name').textContent = PATTERN_NAMES[state.sel]
  document.querySelectorAll('#patterns button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.sel)))
}

function showStep(step) {
  document.querySelectorAll('.grid .current').forEach((el) => el.classList.remove('current'))
  if (step < 0) return
  document.querySelectorAll(`.grid [data-col="${step}"]`).forEach((el) => el.classList.add('current'))
}

function buildPatterns() {
  const root = $('patterns')
  PATTERN_NAMES.forEach((name, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = name
    b.title = `Pattern ${name}`
    b.addEventListener('click', () => selectPattern(i))
    root.append(b)
  })
}

function selectPattern(i) {
  state.sel = i
  save()
  showGrid()
  post({ type: 'select', pattern: current() })
  if (running) say(`Pattern ${PATTERN_NAMES[i]} plays from the next bar`)
}

function replace(p, message) {
  state.patterns[state.sel] = p
  showGrid()
  sendPattern()
  if (message) say(message)
}
$('clear').addEventListener('click', () => replace(EMPTY_PATTERN()))
$('default-pattern').addEventListener('click', () => replace(clone(DEFAULT_PATTERNS[state.sel])))
$('random').addEventListener('click', () => replace(randomPattern(), `A new pattern ${PATTERN_NAMES[state.sel]}`))
$('copy-next').addEventListener('click', () => {
  const to = (state.sel + 1) % PATTERN_NAMES.length
  state.patterns[to] = clone(current())
  save()
  say(`Copied pattern ${PATTERN_NAMES[state.sel]} to ${PATTERN_NAMES[to]}`)
})
// Rotate every row of the pattern one step left or right
function shift(by) {
  const p = clone(current())
  const len = p.length
  for (const k of ['note', 'oct', 'acc', 'slide', 'gate']) {
    const a = p[k].slice(0, len)
    p[k] = [...a.map((_, i) => a[(i - by + len) % len]), ...p[k].slice(len)]
  }
  replace(p)
}
$('shift-left').addEventListener('click', () => shift(-1))
$('shift-right').addEventListener('click', () => shift(1))

// ---- Transport --------------------------------------------------------------------

let running = false
function showRunning(on) {
  running = on
  $('run').setAttribute('aria-pressed', String(on))
  $('run').textContent = on ? 'Stop' : 'Start'
  if (!on) showStep(-1)
}
async function setRunning(on) {
  await rack.ensureAudio()
  post({ type: 'run', on })
}
$('run').addEventListener('click', () => setRunning(!running))
$('reset').addEventListener('click', async () => {
  await rack.ensureAudio()
  post({ type: 'reset' })
})
$('default').addEventListener('click', () => {
  state.params = { ...DEFAULTS }
  panel.show()
  save()
  post({ type: 'params', params: state.params })
  say('Back to the default sound')
})

const typing = (e) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey
document.addEventListener('keydown', (e) => {
  if (typing(e) || e.repeat) return
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') {
    e.preventDefault()
    setRunning(!running)
  }
})

const popup = (path, w, h) => window.open(new URL(path, location.href), '_blank', `popup=yes,width=${w},height=${h}`)
$('new-window').addEventListener('click', () => popup(location.pathname, 1280, 960))
$('open-909').addEventListener('click', () => popup('../tl909/', 1280, 960))
$('open-brother').addEventListener('click', () => popup('../brother32/', 1240, 940))
$('open-dfal').addEventListener('click', () => popup('../dfal/', 1200, 900))

// ---- Start -----------------------------------------------------------------------

async function init() {
  await rack.start(() => {
    loadState()
    panel = buildControls($('sections'), SECTIONS, () => state.params, setParam)
    buildPatterns()
    buildGrid()
    showGrid()
  })
  say('Press Start (or Space) to play pattern A.')
}
init()
