/* The Message Booth: conversation list + open conversation, and group invite links. */
import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import clsx from 'clsx'
import { Mail, PenSquare, Search, Users, X, Flame, BellOff, Mic, SquareStack, Clock, ImageIcon } from 'lucide-react'
import { Avatar, Button, EmptyState, Spinner, useToast } from '../components/ui'
import { avatarUrl } from '../lib/api'
import { useAuth } from '../lib/auth'
import { errorMessage } from '../lib/supabase'
import { useMessaging } from '../lib/messaging'
import {
  conversationName, isOnline, joinGroup, previewGroupInvite, previewText, searchMessages,
  type ConversationSummary, type MessageKind,
} from '../lib/messages'
import { ConversationView } from '../components/messages/Conversation'
import { NewChatModal } from '../components/messages/people'
import { MediaImage } from '../components/messages/parts'

function shortTime(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (now.getTime() - d.getTime() < 6 * 86400_000) return d.toLocaleDateString(undefined, { weekday: 'short' })
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

const KIND_ICON: Partial<Record<MessageKind, typeof Mail>> = { letter: Mail, voice: Mic, polaroid: SquareStack, capsule: Clock, photo: ImageIcon }

function ConversationRow({ c, me, active }: { c: ConversationSummary; me: string; active: boolean }) {
  const name = conversationName(c)
  const Icon = c.last_kind ? KIND_ICON[c.last_kind] : undefined
  const unread = c.unread_count > 0 && !active
  const preview = c.my_status === 'invited' ? `${c.invited_by_name ?? 'Someone'} invited you`
    : c.last_id ? `${c.last_sender === me && c.last_kind !== 'system' ? 'You: ' : ''}${previewText(c.last_kind, c.last_body, c.last_deleted)}`
      : 'No messages yet'
  return (
    <NavLink to={`/messages/${c.id}`} data-testid="conversation-row" data-unread={c.unread_count}
      className={clsx('flex items-center gap-3 rounded-2xl px-3 py-2.5 transition', active ? 'bg-ink text-paper' : 'hover:bg-paper-2')}>
      <span className="relative shrink-0">
        {c.kind === 'group' ? (
          c.avatar_path ? <MediaImage path={c.avatar_path} alt="" className="h-12 w-12 rounded-full" /> : <span className="grid h-12 w-12 place-items-center rounded-full bg-butter font-display text-xl text-ink">{name.slice(0, 1)}</span>
        ) : <Avatar url={avatarUrl(c.other_avatar)} name={name} size={48} />}
        {c.kind === 'direct' && isOnline(c.other_last_seen) && <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-paper bg-sage" aria-label="Online" />}
        {c.kind === 'group' && <span className={clsx('absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full border-2', active ? 'border-ink bg-paper text-ink' : 'border-paper bg-ink text-paper')}><Users className="h-3 w-3" /></span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={clsx('truncate', unread ? 'font-semibold' : 'font-medium')}>{name}</span>
          {c.streak_enabled && c.streak_count > 0 && <span className={clsx('inline-flex items-center font-mono text-[11px]', active ? 'text-paper/70' : 'text-ink-3')}><Flame className="h-3 w-3" />{c.streak_count}</span>}
          {c.muted && <BellOff className={clsx('h-3 w-3', active ? 'text-paper/60' : 'text-ink-3')} aria-label="Muted" />}
          <span className={clsx('ml-auto shrink-0 text-xs', active ? 'text-paper/60' : unread ? 'font-semibold text-red' : 'text-ink-3')}>{shortTime(c.last_at ?? c.created_at)}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className={clsx('flex min-w-0 items-center gap-1 truncate text-sm', active ? 'text-paper/70' : unread ? 'text-ink' : 'text-ink-3', c.my_status === 'invited' && 'italic')}>
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}<span className="truncate">{preview}</span>
          </span>
          {(unread || c.my_status === 'invited') && (
            <span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-red px-1.5 font-mono text-[11px] font-bold text-white" data-testid="unread-badge">
              {c.my_status === 'invited' ? 'new' : c.unread_count >= 100 ? '99+' : c.unread_count}
            </span>
          )}
        </span>
      </span>
    </NavLink>
  )
}

function Inbox({ activeId }: { activeId?: string }) {
  const { user } = useAuth()
  const { conversations } = useMessaging()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchMessages>> | null>(null)
  const [newChat, setNewChat] = useState<null | 'person' | 'group'>(null)
  const navigate = useNavigate()
  const query = q.trim().toLowerCase()

  useEffect(() => {
    if (query.length < 2) { setResults(null); return }
    const t = setTimeout(() => searchMessages(query).then(setResults).catch(() => setResults([])), 250)
    return () => clearTimeout(t)
  }, [query])

  const list = useMemo(() => {
    const all = conversations ?? []
    const filtered = query ? all.filter((c) => conversationName(c).toLowerCase().includes(query) || (c.other_username ?? '').includes(query)) : all
    return [...filtered.filter((c) => c.my_status === 'invited'), ...filtered.filter((c) => c.my_status !== 'invited')]
  }, [conversations, query])
  const names = useMemo(() => new Map((conversations ?? []).map((c) => [c.id, conversationName(c)])), [conversations])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-3 pb-2 pt-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <div>
            <p className="label-mono">The</p>
            <h1 className="-mt-1 font-display text-3xl font-semibold leading-none">Message Booth</h1>
          </div>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" aria-label="New group" title="New group" onClick={() => setNewChat('group')}><Users className="h-4 w-4" /></Button>
            <Button variant="ink" size="icon" aria-label="New conversation" title="New conversation" onClick={() => setNewChat('person')}><PenSquare className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input className="field !rounded-full !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats and messages" aria-label="Search chats and messages" />
          {q && <button type="button" onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-3" aria-label="Clear search"><X className="h-4 w-4" /></button>}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 scroll-thin">
        {conversations === null ? <Spinner /> : list.length === 0 && !results?.length ? (
          query ? <p className="px-4 py-10 text-center text-sm text-ink-3">Nothing matches “{q}”.</p> : (
            <div className="px-2 pt-6">
              <EmptyState icon={<Mail className="h-6 w-6" />} title="Your booth is quiet"
                body="Start a conversation with someone’s exact username, or make a group for your people."
                action={<Button variant="primary" onClick={() => setNewChat('person')}><PenSquare className="h-4 w-4" /> New conversation</Button>} />
            </div>
          )
        ) : (
          <ul className="space-y-0.5">{list.map((c) => <li key={c.id}><ConversationRow c={c} me={user!.id} active={c.id === activeId} /></li>)}</ul>
        )}
        {results && results.length > 0 && (
          <div className="mt-4">
            <p className="label-mono px-3 pb-1">Messages</p>
            <ul>
              {results.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => navigate(`/messages/${r.conversation_id}?m=${r.id}`)} className="w-full rounded-xl px-3 py-2 text-left hover:bg-paper-2">
                    <span className="flex justify-between text-xs text-ink-3"><span className="truncate font-medium">{names.get(r.conversation_id) ?? 'Chat'}</span><span>{shortTime(r.created_at)}</span></span>
                    <span className="line-clamp-2 text-sm">{r.body}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <NewChatModal open={!!newChat} startMode={newChat ?? 'person'} onClose={() => setNewChat(null)} />
    </div>
  )
}

export function MessagesPage() {
  const { id } = useParams()
  const { conversations } = useMessaging()
  const summary = conversations?.find((c) => c.id === id)
  return (
    <div className="flex h-full min-h-0 overflow-hidden border-line bg-card/60 sm:rounded-3xl sm:border sm:shadow-print">
      <aside className={clsx('h-full min-h-0 w-full shrink-0 border-line md:w-[340px] md:border-r', id ? 'hidden md:block' : 'block')} aria-label="Conversations">
        <Inbox activeId={id} />
      </aside>
      <section className={clsx('relative h-full min-h-0 flex-1', id ? 'block' : 'hidden md:block')}>
        {id ? (
          <ConversationView key={id} id={id} summary={summary} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-10 text-center">
            <div className="relative mb-6 h-36 w-56">
              <div className="absolute left-2 top-4 h-28 w-24 rotate-[-8deg] bg-card p-1.5 pb-6 shadow-lift"><div className="h-full w-full bg-sky/50" /></div>
              <div className="absolute right-4 top-0 h-28 w-24 rotate-[6deg] bg-card p-1.5 pb-6 shadow-lift"><div className="h-full w-full bg-blush" /></div>
              <div className="absolute bottom-0 left-1/2 h-20 w-32 -translate-x-1/2 rotate-[-2deg] rounded bg-[#d2b48a] shadow-lift" />
            </div>
            <h2 className="font-display text-2xl font-semibold">Pick a conversation</h2>
            <p className="mt-2 max-w-sm text-ink-3">Send Polaroids, sealed letters, voice notes and time capsules. Every photo you share collects on your memory wall.</p>
          </div>
        )}
      </section>
    </div>
  )
}

export function JoinGroupPage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { refresh } = useMessaging()
  const [info, setInfo] = useState<Awaited<ReturnType<typeof previewGroupInvite>> | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  useEffect(() => { previewGroupInvite(code).then(setInfo).catch(() => setInfo(null)) }, [code])
  if (info === undefined) return <Spinner label="Checking invitation" />
  if (!info) return <EmptyState icon={<Mail className="h-6 w-6" />} title="This invitation doesn’t work" body="The link may have been reset by the group’s admins. Ask them for a new one." action={<Link className="underline" to="/messages">Go to your messages</Link>} />
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <div className="mx-auto mb-6 w-60"><div className="rotate-[-3deg] rounded bg-[#d2b48a] p-6 shadow-lift"><p className="font-hand text-2xl text-[#3b2a16]">You’re invited to</p><p className="font-display text-2xl font-semibold text-[#3b2a16]">{info.title}</p></div></div>
      <p className="text-ink-3">{info.member_count} member{info.member_count === 1 ? '' : 's'}. You’ll see messages from the moment you join.</p>
      <div className="mt-6 flex justify-center gap-2">
        <Button variant="ghost" onClick={() => navigate('/messages')}>Not now</Button>
        <Button variant="primary" loading={busy} onClick={async () => {
          setBusy(true)
          try { const id = await joinGroup(code); await refresh(); navigate(`/messages/${id}`, { replace: true }) } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
        }}>{info.already_member ? 'Open group' : 'Join group'}</Button>
      </div>
    </div>
  )
}
