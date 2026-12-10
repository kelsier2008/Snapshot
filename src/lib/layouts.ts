import {
  DEFAULT_ADJUST, MAX_PHOTOS, uid,
  type AssetRef, type DesignDoc, type DesignElement, type PhotoEl, type ShapeEl, type StickerEl, type TextEl,
} from './design'
import { getTheme, type LayoutKind, type Theme } from './themes'
import { STICKER_MAP } from './stickers'

export interface LayoutOption {
  id: LayoutKind
  name: string
  hint: string
  minPhotos: number
  maxPhotos: number
}

export const LAYOUTS: LayoutOption[] = [
  { id: 'strip', name: 'Classic strip', hint: 'Vertical 2×6 strip', minPhotos: 1, maxPhotos: MAX_PHOTOS },
  { id: 'grid', name: 'Four-cut grid', hint: 'Two-column grid', minPhotos: 2, maxPhotos: MAX_PHOTOS },
  { id: 'polaroid', name: 'Polaroids', hint: 'Instant-film prints', minPhotos: 1, maxPhotos: 9 },
  { id: 'mosaic', name: 'Hero mosaic', hint: 'One big + small shots', minPhotos: 3, maxPhotos: 9 },
  { id: 'row', name: 'Film row', hint: 'Horizontal strip', minPhotos: 2, maxPhotos: 6 },
]

export function layoutsFor(count: number) {
  return LAYOUTS.filter((l) => count >= l.minPhotos && count <= l.maxPhotos)
}

interface Rect { x: number; y: number; w: number; h: number; rotation?: number }
interface Geometry {
  width: number
  height: number
  photos: Rect[]
  /** polaroid-style card behind each photo, if any */
  cards?: Rect[]
  footer: Rect
}

/** Pure geometry: where the N photos go for a given layout and spacing. */
export function computeGeometry(kind: LayoutKind, n: number, gap: number, tilt = 0): Geometry {
  n = Math.max(1, Math.min(MAX_PHOTOS, Math.round(n)))
  switch (kind) {
    case 'grid': {
      const W = 1200, pad = 56
      const cols = n <= 6 ? 2 : 3
      const rows = Math.ceil(n / cols)
      const cw = (W - pad * 2 - gap * (cols - 1)) / cols
      const ch = cw * 1.25
      const photos: Rect[] = []
      for (let i = 0; i < n; i++) {
        const r = Math.floor(i / cols)
        const inRow = r === rows - 1 ? n - r * cols : cols
        const offset = ((cols - inRow) * (cw + gap)) / 2
        const c = i % cols
        photos.push({ x: pad + offset + c * (cw + gap), y: pad + r * (ch + gap), w: cw, h: ch })
      }
      const top = pad + rows * ch + (rows - 1) * gap
      return { width: W, height: top + 220, photos, footer: { x: 0, y: top, w: W, h: 220 } }
    }
    case 'polaroid': {
      if (n === 1) {
        const W = 1000, side = 64, ph = W - side * 2
        return {
          width: W, height: side + ph + 300,
          photos: [{ x: side, y: side, w: ph, h: ph }],
          footer: { x: 0, y: side + ph, w: W, h: 300 },
        }
      }
      const cols = n <= 4 ? 2 : 3
      const rows = Math.ceil(n / cols)
      const W = cols === 2 ? 1200 : 1500
      const pad = 70
      const cardW = (W - pad * 2 - gap * (cols - 1)) / cols
      const border = cardW * 0.06
      const cardH = cardW + border * 3.2
      const photos: Rect[] = []
      const cards: Rect[] = []
      for (let i = 0; i < n; i++) {
        const r = Math.floor(i / cols)
        const c = i % cols
        const inRow = r === rows - 1 ? n - r * cols : cols
        const offset = ((cols - inRow) * (cardW + gap)) / 2
        const rot = tilt ? ((i * 37) % 3 - 1) * tilt : 0
        const cx = pad + offset + c * (cardW + gap)
        const cy = pad + r * (cardH + gap)
        cards.push({ x: cx, y: cy, w: cardW, h: cardH, rotation: rot })
        // rotate the photo's offset inside the card around the card's origin
        const rad = (rot * Math.PI) / 180
        const dx = border, dy = border
        photos.push({
          x: cx + dx * Math.cos(rad) - dy * Math.sin(rad),
          y: cy + dx * Math.sin(rad) + dy * Math.cos(rad),
          w: cardW - border * 2, h: cardW - border * 2, rotation: rot,
        })
      }
      const top = pad + rows * cardH + (rows - 1) * gap
      return { width: W, height: top + 220, photos, cards, footer: { x: 0, y: top, w: W, h: 220 } }
    }
    case 'mosaic': {
      const W = 1200, pad = 56
      const heroH = (W - pad * 2) * 0.66
      const rest = n - 1
      const cols = rest <= 2 ? rest : rest === 4 ? 2 : 3
      const rows = Math.ceil(rest / cols)
      const cw = (W - pad * 2 - gap * (cols - 1)) / cols
      const ch = cw * 0.8
      const photos: Rect[] = [{ x: pad, y: pad, w: W - pad * 2, h: heroH }]
      for (let i = 0; i < rest; i++) {
        const r = Math.floor(i / cols), c = i % cols
        const inRow = r === rows - 1 ? rest - r * cols : cols
        const offset = ((cols - inRow) * (cw + gap)) / 2
        photos.push({ x: pad + offset + c * (cw + gap), y: pad + heroH + gap + r * (ch + gap), w: cw, h: ch })
      }
      const top = pad + heroH + gap + rows * ch + (rows - 1) * gap
      return { width: W, height: top + 220, photos, footer: { x: 0, y: top, w: W, h: 220 } }
    }
    case 'row': {
      const H = 760, pad = 56, ph = 480, pw = ph * 0.8
      const W = pad * 2 + n * pw + (n - 1) * gap
      const photos: Rect[] = Array.from({ length: n }, (_, i) => ({ x: pad + i * (pw + gap), y: pad, w: pw, h: ph }))
      return { width: W, height: H, photos, footer: { x: 0, y: pad + ph, w: W, h: H - pad - ph } }
    }
    case 'strip':
    default: {
      const W = 600, side = 40, pw = W - side * 2, ph = pw * 0.75
      const photos: Rect[] = Array.from({ length: n }, (_, i) => ({ x: side, y: side + i * (ph + gap), w: pw, h: ph }))
      const top = side + n * ph + (n - 1) * gap
      return { width: W, height: top + 230, photos, footer: { x: 0, y: top, w: W, h: 230 } }
    }
  }
}

function today() {
  return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()
}

function sticker(id: string, x: number, y: number, size: number, rotation = 0): StickerEl {
  const ratio = STICKER_MAP.get(id)?.ratio ?? 1
  return { id: uid('gen'), type: 'sticker', sticker: id, x, y, w: size * ratio, h: size, rotation }
}

/** Generated decorations — ids start with `gen_` so they can be rebuilt on re-spacing. */
function decorate(theme: Theme, _kind: LayoutKind, g: Geometry, photos: PhotoEl[], title?: string): DesignElement[] {
  const els: DesignElement[] = []
  const scale = g.width / 600
  const f = g.footer
  const s = Math.min(1.4, Math.max(1, scale * 0.75))

  if (g.cards) {
    for (const c of g.cards) {
      els.push({
        id: uid('gen'), type: 'shape', shape: 'rect', x: c.x, y: c.y, w: c.w, h: c.h, rotation: c.rotation ?? 0,
        fill: '#fffdf8', stroke: null, strokeWidth: 0, radius: 4, opacity: 1,
      } satisfies ShapeEl)
    }
  }

  // footer title + date
  const titleText = title ?? theme.title.text
  const titleEl: TextEl = {
    id: uid('gen'), type: 'text', role: 'title', text: titleText, x: f.x + 30, y: f.y + f.h * 0.22,
    w: f.w - 60, rotation: 0, fontFamily: theme.title.font, fontSize: theme.title.size * s, fill: theme.title.color,
    align: 'center', letterSpacing: theme.title.letterSpacing ?? 0, fontStyle: theme.title.style ?? 'normal',
    background: null, padding: 0,
  }
  els.push(titleEl)
  if (theme.date) {
    els.push({
      id: uid('gen'), type: 'text', role: 'date', text: today(), x: f.x + 30, y: f.y + f.h * 0.22 + theme.title.size * s * 1.5 + 8,
      w: f.w - 60, rotation: 0, fontFamily: theme.date.font, fontSize: theme.date.size * s, fill: theme.date.color,
      align: 'center', letterSpacing: 2, fontStyle: 'normal', background: null, padding: 0,
    })
  }

  // washi tape across the top of each photo
  if (theme.decor.tape) {
    photos.forEach((p, i) => {
      const tw = Math.min(160, p.w * 0.38), th = tw / 5
      els.push(sticker(i % 2 ? 'tape-yellow' : 'tape', p.x + p.w / 2 - tw / 2, p.y - th / 2, th, (i % 2 ? 4 : -5)))
    })
  }

  // corner stickers
  const corners = theme.decor.corners ?? []
  if (corners[0]) {
    const size = 92 * s
    els.push(sticker(corners[0], g.width - size - 10 * s, f.y + f.h - size - 14 * s, size, 12))
  }
  if (corners[1]) {
    const size = 80 * s
    els.push(sticker(corners[1], 12 * s, f.y + f.h - size - 18 * s, size, -10))
  }
  return els
}

export interface GenerateOptions {
  count: number
  layout: LayoutKind
  themeId: string
  gap?: number
  title?: string
  photos?: (AssetRef | undefined)[]
}

/** Build a complete design document for N photos, a layout and a theme. */
export function generateDesign(opts: GenerateOptions): DesignDoc {
  const theme = getTheme(opts.themeId)
  const gap = opts.gap ?? defaultGap(opts.layout)
  const g = computeGeometry(opts.layout, opts.count, gap, theme.decor.tilt ?? 0)
  const tiltStrip = opts.layout !== 'polaroid' && theme.decor.tilt ? theme.decor.tilt * 0.4 : 0
  const photos: PhotoEl[] = g.photos.map((r, i) => ({
    id: uid('photo'), type: 'photo', slot: i,
    x: r.x, y: r.y, w: r.w, h: r.h, rotation: r.rotation ?? (tiltStrip ? (i % 2 ? tiltStrip : -tiltStrip) : 0),
    src: opts.photos?.[i],
    crop: { zoom: 1, ox: 0, oy: 0 },
    adjust: { ...DEFAULT_ADJUST, filter: theme.filter },
    frame: { ...theme.frame, width: theme.frame.width * (g.width / 600) * (opts.layout === 'strip' ? 1 : 0.8) },
  }))
  const decor = decorate(theme, opts.layout, g, photos, opts.title)
  const cards = decor.filter((e) => e.type === 'shape')
  const rest = decor.filter((e) => e.type !== 'shape')
  return {
    version: 1,
    width: Math.round(g.width),
    height: Math.round(g.height),
    background: { ...theme.background, image: null, imageOpacity: 1 },
    elements: [...cards, ...photos, ...rest],
    meta: { themeId: theme.id, layout: opts.layout, gap },
  }
}

export function defaultGap(kind: LayoutKind) {
  return kind === 'strip' ? 20 : kind === 'polaroid' ? 40 : 24
}

/**
 * Change the spacing (or photo count) of a generated layout while keeping the user's
 * photos, crops, filters and any elements they added themselves.
 */
export function regenerate(doc: DesignDoc, changes: { gap?: number; count?: number; layout?: LayoutKind; themeId?: string }): DesignDoc {
  const layout = (changes.layout ?? doc.meta.layout) as LayoutKind | undefined
  if (!layout || !LAYOUTS.some((l) => l.id === layout)) return doc
  const oldPhotos = doc.elements.filter((e): e is PhotoEl => e.type === 'photo').sort((a, b) => a.slot - b.slot)
  const count = changes.count ?? oldPhotos.length
  const themeId = changes.themeId ?? doc.meta.themeId ?? 'korean'
  const oldTitle = doc.elements.find((e): e is TextEl => e.type === 'text' && e.role === 'title' && e.id.startsWith('gen'))
  const fresh = generateDesign({
    count, layout, themeId, gap: changes.gap ?? doc.meta.gap,
    title: changes.themeId ? undefined : oldTitle?.text,
  })
  const themeChanged = !!changes.themeId && changes.themeId !== doc.meta.themeId
  const userEls = doc.elements.filter((e) => e.type !== 'photo' && !e.id.startsWith('gen'))
  const elements = fresh.elements.map((e) => {
    if (e.type !== 'photo') return e
    const prev = oldPhotos[e.slot]
    if (!prev) return e
    return {
      ...e, id: prev.id, src: prev.src, crop: prev.crop,
      adjust: themeChanged ? { ...prev.adjust, filter: e.adjust.filter } : prev.adjust,
      frame: themeChanged ? e.frame : prev.frame,
    }
  })
  return {
    ...fresh,
    background: themeChanged ? fresh.background : doc.background,
    elements: [...elements, ...userEls],
  }
}

/** Canvas presets for the custom booth creator. */
export const CANVAS_PRESETS = [
  { id: 'strip', name: 'Photo strip', w: 600, h: 1800 },
  { id: 'polaroid', name: 'Polaroid', w: 1080, h: 1300 },
  { id: 'square', name: 'Square', w: 1080, h: 1080 },
  { id: 'portrait', name: 'Portrait 4:5', w: 1080, h: 1350 },
  { id: 'landscape', name: 'Landscape 3:2', w: 1800, h: 1200 },
  { id: 'story', name: 'Story 9:16', w: 1080, h: 1920 },
] as const

/** A blank freeform canvas with N photo frames arranged as a starting point. */
export function blankDesign(width: number, height: number, frames: number, background = '#fffdf8'): DesignDoc {
  const n = Math.max(0, Math.min(MAX_PHOTOS, frames))
  const els: PhotoEl[] = []
  if (n > 0) {
    const landscape = width > height
    const cols = n === 1 ? 1 : landscape ? Math.min(n, Math.ceil(Math.sqrt(n * 1.5))) : Math.min(n, Math.max(1, Math.round(Math.sqrt(n * (width / height)))))
    const rows = Math.ceil(n / cols)
    const pad = Math.min(width, height) * 0.07
    const gap = Math.min(width, height) * 0.035
    const footer = height * 0.12
    const cw = (width - pad * 2 - gap * (cols - 1)) / cols
    const ch = Math.min(cw * 1.1, (height - pad * 2 - footer - gap * (rows - 1)) / rows)
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols), c = i % cols
      const inRow = r === rows - 1 ? n - r * cols : cols
      const offset = ((cols - inRow) * (cw + gap)) / 2
      els.push({
        id: uid('photo'), type: 'photo', slot: i, x: pad + offset + c * (cw + gap), y: pad + r * (ch + gap), w: cw, h: ch, rotation: 0,
        crop: { zoom: 1, ox: 0, oy: 0 }, adjust: { ...DEFAULT_ADJUST },
        frame: { color: '#ffffff', width: 0, radius: 8, shadow: false },
      })
    }
  }
  return {
    version: 1, width, height,
    background: { color: background, pattern: 'none', patternColor: '#00000014', image: null, imageOpacity: 1 },
    elements: els,
    meta: { layout: 'freeform' },
  }
}
