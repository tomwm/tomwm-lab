import { store } from '../lib/store.js'
import { SPECIMENS } from '../lib/content.js'
import { wordmark, $ } from '../lib/ui.js'

export function render(root, _p, go) {
  const game = store.game()
  const resumable = game && !game.finished
  const found = Object.keys(store.discovered()).filter(id => SPECIMENS.some(s => s.id === id)).length

  root.innerHTML = `<main class="screen dark home">
    <div class="home-top">
      ${wordmark()}
      <p class="strap">Nature is absolutely filthy.</p>
    </div>
    <div class="home-blurb">
      <p>A party game for adults. Act out the mating habits of a mystery organism, without knowing what it is. Your team guesses. Then you find out what you just did.</p>
    </div>
    <nav class="stack">
      ${resumable ? `<button class="btn primary" data-go="play">Resume game <small>Round ${game.round + 1} of ${game.totalRounds}</small></button>` : ''}
      <button class="btn ${resumable ? 'secondary' : 'primary'}" data-go="setup">New game</button>
      <button class="btn secondary" data-go="how-to-play">How to play</button>
      <button class="btn ghost" data-go="specimens">The collection <small>${found} of ${SPECIMENS.length} discovered</small></button>
    </nav>
    <footer class="home-foot">
      <p>One phone. Two to four teams. Four or more players.<br>Everything is mimed. Nobody touches anybody.</p>
      <a href="#/studio" class="quiet-link">Content studio</a>
    </footer>
  </main>`

  root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)))
  $('.wordmark', root)?.setAttribute('data-focus', '')
}
