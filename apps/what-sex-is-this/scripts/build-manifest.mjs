// Generates the illustration asset manifest from the specimen records:
//   ILLUSTRATIONS.md               human-readable brief for the illustrator
//   assets/specimens/manifest.json machine-readable version
// Run after adding or editing records:  npm run manifest
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'content', 'specimens')
const artDir = join(root, 'assets', 'specimens')
const files = existsSync(artDir) ? readdirSync(artDir) : []

const SPEC = {
  format: 'WebP (lossy, quality 85–90). PNG accepted.',
  dimensions: '1024 × 1536 px or larger (2:3 portrait).',
  maxFileSize: '600 KB for the web file',
  background: 'Plain warm ivory (#F2EBDC) or transparent. No paper texture, border, frame, text, labels or numbering: the app adds those.',
  master: 'Keep a lossless master (TIFF or PNG, 300 dpi at final print size, at least 3000 × 4000 px) outside the repo for print.',
}

const recs = readdirSync(dir).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')))
  .filter(r => r.status !== 'retired')

const present = r => {
  const stem = r.illustration.file.replace(/\.[a-z0-9]+$/i, '')
  return files.find(f => f === r.illustration.file || f.replace(/\.[a-z0-9]+$/i, '') === stem) || null
}

const manifest = {
  generated: new Date().toISOString().slice(0, 10),
  location: 'assets/specimens/',
  spec: SPEC,
  specimens: recs.map(r => ({
    id: r.id,
    file: r.illustration.file,
    delivered: present(r),
    commonName: r.commonName,
    scientificName: r.scientificName,
    status: r.illustration.status,
    composition: r.illustration.composition || null,
    anatomy: r.illustration.anatomy || [],
    behaviour: r.illustration.behaviour || null,
    orientation: r.illustration.orientation || 'portrait',
    framing: r.illustration.framing || null,
    use: ['Reveal plate (game)', 'Collection card', 'Shared specimen page', 'Future: printed card back'],
  })),
}
writeFileSync(join(artDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')

const done = manifest.specimens.filter(s => s.delivered).length
const md = [
  '# Illustration asset manifest',
  '',
  `Generated from \`content/specimens/*.json\` by \`npm run manifest\` on ${manifest.generated}. Do not edit by hand: change the record\'s \`illustration\` block and regenerate.`,
  '',
  `**${done} of ${recs.length} delivered.**`,
  '',
  '## Specification',
  '',
  ...Object.entries(SPEC).map(([k, v]) => `- **${k[0].toUpperCase() + k.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()}:** ${v}`),
  '- **Style:** Victorian scientific illustration: hand-coloured natural history lithographs, zoological encyclopaedias, Ernst Haeckel. Restrained natural palette. Biologically accurate, educational, never graphic. Behaviour may be implied rather than shown.',
  '- **Location:** `assets/specimens/<file>`. The game picks the file up automatically; no code change.',
  '- **Never** include the organism\'s name or any text in the image: it would also appear in the collection grid and studio.',
  '',
  '## Summary',
  '',
  '| No. | File | Organism | Status | Delivered |',
  '| --- | --- | --- | --- | --- |',
  ...manifest.specimens.map(s => `| ${s.id} | \`${s.file}\` | ${s.commonName} (*${s.scientificName}*) | ${s.status} | ${s.delivered ? '✓' : '–'} |`),
  '',
  '## Briefs',
  '',
  ...manifest.specimens.flatMap(s => [
    `### ${s.id} · ${s.commonName}`,
    '',
    `*${s.scientificName}* · \`${s.file}\` · ${s.orientation}${s.delivered ? ' · **delivered**' : ''}`,
    '',
    ...(s.composition || s.anatomy.length || s.behaviour
      ? [
          `- **Composition:** ${s.composition || '–'}`,
          `- **Must be accurate:** ${s.anatomy.join('; ') || '–'}`,
          `- **Behaviour to communicate:** ${s.behaviour || '–'}`,
          `- **Framing:** ${s.framing || '–'}`,
        ]
      : ['- *No brief in the record yet. Add `composition`, `anatomy`, `behaviour` and `framing` to its `illustration` block.*']),
    '',
  ]),
].join('\n')
writeFileSync(join(root, 'ILLUSTRATIONS.md'), md)
console.log(`Manifest written: ${done}/${recs.length} delivered`)
