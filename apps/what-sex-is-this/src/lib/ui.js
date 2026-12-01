// Shared markup: escaping, small icons, the specimen plate and its placeholder.
import { illustrationUrl, italicName, categoryLabel, brandUrl } from './content.js'

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export const $ = (sel, root = document) => root.querySelector(sel)
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight']
export const numberWord = n => NUMBERS[n] || String(n)

export function announce(text) {
  const el = document.getElementById('announcer')
  if (!el) return
  el.textContent = ''
  requestAnimationFrame(() => { el.textContent = text })
}

const PERSON = '<svg class="person" viewBox="0 0 12 20" aria-hidden="true"><circle cx="6" cy="3.6" r="3.1"/><path d="M1 20v-6.5C1 10 3 8.4 6 8.4s5 1.6 5 5.1V20z"/></svg>'

export function performers(n, { alternative = false, max } = {}) {
  const ranged = max === null || (max != null && max > n)
  let label = n === 1 ? 'Solo performance' : `${numberWord(n)} performers`
  if (max === null) label = `${numberWord(n)} or more performers`
  else if (ranged) label = `${numberWord(n)} or ${numberWord(max).toLowerCase()} performers`
  const icons = PERSON.repeat(Math.min(n, 6)) + (ranged ? '<span class="more" aria-hidden="true">+</span>' : '')
  return `<div class="performers" aria-label="${label}">${icons}<span>${label}${alternative ? ' <em>(short-handed version)</em>' : ''}</span></div>`
}

export function wordmark(cls = '') {
  const url = brandUrl('wordmark')
  if (url) return `<h1 class="wordmark ${cls}"><img src="${url}" alt="What Sex Is This?"></h1>`
  return `<h1 class="wordmark ${cls}"><span>What</span><span>Sex</span><span>Is This?</span></h1>`
}

// Italicise the Latin words of a genus or species name, not "spp." or "×".
export const sciName = s => {
  if (!italicName(s)) return esc(s.scientificName)
  return s.scientificName.split(/(\s+)/).map(w => (/^(spp?\.|×|x|var\.|subsp\.|\s+)$/.test(w) ? esc(w) : `<i>${esc(w)}</i>`)).join('')
}

const ROMAN = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
export function roman(n) {
  let out = ''
  for (const [v, r] of ROMAN) while (n >= v) { out += r; n -= v }
  return out
}

// Neutral placeholder: an engraved-style frame with the specimen's number and
// Latin name. Deliberately not a drawing of the organism.
export function placeholderArt(s) {
  return `<div class="art-placeholder" aria-hidden="true">
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid meet">
      <defs>
        <pattern id="hatch-${s.id}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" stroke-width="0.5" opacity="0.18"/>
        </pattern>
      </defs>
      <rect x="10" y="10" width="280" height="380" fill="none" stroke="currentColor" stroke-width="0.8" opacity="0.5"/>
      <rect x="16" y="16" width="268" height="368" fill="none" stroke="currentColor" stroke-width="0.4" opacity="0.5"/>
      <ellipse cx="150" cy="190" rx="96" ry="128" fill="url(#hatch-${s.id})"/>
      <ellipse cx="150" cy="190" rx="96" ry="128" fill="none" stroke="currentColor" stroke-width="0.8" opacity="0.55"/>
      <ellipse cx="150" cy="190" rx="90" ry="122" fill="none" stroke="currentColor" stroke-width="0.4" opacity="0.45"/>
      <text x="150" y="182" text-anchor="middle" class="ph-num">Pl. ${roman(parseInt(s.id, 10))}</text>
      <text x="150" y="206" text-anchor="middle" class="ph-note">Plate in preparation</text>
      <text x="150" y="360" text-anchor="middle" class="ph-latin">${esc(s.scientificName)}</text>
    </svg>
  </div>`
}

export function artFigure(s, { cls = '' } = {}) {
  const url = illustrationUrl(s)
  if (!url) return `<figure class="art ${cls}">${placeholderArt(s)}</figure>`
  return `<figure class="art ${cls}"><img src="${url}" alt="Illustration of the ${esc(s.commonName.toLowerCase())}, ${esc(s.scientificName)}" decoding="async" data-art></figure>`
}

// If an illustration file fails to load, fall back to the placeholder.
export function bindArt(root, specimens) {
  $$('img[data-art]', root).forEach((img, i) => {
    img.addEventListener('error', () => {
      const s = specimens[i] || specimens[0]
      img.closest('figure').innerHTML = placeholderArt(s)
    }, { once: true })
  })
}

// The natural-history page used by the reveal, the collection and the studio.
export function plate(s, { result = '', footer = '' } = {}) {
  const r = s.reveal
  const provisional = s.verification?.status !== 'verified'
  return `<article class="plate">
    <header class="plate-head">
      <span>Specimen No. ${esc(s.id)}</span>
      <span>${esc(categoryLabel(s.category))}</span>
    </header>
    ${artFigure(s)}
    <div class="plate-names">
      <h2 class="plate-common" tabindex="-1">${esc(s.commonName)}</h2>
      <p class="plate-sci">${sciName(s)}</p>
    </div>
    <hr class="rule">
    <p class="plate-text">${esc(r.explanation)}</p>
    ${r.facts?.length ? `<ul class="plate-facts">${r.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <p class="plate-quip">${esc(r.observation)}</p>
    ${result}
    ${provisional ? '<p class="plate-provisional">Provisional entry. These facts have not yet been checked.</p>' : ''}
    ${footer}
  </article>`
}
