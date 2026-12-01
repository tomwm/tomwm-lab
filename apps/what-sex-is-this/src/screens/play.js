// The whole game loop, one phase at a time.
import { store } from '../lib/store.js'
import * as G from '../lib/game.js'
import { byId } from '../lib/content.js'
import { suggest } from '../lib/names.js'
import { cue, setSound, keepAwake } from '../lib/sound.js'
import { LEVELS } from '../lib/taxonomy.js'
import { esc, $, $$, performers, plate, bindArt, announce, numberWord } from '../lib/ui.js'

export function render(root, _p, go) {
  let game = store.game()
  if (!game) { go('setup'); return }
  setSound(game.settings.sound)

  let tick = null
  let menuOpen = false
  const save = () => store.saveGame(game)
  const team = i => game.teams[i]
  const stop = () => { clearInterval(tick); tick = null }

  const onVisible = () => {
    if (document.visibilityState === 'visible' && ['countdown', 'guess'].includes(game.current?.phase)) keepAwake(true)
  }
  document.addEventListener('visibilitychange', onVisible)

  function draw() {
    stop()
    if (game.finished) {
      keepAwake(false)
      return end()
    }
    const phase = game.current.phase
    keepAwake(phase === 'countdown' || phase === 'guess')
    ;({ handoff, card, countdown, guess: guessing, steal, reveal, between })[phase]()
    if (menuOpen) menu()
  }

  // Shared top bar for the dark game screens.
  const bar = (title = '') => `<header class="bar">
    <span class="bar-meta">Round ${game.round + 1} of ${game.totalRounds}</span>
    <span class="bar-title">${title}</span>
    <button class="icon-btn" data-act="menu" aria-label="Game menu" aria-haspopup="dialog">☰</button>
  </header>`

  // ── 1. Pass the phone to a performer ───────────────────────────────────
  function handoff() {
    const t = team(game.current.team)
    root.innerHTML = `<main class="screen dark handoff">
      ${bar()}
      <div class="centre">
        <p class="kicker">Next performance</p>
        <h1 class="team-name" data-focus>${esc(t.name)}</h1>
        <p class="lede">Choose a performer. Give them the phone.</p>
        <p class="warn-eyes"><span aria-hidden="true">◉</span> Everybody else: eyes off the screen.</p>
      </div>
      <div class="sticky-foot">
        <button class="btn primary big" data-act="show">Show me the card</button>
      </div>
    </main>`
  }

  // ── 2. The performance card (performer only) ───────────────────────────
  function card() {
    const s = G.currentSpecimen(game)
    const p = G.currentPerformance(game)
    const extra = p.performers - 1
    root.innerHTML = `<main class="screen dark card-screen">
      ${bar('<span class="eyes-only">Performer only</span>')}
      <article class="perf-card">
        ${performers(p.performers, { alternative: p.alternative, max: p.maxPerformers })}
        <h1 class="card-title" data-focus>${esc(s.title)}</h1>
        <ol class="instructions">${p.instructions.map(l => `<li>${esc(l)}</li>`).join('')}</ol>
        ${recruitNote(p)}
        ${(p.restrictions || []).map(r => `<p class="restriction">${esc(r)}</p>`).join('')}
        <p class="rules-line">No talking. No spelling. No mouthing. You don't know what you are either.</p>
      </article>
      <div class="sticky-foot">
        <button class="btn primary big" data-act="ready">Ready. Start the clock</button>
        <button class="btn link" data-act="skip">Skip this card</button>
      </div>
    </main>`
  }

  function recruitNote(p) {
    const extra = p.performers - 1
    const open = p.maxPerformers === null
    const optional = p.maxPerformers != null && p.maxPerformers > p.performers
    if (extra <= 0 && !open && !optional) return ''
    let text
    if (extra > 0) text = `Recruit ${open ? 'at least ' : ''}${numberWord(extra).toLowerCase()} more performer${extra > 1 ? 's' : ''} from any team and show them this card.${open ? ' The more the merrier.' : ''}`
    else text = open ? 'Recruit as many extra performers as you like from any team.' : `If you like, recruit up to ${numberWord(p.maxPerformers - 1).toLowerCase()} more performer${p.maxPerformers - 1 > 1 ? 's' : ''} from any team.`
    return `<p class="recruit">${text} Leave at least one of your team to guess.</p>`
  }

  // ── 3. Three seconds to hand the phone to the guessers ─────────────────
  function countdown() {
    const c = game.current
    root.innerHTML = `<main class="screen dark countdown">
      <div class="centre">
        <p class="lede">Hand the phone to</p>
        <h1 class="team-name" data-focus>${esc(team(c.team).name)}</h1>
        <p class="count" aria-hidden="true">3</p>
        <p class="lede muted">Performers: places, please.</p>
      </div>
    </main>`
    const el = $('.count', root)
    const step = () => {
      const left = c.startsAt - Date.now()
      if (left <= 0) {
        G.beginGuessing(game)
        save()
        cue('go')
        return draw()
      }
      el.textContent = Math.ceil(left / 1000)
    }
    step()
    tick = setInterval(step, 100)
  }

  // ── 4. Guessing, while the performance happens ─────────────────────────
  function guessing() {
    const c = game.current
    const s = G.currentSpecimen(game)
    const lvl = LEVELS[c.level]
    if (Date.now() >= c.endsAt) return timeUp()

    const wrong = c.guesses.filter(g => g.result !== 'correct' && g.level !== 'choice')
    const options = c.options.filter(o => !c.eliminated.includes(o))
    root.innerHTML = `<main class="screen dark guess">
      <div class="time-track" aria-hidden="true"><div class="time-fill"></div></div>
      ${bar(`<span class="timer" role="timer" aria-label="Time left">--</span>`)}
      <div class="guess-head">
        <p class="kicker">${esc(team(c.team).name)}, what are they?</p>
        <p class="pips" aria-label="${lvl.points} points available">${'<i class="on"></i>'.repeat(lvl.points)}${'<i></i>'.repeat(3 - lvl.points)}<span>${lvl.points} point${lvl.points > 1 ? 's' : ''} · ${lvl.name}</span></p>
      </div>
      ${c.level !== 'blind' ? `<aside class="clue"><span class="kicker">Clue</span><p>${esc(s.clue)}</p></aside>` : ''}
      ${c.level === 'choice' ? `
        <h1 class="choice-head" data-focus>Pick one. You get one shot.</h1>
        <div class="choices" role="radiogroup" aria-label="Four possible answers">
          ${options.map(o => `<button class="choice" role="radio" aria-checked="false" data-choice="${esc(o)}">${esc(o)}</button>`).join('')}
        </div>
        <button class="btn primary big" data-act="lock" disabled>Lock it in</button>
      ` : `
        <form class="guess-form" autocomplete="off">
          <label class="sr-only" for="g">Your guess</label>
          <input id="g" class="guess-input" placeholder="Type a guess…" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" data-focus>
          <button class="btn primary" type="submit">Guess</button>
        </form>
        <div class="suggestions" aria-label="Suggestions"></div>
        <p class="feedback" aria-live="assertive"></p>
      `}
      ${wrong.length ? `<ul class="wrong-list" aria-label="Wrong guesses">${wrong.map(g => `<li class="${g.result}">${esc(g.text)}</li>`).join('')}</ul>` : ''}
      <div class="sticky-foot help">
        ${c.level === 'blind' ? '<button class="btn secondary" data-act="clue">Get a clue <small>Drops to 2 points</small></button>' : ''}
        ${c.level === 'clue' ? '<button class="btn secondary" data-act="choice">Desperate measures <small>Four options, 1 point</small></button>' : ''}
        <button class="btn link" data-act="giveup">We give up</button>
      </div>
    </main>`

    const timer = $('.timer', root)
    const fill = $('.time-fill', root)
    const total = game.settings.seconds * 1000
    let warned = c.endsAt - Date.now() <= 10500
    const step = () => {
      const left = Math.max(0, c.endsAt - Date.now())
      const secs = Math.ceil(left / 1000)
      timer.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
      fill.style.transform = `scaleX(${left / total})`
      root.querySelector('.guess')?.classList.toggle('hurry', secs <= 10)
      if (!warned && left <= 10000) {
        warned = true
        cue('warning')
        announce('Ten seconds left')
      }
      if (left <= 0) timeUp()
    }
    step()
    tick = setInterval(step, 200)

    const form = $('.guess-form', root)
    if (form) {
      const input = $('.guess-input', root)
      const box = $('.suggestions', root)
      const fb = $('.feedback', root)
      const submit = text => {
        if (!text.trim()) return
        const v = G.guess(game, text)
        save()
        if (v.result === 'correct') {
          cue('correct')
          return draw()
        }
        cue('wrong')
        input.value = ''
        box.innerHTML = ''
        // Re-render the wrong list without losing focus or the keyboard.
        const list = c.guesses.filter(g => g.result !== 'correct' && g.level !== 'choice')
        let ul = $('.wrong-list', root)
        if (!ul) {
          ul = document.createElement('ul')
          ul.className = 'wrong-list'
          ul.setAttribute('aria-label', 'Wrong guesses')
          fb.after(ul)
        }
        ul.innerHTML = list.map(g => `<li class="${g.result}">${esc(g.text)}</li>`).join('')
        fb.textContent = v.result === 'near' ? v.response : pickNope(list.length)
        fb.className = `feedback ${v.result} flash`
        input.focus()
      }
      form.addEventListener('submit', e => { e.preventDefault(); submit(input.value) })
      input.addEventListener('input', () => {
        const list = suggest(input.value)
        box.innerHTML = list.map(n => `<button type="button" class="chip" data-suggest="${esc(n)}">${esc(n)}</button>`).join('')
      })
      // pointerdown so the keyboard doesn't close before the tap lands
      box.addEventListener('pointerdown', e => {
        const b = e.target.closest('[data-suggest]')
        if (!b) return
        e.preventDefault()
        submit(b.dataset.suggest)
      })
      box.addEventListener('click', e => {
        const b = e.target.closest('[data-suggest]')
        if (b && e.detail === 0) submit(b.dataset.suggest) // keyboard activation
      })
    }

    let picked = null
    $$('[data-choice]', root).forEach(b => b.addEventListener('click', () => {
      picked = b.dataset.choice
      $$('[data-choice]', root).forEach(x => x.setAttribute('aria-checked', String(x === b)))
      $('[data-act="lock"]', root).disabled = false
    }))
    const lock = $('[data-act="lock"]', root)
    if (lock) lock.onclick = () => {
      if (!picked) return
      const ok = G.choose(game, picked)
      save()
      cue(ok ? 'correct' : 'wrong')
      draw()
    }
  }

  const NOPES = ['Nope.', 'No.', 'Not that.', 'Keep going.', 'Afraid not.', 'Colder.', 'Nature disagrees.']
  const pickNope = n => NOPES[(n - 1) % NOPES.length]

  function timeUp() {
    if (game.current.phase !== 'guess') return
    stop()
    G.timeUp(game)
    save()
    cue('timeup')
    announce('Time is up')
    draw()
  }

  // ── 5. Sloppy seconds ─────────────────────────────────────────────────
  function steal() {
    const c = game.current
    const options = c.options.filter(o => !c.eliminated.includes(o))
    const why = { time: 'Time\'s up.', 'wrong-choice': 'Wrong answer.', 'gave-up': `${esc(team(c.team).name)} gave up.` }[c.failReason] || ''
    root.innerHTML = `<main class="screen dark steal">
      ${bar()}
      <p class="kicker accent">${why}</p>
      <h1 class="big-head" data-focus>Sloppy seconds</h1>
      <p class="lede"><b>${esc(team(c.stealTeam).name)}</b>, grab the phone. One guess. One point.</p>
      <div class="choices" role="radiogroup" aria-label="Possible answers">
        ${options.map(o => `<button class="choice" role="radio" aria-checked="false" data-choice="${esc(o)}">${esc(o)}</button>`).join('')}
      </div>
      <div class="sticky-foot">
        <button class="btn primary big" data-act="steal" disabled>Lock it in</button>
        <button class="btn link" data-act="pass">No idea. Show us</button>
      </div>
    </main>`
    let picked = null
    $$('[data-choice]', root).forEach(b => b.addEventListener('click', () => {
      picked = b.dataset.choice
      $$('[data-choice]', root).forEach(x => x.setAttribute('aria-checked', String(x === b)))
      $('[data-act="steal"]', root).disabled = false
    }))
    $('[data-act="steal"]', root).onclick = () => {
      if (!picked) return
      G.steal(game, picked)
      save()
      cue(game.current.outcome === 'stolen' ? 'correct' : 'wrong')
      draw()
    }
  }

  // ── 6. The reveal ─────────────────────────────────────────────────────
  function reveal() {
    const c = game.current
    const s = G.currentSpecimen(game)
    root.innerHTML = `<main class="screen paper reveal">
      ${plate(s, { result: resultBlock(c, s) })}
      <div class="sticky-foot paper-foot">
        <button class="btn ink big" data-act="between">Scores & next round</button>
      </div>
    </main>`
    bindArt(root, [s])
    $('.plate-common', root)?.setAttribute('data-focus', '')
  }

  function resultBlock(c, s) {
    const who = esc(team(c.team).name)
    let headline
    if (['blind', 'clue', 'choice'].includes(c.outcome)) {
      headline = `<b>${who}</b> got it. ${c.points} point${c.points > 1 ? 's' : ''}, ${esc(LEVELS[c.outcome].name.toLowerCase())}.`
    } else if (c.outcome === 'stolen') {
      headline = `Stolen by <b>${esc(team(c.stealTeam).name)}</b>. 1 point.`
    } else {
      const reason = { time: 'Time ran out.', 'wrong-choice': 'Wrong final answer.', 'gave-up': `${who} gave up.` }[c.failReason] || ''
      headline = `${reason} Nobody got it.`
    }
    if (c.overruled) headline = `Overruled. <b>${who}</b> take ${c.points} point${c.points > 1 ? 's' : ''}.`
    const canOverrule = !c.overruled && c.scoringTeam !== c.team && c.failReason !== 'wrong-choice'
    return `<section class="result">
      <p class="result-card">Performed as “${esc(s.title)}”</p>
      <p class="result-line">${headline}</p>
      ${canOverrule ? `<button class="btn link small" data-act="overrule">We said it. Give ${who} the points</button>` : ''}
    </section>`
  }

  // ── 7. Between rounds ─────────────────────────────────────────────────
  function between() {
    const c = game.current
    const left = G.roundsLeft(game)
    const next = (c.team + 1) % game.teams.length
    const lead = Math.max(...game.teams.map(t => t.score))
    const scorer = c.scoringTeam != null ? `+${c.points} ${esc(team(c.scoringTeam).name)}` : 'No points this round'
    root.innerHTML = `<main class="screen dark between">
      ${bar()}
      <p class="kicker">${esc(byId[c.id].commonName)}</p>
      <h1 class="big-head" data-focus>${scorer}</h1>
      ${scoreTable(lead)}
      <div class="next">
        ${left > 0
          ? `<p class="lede">Next up: <b>${esc(team(next).name)}</b></p><p class="muted">${left} round${left > 1 ? 's' : ''} to go</p>`
          : '<p class="lede">That\'s the last round.</p>'}
      </div>
      <div class="sticky-foot">
        <button class="btn primary big" data-act="next">${left > 0 ? 'Next round' : 'Final scores'}</button>
      </div>
    </main>`
  }

  const scoreTable = lead => `<ol class="scores">${G.standings(game).map(t => `
    <li class="${t.score === lead && lead > 0 ? 'leading' : ''}"><span>${esc(t.name)}</span><b>${t.score}</b></li>`).join('')}</ol>`

  // ── 8. The end ────────────────────────────────────────────────────────
  function end() {
    const ranked = G.standings(game)
    const top = ranked[0]?.score ?? 0
    const winners = ranked.filter(t => t.score === top)
    const { lines, tally } = G.summary(game)
    const ids = game.rounds.map(r => r.id)
    store.saveLastGame(ids)
    const headline = !game.rounds.length ? 'Game over' : winners.length > 1 ? 'A draw. How very British.' : `${esc(winners[0].name)} win.`
    root.innerHTML = `<main class="screen dark end">
      <p class="kicker">${game.endedEarly ? 'You\'ve run out of specimens. Nature is spent.' : `${game.rounds.length} rounds`}</p>
      <h1 class="big-head" data-focus>${headline}</h1>
      ${scoreTable(top)}
      <ul class="tally">${tally.map(([k, v]) => `<li><span>${k}</span><b>${v}</b></li>`).join('')}</ul>
      ${lines.length ? `<ul class="summary">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      <div class="stack end-actions">
        <button class="btn primary big" data-act="again">Play again <small>Same teams, new specimens</small></button>
        <button class="btn secondary" data-act="tonight">Browse tonight's specimens</button>
        <button class="btn ghost" data-act="new">New game</button>
      </div>
    </main>`
  }

  // ── Game menu ─────────────────────────────────────────────────────────
  function menu() {
    const lead = Math.max(...game.teams.map(t => t.score))
    const dlg = document.createElement('div')
    dlg.className = 'menu-backdrop'
    dlg.innerHTML = `<div class="menu" role="dialog" aria-modal="true" aria-label="Game menu">
      <h2>Scores</h2>
      ${scoreTable(lead)}
      <label class="toggle"><span><b>Sound</b></span><input type="checkbox" data-act="sound" ${game.settings.sound ? 'checked' : ''}><i aria-hidden="true"></i></label>
      <div class="stack">
        <button class="btn secondary" data-act="close">Back to the game</button>
        <button class="btn ghost" data-act="quit">End this game</button>
      </div>
    </div>`
    root.appendChild(dlg)
    $('[data-act="close"]', dlg).focus()
  }

  // ── Events ────────────────────────────────────────────────────────────
  root.onclick = e => {
    const el = e.target.closest('[data-act]')
    if (e.target.classList.contains('menu-backdrop')) { menuOpen = false; return $('.menu-backdrop', root)?.remove() }
    if (!el) return
    const act = el.dataset.act
    const actions = {
      menu: () => { menuOpen = true; menu() },
      close: () => { menuOpen = false; $('.menu-backdrop', root)?.remove() },
      quit: () => {
        if (el.dataset.confirm) {
          game.finished = true
          game.current = null
          menuOpen = false
          save()
          return draw()
        }
        el.dataset.confirm = '1'
        el.textContent = 'Tap again to end the game'
        el.classList.add('danger')
      },
      show: () => { G.showCard(game); save(); draw() },
      skip: () => { G.skipCard(game); save(); draw() },
      ready: () => { G.ready(game); save(); draw() },
      clue: () => { G.askClue(game); save(); draw() },
      choice: () => { G.askChoice(game); save(); draw() },
      giveup: () => {
        if (!el.dataset.confirm) {
          el.dataset.confirm = '1'
          el.textContent = 'Sure? Tap again'
          return
        }
        G.giveUp(game); save(); cue('timeup'); draw()
      },
      pass: () => { G.steal(game, null); save(); draw() },
      overrule: () => { G.overrule(game); save(); draw() },
      between: () => { G.toBetween(game); save(); draw() },
      next: () => { G.nextRound(game); save(); draw() },
      again: () => {
        game = G.newGame(game.settings)
        save()
        draw()
      },
      tonight: () => go('specimens/tonight'),
      new: () => { store.clearGame(); go('setup') },
    }
    actions[act]?.()
  }
  root.onchange = e => {
    if (e.target.dataset.act === 'sound') {
      game.settings.sound = e.target.checked
      setSound(e.target.checked)
      store.saveSettings({ ...store.settings(), sound: e.target.checked })
      save()
    }
  }
  const onKey = e => { if (e.key === 'Escape' && menuOpen) { menuOpen = false; $('.menu-backdrop', root)?.remove() } }
  document.addEventListener('keydown', onKey)

  draw()
  return () => {
    stop()
    keepAwake(false)
    root.onclick = null
    root.onchange = null
    document.removeEventListener('visibilitychange', onVisible)
    document.removeEventListener('keydown', onKey)
  }
}
