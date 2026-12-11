/* Shared pieces of SNAPROOM Friends: polaroid profile cards, the contextual friend button,
   and the small dialogs that connect friends to chats, shared booths and creations. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Check, Clock, Film, Send, Search, UserCheck, UserPlus, Users, X } from 'lucide-react'
import { Avatar, Button, ConfirmModal, Modal, Spinner, useToast } from '../ui'
import { avatarUrl, listMyRooms, listProjects } from '../../lib/api'
import { errorMessage, supabase } from '../../lib/supabase'
import { resolvePaths } from '../../lib/images'
import { draftChatTarget } from '../../lib/draft'
import { sendPhotos, startDirect } from '../../lib/messages'
import { useMessaging } from '../../lib/messaging'
import {
  cancelFriendRequest, inviteFriendsToRoom, isOnline, myFriends, nameOf, respondFriendRequest, sendFriendRequest, unblockUser,
  type Friend, type FriendState, type PersonBase,
} from '../../lib/friends'
import type { PhotoProject } from '../../lib/types'

/** Re-run `fn` whenever friendships change (here or on another device) or a notification arrives. */
export function useFriendEvents(fn: () => void) {
  const { subscribe } = useMessaging()
  const ref = useRef(fn)
  useEffect(() => { ref.current = fn })
  useEffect(() => subscribe((e) => { if (e.kind === 'friends' || e.kind === 'notification') ref.current() }), [subscribe])
}

// a few fixed tilts so a grid of cards looks pinned by hand, not random on every render
const TILTS = [-2.2, 1.4, -0.8, 2, -1.6, 0.9]
const TAPES = ['bg-butter/80', 'bg-blush/80', 'bg-sky/80', 'bg-sage/70']
export const tiltFor = (i: number) => TILTS[i % TILTS.length]

export function Tape({ className, i = 0 }: { className?: string; i?: number }) {
  return <span aria-hidden className={clsx('absolute h-5 w-16 shadow-[0_1px_1px_rgb(0_0_0/0.08)]', TAPES[i % TAPES.length], className)} />
}

/** A square "photo" of the person: their picture, or initials on coloured paper. */
export function Portrait({ person, className }: { person: Pick<PersonBase, 'avatar_path' | 'display_name' | 'username'>; className?: string }) {
  const url = avatarUrl(person.avatar_path)
  const name = nameOf(person)
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 4
  return (
    <div className={clsx('relative aspect-square w-full overflow-hidden rounded-[3px]', !url && ['bg-butter', 'bg-blush', 'bg-sky', 'bg-sage'][hue], className)}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
        : <span className="absolute inset-0 grid place-items-center font-display text-5xl font-semibold text-ink/70">{name.split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase()}</span>}
      <span aria-hidden className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06)]" />
    </div>
  )
}

export function OnlineDot({ lastSeen, className }: { lastSeen: string | null | undefined; className?: string }) {
  if (!isOnline(lastSeen)) return null
  return <span className={clsx('inline-block h-2.5 w-2.5 rounded-full bg-sage ring-2 ring-card', className)} aria-label="Online" title="Online now" />
}

/** A person as a polaroid pinned in an album. */
export function PersonPolaroid({ person, i = 0, href, caption, badge, children, className }: {
  person: PersonBase & { last_seen?: string | null }
  i?: number
  href?: string
  caption?: ReactNode
  badge?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const name = nameOf(person)
  const photo = (
    <>
      <Portrait person={person} />
      {badge && <span className="absolute right-4 top-4">{badge}</span>}
    </>
  )
  return (
    <motion.article layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }}
      whileHover={{ rotate: 0, y: -3 }} style={{ rotate: tiltFor(i) }}
      className={clsx('relative flex flex-col rounded-[4px] bg-card p-3 pb-4 shadow-print transition-shadow hover:shadow-lift', className)}
      data-testid="person-card" aria-label={name}>
      <Tape i={i} className="-top-2 left-1/2 -translate-x-1/2 rotate-[-3deg]" />
      {href ? <Link to={href} className="relative block" aria-label={`Open ${name}’s profile`}>{photo}</Link> : <div className="relative">{photo}</div>}
      <div className="mt-3 min-w-0 px-0.5">
        <div className="flex items-center gap-1.5">
          {href ? <Link to={href} className="truncate font-hand text-[26px] leading-none text-ink hover:underline">{name}</Link>
            : <span className="truncate font-hand text-[26px] leading-none text-ink">{name}</span>}
          <OnlineDot lastSeen={person.last_seen} />
        </div>
        {person.username && <p className="mt-1 truncate font-mono text-[11px] text-ink-3">@{person.username}</p>}
        {caption && <div className="mt-1.5 text-[13px] text-ink-2">{caption}</div>}
      </div>
      {children && <div className="mt-3 flex flex-wrap items-center gap-1.5 px-0.5">{children}</div>}
    </motion.article>
  )
}

export function mutualText(n: number) {
  return n > 0 ? `${n} mutual friend${n === 1 ? '' : 's'}` : null
}

async function friendshipWith(userId: string): Promise<string | null> {
  // Row Level Security only returns friendships you are part of, so this finds the pair's row
  const { data } = await supabase.from('friendships').select('id').or(`requester_id.eq.${userId},receiver_id.eq.${userId}`).limit(1)
  return (data?.[0]?.id as string | undefined) ?? null
}

/**
 * The one button that always says where you stand with someone:
 * Add friend → Request sent → (they) Accept / Decline → Friends. Blocked people get Unblock.
 */
export function FriendButton({ userId, name, state, friendshipId, onChange, size = 'sm', className }: {
  userId: string
  name: string
  state: FriendState
  friendshipId?: string | null
  onChange: (next: FriendState) => void
  size?: 'sm' | 'md'
  className?: string
}) {
  const toast = useToast()
  const { refreshFriends } = useMessaging()
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const run = async (key: string, fn: () => Promise<FriendState>, ok?: string) => {
    setBusy(key)
    try { const next = await fn(); onChange(next); if (ok) toast('success', ok); refreshFriends() }
    catch (e) { toast('error', errorMessage(e)) }
    finally { setBusy(null) }
  }
  const idFor = async () => friendshipId ?? (await friendshipWith(userId)) ?? (() => { throw new Error('This request is no longer pending') })()

  switch (state) {
    case 'none':
      return (
        <Button size={size} variant="primary" className={className} loading={busy === 'add'} data-testid="friend-action"
          onClick={() => run('add', async () => { await sendFriendRequest(userId); return 'request_sent' }, `Friend request sent to ${name}`)}>
          <UserPlus className="h-4 w-4" /> Add friend
        </Button>
      )
    case 'request_sent':
      return (
        <>
          <Button size={size} variant="outline" className={clsx('group', className)} loading={busy === 'cancel'} onClick={() => setConfirmCancel(true)}
            data-testid="friend-action" title="Cancel request" aria-label={`Request sent to ${name}. Cancel request`}>
            <Clock className="h-4 w-4 group-hover:hidden" /><X className="hidden h-4 w-4 group-hover:block" />
            <span className="group-hover:hidden">Request sent</span><span className="hidden group-hover:inline">Cancel request</span>
          </Button>
          <ConfirmModal open={confirmCancel} onClose={() => setConfirmCancel(false)} title={`Cancel your request to ${name}?`} confirmLabel="Cancel request"
            body="They won’t be told. You can send a new request later." loading={busy === 'cancel'}
            onConfirm={() => { setConfirmCancel(false); run('cancel', async () => { await cancelFriendRequest(await idFor()); return 'none' }, 'Request cancelled') }} />
        </>
      )
    case 'request_received':
      return (
        <span className={clsx('inline-flex gap-1.5', className)}>
          <Button size={size} variant="primary" loading={busy === 'accept'} data-testid="friend-action"
            onClick={() => run('accept', async () => { await respondFriendRequest(await idFor(), true); return 'friends' }, `You and ${name} are now friends`)}>
            <UserCheck className="h-4 w-4" /> Accept request
          </Button>
          <Button size={size} variant="ghost" loading={busy === 'decline'} aria-label={`Decline ${name}’s request`}
            onClick={() => run('decline', async () => { await respondFriendRequest(await idFor(), false); return 'none' })}>
            Decline
          </Button>
        </span>
      )
    case 'friends':
      return (
        <span className={clsx('inline-flex h-9 items-center gap-1.5 rounded-full bg-sage/25 px-3.5 text-sm font-medium text-ink', className)} data-testid="friend-action">
          <Check className="h-4 w-4" /> Friends
        </span>
      )
    case 'blocked':
      return (
        <Button size={size} variant="outline" className={className} loading={busy === 'unblock'} data-testid="friend-action"
          onClick={() => run('unblock', async () => { await unblockUser(userId); return 'none' }, `${name} is unblocked`)}>
          Unblock
        </Button>
      )
    default:
      return null
  }
}

/** Open (or start) the one-to-one chat with someone. Returns the conversation id. */
export async function openChatWith(userId: string): Promise<string> {
  return startDirect(userId)
}

/** Head to the photo booth to make a strip that goes straight to this friend's chat. */
export async function makeStripFor(person: { id: string; name: string }, navigate: (to: string) => void) {
  const conversationId = await startDirect(person.id)
  draftChatTarget.set({ conversationId, name: person.name })
  navigate('/booth?for=chat')
}

function FriendPicker({ friends, picked, onToggle, multi, exclude = [] }: {
  friends: Friend[] | null; picked: Set<string>; onToggle: (f: Friend) => void; multi?: boolean; exclude?: string[]
}) {
  const [q, setQ] = useState('')
  const list = useMemo(() => (friends ?? []).filter((f) => !exclude.includes(f.id))
    .filter((f) => !q.trim() || `${nameOf(f)} ${f.username ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [friends, q, exclude])
  if (friends === null) return <Spinner label="Loading friends" />
  if (!friends.length) return <p className="rounded-2xl bg-paper-2 p-4 text-sm text-ink-2">You haven’t added any friends yet. <Link to="/friends/find" className="underline">Find friends</Link></p>
  return (
    <div>
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
        <input className="field !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search friends" aria-label="Search friends" />
      </label>
      <div className="mt-2 max-h-72 overflow-y-auto scroll-thin">
        {list.map((f) => {
          const on = picked.has(f.id)
          return (
            <button key={f.id} type="button" onClick={() => onToggle(f)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-paper-2" aria-pressed={on}>
              <Avatar url={avatarUrl(f.avatar_path)} name={nameOf(f)} size={36} />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{nameOf(f)}</span><span className="block truncate text-xs text-ink-3">@{f.username}</span></span>
              {multi ? <span className={clsx('grid h-6 w-6 place-items-center rounded-full border', on ? 'border-ink bg-ink text-paper' : 'border-line')}>{on && <Check className="h-3.5 w-3.5" />}</span>
                : <Send className="h-4 w-4 text-ink-3" />}
            </button>
          )
        })}
        {!list.length && <p className="p-3 text-sm text-ink-3">No friend matches “{q}”.</p>}
      </div>
    </div>
  )
}

/** Invite friends into a shared booth. They join only if they accept. */
export function InviteFriendsToRoomModal({ open, onClose, roomId, roomName, memberIds = [] }: {
  open: boolean; onClose: () => void; roomId: string; roomName: string; memberIds?: string[]
}) {
  const toast = useToast()
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setPicked(new Set()); myFriends().then(setFriends).catch(() => setFriends([])) } }, [open])
  return (
    <Modal open={open} onClose={onClose} title={`Invite friends to “${roomName}”`}>
      <FriendPicker friends={friends} picked={picked} multi exclude={memberIds}
        onToggle={(f) => setPicked((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else if (n.size < 20) n.add(f.id); return n })} />
      <p className="mt-3 text-xs text-ink-3">They get an invitation and join only if they accept. People already in the booth aren’t listed.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!picked.size} loading={busy} onClick={async () => {
          setBusy(true)
          try {
            const n = await inviteFriendsToRoom(roomId, [...picked])
            toast('success', n ? `Invitation${n > 1 ? 's' : ''} sent` : 'Everyone you picked is already here')
            onClose()
          } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
        }}><Users className="h-4 w-4" /> Invite {picked.size || ''}</Button>
      </div>
    </Modal>
  )
}

/** Pick one of your shared booths to invite a friend into. */
export function PickRoomForFriendModal({ open, onClose, friend }: { open: boolean; onClose: () => void; friend: { id: string; name: string } }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [rooms, setRooms] = useState<Awaited<ReturnType<typeof listMyRooms>> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => { if (open) listMyRooms().then(setRooms).catch(() => setRooms([])) }, [open])
  return (
    <Modal open={open} onClose={onClose} title={`Invite ${friend.name} to a shared booth`}>
      {rooms === null ? <Spinner label="Loading your booths" /> : rooms.length === 0 ? (
        <div className="rounded-2xl bg-paper-2 p-4 text-sm text-ink-2">
          You aren’t in any shared booth yet.
          <div className="mt-3"><Button size="sm" variant="ink" onClick={() => { onClose(); navigate('/rooms') }}>Start a shared booth</Button></div>
        </div>
      ) : (
        <div className="space-y-1.5">
          {rooms.map((r) => (
            <button key={r.id} type="button" disabled={!!busy || r.is_locked} onClick={async () => {
              setBusy(r.id)
              try {
                const n = await inviteFriendsToRoom(r.id, [friend.id])
                toast('success', n ? `${friend.name} is invited to “${r.name}”` : `${friend.name} is already in “${r.name}”`)
                onClose()
              } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(null) }
            }} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-left hover:border-ink disabled:opacity-50">
              <Users className="h-5 w-5 text-ink-3" />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.name}</span>
                <span className="block text-xs text-ink-3">{r.member_count} member{r.member_count === 1 ? '' : 's'}{r.is_locked ? ' · locked' : ''}</span></span>
              {busy === r.id ? <Spinner className="!py-0" /> : <Send className="h-4 w-4 text-ink-3" />}
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}

type ProjectItem = Pick<PhotoProject, 'id' | 'title' | 'export_path' | 'thumb_path'>

/** Send a saved creation to a friend's chat as a photo. */
export async function sendCreationTo(friendId: string, project: ProjectItem) {
  if (!project.export_path) throw new Error('Open this creation and save it first')
  const { data, error } = await supabase.storage.from('exports').download(project.export_path)
  if (error || !data) throw error ?? new Error('Could not read this creation')
  const conversationId = await startDirect(friendId)
  await sendPhotos(conversationId, [data], { caption: project.title?.slice(0, 200), look: 'booth' })
  return conversationId
}

/** From a creation: pick the friend to send it to. */
export function SendToFriendModal({ open, onClose, project }: { open: boolean; onClose: () => void; project: ProjectItem | null }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) myFriends().then(setFriends).catch(() => setFriends([])) }, [open])
  return (
    <Modal open={open} onClose={onClose} title={project ? `Send “${project.title}” to a friend` : 'Send to a friend'}>
      {busy ? <Spinner label="Sending" /> : (
        <FriendPicker friends={friends} picked={new Set()} onToggle={async (f) => {
          if (!project) return
          setBusy(true)
          try {
            const conv = await sendCreationTo(f.id, project)
            toast('success', `Sent to ${nameOf(f)}`)
            onClose(); navigate(`/messages/${conv}`)
          } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
        }} />
      )}
      <p className="mt-3 text-xs text-ink-3">It arrives in your one-to-one chat as a photo. Only the two of you can see it.</p>
    </Modal>
  )
}

/** From a friend: pick one of your creations to send them. */
export function SendCreationModal({ open, onClose, friend }: { open: boolean; onClose: () => void; friend: { id: string; name: string } }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [items, setItems] = useState<ProjectItem[] | null>(null)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    listProjects({ pageSize: 24 }).then(async (r) => {
      const saved = r.items.filter((p) => p.export_path)
      setItems(saved)
      const paths = saved.map((p) => p.thumb_path ?? p.export_path).filter((p): p is string => !!p)
      setThumbs(await resolvePaths('exports', paths).catch(() => ({})))
    }).catch(() => setItems([]))
  }, [open])
  return (
    <Modal open={open} onClose={onClose} title={`Send a creation to ${friend.name}`} wide>
      {items === null ? <Spinner label="Loading your creations" /> : items.length === 0 ? (
        <div className="rounded-2xl bg-paper-2 p-4 text-sm text-ink-2">
          Nothing saved yet. Make a strip for {friend.name} in the photo booth instead.
          <div className="mt-3"><Button size="sm" variant="ink" onClick={async () => { try { onClose(); await makeStripFor(friend, navigate) } catch (e) { toast('error', errorMessage(e)) } }}><Film className="h-4 w-4" /> Make a strip</Button></div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {items.map((p) => {
            const src = thumbs[p.thumb_path ?? p.export_path ?? '']
            return (
              <button key={p.id} type="button" disabled={!!busy} onClick={async () => {
                setBusy(p.id)
                try { const conv = await sendCreationTo(friend.id, p); toast('success', `Sent to ${friend.name}`); onClose(); navigate(`/messages/${conv}`) }
                catch (e) { toast('error', errorMessage(e)) } finally { setBusy(null) }
              }} className="group rounded-[4px] bg-card p-1.5 pb-2 text-left shadow-print transition hover:-translate-y-0.5 disabled:opacity-50" aria-label={`Send ${p.title}`}>
                <span className="block aspect-[3/4] overflow-hidden rounded-[2px] bg-paper-2">
                  {src && <img src={src} alt="" className="h-full w-full object-cover" />}
                </span>
                <span className="mt-1 block truncate font-hand text-lg leading-tight">{busy === p.id ? 'Sending…' : p.title}</span>
              </button>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
