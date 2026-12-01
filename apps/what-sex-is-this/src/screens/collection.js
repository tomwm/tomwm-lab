// The specimen collection: only what this phone has revealed, so browsing it
// before a game can't spoil anything. A shared specimen link shows a spoiler
// gate first.
import { store } from '../lib/store.js'
import { SPECIMENS, byId } from '../lib/content.js'
import { esc, $, plate, artFigure, bindArt, sciName } from '../lib/ui.js'

export function render(root, [param], go) {
  if (param && param !== 'tonight') return specimen(root, param, go)
  const found = store.discovered()
  const tonight = param === 'tonight' ? new Set(store.lastGame()) : null
  const list = tonight ? SPECIMENS.filter(s => tonight.has(s.id)) : SPECIMENS
  const count = SPECIMENS.filter(s => found[s.id]).length

  root.innerHTML = `<main class="screen paper collection">
    <header class="bar paper-bar">
      <button class="icon-btn" data-act="back" aria-label="Back">←</button>
      <span class="bar-title">${tonight ? 'Tonight\'s specimens' : 'The collection'}</span>
      <span></span>
    </header>
    <div class="collection-head">
      <h1 data-focus>${tonight ? 'Tonight\'s specimens' : 'A Natural History of Filth'}</h1>
      <p>${tonight ? `${list.length} specimens encountered.` : `${count} of ${SPECIMENS.length} specimens discovered. The rest are revealed in play.`}</p>
      ${tonight ? '<a href="#/specimens" class="quiet-link">See the whole collection</a>' : ''}
    </div>
    <ol class="specimen-grid">
      ${list.map(s => found[s.id] ? `<li><a href="#/specimens/${s.id}" class="specimen-card">
          ${artFigure(s, { cls: 'thumb' })}
          <span class="sc-num">No. ${s.id}</span>
          <span class="sc-name">${esc(s.commonName)}</span>
          <span class="sc-sci">${sciName(s)}</span>
        </a></li>` : `<li><div class="specimen-card locked" aria-label="Specimen ${s.id}, undiscovered">
          <span class="sc-num">No. ${s.id}</span>
          <span class="sc-locked">Undiscovered</span>
        </div></li>`).join('')}
    </ol>
  </main>`
  bindArt(root, list.filter(s => found[s.id]))
  root.onclick = e => { if (e.target.closest('[data-act="back"]')) history.length > 1 ? history.back() : go('') }
  return () => { root.onclick = null }
}

function specimen(root, id, go) {
  const s = byId[id]
  if (!s) return go('specimens')
  const known = store.discovered()[id]
  if (!known) {
    root.innerHTML = `<main class="screen dark gate">
      <div class="centre">
        <p class="kicker">Specimen No. ${esc(id)}</p>
        <h1 class="big-head" data-focus>Spoiler ahead</h1>
        <p class="lede">You haven't met this one in a game yet. Seeing it now gives the answer away.</p>
      </div>
      <div class="sticky-foot">
        <button class="btn primary big" data-act="show">Show me anyway</button>
        <button class="btn link" data-act="home">Take me back</button>
      </div>
    </main>`
    root.onclick = e => {
      const act = e.target.closest('[data-act]')?.dataset.act
      if (act === 'show') { store.discover(id); specimen(root, id, go) }
      if (act === 'home') go('')
    }
    return () => { root.onclick = null }
  }

  const url = location.href
  root.innerHTML = `<main class="screen paper reveal standalone">
    <header class="bar paper-bar">
      <button class="icon-btn" data-act="back" aria-label="Back to the collection">←</button>
      <span class="bar-title">The collection</span>
      <button class="icon-btn" data-act="share" aria-label="Share this specimen">↗</button>
    </header>
    ${plate(s, { footer: `<p class="plate-card-title">Performance card: “${esc(s.title)}”</p>` })}
    <p class="share-note" aria-live="polite"></p>
  </main>`
  bindArt(root, [s])
  root.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'back') go('specimens')
    if (act === 'share') {
      const data = { title: `${s.commonName}: What Sex Is This?`, text: s.reveal.observation, url }
      try {
        if (navigator.share) await navigator.share(data)
        else {
          await navigator.clipboard.writeText(url)
          $('.share-note', root).textContent = 'Link copied.'
        }
      } catch { /* cancelled */ }
    }
  }
  return () => { root.onclick = null }
}
