/**
 * Canvas renderers for chat photos: Polaroid cards and "looks" for photo replies.
 * The card is rendered to one image, so the design and the photo always travel together.
 */
import type { FilterPreset } from './design'
import { ensureFont } from './fonts'
import { processImage } from './images'
import { loadStickerImage } from './stickers'
import type { Signature } from './messages'

export const POLAROID_W = 1000
export const POLAROID_H = 1220
const SIDE = 56
const TOP = 56
const PHOTO = POLAROID_W - SIDE * 2 // square photo window
const BOTTOM_Y = TOP + PHOTO

export const POLAROID_BORDERS = [
  { id: 'white', label: 'Classic', color: '#fbfaf6', ink: '#1c1a17' },
  { id: 'cream', label: 'Cream', color: '#f3ead8', ink: '#1c1a17' },
  { id: 'blush', label: 'Blush', color: '#f7d3da', ink: '#3a1820' },
  { id: 'sky', label: 'Sky', color: '#d7e8f4', ink: '#1d3446' },
  { id: 'sage', label: 'Sage', color: '#dde8d6', ink: '#284534' },
  { id: 'butter', label: 'Butter', color: '#fbe7a9', ink: '#3d2f0c' },
  { id: 'kraft', label: 'Kraft', color: '#c9a77c', ink: '#2c1e0e' },
  { id: 'ink', label: 'Midnight', color: '#1f1c19', ink: '#f5efe4' },
] as const
export type PolaroidBorder = (typeof POLAROID_BORDERS)[number]['id']

export const POLAROID_BACKGROUNDS = [
  { id: 'plain', label: 'Plain' },
  { id: 'paper', label: 'Paper grain' },
  { id: 'dots', label: 'Dots' },
  { id: 'grid', label: 'Grid' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'hearts', label: 'Hearts' },
  { id: 'confetti', label: 'Confetti' },
] as const
export type PolaroidBackground = (typeof POLAROID_BACKGROUNDS)[number]['id']

export const CAPTION_FONTS = ['Caveat', 'Homemade Apple', 'Dancing Script', 'Permanent Marker', 'Pacifico', 'Space Mono', 'Fraunces']

export interface PlacedOnCard { id: string; x: number; y: number; s: number; r: number }

export interface PolaroidDesign {
  border: PolaroidBorder
  background: PolaroidBackground
  filter: FilterPreset
  caption: string
  font: string
  dateStamp: boolean
  signature: Signature | null
  stickers: PlacedOnCard[]
}

export const DEFAULT_POLAROID: PolaroidDesign = {
  border: 'white', background: 'plain', filter: 'none', caption: '', font: 'Caveat', dateStamp: false, signature: null, stickers: [],
}

function seeded(n: number) {
  let s = n >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x, y + r * 0.9)
  ctx.bezierCurveTo(x - r * 1.4, y - r * 0.1, x - r * 0.6, y - r * 1.2, x, y - r * 0.4)
  ctx.bezierCurveTo(x + r * 0.6, y - r * 1.2, x + r * 1.4, y - r * 0.1, x, y + r * 0.9)
  ctx.fill()
}

function drawPattern(ctx: CanvasRenderingContext2D, bg: PolaroidBackground, ink: string, w: number, h: number) {
  ctx.save()
  ctx.fillStyle = ink
  ctx.strokeStyle = ink
  const rnd = seeded(42)
  switch (bg) {
    case 'paper':
      ctx.globalAlpha = 0.05
      for (let i = 0; i < 2600; i++) ctx.fillRect(rnd() * w, rnd() * h, 1.6, 1.6)
      break
    case 'dots':
      ctx.globalAlpha = 0.12
      for (let y = 18; y < h; y += 36) for (let x = 18 + ((y / 36) % 2) * 18; x < w; x += 36) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill() }
      break
    case 'grid':
      ctx.globalAlpha = 0.1; ctx.lineWidth = 2
      for (let x = 0; x < w; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke() }
      for (let y = 0; y < h; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke() }
      break
    case 'stripes':
      ctx.globalAlpha = 0.08; ctx.lineWidth = 16
      for (let x = -h; x < w; x += 48) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h, 0); ctx.stroke() }
      break
    case 'hearts':
      ctx.globalAlpha = 0.14
      ctx.fillStyle = '#d9402b'
      for (let y = 30; y < h; y += 70) for (let x = 30 + ((y / 70) % 2) * 35; x < w; x += 70) heart(ctx, x, y, 10)
      break
    case 'confetti': {
      const colors = ['#d9402b', '#f2c14e', '#9cc0d8', '#8fa58a', '#f5a3b7']
      ctx.globalAlpha = 0.5
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = colors[i % colors.length]
        ctx.save(); ctx.translate(rnd() * w, rnd() * h); ctx.rotate(rnd() * Math.PI)
        ctx.fillRect(-7, -3, 14, 6); ctx.restore()
      }
      break
    }
    default:
      break
  }
  ctx.restore()
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (ctx.measureText(test).width <= maxW || !line) line = test
    else { lines.push(line); line = w }
    if (lines.length === maxLines) break
  }
  if (line && lines.length < maxLines) lines.push(line)
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    let last = lines[maxLines - 1]
    while (last.length > 1 && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1)
    lines[maxLines - 1] = last + '…'
  }
  return lines
}

export function drawSignature(ctx: CanvasRenderingContext2D, sig: Signature, x: number, y: number, w: number, h: number) {
  ctx.save()
  if (sig.type === 'typed') {
    ctx.fillStyle = sig.color
    let size = h * 0.7
    ctx.font = `${size}px "${sig.font}"`
    while (ctx.measureText(sig.text).width > w && size > 12) { size -= 2; ctx.font = `${size}px "${sig.font}"` }
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillText(sig.text, x + w, y + h / 2)
  } else {
    ctx.translate(x, y)
    ctx.scale(w / 300, h / 100)
    ctx.strokeStyle = sig.color
    ctx.lineWidth = 3.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const d of sig.paths) ctx.stroke(new Path2D(d))
  }
  ctx.restore()
}

function dateText(d = new Date()) {
  return `'${String(d.getFullYear()).slice(2)} ${String(d.getMonth() + 1).padStart(2, ' ')} ${String(d.getDate()).padStart(2, ' ')}`
}

function drawDateStamp(ctx: CanvasRenderingContext2D, right: number, bottom: number, size: number) {
  ctx.save()
  ctx.font = `bold ${size}px "Space Mono"`
  ctx.textAlign = 'right'
  ctx.textBaseline = 'bottom'
  ctx.shadowColor = 'rgba(255,120,40,0.9)'
  ctx.shadowBlur = size * 0.4
  ctx.fillStyle = '#ff8a3d'
  ctx.fillText(dateText(), right, bottom)
  ctx.restore()
}

/** Cover-crop an image into a rectangle. */
function drawCover(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height)
  const sw = w / s, sh = h / s
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h)
}

export async function renderPolaroid(photo: HTMLImageElement | HTMLCanvasElement, d: PolaroidDesign, scale = 1): Promise<HTMLCanvasElement> {
  const border = POLAROID_BORDERS.find((b) => b.id === d.border) ?? POLAROID_BORDERS[0]
  await Promise.all([ensureFont(d.font), ensureFont('Space Mono', 'bold'), d.signature?.type === 'typed' ? ensureFont(d.signature.font) : null])
  const stickerImgs = await Promise.all(d.stickers.map((s) => loadStickerImage(s.id).catch(() => null)))
  const c = document.createElement('canvas')
  c.width = Math.round(POLAROID_W * scale)
  c.height = Math.round(POLAROID_H * scale)
  const ctx = c.getContext('2d')!
  ctx.scale(scale, scale)
  // card
  ctx.fillStyle = border.color
  ctx.fillRect(0, 0, POLAROID_W, POLAROID_H)
  drawPattern(ctx, d.background, border.ink, POLAROID_W, POLAROID_H)
  // photo with a thin inner shadow, like a real print
  const processed = processImage(photo, { brightness: 0, contrast: 0, saturation: 0, filter: d.filter }, 1400)
  ctx.save()
  ctx.fillStyle = '#000'
  ctx.fillRect(SIDE - 1, TOP - 1, PHOTO + 2, PHOTO + 2)
  drawCover(ctx, processed, SIDE, TOP, PHOTO, PHOTO)
  const g = ctx.createLinearGradient(0, TOP, 0, TOP + 40)
  g.addColorStop(0, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(SIDE, TOP, PHOTO, 40)
  ctx.restore()
  if (d.dateStamp) drawDateStamp(ctx, SIDE + PHOTO - 28, TOP + PHOTO - 22, 38)
  // caption
  const caption = d.caption.trim()
  if (caption) {
    ctx.save()
    ctx.fillStyle = border.ink
    const size = d.font === 'Space Mono' ? 40 : d.font === 'Homemade Apple' ? 46 : d.font === 'Pacifico' ? 52 : 66
    ctx.font = `${size}px "${d.font}"`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const lines = wrap(ctx, caption, PHOTO - (d.signature ? 120 : 40), 2)
    const lh = size * 1.12
    const startY = BOTTOM_Y + (d.signature ? 92 : 122) - ((lines.length - 1) * lh) / 2
    lines.forEach((l, i) => ctx.fillText(l, POLAROID_W / 2, startY + i * lh))
    ctx.restore()
  }
  if (d.signature) drawSignature(ctx, { ...d.signature, color: d.signature.color === '#1c1a17' ? border.ink : d.signature.color }, POLAROID_W - SIDE - 300, POLAROID_H - 104, 300, 84)
  // stickers last, on top of everything
  d.stickers.forEach((s, i) => {
    const img = stickerImgs[i]
    if (!img) return
    const size = 180 * s.s
    ctx.save()
    ctx.translate(s.x * POLAROID_W, s.y * POLAROID_H)
    ctx.rotate((s.r * Math.PI) / 180)
    ctx.shadowColor = 'rgba(0,0,0,0.18)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3
    ctx.drawImage(img, -size / 2, -size / 2, size, size)
    ctx.restore()
  })
  return c
}

// ---------------------------------------------------------------------------
// Looks for photo replies
// ---------------------------------------------------------------------------
export const PHOTO_LOOKS = [
  { id: 'plain', label: 'As shot', filter: 'none' as FilterPreset, frame: 'none' },
  { id: 'snapshot', label: 'Snapshot', filter: 'warm' as FilterPreset, frame: 'snapshot' },
  { id: 'film', label: 'Film strip', filter: 'vintage' as FilterPreset, frame: 'film' },
  { id: 'noir', label: 'Noir', filter: 'noir' as FilterPreset, frame: 'black' },
  { id: 'dreamy', label: 'Dreamy', filter: 'fade' as FilterPreset, frame: 'soft' },
  { id: 'sunny', label: 'Golden hour', filter: 'warm' as FilterPreset, frame: 'none' },
  { id: 'vivid', label: 'Vivid', filter: 'vivid' as FilterPreset, frame: 'none' },
  { id: 'sepia', label: 'Old letter', filter: 'sepia' as FilterPreset, frame: 'deckle' },
] as const
export type PhotoLook = (typeof PHOTO_LOOKS)[number]['id']

export function renderLook(photo: HTMLImageElement | HTMLCanvasElement, lookId: PhotoLook, maxSide = 1800): HTMLCanvasElement {
  const look = PHOTO_LOOKS.find((l) => l.id === lookId) ?? PHOTO_LOOKS[0]
  const p = processImage(photo, { brightness: 0, contrast: 0, saturation: 0, filter: look.filter }, maxSide)
  if (look.frame === 'none') return p
  const w = p.width, h = p.height
  const u = Math.max(w, h) / 100
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')!
  if (look.frame === 'film') {
    const band = 7 * u
    c.width = w; c.height = h + band * 2
    ctx.fillStyle = '#16110d'; ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(p, 0, band)
    ctx.fillStyle = '#efe6d2'
    for (let x = u * 2; x < w; x += u * 5) {
      ctx.beginPath(); ctx.roundRect(x, band * 0.28, u * 2.6, band * 0.44, u * 0.5); ctx.fill()
      ctx.beginPath(); ctx.roundRect(x, h + band + band * 0.28, u * 2.6, band * 0.44, u * 0.5); ctx.fill()
    }
    ctx.font = `bold ${u * 1.8}px "Space Mono"`; ctx.fillStyle = '#f2a33a'; ctx.textBaseline = 'middle'
    ctx.fillText('SNAPROOM 400', u * 3, h + band * 1.82)
    return c
  }
  if (look.frame === 'snapshot' || look.frame === 'soft' || look.frame === 'deckle') {
    const m = look.frame === 'soft' ? 3 * u : 4 * u
    c.width = w + m * 2; c.height = h + m * 2 + (look.frame === 'snapshot' ? 0 : 0)
    ctx.fillStyle = look.frame === 'deckle' ? '#f1e4c8' : '#fbfaf6'
    if (look.frame === 'deckle') {
      // torn-edge border
      ctx.beginPath()
      const step = u * 1.6
      const jag = (i: number) => (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * u * 1.2
      let i = 0
      ctx.moveTo(0, jag(i++))
      for (let x = 0; x <= c.width; x += step) ctx.lineTo(x, jag(i++))
      for (let y = 0; y <= c.height; y += step) ctx.lineTo(c.width - jag(i++), y)
      for (let x = c.width; x >= 0; x -= step) ctx.lineTo(x, c.height - jag(i++))
      for (let y = c.height; y >= 0; y -= step) ctx.lineTo(jag(i++), y)
      ctx.closePath(); ctx.fill()
    } else {
      ctx.fillRect(0, 0, c.width, c.height)
    }
    if (look.frame === 'soft') { ctx.save(); ctx.beginPath(); ctx.roundRect(m, m, w, h, u * 2); ctx.clip(); ctx.drawImage(p, m, m); ctx.restore() }
    else ctx.drawImage(p, m, m)
    if (look.frame === 'snapshot') drawDateStamp(ctx, m + w - u * 2.5, m + h - u * 2, u * 3.6)
    return c
  }
  // black: thick black border
  const m = 5 * u
  c.width = w + m * 2; c.height = h + m * 2
  ctx.fillStyle = '#0d0c0b'; ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(p, m, m)
  return c
}

/** Draw a full design-less strip (used for previews of group strips). */
export function stripLayout(slots: number) {
  return { cols: slots <= 4 ? 1 : 2, rows: slots <= 4 ? slots : Math.ceil(slots / 2) }
}
