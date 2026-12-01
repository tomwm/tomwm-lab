// Fixed vocabularies used by the content format. Adding a category or pack is
// a content decision: add it here and document it in CONTENT.md.

export const CATEGORIES = {
  mammals: { label: 'Mammals', target: 6 },
  marine: { label: 'Marine life', target: 6 },
  insects: { label: 'Insects & arachnids', target: 6 },
  birds: { label: 'Birds', target: 4 },
  plants: { label: 'Plants & fungi', target: 4 },
  reptiles: { label: 'Reptiles & amphibians', target: 4 },
}

export const DIFFICULTIES = {
  easy: { label: 'Easy to recognise', short: 'Easy', share: 0.3 },
  moderate: { label: 'Moderately challenging', short: 'Moderate', share: 0.4 },
  obscure: { label: 'Unusual or obscure', short: 'Obscure', share: 0.3 },
}

// Editorial workflow for a record.
export const STATUSES = ['draft', 'in-review', 'approved', 'retired']

// Scientific verification of the reveal text and sources.
export const VERIFICATION = ['unverified', 'partially-verified', 'verified']

export const ILLUSTRATION_STATUSES = ['not-started', 'commissioned', 'in-progress', 'delivered', 'approved']

export const POINTS = { blind: 3, clue: 2, choice: 1, steal: 1 }

export const LEVELS = {
  blind: { points: 3, name: 'Going in blind' },
  clue: { points: 2, name: 'A little foreplay' },
  choice: { points: 1, name: 'Desperate measures' },
}
