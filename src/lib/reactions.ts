/**
 * Creative reactions for the Message Booth: original SNAPROOM stickers, a few
 * hand-drawn doodles made for reactions, and custom postage stamps.
 *
 * The database only accepts the ids listed in REACTION_IDS (see public.valid_reaction
 * in supabase/migrations/20261211000001_message_booth.sql) or "stamp:" followed by up
 * to 10 capital letters, digits, spaces, ! or ?. A unit test keeps the two lists equal.
 */
import { STICKER_MAP, stickerDataUrl } from './stickers'

const INK = '#1c1a17'
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">${body}</svg>`

/** Hand-drawn doodles made just for reactions (wobbly ink lines, like a pen on paper). */
const DOODLES: Record<string, { name: string; svg: string }> = {
  'doodle-haha': {
    name: 'Ha ha',
    svg: svg(`<circle cx="50" cy="50" r="40" fill="#f2c14e" stroke="${INK}" stroke-width="3.5"/>`
      + `<path d="M28 40 Q34 32 40 40 M60 40 Q66 32 72 40" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/>`
      + `<path d="M26 54 Q50 86 74 54 Z" fill="#fffdf8" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>`
      + `<path d="M36 66 Q50 74 64 66" stroke="#e2453a" stroke-width="5" fill="none" stroke-linecap="round"/>`
      + `<path d="M14 30 Q8 36 12 44 M86 30 Q92 36 88 44" stroke="#9cc0d8" stroke-width="4" fill="none" stroke-linecap="round"/>`),
  },
  'doodle-wow': {
    name: 'Wow',
    svg: svg(`<path d="M50 6 L58 30 L84 22 L68 44 L92 56 L66 62 L74 88 L52 72 L34 94 L32 66 L8 70 L24 50 L6 32 L32 32 Z" fill="#f5a3b7" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`
      + `<circle cx="40" cy="44" r="4.5" fill="${INK}"/><circle cx="60" cy="44" r="4.5" fill="${INK}"/>`
      + `<ellipse cx="50" cy="62" rx="7" ry="9" fill="${INK}"/>`),
  },
  'doodle-yes': {
    name: 'Yes!',
    svg: svg(`<rect x="10" y="14" width="80" height="72" rx="10" fill="#dde8d6" stroke="${INK}" stroke-width="3" transform="rotate(-4 50 50)"/>`
      + `<path d="M24 52 L42 70 L78 30" stroke="#5f8a57" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<path d="M24 52 L42 70 L78 30" stroke="${INK}" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>`),
  },
  'doodle-aww': {
    name: 'Aww',
    svg: svg(`<path d="M50 90 C22 70 10 54 12 36 C14 22 26 14 38 16 C44 17 48 22 50 27 C52 22 56 17 62 16 C74 14 86 22 88 36 C90 54 78 70 50 90 Z" fill="#f7d3da" stroke="${INK}" stroke-width="3"/>`
      + `<path d="M34 46 Q38 42 42 46 M58 46 Q62 42 66 46" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`
      + `<path d="M44 58 Q50 64 56 58" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`
      + `<ellipse cx="30" cy="56" rx="6" ry="3.5" fill="#e2453a" opacity=".45"/><ellipse cx="70" cy="56" rx="6" ry="3.5" fill="#e2453a" opacity=".45"/>`),
  },
}

export interface ReactionGroup { id: string; label: string; ids: string[] }

export const REACTION_GROUPS: ReactionGroup[] = [
  { id: 'hearts', label: 'Hearts', ids: ['heart', 'heart-pink', 'heart-face', 'heart-trio'] },
  { id: 'stars', label: 'Stars', ids: ['star', 'sparkle', 'shooting-star', 'star-face'] },
  { id: 'flowers', label: 'Flowers', ids: ['daisy', 'tulip', 'sunflower', 'flower-pink'] },
  { id: 'cute', label: 'Cute', ids: ['bear', 'cat', 'bunny', 'ghost'] },
  { id: 'film', label: 'Film', ids: ['film-roll', 'camera', 'polaroid', 'flash-bulb'] },
  { id: 'doodles', label: 'Doodles', ids: ['doodle-haha', 'doodle-wow', 'doodle-yes', 'doodle-aww', 'xoxo', 'smiley'] },
]

export const REACTION_IDS: string[] = REACTION_GROUPS.flatMap((g) => g.ids)
/** The quick row shown when you long-press / hover a message. */
export const QUICK_REACTIONS = ['heart', 'doodle-haha', 'doodle-wow', 'sparkle', 'daisy', 'film-roll']
export const PRESET_STAMPS = ['LOVE', 'WOW', 'LOL', 'SAME', 'YAY', 'AWW', 'MISS U', 'OMG']
export const MAX_REACTIONS_PER_MESSAGE = 6

const STAMP_RE = /^stamp:[A-Z0-9!? ]{1,10}$/

/** Turn free text into a stamp reaction id, or null if nothing usable is left. */
export function makeStamp(text: string): string | null {
  const t = text.toUpperCase().replace(/[^A-Z0-9!? ]/g, '').replace(/\s+/g, ' ').slice(0, 10)
  if (!t.trim()) return null
  return `stamp:${t}`
}

export function isStamp(id: string) {
  return id.startsWith('stamp:')
}

export function isValidReaction(id: string) {
  return REACTION_IDS.includes(id) || (STAMP_RE.test(id) && id.slice(6).trim() !== '')
}

export function reactionName(id: string) {
  if (isStamp(id)) return `“${id.slice(6).trim()}” stamp`
  return DOODLES[id]?.name ?? STICKER_MAP.get(id)?.name ?? id
}

const STAMP_COLORS = ['#d9402b', '#3f6b8a', '#5f8a57', '#b5487a', '#8a5a2b']

function escapeXml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** A perforated postage stamp with the text inked in. */
export function stampSvg(text: string) {
  const t = escapeXml(text.trim())
  const color = STAMP_COLORS[[...t].reduce((a, c) => a + c.charCodeAt(0), 0) % STAMP_COLORS.length]
  const size = t.length <= 3 ? 30 : t.length <= 5 ? 22 : t.length <= 7 ? 17 : 13
  let perf = ''
  for (let i = 0; i < 9; i++) {
    const p = 10 + i * 10
    perf += `<circle cx="${p}" cy="6" r="3.2" fill="#f5efe4"/><circle cx="${p}" cy="94" r="3.2" fill="#f5efe4"/><circle cx="6" cy="${p}" r="3.2" fill="#f5efe4"/><circle cx="94" cy="${p}" r="3.2" fill="#f5efe4"/>`
  }
  return svg(`<rect x="6" y="6" width="88" height="88" fill="#fffdf8" stroke="${color}" stroke-width="2"/>${perf}`
    + `<rect x="16" y="16" width="68" height="68" fill="none" stroke="${color}" stroke-width="2.5" stroke-dasharray="4 3"/>`
    + `<text x="50" y="${50 + size * 0.36}" text-anchor="middle" font-family="Space Mono, ui-monospace, monospace" font-weight="700" font-size="${size}" fill="${color}" transform="rotate(-8 50 50)">${t}</text>`)
}

const urlCache = new Map<string, string>()
/** A data: URL for any valid reaction id (stickers, doodles or stamps). */
export function reactionUrl(id: string): string {
  let u = urlCache.get(id)
  if (u) return u
  if (isStamp(id)) u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(stampSvg(id.slice(6)))
  else if (DOODLES[id]) u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(DOODLES[id].svg)
  else u = stickerDataUrl(id)
  urlCache.set(id, u)
  return u
}

/** Count reactions on a message by id, keeping first-seen order. */
export function tallyReactions(list: { reaction: string; user_id: string }[], me: string | null) {
  const map = new Map<string, { id: string; count: number; mine: boolean; users: string[] }>()
  for (const r of list) {
    const e = map.get(r.reaction) ?? { id: r.reaction, count: 0, mine: false, users: [] }
    e.count++
    e.users.push(r.user_id)
    if (r.user_id === me) e.mine = true
    map.set(r.reaction, e)
  }
  return [...map.values()]
}
