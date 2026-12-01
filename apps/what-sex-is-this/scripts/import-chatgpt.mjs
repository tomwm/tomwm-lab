// Converts a ChatGPT card export (one JSON array, the editorial studio's flat
// format) into the game's specimen records in content/specimens/.
//
//   npm run import -- content/imports/chatgpt-specimens.json
//   npm run import -- <file> --replace   also archive records not in the file
//
// The export is the source of truth: a record with the same id is overwritten.
// Archived records go to content/archive/<date>/ (never loaded by the game).
import { readFileSync, writeFileSync, readdirSync, mkdirSync, renameSync, existsSync } from 'fs'
import { join, dirname, resolve } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'content', 'specimens')
const args = process.argv.slice(2)
const file = args.find(a => !a.startsWith('--'))
const replace = args.includes('--replace')
if (!file) {
  console.error('Usage: npm run import -- <export.json> [--replace]')
  process.exit(1)
}

const CATEGORY = {
  mammals: 'mammals',
  'marine life': 'marine', marine: 'marine',
  'insects and arachnids': 'insects', insects: 'insects',
  birds: 'birds',
  plants: 'plants', 'plants and fungi': 'plants', fungi: 'plants',
  'reptiles and amphibians': 'reptiles', reptiles: 'reptiles', amphibians: 'reptiles',
}
const DIFFICULTY = { easy: 'easy', medium: 'moderate', moderate: 'moderate', hard: 'obscure', obscure: 'obscure' }
const ART = { pending: 'not-started', pilot_created: 'in-progress', in_progress: 'in-progress', created: 'delivered', delivered: 'delivered', approved: 'approved' }
const VERIFY = { pending: 'unverified', unverified: 'unverified', partial: 'partially-verified', verified: 'verified' }

// Best guess at the rank from the name's shape, which decides italics.
function rank(name) {
  const n = name.trim()
  if (/ spp?\.$/.test(n)) return 'genus'
  if (/idae$/.test(n)) return 'family'
  if (/oidea$/.test(n)) return 'superfamily'
  if (/oidei$/.test(n)) return 'suborder'
  if (/^[A-Z][a-z]+$/.test(n)) return /dea$|ptera$|formes$/.test(n) ? 'order' : 'genus'
  const words = n.split(/\s+/).filter(w => w !== '×')
  return words.length >= 3 ? 'subspecies' : 'species'
}

const sentences = text => String(text || '').split(/(?<=[.!?])\s+(?=[A-Z])/).map(s => s.trim()).filter(Boolean)
const slugOf = (c) => {
  const fromFile = (c.imageFilename || '').replace(/\.[a-z0-9]+$/i, '').replace(/^\d{3}-/, '')
  return fromFile || c.commonName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function convert(c) {
  const id = String(c.id).padStart(3, '0')
  const slug = slugOf(c)
  const min = Number(c.minPerformers ?? parseInt(c.performers, 10)) || 1
  const max = c.maxPerformers === null ? null : Number(c.maxPerformers ?? min)
  const issues = []
  if (!CATEGORY[c.category]) issues.push(`unknown category "${c.category}"`)
  if (!DIFFICULTY[c.difficulty]) issues.push(`unknown difficulty "${c.difficulty}"`)
  return {
    issues,
    record: {
      $schema: '../specimen.schema.json',
      id,
      slug,
      status: c.status === 'retired' ? 'retired' : c.verificationStatus === 'verified' ? 'approved' : 'draft',
      origin: 'chatgpt',
      title: c.title,
      commonName: c.commonName,
      scientificName: c.scientificName,
      taxonRank: c.taxonRank || rank(c.scientificName),
      category: CATEGORY[c.category] || c.category,
      difficulty: DIFFICULTY[c.difficulty] || c.difficulty,
      themes: c.themes || [],
      performance: {
        performers: min,
        ...(max !== min ? { maxPerformers: max } : {}),
        instructions: Array.isArray(c.performanceInstructions) ? c.performanceInstructions : sentences(c.performanceInstructions),
        restrictions: c.safetyNote ? [c.safetyNote] : [],
      },
      alternativePerformance: null,
      clue: c.clue,
      answer: c.correctAnswer,
      multipleChoice: c.options,
      acceptedAnswers: c.acceptedAnswers || [],
      ...(c.rejectedAnswers?.length ? { rejectedAnswers: c.rejectedAnswers } : {}),
      nearMisses: c.nearMisses || [],
      reveal: {
        explanation: c.reveal,
        facts: c.facts || c.funFacts || [],
        observation: c.humorousObservation,
      },
      illustration: {
        // A delivered image in assets/specimens wins over the export's filename.
        file: delivered(id) || c.imageFilename || `${id}-${slug}.webp`,
        status: delivered(id) ? 'delivered' : ART[c.artworkStatus] || 'not-started',
        ...(c.artworkStatus && !ART[c.artworkStatus] ? { sourceStatus: c.artworkStatus } : {}),
      },
      sources: (c.scientificSources || []).map(s => (typeof s === 'string' ? { citation: s, status: 'to-check' } : s)),
      verification: {
        status: VERIFY[c.verificationStatus] || 'unverified',
        verifiedBy: null,
        verifiedOn: null,
        notes: c.reviewNotes || '',
      },
      packs: c.packs || ['core'],
    },
  }
}

function delivered(id) {
  const dir = join(root, 'assets', 'specimens')
  if (!existsSync(dir)) return null
  return readdirSync(dir).filter(f => f.startsWith(`${id}-`) && /\.(webp|png|jpe?g|avif)$/i.test(f)).sort()[0] || null
}

const cards = JSON.parse(readFileSync(resolve(file), 'utf8'))
if (!Array.isArray(cards)) throw new Error('Expected a JSON array of cards')
const ids = new Set()
for (const c of cards) {
  const { record, issues } = convert(c)
  if (ids.has(record.id)) issues.push('duplicate id')
  ids.add(record.id)
  writeFileSync(join(outDir, `${record.id}-${record.slug}.json`), JSON.stringify(record, null, 2) + '\n')
  console.log(`${issues.length ? '!' : '✓'} ${record.id}-${record.slug}${issues.length ? '  ' + issues.join('; ') : ''}`)
}

// Old files for the same id under a different slug, and with --replace any id
// not in the export, move to the archive rather than being deleted.
const written = new Set(cards.map(c => convert(c).record).map(r => `${r.id}-${r.slug}.json`))
const archive = join(root, 'content', 'archive', new Date().toISOString().slice(0, 10))
let archived = 0
for (const f of readdirSync(outDir).filter(f => f.endsWith('.json'))) {
  if (written.has(f)) continue
  const id = f.slice(0, 3)
  if (ids.has(id) || replace) {
    mkdirSync(archive, { recursive: true })
    renameSync(join(outDir, f), join(archive, f))
    archived++
  }
}
console.log(`\nImported ${cards.length} cards${archived ? `, archived ${archived} old record${archived > 1 ? 's' : ''} to ${archive.replace(root + '/', '')}` : ''}.`)
console.log('Next: npm run check, then npm run manifest.')
