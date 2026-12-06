import { createRack, store } from '../../dfal/src/rack.js'
import { buildControls } from '../../dfal/src/controls.js'
import { SECTIONS, DEFAULTS, DEFAULT_PATTERNS, EMPTY_PATTERN, PATTERN_NAMES, STEPS, VOICES, ROWS, JACKS } from './panel.js'
import workletUrl from './voice.worklet.js?worker&url'

const $ = (id) => document.getElementById(id)
const clone = (x) => JSON.parse(JSON.stringify(x))

let state
const rack = createRack({
  kind: 'tl909',
  title: 'TL-909',
  jacks: JACKS,
  workletUrl,
  processor: 'tl909-voice',
  options: () => ({ params: state.params, pattern: current() }),
  onVoice(m) {
    if (m.type === 'step') setTimeout(() => showStep(m.step), Math.max(0, rack.heardIn(m.t)))
    else if (m.type === 'running') showRunning(m.on)
  },
})
const { bus, post, say } = rack

const stateKey = () => `tl909.state.${bus.id}`
const validPattern = (p) => p && p.rows && ROWS.every((r) => p.rows[r]?.length === STEPS)
function loadState() {
  const saved = store.get(stateKey(), null)
  state = {
    params: { ...DEFAULTS, ...(saved?.params || {}) },
    patterns: DEFAULT_PATTERNS.map((d, i) => (validPattern(saved?.patterns?.[i]) ? saved.patterns[i] : clone(d))),
    sel: saved?.sel ?? 0,
  }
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

// ---- Step grid ----------------------------------------------------------------------

const cells = {} // row -> [button]
let painting = null // the value being painted while the pointer is down

function sendPattern() {
  save()
  post({ type: 'pattern', pattern: current() })
}

function buildGrid() {
  const root = $('grid')
  const rows = [...VOICES, { key: 'ac', name: 'Total accent', short: 'AC' }]
  // Step numbers
  root.append(Object.assign(document.createElement('span'), { className: 'corner' }))
  for (let i = 0; i < STEPS; i++) {
    const n = document.createElement('span')
    n.className = `num${i % 4 === 0 ? ' beat' : ''}`
    n.textContent = String(i + 1)
    n.dataset.col = String(i)
    root.append(n)
  }
  for (const r of rows) {
    const label = document.createElement('button')
    label.type = 'button'
    label.className = `row-label${r.key === 'ac' ? ' ac' : ''}`
    label.innerHTML = `<b>${r.short}</b><span>${r.name}</span>`
    label.title = r.key === 'ac' ? 'Accent: louder hits on these steps' : `Play the ${r.name.toLowerCase()}`
    if (r.key !== 'ac') {
      label.addEventListener('pointerdown', async (e) => {
        await rack.ensureAudio()
        post({ type: 'hit', key: r.key, accent: e.shiftKey })
      })
    }
    root.append(label)
    cells[r.key] = []
    for (let i = 0; i < STEPS; i++) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `cell${r.key === 'ac' ? ' ac' : ''}${Math.floor(i / 4) % 2 ? ' alt' : ''}`
      b.dataset.col = String(i)
      b.setAttribute('aria-label', `${r.name}, step ${i + 1}`)
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        painting = current().rows[r.key][i] ? 0 : 1
        setCell(r.key, i, painting)
      })
      b.addEventListener('pointerenter', () => {
        if (painting != null) setCell(r.key, i, painting)
      })
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          setCell(r.key, i, current().rows[r.key][i] ? 0 : 1)
        }
      })
      root.append(b)
      cells[r.key].push(b)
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

function setCell(row, i, value) {
  if (current().rows[row][i] === value) return
  current().rows[row][i] = value
  cells[row][i].setAttribute('aria-pressed', String(!!value))
  sendPattern()
}

function showGrid() {
  const p = current()
  for (const r of ROWS) {
    cells[r].forEach((b, i) => {
      b.setAttribute('aria-pressed', String(!!p.rows[r][i]))
      b.classList.toggle('off', i >= p.length)
    })
  }
  $('length').value = String(p.length)
  $('pattern-name').textContent = PATTERN_NAMES[state.sel]
  document.querySelectorAll('#patterns button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.sel)))
}

let lit = -1
function showStep(step) {
  document.querySelectorAll('.grid .current').forEach((el) => el.classList.remove('current'))
  lit = step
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

$('clear').addEventListener('click', () => {
  state.patterns[state.sel] = EMPTY_PATTERN()
  showGrid()
  sendPattern()
})
$('default-pattern').addEventListener('click', () => {
  state.patterns[state.sel] = clone(DEFAULT_PATTERNS[state.sel])
  showGrid()
  sendPattern()
})
$('copy-next').addEventListener('click', () => {
  const to = (state.sel + 1) % PATTERN_NAMES.length
  state.patterns[to] = clone(current())
  save()
  say(`Copied pattern ${PATTERN_NAMES[state.sel]} to ${PATTERN_NAMES[to]}`)
})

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
$('open-dfal').addEventListener('click', () => popup('../dfal/', 1200, 900))
$('open-brother').addEventListener('click', () => popup('../brother32/', 1240, 940))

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
