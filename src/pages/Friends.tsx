/* SNAPROOM Friends: the friendship album (/friends), profile pages (/u/:handle)
   and personal invitation links (/invite/:token). */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity, Ban, CalendarDays, Copy, Download, Film, Heart, Images, Link2, Mail, MessageCircle, MoreHorizontal, Pencil, Plus,
  QrCode, Search, Send, Share2, Sparkles, Star, UserMinus, UserPlus, Users, LayoutTemplate,
} from 'lucide-react'
import { Avatar, Button, ButtonLink, ConfirmModal, EmptyState, PageHeader, Segmented, Spinner, Toggle, timeAgo, useToast } from '../components/ui'
import { Popover } from '../components/messages/parts'
import { QrImage, qrDataUrl } from '../components/ShareDialog'
import {
  FriendButton, OnlineDot, PersonPolaroid, PickRoomForFriendModal, Portrait, SendCreationModal, Tape,
  makeStripFor, mutualText, tiltFor, useFriendEvents,
} from '../components/friends'
import {
  ACTIVITY_TEXT, blockUser, cancelFriendRequest, createInvite, formatSnapId, friendActivity, friendRequests, friendSuggestions, getPrivacy,
  getProfile, inviteUrl, isActiveInvite, isOnline, listInvites, myFriends, nameOf, previewInvite, profileCreations, profilePath, removeFriend,
  requestViaInvite, respondFriendRequest, revokeInvite, savePrivacy, searchPeople, setPinned,
  type ActivityItem, type Creation, type Friend, type FriendRequest, type FriendState, type InviteLink, type InvitePreview, type PersonResult,
  type ProfileView, type Suggestion,
} from '../lib/friends'
import { avatarUrl } from '../lib/api'
import { resolvePath, resolvePaths, downloadBlob } from '../lib/images'
import { startDirect } from '../lib/messages'
import { useMessaging } from '../lib/messaging'
import { errorMessage, supabase } from '../lib/supabase'
import { useAuth, displayName } from '../lib/auth'

const monthYear = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : '')
function lastSeenText(iso: string | null | undefined) {
  if (!iso) return null
  return isOnline(iso) ? 'Online now' : `Last seen ${timeAgo(iso)}`
}
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

function MenuItem({ icon, children, onClick, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={clsx('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-paper-2', danger && 'text-red')}>
      {icon}{children}
    </button>
  )
}

/** Friend-only actions shared by friend cards and profiles. */
function useFriendActions(person: { id: string; name: string }, after: () => void) {
  const toast = useToast()
  const navigate = useNavigate()
  const { refreshFriends } = useMessaging()
  const [modal, setModal] = useState<null | 'room' | 'creation' | 'remove' | 'block'>(null)
  const [busy, setBusy] = useState(false)
  const message = async (directId?: string | null) => {
    if (directId) return navigate(`/messages/${directId}`)
    setBusy(true)
    try { navigate(`/messages/${await startDirect(person.id)}`) } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
  }
  const strip = async () => { try { await makeStripFor(person, navigate) } catch (e) { toast('error', errorMessage(e)) } }
  const confirmAndRun = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true)
    try { await fn(); toast('success', ok); setModal(null); refreshFriends(); after() } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
  }
  const modals = (
    <>
      <PickRoomForFriendModal open={modal === 'room'} onClose={() => setModal(null)} friend={person} />
      <SendCreationModal open={modal === 'creation'} onClose={() => setModal(null)} friend={person} />
      <ConfirmModal open={modal === 'remove'} onClose={() => setModal(null)} loading={busy} title={`Remove ${person.name} from your friends?`} confirmLabel="Remove friend"
        body="They won’t be notified. Your chats stay as they are, and you can send a new request any time."
        onConfirm={() => confirmAndRun(() => removeFriend(person.id), `${person.name} was removed from your friends`)} />
      <ConfirmModal open={modal === 'block'} onClose={() => setModal(null)} loading={busy} title={`Block ${person.name}?`} confirmLabel="Block"
        body="They won’t be able to find you, see your profile, send you requests or message you one-to-one. Any friendship or request between you ends. They aren’t told; you can unblock them in Settings."
        onConfirm={() => confirmAndRun(() => blockUser(person.id), `${person.name} is blocked`)} />
    </>
  )
  return { message, strip, setModal, modals, busy }
}

// ---------------------------------------------------------------------------
// /friends — the album
// ---------------------------------------------------------------------------
type Tab = 'friends' | 'requests' | 'find' | 'invite' | 'suggestions' | 'activity'
const TABS: { tab: Tab; label: string; icon: typeof Heart }[] = [
  { tab: 'friends', label: 'My friends', icon: Heart },
  { tab: 'requests', label: 'Requests', icon: Mail },
  { tab: 'find', label: 'Find friends', icon: Search },
  { tab: 'invite', label: 'Invite', icon: QrCode },
  { tab: 'suggestions', label: 'Suggestions', icon: Sparkles },
  { tab: 'activity', label: 'Activity', icon: Activity },
]

export function FriendsPage() {
  const { tab: raw } = useParams()
  const tab: Tab = (TABS.some((t) => t.tab === raw) ? raw : 'friends') as Tab
  const { profile } = useAuth()
  const { pendingRequests } = useMessaging()
  const toast = useToast()
  return (
    <div>
      <PageHeader eyebrow="Friends" title={<>Your friendship <span className="italic">album</span></>}
        actions={profile && (
          <div className="flex items-center gap-3 rounded-2xl bg-card px-3 py-2 shadow-print">
            <Avatar url={avatarUrl(profile.avatar_path)} name={displayName(profile)} size={36} />
            <div className="leading-tight">
              <span className="label-mono block">Your SNAPROOM ID</span>
              <button type="button" className="font-mono text-sm font-bold tracking-wider hover:underline" data-testid="my-snap-id"
                onClick={async () => { const ok = await copy(profile.snap_id); toast(ok ? 'success' : 'info', ok ? 'SNAPROOM ID copied' : profile.snap_id) }}
                aria-label={`Your SNAPROOM ID is ${formatSnapId(profile.snap_id)}. Copy it`}>{formatSnapId(profile.snap_id)}</button>
            </div>
            <ButtonLink to={profilePath(profile)} variant="outline" size="sm">My profile</ButtonLink>
          </div>
        )}>
        The people you make memories with. Friends can message you, trade strips and join your shared booths.
      </PageHeader>

      <nav className="-mx-4 mb-8 flex gap-1 overflow-x-auto px-4 pb-1 scroll-thin sm:mx-0 sm:px-0" aria-label="Friends sections">
        {TABS.map((t) => (
          <NavLink key={t.tab} to={t.tab === 'friends' ? '/friends' : `/friends/${t.tab}`} end
            className={() => clsx('inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition',
              tab === t.tab ? 'bg-ink text-paper' : 'bg-card text-ink-2 shadow-print hover:text-ink')}>
            <t.icon className="h-4 w-4" />{t.label}
            {t.tab === 'requests' && pendingRequests > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red px-1 font-mono text-[10px] font-bold text-white" aria-label={`${pendingRequests} waiting`}>{pendingRequests}</span>
            )}
          </NavLink>
        ))}
      </nav>

      {tab === 'friends' && <FriendsTab />}
      {tab === 'requests' && <RequestsTab />}
      {tab === 'find' && <FindTab />}
      {tab === 'invite' && <InviteTab />}
      {tab === 'suggestions' && <SuggestionsTab />}
      {tab === 'activity' && <ActivityTab />}
    </div>
  )
}

function FriendsTab() {
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [q, setQ] = useState('')
  const load = useCallback(() => myFriends().then(setFriends).catch(() => setFriends((f) => f ?? [])), [])
  useEffect(() => {
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, 60_000) // online dots
    return () => clearInterval(t)
  }, [load])
  useFriendEvents(load)
  const shown = useMemo(() => (friends ?? []).filter((f) => !q.trim() || `${nameOf(f)} ${f.username ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [friends, q])
  if (friends === null) return <Spinner label="Opening your album" />
  if (!friends.length) {
    return (
      <EmptyState icon={<Heart className="h-6 w-6" />} title="Your album is waiting for its first photo"
        body="Find people you know by their username or SNAPROOM ID, or send them your invitation link."
        action={<div className="flex flex-wrap justify-center gap-2"><ButtonLink to="/friends/find" variant="ink"><Search className="h-4 w-4" /> Find friends</ButtonLink><ButtonLink to="/friends/invite" variant="outline"><QrCode className="h-4 w-4" /> Invite friends</ButtonLink></div>} />
    )
  }
  const pinned = shown.filter((f) => f.pinned)
  const rest = shown.filter((f) => !f.pinned)
  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative block w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input className="field !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your friends" aria-label="Search your friends" />
        </label>
        <p className="font-hand text-xl text-ink-3">{friends.length} friend{friends.length === 1 ? '' : 's'} in your album</p>
      </div>
      {pinned.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-semibold"><Star className="h-5 w-5 fill-butter text-ink" /> Favourites</h2>
          <FriendGrid friends={pinned} onChanged={load} />
        </section>
      )}
      <section>
        {pinned.length > 0 && <h2 className="mb-4 font-display text-xl font-semibold">Everyone</h2>}
        {shown.length === 0 ? <p className="text-ink-3">No friend matches “{q}”.</p> : <FriendGrid friends={rest} onChanged={load} offset={pinned.length} />}
      </section>
    </div>
  )
}

function FriendGrid({ friends, onChanged, offset = 0 }: { friends: Friend[]; onChanged: () => void; offset?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
      <AnimatePresence>{friends.map((f, i) => <FriendCard key={f.id} f={f} i={i + offset} onChanged={onChanged} />)}</AnimatePresence>
    </div>
  )
}

function FriendCard({ f, i, onChanged }: { f: Friend; i: number; onChanged: () => void }) {
  const name = nameOf(f)
  const toast = useToast()
  const navigate = useNavigate()
  const [menu, setMenu] = useState(false)
  const actions = useFriendActions({ id: f.id, name }, onChanged)
  return (
    <PersonPolaroid person={f} i={i} href={profilePath(f)}
      caption={<>{lastSeenText(f.last_seen) && <span className="block text-sage">{lastSeenText(f.last_seen)}</span>}<span className="text-ink-3">Friends since {monthYear(f.friends_since)}</span></>}>
      <Button size="sm" variant="ink" className="flex-1" loading={actions.busy} onClick={() => actions.message(f.direct_id)} aria-label={`Message ${name}`}>
        <MessageCircle className="h-4 w-4" /> Message
      </Button>
      <button type="button" aria-pressed={f.pinned} aria-label={f.pinned ? `Unpin ${name}` : `Pin ${name} to favourites`} title={f.pinned ? 'Unpin' : 'Pin to favourites'}
        onClick={async () => { try { await setPinned(f.id, !f.pinned); onChanged() } catch (e) { toast('error', errorMessage(e)) } }}
        className="grid h-9 w-9 place-items-center rounded-full hover:bg-ink/5">
        <Star className={clsx('h-4 w-4', f.pinned ? 'fill-butter text-ink' : 'text-ink-3')} />
      </button>
      <div className="relative">
        <button type="button" onClick={() => setMenu((m) => !m)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-ink/5" aria-label={`More for ${name}`} aria-expanded={menu} aria-haspopup="menu">
          <MoreHorizontal className="h-4 w-4" />
        </button>
        <Popover open={menu} onClose={() => setMenu(false)} className="bottom-10 right-0 w-60">
          <div role="menu" className="rounded-2xl border border-line bg-card p-1.5 shadow-lift">
            <MenuItem icon={<Users className="h-4 w-4" />} onClick={() => navigate(profilePath(f))}>View profile</MenuItem>
            <MenuItem icon={<Film className="h-4 w-4" />} onClick={() => { setMenu(false); actions.strip() }}>Make a strip for {name.split(' ')[0]}</MenuItem>
            <MenuItem icon={<Send className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('creation') }}>Send a creation</MenuItem>
            <MenuItem icon={<Users className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('room') }}>Invite to a shared booth</MenuItem>
            <div className="my-1 border-t border-line" />
            <MenuItem icon={<UserMinus className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('remove') }} danger>Remove friend</MenuItem>
            <MenuItem icon={<Ban className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('block') }} danger>Block</MenuItem>
          </div>
        </Popover>
      </div>
      {actions.modals}
    </PersonPolaroid>
  )
}

// --- Requests ----------------------------------------------------------------
function RequestsTab() {
  const [list, setList] = useState<FriendRequest[] | null>(null)
  const load = useCallback(() => friendRequests().then(setList).catch(() => setList((l) => l ?? [])), [])
  useEffect(() => { load() }, [load])
  useFriendEvents(load)
  if (list === null) return <Spinner label="Checking the mailbox" />
  const received = list.filter((r) => r.direction === 'received')
  const sent = list.filter((r) => r.direction === 'sent')
  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <section aria-labelledby="received-h">
        <h2 id="received-h" className="mb-1 font-display text-2xl font-semibold">Received</h2>
        <p className="mb-4 text-sm text-ink-3">People who’d like to be your friend. Declining is quiet — they aren’t told.</p>
        {received.length === 0 ? <p className="rounded-3xl border border-dashed border-line px-6 py-10 text-center font-hand text-2xl text-ink-3">No requests waiting</p>
          : <div className="space-y-3"><AnimatePresence>{received.map((r, i) => <RequestRow key={r.id} r={r} i={i} onDone={load} />)}</AnimatePresence></div>}
      </section>
      <section aria-labelledby="sent-h">
        <h2 id="sent-h" className="mb-1 font-display text-2xl font-semibold">Sent</h2>
        <p className="mb-4 text-sm text-ink-3">Requests you’ve sent that haven’t been answered yet.</p>
        {sent.length === 0 ? <p className="rounded-3xl border border-dashed border-line px-6 py-10 text-center font-hand text-2xl text-ink-3">Nothing sent</p>
          : <div className="space-y-3"><AnimatePresence>{sent.map((r, i) => <RequestRow key={r.id} r={r} i={i} onDone={load} />)}</AnimatePresence></div>}
      </section>
    </div>
  )
}

function RequestRow({ r, i, onDone }: { r: FriendRequest; i: number; onDone: () => void }) {
  const toast = useToast()
  const { refreshFriends, refreshNotifications } = useMessaging()
  const [busy, setBusy] = useState<string | null>(null)
  const name = nameOf(r)
  const href = profilePath(r)
  const run = async (key: string, fn: () => Promise<void>, ok?: string) => {
    setBusy(key)
    try { await fn(); if (ok) toast('success', ok); refreshFriends(); refreshNotifications(); onDone() } catch (e) { toast('error', errorMessage(e)); onDone() } finally { setBusy(null) }
  }
  return (
    <motion.article layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40, rotate: 3 }}
      className="relative flex items-center gap-4 rounded-[6px] bg-card p-4 shadow-print" data-testid={`request-${r.direction}`} aria-label={`${r.direction === 'received' ? 'Request from' : 'Request to'} ${name}`}>
      <Tape i={i + 1} className="-left-3 top-3 w-12 -rotate-[38deg]" />
      <Link to={href} className="w-16 shrink-0 rotate-[-2deg] bg-card p-1 pb-3 shadow-print"><Portrait person={r} /></Link>
      <div className="min-w-0 flex-1">
        <Link to={href} className="block truncate font-hand text-2xl leading-none hover:underline">{name}</Link>
        <p className="mt-1 truncate font-mono text-[11px] text-ink-3">@{r.username}</p>
        <p className="mt-1 text-xs text-ink-3">
          {r.direction === 'sent' ? <>Pending · sent {timeAgo(r.created_at)}</> : <>{timeAgo(r.created_at)}{r.via_invite ? ' · via your invitation link' : ''}</>}
          {mutualText(r.mutual_count) ? ` · ${mutualText(r.mutual_count)}` : ''}
        </p>
      </div>
      {r.direction === 'received' ? (
        <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
          <Button size="sm" variant="primary" loading={busy === 'a'} onClick={() => run('a', () => respondFriendRequest(r.id, true), `You and ${name} are now friends`)} aria-label={`Accept ${name}’s request`}>Accept</Button>
          <Button size="sm" variant="ghost" loading={busy === 'd'} onClick={() => run('d', () => respondFriendRequest(r.id, false))} aria-label={`Decline ${name}’s request`}>Decline</Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" loading={busy === 'c'} onClick={() => run('c', () => cancelFriendRequest(r.id), 'Request cancelled')} aria-label={`Cancel your request to ${name}`}>Cancel</Button>
      )}
    </motion.article>
  )
}

// --- Find --------------------------------------------------------------------
function FindTab() {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<PersonResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const run = useCallback(async (text: string) => {
    const n = ++seq.current
    if (text.trim().length < 2) { setResults(null); return }
    setBusy(true)
    try { const r = await searchPeople(text); if (n === seq.current) setResults(r) } catch { if (n === seq.current) setResults([]) } finally { if (n === seq.current) setBusy(false) }
  }, [])
  useEffect(() => { const t = setTimeout(() => run(q), 300); return () => clearTimeout(t) }, [q, run])
  useFriendEvents(() => run(q))
  const setState = (id: string, state: FriendState) => setResults((rs) => rs?.map((r) => (r.id === id ? { ...r, state } : r)) ?? null)
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); run(q) }} className="mx-auto max-w-xl">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-3" />
          <input className="field h-14 rounded-full !pl-12 text-lg" value={q} onChange={(e) => setQ(e.target.value)} autoFocus
            placeholder="@username, name or SNAPROOM ID" aria-label="Search people" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </label>
        <p className="mt-2 text-center text-xs text-ink-3">Exact usernames and IDs find anyone who hasn’t hidden from search. Names and partial usernames only find people who chose to be discoverable. Nobody’s email is ever shown.</p>
      </form>
      <div className="mt-10">
        {busy && results === null ? <Spinner label="Searching" /> : results === null ? (
          <div className="mx-auto flex max-w-md flex-col items-center text-center">
            <div className="relative mb-4 w-36 rotate-[-4deg] bg-card p-2 pb-6 shadow-print"><Tape className="-top-2 left-1/2 -translate-x-1/2" /><div className="grid aspect-square place-items-center rounded-[2px] bg-paper-2"><Search className="h-8 w-8 text-ink-3" /></div></div>
            <p className="font-hand text-2xl text-ink-2">Who are you looking for?</p>
            <p className="mt-1 text-sm text-ink-3">Ask friends for their username or the SNAPROOM ID on their Friends page — or <Link to="/friends/invite" className="underline">send them your invitation link</Link>.</p>
          </div>
        ) : results.length === 0 ? (
          <EmptyState icon={<Search className="h-6 w-6" />} title="No one found" body="Check the spelling, try their exact @username or SNAPROOM ID, or send them your invitation link instead."
            action={<ButtonLink to="/friends/invite" variant="outline"><QrCode className="h-4 w-4" /> Invite with a link</ButtonLink>} />
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4" data-testid="search-results">
            {results.map((p, i) => (
              <PersonPolaroid key={p.id} person={p} i={i} href={profilePath(p)}
                caption={<>{p.bio && <span className="line-clamp-2 block">{p.bio}</span>}{mutualText(p.mutual_count) && <span className="block text-ink-3">{mutualText(p.mutual_count)}</span>}</>}>
                <FriendButton userId={p.id} name={nameOf(p)} state={p.state} onChange={(s) => setState(p.id, s)} className="w-full" />
              </PersonPolaroid>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// --- Invite ------------------------------------------------------------------
const DAY_OPTIONS = [{ value: '7', label: '1 week' }, { value: '30', label: '1 month' }, { value: '90', label: '3 months' }, { value: '365', label: '1 year' }] as const

async function invitationCardPng(url: string, name: string, snapId: string): Promise<Blob> {
  const W = 900, H = 1200
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#efe7da'; g.fillRect(0, 0, W, H)
  g.save(); g.translate(W / 2, H / 2); g.rotate(-0.02)
  g.shadowColor = 'rgba(0,0,0,0.18)'; g.shadowBlur = 30; g.shadowOffsetY = 12
  g.fillStyle = '#fffdf8'; g.fillRect(-360, -500, 720, 980)
  g.shadowColor = 'transparent'
  const qr = new Image(); qr.src = await qrDataUrl(url)
  await new Promise((r) => { qr.onload = r })
  g.drawImage(qr, -320, -460, 640, 640)
  g.fillStyle = '#1c1a17'; g.textAlign = 'center'
  g.font = '600 52px Fraunces, Georgia, serif'; g.fillText(name.slice(0, 26), 0, 270)
  g.font = '40px Caveat, cursive'; g.fillStyle = '#5b554c'; g.fillText('wants to be friends on SNAPROOM', 0, 330)
  g.font = 'bold 30px "Space Mono", monospace'; g.fillStyle = '#8a8378'; g.fillText(`ID ${formatSnapId(snapId)}`, 0, 410)
  g.restore()
  g.fillStyle = 'rgba(244, 211, 94, 0.85)'; g.save(); g.translate(W / 2, 60); g.rotate(-0.05); g.fillRect(-90, -22, 180, 44); g.restore()
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the card'))), 'image/png'))
}

function InviteTab() {
  const { profile } = useAuth()
  const toast = useToast()
  const [links, setLinks] = useState<InviteLink[] | null>(null)
  const [days, setDays] = useState<(typeof DAY_OPTIONS)[number]['value']>('30')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<InviteLink | null>(null)
  const load = useCallback(() => listInvites().then(setLinks).catch(() => setLinks((l) => l ?? [])), [])
  useEffect(() => { load() }, [load])
  const current = links?.find((l) => isActiveInvite(l) && l.token) ?? null
  const otherActive = links?.filter((l) => isActiveInvite(l) && !l.token) ?? []
  const create = async () => {
    setBusy(true)
    try { await createInvite(Number(days)); await load(); toast('success', 'New invitation link ready') } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
  }
  if (links === null || !profile) return <Spinner label="Loading your links" />
  const name = displayName(profile)
  const url = current?.token ? inviteUrl(current.token) : ''
  const text = `${name} would like to be your friend on SNAPROOM — open this link to say yes:`
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div>
        {current ? (
          <motion.div initial={{ rotate: -6, opacity: 0, y: 20 }} animate={{ rotate: -1.5, opacity: 1, y: 0 }} className="relative mx-auto max-w-sm bg-card p-5 pb-7 shadow-lift" data-testid="invite-card">
            <Tape className="-top-2.5 left-1/2 -translate-x-1/2 rotate-[-4deg]" />
            <QrImage text={url} label={`QR code for ${name}’s invitation link`} className="!shadow-none" />
            <p className="mt-4 text-center font-display text-2xl font-semibold">{name}</p>
            <p className="text-center font-hand text-2xl text-ink-2">wants to be friends on SNAPROOM</p>
            <p className="mt-2 text-center font-mono text-xs text-ink-3">ID {formatSnapId(profile.snap_id)} · link works until {new Date(current.expires_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
          </motion.div>
        ) : (
          <div className="relative mx-auto max-w-sm rotate-[-1.5deg] bg-card p-6 text-center shadow-print">
            <Tape className="-top-2.5 left-1/2 -translate-x-1/2" />
            <div className="mx-auto grid aspect-square w-full place-items-center rounded-[2px] border-2 border-dashed border-line"><QrCode className="h-16 w-16 text-ink-3" /></div>
            <p className="mt-4 font-hand text-2xl text-ink-2">Your invitation card appears here</p>
          </div>
        )}
      </div>
      <div className="space-y-6">
        <section className="rounded-3xl bg-card p-6 shadow-print">
          <h2 className="font-display text-2xl font-semibold">Invite friends with a personal link</h2>
          <p className="mt-1 text-sm text-ink-2">Anyone with the link sees your name and picture, and can send you a friend request — you still choose whether to accept. Links expire, and you can turn them off any time.</p>
          {current ? (
            <div className="mt-5 space-y-3">
              <div className="flex gap-2">
                <input className="field font-mono text-xs" readOnly value={url} aria-label="Your invitation link" onFocus={(e) => e.target.select()} data-testid="invite-url" />
                <Button variant="ink" onClick={async () => { const ok = await copy(url); toast(ok ? 'success' : 'error', ok ? 'Invitation link copied' : 'Copy failed — select the link and copy it') }}><Copy className="h-4 w-4" /> Copy</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <a className="inline-flex h-9 items-center gap-2 rounded-full bg-[#25D366] px-3.5 text-sm font-medium text-white hover:brightness-95" target="_blank" rel="noopener noreferrer"
                  href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`}>
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
                {'share' in navigator && (
                  <Button size="sm" variant="outline" onClick={() => navigator.share({ title: 'Be my friend on SNAPROOM', text, url }).catch(() => {})}><Share2 className="h-4 w-4" /> More apps</Button>
                )}
                <a className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-card px-3.5 text-sm font-medium hover:border-ink" href={`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"><Send className="h-4 w-4" /> Telegram</a>
                <a className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-card px-3.5 text-sm font-medium hover:border-ink" href={`mailto:?subject=${encodeURIComponent('Be my friend on SNAPROOM')}&body=${encodeURIComponent(`${text}\n\n${url}`)}`}><Mail className="h-4 w-4" /> Email</a>
                <Button size="sm" variant="outline" onClick={async () => {
                  try { downloadBlob(await invitationCardPng(url, name, profile.snap_id), 'snaproom-invitation.png') } catch (e) { toast('error', errorMessage(e)) }
                }}><Download className="h-4 w-4" /> QR card</Button>
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
                <Button size="sm" variant="danger" onClick={() => setConfirm(current)}><Ban className="h-4 w-4" /> Turn off this link</Button>
                <span className="text-xs text-ink-3">Opened {current.use_count} time{current.use_count === 1 ? '' : 's'} to send a request</span>
              </div>
            </div>
          ) : null}
          <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5">
            <div>
              <p className="label-mono mb-1.5">{current ? 'Make a fresh link' : 'Link works for'}</p>
              <Segmented value={days} onChange={setDays} options={DAY_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
            </div>
            <Button variant={current ? 'outline' : 'primary'} loading={busy} onClick={create}><Plus className="h-4 w-4" /> {current ? 'New link' : 'Create my invitation link'}</Button>
          </div>
        </section>

        {links.length > 0 && (
          <section>
            <h3 className="mb-3 font-display text-lg font-semibold">Your links</h3>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-card shadow-print">
              {links.map((l) => {
                const active = isActiveInvite(l)
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm" data-testid="invite-row">
                    <Link2 className={clsx('h-4 w-4', active ? 'text-sage' : 'text-ink-3')} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{l.revoked_at ? 'Turned off' : active ? `Active until ${new Date(l.expires_at).toLocaleDateString()}` : 'Expired'}</span>
                      <span className="block text-xs text-ink-3">Made {timeAgo(l.created_at)} · used {l.use_count}×{active && !l.token ? ' · made on another device' : ''}</span>
                    </span>
                    {active && <Button size="sm" variant="ghost" onClick={() => setConfirm(l)}>Turn off</Button>}
                  </li>
                )
              })}
            </ul>
            {otherActive.length > 0 && !current && <p className="mt-2 text-xs text-ink-3">For your safety, links can only be copied on the device that made them. Make a new link here to share it.</p>}
          </section>
        )}
      </div>
      <ConfirmModal open={!!confirm} onClose={() => setConfirm(null)} title="Turn off this invitation link?" confirmLabel="Turn off"
        body="Anyone who opens it afterwards sees that it no longer works. Requests already sent through it stay."
        onConfirm={async () => { if (!confirm) return; try { await revokeInvite(confirm.id); toast('success', 'Link turned off'); setConfirm(null); load() } catch (e) { toast('error', errorMessage(e)) } }} />
    </div>
  )
}

// --- Suggestions ---------------------------------------------------------------
function SuggestionsTab() {
  const [list, setList] = useState<(Suggestion & { state: FriendState })[] | null>(null)
  const load = useCallback(() => friendSuggestions().then((s) => setList(s.map((x) => ({ ...x, state: 'none' as FriendState })))).catch(() => setList([])), [])
  useEffect(() => { load() }, [load])
  if (list === null) return <Spinner label="Looking through mutual friends" />
  if (!list.length) {
    return <EmptyState icon={<Sparkles className="h-6 w-6" />} title="No suggestions yet"
      body="Suggestions come from friends of your friends who chose to be discoverable, and from people you already share a chat or booth with."
      action={<ButtonLink to="/friends/find" variant="outline"><Search className="h-4 w-4" /> Find friends</ButtonLink>} />
  }
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
      {list.map((p, i) => (
        <PersonPolaroid key={p.id} person={p} i={i} href={profilePath(p)}
          caption={<span className="text-ink-3">{p.reason === 'contact' ? 'You share a chat or booth' : mutualText(p.mutual_count)}</span>}>
          <FriendButton userId={p.id} name={nameOf(p)} state={p.state} className="w-full"
            onChange={(s) => setList((l) => l?.map((x) => (x.id === p.id ? { ...x, state: s } : x)) ?? null)} />
        </PersonPolaroid>
      ))}
    </div>
  )
}

// --- Activity ----------------------------------------------------------------
function ActivityTab() {
  const toast = useToast()
  const [items, setItems] = useState<ActivityItem[] | null>(null)
  const [sharing, setSharing] = useState<boolean | null>(null)
  const [images, setImages] = useState<Record<string, string>>({})
  const load = useCallback(async () => {
    try {
      const list = await friendActivity()
      setItems(list)
      const exp = list.filter((a) => a.image_bucket === 'exports' && a.image_path).map((a) => a.image_path!)
      const tpl = list.filter((a) => a.image_bucket === 'templates' && a.image_path)
      const signed = exp.length ? await resolvePaths('exports', exp).catch(() => ({} as Record<string, string>)) : {}
      const pub = Object.fromEntries(await Promise.all(tpl.map(async (a) => [a.image_path!, await resolvePath('templates', a.image_path!).catch(() => '')])))
      setImages({ ...signed, ...pub })
    } catch { setItems((x) => x ?? []) }
  }, [])
  useEffect(() => { load(); getPrivacy().then((p) => setSharing(p.activity_visibility === 'friends')).catch(() => setSharing(false)) }, [load])
  useFriendEvents(load)
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        {items === null ? <Spinner label="Loading activity" /> : items.length === 0 ? (
          <EmptyState icon={<Activity className="h-6 w-6" />} title="Quiet in here"
            body="When friends who share their activity make strips, publish templates or add creations to their profile, it shows up here." />
        ) : (
          <ol className="relative space-y-4 border-l-2 border-dashed border-line pl-6">
            {items.map((a) => {
              const img = a.image_path ? images[a.image_path] : null
              const target = a.kind === 'template_published' ? `/community/${a.entity_id}` : profilePath(a)
              return (
                <li key={a.id} className="relative">
                  <span aria-hidden className="absolute -left-[33px] top-4 h-4 w-4 rounded-full border-2 border-paper bg-butter" />
                  <Link to={target} className="flex items-center gap-4 rounded-2xl bg-card p-4 shadow-print transition hover:-translate-y-0.5">
                    <Avatar url={avatarUrl(a.avatar_path)} name={nameOf(a)} size={42} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px]"><b>{nameOf(a)}</b> {ACTIVITY_TEXT[a.kind](a.count)}{a.title ? <> — <span className="italic">{a.title}</span></> : null}</span>
                      <span className="block text-xs text-ink-3">{timeAgo(a.created_at)}</span>
                    </span>
                    {img && <img src={img} alt="" className="h-16 w-12 shrink-0 rotate-2 rounded-[2px] bg-paper-2 object-cover shadow-print" />}
                  </Link>
                </li>
              )
            })}
          </ol>
        )}
      </div>
      <aside className="h-fit rounded-3xl bg-card p-5 shadow-print">
        <h3 className="font-display text-lg font-semibold">Your activity</h3>
        {sharing !== null && (
          <Toggle checked={sharing} label="Share my activity with friends"
            hint="Friends see when you make strips, publish templates, add creations to your profile or start a shared booth. Never your photos, chats or private projects."
            onChange={async (v) => {
              setSharing(v)
              try { await savePrivacy({ activity_visibility: v ? 'friends' : 'nobody' }); toast('success', v ? 'Friends can now see your activity' : 'Your activity is private') }
              catch (e) { setSharing(!v); toast('error', errorMessage(e)) }
            }} />
        )}
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------
// /u/:handle — a profile page
// ---------------------------------------------------------------------------
interface TemplateCard { id: string; name: string; preview_path: string; use_count: number; category: string }

export function ProfilePage() {
  const { handle = '' } = useParams()
  const toast = useToast()
  const [p, setP] = useState<ProfileView | null | undefined>(undefined)
  const [creations, setCreations] = useState<Creation[]>([])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [templates, setTemplates] = useState<TemplateCard[]>([])
  const [menu, setMenu] = useState(false)
  const load = useCallback(async () => {
    try {
      const view = await getProfile(handle)
      setP(view)
      if (!view || view.state === 'blocked') { setCreations([]); setTemplates([]); return }
      const [cs, ts] = await Promise.all([
        profileCreations(view.id).catch(() => [] as Creation[]),
        supabase.from('community_feed').select('id, name, preview_path, use_count, category').eq('creator_id', view.id)
          .eq('status', 'published').eq('visibility', 'public').order('published_at', { ascending: false }).limit(24),
      ])
      setCreations(cs)
      setTemplates((ts.data ?? []) as TemplateCard[])
      const paths = cs.map((c) => c.thumb_path ?? c.export_path)
      if (paths.length) setThumbs(await resolvePaths('exports', paths).catch(() => ({})))
    } catch (e) { toast('error', errorMessage(e)); setP((x) => (x === undefined ? null : x)) }
  }, [handle, toast])
  useEffect(() => { setP(undefined); load() }, [load])
  useFriendEvents(load)
  const name = p ? nameOf(p) : ''
  const actions = useFriendActions({ id: p?.id ?? '', name }, load)

  if (p === undefined) return <Spinner label="Opening profile" />
  if (p === null) {
    return <EmptyState icon={<Users className="h-6 w-6" />} title="This profile isn’t available"
      body="The link may be mistyped, or this person keeps their profile private."
      action={<ButtonLink to="/friends/find" variant="outline"><Search className="h-4 w-4" /> Find friends</ButtonLink>} />
  }
  const self = p.state === 'self'
  const friends = p.state === 'friends'
  const seen = lastSeenText(p.last_seen)
  return (
    <div className="grid gap-10 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
      <aside>
        <motion.div initial={{ rotate: -5, y: 16, opacity: 0 }} animate={{ rotate: -1.5, y: 0, opacity: 1 }} className="relative bg-card p-4 pb-6 shadow-lift" data-testid="profile-card">
          <Tape className="-top-2.5 left-1/2 -translate-x-1/2 rotate-[-4deg]" />
          <Portrait person={p} />
          <h1 className="mt-4 font-hand text-[40px] leading-none">{name}</h1>
          <p className="mt-1 font-mono text-xs text-ink-3">@{p.username} · ID {formatSnapId(p.snap_id)}</p>
          {p.bio && <p className="mt-3 whitespace-pre-line text-[15px] text-ink-2">{p.bio}</p>}
          <ul className="mt-4 space-y-1.5 text-sm text-ink-2">
            <li className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-ink-3" /> Joined {monthYear(p.joined_at)}</li>
            {friends && p.friends_since && <li className="flex items-center gap-2"><Heart className="h-4 w-4 text-red" /> Friends since {monthYear(p.friends_since)}</li>}
            {!self && p.mutual_count > 0 && <li className="flex items-center gap-2"><Users className="h-4 w-4 text-ink-3" /> {mutualText(p.mutual_count)}</li>}
            {seen && <li className="flex items-center gap-2"><OnlineDot lastSeen={p.last_seen} className="!ring-0" />{!isOnline(p.last_seen) && <span className="h-2.5 w-2.5 rounded-full bg-line" />} {seen}</li>}
          </ul>
        </motion.div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {self ? (
            <>
              <ButtonLink to="/settings" variant="ink" size="sm"><Pencil className="h-4 w-4" /> Edit profile</ButtonLink>
              <ButtonLink to="/gallery" variant="outline" size="sm"><Images className="h-4 w-4" /> Choose what’s shown</ButtonLink>
            </>
          ) : (
            <>
              <FriendButton userId={p.id} name={name} state={p.state} friendshipId={p.friendship_id} onChange={() => load()} />
              {(p.can_message || p.direct_id) && p.state !== 'blocked' && (
                <Button size="sm" variant={friends ? 'ink' : 'outline'} onClick={() => actions.message(p.direct_id)} loading={actions.busy}><MessageCircle className="h-4 w-4" /> Message</Button>
              )}
              {p.state !== 'unavailable' && (
                <div className="relative">
                  <button type="button" onClick={() => setMenu((m) => !m)} className="grid h-9 w-9 place-items-center rounded-full border border-line bg-card hover:border-ink" aria-label="More options" aria-expanded={menu} aria-haspopup="menu">
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  <Popover open={menu} onClose={() => setMenu(false)} className="left-0 top-11 w-64">
                    <div role="menu" className="rounded-2xl border border-line bg-card p-1.5 shadow-lift">
                      {friends && <MenuItem icon={<Film className="h-4 w-4" />} onClick={() => { setMenu(false); actions.strip() }}>Make a strip for {name.split(' ')[0]}</MenuItem>}
                      {friends && <MenuItem icon={<Send className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('creation') }}>Send a creation</MenuItem>}
                      {friends && <MenuItem icon={<Users className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('room') }}>Invite to a shared booth</MenuItem>}
                      <MenuItem icon={<Link2 className="h-4 w-4" />} onClick={async () => { setMenu(false); const ok = await copy(`${window.location.origin}${profilePath(p)}`); toast(ok ? 'success' : 'error', ok ? 'Profile link copied' : 'Copy failed') }}>Copy profile link</MenuItem>
                      {friends && <MenuItem icon={<UserMinus className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('remove') }} danger>Remove friend</MenuItem>}
                      {p.state !== 'blocked' && <MenuItem icon={<Ban className="h-4 w-4" />} onClick={() => { setMenu(false); actions.setModal('block') }} danger>Block {name.split(' ')[0]}</MenuItem>}
                    </div>
                  </Popover>
                </div>
              )}
            </>
          )}
        </div>
        {!self && !p.can_message && !p.direct_id && p.state !== 'blocked' && p.state !== 'unavailable' && (
          <p className="mt-3 text-xs text-ink-3">{friends ? `${name} isn’t accepting new conversations right now.` : `${name} only takes messages from friends.`}</p>
        )}
        {p.state === 'blocked' && <p className="mt-3 text-sm text-ink-2">You blocked {name}. They can’t find you, see your profile or message you.</p>}
        {actions.modals}
      </aside>

      <div className="min-w-0 space-y-12">
        <section>
          <h2 className="mb-1 font-display text-2xl font-semibold">On the wall</h2>
          <p className="mb-5 text-sm text-ink-3">{self ? 'Creations you chose to show. Everything else in your gallery stays private.' : 'Creations they chose to share.'}</p>
          {creations.length === 0 ? (
            <p className="rounded-3xl border border-dashed border-line px-6 py-10 text-center font-hand text-2xl text-ink-3">
              {self ? <>Nothing pinned yet — open your <Link to="/gallery" className="underline">gallery</Link> and choose “Show on my profile”.</> : 'Nothing pinned here yet'}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3">
              {creations.map((c, i) => (
                <figure key={c.id} className="relative bg-card p-2 pb-4 shadow-print" style={{ rotate: `${tiltFor(i + 2)}deg` }} data-testid="profile-creation">
                  <Tape i={i} className="-top-2 left-1/2 -translate-x-1/2 rotate-[3deg]" />
                  <div className="aspect-[3/4] overflow-hidden rounded-[2px] bg-paper-2">
                    {thumbs[c.thumb_path ?? c.export_path] && <img src={thumbs[c.thumb_path ?? c.export_path]} alt={c.title} className="h-full w-full object-cover" loading="lazy" />}
                  </div>
                  <figcaption className="mt-2 truncate px-1 font-hand text-xl">{c.title}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>
        {templates.length > 0 && (
          <section>
            <h2 className="mb-5 flex items-center gap-2 font-display text-2xl font-semibold"><LayoutTemplate className="h-5 w-5" /> Community templates</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {templates.map((t) => (
                <Link key={t.id} to={`/community/${t.id}`} className="group overflow-hidden rounded-2xl bg-card shadow-print transition hover:-translate-y-0.5">
                  <div className="aspect-[3/4] bg-paper-2"><img src={supabase.storage.from('templates').getPublicUrl(t.preview_path).data.publicUrl} alt="" className="h-full w-full object-cover" loading="lazy" /></div>
                  <div className="p-3"><p className="truncate font-medium">{t.name}</p><p className="text-xs text-ink-3">Used {t.use_count}×</p></div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// /invite/:token — works before signing in
// ---------------------------------------------------------------------------
export function InvitePage() {
  const { token = '' } = useParams()
  const { user, loading: authLoading } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const { refreshFriends } = useMessaging()
  const [inv, setInv] = useState<InvitePreview | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => previewInvite(token).then(setInv).catch(() => setInv(null)), [token])
  useEffect(() => { if (!authLoading) load() }, [load, authLoading, user?.id])
  const here = `/invite/${encodeURIComponent(token)}`

  if (inv === undefined) return <Spinner label="Opening your invitation" />
  if (!inv || inv.status !== 'ok') {
    const title = !inv ? 'This invitation link isn’t valid' : inv.status === 'expired' ? 'This invitation has expired' : inv.status === 'revoked' ? 'This invitation was turned off' : 'This invitation isn’t available'
    return (
      <div className="mx-auto max-w-md" data-testid="invite-status">
        <EmptyState icon={<Link2 className="h-6 w-6" />} title={title}
          body="Invitation links can expire or be turned off by the person who made them. Ask your friend for a fresh link, or search for their username."
          action={user ? <ButtonLink to="/friends/find" variant="outline"><Search className="h-4 w-4" /> Find friends</ButtonLink> : <ButtonLink to="/signup" variant="ink">Create an account</ButtonLink>} />
      </div>
    )
  }
  const person = { id: '', username: inv.username, display_name: inv.display_name, avatar_path: inv.avatar_path, snap_id: inv.snap_id }
  const name = nameOf(person)
  const first = name.split(' ')[0]
  const rel = user ? inv.relationship : 'anonymous'
  const send = async () => {
    setBusy(true)
    try { await requestViaInvite(token); toast('success', `Friend request sent to ${name}`); refreshFriends(); await load() } catch (e) { toast('error', errorMessage(e)); load() } finally { setBusy(false) }
  }
  return (
    <div className="mx-auto grid max-w-4xl items-center gap-10 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]" data-testid="invite-page">
      <motion.div initial={{ rotate: 8, y: 30, opacity: 0 }} animate={{ rotate: -2.5, y: 0, opacity: 1 }} transition={{ type: 'spring', damping: 14 }}
        className="relative mx-auto w-full max-w-xs bg-card p-4 pb-6 shadow-lift">
        <Tape className="-top-2.5 left-6 rotate-[-12deg]" />
        <Tape i={1} className="-top-2.5 right-6 rotate-[10deg]" />
        <Portrait person={person} />
        <p className="mt-4 font-hand text-[36px] leading-none">{name}</p>
        <p className="mt-1 font-mono text-xs text-ink-3">@{inv.username} · joined {monthYear(inv.joined_at)}</p>
        {inv.bio && <p className="mt-2 text-sm text-ink-2">{inv.bio}</p>}
      </motion.div>
      <div>
        <p className="label-mono">A personal invitation</p>
        <h1 className="mt-2 font-display text-4xl font-semibold leading-tight sm:text-5xl">{first} would like to be <span className="italic">friends</span> on SNAPROOM</h1>
        <div className="mt-6 space-y-4 text-[15px] text-ink-2">
          {rel === 'anonymous' && (
            <>
              <p>Make an account or log in — then you can send {first} a friend request. Nothing happens until you choose to.</p>
              <div className="flex flex-wrap gap-2">
                <ButtonLink to={`/signup?next=${encodeURIComponent(here)}`} variant="primary" size="lg"><UserPlus className="h-5 w-5" /> Sign up to say yes</ButtonLink>
                <ButtonLink to={`/login?next=${encodeURIComponent(here)}`} variant="outline" size="lg">Log in</ButtonLink>
              </div>
            </>
          )}
          {rel === 'none' && (
            <>
              <p>Send {first} a friend request. You’ll be friends as soon as they accept.</p>
              <Button variant="primary" size="lg" loading={busy} onClick={send}><UserPlus className="h-5 w-5" /> Send friend request</Button>
            </>
          )}
          {rel === 'request_sent' && (
            <p className="flex items-center gap-2 rounded-2xl bg-card p-4 shadow-print" data-testid="invite-result"><Send className="h-5 w-5 text-sage" /> Request sent — you’ll be friends once {first} accepts.</p>
          )}
          {rel === 'request_received' && inv.friendship_id && (
            <>
              <p>{first} already sent you a friend request.</p>
              <Button variant="primary" size="lg" loading={busy} onClick={async () => {
                setBusy(true)
                try { await respondFriendRequest(inv.friendship_id!, true); toast('success', `You and ${name} are now friends`); refreshFriends(); await load() } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
              }}>Accept request</Button>
            </>
          )}
          {rel === 'friends' && (
            <>
              <p className="flex items-center gap-2 rounded-2xl bg-sage/20 p-4 font-medium text-ink" data-testid="invite-result"><Heart className="h-5 w-5 fill-red text-red" /> You and {first} are already friends.</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="ink" loading={busy} onClick={async () => {
                  setBusy(true)
                  try {
                    const them = await getProfile(inv.username ?? inv.snap_id ?? '')
                    if (!them) throw new Error('This profile isn’t available')
                    navigate(`/messages/${them.direct_id ?? await startDirect(them.id)}`)
                  } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
                }}><MessageCircle className="h-4 w-4" /> Message {first}</Button>
                <ButtonLink to={profilePath(person)} variant="outline">View profile</ButtonLink>
              </div>
            </>
          )}
          {rel === 'self' && (
            <>
              <p>This is your own invitation link. Share it with people you’d like to add.</p>
              <ButtonLink to="/friends/invite" variant="ink"><QrCode className="h-4 w-4" /> Manage invitation links</ButtonLink>
            </>
          )}
          {rel === 'blocked' && (
            <>
              <p>You blocked {first}. Unblock them first if you’d like to be friends.</p>
              <ButtonLink to="/settings#privacy" variant="outline">Manage blocked people</ButtonLink>
            </>
          )}
          <p className="text-xs text-ink-3">SNAPROOM never shares email addresses. Friends can message you and invite you to shared booths; you can remove or block anyone at any time.</p>
        </div>
      </div>
    </div>
  )
}
