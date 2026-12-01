import { defineConfig } from 'vite'
import { readdirSync, existsSync } from 'fs'
import { join, resolve } from 'path'

// assets/ is the public directory: anything dropped into assets/specimens,
// assets/brand or assets/audio is served as-is (at /specimens/…, /brand/…,
// /audio/…). The app learns which files exist from the virtual module below,
// so a missing illustration shows the placeholder without a 404, and a new
// one appears on the next reload (dev) or build (production). No code changes.
// Specimen records in content/specimens are bundled at build time.
const ASSETS = resolve(__dirname, 'assets')
const VIRTUAL = 'virtual:asset-index'
const MEDIA = /\.(webp|png|jpe?g|avif|svg|mp3|m4a|ogg|wav)$/i

function listAssets() {
  const out = {}
  for (const dir of ['specimens', 'brand', 'audio']) {
    const p = join(ASSETS, dir)
    out[dir] = existsSync(p) ? readdirSync(p).filter(f => MEDIA.test(f)).sort() : []
  }
  return out
}

function assetIndex() {
  return {
    name: 'asset-index',
    resolveId: id => (id === VIRTUAL ? '\0' + VIRTUAL : null),
    load: id => (id === '\0' + VIRTUAL ? `export default ${JSON.stringify(listAssets())}` : null),
    configureServer(server) {
      const refresh = file => {
        if (!file.startsWith(ASSETS)) return
        const mod = server.moduleGraph.getModuleById('\0' + VIRTUAL)
        if (mod) server.moduleGraph.invalidateModule(mod)
        server.ws.send({ type: 'full-reload' })
      }
      server.watcher.add(ASSETS)
      server.watcher.on('add', refresh)
      server.watcher.on('unlink', refresh)
    },
  }
}

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/what-sex-is-this/' : '/',
  publicDir: 'assets',
  plugins: [assetIndex()],
  build: {
    outDir: '../../dist/what-sex-is-this',
    emptyOutDir: true,
  },
  server: {
    port: parseInt(process.env.PORT || '5191'),
    strictPort: true,
    host: true,
  },
}))
