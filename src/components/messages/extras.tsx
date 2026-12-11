/* Daily question, photo streak chip, notification bell. All optional and quiet by design. */
import { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, ChevronDown, Flame, ImagePlus, MessageCircleQuestion, Settings2, X } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { Avatar, Button, useToast, timeAgo } from '../ui'
import { avatarUrl } from '../../lib/api'
import { errorMessage } from '../../lib/supabase'
import { prepareUpload } from '../../lib/images'
import {
  answerDaily, dailyQuestionToday, listDailyAnswers, listNotifications, markNotificationsRead, personName, skipDaily, takeBackDailyAnswer,
  type AppNotification, type DailyAnswer, type DailyQuestion,
} from '../../lib/messages'
import { useMessaging } from '../../lib/messaging'
import { MediaImage } from './parts'

// ---------------------------------------------------------------------------
// Daily question
// ---------------------------------------------------------------------------
export function DailyQuestionCard({ conversationId, me, names, version }: { conversationId: string; me: string; names: Map<string, string>; version: number }) {
  const toast = useToast()
  const [q, setQ] = useState<DailyQuestion | null>(null)
  const [answers, setAnswers] = useState<DailyAnswer[]>([])
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState('')
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const question = await dailyQuestionToday()
    setQ(question)
    if (question) setAnswers(await listDailyAnswers(conversationId, question.day))
  }, [conversationId])
  useEffect(() => { load().catch(() => {}) }, [load, version])
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  if (!q) return null
  const mine = answers.find((a) => a.user_id === me)
  const shared = answers.filter((a) => !a.skipped)
  const submit = async () => {
    setBusy(true)
    try { await answerDaily(conversationId, body.trim(), photo?.blob); setBody(''); setPhoto(null); await load() } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <div className="mx-auto mb-3 w-full max-w-xl rounded-2xl border border-line bg-butter/20 shadow-print" data-testid="daily-question">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-4 py-3 text-left" aria-expanded={open}>
        <MessageCircleQuestion className="h-5 w-5 shrink-0 text-red" />
        <span className="min-w-0 flex-1">
          <span className="label-mono block">Today’s question · {shared.length} answer{shared.length === 1 ? '' : 's'}</span>
          <span className="block font-display text-[17px] font-semibold leading-snug">{q.prompt}</span>
        </span>
        <ChevronDown className={clsx('h-4 w-4 shrink-0 transition', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="space-y-3 px-4 pb-4">
              {shared.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {shared.map((a) => (
                    <div key={a.id} className="rotate-[-0.5deg] rounded-xl bg-card p-3 shadow-print odd:rotate-[0.6deg]">
                      <p className="label-mono mb-1">{a.user_id === me ? 'You' : names.get(a.user_id) ?? 'Someone'}</p>
                      {a.photo_path && <MediaImage path={a.photo_path} alt="Answer photo" className="mb-2 aspect-square rounded-lg" develop />}
                      {a.body && <p className="whitespace-pre-wrap break-words font-hand text-xl leading-snug">{a.body}</p>}
                    </div>
                  ))}
                </div>
              )}
              {mine && !mine.skipped ? (
                <div className="flex items-center justify-between text-sm text-ink-3">
                  <span>You answered today.</span>
                  <button type="button" className="underline" onClick={async () => { await takeBackDailyAnswer(mine).catch((e) => toast('error', errorMessage(e))); load() }}>Take it back</button>
                </div>
              ) : mine?.skipped ? (
                <div className="flex items-center justify-between text-sm text-ink-3">
                  <span>You skipped today — that’s fine.</span>
                  <button type="button" className="underline" onClick={async () => { await takeBackDailyAnswer(mine).catch(() => {}); load() }}>Answer after all</button>
                </div>
              ) : (
                <div className="space-y-2">
                  <textarea className="field min-h-16 font-hand text-xl" maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Your answer…" aria-label="Your answer to today’s question" />
                  {photo && (
                    <div className="relative inline-block">
                      <img src={photo.url} alt="Your answer photo" className="h-20 w-20 rounded-lg object-cover" />
                      <button type="button" onClick={() => setPhoto(null)} aria-label="Remove photo" className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-ink text-paper"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  )}
                  <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = ''
                    if (!f) return
                    try { const p = await prepareUpload(f); setPhoto({ blob: p.blob, url: URL.createObjectURL(p.blob) }) } catch (err) { toast('error', errorMessage(err)) }
                  }} />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="ghost" onClick={() => file.current?.click()}><ImagePlus className="h-4 w-4" /> Photo</Button>
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" onClick={async () => { await skipDaily(conversationId).catch((e) => toast('error', errorMessage(e))); load() }}>Skip today</Button>
                    <Button size="sm" variant="ink" loading={busy} disabled={!body.trim() && !photo} onClick={submit}>Share answer</Button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Photo streak chip (direct chats, opt-in, no nagging)
// ---------------------------------------------------------------------------
export function StreakChip({ count, lastDay }: { count: number; lastDay: string | null }) {
  const today = new Date().toISOString().slice(0, 10)
  const done = lastDay === today
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs', done ? 'bg-butter/70 text-ink' : 'bg-paper-2 text-ink-3')}
      title={done ? 'You both sent a photo today' : 'Streak continues when you both share a photo today (UTC)'} data-testid="streak-chip">
      <Flame className={clsx('h-3.5 w-3.5', done ? 'text-red' : '')} /> {count} day{count === 1 ? '' : 's'}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Notification bell
// ---------------------------------------------------------------------------
const KIND_LABEL: Record<AppNotification['kind'], string> = {
  message: 'Message', group_invite: 'Group invitation', photo_reply: 'Photo reply', letter: 'Letter', capsule: 'Time capsule', memory: 'Memory wall',
  friend_request: 'Friend request', friend_accepted: 'New friend', invite_join: 'Invitation link', room_invite: 'Shared booth',
}

export function NotificationBell() {
  const { unreadNotifications, refreshNotifications, subscribe } = useMessaging()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const load = useCallback(() => listNotifications().then(setItems).catch(() => setItems([])), [])
  useEffect(() => { if (open) load() }, [open, load])
  useEffect(() => subscribe((e) => { if (e.kind === 'notification' && open) load() }), [subscribe, open, load])
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const go = async (n: AppNotification) => {
    setOpen(false)
    if (!n.read_at) { await markNotificationsRead([n.id]).catch(() => {}); refreshNotifications() }
    if (n.kind === 'friend_request' || n.kind === 'invite_join') return navigate('/friends/requests')
    if (n.kind === 'friend_accepted') return navigate(n.actor?.username ? `/u/${encodeURIComponent(n.actor.username)}` : '/friends')
    if (n.kind === 'room_invite') return navigate('/rooms')
    if (!n.conversation_id) return
    if (n.kind === 'memory') navigate(`/messages/${n.conversation_id}/wall`)
    else navigate(`/messages/${n.conversation_id}${n.message_id ? `?m=${n.message_id}` : ''}`)
  }
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="relative rounded-full p-2 text-ink-2 hover:bg-ink/5"
        aria-label={unreadNotifications ? `Notifications, ${unreadNotifications} unread` : 'Notifications'} aria-expanded={open}>
        <Bell className="h-5 w-5" />
        {unreadNotifications > 0 && <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red px-1 font-mono text-[10px] font-bold text-white" data-testid="notification-count">{unreadNotifications > 9 ? '9+' : unreadNotifications}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
            className="absolute right-0 top-11 z-50 w-[min(92vw,360px)] overflow-hidden rounded-2xl border border-line bg-card shadow-lift">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="font-display text-lg font-semibold">Notifications</span>
              <div className="flex items-center gap-1">
                {unreadNotifications > 0 && <button type="button" className="text-xs text-ink-3 underline" onClick={async () => { await markNotificationsRead().catch(() => {}); refreshNotifications(); load() }}>Mark all read</button>}
                <Link to="/settings#notifications" onClick={() => setOpen(false)} className="rounded-full p-1.5 text-ink-3 hover:bg-ink/5" aria-label="Notification settings"><Settings2 className="h-4 w-4" /></Link>
              </div>
            </div>
            <div className="max-h-[60vh] overflow-y-auto scroll-thin">
              {items === null ? <p className="p-6 text-center text-sm text-ink-3">Loading…</p>
                : items.length === 0 ? <p className="p-6 text-center font-hand text-xl text-ink-3">All quiet. Nothing new.</p>
                  : items.map((n) => (
                    <button type="button" key={n.id} onClick={() => go(n)} className={clsx('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-paper-2', !n.read_at && 'bg-butter/15')}>
                      <Avatar url={avatarUrl(n.actor?.avatar_path)} name={personName(n.actor)} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="label-mono block">{KIND_LABEL[n.kind]}{n.count > 1 ? ` · ${n.count} new` : ''}</span>
                        <span className="block text-sm"><b>{personName(n.actor)}</b> {n.kind === 'message' ? '' : ''}<span className="text-ink-2">{n.preview}</span></span>
                        <span className="block text-xs text-ink-3">{timeAgo(n.visible_at)}</span>
                      </span>
                      {!n.read_at && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-red" aria-label="Unread" />}
                    </button>
                  ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
