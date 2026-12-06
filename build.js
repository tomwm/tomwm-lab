import { execSync } from 'child_process'
import { mkdirSync, copyFileSync, rmSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const run = (cmd, cwd) => execSync(cmd, { stdio: 'inherit', cwd: cwd || __dirname })

// Remove stale build outputs that are no longer built here
rmSync(join(__dirname, 'dist', 'morgan-map'), { recursive: true, force: true })
rmSync(join(__dirname, 'dist', 'isobar'), { recursive: true, force: true }) // renamed to isotones

// Add new apps here
const apps = [
  'policy-lines',
  'uk-gov-network-graph',
  'smile',
  'history-timeline',
  'isotones',
  'isobeats',
  'isobars',
  'dfal',
  'brother32',
  'tl909',
  'tl303',
  'what-sex-is-this',
]

mkdirSync(join(__dirname, 'dist'), { recursive: true })
for (const app of apps) run('npm run build', join(__dirname, 'apps', app))
copyFileSync(join(__dirname, 'index.html'), join(__dirname, 'dist', 'index.html'))

console.log('\nBuild complete.')
