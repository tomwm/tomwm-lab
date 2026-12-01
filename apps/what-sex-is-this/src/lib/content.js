// Loads specimen records and works out which external assets exist.
import assets from 'virtual:asset-index'
import { validateSpecimen } from './validate.js'
import { CATEGORIES } from './taxonomy.js'

const modules = import.meta.glob('../../content/specimens/*.json', { eager: true, import: 'default' })

export const ALL = Object.values(modules)
  .filter(r => r && r.id)
  .sort((a, b) => a.id.localeCompare(b.id))

export const SPECIMENS = ALL.filter(r => r.status !== 'retired')
export const byId = Object.fromEntries(ALL.map(r => [r.id, r]))

export const VALIDATION = Object.fromEntries(ALL.map(r => [r.id, validateSpecimen(r)]))
export const isPlayable = r => r.status !== 'retired' && VALIDATION[r.id].errors.length === 0

const BASE = import.meta.env.BASE_URL

// Find the illustration on disk. The record's filename wins; any other image
// with the same stem (e.g. a .png delivered instead of .webp) or starting with
// the specimen id is accepted, so a slightly misnamed file still appears.
export function illustrationFile(s) {
  const files = assets.specimens
  const want = s.illustration?.file
  if (want && files.includes(want)) return want
  const stem = (want || `${s.id}-${s.slug}`).replace(/\.[a-z0-9]+$/i, '')
  return files.find(f => f.replace(/\.[a-z0-9]+$/i, '') === stem) || files.find(f => f.startsWith(`${s.id}-`)) || null
}

export function illustrationUrl(s) {
  const f = illustrationFile(s)
  return f ? `${BASE}specimens/${encodeURIComponent(f)}` : null
}

export function brandUrl(name) {
  const f = assets.brand.find(x => x.replace(/\.[a-z0-9]+$/i, '') === name)
  return f ? `${BASE}brand/${encodeURIComponent(f)}` : null
}

export function audioUrl(name) {
  const f = assets.audio.find(x => x.replace(/\.[a-z0-9]+$/i, '') === name)
  return f ? `${BASE}audio/${encodeURIComponent(f)}` : null
}

export const ASSET_INDEX = assets

export const categoryLabel = c => CATEGORIES[c]?.label || c

// Italicise genus and species names only, as scientific convention has it.
export const italicName = s => ['genus', 'species', 'subspecies'].includes(s.taxonRank)

// Which version of the performance fits a game with this many players?
// The guessing team needs at least one person left to guess, so a card can use
// up to players - 1 performers (borrowing from other teams is encouraged).
export function performanceFor(s, players) {
  const max = Math.max(1, players - 1)
  if (s.performance.performers <= max) return { ...s.performance, alternative: false }
  const alt = s.alternativePerformance
  if (alt && alt.performers <= max) return { ...alt, restrictions: alt.restrictions || s.performance.restrictions || [], alternative: true }
  return null
}
