/* One conversation: header, live message list, creative composer. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowDown, ArrowLeft, BellOff, Bookmark, Camera, Clock, Film, Flame, ImagePlus, Images, Mail, Mic, MoreVertical, Plus,
  Send, Settings2, SquareStack, Trash2, Users, X, BellRing, MessageCircleQuestion, Pencil, RotateCcw, Ban, UserRound,
} from 'lucide-react'
import { Avatar, Button, ConfirmModal, Modal, Spinner, Toggle, useToast } from '../ui'
import { avatarUrl } from '../../lib/api'
import { useAuth, displayName } from '../../lib/auth'
import { errorMessage, supabase } from '../../lib/supabase'
import { useConversationChannel, useMessaging, useTypingList } from '../../lib/messaging'
import {
  addStripPhoto, clearHistory, conversationName, deleteMessage, editMessage, getConversation, getMessages, isOnline, lastSeen, listMembers,
  listMessages, listReceipts, listSaved, listSavedIds, markRead, newClientId, openLetter, personName, previewText, react, respondToInvite,
  sendText, sendVoice, setDailyQuestion, setMuted, setSaved, setStreaks, unreact, PAGE_SIZE,
  type Conversation, type ConversationSummary, type Member, type Message, type PersonLite,
} from '../../lib/messages'
import { draftChatTarget } from '../../lib/draft'
import { Bubble, SystemLine, type BubbleActions } from './Bubble'
import { CapsuleComposer, LetterComposer, PhotoComposer, PhotoSource, PolaroidComposer, StripComposer } from './composers'
import { LetterOpening } from './letters'
import { DailyQuestionCard, StreakChip } from './extras'
import { MediaImage, Popover, TypingDots, VoiceRecorder, useRecorder } from './parts'
import { GroupSettingsModal } from './people'
import { blockUser, friendState, profilePath, unblockUser } from '../../lib/friends'

type Local = Message & { pending?: boolean; failed?: boolean }

const SETTINGS_EVENTS = new Set(['renamed', 'picture', 'daily_on', 'daily_off', 'streak_on', 'streak_off', 'role', 'removed', 'left', 'joined'])

function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const y = new Date(); y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

function merge(list: Local[], incoming: Message[]): Local[] {
  if (!incoming.length) return list
  const map = new Map(list.map((m) => [m.id, m]))
  for (const m of incoming) {
    map.set(m.id, m)
    // the confirmed copy of a message we showed optimistically
    if (m.client_id) for (const [k, v] of map) if (v.pending && v.client_id === m.client_id) map.delete(k)
  }
  return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export function ConversationView({ id, summary }: { id: string; summary: ConversationSummary | undefined }) {
  const { user, profile } = useAuth()
  const me = user!.id
  const myName = displayName(profile)
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { refresh: refreshInbox, refreshNotifications, refreshFriends, setActiveConversation, subscribe } = useMessaging()

  const [conv, setConv] = useState<Conversation | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [extra, setExtra] = useState<Map<string, PersonLite>>(new Map())
  const [messages, setMessages] = useState<Local[]>([])
  const [loading, setLoading] = useState(true)
  const [gone, setGone] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [receipts, setReceipts] = useState<Record<string, string>>({})
  const [saved, setSavedIds] = useState<Set<string>>(new Set())
  const [seen, setSeen] = useState<Record<string, string>>({})
  const [dailyVersion, setDailyVersion] = useState(0)
  const { typing, ping, stop } = useTypingList()

  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [tray, setTray] = useState(false)
  const [headerMenu, setHeaderMenu] = useState(false)
  const [modal, setModal] = useState<null | 'polaroid' | 'photo' | 'upload' | 'letter' | 'capsule' | 'strip' | 'settings' | 'saved'>(null)
  const [photoReplyTo, setPhotoReplyTo] = useState<Message | null>(null)
  const [viewer, setViewer] = useState<{ path: string; alt: string } | null>(null)
  const [letterOpen, setLetterOpen] = useState<Message | null>(null)
  const [toDelete, setToDelete] = useState<Message | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [stripFill, setStripFill] = useState<{ m: Message; slot: number } | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmBlock, setConfirmBlock] = useState(false)
  // one-to-one chats stop when either person blocks the other
  const [blockState, setBlockState] = useState<'blocked' | 'unavailable' | null>(null)
  const [voiceMode, setVoiceMode] = useState(false)
  const [savedList, setSavedList] = useState<Message[] | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)

  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const [showJump, setShowJump] = useState(false)
  const lastMarked = useRef('')
  const input = useRef<HTMLTextAreaElement>(null)
  const recorder = useRecorder()
  const loadGen = useRef(0)

  const isGroup = (conv?.kind ?? summary?.kind) === 'group'
  const myMember = members.find((m) => m.user_id === me)
  const canModerate = isGroup && (myMember?.role === 'owner' || myMember?.role === 'admin')
  const invited = summary?.my_status === 'invited'

  const names = useMemo(() => {
    const n = new Map<string, string>()
    for (const p of extra.values()) n.set(p.id, personName(p))
    for (const m of members) n.set(m.user_id, m.user_id === me ? 'You' : personName(m.profile))
    return n
  }, [members, extra, me])
  const other = !isGroup ? members.find((m) => m.user_id !== me) : undefined
  const otherId = other?.user_id ?? null
  const otherProfile = other?.profile?.username ? profilePath({ username: other.profile.username, snap_id: null }) : null
  const checkBlock = useCallback(() => {
    if (!otherId) { setBlockState(null); return }
    friendState(otherId).then((s) => setBlockState(s === 'blocked' || s === 'unavailable' ? s : null)).catch(() => {})
  }, [otherId])
  useEffect(() => { checkBlock() }, [checkBlock])
  useEffect(() => subscribe((e) => { if (e.kind === 'friends') checkBlock() }), [subscribe, checkBlock])
  const title = conv ? (conv.kind === 'group' ? conv.title ?? 'Group' : personName(other?.profile) || summary?.other_name || 'Chat') : summary ? conversationName(summary) : ''

  // ---------------------------------------------------------------------------
  // loading
  // ---------------------------------------------------------------------------
  const loadMembers = useCallback(async () => {
    const [c, mem] = await Promise.all([getConversation(id), listMembers(id)])
    if (!c) { setGone(true); return }
    setConv(c)
    setMembers(mem)
    if (!mem.some((m) => m.user_id === me && m.status === 'active')) setGone(true)
    const ids = mem.map((m) => m.user_id)
    lastSeen(ids).then(setSeen).catch(() => {})
  }, [id, me])

  const resync = useCallback(async () => {
    try {
      const [latest, r] = await Promise.all([listMessages(id), listReceipts(id)])
      setMessages((cur) => merge(cur, latest))
      setReceipts(Object.fromEntries(r.map((x) => [x.user_id, x.last_read_at])))
    } catch { /* offline */ }
  }, [id])

  useEffect(() => {
    const gen = ++loadGen.current
    setLoading(true); setGone(false); setMessages([]); setConv(null); setMembers([]); setReplyTo(null); setEditing(null); setText('')
    lastMarked.current = ''
    atBottom.current = true
    setActiveConversation(id)
    ;(async () => {
      try {
        await loadMembers()
        if (invited) return
        const [msgs, r, s] = await Promise.all([listMessages(id), listReceipts(id), listSavedIds(id)])
        if (gen !== loadGen.current) return
        setMessages(merge([], msgs))
        setHasMore(msgs.length >= PAGE_SIZE)
        setReceipts(Object.fromEntries(r.map((x) => [x.user_id, x.last_read_at])))
        setSavedIds(s)
      } catch (e) {
        if (gen === loadGen.current) toast('error', errorMessage(e))
      } finally {
        if (gen === loadGen.current) setLoading(false)
      }
    })()
    return () => setActiveConversation(null)
  }, [id, invited, loadMembers, setActiveConversation, toast])

  // names for people who have since left
  useEffect(() => {
    const missing = [...new Set(messages.map((m) => m.sender_id))].filter((u) => !names.has(u))
    if (!missing.length) return
    supabase.from('profiles').select('id, username, display_name, avatar_path').in('id', missing).then(({ data }) => {
      if (data?.length) setExtra((cur) => { const n = new Map(cur); for (const p of data as PersonLite[]) n.set(p.id, p); return n })
    })
  }, [messages, names])

  // presence refresh
  useEffect(() => {
    if (!members.length) return
    const t = setInterval(() => { if (!document.hidden) lastSeen(members.map((m) => m.user_id)).then(setSeen).catch(() => {}) }, 45_000)
    return () => clearInterval(t)
  }, [members])

  const refetch = useCallback(async (ids: string[]) => {
    const got = await getMessages(ids).catch(() => [])
    setMessages((cur) => merge(cur, got))
    return got
  }, [])

  const { sendTyping } = useConversationChannel(invited || gone ? null : id, { id: me, name: myName }, {
    onMessage: async (mid) => {
      const got = await refetch([mid])
      for (const m of got) if (m.sender_id !== me) stop(m.sender_id)
      // a system line about the conversation's settings (name, picture, daily question, streak…): reload them
      if (got.some((m) => m.kind === 'system' && SETTINGS_EVENTS.has(String(m.meta.event ?? '')))) { loadMembers().catch(() => {}); refreshInbox() }
    },
    onReaction: (mid) => { refetch([mid]) },
    onLetterOpen: (mid) => { refetch([mid]) },
    onRead: (uid, at) => setReceipts((r) => ({ ...r, [uid]: at })),
    onTyping: ping,
    onDaily: () => setDailyVersion((v) => v + 1),
    onStreak: () => refreshInbox(),
    onMembers: () => { loadMembers().catch(() => {}); refreshInbox() },
    onConversation: () => { loadMembers().catch(() => {}); refreshInbox() },
    onResync: resync,
  })

  // ---------------------------------------------------------------------------
  // scrolling & read receipts
  // ---------------------------------------------------------------------------
  const scrollToBottom = useCallback((smooth = false) => {
    const el = scroller.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }, [])
  const newest = messages.length ? messages[messages.length - 1] : null

  useLayoutEffect(() => {
    if (!newest) return
    if (atBottom.current || newest.sender_id === me) scrollToBottom()
    else setShowJump(true)
  }, [newest?.id, newest, me, scrollToBottom])

  const maybeMarkRead = useCallback(() => {
    if (!newest || newest.pending || document.hidden || !atBottom.current) return
    if (newest.created_at <= lastMarked.current) return
    lastMarked.current = newest.created_at
    // reading the chat also clears its message notifications (server side), so refresh the bell too
    markRead(id, newest.created_at).then(() => { refreshInbox(); refreshNotifications().catch(() => {}) }).catch(() => {})
  }, [id, newest, refreshInbox, refreshNotifications])
  useEffect(() => { maybeMarkRead() }, [maybeMarkRead])
  useEffect(() => {
    const on = () => maybeMarkRead()
    window.addEventListener('focus', on); document.addEventListener('visibilitychange', on)
    return () => { window.removeEventListener('focus', on); document.removeEventListener('visibilitychange', on) }
  }, [maybeMarkRead])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140
    if (atBottom.current) { setShowJump(false); maybeMarkRead() }
    if (el.scrollTop < 80 && hasMore && !loadingMore) loadEarlier()
  }

  const loadEarlier = useCallback(async () => {
    if (!messages.length) return [] as Message[]
    setLoadingMore(true)
    const el = scroller.current
    const before = el ? el.scrollHeight - el.scrollTop : 0
    try {
      const older = await listMessages(id, messages.find((m) => !m.pending)?.created_at)
      setHasMore(older.length >= PAGE_SIZE)
      setMessages((cur) => merge(cur, older))
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - before })
      return older
    } finally { setLoadingMore(false) }
  }, [id, messages])

  const messagesRef = useRef(messages)
  useEffect(() => { messagesRef.current = messages }, [messages])
  const jumpTo = useCallback(async (mid: string) => {
    let el = document.getElementById(`msg-${mid}`)
    for (let i = 0; !el && i < 8; i++) {
      const older = await listMessages(id, (messagesRef.current.find((m) => !m.pending) ?? messagesRef.current[0])?.created_at)
      if (!older.length) break
      setMessages((cur) => merge(cur, older))
      await new Promise((r) => setTimeout(r, 60))
      el = document.getElementById(`msg-${mid}`)
    }
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      setHighlight(mid)
      setTimeout(() => setHighlight(null), 1800)
    }
  }, [id])
  // ?m=<message id> from search or a notification
  const target = params.get('m')
  useEffect(() => {
    if (!target || loading) return
    jumpTo(target)
    const next = new URLSearchParams(params); next.delete('m'); setParams(next, { replace: true })
  }, [target, loading, jumpTo, params, setParams])

  // ---------------------------------------------------------------------------
  // sending
  // ---------------------------------------------------------------------------
  const submit = async () => {
    const body = text.trim()
    if (!body) return
    if (editing) {
      const m = editing
      setEditing(null); setText('')
      try { await editMessage(m.id, body); await refetch([m.id]) } catch (e) { toast('error', errorMessage(e)) }
      return
    }
    if (body.length > 4000) return toast('error', 'That message is too long (4000 characters max)')
    const clientId = newClientId()
    const reply = replyTo
    const temp: Local = {
      id: `pending-${clientId}`, conversation_id: id, sender_id: me, kind: 'text', body, reply_to: reply?.id ?? null, meta: {}, client_id: clientId,
      created_at: new Date().toISOString(), edited_at: null, deleted_at: null, attachments: [], reactions: [], letter: null, capsule: null, opens: [], pending: true,
    }
    setMessages((cur) => [...cur, temp])
    setText(''); setReplyTo(null)
    input.current?.focus()
    await deliver(temp)
  }
  const deliver = async (temp: Local) => {
    setMessages((cur) => cur.map((m) => (m.id === temp.id ? { ...m, failed: false } : m)))
    try {
      const mid = await sendText(id, temp.body, temp.reply_to, temp.client_id!)
      await refetch([mid])
    } catch (e) {
      setMessages((cur) => cur.map((m) => (m.id === temp.id ? { ...m, failed: true } : m)))
      toast('error', errorMessage(e))
    }
  }

  const sendRecording = async () => {
    const clip = recorder.clip
    if (!clip) return
    try {
      await sendVoice(id, clip.blob, clip.durationMs, replyTo?.id)
      recorder.discard(); setVoiceMode(false); setReplyTo(null)
      resync()
    } catch (e) { toast('error', errorMessage(e)) }
  }

  const afterCreativeSend = () => { setReplyTo(null); setPhotoReplyTo(null); resync(); refreshInbox() }

  const actions: BubbleActions = useMemo(() => ({
    onReply: (m) => { setEditing(null); setReplyTo(m); input.current?.focus() },
    onPhotoReply: (m) => { setPhotoReplyTo(m); setModal('photo') },
    onEdit: (m) => { setReplyTo(null); setEditing(m); setText(m.body); setTimeout(() => input.current?.focus(), 0) },
    onDelete: (m) => setToDelete(m),
    onReact: async (m, r, on) => {
      try { if (on) await react(m.id, r); else await unreact(m.id, r); await refetch([m.id]) } catch (e) { toast('error', errorMessage(e)) }
    },
    onSave: async (m, on) => {
      try {
        await setSaved(m.id, on)
        setSavedIds((s) => { const n = new Set(s); if (on) n.add(m.id); else n.delete(m.id); return n })
        toast('success', on ? 'Saved to favourites' : 'Removed from favourites')
      } catch (e) { toast('error', errorMessage(e)) }
    },
    onOpenLetter: async (m) => {
      setLetterOpen(m)
      if (m.sender_id !== me && !m.opens.some((o) => o.user_id === me)) { await openLetter(m.id).catch(() => {}); refetch([m.id]) }
    },
    onOpenImage: (path, alt) => setViewer({ path, alt }),
    onFillStrip: (m, slot) => setStripFill({ m, slot }),
    onJumpTo: jumpTo,
    onRecheck: (mid) => { refetch([mid]) },
  }), [me, refetch, toast, jumpTo])

  // ---------------------------------------------------------------------------
  // derived
  // ---------------------------------------------------------------------------
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
  const missingOriginals = useMemo(() => [...new Set(messages.map((m) => m.reply_to).filter((r): r is string => !!r && !byId.has(r)))], [messages, byId])
  const [originals, setOriginals] = useState<Map<string, Message>>(new Map())
  useEffect(() => {
    const todo = missingOriginals.filter((r) => !originals.has(r))
    if (!todo.length) return
    getMessages(todo).then((got) => setOriginals((cur) => { const n = new Map(cur); for (const m of got) n.set(m.id, m); return n })).catch(() => {})
  }, [missingOriginals, originals])

  const rows = useMemo(() => {
    let lastDay = ''
    let lastSender = ''
    return messages.map((m) => {
      const day = new Date(m.created_at).toDateString()
      const newDay = day !== lastDay
      lastDay = day
      const showSender = newDay || lastSender !== m.sender_id
      lastSender = m.kind === 'system' ? '' : m.sender_id
      return { m, newDay, showSender }
    })
  }, [messages])
  const lastMineId = useMemo(() => [...messages].reverse().find((m) => m.sender_id === me && !m.pending && m.kind !== 'system')?.id, [messages, me])
  const seenByFor = (m: Message) => Object.entries(receipts).filter(([u, at]) => u !== me && at >= m.created_at).map(([u]) => u)
  const typingNames = Object.entries(typing).filter(([u]) => u !== me).map(([, v]) => v.name || 'Someone')
  const otherSeen = other ? seen[other.user_id] ?? summary?.other_last_seen ?? null : null
  const onlineCount = members.filter((m) => m.user_id !== me && isOnline(seen[m.user_id])).length
  const subtitle = typingNames.length ? null
    : isGroup ? `${members.filter((m) => m.status === 'active').length} members${onlineCount ? ` · ${onlineCount} online` : ''}`
      : isOnline(otherSeen) ? 'Online' : otherSeen ? `Last seen ${new Date(otherSeen).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : other?.profile ? `@${other.profile.username}` : ''
  const recipientsLabel = isGroup ? title : personName(other?.profile)

  // ---------------------------------------------------------------------------
  // render
  // ---------------------------------------------------------------------------
  if (invited && summary) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="grid h-20 w-16 rotate-[-4deg] place-items-center rounded-md border-2 border-ink/10 bg-card shadow-print"><Mail className="h-7 w-7 text-red" /></div>
        <h2 className="font-display text-2xl font-semibold">You’re invited to “{summary.title}”</h2>
        <p className="max-w-sm text-ink-3">{summary.invited_by_name ?? 'Someone'} invited you. You’ll see messages from the moment you join — nothing from before.</p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={async () => { await respondToInvite(id, false).catch((e) => toast('error', errorMessage(e))); await refreshInbox(); navigate('/messages') }}>Decline</Button>
          <Button variant="primary" onClick={async () => { try { await respondToInvite(id, true); await refreshInbox() } catch (e) { toast('error', errorMessage(e)) } }}>Join group</Button>
        </div>
      </div>
    )
  }
  if (gone) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <h2 className="font-display text-2xl font-semibold">This conversation isn’t available</h2>
        <p className="max-w-sm text-ink-3">It may have been deleted, or you’re no longer a member.</p>
        <Button variant="ink" onClick={() => navigate('/messages')}>Back to messages</Button>
      </div>
    )
  }

  const tile = (icon: React.ReactNode, label: string, onClick: () => void, hint?: string) => (
    <button type="button" onClick={() => { setTray(false); onClick() }} className="flex flex-col items-center gap-1 rounded-2xl p-2 text-center transition hover:bg-paper-2">
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-card shadow-print">{icon}</span>
      <span className="text-xs font-medium">{label}</span>
      {hint && <span className="-mt-1 text-[10px] text-ink-3">{hint}</span>}
    </button>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* header */}
      <header className="relative z-20 flex items-center gap-3 border-b border-line bg-paper/90 px-3 py-2.5 backdrop-blur sm:px-4">
        <Link to="/messages" className="rounded-full p-2 hover:bg-ink/5 md:hidden" aria-label="Back to conversations"><ArrowLeft className="h-5 w-5" /></Link>
        {isGroup ? (
          conv?.avatar_path ? <MediaImage path={conv.avatar_path} alt="" className="h-10 w-10 shrink-0 rounded-full" /> : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-butter font-display text-lg">{title.slice(0, 1)}</span>
        ) : (
          <Link to={otherProfile ?? '#'} className={clsx('relative shrink-0', !otherProfile && 'pointer-events-none')} aria-label={`Open ${title}’s profile`}>
            <Avatar url={avatarUrl(other?.profile?.avatar_path)} name={title} size={40} />
            {isOnline(otherSeen) && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-paper bg-sage" aria-label="Online" />}
          </Link>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-lg font-semibold leading-tight" data-testid="conversation-title">{title}</h1>
          <p className="truncate text-xs text-ink-3">{typingNames.length ? <span className="font-hand text-base text-red">{typingNames.join(', ')} {typingNames.length > 1 ? 'are' : 'is'} writing…</span> : subtitle}</p>
        </div>
        {summary?.streak_enabled && <StreakChip count={summary.streak_count} lastDay={summary.streak_last_day} />}
        {summary?.muted && <BellOff className="h-4 w-4 text-ink-3" aria-label="Muted" />}
        <Link to={`/messages/${id}/wall`} className="hidden items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-sm font-medium hover:border-ink sm:inline-flex"><Images className="h-4 w-4" /> Memory wall</Link>
        <div className="relative">
          <button type="button" onClick={() => setHeaderMenu((x) => !x)} className="rounded-full p-2 hover:bg-ink/5" aria-label="Conversation options" aria-expanded={headerMenu}><MoreVertical className="h-5 w-5" /></button>
          <Popover open={headerMenu} onClose={() => setHeaderMenu(false)} className="right-0 top-11 w-72">
            <div className="space-y-1 rounded-2xl border border-line bg-card p-2 shadow-lift">
              <Link to={`/messages/${id}/wall`} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm hover:bg-paper-2 sm:hidden"><Images className="h-4 w-4" /> Memory wall</Link>
              <button type="button" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm hover:bg-paper-2" onClick={async () => { setHeaderMenu(false); setModal('saved'); setSavedList(null); setSavedList(await listSaved(id).catch(() => [])) }}><Bookmark className="h-4 w-4" /> Favourite messages</button>
              {isGroup && <button type="button" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm hover:bg-paper-2" onClick={() => { setHeaderMenu(false); setModal('settings') }}><Settings2 className="h-4 w-4" /> Group settings</button>}
              <div className="space-y-2 border-t border-line px-2 pt-2">
                <Toggle checked={!!conv?.daily_question} onChange={async (v) => { try { await setDailyQuestion(id, v); await loadMembers(); refreshInbox() } catch (e) { toast('error', errorMessage(e)) } }}
                  label={<span className="inline-flex items-center gap-1.5"><MessageCircleQuestion className="h-4 w-4" /> Daily question</span>} />
                {!isGroup && <Toggle checked={!!summary?.streak_enabled} onChange={async (v) => { try { await setStreaks(id, v); refreshInbox() } catch (e) { toast('error', errorMessage(e)) } }}
                  label={<span className="inline-flex items-center gap-1.5"><Flame className="h-4 w-4" /> Photo streak</span>} hint="Just for fun — no reminders, switch off any time." />}
                <Toggle checked={!!summary?.muted} onChange={async (v) => { try { await setMuted(id, v); refreshInbox() } catch (e) { toast('error', errorMessage(e)) } }}
                  label={<span className="inline-flex items-center gap-1.5"><BellRing className="h-4 w-4" /> Mute</span>} />
              </div>
              {!isGroup && otherProfile && <Link to={otherProfile} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm hover:bg-paper-2"><UserRound className="h-4 w-4" /> View profile</Link>}
              {!isGroup && <button type="button" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-red hover:bg-paper-2" onClick={() => { setHeaderMenu(false); setConfirmClear(true) }}><Trash2 className="h-4 w-4" /> Clear history for me</button>}
              {!isGroup && otherId && blockState !== 'blocked' && <button type="button" className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-red hover:bg-paper-2" onClick={() => { setHeaderMenu(false); setConfirmBlock(true) }}><Ban className="h-4 w-4" /> Block {title}</button>}
            </div>
          </Popover>
        </div>
      </header>

      {/* messages */}
      <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto px-3 py-4 scroll-thin sm:px-6" aria-label="Messages" role="log" aria-live="polite">
        {conv?.daily_question && <DailyQuestionCard conversationId={id} me={me} names={names} version={dailyVersion} />}
        {loading ? <Spinner label="Opening the booth" /> : (
          <>
            {hasMore && <div className="mb-3 text-center"><Button size="sm" variant="ghost" loading={loadingMore} onClick={() => loadEarlier()}>Load earlier messages</Button></div>}
            {!messages.length && (
              <div className="mx-auto mt-10 max-w-sm text-center">
                <p className="font-hand text-3xl">A fresh page.</p>
                <p className="mt-2 text-sm text-ink-3">Say hello — or send a Polaroid, a sealed letter, or a time capsule for later.</p>
              </div>
            )}
            <div className="mx-auto flex max-w-3xl flex-col gap-1.5">
              {rows.map(({ m, newDay, showSender: firstInRun }) => {
                const showSender = isGroup && firstInRun
                return (
                  <div key={m.id} className={clsx('transition-colors', highlight === m.id && 'rounded-2xl bg-butter/40')}>
                    {newDay && (
                      <div className="my-3 flex justify-center">
                        <span className="rotate-[-1deg] bg-butter/70 px-3 py-0.5 font-hand text-lg shadow-sm">{dayLabel(m.created_at)}</span>
                      </div>
                    )}
                    {m.kind === 'system' ? <SystemLine m={m} actor={m.sender_id === me ? 'You' : names.get(m.sender_id) ?? 'Someone'} /> : (
                      <div className={clsx(m.pending && 'opacity-70')}>
                        <Bubble m={m} me={me} members={members} names={names} original={m.reply_to ? byId.get(m.reply_to) ?? originals.get(m.reply_to) : undefined}
                          showSender={showSender} isLastMine={m.id === lastMineId} seenBy={m.id === lastMineId ? seenByFor(m) : []} saved={saved.has(m.id)}
                          actions={actions} canModerate={canModerate} conversationName={title} />
                        {m.pending && (
                          <p className="mr-2 text-right text-[11px] text-ink-3">
                            {m.failed ? <button type="button" className="inline-flex items-center gap-1 text-red underline" onClick={() => deliver(m)}><RotateCcw className="h-3 w-3" /> Not sent — tap to retry</button> : 'Sending…'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              <TypingDots names={typingNames} />
            </div>
          </>
        )}
      </div>
      <AnimatePresence>
        {showJump && (
          <motion.button type="button" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            onClick={() => { scrollToBottom(true); setShowJump(false) }} className="absolute bottom-28 left-1/2 z-10 -translate-x-1/2 rounded-full bg-ink px-3 py-1.5 text-sm text-paper shadow-lift">
            <ArrowDown className="mr-1 inline h-4 w-4" /> New messages
          </motion.button>
        )}
      </AnimatePresence>

      {/* composer */}
      {blockState ? (
        <div className="border-t border-line bg-paper-2 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 text-center text-sm text-ink-2" data-testid="chat-blocked">
          {blockState === 'blocked' ? (
            <>You blocked {title}. <button type="button" className="font-medium underline" onClick={async () => {
              try { await unblockUser(otherId!); setBlockState(null); refreshFriends() } catch (e) { toast('error', errorMessage(e)) }
            }}>Unblock</button> to send messages again.</>
          ) : <>You can’t send messages in this chat.</>}
        </div>
      ) : (
      <div className="border-t border-line bg-paper/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
        {(replyTo || editing) && (
          <div className="mx-auto mb-2 flex max-w-3xl items-center gap-2 rounded-xl border-l-4 border-red bg-card px-3 py-1.5 text-sm shadow-print">
            {editing ? <Pencil className="h-4 w-4 shrink-0 text-ink-3" /> : <Send className="h-4 w-4 shrink-0 -scale-x-100 text-ink-3" />}
            <span className="min-w-0 flex-1 truncate">
              <b>{editing ? 'Editing' : `Replying to ${names.get(replyTo!.sender_id) ?? 'Someone'}`}</b>{' '}
              <span className="text-ink-3">{previewText((editing ?? replyTo)!.kind, (editing ?? replyTo)!.body)}</span>
            </span>
            <button type="button" onClick={() => { setReplyTo(null); if (editing) { setEditing(null); setText('') } }} aria-label="Cancel" className="rounded-full p-1 hover:bg-ink/5"><X className="h-4 w-4" /></button>
          </div>
        )}
        {voiceMode ? (
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            <div className="min-w-0 flex-1"><VoiceRecorder recorder={recorder} compact /></div>
            <Button variant="ghost" size="sm" onClick={() => { recorder.discard(); setVoiceMode(false) }}>Cancel</Button>
            <Button variant="primary" size="icon" aria-label="Send voice note" disabled={recorder.state !== 'recorded'} onClick={sendRecording}><Send className="h-4 w-4" /></Button>
          </div>
        ) : (
          <form className="mx-auto flex max-w-3xl items-end gap-2" onSubmit={(e) => { e.preventDefault(); submit() }}>
            <div className="relative">
              <button type="button" onClick={() => setTray((t) => !t)} className={clsx('grid h-11 w-11 place-items-center rounded-full border border-line bg-card transition hover:border-ink', tray && 'rotate-45 border-ink')} aria-label="Creative messages" aria-expanded={tray} disabled={!!editing}>
                <Plus className="h-5 w-5" />
              </button>
              <Popover open={tray} onClose={() => setTray(false)} className="bottom-14 left-0">
                <div className="grid w-[min(92vw,340px)] grid-cols-4 gap-1 rounded-3xl border border-line bg-paper p-3 shadow-lift">
                  {tile(<Camera className="h-5 w-5 text-red" />, 'Camera', () => { setPhotoReplyTo(replyTo); setModal('photo') })}
                  {tile(<ImagePlus className="h-5 w-5" />, 'Photos', () => { setPhotoReplyTo(replyTo); setModal('upload') })}
                  {tile(<SquareStack className="h-5 w-5" />, 'Polaroid', () => setModal('polaroid'))}
                  {tile(<Mail className="h-5 w-5" />, 'Letter', () => setModal('letter'))}
                  {tile(<Clock className="h-5 w-5" />, 'Capsule', () => setModal('capsule'), 'opens later')}
                  {tile(<Mic className="h-5 w-5" />, 'Voice', () => setVoiceMode(true))}
                  {isGroup && tile(<Users className="h-5 w-5" />, 'Group strip', () => setModal('strip'))}
                  {tile(<Film className="h-5 w-5" />, 'Booth', () => { draftChatTarget.set({ conversationId: id, name: title }); navigate('/booth?for=chat') }, 'make a strip')}
                </div>
              </Popover>
            </div>
            <textarea ref={input} value={text} rows={1} maxLength={4000}
              onChange={(e) => { setText(e.target.value); if (e.target.value) sendTyping() }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } if (e.key === 'Escape' && (editing || replyTo)) { setEditing(null); setReplyTo(null) } }}
              placeholder={editing ? 'Edit your message' : `Write to ${recipientsLabel}…`} aria-label="Message"
              className="field max-h-40 min-h-11 flex-1 resize-none !rounded-3xl !py-2.5 [field-sizing:content]" />
            {text.trim() ? (
              <Button type="submit" variant="primary" size="icon" aria-label={editing ? 'Save edit' : 'Send'} className="!h-11 !w-11 shrink-0"><Send className="h-4 w-4" /></Button>
            ) : (
              <Button type="button" variant="ink" size="icon" aria-label="Record a voice note" className="!h-11 !w-11 shrink-0" onClick={() => { setVoiceMode(true); recorder.start() }}><Mic className="h-4 w-4" /></Button>
            )}
          </form>
        )}
      </div>
      )}

      {/* modals */}
      <PolaroidComposer open={modal === 'polaroid'} onClose={() => setModal(null)} conversationId={id} replyTo={replyTo?.id} myName={myName} onSent={afterCreativeSend} />
      <PhotoComposer open={modal === 'photo' || modal === 'upload'} startWith={modal === 'upload' ? 'upload' : 'camera'} onClose={() => { setModal(null); setPhotoReplyTo(null) }} conversationId={id}
        replyTo={photoReplyTo?.id} replyLabel={photoReplyTo ? previewText(photoReplyTo.kind, photoReplyTo.body) || 'a message' : null} onSent={afterCreativeSend} />
      <LetterComposer open={modal === 'letter'} onClose={() => setModal(null)} conversationId={id} toName={recipientsLabel} myName={myName} onSent={afterCreativeSend} />
      <CapsuleComposer open={modal === 'capsule'} onClose={() => setModal(null)} conversationId={id} onSent={afterCreativeSend} />
      <StripComposer open={modal === 'strip'} onClose={() => setModal(null)} conversationId={id} onSent={afterCreativeSend} />
      {conv && isGroup && <GroupSettingsModal open={modal === 'settings'} onClose={() => setModal(null)} conv={conv} members={members} me={me} muted={!!summary?.muted} onChanged={() => { loadMembers().catch(() => {}); refreshInbox() }} />}
      <Modal open={modal === 'saved'} onClose={() => setModal(null)} title="Favourite messages">
        <p className="-mt-2 mb-3 text-sm text-ink-3">Only you can see what you’ve saved.</p>
        {savedList === null ? <Spinner /> : savedList.length === 0 ? <p className="py-6 text-center font-hand text-xl text-ink-3">Nothing saved yet. Use “Save to favourites” on any message.</p> : (
          <ul className="space-y-2">
            {savedList.map((m) => (
              <li key={m.id}>
                <button type="button" className="w-full rounded-xl bg-paper-2 px-3 py-2 text-left hover:bg-butter/30" onClick={() => { setModal(null); jumpTo(m.id) }}>
                  <span className="label-mono block">{names.get(m.sender_id) ?? 'Someone'} · {new Date(m.created_at).toLocaleDateString()}</span>
                  <span className="line-clamp-2 text-sm">{previewText(m.kind, m.body)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
      <Modal open={!!viewer} onClose={() => setViewer(null)} title={viewer?.alt} wide>
        {viewer && <MediaImage path={viewer.path} alt={viewer.alt} className="max-h-[75vh] w-full rounded-lg [&_img]:object-contain" />}
      </Modal>
      <Modal open={!!stripFill} onClose={() => setStripFill(null)} title={`Fill frame ${(stripFill?.slot ?? 0) + 1}`}>
        {stripFill && <PhotoSource onPhoto={async (s) => {
          try { await addStripPhoto(id, stripFill.m.id, stripFill.slot, s.blob); setStripFill(null); refetch([stripFill.m.id]) } catch (e) { toast('error', errorMessage(e)) }
        }} />}
      </Modal>
      <LetterOpening open={!!letterOpen} onClose={() => setLetterOpen(null)} letter={letterOpen ? byId.get(letterOpen.id)?.letter ?? letterOpen.letter : null}
        to={recipientsLabel} from={letterOpen ? names.get(letterOpen.sender_id) ?? 'Someone' : ''} />
      <ConfirmModal open={!!toDelete} onClose={() => setToDelete(null)} loading={deleting} title="Delete for everyone?" confirmLabel="Delete"
        body="It disappears from this chat for everyone, along with its photos, voice notes and reactions."
        onConfirm={async () => {
          if (!toDelete) return
          setDeleting(true)
          try { await deleteMessage(toDelete.id); await refetch([toDelete.id]); setToDelete(null) } catch (e) { toast('error', errorMessage(e)) } finally { setDeleting(false) }
        }} />
      <ConfirmModal open={confirmBlock} onClose={() => setConfirmBlock(false)} title={`Block ${title}?`} confirmLabel="Block"
        body="Neither of you can send messages here while the block is on, and they can’t find you, see your profile or send you requests. They aren’t told. You can unblock them any time."
        onConfirm={async () => {
          try { await blockUser(otherId!); setConfirmBlock(false); setBlockState('blocked'); refreshFriends(); toast('success', `${title} is blocked`) } catch (e) { toast('error', errorMessage(e)) }
        }} />
      <ConfirmModal open={confirmClear} onClose={() => setConfirmClear(false)} title="Clear history for you?" confirmLabel="Clear"
        body="Everything so far disappears for you only. The other person keeps their copy."
        onConfirm={async () => { try { await clearHistory(id); setConfirmClear(false); setMessages([]); refreshInbox() } catch (e) { toast('error', errorMessage(e)) } }} />
    </div>
  )
}
