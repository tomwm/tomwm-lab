// The game as plain data plus pure-ish transitions. The play screen renders
// whatever phase the game is in; every change is saved, so a refresh or an
// accidental back-swipe never loses the night.
import { SPECIMENS, byId, isPlayable, performanceFor } from './content.js'
import { judgeGuess } from './match.js'
import { store } from './store.js'
import { LEVELS, POINTS } from './taxonomy.js'

export const LENGTHS = {
  quickie: { label: 'Quickie', rounds: 10 },
  standard: { label: 'Standard', rounds: 20 },
  allnight: { label: 'All night long', rounds: 30 },
}

export const COUNTDOWN_MS = 3000

const shuffle = arr => {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function eligibleDeck(players) {
  return SPECIMENS.filter(s => isPlayable(s) && performanceFor(s, players))
}

// Equal turns for every team: round the requested length up to a multiple of
// the number of teams, but never beyond what the deck can supply.
export function planRounds(lengthKey, teamCount, deckSize) {
  const want = LENGTHS[lengthKey]?.rounds || 10
  const perTeam = Math.min(Math.ceil(want / teamCount), Math.floor(deckSize / teamCount))
  return { total: perTeam * teamCount, perTeam, capped: perTeam * teamCount < Math.ceil(want / teamCount) * teamCount }
}

export function newGame(settings) {
  const deck = eligibleDeck(settings.players)
  const seen = store.discovered()
  // Unseen specimens first, so repeat games on the same phone stay fresh.
  const order = [...shuffle(deck.filter(s => !seen[s.id])), ...shuffle(deck.filter(s => seen[s.id]))].map(s => s.id)
  const plan = planRounds(settings.length, settings.teams.length, deck.length)
  const game = {
    v: 1,
    started: new Date().toISOString(),
    settings,
    teams: settings.teams.map(name => ({ name, score: 0 })),
    totalRounds: plan.total,
    round: 0,
    deck: order,
    rounds: [],
    current: null,
    finished: false,
    endedEarly: false,
  }
  startRound(game)
  return game
}

export function startRound(game) {
  game.current = {
    team: game.round % game.teams.length,
    phase: 'handoff',
    id: null,
    skipped: [],
  }
}

export const currentSpecimen = game => (game.current?.id ? byId[game.current.id] : null)
export const currentPerformance = game => {
  const s = currentSpecimen(game)
  return s ? performanceFor(s, game.settings.players) : null
}

// Skipped cards were never revealed, so once the fresh deck runs dry they come
// back round (ones skipped this turn last). Only a fully revealed deck ends the
// game early.
function draw(game) {
  const pool = (game.skippedPool ||= [])
  let id = game.deck.shift()
  if (!id && pool.length) {
    const i = pool.findIndex(x => !game.current.skipped.includes(x))
    id = pool.splice(i < 0 ? 0 : i, 1)[0]
  }
  if (!id) return false
  const s = byId[id]
  const c = game.current
  c.id = id
  c.options = shuffle(s.multipleChoice)
  return true
}

// Performer has the phone and wants to see the card.
export function showCard(game) {
  if (!game.current.id && !draw(game)) return outOfCards(game)
  game.current.phase = 'card'
}

export function skipCard(game) {
  const c = game.current
  store.bumpStat(c.id, 'skipped')
  c.skipped.push(c.id)
  ;(game.skippedPool ||= []).push(c.id)
  c.id = null
  if (!draw(game)) return outOfCards(game)
}

function outOfCards(game) {
  game.finished = true
  game.endedEarly = true
  game.current = null
}

export function ready(game, now = Date.now()) {
  const c = game.current
  c.phase = 'countdown'
  c.startsAt = now + COUNTDOWN_MS
  c.endsAt = c.startsAt + game.settings.seconds * 1000
  c.level = 'blind'
  c.guesses = []
  c.eliminated = []
}

export function beginGuessing(game) {
  if (game.current.phase === 'countdown') game.current.phase = 'guess'
}

export function guess(game, text, now = Date.now()) {
  const c = game.current
  const s = currentSpecimen(game)
  const verdict = judgeGuess(s, text)
  if (verdict.result === 'empty') return verdict
  c.guesses.push({ text: text.trim(), result: verdict.result, level: c.level })
  if (verdict.result === 'correct') finish(game, { outcome: c.level, points: LEVELS[c.level].points, team: c.team }, now)
  return verdict
}

export function askClue(game) {
  if (game.current.level === 'blind') game.current.level = 'clue'
}

export function askChoice(game) {
  if (game.current.level === 'clue') game.current.level = 'choice'
}

export function choose(game, option, now = Date.now()) {
  const c = game.current
  const s = currentSpecimen(game)
  c.guesses.push({ text: option, result: option === s.answer ? 'correct' : 'wrong', level: 'choice' })
  if (option === s.answer) {
    finish(game, { outcome: 'choice', points: POINTS.choice, team: c.team }, now)
    return true
  }
  c.eliminated.push(option)
  failed(game, 'wrong-choice', now)
  return false
}

export function timeUp(game, now = Date.now()) {
  if (game.current?.phase === 'guess') failed(game, 'time', now)
}

export function giveUp(game, now = Date.now()) {
  failed(game, 'gave-up', now)
}

function failed(game, reason, now) {
  const c = game.current
  c.failReason = reason
  c.seconds = Math.round((Math.min(now, c.endsAt) - c.startsAt) / 1000)
  const canSteal = game.settings.steals && game.teams.length > 1
  if (canSteal) {
    c.phase = 'steal'
    c.stealTeam = (c.team + 1) % game.teams.length
  } else {
    finish(game, { outcome: 'missed', points: 0, team: null }, now)
  }
}

export function steal(game, option, now = Date.now()) {
  const c = game.current
  const s = currentSpecimen(game)
  if (option && option === s.answer) {
    c.stealGuess = option
    finish(game, { outcome: 'stolen', points: POINTS.steal, team: c.stealTeam }, now)
  } else {
    c.stealGuess = option || null
    finish(game, { outcome: 'missed', points: 0, team: null }, now)
  }
}

function finish(game, { outcome, points, team }, now) {
  const c = game.current
  c.phase = 'reveal'
  c.outcome = outcome
  c.points = points
  c.scoringTeam = team
  if (c.seconds == null) c.seconds = Math.max(0, Math.round((now - c.startsAt) / 1000))
  if (team != null) game.teams[team].score += points
  game.rounds.push({
    round: game.round + 1,
    id: c.id,
    team: c.team,
    outcome,
    points,
    scoringTeam: team,
    seconds: c.seconds,
    guesses: c.guesses,
    failReason: c.failReason || null,
  })
  store.discover(c.id)
  store.bumpStat(c.id, 'plays')
  store.bumpStat(c.id, outcome)
  if (['blind', 'clue', 'choice'].includes(outcome)) store.bumpStat(c.id, 'solveSeconds', c.seconds)
}

// The app's judgement isn't final: if the team really did say it, the reveal
// lets them claim the points for the level they had reached.
export function overrule(game) {
  const c = game.current
  const last = game.rounds[game.rounds.length - 1]
  if (!c || c.phase !== 'reveal' || c.overruled || c.scoringTeam === c.team) return
  if (c.scoringTeam != null) game.teams[c.scoringTeam].score -= c.points
  const level = c.level || 'blind'
  const points = LEVELS[level].points
  game.teams[c.team].score += points
  c.overruled = true
  c.outcome = level
  c.points = points
  c.scoringTeam = c.team
  Object.assign(last, { outcome: level, points, scoringTeam: c.team, overruled: true })
}

export function toBetween(game) {
  game.current.phase = 'between'
}

export function nextRound(game) {
  game.round += 1
  if (game.round >= game.totalRounds) {
    game.finished = true
    game.current = null
    return
  }
  startRound(game)
}

export const roundsLeft = game => Math.max(0, game.totalRounds - game.round - (game.current?.phase === 'between' ? 1 : 0))

export function standings(game) {
  return game.teams.map((t, i) => ({ ...t, index: i })).sort((a, b) => b.score - a.score)
}

// A few playful lines for the end screen, built from what actually happened.
export function summary(game) {
  const r = game.rounds
  const name = i => game.teams[i]?.name
  const lines = []
  const count = o => r.filter(x => x.outcome === o).length
  const solved = r.filter(x => ['blind', 'clue', 'choice'].includes(x.outcome))
  const fastest = [...solved].sort((a, b) => a.seconds - b.seconds)[0]
  if (fastest) lines.push(`Fastest identification: ${name(fastest.team)} named the ${byId[fastest.id].commonName.toLowerCase()} in ${fastest.seconds} seconds.`)
  const blindObscure = solved.find(x => x.outcome === 'blind' && byId[x.id].difficulty === 'obscure')
  if (blindObscure) lines.push(`Showing off: ${name(blindObscure.team)} got the ${byId[blindObscure.id].commonName.toLowerCase()} without a single clue.`)
  const wrongs = r.flatMap(x => x.guesses.filter(g => g.result === 'wrong' && g.level !== 'choice').map(g => ({ ...g, id: x.id })))
  if (wrongs.length) {
    const w = wrongs.sort((a, b) => b.text.length - a.text.length)[0]
    lines.push(`Best wrong answer: “${w.text}” for the ${byId[w.id].commonName.toLowerCase()}.`)
  }
  const stolen = r.filter(x => x.outcome === 'stolen')
  if (stolen.length) lines.push(`Sloppy seconds: ${stolen.length} point${stolen.length > 1 ? 's' : ''} stolen.`)
  const missed = r.filter(x => x.outcome === 'missed')
  if (missed.length) lines.push(`Defeated by nature: ${missed.map(x => byId[x.id].commonName.toLowerCase()).join(', ')}.`)
  return {
    lines,
    tally: [
      ['Going in blind', count('blind')],
      ['A little foreplay', count('clue')],
      ['Desperate measures', count('choice')],
      ['Stolen', count('stolen')],
      ['Nobody had a clue', count('missed')],
    ],
  }
}
