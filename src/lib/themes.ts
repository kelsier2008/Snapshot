import type { BackgroundPattern, FilterPreset, FrameStyle } from './design'
import type { CommunityCategory } from './types'

export type LayoutKind = 'strip' | 'grid' | 'polaroid' | 'mosaic' | 'row'

export interface ThemeText {
  text: string
  font: string
  size: number
  color: string
  style?: 'normal' | 'bold' | 'italic' | 'bold italic'
  letterSpacing?: number
}

/**
 * A theme is pure data. Adding a theme = adding one object here; the booth, editor,
 * layout generator and exporter pick it up automatically.
 */
export interface Theme {
  id: string
  name: string
  blurb: string
  category: CommunityCategory
  background: { color: string; pattern: BackgroundPattern; patternColor: string }
  frame: FrameStyle
  filter: FilterPreset
  preferredLayout: LayoutKind
  title: ThemeText
  date: { font: string; color: string; size: number } | null
  palette: string[]
  stickers: string[]
  decor: {
    corners?: string[]
    tape?: boolean
    tilt?: number
    scatter?: string[]
  }
  /** UI swatch for the theme picker */
  swatch: { bg: string; fg: string; accent: string }
}

export const THEMES: Theme[] = [
  {
    id: 'korean', name: 'Korean Photo Booth', blurb: 'Soft pastel four-cut style with clean rounded frames.', category: 'korean',
    background: { color: '#f6e6e8', pattern: 'none', patternColor: '#ffffff' },
    frame: { color: '#ffffff', width: 0, radius: 10, shadow: false }, filter: 'fade', preferredLayout: 'grid',
    title: { text: 'our little cuts', font: 'Inter', size: 30, color: '#6d5560', style: 'bold', letterSpacing: 4 },
    date: { font: 'Space Mono', color: '#9a8590', size: 18 },
    palette: ['#f6e6e8', '#e7eef8', '#fdf3d8', '#e6f2e8', '#ffffff'], stickers: ['sparkle', 'heart-pink', 'bunny', 'cloud-face', 'star-face'],
    decor: { corners: ['sparkle', 'heart-pink'] }, swatch: { bg: '#f6e6e8', fg: '#6d5560', accent: '#ffffff' },
  },
  {
    id: 'vintage-polaroid', name: 'Vintage Polaroid', blurb: 'Instant-film whites, faded warmth and handwritten notes.', category: 'vintage',
    background: { color: '#efe7d6', pattern: 'paper', patternColor: '#d9cdb4' },
    frame: { color: '#fffdf8', width: 0, radius: 2, shadow: true }, filter: 'vintage', preferredLayout: 'polaroid',
    title: { text: 'summer of us', font: 'Homemade Apple', size: 34, color: '#3a342c' },
    date: { font: 'Caveat', color: '#6b6153', size: 30 },
    palette: ['#efe7d6', '#fffdf8', '#d9cdb4', '#c8b796'], stickers: ['polaroid', 'tape', 'leaf-sprig', 'daisy', 'camera'],
    decor: { tilt: 4 }, swatch: { bg: '#efe7d6', fg: '#3a342c', accent: '#fffdf8' },
  },
  {
    id: 'retro-film', name: 'Retro Film', blurb: 'Sprocket holes, warm grain and a 35mm contact-sheet feel.', category: 'film',
    background: { color: '#1f1b17', pattern: 'film', patternColor: '#f5efe4' },
    frame: { color: '#000000', width: 0, radius: 0, shadow: false }, filter: 'warm', preferredLayout: 'strip',
    title: { text: 'SNAPROOM 400', font: 'Space Mono', size: 26, color: '#f2c14e', style: 'bold', letterSpacing: 6 },
    date: { font: 'Space Mono', color: '#e8873a', size: 18 },
    palette: ['#1f1b17', '#f2c14e', '#e8873a', '#f5efe4'], stickers: ['film-roll', 'camera', 'clapper', 'flash-bulb'],
    decor: {}, swatch: { bg: '#1f1b17', fg: '#f2c14e', accent: '#e8873a' },
  },
  {
    id: 'minimal', name: 'Minimalist White', blurb: 'Gallery white, generous margins, quiet typography.', category: 'minimalist',
    background: { color: '#ffffff', pattern: 'none', patternColor: '#000000' },
    frame: { color: '#ffffff', width: 0, radius: 0, shadow: false }, filter: 'none', preferredLayout: 'strip',
    title: { text: 'moments', font: 'Fraunces', size: 30, color: '#1c1a17', style: 'italic', letterSpacing: 1 },
    date: { font: 'Inter', color: '#8a8278', size: 16 },
    palette: ['#ffffff', '#f4f2ee', '#1c1a17', '#d9d4cb'], stickers: ['sparkle', 'arrow', 'heart-outline'],
    decor: {}, swatch: { bg: '#ffffff', fg: '#1c1a17', accent: '#e6e1d8' },
  },
  {
    id: 'mono', name: 'Black & White', blurb: 'High-contrast monochrome, like a classic darkroom print.', category: 'film',
    background: { color: '#121212', pattern: 'none', patternColor: '#ffffff' },
    frame: { color: '#ffffff', width: 0, radius: 0, shadow: false }, filter: 'noir', preferredLayout: 'strip',
    title: { text: 'in black & white', font: 'DM Serif Display', size: 34, color: '#f4f2ee' },
    date: { font: 'Space Mono', color: '#9a9a9a', size: 16 },
    palette: ['#121212', '#f4f2ee', '#555555', '#2a2a2a'], stickers: ['sparkle', 'star', 'film-roll'],
    decor: {}, swatch: { bg: '#121212', fg: '#f4f2ee', accent: '#777777' },
  },
  {
    id: 'pink', name: 'Pink Aesthetic', blurb: 'Rose-tinted hearts, bubbly type and soft blush frames.', category: 'romantic',
    background: { color: '#f7d3da', pattern: 'hearts', patternColor: '#ffffff88' },
    frame: { color: '#ffffff', width: 10, radius: 16, shadow: false }, filter: 'fade', preferredLayout: 'strip',
    title: { text: 'pretty in pink', font: 'Pacifico', size: 36, color: '#d24d78' },
    date: { font: 'Inter', color: '#c0607d', size: 16 },
    palette: ['#f7d3da', '#ffffff', '#d24d78', '#fbe9ec'], stickers: ['heart-pink', 'heart', 'heart-trio', 'flower-pink', 'bunny', 'strawberry'],
    decor: { corners: ['heart-pink', 'heart-trio'] }, swatch: { bg: '#f7d3da', fg: '#d24d78', accent: '#ffffff' },
  },
  {
    id: 'y2k', name: 'Y2K', blurb: 'Chrome-candy colours, pixel type and sparkle overload.', category: 'retro',
    background: { color: '#bfe0ff', pattern: 'grid', patternColor: '#ffffffaa' },
    frame: { color: '#ff6ad5', width: 8, radius: 20, shadow: false }, filter: 'vivid', preferredLayout: 'grid',
    title: { text: 'BFF 4EVER', font: 'Press Start 2P', size: 24, color: '#3d2a8f', letterSpacing: 2 },
    date: { font: 'Space Mono', color: '#3d2a8f', size: 16 },
    palette: ['#bfe0ff', '#ff6ad5', '#3d2a8f', '#c6ff5e', '#ffffff'], stickers: ['sparkle-trio', 'star-face', 'smiley', 'disco', 'rainbow', 'heart'],
    decor: { corners: ['sparkle-trio', 'star-face'] }, swatch: { bg: '#bfe0ff', fg: '#3d2a8f', accent: '#ff6ad5' },
  },
  {
    id: 'scrapbook', name: 'Scrapbook', blurb: 'Kraft paper, washi tape and tilted snapshots.', category: 'scrapbook',
    background: { color: '#e6dac2', pattern: 'paper', patternColor: '#cdbd9c' },
    frame: { color: '#fffdf8', width: 12, radius: 2, shadow: true }, filter: 'vintage', preferredLayout: 'strip',
    title: { text: 'little memories', font: 'Caveat', size: 48, color: '#3a342c', style: 'bold' },
    date: { font: 'Caveat', color: '#6b6153', size: 28 },
    palette: ['#e6dac2', '#fffdf8', '#f5a3b7', '#f2c14e', '#8fa58a'], stickers: ['tape', 'tape-yellow', 'daisy', 'leaf-sprig', 'arrow', 'xoxo', 'scribble-circle'],
    decor: { tape: true, tilt: 3 }, swatch: { bg: '#e6dac2', fg: '#3a342c', accent: '#f5a3b7' },
  },
  {
    id: 'summer', name: 'Summer Memories', blurb: 'Sun-washed stripes, ice cream and golden-hour glow.', category: 'seasonal',
    background: { color: '#ffe5ad', pattern: 'stripes', patternColor: '#ffffff99' },
    frame: { color: '#ffffff', width: 12, radius: 12, shadow: false }, filter: 'warm', preferredLayout: 'strip',
    title: { text: 'hello summer', font: 'Pacifico', size: 36, color: '#e0702c' },
    date: { font: 'Inter', color: '#b9682f', size: 16 },
    palette: ['#ffe5ad', '#ffffff', '#e0702c', '#9cc0d8'], stickers: ['sun', 'palm', 'icecream', 'cherries', 'strawberry'],
    decor: { corners: ['sun', 'icecream'] }, swatch: { bg: '#ffe5ad', fg: '#e0702c', accent: '#ffffff' },
  },
  {
    id: 'birthday', name: 'Birthday', blurb: 'Confetti, candles and a big happy-birthday banner.', category: 'birthday',
    background: { color: '#fff3df', pattern: 'dots', patternColor: '#f2c14e66' },
    frame: { color: '#ffffff', width: 10, radius: 8, shadow: true }, filter: 'vivid', preferredLayout: 'grid',
    title: { text: 'happy birthday!', font: 'Fraunces', size: 40, color: '#d9402b', style: 'bold' },
    date: { font: 'Space Mono', color: '#8a6a3a', size: 16 },
    palette: ['#fff3df', '#d9402b', '#f2c14e', '#9cc0d8', '#f5a3b7'], stickers: ['cake', 'balloon', 'party-hat', 'gift', 'confetti'],
    decor: { corners: ['balloon', 'confetti'] }, swatch: { bg: '#fff3df', fg: '#d9402b', accent: '#f2c14e' },
  },
  {
    id: 'friendship', name: 'Friendship', blurb: 'Sage greens, marker scribbles and friendship bands.', category: 'friendship',
    background: { color: '#dde8d6', pattern: 'dots', patternColor: '#ffffff99' },
    frame: { color: '#ffffff', width: 10, radius: 8, shadow: false }, filter: 'none', preferredLayout: 'strip',
    title: { text: 'best friends', font: 'Permanent Marker', size: 38, color: '#2f4a32' },
    date: { font: 'Space Mono', color: '#4d6b50', size: 16 },
    palette: ['#dde8d6', '#ffffff', '#2f4a32', '#f2c14e'], stickers: ['bff', 'friendship-band', 'pinky', 'speech', 'smiley'],
    decor: { corners: ['bff', 'friendship-band'] }, swatch: { bg: '#dde8d6', fg: '#2f4a32', accent: '#ffffff' },
  },
  {
    id: 'romantic', name: 'Romantic', blurb: 'Deep wine, blush script and pressed-flower details.', category: 'romantic',
    background: { color: '#3a1820', pattern: 'none', patternColor: '#ffffff' },
    frame: { color: '#f1c6c0', width: 6, radius: 4, shadow: false }, filter: 'warm', preferredLayout: 'strip',
    title: { text: 'you & me', font: 'Dancing Script', size: 48, color: '#f1c6c0', style: 'bold' },
    date: { font: 'Inter', color: '#c99a95', size: 16 },
    palette: ['#3a1820', '#f1c6c0', '#e2453a', '#fffdf8'], stickers: ['heart', 'heart-outline', 'flower-pink', 'tulip', 'sparkle'],
    decor: { corners: ['flower-pink', 'heart'] }, swatch: { bg: '#3a1820', fg: '#f1c6c0', accent: '#e2453a' },
  },
  {
    id: 'christmas', name: 'Christmas', blurb: 'Evergreen, gold script and a gentle snowfall.', category: 'seasonal',
    background: { color: '#284534', pattern: 'dots', patternColor: '#ffffff40' },
    frame: { color: '#fffdf8', width: 10, radius: 6, shadow: false }, filter: 'warm', preferredLayout: 'strip',
    title: { text: 'merry & bright', font: 'DM Serif Display', size: 38, color: '#f2c14e' },
    date: { font: 'Space Mono', color: '#d9e6dc', size: 16 },
    palette: ['#284534', '#f2c14e', '#d9402b', '#fffdf8'], stickers: ['snowflake', 'xmas-tree', 'candy-cane', 'gift', 'star'],
    decor: { corners: ['snowflake', 'xmas-tree'] }, swatch: { bg: '#284534', fg: '#f2c14e', accent: '#d9402b' },
  },
  {
    id: 'neon', name: 'Neon', blurb: 'Late-night glow — hot pink frames on midnight.', category: 'retro',
    background: { color: '#0e0b14', pattern: 'grid', patternColor: '#ff3fa422' },
    frame: { color: '#ff3fa4', width: 6, radius: 14, shadow: true }, filter: 'vivid', preferredLayout: 'strip',
    title: { text: 'LATE NIGHT', font: 'Space Mono', size: 30, color: '#3dffd0', style: 'bold', letterSpacing: 8 },
    date: { font: 'Space Mono', color: '#ff3fa4', size: 16 },
    palette: ['#0e0b14', '#ff3fa4', '#3dffd0', '#f2c14e'], stickers: ['sparkle', 'flash-bulb', 'disco', 'star', 'heart-outline'],
    decor: { corners: ['flash-bulb', 'sparkle'] }, swatch: { bg: '#0e0b14', fg: '#3dffd0', accent: '#ff3fa4' },
  },
  {
    id: 'classic', name: 'Classic Mall Booth', blurb: 'The red-curtain original: crisp strip, bold PHOTOS stamp.', category: 'vintage',
    background: { color: '#d9402b', pattern: 'none', patternColor: '#ffffff' },
    frame: { color: '#ffffff', width: 0, radius: 0, shadow: false }, filter: 'none', preferredLayout: 'strip',
    title: { text: 'PHOTOS', font: 'Fraunces', size: 46, color: '#fffdf8', style: 'bold', letterSpacing: 10 },
    date: { font: 'Space Mono', color: '#ffd9cf', size: 16 },
    palette: ['#d9402b', '#fffdf8', '#1c1a17', '#f2c14e'], stickers: ['star', 'flash-bulb', 'camera', 'smiley'],
    decor: {}, swatch: { bg: '#d9402b', fg: '#fffdf8', accent: '#1c1a17' },
  },
]

export const THEME_MAP = new Map(THEMES.map((t) => [t.id, t]))
export function getTheme(id: string | undefined | null): Theme {
  return (id && THEME_MAP.get(id)) || THEMES[0]
}

export const FONT_CHOICES = [
  { family: 'Inter', label: 'Inter', kind: 'sans' },
  { family: 'Fraunces', label: 'Fraunces', kind: 'serif' },
  { family: 'DM Serif Display', label: 'DM Serif', kind: 'serif' },
  { family: 'Space Mono', label: 'Space Mono', kind: 'mono' },
  { family: 'Press Start 2P', label: 'Pixel', kind: 'display' },
  { family: 'Caveat', label: 'Caveat', kind: 'hand' },
  { family: 'Homemade Apple', label: 'Homemade', kind: 'hand' },
  { family: 'Dancing Script', label: 'Dancing', kind: 'hand' },
  { family: 'Pacifico', label: 'Pacifico', kind: 'hand' },
  { family: 'Permanent Marker', label: 'Marker', kind: 'hand' },
] as const
