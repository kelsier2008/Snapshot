/**
 * The SNAPROOM design document.
 *
 * Every creation — a themed photo strip, a freeform custom booth, a personal or community
 * template — is one of these JSON documents. The editor, the custom booth creator, the
 * exporter and the database all share this single model.
 */

/** Where an image lives. `local` images exist only in this browser tab until the user saves. */
export type AssetRef = { bucket: string; path: string } | { local: string }

export type FilterPreset = 'none' | 'bw' | 'sepia' | 'warm' | 'cool' | 'vintage' | 'fade' | 'vivid' | 'noir'

export interface Adjustments {
  brightness: number // -1 .. 1
  contrast: number // -1 .. 1
  saturation: number // -1 .. 1
  filter: FilterPreset
}

export interface FrameStyle {
  color: string
  width: number
  radius: number
  shadow: boolean
}

interface Base {
  id: string
  x: number
  y: number
  rotation: number
  locked?: boolean
}

export interface PhotoEl extends Base {
  type: 'photo'
  w: number
  h: number
  slot: number
  src?: AssetRef
  /** zoom >= 1, ox/oy pan in -1..1 of the available overflow */
  crop: { zoom: number; ox: number; oy: number }
  adjust: Adjustments
  frame: FrameStyle
}

export interface TextEl extends Base {
  type: 'text'
  w: number
  text: string
  fontFamily: string
  fontSize: number
  fill: string
  align: 'left' | 'center' | 'right'
  letterSpacing: number
  fontStyle: 'normal' | 'bold' | 'italic' | 'bold italic'
  background: string | null
  padding: number
  role?: 'caption' | 'signature' | 'date' | 'title'
}

export interface StickerEl extends Base {
  type: 'sticker'
  w: number
  h: number
  sticker: string
}

export interface DoodleEl extends Base {
  type: 'doodle'
  points: number[]
  stroke: string
  strokeWidth: number
}

export interface ShapeEl extends Base {
  type: 'shape'
  shape: 'rect' | 'circle'
  w: number
  h: number
  fill: string
  stroke: string | null
  strokeWidth: number
  radius: number
  opacity: number
}

export type DesignElement = PhotoEl | TextEl | StickerEl | DoodleEl | ShapeEl

export type BackgroundPattern = 'none' | 'dots' | 'grid' | 'stripes' | 'checker' | 'paper' | 'hearts' | 'film'

export interface DesignBackground {
  color: string
  pattern: BackgroundPattern
  patternColor: string
  image?: AssetRef | null
  imageOpacity?: number
}

export interface DesignDoc {
  version: 1
  width: number
  height: number
  background: DesignBackground
  elements: DesignElement[]
  meta: {
    themeId?: string
    layout?: string
    /** spacing used by the generator (for the spacing slider) */
    gap?: number
  }
}

export const MAX_PHOTOS = 12
export const DEFAULT_ADJUST: Adjustments = { brightness: 0, contrast: 0, saturation: 0, filter: 'none' }

export function uid(prefix = 'el') {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${rnd}`
}

export function photoElements(doc: DesignDoc): PhotoEl[] {
  return doc.elements.filter((e): e is PhotoEl => e.type === 'photo').sort((a, b) => a.slot - b.slot)
}

export function countPhotoSlots(doc: DesignDoc) {
  return photoElements(doc).length
}

/** Assign images (in order) into the photo slots of a design. */
export function fillSlots(doc: DesignDoc, refs: (AssetRef | undefined)[]): DesignDoc {
  const slots = photoElements(doc)
  const bySlot = new Map(slots.map((p, i) => [p.id, refs[i]]))
  return {
    ...doc,
    elements: doc.elements.map((e) =>
      e.type === 'photo' && bySlot.has(e.id)
        ? { ...e, src: bySlot.get(e.id), crop: { zoom: 1, ox: 0, oy: 0 } }
        : e,
    ),
  }
}

/** Remove all personal photographs (used when turning a design into a template). */
export function stripPhotos(doc: DesignDoc): DesignDoc {
  return {
    ...doc,
    elements: doc.elements.map((e) => (e.type === 'photo' ? { ...e, src: undefined, crop: { zoom: 1, ox: 0, oy: 0 } } : e)),
  }
}

export function cloneDoc(doc: DesignDoc): DesignDoc {
  return JSON.parse(JSON.stringify(doc)) as DesignDoc
}

/** Collect every AssetRef referenced by a document. */
export function collectRefs(doc: DesignDoc): AssetRef[] {
  const refs: AssetRef[] = []
  if (doc.background.image) refs.push(doc.background.image)
  for (const e of doc.elements) if (e.type === 'photo' && e.src) refs.push(e.src)
  return refs
}

export function refKey(ref: AssetRef): string {
  return 'local' in ref ? `local:${ref.local}` : `${ref.bucket}/${ref.path}`
}

export function isLocal(ref: AssetRef | undefined | null): ref is { local: string } {
  return !!ref && 'local' in ref
}

/** Light structural validation so corrupted / hostile JSON cannot crash the editor. */
export function sanitizeDoc(input: unknown): DesignDoc {
  const d = (input ?? {}) as Partial<DesignDoc>
  const clampNum = (v: unknown, lo: number, hi: number, dflt: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt
  const str = (v: unknown, dflt: string, max = 400) => (typeof v === 'string' ? v.slice(0, max) : dflt)
  const width = clampNum(d.width, 200, 4000, 600)
  const height = clampNum(d.height, 200, 6000, 1800)
  const bg = (d.background ?? {}) as Partial<DesignBackground>
  const elements: DesignElement[] = []
  for (const raw of Array.isArray(d.elements) ? d.elements.slice(0, 300) : []) {
    const e = raw as DesignElement
    if (!e || typeof e !== 'object') continue
    const base = {
      id: str(e.id, uid(), 60),
      x: clampNum(e.x, -5000, 10000, 0),
      y: clampNum(e.y, -5000, 10000, 0),
      rotation: clampNum(e.rotation, -3600, 3600, 0),
      locked: !!e.locked,
    }
    if (e.type === 'photo') {
      elements.push({
        ...base, type: 'photo',
        w: clampNum(e.w, 10, 6000, 300), h: clampNum(e.h, 10, 6000, 300),
        slot: clampNum(e.slot, 0, 99, 0),
        src: sanitizeRef(e.src),
        crop: { zoom: clampNum(e.crop?.zoom, 1, 5, 1), ox: clampNum(e.crop?.ox, -1, 1, 0), oy: clampNum(e.crop?.oy, -1, 1, 0) },
        adjust: {
          brightness: clampNum(e.adjust?.brightness, -1, 1, 0),
          contrast: clampNum(e.adjust?.contrast, -1, 1, 0),
          saturation: clampNum(e.adjust?.saturation, -1, 1, 0),
          filter: (['none', 'bw', 'sepia', 'warm', 'cool', 'vintage', 'fade', 'vivid', 'noir'] as const).includes(e.adjust?.filter as FilterPreset)
            ? (e.adjust!.filter as FilterPreset) : 'none',
        },
        frame: {
          color: str(e.frame?.color, '#ffffff', 40), width: clampNum(e.frame?.width, 0, 200, 0),
          radius: clampNum(e.frame?.radius, 0, 400, 0), shadow: !!e.frame?.shadow,
        },
      })
    } else if (e.type === 'text') {
      elements.push({
        ...base, type: 'text', w: clampNum(e.w, 20, 6000, 300), text: str(e.text, '', 500),
        fontFamily: str(e.fontFamily, 'Inter', 60), fontSize: clampNum(e.fontSize, 6, 600, 32),
        fill: str(e.fill, '#1c1a17', 40), align: (['left', 'center', 'right'] as const).includes(e.align) ? e.align : 'center',
        letterSpacing: clampNum(e.letterSpacing, -10, 80, 0),
        fontStyle: (['normal', 'bold', 'italic', 'bold italic'] as const).includes(e.fontStyle) ? e.fontStyle : 'normal',
        background: typeof e.background === 'string' ? e.background.slice(0, 40) : null,
        padding: clampNum(e.padding, 0, 200, 0),
        role: (['caption', 'signature', 'date', 'title'] as const).includes(e.role as never) ? e.role : undefined,
      })
    } else if (e.type === 'sticker') {
      elements.push({ ...base, type: 'sticker', w: clampNum(e.w, 8, 4000, 100), h: clampNum(e.h, 8, 4000, 100), sticker: str(e.sticker, 'heart', 40) })
    } else if (e.type === 'doodle') {
      const pts = Array.isArray(e.points) ? e.points.slice(0, 4000).map((n) => clampNum(n, -10000, 10000, 0)) : []
      elements.push({ ...base, type: 'doodle', points: pts, stroke: str(e.stroke, '#1c1a17', 40), strokeWidth: clampNum(e.strokeWidth, 1, 100, 6) })
    } else if (e.type === 'shape') {
      elements.push({
        ...base, type: 'shape', shape: e.shape === 'circle' ? 'circle' : 'rect',
        w: clampNum(e.w, 1, 8000, 100), h: clampNum(e.h, 1, 8000, 100), fill: str(e.fill, '#000000', 40),
        stroke: typeof e.stroke === 'string' ? e.stroke.slice(0, 40) : null, strokeWidth: clampNum(e.strokeWidth, 0, 100, 0),
        radius: clampNum(e.radius, 0, 2000, 0), opacity: clampNum(e.opacity, 0, 1, 1),
      })
    }
  }
  return {
    version: 1,
    width,
    height,
    background: {
      color: str(bg.color, '#ffffff', 40),
      pattern: (['none', 'dots', 'grid', 'stripes', 'checker', 'paper', 'hearts', 'film'] as const).includes(bg.pattern as BackgroundPattern)
        ? (bg.pattern as BackgroundPattern) : 'none',
      patternColor: str(bg.patternColor, '#00000014', 40),
      image: sanitizeRef(bg.image ?? undefined) ?? null,
      imageOpacity: clampNum(bg.imageOpacity, 0, 1, 1),
    },
    elements,
    meta: {
      themeId: typeof d.meta?.themeId === 'string' ? d.meta.themeId.slice(0, 40) : undefined,
      layout: typeof d.meta?.layout === 'string' ? d.meta.layout.slice(0, 40) : undefined,
      gap: typeof d.meta?.gap === 'number' ? clampNum(d.meta.gap, 0, 400, 24) : undefined,
    },
  }
}

const ALLOWED_BUCKETS = new Set(['photos', 'room-photos', 'templates'])
function sanitizeRef(ref: unknown): AssetRef | undefined {
  if (!ref || typeof ref !== 'object') return undefined
  const r = ref as Record<string, unknown>
  // `local` refs point at in-memory blobs of one browser tab; stored documents never carry them
  if (typeof r.bucket === 'string' && typeof r.path === 'string' && ALLOWED_BUCKETS.has(r.bucket) && !r.path.includes('..')) {
    return { bucket: r.bucket, path: r.path.slice(0, 300) }
  }
  return undefined
}
