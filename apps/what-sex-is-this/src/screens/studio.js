// Content Studio: a working view of every specimen card, for editing and
// playtesting the collection. Not linked from the game beyond a quiet footer
// link, and it shows everything, so keep it away from players.
import { ALL, VALIDATION, byId, illustrationFile, categoryLabel, performanceFor, ASSET_INDEX } from '../lib/content.js'
import { CATEGORIES, DIFFICULTIES, LEVELS } from '../lib/taxonomy.js'
import { validateSpecimen } from '../lib/validate.js'
import { judgeGuess } from '../lib/match.js'
import { store } from '../lib/store.js'
import { esc, $, $$, performers, plate, bindArt, sciName } from '../lib/ui.js'

export function render(root, [param], go) {
  document.body.dataset.screen = 'studio'
  if (param === 'import') return importer(root, go)
  if (param && byId[param]) return detail(root, byId[param], go)
  return index(root, go)
}

const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0)

function index(root, go) {
  const stats = store.stats()
  const notes = store.notes()
  const live = ALL.filter(s => s.status !== 'retired')
  const filters = JSON.parse(sessionStorage.getItem('wsit.studioFilter') || '{}')

  const count = (k, v) => live.filter(s => s[k] === v).length
  const missingArt = live.filter(s => !illustrationFile(s)).length
  const unverified = live.filter(s => s.verification?.status !== 'verified').length
  const withErrors = live.filter(s => VALIDATION[s.id].errors.length).length
  const perf = n => live.filter(s => (n === 3 ? s.performance.performers >= 3 : s.performance.performers === n)).length

  const rows = ALL.filter(s => {
    if (filters.category && s.category !== filters.category) return false
    if (filters.status && s.status !== filters.status) return false
    if (filters.art === 'missing' && illustrationFile(s)) return false
    if (filters.issues === 'errors' && !VALIDATION[s.id].errors.length) return false
    return true
  })

  const sel = (name, opts) => `<select data-filter="${name}"><option value="">All</option>${opts.map(([v, l]) => `<option value="${v}" ${filters[name] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`

  root.innerHTML = `<main class="studio">
    <header class="studio-bar">
      <a href="#/" class="quiet-link">← Game</a>
      <h1>Content studio</h1>
      <a href="#/studio/import" class="studio-btn">Test a record</a>
    </header>

    <section class="studio-summary">
      <div class="stat"><b>${live.length}</b><span>specimens</span></div>
      <div class="stat ${withErrors ? 'bad' : ''}"><b>${withErrors}</b><span>with errors</span></div>
      <div class="stat ${unverified ? 'warn' : ''}"><b>${unverified}</b><span>unverified</span></div>
      <div class="stat ${missingArt ? 'warn' : ''}"><b>${missingArt}</b><span>missing art</span></div>
      <div class="stat"><b>${count('status', 'approved')}</b><span>approved</span></div>
    </section>

    <section class="studio-dist">
      <div><h2>Categories</h2>${Object.entries(CATEGORIES).map(([k, c]) => bar(c.label, count('category', k), c.target)).join('')}</div>
      <div><h2>Difficulty</h2>${Object.entries(DIFFICULTIES).map(([k, d]) => bar(d.short, count('difficulty', k), Math.round(d.share * live.length))).join('')}
        <h2>Performers</h2>${bar('Solo', perf(1))}${bar('Two', perf(2))}${bar('Three or more', perf(3))}</div>
    </section>

    <section class="studio-filters">
      <label>Category ${sel('category', Object.entries(CATEGORIES).map(([k, c]) => [k, c.label]))}</label>
      <label>Status ${sel('status', [['draft', 'Draft'], ['in-review', 'In review'], ['approved', 'Approved'], ['retired', 'Retired']])}</label>
      <label>Art ${sel('art', [['missing', 'Missing']])}</label>
      <label>Issues ${sel('issues', [['errors', 'Errors only']])}</label>
    </section>

    <div class="table-wrap">
    <table class="studio-table">
      <thead><tr><th>No.</th><th>Card</th><th>Organism</th><th>Cat.</th><th>Diff.</th><th title="Performers">Perf.</th><th>Status</th><th>Science</th><th>Art</th><th>Issues</th><th title="Plays / solved / skipped">Playtest</th></tr></thead>
      <tbody>${rows.map(s => {
        const v = VALIDATION[s.id]
        const st = stats[s.id] || {}
        const solved = (st.blind || 0) + (st.clue || 0) + (st.choice || 0)
        const n = notes[s.id]
        return `<tr data-id="${s.id}" tabindex="0">
          <td>${s.id}</td>
          <td><b>${esc(s.title)}</b>${n?.rating ? ` <span class="rating">${'★'.repeat(n.rating)}</span>` : ''}</td>
          <td>${esc(s.commonName)}<br><small>${sciName(s)}</small></td>
          <td>${esc(categoryLabel(s.category))}</td>
          <td>${esc(DIFFICULTIES[s.difficulty]?.short || s.difficulty)}</td>
          <td>${s.performance.performers}${s.performance.maxPerformers === null ? '+' : s.performance.maxPerformers ? '–' + s.performance.maxPerformers : ''}${s.alternativePerformance ? `<small>/${s.alternativePerformance.performers}</small>` : ''}</td>
          <td><span class="pill ${s.status}">${esc(s.status)}</span></td>
          <td><span class="pill ${s.verification?.status}">${esc(s.verification?.status)}</span></td>
          <td>${illustrationFile(s) ? '<span class="pill ok">✓</span>' : '<span class="pill missing">missing</span>'}</td>
          <td>${v.errors.length ? `<span class="pill bad">${v.errors.length} err</span>` : ''} ${v.warnings.length ? `<span class="pill warnc">${v.warnings.length}</span>` : ''}</td>
          <td>${st.plays ? `${st.plays} · ${pct(solved, st.plays)}%` : '–'}${st.skipped ? ` · ${st.skipped} skip` : ''}</td>
        </tr>`
      }).join('')}</tbody>
    </table>
    </div>

    <section class="studio-tools">
      <h2>This phone</h2>
      <p>${Object.keys(store.discovered()).length} specimens discovered in the collection. Playtest numbers come from games played on this device.</p>
      <div class="studio-row">
        <button class="studio-btn" data-act="unlock">Mark all as discovered</button>
        <button class="studio-btn" data-act="forget">Forget discoveries</button>
        <button class="studio-btn" data-act="clearstats">Clear playtest numbers</button>
      </div>
      <p class="hint">Assets found: ${ASSET_INDEX.specimens.length} illustrations, ${ASSET_INDEX.brand.length} brand files, ${ASSET_INDEX.audio.length} sounds.</p>
    </section>
  </main>`

  root.onclick = e => {
    const row = e.target.closest('tr[data-id]')
    if (row) return go(`studio/${row.dataset.id}`)
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'unlock') { ALL.forEach(s => store.discover(s.id)); index(root, go) }
    if (act === 'forget') { store.forgetDiscoveries(); index(root, go) }
    if (act === 'clearstats') { store.clearStats(); index(root, go) }
  }
  root.onkeydown = e => {
    const row = e.target.closest('tr[data-id]')
    if (row && e.key === 'Enter') go(`studio/${row.dataset.id}`)
  }
  $$('[data-filter]', root).forEach(s => s.addEventListener('change', () => {
    filters[s.dataset.filter] = s.value || undefined
    sessionStorage.setItem('wsit.studioFilter', JSON.stringify(filters))
    index(root, go)
  }))
  return () => { root.onclick = null; root.onkeydown = null }
}

function bar(label, n, target) {
  const max = Math.max(n, target || n, 1)
  return `<div class="dist-row"><span>${esc(label)}</span><span class="dist-bar"><i style="width:${(n / max) * 100}%"></i>${target != null ? `<em style="left:${(target / max) * 100}%"></em>` : ''}</span><b>${n}${target != null ? `<small>/${target}</small>` : ''}</b></div>`
}

// Card previews, all at phone width.
function previews(s) {
  const cardPreview = (p, label) => `<div class="preview">
    <p class="preview-label">${label}</p>
    <div class="phone dark"><article class="perf-card">
      ${performers(p.performers, { alternative: label.startsWith('Alt'), max: p.maxPerformers })}
      <h1 class="card-title">${esc(s.title)}</h1>
      <ol class="instructions">${p.instructions.map(l => `<li>${esc(l)}</li>`).join('')}</ol>
      ${(p.restrictions || s.performance.restrictions || []).map(r => `<p class="restriction">${esc(r)}</p>`).join('')}
    </article></div>
  </div>`
  return `<div class="previews">
    ${cardPreview(s.performance, 'Performance card')}
    ${s.alternativePerformance ? cardPreview(s.alternativePerformance, `Alternative (${s.alternativePerformance.performers})`) : ''}
    <div class="preview">
      <p class="preview-label">Clue and multiple choice</p>
      <div class="phone dark guess">
        <aside class="clue"><span class="kicker">Clue</span><p>${esc(s.clue)}</p></aside>
        <div class="choices">${s.multipleChoice.map(o => `<span class="choice ${o === s.answer ? 'is-answer' : ''}">${esc(o)}</span>`).join('')}</div>
      </div>
    </div>
    <div class="preview wide">
      <p class="preview-label">Reveal</p>
      <div class="phone paper">${plate(s, { result: `<section class="result"><p class="result-card">Performed as “${esc(s.title)}”</p><p class="result-line"><b>The Birds</b> got it. 3 points, going in blind.</p></section>` })}</div>
    </div>
  </div>`
}

function detail(root, s, go, { draftMode = false } = {}) {
  const v = draftMode ? validateSpecimen(s) : VALIDATION[s.id]
  const idx = ALL.findIndex(x => x.id === s.id)
  const prev = ALL[idx - 1]
  const next = ALL[idx + 1]
  const st = store.stats()[s.id] || {}
  const note = store.notes()[s.id] || {}
  const solved = (st.blind || 0) + (st.clue || 0) + (st.choice || 0)
  const fits = [4, 5, 6].map(n => {
    const p = performanceFor(s, n)
    return `${n} players: ${p ? (p.alternative ? `alternative (${p.performers})` : `main (${p.performers})`) : 'excluded'}`
  })
  const il = s.illustration || {}
  const file = draftMode ? null : illustrationFile(s)

  const html = `<main class="studio detail">
    <header class="studio-bar">
      <a href="#/studio" class="quiet-link">← All specimens</a>
      <h1>${esc(s.id)} · ${esc(s.title)}</h1>
      <span class="studio-nav">${!draftMode && prev ? `<a href="#/studio/${prev.id}" class="studio-btn" aria-label="Previous">‹</a>` : ''}${!draftMode && next ? `<a href="#/studio/${next.id}" class="studio-btn" aria-label="Next">›</a>` : ''}</span>
    </header>

    <section class="meta-grid">
      <div><span>Organism</span><b>${esc(s.commonName)}</b> <small>${sciName(s)} (${esc(s.taxonRank || '?')})</small></div>
      <div><span>Category</span>${esc(categoryLabel(s.category))}</div>
      <div><span>Difficulty</span>${esc(DIFFICULTIES[s.difficulty]?.label || s.difficulty)}</div>
      <div><span>Status</span><span class="pill ${s.status}">${esc(s.status)}</span> <span class="pill ${s.verification?.status}">${esc(s.verification?.status)}</span></div>
      <div><span>Themes</span>${esc((s.themes || []).join(', '))}</div>
      <div><span>Packs</span>${esc((s.packs || []).join(', '))}</div>
      <div><span>Deals to</span>${fits.join('<br>')}</div>
      <div><span>Origin</span>${esc(s.origin || '–')}</div>
    </section>

    ${v.errors.length || v.warnings.length ? `<section class="issues">
      ${v.errors.map(e => `<p class="issue bad">✖ ${esc(e)}</p>`).join('')}
      ${v.warnings.map(w => `<p class="issue warnc">• ${esc(w)}</p>`).join('')}
    </section>` : '<section class="issues"><p class="issue ok">No issues.</p></section>'}

    ${previews(s)}

    <section class="panel">
      <h2>Answer tester</h2>
      <p class="hint">Type what a team might say. Accepted: ${esc([s.answer, ...(s.acceptedAnswers || [])].join(' · '))}</p>
      <form class="tester"><input placeholder="e.g. angler fsh" autocomplete="off"><button class="studio-btn">Test</button></form>
      <ul class="tester-log"></ul>
    </section>

    ${draftMode ? '' : `<section class="panel two">
      <div>
        <h2>Playtest</h2>
        ${st.plays ? `<ul class="kv">
          <li><span>Played</span><b>${st.plays}</b></li>
          <li><span>${LEVELS.blind.name}</span><b>${st.blind || 0}</b></li>
          <li><span>${LEVELS.clue.name}</span><b>${st.clue || 0}</b></li>
          <li><span>${LEVELS.choice.name}</span><b>${st.choice || 0}</b></li>
          <li><span>Stolen</span><b>${st.stolen || 0}</b></li>
          <li><span>Missed</span><b>${st.missed || 0}</b></li>
          <li><span>Skipped</span><b>${st.skipped || 0}</b></li>
          <li><span>Average solve</span><b>${solved ? Math.round((st.solveSeconds || 0) / solved) + 's' : '–'}</b></li>
        </ul>` : '<p class="hint">Not played on this device yet.</p>'}
      </div>
      <div>
        <h2>How well does it work?</h2>
        <div class="stars" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map(n => `<button class="star ${note.rating >= n ? 'on' : ''}" data-rate="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div>
        <textarea class="note" placeholder="Playtest notes: funny? performable? too easy?">${esc(note.text || '')}</textarea>
        <p class="hint saved" aria-live="polite"></p>
      </div>
    </section>`}

    <section class="panel">
      <h2>Illustration</h2>
      <p>${file ? `Found <code>assets/specimens/${esc(file)}</code>` : `<span class="pill missing">missing</span> Expected <code>assets/specimens/${esc(il.file || '')}</code>`} · status: ${esc(il.status || '–')}</p>
      <dl class="brief">
        <dt>Composition</dt><dd>${esc(il.composition || '–')}</dd>
        <dt>Must be accurate</dt><dd>${(il.anatomy || []).map(esc).join('<br>') || '–'}</dd>
        <dt>Behaviour</dt><dd>${esc(il.behaviour || '–')}</dd>
        <dt>Framing</dt><dd>${esc(il.orientation || '')}${il.framing ? `. ${esc(il.framing)}` : ''}</dd>
      </dl>
    </section>

    <section class="panel">
      <h2>Sources</h2>
      ${(s.sources || []).length ? `<ol class="sources">${s.sources.map(x => `<li>${esc(x.citation)} <span class="pill ${x.status === 'checked' ? 'ok' : 'warnc'}">${esc(x.status)}</span></li>`).join('')}</ol>` : '<p class="hint">None listed.</p>'}
      ${s.verification?.notes ? `<p class="hint">${esc(s.verification.notes)}</p>` : ''}
    </section>

    <details class="panel"><summary>Raw record</summary><pre>${esc(JSON.stringify(s, null, 2))}</pre></details>
  </main>`

  root.innerHTML = html
  if (!draftMode) bindArt(root, [s])
  wireDetail(root, s, draftMode)
  return () => { root.onclick = null }
}

function wireDetail(root, s, draftMode) {
  const form = $('.tester', root)
  const log = $('.tester-log', root)
  form.addEventListener('submit', e => {
    e.preventDefault()
    const input = $('input', form)
    const text = input.value
    if (!text.trim()) return
    const v = judgeGuess(s, text)
    const label = { correct: `✓ correct (matched “${v.matched}”${v.distance ? `, ${v.distance} typo${v.distance > 1 ? 's' : ''}` : ''})`, near: `≈ near miss: “${v.response}”`, wrong: '✖ wrong' }[v.result]
    log.insertAdjacentHTML('afterbegin', `<li class="${v.result}"><b>${esc(text)}</b> ${esc(label)}</li>`)
    input.value = ''
  })
  if (draftMode) return
  root.onclick = e => {
    const star = e.target.closest('[data-rate]')
    if (star) {
      const rating = +star.dataset.rate
      store.saveNote(s.id, { rating })
      $$('[data-rate]', root).forEach(b => b.classList.toggle('on', +b.dataset.rate <= rating))
      $('.saved', root).textContent = 'Saved on this device.'
    }
  }
  const ta = $('.note', root)
  let t
  ta.addEventListener('input', () => {
    clearTimeout(t)
    t = setTimeout(() => { store.saveNote(s.id, { text: ta.value }); $('.saved', root).textContent = 'Saved on this device.' }, 400)
  })
}

// Paste a record (e.g. fresh from the editorial studio) to validate and
// preview it before it goes into content/specimens.
function importer(root, go) {
  const last = sessionStorage.getItem('wsit.importDraft') || ''
  root.innerHTML = `<main class="studio">
    <header class="studio-bar">
      <a href="#/studio" class="quiet-link">← All specimens</a>
      <h1>Test a record</h1>
      <span></span>
    </header>
    <section class="panel">
      <p>Paste a specimen record (JSON) to check it and preview it. Nothing is saved to the game: to add it, save it as <code>content/specimens/&lt;id&gt;-&lt;slug&gt;.json</code>.</p>
      <textarea class="paste" spellcheck="false" placeholder='{ "id": "031", "slug": "…", … }'>${esc(last)}</textarea>
      <div class="studio-row"><button class="studio-btn" data-act="check">Check and preview</button></div>
      <p class="paste-error issue bad" hidden></p>
    </section>
    <div class="paste-out"></div>
  </main>`
  const run = () => {
    const text = $('.paste', root).value
    sessionStorage.setItem('wsit.importDraft', text)
    const errEl = $('.paste-error', root)
    errEl.hidden = true
    let rec
    try { rec = JSON.parse(text) } catch (e) { errEl.textContent = `Not valid JSON: ${e.message}`; errEl.hidden = false; return }
    const v = validateSpecimen(rec)
    if (v.errors.length && (!rec.performance || !rec.reveal || !rec.multipleChoice)) {
      errEl.innerHTML = v.errors.map(esc).join('<br>')
      errEl.hidden = false
      return
    }
    const out = $('.paste-out', root)
    const holder = document.createElement('div')
    detail(holder, rec, go, { draftMode: true })
    out.replaceChildren(...holder.firstElementChild.children)
    out.querySelector('.studio-bar')?.remove()
  }
  root.onclick = e => { if (e.target.closest('[data-act="check"]')) run() }
  if (last) run()
  return () => { root.onclick = null }
}
