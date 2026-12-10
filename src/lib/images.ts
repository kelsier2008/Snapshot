import { supabase } from './supabase'
import type { Adjustments, AssetRef, FilterPreset } from './design'
import { uid } from './design'

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PUBLIC_BUCKETS = new Set(['templates', 'avatars'])

export class ImageError extends Error {}

/** Validate an image file chosen by the user. */
export function validateImageFile(file: File) {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new ImageError(`"${file.name}" is not a supported image. Use JPEG, PNG or WebP.`)
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ImageError(`"${file.name}" is larger than 15 MB.`)
  }
}

/** Sniff the first bytes so a renamed non-image cannot slip through. */
export async function sniffImage(blob: Blob): Promise<boolean> {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  const webp = b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45
  return jpeg || png || webp
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new ImageError('Could not load image'))
    img.src = src
  })
}

/** Downscale + re-encode. Strips EXIF metadata (incl. GPS) as a side effect. */
export async function compressImage(source: Blob | HTMLCanvasElement, maxSide = 2400, type = 'image/jpeg', quality = 0.9): Promise<{ blob: Blob; width: number; height: number }> {
  let bmp: CanvasImageSource, w: number, h: number
  if (source instanceof HTMLCanvasElement) {
    bmp = source; w = source.width; h = source.height
  } else {
    const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' } as ImageBitmapOptions)
    bmp = bitmap; w = bitmap.width; h = bitmap.height
  }
  const scale = Math.min(1, maxSide / Math.max(w, h))
  const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale))
  const canvas = document.createElement('canvas')
  canvas.width = cw; canvas.height = ch
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, cw, ch)
  if ('close' in bmp && typeof (bmp as ImageBitmap).close === 'function') (bmp as ImageBitmap).close()
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new ImageError('Encoding failed'))), type, quality))
  return { blob, width: cw, height: ch }
}

/** Accept a user file: validate, verify bytes, normalise. */
export async function prepareUpload(file: File) {
  validateImageFile(file)
  if (!(await sniffImage(file))) throw new ImageError(`"${file.name}" does not look like a real image file.`)
  return compressImage(file)
}

// ---------------------------------------------------------------------------
// Local (unsaved) images — kept in memory only until the user chooses to save.
// ---------------------------------------------------------------------------
const localBlobs = new Map<string, { blob: Blob; url: string; width: number; height: number }>()

export function registerLocal(blob: Blob, width: number, height: number): AssetRef {
  const id = uid('img')
  localBlobs.set(id, { blob, url: URL.createObjectURL(blob), width, height })
  return { local: id }
}
export function getLocal(id: string) {
  return localBlobs.get(id)
}
export function releaseLocal(id: string) {
  const e = localBlobs.get(id)
  if (e) URL.revokeObjectURL(e.url)
  localBlobs.delete(id)
}

// ---------------------------------------------------------------------------
// Resolving refs to displayable URLs. Private buckets use short-lived signed URLs.
// ---------------------------------------------------------------------------
const signedCache = new Map<string, { url: string; expires: number }>()
const SIGN_SECONDS = 60 * 60

export async function resolveRef(ref: AssetRef): Promise<string> {
  if ('local' in ref) {
    const l = localBlobs.get(ref.local)
    if (!l) throw new ImageError('This photo is no longer available on this device')
    return l.url
  }
  return resolvePath(ref.bucket, ref.path)
}

export async function resolvePath(bucket: string, path: string): Promise<string> {
  if (PUBLIC_BUCKETS.has(bucket)) return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
  const key = `${bucket}/${path}`
  const hit = signedCache.get(key)
  if (hit && hit.expires > Date.now() + 60_000) return hit.url
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, SIGN_SECONDS)
  if (error || !data) throw new ImageError('You do not have access to this photo')
  signedCache.set(key, { url: data.signedUrl, expires: Date.now() + SIGN_SECONDS * 1000 })
  return data.signedUrl
}

/** Batch-sign many paths of one bucket (gallery grids). */
export async function resolvePaths(bucket: string, paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  if (!paths.length) return out
  if (PUBLIC_BUCKETS.has(bucket)) {
    for (const p of paths) out[p] = supabase.storage.from(bucket).getPublicUrl(p).data.publicUrl
    return out
  }
  const todo: string[] = []
  for (const p of paths) {
    const hit = signedCache.get(`${bucket}/${p}`)
    if (hit && hit.expires > Date.now() + 60_000) out[p] = hit.url
    else todo.push(p)
  }
  if (todo.length) {
    const { data } = await supabase.storage.from(bucket).createSignedUrls(todo, SIGN_SECONDS)
    for (const d of data ?? []) {
      if (d.signedUrl && d.path) {
        out[d.path] = d.signedUrl
        signedCache.set(`${bucket}/${d.path}`, { url: d.signedUrl, expires: Date.now() + SIGN_SECONDS * 1000 })
      }
    }
  }
  return out
}

const imgCache = new Map<string, Promise<HTMLImageElement>>()
export function loadRef(ref: AssetRef): Promise<HTMLImageElement> {
  const key = 'local' in ref ? `local:${ref.local}` : `${ref.bucket}/${ref.path}`
  let p = imgCache.get(key)
  if (!p) {
    p = resolveRef(ref).then(loadImage)
    p.catch(() => imgCache.delete(key))
    imgCache.set(key, p)
  }
  return p
}

// ---------------------------------------------------------------------------
// Photo adjustments — pure pixel operations, identical on screen and in exports.
// ---------------------------------------------------------------------------
const PRESETS: Record<FilterPreset, { sat: number; con: number; bri: number; sepia: number; warm: number; fade: number; gray: boolean }> = {
  none: { sat: 0, con: 0, bri: 0, sepia: 0, warm: 0, fade: 0, gray: false },
  bw: { sat: 0, con: 0.08, bri: 0, sepia: 0, warm: 0, fade: 0, gray: true },
  noir: { sat: 0, con: 0.3, bri: -0.04, sepia: 0, warm: 0, fade: 0, gray: true },
  sepia: { sat: 0, con: 0, bri: 0.02, sepia: 0.85, warm: 0, fade: 0.04, gray: false },
  warm: { sat: 0.08, con: 0.04, bri: 0.02, sepia: 0, warm: 0.12, fade: 0, gray: false },
  cool: { sat: 0, con: 0.04, bri: 0, sepia: 0, warm: -0.12, fade: 0, gray: false },
  vintage: { sat: -0.2, con: -0.08, bri: 0.03, sepia: 0.28, warm: 0.06, fade: 0.1, gray: false },
  fade: { sat: -0.12, con: -0.14, bri: 0.05, sepia: 0, warm: 0.02, fade: 0.12, gray: false },
  vivid: { sat: 0.35, con: 0.12, bri: 0.02, sepia: 0, warm: 0.02, fade: 0, gray: false },
}

export const FILTER_LABELS: { id: FilterPreset; label: string }[] = [
  { id: 'none', label: 'Original' }, { id: 'fade', label: 'Soft' }, { id: 'vintage', label: 'Vintage' },
  { id: 'warm', label: 'Golden' }, { id: 'cool', label: 'Cool' }, { id: 'vivid', label: 'Vivid' },
  { id: 'sepia', label: 'Sepia' }, { id: 'bw', label: 'B&W' }, { id: 'noir', label: 'Noir' },
]

export function isIdentity(a: Adjustments) {
  return a.filter === 'none' && !a.brightness && !a.contrast && !a.saturation
}

/** Apply adjustments to an image, returning a canvas (capped for performance). */
export function processImage(img: HTMLImageElement | HTMLCanvasElement, a: Adjustments, maxSide = 2000): HTMLCanvasElement {
  const iw = img instanceof HTMLImageElement ? img.naturalWidth : img.width
  const ih = img instanceof HTMLImageElement ? img.naturalHeight : img.height
  const scale = Math.min(1, maxSide / Math.max(iw, ih))
  const w = Math.max(1, Math.round(iw * scale)), h = Math.max(1, Math.round(ih * scale))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, w, h)
  if (isIdentity(a)) return c
  const p = PRESETS[a.filter] ?? PRESETS.none
  const bri = (a.brightness + p.bri) * 255 * 0.5
  const conAmt = Math.max(-0.95, a.contrast * 0.8 + p.con)
  const con = (1 + conAmt) / (1 - Math.min(0.95, Math.max(-0.95, conAmt)) * 0.5)
  const sat = Math.max(0, 1 + a.saturation + p.sat)
  const data = ctx.getImageData(0, 0, w, h)
  const d = data.data
  const fadeLift = p.fade * 255
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2]
    // brightness + contrast around mid-grey
    r = (r - 128) * con + 128 + bri
    g = (g - 128) * con + 128 + bri
    b = (b - 128) * con + 128 + bri
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if (p.gray) {
      r = g = b = lum
    } else {
      r = lum + (r - lum) * sat
      g = lum + (g - lum) * sat
      b = lum + (b - lum) * sat
    }
    if (p.sepia) {
      const sr = lum * 1.07 + 20, sg = lum * 0.95 + 6, sb = lum * 0.78 - 8
      r = r + (sr - r) * p.sepia; g = g + (sg - g) * p.sepia; b = b + (sb - b) * p.sepia
    }
    if (p.warm) { r += p.warm * 60; b -= p.warm * 60 }
    if (fadeLift) { r = r * (1 - p.fade) + fadeLift; g = g * (1 - p.fade) + fadeLift; b = b * (1 - p.fade) + fadeLift }
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r
    d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b
  }
  ctx.putImageData(data, 0, 0)
  return c
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new ImageError('Export failed'))), type, quality))
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function safeFilename(s: string) {
  return (s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'snaproom').slice(0, 60)
}
