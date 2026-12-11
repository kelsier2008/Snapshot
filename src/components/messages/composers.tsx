/* Creative composers: Polaroids, photo replies, letters, time capsules and group strips. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Camera as CameraIcon, FlipHorizontal, ImagePlus, RefreshCw, Send, Trash2, RotateCw, Minus, Plus, X } from 'lucide-react'
import { Button, Modal, Segmented, Toggle, useToast } from '../ui'
import { CameraView, useCamera, type CameraViewHandle } from '../Camera'
import { canvasToBlob, loadImage, prepareUpload, FILTER_LABELS } from '../../lib/images'
import { errorMessage } from '../../lib/supabase'
import {
  sendCapsule, sendLetter, sendPhotos, sendPolaroid, startStrip, MAX_VOICE_POLAROID_MS,
  type CapsuleDesign, type LetterEnvelope, type LetterFont, type LetterPaper, type PlacedSticker, type Signature,
} from '../../lib/messages'
import {
  CAPTION_FONTS, DEFAULT_POLAROID, PHOTO_LOOKS, POLAROID_BACKGROUNDS, POLAROID_BORDERS, POLAROID_H, POLAROID_W,
  renderLook, renderPolaroid, type PhotoLook, type PolaroidDesign,
} from '../../lib/polaroid'
import { stickerDataUrl } from '../../lib/stickers'
import { SignaturePad, StickerTray, VoiceRecorder, useRecorder } from './parts'
import { ENVELOPES, INKS, LETTER_FONTS, LetterSheet, PAPERS, Envelope } from './letters'
import { CAPSULE_DESIGNS, CapsuleArt } from './capsules'

interface Shot { blob: Blob; width: number; height: number; url: string }

function useObjectUrls() {
  const urls = useRef(new Set<string>())
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])
  return useCallback((blob: Blob) => { const u = URL.createObjectURL(blob); urls.current.add(u); return u }, [])
}

/** Camera (turned on only by a tap) or upload. */
export function PhotoSource({ onPhoto, label = 'Snap' }: { onPhoto: (s: { blob: Blob; width: number; height: number }) => void; label?: string }) {
  const cam = useCamera()
  const view = useRef<CameraViewHandle>(null)
  const file = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const pick = async (f: File | undefined) => {
    if (!f) return
    try { onPhoto(await prepareUpload(f)) } catch (e) { toast('error', errorMessage(e)) }
  }
  return (
    <div>
      <CameraView ref={view} cam={cam} mirror={cam.facing === 'user'} aspect={1} className="mx-auto max-w-sm" onUpload={() => file.current?.click()} />
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        {cam.status === 'live' && (
          <>
            {cam.canSwitch && <Button type="button" variant="outline" size="icon" aria-label="Switch camera" onClick={cam.switchCamera}><FlipHorizontal className="h-4 w-4" /></Button>}
            <Button type="button" variant="primary" loading={busy} onClick={async () => {
              setBusy(true)
              try { const r = await view.current?.shoot(3); if (r) { cam.stop(); onPhoto(r) } } finally { setBusy(false) }
            }}><CameraIcon className="h-4 w-4" /> {label} (3s)</Button>
          </>
        )}
        <Button type="button" variant="outline" onClick={() => file.current?.click()}><ImagePlus className="h-4 w-4" /> Upload a photo</Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Polaroid
// ---------------------------------------------------------------------------
export function PolaroidComposer({ open, onClose, conversationId, replyTo, myName, onSent }: {
  open: boolean; onClose: () => void; conversationId: string; replyTo?: string | null; myName: string; onSent?: () => void
}) {
  const toast = useToast()
  const objectUrl = useObjectUrls()
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null)
  const [d, setD] = useState<PolaroidDesign>(DEFAULT_POLAROID)
  const [tab, setTab] = useState<'frame' | 'words' | 'sign' | 'stickers' | 'voice'>('frame')
  const [sel, setSel] = useState<number | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const recorder = useRecorder(MAX_VOICE_POLAROID_MS)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ i: number; dx: number; dy: number } | null>(null)
  const { discard } = recorder

  useEffect(() => {
    if (!open) { setPhoto(null); setD(DEFAULT_POLAROID); setSel(null); setPreview(null); setTab('frame'); discard() }
  }, [open, discard])

  // live preview (stickers are DOM overlays while editing, so dragging stays smooth)
  useEffect(() => {
    if (!photo) return
    let alive = true
    const t = setTimeout(async () => {
      const c = await renderPolaroid(photo, { ...d, stickers: [] }, 0.5)
      const b = await canvasToBlob(c, 'image/jpeg', 0.85)
      if (alive) setPreview(objectUrl(b))
    }, 120)
    return () => { alive = false; clearTimeout(t) }
  }, [photo, d.border, d.background, d.filter, d.caption, d.font, d.dateStamp, d.signature, objectUrl])

  const addSticker = (id: string) => {
    setD((x) => ({ ...x, stickers: [...x.stickers, { id, x: 0.2 + Math.random() * 0.6, y: 0.18 + Math.random() * 0.5, s: 0.8, r: Math.round(Math.random() * 30 - 15) }] }))
    setSel(d.stickers.length)
  }
  const updateSticker = (i: number, patch: Partial<PlacedSticker>) => setD((x) => ({ ...x, stickers: x.stickers.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))

  const send = async () => {
    if (!photo) return
    setSending(true)
    try {
      const c = await renderPolaroid(photo, d, 1)
      const blob = await canvasToBlob(c, 'image/jpeg', 0.9)
      const voice = recorder.clip ? { blob: recorder.clip.blob, durationMs: recorder.clip.durationMs } : null
      await sendPolaroid(conversationId, blob, { width: c.width, height: c.height }, d.caption.trim(), {
        border: d.border, background: d.background, font: d.font, stickers: d.stickers.length, signed: !!d.signature,
      }, voice, replyTo)
      onSent?.()
      onClose()
    } catch (e) { toast('error', errorMessage(e)) } finally { setSending(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title={photo ? 'Design your Polaroid' : 'Polaroid message'} wide>
      {!photo ? (
        <PhotoSource onPhoto={async (s) => setPhoto(await loadImage(objectUrl(s.blob)))} />
      ) : (
        <div className="grid gap-5 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <div ref={box} className="relative mx-auto w-full max-w-[340px] touch-none select-none" style={{ aspectRatio: `${POLAROID_W} / ${POLAROID_H}` }}
              onPointerMove={(e) => {
                if (!drag.current || !box.current) return
                const r = box.current.getBoundingClientRect()
                updateSticker(drag.current.i, { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width - drag.current.dx)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height - drag.current.dy)) })
              }}
              onPointerUp={() => { drag.current = null }}>
              {preview ? <img src={preview} alt="Polaroid preview" className="h-full w-full rotate-[-1.5deg] shadow-lift" draggable={false} /> : <div className="h-full w-full animate-pulse bg-paper-2" />}
              {d.stickers.map((s, i) => (
                <img key={i} src={stickerDataUrl(s.id)} alt="" draggable={false}
                  onPointerDown={(e) => {
                    const r = box.current!.getBoundingClientRect()
                    drag.current = { i, dx: (e.clientX - r.left) / r.width - s.x, dy: (e.clientY - r.top) / r.height - s.y }
                    ;(e.target as Element).setPointerCapture?.(e.pointerId)
                    setSel(i); setTab('stickers')
                  }}
                  className={clsx('absolute cursor-grab touch-none drop-shadow', sel === i && 'outline outline-2 outline-offset-2 outline-red')}
                  style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${18 * s.s}%`, transform: `translate(-50%, -50%) rotate(${s.r}deg)` }} />
              ))}
            </div>
            <div className="mt-3 flex justify-center">
              <Button type="button" variant="ghost" size="sm" onClick={() => setPhoto(null)}><RefreshCw className="h-4 w-4" /> Change photo</Button>
            </div>
          </div>
          <div className="min-w-0">
            <Segmented value={tab} onChange={setTab} className="mb-3 flex w-full [&>button]:flex-1 [&>button]:px-2" options={[
              { value: 'frame', label: 'Frame' }, { value: 'words', label: 'Words' }, { value: 'sign', label: 'Sign' },
              { value: 'stickers', label: 'Stickers' }, { value: 'voice', label: 'Voice' },
            ]} />
            {tab === 'frame' && (
              <div className="space-y-4">
                <div>
                  <p className="label-mono mb-2">Border</p>
                  <div className="flex flex-wrap gap-2">
                    {POLAROID_BORDERS.map((b) => (
                      <button type="button" key={b.id} onClick={() => setD((x) => ({ ...x, border: b.id }))} aria-label={`${b.label} border`} aria-pressed={d.border === b.id}
                        className={clsx('h-9 w-9 rounded-md border-2 shadow-print', d.border === b.id ? 'border-red' : 'border-line')} style={{ background: b.color }} />
                    ))}
                  </div>
                </div>
                <div>
                  <p className="label-mono mb-2">Background</p>
                  <div className="flex flex-wrap gap-1.5">
                    {POLAROID_BACKGROUNDS.map((b) => (
                      <button type="button" key={b.id} onClick={() => setD((x) => ({ ...x, background: b.id }))} aria-pressed={d.background === b.id}
                        className={clsx('rounded-full px-3 py-1 text-sm', d.background === b.id ? 'bg-ink text-paper' : 'bg-paper-2')}>{b.label}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="label-mono mb-2">Film</p>
                  <div className="flex flex-wrap gap-1.5">
                    {FILTER_LABELS.map((f) => (
                      <button type="button" key={f.id} onClick={() => setD((x) => ({ ...x, filter: f.id }))} aria-pressed={d.filter === f.id}
                        className={clsx('rounded-full px-3 py-1 text-sm', d.filter === f.id ? 'bg-ink text-paper' : 'bg-paper-2')}>{f.label}</button>
                    ))}
                  </div>
                </div>
                <Toggle checked={d.dateStamp} onChange={(v) => setD((x) => ({ ...x, dateStamp: v }))} label="Orange date stamp" hint="Like an old point-and-shoot" />
              </div>
            )}
            {tab === 'words' && (
              <div className="space-y-3">
                <label className="block">
                  <span className="label-mono">Caption</span>
                  <input className="field mt-1" maxLength={80} value={d.caption} onChange={(e) => setD((x) => ({ ...x, caption: e.target.value }))} placeholder="summer ’26, the good kind of tired" />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CAPTION_FONTS.map((f) => (
                    <button type="button" key={f} onClick={() => setD((x) => ({ ...x, font: f }))} aria-pressed={d.font === f}
                      className={clsx('rounded-lg border px-3 py-1 text-lg leading-tight', d.font === f ? 'border-ink bg-ink text-paper' : 'border-line bg-card')}
                      style={{ fontFamily: `'${f}'` }}>Aa</button>
                  ))}
                </div>
              </div>
            )}
            {tab === 'sign' && (
              <div className="space-y-2">
                <SignaturePad value={d.signature} onChange={(s) => setD((x) => ({ ...x, signature: s }))} defaultName={myName} />
                <p className="text-xs text-ink-3">Your signature sits in the bottom corner of the card. Clear the text to leave it unsigned.</p>
              </div>
            )}
            {tab === 'stickers' && (
              <div className="space-y-3">
                <StickerTray onPick={addSticker} max={10} count={d.stickers.length} />
                {sel !== null && d.stickers[sel] && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-paper-2 p-2">
                    <span className="label-mono mr-auto">Selected</span>
                    <Button type="button" size="icon" variant="ghost" aria-label="Smaller" onClick={() => updateSticker(sel, { s: Math.max(0.4, d.stickers[sel].s - 0.15) })}><Minus className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label="Bigger" onClick={() => updateSticker(sel, { s: Math.min(2, d.stickers[sel].s + 0.15) })}><Plus className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label="Rotate" onClick={() => updateSticker(sel, { r: (d.stickers[sel].r + 15) % 360 })}><RotateCw className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label="Remove sticker" onClick={() => { setD((x) => ({ ...x, stickers: x.stickers.filter((_, j) => j !== sel) })); setSel(null) }}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                )}
                <p className="text-xs text-ink-3">Drag stickers on the card to place them.</p>
              </div>
            )}
            {tab === 'voice' && (
              <div className="space-y-2">
                <VoiceRecorder recorder={recorder} />
                <p className="text-xs text-ink-3">A voice Polaroid plays when they tap the card. Up to a minute.</p>
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2 border-t border-line pt-4">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="button" variant="primary" loading={sending} disabled={recorder.state === 'recording'} onClick={send}><Send className="h-4 w-4" /> Send Polaroid</Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Photo reply / camera shortcut
// ---------------------------------------------------------------------------
export function PhotoComposer({ open, onClose, conversationId, replyTo, replyLabel, startWith = 'camera', onSent }: {
  open: boolean; onClose: () => void; conversationId: string; replyTo?: string | null; replyLabel?: string | null; startWith?: 'camera' | 'upload'; onSent?: () => void
}) {
  const toast = useToast()
  const objectUrl = useObjectUrls()
  const [shots, setShots] = useState<Shot[]>([])
  const [capturing, setCapturing] = useState(true)
  const [look, setLook] = useState<PhotoLook>('plain')
  const [caption, setCaption] = useState('')
  const [lookPreview, setLookPreview] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) { setShots([]); setCapturing(true); setLook('plain'); setCaption(''); setLookPreview(null); return }
    if (startWith === 'upload') { setCapturing(false); setTimeout(() => file.current?.click(), 50) }
  }, [open, startWith])

  // a preview of the first photo in the chosen look
  useEffect(() => {
    const first = shots[0]
    if (!first) { setLookPreview(null); return }
    let alive = true
    loadImage(first.url).then(async (img) => {
      const c = renderLook(img, look, 900)
      const b = await canvasToBlob(c, 'image/jpeg', 0.85)
      if (alive) setLookPreview(objectUrl(b))
    }).catch(() => {})
    return () => { alive = false }
  }, [shots, look, objectUrl])

  const addFiles = async (files: FileList | null) => {
    for (const f of Array.from(files ?? []).slice(0, 10 - shots.length)) {
      try { const p = await prepareUpload(f); setShots((s) => [...s, { ...p, url: objectUrl(p.blob) }]) } catch (e) { toast('error', errorMessage(e)) }
    }
    setCapturing(false)
  }

  const send = async () => {
    setSending(true)
    try {
      const canvases: HTMLCanvasElement[] = []
      for (const s of shots) canvases.push(renderLook(await loadImage(s.url), look))
      await sendPhotos(conversationId, canvases, { caption: caption.trim(), replyTo, look })
      onSent?.()
      onClose()
    } catch (e) { toast('error', errorMessage(e)) } finally { setSending(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title={replyTo ? 'Reply with a photo' : 'Send photos'} wide>
      {replyLabel && <p className="-mt-2 mb-3 truncate text-sm text-ink-3">Replying to: <span className="italic">{replyLabel}</span></p>}
      <input ref={file} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      {capturing && shots.length < 10 ? (
        <>
          <PhotoSource onPhoto={(s) => { setShots((x) => [...x, { ...s, url: objectUrl(s.blob) }]); setCapturing(false) }} />
          {shots.length > 0 && <div className="mt-3 text-center"><Button type="button" variant="ghost" size="sm" onClick={() => setCapturing(false)}>Back to {shots.length} photo{shots.length > 1 ? 's' : ''}</Button></div>}
        </>
      ) : (
        <div className="space-y-4">
          {lookPreview && <img src={lookPreview} alt="Preview with the chosen look" className="mx-auto max-h-[42vh] rounded-lg shadow-print" />}
          <div className="flex gap-2 overflow-x-auto pb-1 scroll-thin">
            {shots.map((s, i) => (
              <div key={s.url} className="relative shrink-0">
                <img src={s.url} alt={`Photo ${i + 1}`} className="h-16 w-16 rounded-lg object-cover" />
                <button type="button" onClick={() => setShots((x) => x.filter((_, j) => j !== i))} aria-label={`Remove photo ${i + 1}`}
                  className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-ink text-paper"><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {shots.length < 10 && (
              <>
                <button type="button" onClick={() => setCapturing(true)} className="grid h-16 w-16 shrink-0 place-items-center rounded-lg border border-dashed border-line text-ink-3" aria-label="Take another photo"><CameraIcon className="h-5 w-5" /></button>
                <button type="button" onClick={() => file.current?.click()} className="grid h-16 w-16 shrink-0 place-items-center rounded-lg border border-dashed border-line text-ink-3" aria-label="Upload more photos"><ImagePlus className="h-5 w-5" /></button>
              </>
            )}
          </div>
          <div>
            <p className="label-mono mb-2">Look</p>
            <div className="flex flex-wrap gap-1.5">
              {PHOTO_LOOKS.map((l) => (
                <button type="button" key={l.id} onClick={() => setLook(l.id)} aria-pressed={look === l.id}
                  className={clsx('rounded-full px-3 py-1 text-sm', look === l.id ? 'bg-ink text-paper' : 'bg-paper-2')}>{l.label}</button>
              ))}
            </div>
          </div>
          <input className="field" maxLength={500} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Add a caption (optional)" aria-label="Caption" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="button" variant="primary" loading={sending} disabled={!shots.length} onClick={send}><Send className="h-4 w-4" /> Send {shots.length > 1 ? `${shots.length} photos` : 'photo'}</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Letters
// ---------------------------------------------------------------------------
export function LetterComposer({ open, onClose, conversationId, toName, myName, onSent }: {
  open: boolean; onClose: () => void; conversationId: string; toName: string; myName: string; onSent?: () => void
}) {
  const toast = useToast()
  const [envelope, setEnvelope] = useState<LetterEnvelope>('kraft')
  const [paper, setPaper] = useState<LetterPaper>('cream')
  const [font, setFont] = useState<LetterFont>('Caveat')
  const [ink, setInk] = useState(INKS[0])
  const [body, setBody] = useState('')
  const [stickers, setStickers] = useState<PlacedSticker[]>([])
  const [signature, setSignature] = useState<Signature | null>(null)
  const [tab, setTab] = useState<'write' | 'style' | 'stickers' | 'sign'>('write')
  const [sending, setSending] = useState(false)
  const [sealing, setSealing] = useState(false)
  const sheet = useRef<HTMLDivElement>(null)
  const drag = useRef<number | null>(null)

  useEffect(() => {
    if (!open) { setBody(''); setStickers([]); setSignature(null); setTab('write'); setSealing(false) }
  }, [open])

  const send = async () => {
    setSending(true)
    try {
      setSealing(true)
      await new Promise((r) => setTimeout(r, 900))
      await sendLetter(conversationId, { envelope, paper, font, ink, body: body.trim(), stickers, signature })
      onSent?.()
      onClose()
    } catch (e) { setSealing(false); toast('error', errorMessage(e)) } finally { setSending(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Write a letter" wide>
      {sealing ? (
        <div className="mx-auto max-w-sm py-8">
          <motion.div initial={{ y: 0, scale: 1 }} animate={{ y: [0, 0, -20], scale: [1, 0.96, 0.9], rotate: [0, 0, -4] }} transition={{ duration: 0.9 }}>
            <Envelope envelope={envelope} to={toName} from={myName} />
          </motion.div>
          <p className="mt-4 text-center font-hand text-2xl">Sealed and on its way…</p>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="min-w-0 space-y-3">
            <Segmented value={tab} onChange={setTab} options={[{ value: 'write', label: 'Write' }, { value: 'style', label: 'Paper' }, { value: 'stickers', label: 'Stickers' }, { value: 'sign', label: 'Sign' }]} />
            {tab === 'write' && (
              <>
                <textarea className="field min-h-48 resize-y" maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Dear ${toName},`} aria-label="Letter text" style={{ fontFamily: `'${font}', cursive`, fontSize: 18 }} />
                <p className="text-right font-mono text-xs text-ink-3">{body.length}/5000</p>
              </>
            )}
            {tab === 'style' && (
              <div className="space-y-4">
                <div>
                  <p className="label-mono mb-2">Envelope</p>
                  <div className="grid grid-cols-5 gap-2">
                    {ENVELOPES.map((e) => (
                      <button type="button" key={e.id} onClick={() => setEnvelope(e.id)} aria-pressed={envelope === e.id} aria-label={`${e.label} envelope`}
                        className={clsx('rounded-lg p-0.5', envelope === e.id ? 'ring-2 ring-red' : '')}>
                        <Envelope envelope={e.id} to="" from="" small sealed />
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="label-mono mb-2">Paper</p>
                  <div className="flex flex-wrap gap-1.5">
                    {PAPERS.map((p) => <button type="button" key={p.id} onClick={() => setPaper(p.id)} aria-pressed={paper === p.id} className={clsx('rounded-full px-3 py-1 text-sm', paper === p.id ? 'bg-ink text-paper' : 'bg-paper-2')}>{p.label}</button>)}
                  </div>
                </div>
                <div>
                  <p className="label-mono mb-2">Handwriting</p>
                  <div className="flex flex-wrap gap-1.5">
                    {LETTER_FONTS.map((f) => <button type="button" key={f.id} onClick={() => setFont(f.id)} aria-pressed={font === f.id} className={clsx('rounded-lg border px-3 py-1 text-lg leading-tight', font === f.id ? 'border-ink bg-ink text-paper' : 'border-line bg-card')} style={{ fontFamily: `'${f.id}'` }}>{f.label}</button>)}
                  </div>
                </div>
                <div>
                  <p className="label-mono mb-2">Ink</p>
                  <div className="flex gap-2">
                    {INKS.map((c) => <button type="button" key={c} onClick={() => setInk(c)} aria-label={`Ink ${c}`} aria-pressed={ink === c} className={clsx('h-8 w-8 rounded-full border-2', ink === c ? 'border-red' : 'border-card')} style={{ background: c }} />)}
                  </div>
                </div>
              </div>
            )}
            {tab === 'stickers' && (
              <>
                <StickerTray max={12} count={stickers.length} onPick={(id) => setStickers((s) => [...s, { id, x: 15 + Math.random() * 70, y: 12 + Math.random() * 70, r: Math.round(Math.random() * 30 - 15), s: 1 }])} />
                <p className="text-xs text-ink-3">Drag stickers on the letter to move them; double-click one to remove it.</p>
              </>
            )}
            {tab === 'sign' && <SignaturePad value={signature} onChange={setSignature} defaultName={myName} color={ink} />}
          </div>
          <div>
            <div ref={sheet} className="touch-none select-none"
              onPointerMove={(e) => {
                if (drag.current === null || !sheet.current) return
                const r = sheet.current.getBoundingClientRect()
                const x = Math.min(98, Math.max(2, ((e.clientX - r.left) / r.width) * 100))
                const y = Math.min(98, Math.max(2, ((e.clientY - r.top) / r.height) * 100))
                setStickers((s) => s.map((st, j) => (j === drag.current ? { ...st, x, y } : st)))
              }}
              onPointerUp={() => { drag.current = null }}>
              <LetterSheet letter={{ paper, font, ink, body, stickers, signature }} from={myName} className="max-h-[56vh] min-h-[320px] overflow-y-auto"
                editableStickers={(s, i) => (
                  <img key={i} src={stickerDataUrl(s.id)} alt="" draggable={false} title="Drag to move, double-click to remove"
                    onPointerDown={(e) => { drag.current = i; (e.target as Element).setPointerCapture?.(e.pointerId) }}
                    onDoubleClick={() => setStickers((x) => x.filter((_, j) => j !== i))}
                    className="absolute cursor-grab touch-none drop-shadow-sm"
                    style={{ left: `${s.x}%`, top: `${s.y}%`, width: 64 * s.s, height: 64 * s.s, transform: `translate(-50%, -50%) rotate(${s.r}deg)` }} />
                )} />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="button" variant="primary" loading={sending} disabled={!body.trim()} onClick={send}><Send className="h-4 w-4" /> Seal &amp; send</Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Time capsule
// ---------------------------------------------------------------------------
function localInputValue(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function CapsuleComposer({ open, onClose, conversationId, onSent }: { open: boolean; onClose: () => void; conversationId: string; onSent?: () => void }) {
  const toast = useToast()
  const objectUrl = useObjectUrls()
  const [design, setDesign] = useState<CapsuleDesign>('tin')
  const [body, setBody] = useState('')
  const [when, setWhen] = useState(() => localInputValue(new Date(Date.now() + 7 * 86400_000)))
  const [photos, setPhotos] = useState<Shot[]>([])
  const [sending, setSending] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!open) { setBody(''); setPhotos([]); setDesign('tin'); setWhen(localInputValue(new Date(Date.now() + 7 * 86400_000))) } }, [open])
  const presets = useMemo(() => [
    { label: 'Tomorrow', at: () => new Date(Date.now() + 86400_000) },
    { label: 'In a week', at: () => new Date(Date.now() + 7 * 86400_000) },
    { label: 'In a month', at: () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d } },
    { label: 'In a year', at: () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d } },
  ], [])
  const unlock = new Date(when)
  const valid = !Number.isNaN(unlock.getTime()) && unlock.getTime() > Date.now() + 60_000
  const send = async () => {
    setSending(true)
    try {
      await sendCapsule(conversationId, unlock, design, body.trim(), photos.map((p) => p.blob))
      onSent?.()
      onClose()
    } catch (e) { toast('error', errorMessage(e)) } finally { setSending(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Bury a time capsule" wide>
      <p className="-mt-2 mb-4 text-sm text-ink-3">Nobody — not even this chat — can open it before the date. The server keeps it sealed; only you can peek.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CAPSULE_DESIGNS.map((c) => (
          <button type="button" key={c.id} onClick={() => setDesign(c.id)} aria-pressed={design === c.id}
            className={clsx('rounded-2xl border p-2 text-left transition', design === c.id ? 'border-ink bg-butter/30' : 'border-line bg-card')}>
            <CapsuleArt design={c.id} className="mx-auto h-14 w-16" />
            <span className="block text-center text-sm font-medium">{c.label}</span>
          </button>
        ))}
      </div>
      <div className="mt-4">
        <p className="label-mono mb-2">Opens on</p>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => <button type="button" key={p.label} onClick={() => setWhen(localInputValue(p.at()))} className="rounded-full bg-paper-2 px-3 py-1 text-sm">{p.label}</button>)}
        </div>
        <input type="datetime-local" className="field mt-2" value={when} min={localInputValue(new Date(Date.now() + 120_000))} onChange={(e) => setWhen(e.target.value)} aria-label="Unlock date and time" />
        {!valid && <p className="mt-1 text-xs text-red">Pick a time at least a couple of minutes from now.</p>}
      </div>
      <textarea className="field mt-4 min-h-28 font-hand text-xl" maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Dear future us…" aria-label="Capsule message" />
      <input ref={file} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => {
        for (const f of Array.from(e.target.files ?? []).slice(0, 6 - photos.length)) {
          try { const p = await prepareUpload(f); setPhotos((x) => [...x, { ...p, url: objectUrl(p.blob) }]) } catch (err) { toast('error', errorMessage(err)) }
        }
        e.target.value = ''
      }} />
      <div className="mt-3 flex flex-wrap gap-2">
        {photos.map((p, i) => (
          <div key={p.url} className="relative">
            <img src={p.url} alt={`Capsule photo ${i + 1}`} className="h-16 w-16 rounded-lg object-cover" />
            <button type="button" onClick={() => setPhotos((x) => x.filter((_, j) => j !== i))} aria-label={`Remove capsule photo ${i + 1}`} className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-ink text-paper"><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
        {photos.length < 6 && <button type="button" onClick={() => file.current?.click()} className="grid h-16 w-16 place-items-center rounded-lg border border-dashed border-line text-ink-3" aria-label="Add photos to the capsule"><ImagePlus className="h-5 w-5" /></button>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="button" variant="primary" loading={sending} disabled={!valid || (!body.trim() && !photos.length)} onClick={send}>Seal capsule</Button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Group photo strip
// ---------------------------------------------------------------------------
export function StripComposer({ open, onClose, conversationId, onSent }: { open: boolean; onClose: () => void; conversationId: string; onSent?: () => void }) {
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [slots, setSlots] = useState(4)
  const [sending, setSending] = useState(false)
  useEffect(() => { if (!open) { setTitle(''); setSlots(4) } }, [open])
  const send = async () => {
    setSending(true)
    try { await startStrip(conversationId, slots, title.trim()); onSent?.(); onClose() } catch (e) { toast('error', errorMessage(e)) } finally { setSending(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Start a group photo strip">
      <p className="-mt-2 mb-4 text-sm text-ink-3">Everyone in the group fills one frame with their own photo, wherever they are. The finished strip lands on your memory wall.</p>
      <label className="block">
        <span className="label-mono">Name it</span>
        <input className="field mt-1" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Friday night, all of us" />
      </label>
      <div className="mt-4">
        <p className="label-mono mb-2">Frames</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {[2, 3, 4, 6, 8].map((n) => <button type="button" key={n} onClick={() => setSlots(n)} aria-pressed={slots === n} className={clsx('h-9 w-9 rounded-full text-sm font-medium', slots === n ? 'bg-ink text-paper' : 'bg-paper-2')}>{n}</button>)}
          <label className="ml-2 inline-flex items-center gap-2 text-sm text-ink-3">or
            <input type="number" min={2} max={8} value={slots} onChange={(e) => setSlots(Math.min(8, Math.max(2, Number(e.target.value) || 2)))} className="field !w-20 !py-1.5" aria-label="Custom number of frames" />
          </label>
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="button" variant="primary" loading={sending} onClick={send}>Start strip</Button>
      </div>
    </Modal>
  )
}
