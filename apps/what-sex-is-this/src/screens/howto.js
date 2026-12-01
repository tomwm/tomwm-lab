export function render(root, _p, go) {
  root.innerHTML = `<main class="screen dark howto">
    <header class="bar">
      <button class="icon-btn" data-act="back" aria-label="Back">←</button>
      <h1 class="bar-title">How to play</h1>
      <span></span>
    </header>
    <ol class="steps">
      <li><div><b>Split into teams.</b> Two to four of them. One phone between you.</div></li>
      <li><div><b>The performer reads the card. Secretly.</b> It describes how some organism gets laid. It doesn't say which one.</div></li>
      <li><div><b>Act it out.</b> No talking, no spelling, no mouthing. Recruit extra performers from any team if the card asks. Nobody knows what you are, including you.</div></li>
      <li><div><b>Your team guesses.</b> Type it in. Wrong guesses cost nothing.
        <span class="scoring">
          <span><b>3</b> Going in blind</span>
          <span><b>2</b> A little foreplay <em>(one clue)</em></span>
          <span><b>1</b> Desperate measures <em>(pick from four, one shot)</em></span>
        </span>
      </div></li>
      <li><div><b>Sloppy seconds.</b> Fail, and the next team can steal a point.</div></li>
      <li><div><b>The reveal.</b> Find out what you just did. Read it aloud. Be appalled.</div></li>
    </ol>
    <p class="rules-small">Everything is mimed. Nobody touches anybody, nobody takes anything off. Don't want to do a card? Skip it, no questions asked.</p>
    <div class="sticky-foot"><button class="btn primary big" data-act="setup">Got it. Let's play</button></div>
  </main>`
  root.onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'back') go('')
    if (act === 'setup') go('setup')
  }
  return () => { root.onclick = null }
}
