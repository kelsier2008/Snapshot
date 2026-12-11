/* Small building blocks shared by the Message Booth screens. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Mic, Pause, Play, Square, Trash2, Eraser, Type, PenLine } from 'lucide-react'
import { Button, Segmented } from '../ui'
import { mediaUrls, MAX_VOICE_MS, type Signature } from '../../lib/messages'
import { PRESET_STAMPS, REACTION_GROUPS, makeStamp, reactionName, reactionUrl, isStamp } from '../../lib/reactions'
import { STICKERS, STICKER_CATEGORIES, stickerDataUrl } from '../../lib/stickers'

// ---------------------------------------------------------------------------
// Signed media URLs
// ---------------------------------------------------------------------------
export function useMediaUrls(paths: (string | null | undefined)[]) {
  const key = useMemo(() => [...new Set(paths.filter(Boolean))].sort().join('|'), [paths])
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!key) return
    let alive = true
    mediaUrls(key.split('|')).then((u) => { if (alive) setUrls((cur) => ({ ...cur, ...u })) }).catch(() => {})
    return () => { alive = false }
  }, [key])
  return urls
}

export function MediaImage({ path, url, alt, className, develop, onClick }: {
  path?: string | null; url?: string; alt: string; className?: string; develop?: boolean; onClick?: () => void
}) {
  const urls = useMediaUrls(url ? [] : [path])
  const src = url ?? (path ? urls[path] : undefined)
  const [loaded, setLoaded] = useState(false)
  return (
    <span className={clsx('relative block overflow-hidden bg-paper-2', className)} onClick={onClick}>
      {src && <img src={src} alt={alt} loading="lazy" draggable={false} onLoad={() => setLoaded(true)}
        className={clsx('h-full w-full object-cover', develop && loaded && 'animate-develop', !loaded && 'opacity-0')} />}
      {!loaded && <span className="absolute inset-0 animate-pulse bg-paper-2" aria-hidden />}
    </span>
  )
}

export function formatDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Voice: recorder (microphone starts only on tap) + player
// ---------------------------------------------------------------------------
export type RecorderState = 'idle' | 'asking' | 'recording' | 'recorded' | 'denied' | 'unsupported' | 'error'

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']) {
    if (MediaRecorder.isTypeSupported?.(t)) return t
  }
  return ''
}

export function useRecorder(maxMs = MAX_VOICE_MS) {
  const [state, setState] = useState<RecorderState>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [clip, setClip] = useState<{ blob: Blob; url: string; durationMs: number } | null>(null)
  const rec = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const started = useRef(0)
  const tick = useRef<ReturnType<typeof setInterval> | null>(null)

  const release = useCallback(() => {
    if (tick.current) clearInterval(tick.current)
    tick.current = null
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
  }, [])

  const stop = useCallback(() => {
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
  }, [])

  const start = useCallback(async () => {
    const mime = pickMime()
    if (mime === null || !navigator.mediaDevices?.getUserMedia) return setState('unsupported')
    if (!window.isSecureContext) return setState('unsupported')
    setState('asking')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      stream.current = s
      const r = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined)
      chunks.current = []
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data) }
      r.onstop = () => {
        const durationMs = Math.min(maxMs, Date.now() - started.current)
        const type = (r.mimeType || mime || 'audio/webm').split(';')[0]
        const blob = new Blob(chunks.current, { type })
        release()
        if (blob.size === 0) { setState('error'); return }
        setClip({ blob, url: URL.createObjectURL(blob), durationMs })
        setState('recorded')
      }
      rec.current = r
      r.start(250)
      started.current = Date.now()
      setElapsed(0)
      setState('recording')
      tick.current = setInterval(() => {
        const ms = Date.now() - started.current
        setElapsed(ms)
        if (ms >= maxMs) stop()
      }, 200)
    } catch (e) {
      release()
      const name = (e as DOMException)?.name
      setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error')
    }
  }, [maxMs, release, stop])

  const discard = useCallback(() => {
    if (rec.current && rec.current.state !== 'inactive') { rec.current.onstop = null; rec.current.stop() }
    release()
    setClip((c) => { if (c) URL.revokeObjectURL(c.url); return null })
    setElapsed(0)
    setState('idle')
  }, [release])

  useEffect(() => () => { release(); if (rec.current && rec.current.state !== 'inactive') { rec.current.onstop = null; rec.current.stop() } }, [release])

  return { state, elapsed, clip, start, stop, discard, maxMs }
}

/** Record → listen back → delete or keep. The parent decides what "keep" means (send / attach). */
export function VoiceRecorder({ recorder, dark, compact }: { recorder: ReturnType<typeof useRecorder>; dark?: boolean; compact?: boolean }) {
  const { state, elapsed, clip, start, stop, discard, maxMs } = recorder
  const msg: Partial<Record<RecorderState, string>> = {
    denied: 'Microphone access is blocked. Allow it in your browser’s site settings to record.',
    unsupported: 'Recording isn’t supported in this browser.',
    error: 'The microphone didn’t start. Another app may be using it.',
    asking: 'Waiting for microphone permission…',
  }
  return (
    <div className={clsx('flex items-center gap-3', compact ? '' : 'rounded-2xl border p-3', dark ? 'border-paper/15' : 'border-line bg-card')}>
      {(state === 'idle' || state === 'denied' || state === 'unsupported' || state === 'error' || state === 'asking') && (
        <>
          <Button type="button" variant="primary" size="sm" onClick={start} disabled={state === 'asking' || state === 'unsupported'} aria-label="Start recording">
            <Mic className="h-4 w-4" /> Record
          </Button>
          <span className={clsx('text-sm', dark ? 'text-paper/60' : 'text-ink-3')}>{msg[state] ?? `Up to ${formatDuration(maxMs)}. Your mic turns on only when you tap.`}</span>
        </>
      )}
      {state === 'recording' && (
        <>
          <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red opacity-60" /><span className="relative inline-flex h-3 w-3 rounded-full bg-red" /></span>
          <span className="font-mono text-sm tabular-nums" aria-live="polite">{formatDuration(elapsed)} / {formatDuration(maxMs)}</span>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={discard} aria-label="Cancel recording"><Trash2 className="h-4 w-4" /></Button>
            <Button type="button" variant="ink" size="sm" onClick={stop} aria-label="Stop recording"><Square className="h-3.5 w-3.5" /> Stop</Button>
          </div>
        </>
      )}
      {state === 'recorded' && clip && (
        <>
          <VoicePlayer url={clip.url} durationMs={clip.durationMs} dark={dark} className="flex-1" />
          <Button type="button" variant="ghost" size="icon" onClick={discard} aria-label="Delete recording"><Trash2 className="h-4 w-4" /></Button>
        </>
      )}
    </div>
  )
}

const BARS = 28
export function VoicePlayer({ url, path, durationMs, dark, className, label = 'Voice note' }: {
  url?: string; path?: string; durationMs?: number | null; dark?: boolean; className?: string; label?: string
}) {
  const urls = useMediaUrls(url ? [] : [path])
  const src = url ?? (path ? urls[path] : undefined)
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [dur, setDur] = useState((durationMs ?? 0) / 1000)
  // a deterministic "waveform" so every note looks a little different
  const bars = useMemo(() => {
    const seed = [...(path ?? url ?? 'x')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
    return Array.from({ length: BARS }, (_, i) => 0.25 + (((seed >> (i % 24)) ^ (i * 2654435761)) % 100) / 140)
  }, [path, url])
  useEffect(() => {
    const a = audio.current
    if (!a) return
    const onTime = () => setPos(a.currentTime)
    const onMeta = () => { if (Number.isFinite(a.duration) && a.duration > 0) setDur(a.duration) }
    const onEnd = () => { setPlaying(false); setPos(0) }
    const onPause = () => setPlaying(false)
    const onPlay = () => setPlaying(true)
    a.addEventListener('timeupdate', onTime); a.addEventListener('loadedmetadata', onMeta); a.addEventListener('durationchange', onMeta)
    a.addEventListener('ended', onEnd); a.addEventListener('pause', onPause); a.addEventListener('play', onPlay)
    return () => {
      a.removeEventListener('timeupdate', onTime); a.removeEventListener('loadedmetadata', onMeta); a.removeEventListener('durationchange', onMeta)
      a.removeEventListener('ended', onEnd); a.removeEventListener('pause', onPause); a.removeEventListener('play', onPlay)
    }
  }, [src])
  const toggle = () => {
    const a = audio.current
    if (!a) return
    if (a.paused) a.play().catch(() => {}); else a.pause()
  }
  const frac = dur > 0 ? Math.min(1, pos / dur) : 0
  return (
    <div className={clsx('flex min-w-0 items-center gap-2.5', className)} role="group" aria-label={label}>
      {src && <audio ref={audio} src={src} preload="metadata" />}
      <button type="button" onClick={toggle} disabled={!src} aria-label={playing ? 'Pause' : 'Play'}
        className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-full transition', dark ? 'bg-paper text-ink' : 'bg-ink text-paper', !src && 'opacity-50')}>
        {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
      </button>
      <div className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-[2px]" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(pos)} tabIndex={0}
        onKeyDown={(e) => { const a = audio.current; if (!a) return; if (e.key === 'ArrowRight') a.currentTime = Math.min(dur, a.currentTime + 2); if (e.key === 'ArrowLeft') a.currentTime = Math.max(0, a.currentTime - 2) }}
        onClick={(e) => {
          const a = audio.current
          if (!a || !dur) return
          const r = e.currentTarget.getBoundingClientRect()
          a.currentTime = ((e.clientX - r.left) / r.width) * dur
        }}>
        {bars.map((h, i) => (
          <span key={i} className={clsx('w-[3px] shrink-0 rounded-full transition-colors', i / BARS < frac ? (dark ? 'bg-paper' : 'bg-red') : dark ? 'bg-paper/30' : 'bg-ink/20')} style={{ height: `${Math.round(h * 100)}%` }} />
        ))}
      </div>
      <span className={clsx('shrink-0 font-mono text-xs tabular-nums', dark ? 'text-paper/70' : 'text-ink-3')}>
        {playing || pos > 0 ? formatDuration(pos * 1000) : formatDuration(dur * 1000)}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Signatures: typed in a handwriting font, or drawn
// ---------------------------------------------------------------------------
export const SIGNATURE_FONTS = ['Homemade Apple', 'Caveat', 'Dancing Script', 'Pacifico', 'Permanent Marker']

export function SignatureView({ sig, className, height = 56 }: { sig: Signature; className?: string; height?: number }) {
  if (sig.type === 'typed') {
    return <span className={clsx('block truncate leading-tight', className)} style={{ fontFamily: `'${sig.font}', cursive`, color: sig.color, fontSize: height * 0.5 }}>{sig.text}</span>
  }
  return (
    <svg viewBox="0 0 300 100" className={className} style={{ height }} aria-label="Hand-drawn signature" role="img">
      {sig.paths.map((d, i) => <path key={i} d={d} fill="none" stroke={sig.color} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
  )
}

export function SignaturePad({ value, onChange, defaultName, color = '#1c1a17' }: {
  value: Signature | null; onChange: (s: Signature | null) => void; defaultName: string; color?: string
}) {
  const [mode, setMode] = useState<'typed' | 'drawn'>(value?.type ?? 'typed')
  const [text, setText] = useState(value?.type === 'typed' ? value.text : defaultName)
  const [font, setFont] = useState(value?.type === 'typed' ? value.font : SIGNATURE_FONTS[0])
  const [paths, setPaths] = useState<string[]>(value?.type === 'drawn' ? value.paths : [])
  const svgRef = useRef<SVGSVGElement>(null)
  const current = useRef<string | null>(null)
  const [, force] = useState(0)

  useEffect(() => {
    if (mode === 'typed') onChange(text.trim() ? { type: 'typed', text: text.trim().slice(0, 40), font, color } : null)
    else onChange(paths.length ? { type: 'drawn', paths, color } : null)
  }, [mode, text, font, paths, color])

  const point = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect()
    return `${(((e.clientX - r.left) / r.width) * 300).toFixed(1)} ${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}`
  }
  const totalLength = paths.reduce((a, p) => a + p.length, 0)
  return (
    <div className="space-y-2">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'typed', label: <span className="inline-flex items-center gap-1.5"><Type className="h-3.5 w-3.5" /> Type</span> }, { value: 'drawn', label: <span className="inline-flex items-center gap-1.5"><PenLine className="h-3.5 w-3.5" /> Draw</span> }]} />
      {mode === 'typed' ? (
        <>
          <input className="field" value={text} maxLength={40} onChange={(e) => setText(e.target.value)} placeholder="Your name" aria-label="Signature text" />
          <div className="flex flex-wrap gap-1.5">
            {SIGNATURE_FONTS.map((f) => (
              <button type="button" key={f} onClick={() => setFont(f)} aria-pressed={font === f}
                className={clsx('rounded-lg border px-2.5 py-1 text-lg leading-none', font === f ? 'border-ink bg-ink text-paper' : 'border-line bg-card')}
                style={{ fontFamily: `'${f}', cursive` }}>{text.trim() || 'Aa'}</button>
            ))}
          </div>
        </>
      ) : (
        <div className="relative">
          <svg ref={svgRef} viewBox="0 0 300 100" className="h-28 w-full touch-none rounded-xl border border-dashed border-line bg-card" aria-label="Draw your signature here"
            onPointerDown={(e) => { if (totalLength > 18000) return; (e.target as Element).setPointerCapture?.(e.pointerId); current.current = `M${point(e)}`; force((n) => n + 1) }}
            onPointerMove={(e) => { if (!current.current) return; current.current += ` L${point(e)}`; force((n) => n + 1) }}
            onPointerUp={() => { if (current.current && current.current.includes('L')) setPaths((p) => [...p, current.current!]); current.current = null; force((n) => n + 1) }}
            onPointerCancel={() => { current.current = null }}>
            <line x1="20" y1="80" x2="280" y2="80" stroke="#ddd3c1" strokeDasharray="4 4" />
            {[...paths, current.current ?? ''].filter(Boolean).map((d, i) => <path key={i} d={d} fill="none" stroke={color} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />)}
          </svg>
          {paths.length > 0 && (
            <button type="button" onClick={() => setPaths([])} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-paper-2 px-2.5 py-1 text-xs" aria-label="Clear signature">
              <Eraser className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------
export function ReactionImg({ id, size = 22, className }: { id: string; size?: number; className?: string }) {
  return <img src={reactionUrl(id)} alt={reactionName(id)} title={reactionName(id)} width={size} height={size} draggable={false}
    className={clsx('select-none', isStamp(id) && 'rotate-[-6deg]', className)} style={{ width: size, height: size }} />
}

/** Full picker: sticker groups + doodles + custom stamps. */
export function ReactionPicker({ onPick, chosen }: { onPick: (id: string) => void; chosen?: Set<string> }) {
  const [tab, setTab] = useState<string>(REACTION_GROUPS[0].id)
  const [stamp, setStamp] = useState('')
  const group = REACTION_GROUPS.find((g) => g.id === tab)
  const custom = makeStamp(stamp)
  return (
    <div className="w-[300px] max-w-[86vw] rounded-2xl border border-line bg-card p-3 shadow-lift">
      <div className="mb-2 flex gap-1 overflow-x-auto scroll-thin" role="tablist">
        {[...REACTION_GROUPS, { id: 'stamps', label: 'Stamps', ids: [] }].map((g) => (
          <button type="button" key={g.id} role="tab" aria-selected={tab === g.id} onClick={() => setTab(g.id)}
            className={clsx('shrink-0 rounded-full px-2.5 py-1 text-xs font-medium', tab === g.id ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-ink/5')}>{g.label}</button>
        ))}
      </div>
      {tab !== 'stamps' && group && (
        <div className="grid grid-cols-6 gap-1">
          {group.ids.map((id) => (
            <button type="button" key={id} onClick={() => onPick(id)} aria-label={`React with ${reactionName(id)}`} aria-pressed={chosen?.has(id)}
              className={clsx('grid aspect-square place-items-center rounded-xl transition hover:scale-110 hover:bg-paper-2', chosen?.has(id) && 'bg-butter/40')}>
              <ReactionImg id={id} size={34} />
            </button>
          ))}
        </div>
      )}
      {tab === 'stamps' && (
        <div className="space-y-2">
          <div className="grid grid-cols-4 gap-1">
            {PRESET_STAMPS.map((s) => {
              const id = makeStamp(s)!
              return (
                <button type="button" key={s} onClick={() => onPick(id)} aria-label={`Stamp ${s}`} className="grid aspect-square place-items-center rounded-xl hover:bg-paper-2">
                  <ReactionImg id={id} size={44} />
                </button>
              )
            })}
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (custom) { onPick(custom); setStamp('') } }}>
            <input className="field !py-1.5 font-mono uppercase" maxLength={10} value={stamp} onChange={(e) => setStamp(e.target.value)} placeholder="Your stamp" aria-label="Custom stamp text" />
            <Button type="submit" size="sm" disabled={!custom}>Stamp</Button>
          </form>
          <p className="text-xs text-ink-3">Up to 10 letters, numbers, ! or ?</p>
        </div>
      )}
    </div>
  )
}

/** A reaction landing on a message: a little burst. */
export function ReactionBurst({ id, onDone }: { id: string; onDone: () => void }) {
  return (
    <motion.span className="pointer-events-none absolute left-1/2 top-0 z-20" initial={{ opacity: 1, y: 0, scale: 0.4, rotate: -20 }}
      animate={{ opacity: [1, 1, 0], y: -46, scale: [0.4, 1.5, 1.1], rotate: [-20, 10, 0] }} transition={{ duration: 0.9, ease: 'easeOut' }} onAnimationComplete={onDone}>
      <ReactionImg id={id} size={40} />
    </motion.span>
  )
}

// ---------------------------------------------------------------------------
// Sticker tray (letters, Polaroids)
// ---------------------------------------------------------------------------
export function StickerTray({ onPick, max, count }: { onPick: (id: string) => void; max?: number; count?: number }) {
  const [cat, setCat] = useState<string>('hearts')
  const full = max !== undefined && (count ?? 0) >= max
  return (
    <div>
      <div className="mb-2 flex gap-1 overflow-x-auto pb-1 scroll-thin">
        {STICKER_CATEGORIES.map((c) => (
          <button type="button" key={c.id} onClick={() => setCat(c.id)} aria-pressed={cat === c.id}
            className={clsx('shrink-0 rounded-full px-2.5 py-1 text-xs font-medium', cat === c.id ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-2')}>{c.label}</button>
        ))}
      </div>
      <div className="grid max-h-40 grid-cols-6 gap-1 overflow-y-auto scroll-thin sm:grid-cols-8">
        {STICKERS.filter((s) => s.category === cat).map((s) => (
          <button type="button" key={s.id} disabled={full} onClick={() => onPick(s.id)} aria-label={`Add ${s.name} sticker`}
            className="grid aspect-square place-items-center rounded-lg p-1 hover:bg-paper-2 disabled:opacity-40">
            <img src={stickerDataUrl(s.id)} alt="" className="h-full w-full" draggable={false} />
          </button>
        ))}
      </div>
      {full && <p className="mt-1 text-xs text-ink-3">That’s the maximum of {max} stickers.</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Popover that closes on outside click / Escape
// ---------------------------------------------------------------------------
export function Popover({ open, onClose, children, className }: { open: boolean; onClose: () => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const t = setTimeout(() => document.addEventListener('pointerdown', onDown), 0)
    document.addEventListener('keydown', onKey)
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <motion.div ref={ref} initial={{ opacity: 0, scale: 0.95, y: 4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
          transition={{ duration: 0.12 }} className={clsx('absolute z-30', className)}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** A tiny "Ana is typing" line with bouncing dots. */
export function TypingDots({ names }: { names: string[] }) {
  if (!names.length) return null
  const who = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.length} people`
  return (
    <div className="flex items-center gap-2 px-1 text-sm text-ink-3" aria-live="polite">
      <span className="flex gap-0.5">
        {[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-3" style={{ animationDelay: `${i * 0.15}s` }} />)}
      </span>
      <span className="font-hand text-lg leading-none">{who} {names.length === 1 ? 'is' : 'are'} writing…</span>
    </div>
  )
}
