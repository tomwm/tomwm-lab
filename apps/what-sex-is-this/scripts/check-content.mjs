// Validates every record in content/specimens. Exits non-zero on errors, so
// `npm run build` refuses to ship a broken record.
//   npm run check            full report, warnings included
//   node scripts/check-content.mjs --quiet   errors only (used by build)
import { readdirSync, readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { validateSpecimen, validateCollection } from '../src/lib/validate.js'
import { CATEGORIES, DIFFICULTIES } from '../src/lib/taxonomy.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'content', 'specimens')
const quiet = process.argv.includes('--quiet')

const records = []
let errorCount = 0
let warningCount = 0

for (const file of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  let rec
  try {
    rec = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  } catch (e) {
    console.error(`✖ ${file}: not valid JSON (${e.message})`)
    errorCount++
    continue
  }
  records.push(rec)
  const { errors, warnings } = validateSpecimen(rec)
  const expectedFile = `${rec.id}-${rec.slug}.json`
  if (file !== expectedFile) warnings.push(`File is named ${file}; the convention is ${expectedFile}`)
  errorCount += errors.length
  warningCount += warnings.length
  if (errors.length || (!quiet && warnings.length)) {
    console.log(`\n${errors.length ? '✖' : '•'} ${file}`)
    errors.forEach(e => console.log(`   error   ${e}`))
    if (!quiet) warnings.forEach(w => console.log(`   warning ${w}`))
  }
}

for (const issue of validateCollection(records)) {
  console.error(`✖ ${issue}`)
  errorCount++
}

if (!quiet) {
  const live = records.filter(r => r.status !== 'retired')
  const count = (key, val) => live.filter(r => r[key] === val).length
  console.log(`\n${live.length} specimens`)
  console.log('Categories: ' + Object.entries(CATEGORIES).map(([k, c]) => `${c.label} ${count('category', k)}/${c.target}`).join(', '))
  console.log('Difficulty: ' + Object.keys(DIFFICULTIES).map(k => `${k} ${count('difficulty', k)}`).join(', '))
  console.log('Status: ' + ['draft', 'in-review', 'approved'].map(k => `${k} ${count('status', k)}`).join(', '))
  console.log(`Verified: ${live.filter(r => r.verification?.status === 'verified').length}/${live.length}`)
}
console.log(`\n${errorCount} errors, ${quiet ? '' : warningCount + ' warnings'}`.trim())
process.exit(errorCount ? 1 : 0)
