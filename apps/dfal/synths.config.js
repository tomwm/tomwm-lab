import { defineConfig } from 'vite'

// One dev server for all the patchable synths, so their windows share an
// address and can reach each other over the patch bus:
//   http://localhost:5187/dfal/, /brother32/, /tl909/ and /tl303/
// Each synth's own `npm run dev` uses this too, on its own port, with SYNTH
// naming the synth that / opens (so its "Open …" buttons find the others).
const home = process.env.SYNTH || 'dfal'

export default defineConfig({
  root: new URL('..', import.meta.url).pathname,
  optimizeDeps: { entries: ['dfal/index.html', 'brother32/index.html', 'tl909/index.html', 'tl303/index.html'] },
  server: { port: parseInt(process.env.PORT || '5187'), strictPort: true },
  plugins: [
    {
      name: 'synth-home',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url.split('?')[0]
          // / opens this server's synth; /tl303 and the like get their slash
          const to = path === '/' ? `/${home}/` : /^\/(dfal|brother32|tl909|tl303)$/.test(path) ? `${path}/` : null
          if (!to) return next()
          res.writeHead(302, { Location: to })
          res.end()
        })
      },
    },
  ],
})
