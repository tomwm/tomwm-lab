import { store, DEFAULT_SETTINGS } from '../lib/store.js'
import { LENGTHS, eligibleDeck, newGame, planRounds } from '../lib/game.js'
import { setSound, unlockAudio } from '../lib/sound.js'
import { esc, $, $$ } from '../lib/ui.js'

const SPARE_NAMES = ['The Birds', 'The Bees', 'The Fungi', 'The Barnacles']
const TIMES = [45, 60, 90, 120]

export function render(root, _p, go) {
  const s = store.settings()
  let teams = [...s.teams]
  let players = Math.max(s.players, teams.length * 2)
  let length = s.length
  let seconds = s.seconds
  let steals = s.steals
  let sound = s.sound

  const draw = () => {
    const deck = eligibleDeck(players).length
    const plan = planRounds(length, teams.length, deck)
    const each = plan.perTeam
    root.innerHTML = `<main class="screen dark setup">
      <header class="bar">
        <button class="icon-btn" data-act="back" aria-label="Back">←</button>
        <h1 class="bar-title">New game</h1>
        <span></span>
      </header>

      <section class="field">
        <h2 class="label">Teams</h2>
        <ol class="teams">
          ${teams.map((t, i) => `<li>
            <input class="team-input" value="${esc(t)}" data-team="${i}" aria-label="Team ${i + 1} name" maxlength="24" autocomplete="off" enterkeyhint="done">
            ${teams.length > 2 ? `<button class="icon-btn small" data-remove="${i}" aria-label="Remove ${esc(t)}">×</button>` : ''}
          </li>`).join('')}
        </ol>
        ${teams.length < 4 ? '<button class="btn ghost slim" data-act="add">+ Add a team</button>' : ''}
      </section>

      <section class="field">
        <h2 class="label" id="players-l">Players in total</h2>
        <div class="stepper" role="group" aria-labelledby="players-l">
          <button class="icon-btn" data-act="fewer" aria-label="Fewer players" ${players <= teams.length * 2 ? 'disabled' : ''}>−</button>
          <output aria-live="polite">${players}</output>
          <button class="icon-btn" data-act="more" aria-label="More players" ${players >= 30 ? 'disabled' : ''}>+</button>
        </div>
        <p class="hint">So we only deal cards you have enough bodies for.</p>
      </section>

      <section class="field">
        <h2 class="label" id="len-l">Length</h2>
        <div class="segmented" role="radiogroup" aria-labelledby="len-l">
          ${Object.entries(LENGTHS).map(([k, l]) => `<button role="radio" aria-checked="${k === length}" data-length="${k}">${l.label}<small>${l.rounds}</small></button>`).join('')}
        </div>
        <p class="hint">${plan.total} rounds: ${each} each.${plan.capped ? ' That\'s every specimen we have.' : ''}</p>
      </section>

      <section class="field">
        <h2 class="label" id="time-l">Performance time</h2>
        <div class="segmented" role="radiogroup" aria-labelledby="time-l">
          ${TIMES.map(t => `<button role="radio" aria-checked="${t === seconds}" data-seconds="${t}">${t}s</button>`).join('')}
        </div>
      </section>

      <section class="field toggles">
        <label class="toggle"><span><b>Sloppy seconds</b><small>If a team fails, the next team can steal a point.</small></span>
          <input type="checkbox" data-act="steals" ${steals ? 'checked' : ''}><i aria-hidden="true"></i></label>
        <label class="toggle"><span><b>Sound</b><small>Quiet cues and vibration.</small></span>
          <input type="checkbox" data-act="sound" ${sound ? 'checked' : ''}><i aria-hidden="true"></i></label>
      </section>

      <div class="sticky-foot">
        <button class="btn primary big" data-act="start" ${plan.total ? '' : 'disabled'}>Start the game</button>
      </div>
    </main>`

    $$('[data-team]', root).forEach(inp => {
      inp.addEventListener('input', () => { teams[+inp.dataset.team] = inp.value })
      inp.addEventListener('focus', () => inp.select())
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur() })
    })
    $$('[data-remove]', root).forEach(b => b.addEventListener('click', () => { teams.splice(+b.dataset.remove, 1); draw() }))
    $$('[data-length]', root).forEach(b => b.addEventListener('click', () => { length = b.dataset.length; draw() }))
    $$('[data-seconds]', root).forEach(b => b.addEventListener('click', () => { seconds = +b.dataset.seconds; draw() }))
  }
  root.addEventListener('change', onToggle)

  function onToggle(e) {
    if (e.target.dataset.act === 'steals') steals = e.target.checked
    if (e.target.dataset.act === 'sound') { sound = e.target.checked; setSound(sound) }
  }

  root.onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'back') go('')
    if (act === 'add') {
      teams.push(SPARE_NAMES.find(n => !teams.includes(n)) || `Team ${teams.length + 1}`)
      players = Math.max(players, teams.length * 2)
      draw()
    }
    if (act === 'fewer') { players = Math.max(teams.length * 2, players - 1); draw() }
    if (act === 'more') { players = Math.min(30, players + 1); draw() }
    if (act === 'start') start()
  }

  function start() {
    unlockAudio()
    const names = teams.map((t, i) => t.trim() || SPARE_NAMES[i] || `Team ${i + 1}`)
    const settings = { ...DEFAULT_SETTINGS, teams: names, players, length, seconds, steals, sound }
    store.saveSettings(settings)
    setSound(sound)
    store.saveGame(newGame(settings))
    go('play')
  }

  draw()
  return () => { root.onclick = null; root.removeEventListener('change', onToggle) }
}
