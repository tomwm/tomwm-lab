// Content validation, shared by the in-app Content Studio and
// scripts/check-content.mjs. Errors stop a record from being playable;
// warnings are editorial to-dos.
import { judgeGuess, normalise, tokens } from './match.js'
import { CATEGORIES, DIFFICULTIES, STATUSES, VERIFICATION, ILLUSTRATION_STATUSES } from './taxonomy.js'

const isStr = v => typeof v === 'string' && v.trim().length > 0
const isArr = v => Array.isArray(v)

export function validateSpecimen(s) {
  const errors = []
  const warnings = []
  const err = m => errors.push(m)
  const warn = m => warnings.push(m)

  if (!s || typeof s !== 'object') return { errors: ['Record is not an object'], warnings }

  if (!/^\d{3}$/.test(s.id || '')) err('id must be three digits, e.g. "001"')
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.slug || '')) err('slug must be lower-case-kebab, e.g. "bee-orchid"')
  for (const f of ['title', 'commonName', 'scientificName', 'clue', 'answer']) if (!isStr(s[f])) err(`${f} is required`)
  if (!STATUSES.includes(s.status)) err(`status must be one of: ${STATUSES.join(', ')}`)
  if (!CATEGORIES[s.category]) err(`category must be one of: ${Object.keys(CATEGORIES).join(', ')}`)
  if (!DIFFICULTIES[s.difficulty]) err(`difficulty must be one of: ${Object.keys(DIFFICULTIES).join(', ')}`)

  const p = s.performance
  if (!p || !Number.isInteger(p.performers) || p.performers < 1) err('performance.performers must be a whole number, 1 or more')
  if (!p || !isArr(p.instructions) || !p.instructions.length || !p.instructions.every(isStr)) err('performance.instructions must be a list of lines')
  if (p && p.restrictions && !isArr(p.restrictions)) err('performance.restrictions must be a list (can be empty)')
  if (p && p.maxPerformers !== undefined && p.maxPerformers !== null && !(Number.isInteger(p.maxPerformers) && p.maxPerformers >= p.performers)) err('performance.maxPerformers must be null (no limit) or a whole number at least performers')
  if (p && isArr(p.instructions)) {
    if (p.instructions.length > 6) warn('More than 6 instruction lines: hard to take in at a glance')
    p.instructions.forEach((l, i) => { if (isStr(l) && l.length > 130) warn(`Instruction ${i + 1} is long (${l.length} characters)`) })
  }
  const alt = s.alternativePerformance
  if (alt) {
    if (!Number.isInteger(alt.performers) || alt.performers < 1) err('alternativePerformance.performers must be a whole number')
    if (!isArr(alt.instructions) || !alt.instructions.length) err('alternativePerformance.instructions must be a list of lines')
    if (p && alt.performers >= p.performers) warn('alternativePerformance should need fewer performers than the main performance')
  }

  const mc = s.multipleChoice
  if (!isArr(mc) || mc.length !== 4 || !mc.every(isStr)) err('multipleChoice must list exactly four options')
  else {
    if (mc.filter(o => o === s.answer).length !== 1) err('multipleChoice must contain the answer exactly once (same spelling as "answer")')
    if (new Set(mc.map(normalise)).size !== 4) err('multipleChoice options must all be different')
    for (const o of mc) {
      if (o !== s.answer && judgeGuess(s, o).result === 'correct') warn(`Decoy "${o}" would be accepted as a correct free-text answer`)
    }
  }

  if (!isArr(s.acceptedAnswers) || !s.acceptedAnswers.length) err('acceptedAnswers must list at least one answer')
  if (s.nearMisses && !isArr(s.nearMisses)) err('nearMisses must be a list')
  if (s.rejectedAnswers && !isArr(s.rejectedAnswers)) err('rejectedAnswers must be a list')
  for (const n of s.nearMisses || []) {
    if (!isArr(n.match) || !n.match.length || !isStr(n.response)) err('Each nearMisses entry needs match (list) and response')
    for (const m of n.match || []) if (judgeGuess({ ...s, nearMisses: [] }, m).result === 'correct') warn(`Near miss "${m}" is also accepted as correct, so it never fires`)
  }

  const r = s.reveal
  if (!r || !isStr(r.explanation)) err('reveal.explanation is required')
  if (r && r.facts != null && !isArr(r.facts)) err('reveal.facts must be a list')
  if (!r || !isArr(r.facts) || !r.facts.length) warn('No fun facts yet: the brief asks for one or two')
  if (r && isArr(r.facts) && r.facts.length > 2) warn('More than two facts: the brief asks for one or two')
  if (!r || !isStr(r.observation)) err('reveal.observation is required')

  const il = s.illustration
  if (!il || !isStr(il.file)) err('illustration.file is required')
  else {
    // The studio may name the file after the species (021-black-footed-albatross);
    // only the id prefix matters, because that's how the app finds it.
    if (!il.file.startsWith(`${s.id}-`)) warn(`illustration.file "${il.file}" should start with "${s.id}-"`)
  }
  if (il && il.status && !ILLUSTRATION_STATUSES.includes(il.status)) err(`illustration.status must be one of: ${ILLUSTRATION_STATUSES.join(', ')}`)
  if (il && (!isStr(il.composition) || !isArr(il.anatomy) || !isStr(il.behaviour))) warn('Illustration brief incomplete (composition, anatomy, behaviour)')

  const v = s.verification
  if (!v || !VERIFICATION.includes(v.status)) err(`verification.status must be one of: ${VERIFICATION.join(', ')}`)
  else if (v.status !== 'verified') warn(`Scientific content is ${v.status}`)
  if (!isArr(s.sources)) err('sources must be a list (can be empty)')
  else if (!s.sources.length) warn('No sources listed')
  else if (s.sources.some(x => x.status !== 'checked')) warn('Some sources not yet checked')
  if (s.status === 'approved' && v && v.status !== 'verified') err('An approved record must have verification.status "verified"')

  // Does the answer give itself away?
  const giveaway = gameText(s)
  for (const a of [s.answer, s.commonName, ...(s.acceptedAnswers || [])].filter(isStr)) {
    const t = tokens(a).join(' ')
    if (t.length > 2 && new RegExp(`\\b${t.replace(/[^a-z0-9 ]/g, '')}\\b`).test(giveaway)) {
      warn(`The card or clue mentions "${a}", which gives the answer away`)
      break
    }
  }

  // The canonical answer must be accepted when typed.
  if (isStr(s.answer) && judgeGuess(s, s.answer).result !== 'correct') err('Typing the answer itself is not accepted')

  return { errors, warnings }
}

function gameText(s) {
  const lines = [s.title, s.clue, ...(s.performance?.instructions || []), ...(s.performance?.restrictions || []), ...(s.alternativePerformance?.instructions || [])]
  return ' ' + tokens(lines.filter(isStr).join(' ')).join(' ') + ' '
}

export function validateCollection(list) {
  const issues = []
  const seen = new Map()
  for (const s of list) {
    if (seen.has(s.id)) issues.push(`Duplicate id ${s.id} (${seen.get(s.id)} and ${s.slug})`)
    seen.set(s.id, s.slug)
  }
  return issues
}
