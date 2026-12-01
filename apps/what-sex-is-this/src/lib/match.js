// Forgiving answer matching. Plain JS (no Vite features) so the content
// checker script can use it too.
//
// A guess is correct if, after normalising, it matches the specimen's answer
// or any acceptedAnswers entry, allowing small typos (scaled by length), plurals,
// stray articles and extra words around the answer ("a male anglerfish").

const STOP = new Set(['a', 'an', 'the', 'some', 'kind', 'of', 'sort', 'type', 'its', 'it', 'is', 'maybe', 'er', 'um'])

export function normalise(text) {
  return String(text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function singular(word) {
  if (word.length <= 3) return word
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y'
  if (/(ss|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2)
  if (word.endsWith('ss') || word.endsWith('us') || word.endsWith('is')) return word
  if (word.endsWith('s')) return word.slice(0, -1)
  return word
}

export function tokens(text) {
  return normalise(text).split(' ').filter(w => w && !STOP.has(w)).map(singular)
}

// Optimal string alignment distance (Levenshtein plus adjacent transpositions).
export function distance(a, b) {
  if (a === b) return 0
  const m = a.length, n = b.length
  if (!m) return n
  if (!n) return m
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)])
  for (let j = 1; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[m][n]
}

// How many typos we forgive for a target of this length.
export function tolerance(len) {
  if (len <= 4) return 0
  if (len <= 8) return 1
  if (len <= 12) return 2
  return 3
}

// Does the guess contain `target` (a phrase), allowing typos?
// Compares the target against every run of guess tokens, joined without
// spaces, so "angler fish" and "anglerfish" are the same thing.
function phraseMatch(guessTokens, target) {
  const t = tokens(target)
  if (!t.length || !guessTokens.length) return null
  const want = t.join('')
  const tol = tolerance(want.length)
  let best = null
  for (let i = 0; i < guessTokens.length; i++) {
    for (let len = 1; len <= Math.min(guessTokens.length - i, t.length + 1); len++) {
      const got = guessTokens.slice(i, i + len).join('')
      // Cheap length guard before the distance calculation.
      if (Math.abs(got.length - want.length) > tol) continue
      const dist = distance(got, want)
      if (dist <= tol && (!best || dist < best.distance)) best = { target, distance: dist }
    }
  }
  return best
}

export function bestMatch(guess, targets) {
  const g = tokens(guess)
  let best = null
  for (const target of targets) {
    const m = phraseMatch(g, target)
    if (m && (!best || m.distance < best.distance)) best = m
  }
  return best
}

export function acceptedFor(specimen) {
  return [specimen.answer, specimen.commonName, ...(specimen.acceptedAnswers || [])].filter(Boolean)
}

// result: 'correct' | 'near' | 'wrong'
export function judgeGuess(specimen, guess) {
  if (!normalise(guess)) return { result: 'empty' }
  // Explicitly wrong answers that would otherwise slip through (e.g. "mantis
  // shrimp" contains "mantis").
  const reject = bestMatch(guess, specimen.rejectedAnswers || [])
  if (reject && reject.distance === 0) return { result: 'wrong', rejected: reject.target }
  const hit = bestMatch(guess, acceptedFor(specimen))
  if (hit) return { result: 'correct', matched: hit.target, distance: hit.distance }
  for (const near of specimen.nearMisses || []) {
    const m = bestMatch(guess, near.match || [])
    if (m) return { result: 'near', matched: m.target, response: near.response }
  }
  return { result: 'wrong' }
}
