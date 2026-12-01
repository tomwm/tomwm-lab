// Everything lives in localStorage on the one shared phone. No accounts.
const KEY = 'wsit.'

function read(name, fallback) {
  try {
    const v = localStorage.getItem(KEY + name)
    return v == null ? fallback : JSON.parse(v)
  } catch {
    return fallback
  }
}

function write(name, value) {
  try {
    if (value == null) localStorage.removeItem(KEY + name)
    else localStorage.setItem(KEY + name, JSON.stringify(value))
  } catch {
    /* private mode or full: the game still works, it just won't remember */
  }
}

// Bump when specimen ids are reassigned (2026-11-30: ChatGPT's collection
// replaced the provisional one), so old discoveries, playtest numbers and a
// half-played game don't point at the wrong organisms. Settings survive.
const CONTENT_EPOCH = '2'
try {
  if (localStorage.getItem(KEY + 'epoch') !== CONTENT_EPOCH) {
    for (const k of ['game', 'discovered', 'lastGame', 'stats', 'notes']) localStorage.removeItem(KEY + k)
    localStorage.setItem(KEY + 'epoch', CONTENT_EPOCH)
  }
} catch { /* storage unavailable */ }

export const DEFAULT_SETTINGS = {
  teams: ['The Birds', 'The Bees'],
  players: 6,
  length: 'quickie',
  seconds: 60,
  steals: true,
  sound: true,
}

export const store = {
  settings: () => ({ ...DEFAULT_SETTINGS, ...read('settings', {}) }),
  saveSettings: s => write('settings', s),

  game: () => read('game', null),
  saveGame: g => write('game', g),
  clearGame: () => write('game', null),

  // Specimens this phone has revealed: { id: ISO date first seen }
  discovered: () => read('discovered', {}),
  discover(id) {
    const d = read('discovered', {})
    if (!d[id]) {
      d[id] = new Date().toISOString()
      write('discovered', d)
    }
  },
  forgetDiscoveries: () => write('discovered', {}),

  lastGame: () => read('lastGame', []),
  saveLastGame: ids => write('lastGame', ids),

  // Per-card playtest numbers, for the Content Studio.
  stats: () => read('stats', {}),
  bumpStat(id, field, by = 1) {
    const all = read('stats', {})
    const s = (all[id] ||= {})
    s[field] = (s[field] || 0) + by
    write('stats', all)
  },
  clearStats: () => write('stats', {}),

  notes: () => read('notes', {}),
  saveNote(id, note) {
    const all = read('notes', {})
    all[id] = { ...all[id], ...note, updated: new Date().toISOString() }
    write('notes', all)
  },
}
