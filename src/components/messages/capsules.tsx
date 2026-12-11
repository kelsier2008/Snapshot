/* Time capsules: the sealed object, a countdown, and the reveal. The server decides when it opens. */
import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Lock, Eye, EyeOff } from 'lucide-react'
import type { CapsuleDesign, Message } from '../../lib/messages'
import { MediaImage } from './parts'

export const CAPSULE_DESIGNS: { id: CapsuleDesign; label: string; note: string }[] = [
  { id: 'tin', label: 'Biscuit tin', note: 'Buried in the garden' },
  { id: 'wax', label: 'Wax-sealed scroll', note: 'Rolled and sealed' },
  { id: 'bottle', label: 'Message in a bottle', note: 'Floating out to sea' },
  { id: 'gift', label: 'Wrapped gift', note: 'Not before the date!' },
]

export function CapsuleArt({ design, className, open }: { design: CapsuleDesign; className?: string; open?: boolean }) {
  switch (design) {
    case 'wax':
      return (
        <svg viewBox="0 0 120 100" className={className} aria-hidden>
          <rect x="18" y="30" width="84" height="44" rx="6" fill="#f1e4c8" stroke="#1c1a17" strokeWidth="2.5" />
          <ellipse cx="18" cy="52" rx="8" ry="22" fill="#e6d3ad" stroke="#1c1a17" strokeWidth="2.5" />
          <ellipse cx="102" cy="52" rx="8" ry="22" fill="#e6d3ad" stroke="#1c1a17" strokeWidth="2.5" />
          <path d="M40 30 L40 74 M80 30 L80 74" stroke="#b3301f" strokeWidth="3" opacity=".6" />
          {!open && <><circle cx="60" cy="52" r="14" fill="#b3301f" stroke="#1c1a17" strokeWidth="2" /><path d="M60 44 l2.5 5 5.5 .8 -4 3.9 1 5.5 -5 -2.6 -5 2.6 1 -5.5 -4 -3.9 5.5 -.8z" fill="#f5c3b8" /></>}
        </svg>
      )
    case 'bottle':
      return (
        <svg viewBox="0 0 120 100" className={className} aria-hidden>
          <path d="M8 84 Q30 76 60 84 T112 84" stroke="#9cc0d8" strokeWidth="4" fill="none" />
          <g transform="rotate(-18 60 50)">
            <rect x="26" y="34" width="62" height="32" rx="14" fill="#cfe5e0" fillOpacity=".8" stroke="#1c1a17" strokeWidth="2.5" />
            <rect x="88" y="42" width="14" height="16" rx="3" fill="#cfe5e0" stroke="#1c1a17" strokeWidth="2.5" />
            {!open && <rect x="100" y="43" width="9" height="14" rx="2" fill="#a77a4a" stroke="#1c1a17" strokeWidth="2" />}
            <rect x="38" y="42" width="38" height="16" rx="3" fill="#f1e4c8" stroke="#1c1a17" strokeWidth="1.5" />
            <path d="M42 50 h30" stroke="#b3301f" strokeWidth="2" />
          </g>
        </svg>
      )
    case 'gift':
      return (
        <svg viewBox="0 0 120 100" className={className} aria-hidden>
          <rect x="24" y="40" width="72" height="50" rx="4" fill="#f5a3b7" stroke="#1c1a17" strokeWidth="2.5" />
          <motion.g animate={open ? { y: -18, rotate: -12 } : { y: 0, rotate: 0 }} style={{ originX: '20px', originY: '40px' }}>
            <rect x="18" y="28" width="84" height="16" rx="3" fill="#f7c4cf" stroke="#1c1a17" strokeWidth="2.5" />
            <path d="M60 28 C48 10 34 16 40 26 C44 30 54 28 60 28 C66 28 76 30 80 26 C86 16 72 10 60 28 Z" fill="#f2c14e" stroke="#1c1a17" strokeWidth="2.5" />
          </motion.g>
          <rect x="55" y="40" width="10" height="50" fill="#f2c14e" stroke="#1c1a17" strokeWidth="2" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 120 100" className={className} aria-hidden>
          <motion.g animate={open ? { y: -16, rotate: -10 } : { y: 0, rotate: 0 }} style={{ originX: '20px', originY: '36px' }}>
            <ellipse cx="60" cy="34" rx="40" ry="10" fill="#9cc0d8" stroke="#1c1a17" strokeWidth="2.5" />
            <rect x="20" y="30" width="80" height="8" fill="#9cc0d8" />
          </motion.g>
          <path d="M22 38 L22 78 Q60 92 98 78 L98 38" fill="#bcd6e6" stroke="#1c1a17" strokeWidth="2.5" />
          <path d="M22 50 Q60 62 98 50 M22 64 Q60 76 98 64" stroke="#1c1a17" strokeWidth="1.5" fill="none" opacity=".35" />
          <text x="60" y="74" textAnchor="middle" fontFamily="Space Mono" fontSize="9" fontWeight="700" fill="#1c1a17">KEEPSAKES</text>
        </svg>
      )
  }
}

export function countdownParts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 }
}

export function countdownText(ms: number) {
  const { d, h, m, s } = countdownParts(ms)
  if (d > 365) return `${Math.floor(d / 365)}y ${d % 365}d`
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m ${s}s`
  return `${m}m ${String(s).padStart(2, '0')}s`
}

/**
 * A capsule in the chat. Sealed means the database is not returning its contents to this
 * reader yet (the sender can always peek at their own). When the displayed countdown reaches
 * zero we only *ask* the server again — the client clock never opens anything.
 */
export function CapsuleCard({ message, mine, senderName, onRecheck }: { message: Message; mine: boolean; senderName: string; onRecheck: () => void }) {
  const unlockAt = String(message.meta.unlock_at ?? message.capsule?.unlock_at ?? '')
  const design = (String(message.meta.design ?? message.capsule?.design ?? 'tin') as CapsuleDesign)
  const target = new Date(unlockAt).getTime()
  const [now, setNow] = useState(() => Date.now())
  const [peek, setPeek] = useState(false)
  const remaining = target - now
  const due = remaining <= 0
  const contentVisible = !!message.capsule
  const opened = due && contentVisible
  useEffect(() => {
    if (opened) return
    const t = setInterval(() => setNow(Date.now()), remaining < 3_600_000 ? 1000 : 30_000)
    return () => clearInterval(t)
  }, [opened, remaining])
  // once the countdown is over, ask the server (a few times, in case clocks disagree)
  useEffect(() => {
    if (!due || opened) return
    onRecheck()
    const t = setInterval(onRecheck, 10_000)
    return () => clearInterval(t)
  }, [due, opened, onRecheck])
  const images = message.attachments.filter((a) => a.kind === 'image')
  const meta = CAPSULE_DESIGNS.find((d) => d.id === design)
  const show = opened || (mine && peek)
  return (
    <div className="w-[min(80vw,320px)] overflow-hidden rounded-2xl border border-line bg-card shadow-print">
      <div className={clsx('relative flex items-center gap-3 p-4', opened ? 'bg-butter/30' : 'bg-paper-2')}>
        <motion.div initial={false} animate={opened ? { rotate: [0, -6, 6, 0], scale: [1, 1.08, 1] } : {}} transition={{ duration: 0.8 }}>
          <CapsuleArt design={design} open={opened} className="h-16 w-20" />
        </motion.div>
        <div className="min-w-0">
          <p className="label-mono">{opened ? 'Time capsule · opened' : 'Time capsule · sealed'}</p>
          <p className="font-display text-lg font-semibold leading-tight">{meta?.label}</p>
          <p className="text-xs text-ink-3">{opened ? `Sealed by ${senderName}` : `Opens ${new Date(unlockAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`}</p>
        </div>
      </div>
      {!opened && (
        <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
          <span className="inline-flex items-center gap-1.5 font-mono text-sm tabular-nums" aria-live="off"><Lock className="h-3.5 w-3.5 text-red" />{due ? 'Unlocking…' : countdownText(remaining)}</span>
          {mine && (
            <button type="button" onClick={() => setPeek((p) => !p)} className="inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink" aria-pressed={peek}>
              {peek ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {peek ? 'Hide' : 'Peek (only you)'}
            </button>
          )}
        </div>
      )}
      {show && message.capsule && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="border-t border-line">
          {message.capsule.body && <p className="whitespace-pre-wrap break-words px-4 py-3 font-hand text-xl leading-snug">{message.capsule.body}</p>}
          {images.length > 0 && (
            <div className={clsx('grid gap-1 p-2', images.length > 1 && 'grid-cols-2')}>
              {images.map((a) => <MediaImage key={a.id} path={a.path} alt="Photo from the time capsule" className="aspect-square rounded-lg" develop />)}
            </div>
          )}
        </motion.div>
      )}
    </div>
  )
}
