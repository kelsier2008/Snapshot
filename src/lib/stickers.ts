/**
 * Original SNAPROOM sticker set. Every sticker is hand-authored SVG (100×100 viewBox),
 * so there are no licensing concerns and they stay crisp at any export resolution.
 * New stickers can be added by appending to STICKERS — nothing else needs to change.
 */

export interface StickerDef {
  id: string
  name: string
  category: StickerCategory
  svg: string
  /** natural aspect ratio (w / h) */
  ratio?: number
}

export const STICKER_CATEGORIES = [
  { id: 'hearts', label: 'Hearts' },
  { id: 'stars', label: 'Stars' },
  { id: 'flowers', label: 'Flowers' },
  { id: 'characters', label: 'Cute' },
  { id: 'food', label: 'Food' },
  { id: 'retro', label: 'Retro' },
  { id: 'film', label: 'Film' },
  { id: 'doodles', label: 'Doodles' },
  { id: 'birthday', label: 'Birthday' },
  { id: 'friendship', label: 'Friends' },
  { id: 'seasonal', label: 'Seasonal' },
] as const
export type StickerCategory = (typeof STICKER_CATEGORIES)[number]['id']

const INK = '#1c1a17'
const svg = (body: string, vb = '0 0 100 100', w = 100, h = 100) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}">${body}</svg>`

const heartPath = 'M50 86 C20 64 8 48 8 32 C8 18 19 9 31 9 C40 9 46 14 50 21 C54 14 60 9 69 9 C81 9 92 18 92 32 C92 48 80 64 50 86 Z'
const starPath = (cx = 50, cy = 50, r1 = 44, r2 = 19, n = 5) => {
  let d = ''
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? r1 : r2
    const a = (Math.PI / n) * i - Math.PI / 2
    d += `${i === 0 ? 'M' : 'L'}${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)} `
  }
  return d + 'Z'
}
const petals = (n: number, color: string, center: string, r = 20, dist = 22, stroke = INK) => {
  let s = ''
  for (let i = 0; i < n; i++) {
    const a = (360 / n) * i
    s += `<ellipse cx="50" cy="${50 - dist}" rx="${r * 0.62}" ry="${r}" fill="${color}" stroke="${stroke}" stroke-width="2.5" transform="rotate(${a} 50 50)"/>`
  }
  return s + `<circle cx="50" cy="50" r="${r * 0.72}" fill="${center}" stroke="${stroke}" stroke-width="2.5"/>`
}
const face = (cx = 50, cy = 54, s = 1) =>
  `<circle cx="${cx - 11 * s}" cy="${cy}" r="${3.4 * s}" fill="${INK}"/><circle cx="${cx + 11 * s}" cy="${cy}" r="${3.4 * s}" fill="${INK}"/>` +
  `<path d="M${cx - 6 * s} ${cy + 7 * s} Q${cx} ${cy + 12 * s} ${cx + 6 * s} ${cy + 7 * s}" stroke="${INK}" stroke-width="${2.6 * s}" fill="none" stroke-linecap="round"/>` +
  `<ellipse cx="${cx - 18 * s}" cy="${cy + 7 * s}" rx="${5 * s}" ry="${3 * s}" fill="#f29b9b" opacity=".8"/><ellipse cx="${cx + 18 * s}" cy="${cy + 7 * s}" rx="${5 * s}" ry="${3 * s}" fill="#f29b9b" opacity=".8"/>`

export const STICKERS: StickerDef[] = [
  // ---- hearts
  { id: 'heart', name: 'Red heart', category: 'hearts', svg: svg(`<path d="${heartPath}" fill="#e2453a" stroke="${INK}" stroke-width="3"/><path d="M26 24 Q20 30 22 38" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".7"/>`) },
  { id: 'heart-pink', name: 'Pink heart', category: 'hearts', svg: svg(`<path d="${heartPath}" fill="#f5a3b7" stroke="${INK}" stroke-width="3"/><path d="M26 24 Q20 30 22 38" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".8"/>`) },
  { id: 'heart-outline', name: 'Doodle heart', category: 'hearts', svg: svg(`<path d="${heartPath}" fill="none" stroke="#e2453a" stroke-width="6" stroke-linejoin="round"/>`) },
  { id: 'heart-trio', name: 'Heart trio', category: 'hearts', svg: svg(`<g transform="translate(2 30) scale(.45)"><path d="${heartPath}" fill="#f5a3b7" stroke="${INK}" stroke-width="5"/></g><g transform="translate(30 4) scale(.5)"><path d="${heartPath}" fill="#e2453a" stroke="${INK}" stroke-width="5"/></g><g transform="translate(56 44) scale(.42)"><path d="${heartPath}" fill="#f2c14e" stroke="${INK}" stroke-width="5"/></g>`) },
  { id: 'heart-face', name: 'Happy heart', category: 'hearts', svg: svg(`<path d="${heartPath}" fill="#ff8fa3" stroke="${INK}" stroke-width="3"/>${face(50, 40, 0.9)}`) },

  // ---- stars
  { id: 'star', name: 'Gold star', category: 'stars', svg: svg(`<path d="${starPath()}" fill="#f2c14e" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`) },
  { id: 'sparkle', name: 'Sparkle', category: 'stars', svg: svg(`<path d="M50 4 C54 36 64 46 96 50 C64 54 54 64 50 96 C46 64 36 54 4 50 C36 46 46 36 50 4 Z" fill="#fff6d6" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`) },
  { id: 'sparkle-trio', name: 'Twinkles', category: 'stars', svg: svg(`<path d="M34 10 C36 28 42 34 60 36 C42 38 36 44 34 62 C32 44 26 38 8 36 C26 34 32 28 34 10Z" fill="#f2c14e" stroke="${INK}" stroke-width="2.5"/><path d="M72 50 C73 62 77 66 90 67 C77 68 73 72 72 85 C71 72 67 68 54 67 C67 66 71 62 72 50Z" fill="#9cc0d8" stroke="${INK}" stroke-width="2.5"/><circle cx="76" cy="20" r="5" fill="#f5a3b7" stroke="${INK}" stroke-width="2"/>`) },
  { id: 'star-face', name: 'Star buddy', category: 'stars', svg: svg(`<path d="${starPath(50, 54, 46, 22)}" fill="#ffd966" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${face(50, 54, 0.75)}`) },
  { id: 'shooting-star', name: 'Shooting star', category: 'stars', svg: svg(`<path d="M8 80 L52 44" stroke="#f2c14e" stroke-width="8" stroke-linecap="round" opacity=".6"/><path d="M14 90 L50 58" stroke="#f5a3b7" stroke-width="6" stroke-linecap="round" opacity=".6"/><path d="${starPath(66, 34, 28, 12)}" fill="#f2c14e" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`) },

  // ---- flowers
  { id: 'daisy', name: 'Daisy', category: 'flowers', svg: svg(petals(8, '#ffffff', '#f2c14e')) },
  { id: 'flower-pink', name: 'Pink bloom', category: 'flowers', svg: svg(petals(5, '#f5a3b7', '#fff3c4', 22, 20)) },
  { id: 'flower-blue', name: 'Blue bloom', category: 'flowers', svg: svg(petals(6, '#9cc0d8', '#ffffff', 19, 22)) },
  { id: 'tulip', name: 'Tulip', category: 'flowers', svg: svg(`<path d="M50 52 L50 94" stroke="#5f8a57" stroke-width="5" stroke-linecap="round"/><path d="M50 80 Q30 70 28 56 Q44 60 50 74" fill="#8fa58a" stroke="${INK}" stroke-width="2.5"/><path d="M28 18 L38 30 L50 12 L62 30 L72 18 L72 40 Q72 58 50 58 Q28 58 28 40 Z" fill="#e2453a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`) },
  { id: 'sunflower', name: 'Sunflower', category: 'flowers', svg: svg(petals(12, '#f2c14e', '#7a4a2a', 16, 26)) },
  { id: 'leaf-sprig', name: 'Leafy sprig', category: 'flowers', svg: svg(`<path d="M20 90 Q50 50 82 10" stroke="#5f8a57" stroke-width="4" fill="none" stroke-linecap="round"/>${[0.2, 0.4, 0.6, 0.8].map((t, i) => { const x = 20 + 62 * t; const y = 90 - 80 * t; return `<ellipse cx="${x + (i % 2 ? 10 : -10)}" cy="${y}" rx="11" ry="6" fill="#8fa58a" stroke="${INK}" stroke-width="2" transform="rotate(${i % 2 ? -30 : 30} ${x} ${y})"/>` }).join('')}`) },

  // ---- characters
  { id: 'bear', name: 'Bear', category: 'characters', svg: svg(`<circle cx="24" cy="26" r="13" fill="#c79a6b" stroke="${INK}" stroke-width="3"/><circle cx="76" cy="26" r="13" fill="#c79a6b" stroke="${INK}" stroke-width="3"/><circle cx="50" cy="55" r="38" fill="#d8ae80" stroke="${INK}" stroke-width="3"/><ellipse cx="50" cy="68" rx="14" ry="10" fill="#f3dcc0" stroke="${INK}" stroke-width="2.5"/><ellipse cx="50" cy="63" rx="5" ry="3.5" fill="${INK}"/>${face(50, 50, 0.85).split('<path')[0]}`) },
  { id: 'bunny', name: 'Bunny', category: 'characters', svg: svg(`<ellipse cx="34" cy="24" rx="10" ry="22" fill="#fff" stroke="${INK}" stroke-width="3"/><ellipse cx="66" cy="24" rx="10" ry="22" fill="#fff" stroke="${INK}" stroke-width="3"/><ellipse cx="34" cy="26" rx="4" ry="13" fill="#f5a3b7"/><ellipse cx="66" cy="26" rx="4" ry="13" fill="#f5a3b7"/><circle cx="50" cy="62" r="32" fill="#fff" stroke="${INK}" stroke-width="3"/>${face(50, 62, 0.8)}`) },
  { id: 'cat', name: 'Cat', category: 'characters', svg: svg(`<path d="M18 40 L22 10 L42 28 L58 28 L78 10 L82 40 Q90 86 50 88 Q10 86 18 40Z" fill="#3a3530" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><circle cx="38" cy="54" r="5" fill="#f2c14e"/><circle cx="62" cy="54" r="5" fill="#f2c14e"/><path d="M46 64 L50 68 L54 64" stroke="#f5a3b7" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M14 62 L32 64 M14 70 L32 68 M86 62 L68 64 M86 70 L68 68" stroke="#fff" stroke-width="1.8"/>`) },
  { id: 'ghost', name: 'Ghostie', category: 'characters', svg: svg(`<path d="M20 90 L20 44 Q20 12 50 12 Q80 12 80 44 L80 90 L70 82 L60 90 L50 82 L40 90 L30 82 Z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${face(50, 46, 0.8)}`) },
  { id: 'cloud-face', name: 'Cloudy', category: 'characters', svg: svg(`<path d="M22 74 Q6 74 8 58 Q10 44 26 46 Q28 26 48 26 Q66 26 70 42 Q92 40 92 58 Q92 74 76 74 Z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${face(50, 56, 0.75)}`) },

  // ---- food
  { id: 'strawberry', name: 'Strawberry', category: 'food', svg: svg(`<path d="M50 92 Q14 64 18 38 Q22 22 50 26 Q78 22 82 38 Q86 64 50 92Z" fill="#e2453a" stroke="${INK}" stroke-width="3"/><path d="M30 24 L40 30 L50 18 L60 30 L70 24 L64 36 L36 36 Z" fill="#5f8a57" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>${[[36, 48], [56, 46], [46, 60], [64, 62], [34, 66], [50, 76]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2" ry="3" fill="#fff3c4"/>`).join('')}`) },
  { id: 'cherries', name: 'Cherries', category: 'food', svg: svg(`<path d="M34 64 Q40 30 60 12 M66 66 Q60 36 60 12" stroke="#5f8a57" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M60 12 Q76 8 82 22 Q70 26 60 12Z" fill="#8fa58a" stroke="${INK}" stroke-width="2.5"/><circle cx="32" cy="72" r="16" fill="#c4302b" stroke="${INK}" stroke-width="3"/><circle cx="68" cy="74" r="16" fill="#e2453a" stroke="${INK}" stroke-width="3"/><circle cx="27" cy="66" r="4" fill="#fff" opacity=".7"/><circle cx="63" cy="68" r="4" fill="#fff" opacity=".7"/>`) },
  { id: 'icecream', name: 'Ice cream', category: 'food', svg: svg(`<path d="M30 48 L50 96 L70 48 Z" fill="#e8b874" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path d="M36 56 L62 52 M40 66 L58 62" stroke="${INK}" stroke-width="1.6" opacity=".5"/><circle cx="50" cy="34" r="22" fill="#f5a3b7" stroke="${INK}" stroke-width="3"/><path d="M28 44 Q34 52 40 44 Q46 52 52 44 Q58 52 64 44 Q70 52 72 42" fill="#f5a3b7" stroke="${INK}" stroke-width="3"/><circle cx="52" cy="10" r="6" fill="#e2453a" stroke="${INK}" stroke-width="2.5"/>`) },
  { id: 'coffee', name: 'Coffee', category: 'food', svg: svg(`<path d="M22 36 L78 36 L72 88 Q70 94 64 94 L36 94 Q30 94 28 88 Z" fill="#fffdf8" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><rect x="18" y="26" width="64" height="12" rx="5" fill="#7a4a2a" stroke="${INK}" stroke-width="3"/><rect x="28" y="54" width="44" height="18" fill="#c79a6b"/><path d="M42 18 Q38 10 44 4 M58 18 Q54 10 60 4" stroke="${INK}" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".6"/>`) },
  { id: 'donut', name: 'Donut', category: 'food', svg: svg(`<circle cx="50" cy="50" r="40" fill="#e8b874" stroke="${INK}" stroke-width="3"/><path d="M50 14 Q84 12 86 48 Q86 60 78 62 Q70 70 60 64 Q48 74 38 66 Q22 72 18 58 Q8 48 18 34 Q28 14 50 14Z" fill="#f5a3b7" stroke="${INK}" stroke-width="2.5"/><circle cx="50" cy="48" r="12" fill="#f5efe4" stroke="${INK}" stroke-width="3"/>${[[30, 30, '#f2c14e'], [66, 28, '#9cc0d8'], [72, 48, '#fff'], [28, 50, '#8fa58a'], [44, 24, '#fff']].map(([x, y, c]) => `<rect x="${x}" y="${y}" width="8" height="3" rx="1.5" fill="${c}" transform="rotate(${Number(x) * 3} ${x} ${y})"/>`).join('')}`) },

  // ---- retro
  { id: 'cassette', name: 'Cassette', category: 'retro', svg: svg(`<rect x="6" y="22" width="88" height="58" rx="6" fill="#f2c14e" stroke="${INK}" stroke-width="3"/><rect x="18" y="32" width="64" height="22" rx="3" fill="#fffdf8" stroke="${INK}" stroke-width="2.5"/><circle cx="34" cy="43" r="6" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="66" cy="43" r="6" fill="#fff" stroke="${INK}" stroke-width="2.5"/><path d="M26 80 L32 64 L68 64 L74 80" fill="#e2453a" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`) },
  { id: 'smiley', name: 'Smiley', category: 'retro', svg: svg(`<circle cx="50" cy="50" r="42" fill="#f2c14e" stroke="${INK}" stroke-width="3"/><ellipse cx="36" cy="40" rx="5" ry="9" fill="${INK}"/><ellipse cx="64" cy="40" rx="5" ry="9" fill="${INK}"/><path d="M26 58 Q50 84 74 58" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/>`) },
  { id: 'disco', name: 'Disco ball', category: 'retro', svg: svg(`<path d="M50 2 L50 12" stroke="${INK}" stroke-width="3"/><circle cx="50" cy="54" r="40" fill="#cfd6dc" stroke="${INK}" stroke-width="3"/>${Array.from({ length: 5 }, (_, i) => `<path d="M${14 + i * 0} ${34 + i * 10} L${86} ${34 + i * 10}" stroke="${INK}" stroke-width="1.2" opacity=".5"/>`).join('')}${[-24, -8, 8, 24].map((x) => `<path d="M${50 + x} 16 Q${50 + x * 1.6} 54 ${50 + x} 92" stroke="${INK}" stroke-width="1.2" fill="none" opacity=".5"/>`).join('')}<rect x="30" y="30" width="10" height="8" fill="#fff"/><rect x="58" y="48" width="10" height="8" fill="#9cc0d8"/><rect x="40" y="64" width="10" height="8" fill="#f5a3b7"/>`) },
  { id: 'rainbow', name: 'Rainbow', category: 'retro', svg: svg(`<path d="M8 80 A42 42 0 0 1 92 80" stroke="#e2453a" stroke-width="10" fill="none"/><path d="M19 80 A31 31 0 0 1 81 80" stroke="#f2c14e" stroke-width="10" fill="none"/><path d="M30 80 A20 20 0 0 1 70 80" stroke="#8fa58a" stroke-width="10" fill="none"/><path d="M41 80 A9 9 0 0 1 59 80" stroke="#9cc0d8" stroke-width="8" fill="none"/>`, '0 20 100 70', 100, 70), ratio: 100 / 70 },
  { id: 'peace', name: 'Peace', category: 'retro', svg: svg(`<circle cx="50" cy="50" r="40" fill="#8fa58a" stroke="${INK}" stroke-width="6"/><path d="M50 10 L50 90 M50 50 L22 78 M50 50 L78 78" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`) },

  // ---- film
  { id: 'camera', name: 'Camera', category: 'film', svg: svg(`<rect x="8" y="28" width="84" height="56" rx="8" fill="#fffdf8" stroke="${INK}" stroke-width="3"/><path d="M32 28 L38 16 L62 16 L68 28" fill="#fffdf8" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><circle cx="50" cy="56" r="18" fill="#312a24" stroke="${INK}" stroke-width="3"/><circle cx="50" cy="56" r="9" fill="#5d6b78"/><circle cx="45" cy="51" r="3" fill="#fff" opacity=".8"/><rect x="72" y="36" width="12" height="7" rx="2" fill="#e2453a"/><rect x="8" y="40" width="10" height="34" fill="#e2453a" opacity=".85"/>`) },
  { id: 'film-roll', name: 'Film roll', category: 'film', svg: svg(`<rect x="10" y="24" width="30" height="58" rx="5" fill="#f2c14e" stroke="${INK}" stroke-width="3"/><rect x="18" y="16" width="14" height="10" fill="#312a24" stroke="${INK}" stroke-width="2.5"/><path d="M40 34 L92 34 L92 74 L40 74" fill="#3a3530" stroke="${INK}" stroke-width="3"/>${[48, 60, 72, 84].map((x) => `<rect x="${x}" y="37" width="6" height="5" rx="1" fill="#f5efe4"/><rect x="${x}" y="66" width="6" height="5" rx="1" fill="#f5efe4"/>`).join('')}<text x="25" y="58" font-size="10" font-family="monospace" font-weight="bold" text-anchor="middle" fill="${INK}">400</text>`) },
  { id: 'polaroid', name: 'Mini polaroid', category: 'film', svg: svg(`<g transform="rotate(-8 50 50)"><rect x="18" y="8" width="64" height="80" rx="3" fill="#fffdf8" stroke="${INK}" stroke-width="3"/><rect x="25" y="15" width="50" height="50" fill="#9cc0d8"/><circle cx="58" cy="30" r="7" fill="#f2c14e"/><path d="M25 65 L42 44 L54 56 L62 48 L75 62 L75 65Z" fill="#8fa58a"/></g>`) },
  { id: 'clapper', name: 'Action!', category: 'film', svg: svg(`<rect x="12" y="40" width="76" height="48" rx="4" fill="#312a24" stroke="${INK}" stroke-width="3"/><path d="M12 26 L84 16 L88 32 L14 42 Z" fill="#fffdf8" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${[24, 40, 56, 72].map((x, i) => `<path d="M${x} ${24 - i * 2.2} L${x + 10} ${22 - i * 2.2} L${x + 4} ${39 - i * 2.2} L${x - 6} ${40 - i * 2.2}Z" fill="${INK}"/>`).join('')}<path d="M24 58 L76 58 M24 70 L60 70" stroke="#fffdf8" stroke-width="3" stroke-linecap="round" opacity=".7"/>`) },
  { id: 'flash-bulb', name: 'Flash', category: 'film', svg: svg(`<path d="M58 4 L22 56 L46 56 L38 96 L80 38 L54 38 Z" fill="#f2c14e" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`) },

  // ---- doodles
  { id: 'squiggle', name: 'Squiggle', category: 'doodles', svg: svg(`<path d="M6 54 Q16 30 26 54 T46 54 T66 54 T86 54 T96 50" stroke="#e2453a" stroke-width="6" fill="none" stroke-linecap="round"/>`, '0 30 100 44', 100, 44), ratio: 100 / 44 },
  { id: 'arrow', name: 'Arrow', category: 'doodles', svg: svg(`<path d="M10 80 Q30 20 84 26" stroke="${INK}" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M70 14 L86 26 L70 38" stroke="${INK}" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`) },
  { id: 'swirl', name: 'Swirl', category: 'doodles', svg: svg(`<path d="M50 50 m0 0 a4 4 0 1 1 8 0 a10 10 0 1 1 -20 0 a16 16 0 1 1 32 0 a22 22 0 1 1 -44 0 a28 28 0 1 1 56 0" stroke="#9cc0d8" stroke-width="5" fill="none" stroke-linecap="round"/>`) },
  { id: 'scribble-circle', name: 'Circle it', category: 'doodles', svg: svg(`<path d="M20 30 Q50 6 82 26 Q98 50 78 76 Q50 96 22 76 Q4 54 24 26 Q36 14 60 16" stroke="#e2453a" stroke-width="4" fill="none" stroke-linecap="round"/>`) },
  { id: 'tape', name: 'Washi tape', category: 'doodles', svg: svg(`<path d="M4 8 L10 4 L6 0 L96 0 L92 6 L98 10 L94 16 L98 20 L4 20 L8 14 Z" fill="#f5a3b7" opacity=".82"/><path d="M14 4 L22 16 M34 4 L42 16 M54 4 L62 16 M74 4 L82 16" stroke="#fff" stroke-width="3" opacity=".6"/>`, '0 0 100 20', 100, 20), ratio: 5 },
  { id: 'tape-yellow', name: 'Yellow tape', category: 'doodles', svg: svg(`<path d="M3 6 L8 2 L4 0 L97 0 L93 5 L98 10 L95 15 L98 20 L2 20 L6 13 Z" fill="#f2c14e" opacity=".78"/>`, '0 0 100 20', 100, 20), ratio: 5 },
  { id: 'xoxo', name: 'XOXO', category: 'doodles', svg: svg(`<text x="50" y="62" font-size="34" font-family="Caveat, cursive" font-weight="700" text-anchor="middle" fill="#e2453a">xoxo</text>`, '0 30 100 44', 100, 44), ratio: 100 / 44 },

  // ---- birthday
  { id: 'cake', name: 'Cake', category: 'birthday', svg: svg(`<rect x="14" y="50" width="72" height="40" rx="6" fill="#f5a3b7" stroke="${INK}" stroke-width="3"/><path d="M14 60 Q23 70 32 60 Q41 70 50 60 Q59 70 68 60 Q77 70 86 60" fill="none" stroke="#fffdf8" stroke-width="5"/><rect x="30" y="30" width="6" height="20" fill="#9cc0d8" stroke="${INK}" stroke-width="2"/><rect x="47" y="26" width="6" height="24" fill="#f2c14e" stroke="${INK}" stroke-width="2"/><rect x="64" y="30" width="6" height="20" fill="#8fa58a" stroke="${INK}" stroke-width="2"/>${[33, 50, 67].map((x, i) => `<path d="M${x} ${i === 1 ? 12 : 16} Q${x + 5} ${i === 1 ? 20 : 24} ${x} ${i === 1 ? 24 : 28} Q${x - 5} ${i === 1 ? 20 : 24} ${x} ${i === 1 ? 12 : 16}Z" fill="#e2453a"/>`).join('')}`) },
  { id: 'balloon', name: 'Balloon', category: 'birthday', svg: svg(`<path d="M50 66 Q44 80 52 88 Q58 94 50 100" stroke="${INK}" stroke-width="2" fill="none"/><ellipse cx="50" cy="36" rx="28" ry="32" fill="#e2453a" stroke="${INK}" stroke-width="3"/><path d="M45 68 L55 68 L50 62Z" fill="#e2453a" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="40" cy="24" rx="5" ry="9" fill="#fff" opacity=".6" transform="rotate(20 40 24)"/>`) },
  { id: 'party-hat', name: 'Party hat', category: 'birthday', svg: svg(`<path d="M50 8 L80 88 L20 88 Z" fill="#9cc0d8" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path d="M38 40 L60 34 M30 62 L70 54 M24 80 L78 72" stroke="#f2c14e" stroke-width="6"/><circle cx="50" cy="8" r="8" fill="#e2453a" stroke="${INK}" stroke-width="2.5"/><path d="M14 88 Q30 82 50 92 Q70 82 86 88" fill="#f5a3b7" stroke="${INK}" stroke-width="2.5"/>`) },
  { id: 'gift', name: 'Gift', category: 'birthday', svg: svg(`<rect x="14" y="40" width="72" height="50" rx="3" fill="#8fa58a" stroke="${INK}" stroke-width="3"/><rect x="10" y="30" width="80" height="14" rx="3" fill="#a9bea4" stroke="${INK}" stroke-width="3"/><rect x="44" y="30" width="12" height="60" fill="#e2453a" stroke="${INK}" stroke-width="2.5"/><path d="M50 30 Q30 6 24 22 Q22 30 50 30 Q78 30 76 22 Q70 6 50 30Z" fill="#e2453a" stroke="${INK}" stroke-width="2.5"/>`) },
  { id: 'confetti', name: 'Confetti', category: 'birthday', svg: svg([[12, 14, '#e2453a', 20], [40, 8, '#f2c14e', -30], [72, 16, '#9cc0d8', 45], [20, 46, '#8fa58a', 60], [56, 40, '#f5a3b7', -10], [84, 52, '#e2453a', 30], [30, 80, '#9cc0d8', -50], [64, 76, '#f2c14e', 15], [88, 86, '#8fa58a', -20]].map(([x, y, c, r]) => `<rect x="${x}" y="${y}" width="10" height="5" rx="2" fill="${c}" transform="rotate(${r} ${x} ${y})"/>`).join('') + `<circle cx="46" cy="60" r="3.5" fill="#e2453a"/><circle cx="12" cy="68" r="3" fill="#f2c14e"/><circle cx="78" cy="34" r="3" fill="#8fa58a"/>`) },

  // ---- friendship
  { id: 'bff', name: 'BFF', category: 'friendship', svg: svg(`<path d="M6 30 L94 22 L96 74 L8 80 Z" fill="#f2c14e" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><text x="51" y="64" font-size="34" font-family="Fraunces, Georgia, serif" font-weight="900" text-anchor="middle" fill="${INK}" transform="rotate(-4 50 50)">BFF</text>`) },
  { id: 'pinky', name: 'Pinky promise', category: 'friendship', svg: svg(`<path d="M10 60 Q10 40 30 40 L52 40 Q60 40 60 48 Q60 56 52 56 L40 56" fill="#f3dcc0" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M90 46 Q90 66 70 66 L48 66 Q40 66 40 58 Q40 50 48 50 L60 50" fill="#e8c4a0" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><g transform="translate(38 6) scale(.24)"><path d="${heartPath}" fill="#e2453a" stroke="${INK}" stroke-width="9"/></g>`) },
  { id: 'speech', name: 'Speech bubble', category: 'friendship', svg: svg(`<path d="M12 18 Q12 10 20 10 L80 10 Q88 10 88 18 L88 58 Q88 66 80 66 L40 66 L22 86 L26 66 L20 66 Q12 66 12 58 Z" fill="#fffdf8" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><text x="50" y="46" font-size="22" font-family="Caveat, cursive" font-weight="700" text-anchor="middle" fill="${INK}">hi bestie!</text>`) },
  { id: 'friendship-band', name: 'Friendship band', category: 'friendship', svg: svg(`<rect x="4" y="38" width="92" height="24" rx="12" fill="#fffdf8" stroke="${INK}" stroke-width="3"/>${[14, 28, 42, 56, 70, 84].map((x, i) => `<circle cx="${x}" cy="50" r="6" fill="${['#e2453a', '#f2c14e', '#8fa58a', '#9cc0d8', '#f5a3b7', '#e2453a'][i]}" stroke="${INK}" stroke-width="2"/>`).join('')}`) },

  // ---- seasonal
  { id: 'snowflake', name: 'Snowflake', category: 'seasonal', svg: svg(`${[0, 60, 120].map((a) => `<g transform="rotate(${a} 50 50)"><path d="M50 6 L50 94" stroke="#9cc0d8" stroke-width="6" stroke-linecap="round"/><path d="M40 16 L50 26 L60 16 M40 84 L50 74 L60 84" stroke="#9cc0d8" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`).join('')}<circle cx="50" cy="50" r="7" fill="#fff" stroke="#9cc0d8" stroke-width="3"/>`) },
  { id: 'xmas-tree', name: 'Tree', category: 'seasonal', svg: svg(`<rect x="44" y="80" width="12" height="14" fill="#7a4a2a" stroke="${INK}" stroke-width="2.5"/><path d="M50 8 L80 50 L66 50 L88 82 L12 82 L34 50 L20 50 Z" fill="#5f8a57" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><circle cx="40" cy="62" r="4" fill="#e2453a"/><circle cx="60" cy="70" r="4" fill="#f2c14e"/><circle cx="54" cy="40" r="4" fill="#9cc0d8"/><path d="${starPath(50, 10, 10, 4)}" fill="#f2c14e" stroke="${INK}" stroke-width="2"/>`) },
  { id: 'candy-cane', name: 'Candy cane', category: 'seasonal', svg: svg(`<path d="M60 94 L60 34 Q60 12 42 12 Q24 12 24 30" stroke="#fffdf8" stroke-width="14" fill="none" stroke-linecap="round"/><path d="M60 94 L60 34 Q60 12 42 12 Q24 12 24 30" stroke="#e2453a" stroke-width="14" fill="none" stroke-linecap="round" stroke-dasharray="8 8"/><path d="M60 94 L60 34 Q60 12 42 12 Q24 12 24 30" stroke="${INK}" stroke-width="2" fill="none" opacity=".25"/>`) },
  { id: 'sun', name: 'Sunny', category: 'seasonal', svg: svg(`${Array.from({ length: 12 }, (_, i) => `<path d="M50 4 L50 18" stroke="#f2c14e" stroke-width="5" stroke-linecap="round" transform="rotate(${i * 30} 50 50)"/>`).join('')}<circle cx="50" cy="50" r="26" fill="#f2c14e" stroke="${INK}" stroke-width="3"/>${face(50, 50, 0.65)}`) },
  { id: 'palm', name: 'Palm', category: 'seasonal', svg: svg(`<path d="M52 94 Q48 60 54 34" stroke="#7a4a2a" stroke-width="7" fill="none" stroke-linecap="round"/>${[-70, -30, 10, 50, 90].map((a) => `<path d="M54 34 Q${54 + 30 * Math.cos(((a - 90) * Math.PI) / 180)} ${34 + 30 * Math.sin(((a - 90) * Math.PI) / 180) - 6} ${54 + 40 * Math.cos(((a - 90) * Math.PI) / 180)} ${34 + 40 * Math.sin(((a - 90) * Math.PI) / 180) + 8}" stroke="#5f8a57" stroke-width="9" fill="none" stroke-linecap="round"/>`).join('')}`) },
  { id: 'pumpkin', name: 'Pumpkin', category: 'seasonal', svg: svg(`<ellipse cx="34" cy="58" rx="22" ry="30" fill="#e8873a" stroke="${INK}" stroke-width="3"/><ellipse cx="66" cy="58" rx="22" ry="30" fill="#e8873a" stroke="${INK}" stroke-width="3"/><ellipse cx="50" cy="58" rx="20" ry="32" fill="#f09a4a" stroke="${INK}" stroke-width="3"/><path d="M50 26 Q50 14 58 8" stroke="#5f8a57" stroke-width="6" fill="none" stroke-linecap="round"/>`) },
]

export const STICKER_MAP = new Map(STICKERS.map((s) => [s.id, s]))

export function stickerDataUrl(id: string): string {
  const def = STICKER_MAP.get(id) ?? STICKERS[0]
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(def.svg)
}

const cache = new Map<string, Promise<HTMLImageElement>>()
/** Rasterise a sticker at a size large enough for high-resolution exports. */
export function loadStickerImage(id: string): Promise<HTMLImageElement> {
  let p = cache.get(id)
  if (!p) {
    p = new Promise((resolve, reject) => {
      const def = STICKER_MAP.get(id) ?? STICKERS[0]
      const ratio = def.ratio ?? 1
      // upscale the SVG's intrinsic size so canvas rasterisation stays sharp
      const big = def.svg.replace(/width="(\d+)" height="(\d+)"/, `width="${Math.round(600 * ratio)}" height="600"`)
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = reject
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(big)
    })
    cache.set(id, p)
  }
  return p
}
