/* Digital letters: envelopes, writing paper, and the opening animation. */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import type { Letter, LetterEnvelope, LetterFont, LetterPaper, PlacedSticker } from '../../lib/messages'
import { stickerDataUrl } from '../../lib/stickers'
import { SignatureView } from './parts'

export const ENVELOPES: { id: LetterEnvelope; label: string; body: string; flap: string; seal: string; text: string }[] = [
  { id: 'kraft', label: 'Kraft', body: '#d2b48a', flap: '#c19f72', seal: '#b3301f', text: '#3b2a16' },
  { id: 'airmail', label: 'Airmail', body: '#fbfaf6', flap: '#f1ede3', seal: '#2f5d8a', text: '#1c1a17' },
  { id: 'blush', label: 'Blush', body: '#f4c9d0', flap: '#eab3bd', seal: '#c9973a', text: '#4a1c26' },
  { id: 'midnight', label: 'Midnight', body: '#262b40', flap: '#1d2133', seal: '#f2c14e', text: '#f5efe4' },
  { id: 'meadow', label: 'Meadow', body: '#d3e3c6', flap: '#c0d5b0', seal: '#d9607a', text: '#22331c' },
]
export const PAPERS: { id: LetterPaper; label: string }[] = [
  { id: 'cream', label: 'Cream' }, { id: 'lined', label: 'Lined' }, { id: 'grid', label: 'Grid' },
  { id: 'parchment', label: 'Parchment' }, { id: 'floral', label: 'Floral' },
]
export const LETTER_FONTS: { id: LetterFont; label: string; size: number }[] = [
  { id: 'Caveat', label: 'Caveat', size: 26 },
  { id: 'Homemade Apple', label: 'Homemade', size: 17 },
  { id: 'Dancing Script', label: 'Dancing', size: 23 },
  { id: 'Pacifico', label: 'Pacifico', size: 19 },
  { id: 'Permanent Marker', label: 'Marker', size: 19 },
  { id: 'Fraunces', label: 'Typewriter serif', size: 17 },
]
export const INKS = ['#1c1a17', '#1f3a6b', '#8a1f2d', '#2f5d3a', '#6b3fa0', '#b3301f']

export function envelopeOf(id: string | undefined) {
  return ENVELOPES.find((e) => e.id === id) ?? ENVELOPES[0]
}

const FLORAL = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><g opacity=".22"><circle cx="20" cy="20" r="5" fill="#f5a3b7"/><circle cx="14" cy="16" r="4" fill="#f5a3b7"/><circle cx="26" cy="16" r="4" fill="#f5a3b7"/><circle cx="20" cy="20" r="2.4" fill="#f2c14e"/><path d="M80 90 q6 -14 16 -10" stroke="#8fa58a" stroke-width="3" fill="none"/><circle cx="96" cy="80" r="4" fill="#9cc0d8"/></g></svg>')}")`

export function paperStyle(paper: LetterPaper): CSSProperties {
  switch (paper) {
    case 'lined':
      return { backgroundColor: '#fffefa', backgroundImage: 'linear-gradient(90deg, transparent 38px, rgba(217,64,43,.35) 38px, rgba(217,64,43,.35) 40px, transparent 40px), repeating-linear-gradient(180deg, transparent 0 31px, rgba(80,120,170,.25) 31px 32px)', backgroundPosition: '0 0, 0 14px' }
    case 'grid':
      return { backgroundColor: '#fdfcf7', backgroundImage: 'linear-gradient(rgba(80,120,170,.16) 1px, transparent 1px), linear-gradient(90deg, rgba(80,120,170,.16) 1px, transparent 1px)', backgroundSize: '22px 22px' }
    case 'parchment':
      return { backgroundColor: '#f1e4c8', backgroundImage: 'radial-gradient(ellipse at center, rgba(255,250,235,.6) 0%, rgba(160,120,60,.18) 100%)' }
    case 'floral':
      return { backgroundColor: '#fffaf2', backgroundImage: FLORAL }
    default:
      return { backgroundColor: '#fbf5e6' }
  }
}

/** The letter itself, as the recipient reads it. */
export function LetterSheet({ letter, from, className, editableStickers }: {
  letter: Pick<Letter, 'paper' | 'font' | 'ink' | 'body' | 'stickers' | 'signature'> & { created_at?: string }
  from?: string
  className?: string
  editableStickers?: (s: PlacedSticker, i: number) => ReactNode
}) {
  const font = LETTER_FONTS.find((f) => f.id === letter.font) ?? LETTER_FONTS[0]
  const date = new Date(letter.created_at ?? Date.now()).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <div className={clsx('relative overflow-hidden rounded-[6px] px-6 pb-8 pt-7 shadow-lift sm:px-10', letter.paper === 'lined' && 'pl-14 sm:pl-14', className)} style={paperStyle(letter.paper)}>
      <p className="mb-4 text-right font-mono text-[11px] uppercase tracking-[0.14em] opacity-60" style={{ color: letter.ink }}>{date}</p>
      <div className="relative whitespace-pre-wrap break-words" style={{ fontFamily: `'${letter.font}', cursive`, color: letter.ink, fontSize: font.size, lineHeight: letter.paper === 'lined' ? '32px' : 1.45 }}>
        {letter.body || <span className="opacity-40">Dear…</span>}
      </div>
      <div className="mt-6 flex flex-col items-end gap-1">
        {letter.signature ? <SignatureView sig={letter.signature} height={58} className="max-w-[70%]" /> : from ? <span className="font-hand text-2xl" style={{ color: letter.ink }}>— {from}</span> : null}
      </div>
      {letter.stickers.map((s, i) => editableStickers ? editableStickers(s, i) : (
        <img key={i} src={stickerDataUrl(s.id)} alt="" draggable={false} className="pointer-events-none absolute drop-shadow-sm"
          style={{ left: `${s.x}%`, top: `${s.y}%`, width: 64 * s.s, height: 64 * s.s, transform: `translate(-50%, -50%) rotate(${s.r}deg)` }} />
      ))}
    </div>
  )
}

/** A closed envelope, used as the message bubble. */
export function Envelope({ envelope, to, from, sealed = true, small, className }: {
  envelope: LetterEnvelope; to: string; from: string; sealed?: boolean; small?: boolean; className?: string
}) {
  const e = envelopeOf(envelope)
  const airmail = envelope === 'airmail'
  return (
    <div className={clsx('relative aspect-[8/5] w-full overflow-hidden rounded-[6px] shadow-print', className)}
      style={{ background: e.body, boxShadow: airmail ? 'inset 0 0 0 7px transparent' : undefined }}>
      {airmail && <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(135deg, #d9402b 0 12px, #fbfaf6 12px 22px, #2f5d8a 22px 34px, #fbfaf6 34px 44px)', clipPath: 'polygon(0 0,100% 0,100% 100%,0 100%,0 0,7px 7px,7px calc(100% - 7px),calc(100% - 7px) calc(100% - 7px),calc(100% - 7px) 7px,7px 7px)' }} />}
      {envelope === 'midnight' && <div className="absolute inset-0 opacity-70" style={{ backgroundImage: 'radial-gradient(#f2c14e 1px, transparent 1.4px)', backgroundSize: '26px 26px' }} />}
      {envelope === 'meadow' && <div className="absolute inset-0 opacity-60" style={{ backgroundImage: FLORAL, backgroundSize: '90px 90px' }} />}
      {/* back flaps */}
      <svg viewBox="0 0 160 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
        <path d="M0 100 L80 48 L160 100 Z" fill={e.flap} opacity=".55" />
        <path d="M0 0 L62 54 L0 100 Z M160 0 L98 54 L160 100 Z" fill={e.flap} opacity=".35" />
        {sealed && <path d="M0 0 L80 58 L160 0 Z" fill={e.flap} stroke="rgba(0,0,0,.08)" />}
      </svg>
      {/* postage stamp */}
      <div className={clsx('absolute right-[6%] top-[9%] grid place-items-center border-2 border-dotted bg-card/90', small ? 'h-7 w-6' : 'h-10 w-8')} style={{ borderColor: e.seal }} aria-hidden>
        <span className={clsx('font-display font-black', small ? 'text-[9px]' : 'text-xs')} style={{ color: e.seal }}>SR</span>
      </div>
      {sealed && (
        <div className={clsx('absolute left-1/2 top-[58%] grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full shadow-[0_2px_0_rgba(0,0,0,.25)]', small ? 'h-8 w-8' : 'h-12 w-12')}
          style={{ background: `radial-gradient(circle at 35% 30%, ${e.seal}dd, ${e.seal})` }} aria-hidden>
          <svg viewBox="0 0 100 100" className={small ? 'h-4 w-4' : 'h-6 w-6'}><path d="M50 84 C22 64 10 48 12 32 C14 20 26 12 37 14 C44 16 48 20 50 26 C52 20 56 16 63 14 C74 12 86 20 88 32 C90 48 78 64 50 84 Z" fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="7" /></svg>
        </div>
      )}
      <div className={clsx('absolute bottom-[10%] left-[7%] max-w-[60%] font-hand leading-tight', small ? 'text-base' : 'text-xl')} style={{ color: e.text }}>
        <span className="block truncate">To {to}</span>
        <span className="block truncate text-[0.8em] opacity-75">from {from}</span>
      </div>
    </div>
  )
}

/** Full-screen opening: the flap lifts, the letter slides out and unfolds. */
export function LetterOpening({ open, onClose, letter, to, from }: { open: boolean; onClose: () => void; letter: Letter | null; to: string; from: string }) {
  const [stage, setStage] = useState<'envelope' | 'flap' | 'out' | 'read'>('envelope')
  useEffect(() => {
    if (!open) { setStage('envelope'); return }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) { setStage('read'); return }
    const t1 = setTimeout(() => setStage('flap'), 250)
    const t2 = setTimeout(() => setStage('out'), 950)
    const t3 = setTimeout(() => setStage('read'), 1750)
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3) }
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  const e = envelopeOf(letter?.envelope)
  return (
    <AnimatePresence>
      {open && letter && (
        <motion.div className="fixed inset-0 z-50 overflow-y-auto bg-ink/60 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} role="dialog" aria-modal="true" aria-label={`Letter from ${from}`}>
          <button onClick={onClose} aria-label="Close letter" className="fixed right-4 top-4 z-10 rounded-full bg-card/90 p-2 shadow-print"><X className="h-5 w-5" /></button>
          <div className="flex min-h-full items-center justify-center px-4 py-16" onClick={(ev) => { if (ev.target === ev.currentTarget) onClose() }}>
            {stage !== 'read' ? (
              <div className="relative w-full max-w-md" style={{ perspective: 900 }}>
                {/* the letter peeking out */}
                <motion.div className="absolute inset-x-[6%] top-[8%] h-[80%] rounded-[4px]" style={paperStyle(letter.paper)}
                  initial={{ y: 0 }} animate={{ y: stage === 'out' ? '-62%' : 0 }} transition={{ duration: 0.7, ease: [0.3, 0.7, 0.2, 1] }} />
                <div className="relative aspect-[8/5] w-full overflow-hidden rounded-[6px] shadow-lift" style={{ background: e.body }}>
                  <svg viewBox="0 0 160 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
                    <path d="M0 100 L80 48 L160 100 Z" fill={e.flap} />
                    <path d="M0 0 L62 54 L0 100 Z M160 0 L98 54 L160 100 Z" fill={e.flap} opacity=".7" />
                  </svg>
                  <div className="absolute bottom-[10%] left-[7%] font-hand text-xl" style={{ color: e.text }}>To {to}</div>
                </div>
                {/* the flap */}
                <motion.svg viewBox="0 0 160 60" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-[60%] w-full origin-top" style={{ transformStyle: 'preserve-3d' }}
                  initial={{ rotateX: 0 }} animate={{ rotateX: stage === 'envelope' ? 0 : 180 }} transition={{ duration: 0.6, ease: 'easeInOut' }} aria-hidden>
                  <path d="M0 0 L80 58 L160 0 Z" fill={e.flap} stroke="rgba(0,0,0,.1)" />
                </motion.svg>
                <motion.div className="absolute left-1/2 top-[58%] h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: e.seal }}
                  initial={{ scale: 1, opacity: 1 }} animate={stage === 'envelope' ? { scale: 1 } : { scale: 0.4, opacity: 0, rotate: 40 }} transition={{ duration: 0.35 }} aria-hidden />
              </div>
            ) : (
              <motion.div className="w-full max-w-xl" initial={{ y: 40, rotateX: -50, opacity: 0.4, scaleY: 0.4 }} animate={{ y: 0, rotateX: 0, opacity: 1, scaleY: 1 }}
                transition={{ type: 'spring', damping: 22, stiffness: 160 }} style={{ transformOrigin: 'top center', perspective: 900 }}>
                <LetterSheet letter={letter} from={from} />
              </motion.div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
