import { describe, expect, it } from 'vitest'
import { LAYOUTS, computeGeometry, generateDesign, layoutsFor, regenerate, blankDesign } from './layouts'
import { THEMES, getTheme } from './themes'
import { STICKER_MAP, STICKER_CATEGORIES } from './stickers'
import { countPhotoSlots, fillSlots, sanitizeDoc, stripPhotos, MAX_PHOTOS, photoElements } from './design'

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5

describe('layout generation', () => {
  for (const layout of LAYOUTS) {
    for (let n = layout.minPhotos; n <= layout.maxPhotos; n++) {
      it(`${layout.id} × ${n}: exactly n slots, inside the canvas, no overlap`, () => {
        const g = computeGeometry(layout.id, n, 20)
        expect(g.photos).toHaveLength(n)
        for (const p of g.photos) {
          expect(p.w).toBeGreaterThan(0)
          expect(p.h).toBeGreaterThan(0)
          expect(p.x).toBeGreaterThanOrEqual(0)
          expect(p.y).toBeGreaterThanOrEqual(0)
          expect(p.x + p.w).toBeLessThanOrEqual(g.width + 0.5)
          expect(p.y + p.h).toBeLessThanOrEqual(g.height + 0.5)
        }
        if (layout.id !== 'polaroid') {
          for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) expect(overlap(g.photos[i], g.photos[j])).toBe(false)
        }
      })
    }
  }

  it('layoutsFor only offers layouts that support the count', () => {
    expect(layoutsFor(1).map((l) => l.id)).toEqual(expect.arrayContaining(['strip', 'polaroid']))
    expect(layoutsFor(1).map((l) => l.id)).not.toContain('mosaic')
    expect(layoutsFor(MAX_PHOTOS).length).toBeGreaterThan(0)
  })

  it('every theme generates a valid design for 1..8 photos', () => {
    for (const t of THEMES) {
      for (let n = 1; n <= 8; n++) {
        const doc = generateDesign({ count: n, layout: 'strip', themeId: t.id })
        expect(countPhotoSlots(doc)).toBe(n)
        expect(doc.meta.themeId).toBe(t.id)
        // round-trips through the sanitiser unchanged in shape
        expect(countPhotoSlots(sanitizeDoc(JSON.parse(JSON.stringify(doc))))).toBe(n)
      }
    }
  })

  it('has 15 themes with unique ids and only real stickers', () => {
    expect(THEMES).toHaveLength(15)
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(15)
    for (const t of THEMES) for (const s of [...t.stickers, ...(t.decor.corners ?? []), ...(t.decor.scatter ?? [])]) expect(STICKER_MAP.has(s), `${t.id}: ${s}`).toBe(true)
    expect(getTheme('nope').id).toBeTruthy()
  })

  it('has 11 sticker categories, each populated', () => {
    expect(STICKER_CATEGORIES).toHaveLength(11)
    for (const c of STICKER_CATEGORIES) expect([...STICKER_MAP.values()].some((s) => s.category === c.id), c.id).toBe(true)
  })
})

describe('regenerate', () => {
  const ref = (i: number) => ({ bucket: 'photos', path: `u/p${i}.jpg` })
  it('keeps photos, crops and user elements when changing spacing, count and layout', () => {
    let doc = fillSlots(generateDesign({ count: 4, layout: 'strip', themeId: 'korean' }), [0, 1, 2, 3].map(ref))
    photoElements(doc).find((p) => p.slot === 1)!.crop.zoom = 2
    doc = { ...doc, elements: [...doc.elements, { id: 'el_user', type: 'sticker', sticker: 'heart', x: 1, y: 2, w: 50, h: 50, rotation: 0 }] }

    const spaced = regenerate(doc, { gap: 60 })
    expect(spaced.meta.gap).toBe(60)
    expect(photoElements(spaced).map((p) => p.src)).toEqual([0, 1, 2, 3].map(ref))
    expect(photoElements(spaced).find((p) => p.slot === 1)!.crop.zoom).toBe(2)
    expect(spaced.elements.some((e) => e.id === 'el_user')).toBe(true)

    const more = regenerate(spaced, { count: 6 })
    expect(countPhotoSlots(more)).toBe(6)
    expect(photoElements(more).filter((p) => p.src)).toHaveLength(4)

    const fewer = regenerate(more, { count: 2, layout: 'grid' })
    expect(countPhotoSlots(fewer)).toBe(2)
    expect(fewer.meta.layout).toBe('grid')
  })

  it('switching theme swaps the background but keeps photos', () => {
    const doc = fillSlots(generateDesign({ count: 3, layout: 'strip', themeId: 'korean' }), [0, 1, 2].map(ref))
    const neon = regenerate(doc, { themeId: 'neon' })
    expect(neon.background.color).toBe(getTheme('neon').background.color)
    expect(photoElements(neon).map((p) => p.src)).toEqual([0, 1, 2].map(ref))
  })

  it('stripPhotos removes every photo source (used for template previews and publishing)', () => {
    const doc = fillSlots(generateDesign({ count: 3, layout: 'grid', themeId: 'retro-film' }), [0, 1, 2].map(ref))
    expect(photoElements(stripPhotos(doc)).every((p) => !p.src)).toBe(true)
  })

  it('blankDesign creates the requested number of free frames', () => {
    expect(countPhotoSlots(blankDesign(1080, 1080, 5))).toBe(5)
  })
})

describe('sanitizeDoc', () => {
  it('drops refs to non-allowlisted buckets and path traversal', () => {
    const doc = sanitizeDoc({
      width: 600, height: 900,
      background: { image: { bucket: 'exports', path: 'someone/else.jpg' } },
      elements: [
        { type: 'photo', id: 'a', x: 0, y: 0, w: 100, h: 100, slot: 0, src: { bucket: 'auth', path: 'x' } },
        { type: 'photo', id: 'b', x: 0, y: 0, w: 100, h: 100, slot: 1, src: { bucket: 'photos', path: '../../etc/passwd' } },
        { type: 'photo', id: 'c', x: 0, y: 0, w: 100, h: 100, slot: 2, src: { bucket: 'photos', path: 'uid/ok.jpg' } },
      ],
    })
    expect(doc.background.image).toBeNull()
    const ps = photoElements(doc)
    expect(ps[0].src).toBeUndefined()
    expect(ps[1].src).toBeUndefined()
    expect(ps[2].src).toEqual({ bucket: 'photos', path: 'uid/ok.jpg' })
  })

  it('clamps sizes, strips unknown element types and never keeps local blob refs', () => {
    const doc = sanitizeDoc({
      width: 1e9, height: -5,
      elements: [
        { type: 'script', id: 'x' },
        { type: 'text', id: 't', x: 0, y: 0, text: 'a'.repeat(5000), fontSize: 99999 },
        { type: 'photo', id: 'p', slot: 0, src: { local: 'blob:abc' } },
        'garbage', null,
      ],
    })
    expect(doc.width).toBe(4000)
    expect(doc.height).toBe(200)
    expect(doc.elements).toHaveLength(2)
    const t = doc.elements.find((e) => e.type === 'text')!
    expect(t.type === 'text' && t.text.length).toBe(500)
    expect(t.type === 'text' && t.fontSize).toBe(600)
    expect(photoElements(doc)[0].src).toBeUndefined()
  })

  it('handles total garbage', () => {
    for (const g of [null, undefined, 42, 'x', [], { elements: 'nope' }]) expect(sanitizeDoc(g).elements).toEqual([])
  })
})
