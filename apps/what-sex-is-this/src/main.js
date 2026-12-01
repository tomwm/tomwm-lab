import '@fontsource-variable/inter-tight'
import '@fontsource-variable/eb-garamond'
import '@fontsource-variable/eb-garamond/wght-italic.css'
import './style.css'
import { unlockAudio } from './lib/sound.js'
import * as home from './screens/home.js'
import * as setup from './screens/setup.js'
import * as howto from './screens/howto.js'
import * as play from './screens/play.js'
import * as collection from './screens/collection.js'
import * as studio from './screens/studio.js'

const root = document.getElementById('app')
let cleanup = null

const ROUTES = [
  [/^$/, home],
  [/^setup$/, setup],
  [/^how-to-play$/, howto],
  [/^play$/, play],
  [/^specimens(?:\/(\d{3}|tonight))?$/, collection],
  [/^studio(?:\/(.+))?$/, studio],
]

export function go(path) {
  const target = '#/' + path
  if (location.hash === target) route()
  else location.hash = target
}

function route() {
  const path = location.hash.replace(/^#\/?/, '')
  const [, screen, params] = ROUTES.map(([re, s]) => [re.exec(path), s]).map(([m, s]) => [m, s, m?.slice(1)]).find(([m]) => m) || [null, home, []]
  if (typeof cleanup === 'function') cleanup()
  cleanup = null
  window.scrollTo(0, 0)
  document.body.dataset.screen = path.split('/')[0] || 'home'
  cleanup = screen.render(root, params || [], go)
  // Move focus to the new screen's heading for screen-reader users.
  const h = root.querySelector('[data-focus], h1, h2')
  if (h) {
    if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1')
    h.focus({ preventScroll: true })
  }
}

window.addEventListener('hashchange', route)
document.addEventListener('pointerdown', unlockAudio, { once: true })
route()
