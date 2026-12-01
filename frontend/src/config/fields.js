/** The eight MoE fields, as the gap and alternatives tables name them. */
export const FIELD_NAMES = [
  'Engineering & Technology',
  'Natural & Computational Sciences',
  'Medicine & Health Sciences',
  'Agriculture & Life Sciences',
  'Business & Economics',
  'Social Sciences & Humanities',
  'Law',
  'Education',
]

/**
 * Case-insensitive partial match of typed text to one field name: an exact
 * name first, then a name starting with the text, then one containing it.
 * Mirrors _match_field in ml/model3/recommend.py so the page and the API
 * agree on which field "eng" means.
 */
export function matchField(query, names = FIELD_NAMES) {
  const q = (query || '').trim().toLowerCase()
  if (!q) return null
  const tiers = [n => n.toLowerCase() === q, n => n.toLowerCase().startsWith(q), n => n.toLowerCase().includes(q)]
  for (const test of tiers) {
    const hit = names.find(test)
    if (hit) return hit
  }
  return null
}
