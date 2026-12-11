/* One message in the conversation: the bubble, its creative variants and its actions. */
import { memo, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { AnimatePresence } from 'framer-motion'
import { Bookmark, BookmarkCheck, Camera, CornerUpLeft, MoreHorizontal, Pencil, SmilePlus, Trash2, Check, CheckCheck, ImagePlus, Download } from 'lucide-react'
import type { Message, Member } from '../../lib/messages'
import { personName } from '../../lib/messages'
import { QUICK_REACTIONS, tallyReactions, MAX_REACTIONS_PER_MESSAGE } from '../../lib/reactions'
import { MediaImage, Popover, ReactionBurst, ReactionImg, ReactionPicker, VoicePlayer, useMediaUrls } from './parts'
import { Envelope } from './letters'
import { CapsuleCard } from './capsules'
import { stripLayout } from '../../lib/polaroid'

export interface BubbleActions {
  onReply: (m: Message) => void
  onPhotoReply: (m: Message) => void
  onEdit: (m: Message) => void
  onDelete: (m: Message) => void
  onReact: (m: Message, reaction: string, on: boolean) => void
  onSave: (m: Message, saved: boolean) => void
  onOpenLetter: (m: Message) => void
  onOpenImage: (path: string, alt: string) => void
  onFillStrip: (m: Message, slot: number) => void
  onJumpTo: (id: string) => void
  onRecheck: (id: string) => void
}

export function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

const SYSTEM_TEXT: Record<string, (actor: string, extra: Record<string, unknown>) => string> = {
  created: (a) => `${a} opened this group booth`,
  joined: (a) => `${a} joined`,
  left: (a) => `${a} left`,
  removed: (a, x) => `${a} removed ${x.name ?? 'someone'}`,
  invited: (a, x) => `${a} invited ${x.name ?? 'someone'}`,
  renamed: (a, x) => `${a} renamed the group “${x.title ?? ''}”`,
  picture: (a) => `${a} changed the group picture`,
  daily_on: (a) => `${a} turned on the daily question`,
  daily_off: (a) => `${a} turned off the daily question`,
  streak_on: (a) => `${a} started a photo streak`,
  streak_off: (a) => `${a} switched off the photo streak`,
  role: (a, x) => `${a} made ${x.name ?? 'someone'} ${x.role === 'admin' ? 'an admin' : 'a member'}`,
}

export function SystemLine({ m, actor }: { m: Message; actor: string }) {
  const ev = String(m.meta.event ?? '')
  const text = SYSTEM_TEXT[ev]?.(actor, m.meta) ?? 'Booth update'
  return (
    <div className="my-2 flex justify-center">
      <span className="rounded-full bg-paper-2 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.1em] text-ink-3">{text}</span>
    </div>
  )
}

function ReplyQuote({ m, original, names, onJump, mine }: { m: Message; original: Message | undefined; names: Map<string, string>; onJump: (id: string) => void; mine: boolean }) {
  if (!m.reply_to) return null
  const label = !original ? 'Earlier message' : original.deleted_at ? 'Deleted message' : original.kind === 'text' ? original.body
    : original.kind === 'photo' ? `📷 ${original.body || 'Photo'}` : original.kind === 'polaroid' ? 'Polaroid' : original.kind === 'voice' ? '🎙 Voice note'
      : original.kind === 'letter' ? '✉ Letter' : original.kind === 'capsule' ? '⏳ Time capsule' : 'Message'
  return (
    <button type="button" onClick={() => original && onJump(original.id)}
      className={clsx('mb-1 block w-full max-w-full truncate rounded-lg border-l-[3px] px-2 py-1 text-left text-xs', mine ? 'border-paper/60 bg-paper/10 text-paper/80' : 'border-red/60 bg-paper-2 text-ink-2')}>
      <span className="font-semibold">{original ? names.get(original.sender_id) ?? 'Someone' : ''}</span> {label}
    </button>
  )
}

function PhotoGrid({ m, onOpen }: { m: Message; onOpen: (path: string, alt: string) => void }) {
  const imgs = m.attachments.filter((a) => a.kind === 'image')
  const look = String(m.meta.look ?? '')
  return (
    <div className={clsx('grid gap-1 overflow-hidden rounded-xl', imgs.length > 1 && 'grid-cols-2')} data-look={look || undefined}>
      {imgs.slice(0, 4).map((a, i) => (
        <button type="button" key={a.id} onClick={() => onOpen(a.path, m.body || 'Photo')} className="relative block" aria-label="Open photo">
          <MediaImage path={a.path} alt={m.body || 'Photo'} develop className={clsx(imgs.length > 1 ? 'aspect-square' : 'max-h-[340px] min-h-32')} />
          {i === 3 && imgs.length > 4 && <span className="absolute inset-0 grid place-items-center bg-ink/50 font-display text-2xl text-paper">+{imgs.length - 4}</span>}
        </button>
      ))}
    </div>
  )
}

function PolaroidCard({ m, onOpen }: { m: Message; onOpen: (path: string, alt: string) => void }) {
  const img = m.attachments.find((a) => a.kind === 'image')
  const audio = m.attachments.find((a) => a.kind === 'audio')
  const tilt = useMemo(() => ((m.id.charCodeAt(0) + m.id.charCodeAt(1)) % 7) - 3, [m.id])
  return (
    <div className="w-[min(70vw,260px)]" style={{ transform: `rotate(${tilt * 0.6}deg)` }}>
      {img && (
        <button type="button" onClick={() => onOpen(img.path, m.body || 'Polaroid')} className="block w-full shadow-lift" aria-label="Open Polaroid">
          <MediaImage path={img.path} alt={m.body ? `Polaroid: ${m.body}` : 'Polaroid'} develop className="aspect-[1000/1220] w-full" />
        </button>
      )}
      {audio && <div className="mt-2 rounded-full bg-card px-2 py-1 shadow-print"><VoicePlayer path={audio.path} durationMs={audio.duration_ms} label="Voice Polaroid" /></div>}
    </div>
  )
}

function StripCard({ m, mine, canFill, onFill, onOpen }: { m: Message; mine: boolean; canFill: boolean; onFill: (slot: number) => void; onOpen: (path: string, alt: string) => void }) {
  const slots = Math.max(2, Math.min(8, Number(m.meta.slots ?? 4)))
  const bySlot = new Map(m.attachments.filter((a) => a.slot !== null).map((a) => [a.slot!, a]))
  const { cols } = stripLayout(slots)
  const filled = bySlot.size
  return (
    <div className={clsx('w-[min(72vw,260px)] rounded-[4px] p-2.5 shadow-lift', mine ? 'bg-ink' : 'bg-booth')}>
      <p className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-paper/70">
        <span className="truncate">{m.body || 'Group strip'}</span><span>{filled}/{slots}</span>
      </p>
      <div className={clsx('grid gap-1.5', cols === 2 && 'grid-cols-2')}>
        {Array.from({ length: slots }, (_, i) => {
          const a = bySlot.get(i)
          return a ? (
            <button type="button" key={i} onClick={() => onOpen(a.path, `Frame ${i + 1}`)} aria-label={`Open frame ${i + 1}`}>
              <MediaImage path={a.path} alt={`Frame ${i + 1}`} develop className="aspect-[4/3]" />
            </button>
          ) : (
            <button type="button" key={i} disabled={!canFill} onClick={() => onFill(i)} aria-label={`Fill frame ${i + 1}`}
              className="grid aspect-[4/3] place-items-center border border-dashed border-paper/25 text-paper/50 transition hover:border-paper/60 hover:text-paper disabled:opacity-40">
              <span className="inline-flex items-center gap-1 text-xs"><ImagePlus className="h-3.5 w-3.5" /> Add yours</span>
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-center font-hand text-lg text-paper/80">{filled === slots ? 'complete ✶' : 'tap an empty frame'}</p>
    </div>
  )
}

export const Bubble = memo(function Bubble({ m, me, members, names, original, showSender, isLastMine, seenBy, saved, actions, canModerate, conversationName }: {
  m: Message
  me: string
  members: Member[]
  names: Map<string, string>
  original: Message | undefined
  showSender: boolean
  isLastMine: boolean
  seenBy: string[]
  saved: boolean
  actions: BubbleActions
  canModerate: boolean
  conversationName: string
}) {
  const mine = m.sender_id === me
  const [menu, setMenu] = useState(false)
  const [picker, setPicker] = useState(false)
  const [bursts, setBursts] = useState<{ key: number; id: string }[]>([])
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sender = names.get(m.sender_id) ?? 'Someone'
  const tallies = tallyReactions(m.reactions, me)
  const myCount = tallies.filter((t) => t.mine).length
  const deleted = !!m.deleted_at
  const editable = mine && !deleted && ['text', 'photo', 'voice', 'polaroid', 'strip'].includes(m.kind) && Date.now() - new Date(m.created_at).getTime() < 24 * 3600_000
  const deletable = !deleted && (mine || canModerate)
  const reactable = !deleted && m.kind !== 'system' && !(m.kind === 'capsule' && !m.capsule)
  const imagePaths = m.attachments.filter((a) => a.kind === 'image').map((a) => a.path)
  const urls = useMediaUrls(menu ? imagePaths : [])

  const react = (id: string) => {
    const existing = tallies.find((t) => t.id === id && t.mine)
    if (!existing && myCount >= MAX_REACTIONS_PER_MESSAGE) return
    if (!existing) setBursts((b) => [...b, { key: Date.now(), id }])
    actions.onReact(m, id, !existing)
    setPicker(false)
    setMenu(false)
  }

  const recipients = members.filter((x) => x.user_id !== m.sender_id && x.status === 'active').map((x) => personName(x.profile))
  let content: React.ReactNode
  if (deleted) {
    content = <p className="italic opacity-70">This message was deleted</p>
  } else if (m.kind === 'letter') {
    const opened = m.opens.some((o) => o.user_id === me)
    content = (
      <button type="button" onClick={() => actions.onOpenLetter(m)} className="block w-[min(72vw,280px)] text-left transition hover:-rotate-1" aria-label={`Open letter from ${sender}`}>
        <Envelope envelope={(m.letter?.envelope ?? m.meta.envelope ?? 'kraft') as never} to={recipients.length > 2 ? conversationName : recipients.join(' & ') || 'you'} from={sender} sealed={!opened || mine} />
        <span className="mt-1 block text-center font-hand text-lg text-ink-2">{mine ? 'Your letter — tap to read' : opened ? 'Tap to read again' : 'A letter for you — tap to open'}</span>
      </button>
    )
  } else if (m.kind === 'capsule') {
    content = <CapsuleCard message={m} mine={mine} senderName={sender} onRecheck={() => actions.onRecheck(m.id)} />
  } else if (m.kind === 'polaroid') {
    content = <PolaroidCard m={m} onOpen={actions.onOpenImage} />
  } else if (m.kind === 'strip') {
    content = <StripCard m={m} mine={mine} canFill onFill={(slot) => actions.onFillStrip(m, slot)} onOpen={actions.onOpenImage} />
  } else if (m.kind === 'photo') {
    content = (
      <div className="w-[min(72vw,300px)]">
        {m.reply_to && <span className="mb-1 inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] opacity-70"><Camera className="h-3 w-3" /> Photo reply</span>}
        <PhotoGrid m={m} onOpen={actions.onOpenImage} />
        {m.body && <p className="mt-1.5 whitespace-pre-wrap break-words px-1">{m.body}</p>}
      </div>
    )
  } else if (m.kind === 'voice') {
    const a = m.attachments.find((x) => x.kind === 'audio')
    content = <div className="w-[min(64vw,260px)]">{a ? <VoicePlayer path={a.path} durationMs={a.duration_ms} dark={mine} /> : <p className="italic opacity-70">Voice note unavailable</p>}</div>
  } else {
    content = <p className="whitespace-pre-wrap break-words">{m.body}</p>
  }

  const framed = !deleted && (m.kind === 'letter' || m.kind === 'capsule' || m.kind === 'polaroid' || m.kind === 'strip')
  const status = mine && isLastMine && !deleted
    ? (seenBy.length ? (members.filter((x) => x.status === 'active').length > 2 ? `Seen by ${seenBy.length}` : 'Seen') : 'Sent')
    : null

  return (
    <div id={`msg-${m.id}`} data-message-id={m.id} data-kind={m.kind}
      className={clsx('group relative flex flex-col', mine ? 'items-end' : 'items-start', 'scroll-mt-24')}
      onContextMenu={(e) => { if (!deleted) { e.preventDefault(); setMenu(true) } }}
      onTouchStart={() => { holdTimer.current = setTimeout(() => setMenu(true), 450) }}
      onTouchEnd={() => { if (holdTimer.current) clearTimeout(holdTimer.current) }}
      onTouchMove={() => { if (holdTimer.current) clearTimeout(holdTimer.current) }}>
      {showSender && !mine && <span className="mb-0.5 ml-3 text-xs font-semibold text-ink-3">{sender}</span>}
      <div className={clsx('relative flex max-w-full items-end gap-1', mine && 'flex-row-reverse')}>
        <div className={clsx(
          'relative min-w-0 text-[15px] leading-snug',
          framed ? '' : clsx('rounded-[20px] px-3.5 py-2 shadow-print', mine ? 'rounded-br-md bg-ink text-paper' : 'rounded-bl-md bg-card text-ink',
            (m.kind === 'photo') && 'p-1.5'),
        )}>
          {!framed && <ReplyQuote m={m} original={original} names={names} onJump={actions.onJumpTo} mine={mine} />}
          {framed && m.reply_to && <div className="mb-1 max-w-[260px]"><ReplyQuote m={m} original={original} names={names} onJump={actions.onJumpTo} mine={false} /></div>}
          {content}
          <AnimatePresence>{bursts.map((b) => <ReactionBurst key={b.key} id={b.id} onDone={() => setBursts((x) => x.filter((y) => y.key !== b.key))} />)}</AnimatePresence>
        </div>
        {!deleted && m.kind !== 'system' && (
          <div className={clsx('relative flex shrink-0 items-center gap-0.5 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100', (menu || picker) && 'opacity-100')}>
            {reactable && <button type="button" onClick={() => setPicker((p) => !p)} className="rounded-full p-1.5 text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label="React"><SmilePlus className="h-4 w-4" /></button>}
            <button type="button" onClick={() => actions.onReply(m)} className="rounded-full p-1.5 text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label="Reply"><CornerUpLeft className="h-4 w-4" /></button>
            <button type="button" onClick={() => setMenu((x) => !x)} className="rounded-full p-1.5 text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label="More actions" aria-expanded={menu}><MoreHorizontal className="h-4 w-4" /></button>
            <Popover open={picker} onClose={() => setPicker(false)} className={clsx('bottom-9', mine ? 'right-0' : 'left-0')}>
              <ReactionPicker onPick={react} chosen={new Set(tallies.filter((t) => t.mine).map((t) => t.id))} />
            </Popover>
            <Popover open={menu} onClose={() => setMenu(false)} className={clsx('bottom-9 w-56', mine ? 'right-0' : 'left-0')}>
              <div className="rounded-2xl border border-line bg-card p-1.5 shadow-lift" role="menu">
                {reactable && (
                  <div className="flex justify-between px-1 pb-1.5">
                    {QUICK_REACTIONS.map((id) => (
                      <button type="button" key={id} onClick={() => react(id)} className="rounded-full p-1 transition hover:scale-125" aria-label={`React ${id}`}><ReactionImg id={id} size={24} /></button>
                    ))}
                  </div>
                )}
                <MenuRow icon={CornerUpLeft} label="Reply" onClick={() => { setMenu(false); actions.onReply(m) }} />
                <MenuRow icon={Camera} label="Reply with a photo" onClick={() => { setMenu(false); actions.onPhotoReply(m) }} />
                <MenuRow icon={saved ? BookmarkCheck : Bookmark} label={saved ? 'Remove from favourites' : 'Save to favourites'} onClick={() => { setMenu(false); actions.onSave(m, !saved) }} />
                {imagePaths.length > 0 && urls[imagePaths[0]] && <a role="menuitem" href={urls[imagePaths[0]]} download target="_blank" rel="noreferrer" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-paper-2"><Download className="h-4 w-4" /> Download photo</a>}
                {editable && <MenuRow icon={Pencil} label={m.kind === 'text' ? 'Edit' : 'Edit caption'} onClick={() => { setMenu(false); actions.onEdit(m) }} />}
                {deletable && <MenuRow icon={Trash2} label={mine ? 'Delete for everyone' : 'Remove (admin)'} danger onClick={() => { setMenu(false); actions.onDelete(m) }} />}
              </div>
            </Popover>
          </div>
        )}
      </div>
      {tallies.length > 0 && (
        <div className={clsx('relative z-[1] -mt-1.5 flex flex-wrap gap-1', mine ? 'mr-2 justify-end' : 'ml-2')}>
          {tallies.map((t) => (
            <button type="button" key={t.id} onClick={() => react(t.id)} title={t.users.map((u) => names.get(u) ?? 'Someone').join(', ')}
              aria-label={`${t.id} reaction, ${t.count}${t.mine ? ', including you' : ''}`} aria-pressed={t.mine}
              className={clsx('inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-xs shadow-sm transition animate-pop', t.mine ? 'border-red/40 bg-butter/50' : 'border-line bg-card')}>
              <ReactionImg id={t.id} size={18} />{t.count > 1 && <span className="font-mono tabular-nums">{t.count}</span>}
            </button>
          ))}
        </div>
      )}
      <div className={clsx('mt-0.5 flex items-center gap-1.5 px-2 text-[11px] text-ink-3', mine && 'flex-row-reverse')}>
        <time dateTime={m.created_at}>{timeOf(m.created_at)}</time>
        {m.edited_at && !deleted && <span>· edited</span>}
        {saved && <BookmarkCheck className="h-3 w-3 text-red" aria-label="Saved" />}
        {status && (
          <span className="inline-flex items-center gap-0.5" data-testid="receipt">
            {status === 'Sent' ? <Check className="h-3 w-3" /> : <CheckCheck className="h-3 w-3 text-red" />}{status}
          </span>
        )}
        {m.kind === 'letter' && mine && m.opens.length > 0 && <span>· opened by {m.opens.map((o) => names.get(o.user_id) ?? 'someone').join(', ')}</span>}
      </div>
    </div>
  )
})

function MenuRow({ icon: Icon, label, onClick, danger }: { icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={clsx('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-paper-2', danger && 'text-red')}>
      <Icon className="h-4 w-4" /> {label}
    </button>
  )
}
