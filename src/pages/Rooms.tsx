import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Camera, Check, Copy, Crown, DoorOpen, Lock, LogOut, QrCode, RefreshCw, Share2, Trash2, Unlock, Upload, Users, UserMinus, X, Sparkles, Wifi, Heart, Mail,
} from 'lucide-react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { Avatar, Button, ConfirmModal, EmptyState, Modal, PageHeader, Spinner, Toggle, timeAgo, useToast } from '../components/ui'
import { CameraCaptureModal } from '../components/Camera'
import { QrImage, ShareDialog } from '../components/ShareDialog'
import {
  avatarUrl, createRoom, deleteRoom, deleteRoomPhoto, getRoom, inviteUrl, joinRoom, listMembers, listMyRooms, listRoomPhotos,
  previewInvite, removeMember, resetInvite, updateRoom, uploadRoomPhoto,
} from '../lib/api'
import { resolvePaths } from '../lib/images'
import { supabase, errorMessage } from '../lib/supabase'
import { useAuth, displayName } from '../lib/auth'
import { generateDesign, layoutsFor } from '../lib/layouts'
import { draftStore } from '../lib/draft'
import { MAX_PHOTOS, type AssetRef } from '../lib/design'
import type { Room, RoomMember, RoomPhoto } from '../lib/types'
import { InviteFriendsToRoomModal, useFriendEvents } from '../components/friends'
import { myRoomInvitations, respondRoomInvitation, type RoomInvitation } from '../lib/friends'
import { useMessaging } from '../lib/messaging'

// ---------------------------------------------------------------------------
// /rooms
// ---------------------------------------------------------------------------
export function RoomsPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const [rooms, setRooms] = useState<(Room & { member_count: number })[] | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'create' | 'join' | null>(null)
  useEffect(() => { listMyRooms().then(setRooms).catch((e) => { toast('error', errorMessage(e)); setRooms([]) }) }, [toast])
  const [invitations, setInvitations] = useState<RoomInvitation[]>([])
  const [answering, setAnswering] = useState<string | null>(null)
  const { refreshNotifications } = useMessaging()
  const loadInvitations = useCallback(() => myRoomInvitations().then(setInvitations).catch(() => {}), [])
  useEffect(() => { loadInvitations() }, [loadInvitations])
  useFriendEvents(loadInvitations)
  const answer = async (inv: RoomInvitation, accept: boolean) => {
    setAnswering(inv.room_id)
    try {
      const room = await respondRoomInvitation(inv.room_id, accept)
      refreshNotifications()
      if (accept && room) navigate(`/rooms/${room}`)
      else loadInvitations()
    } catch (e) { toast('error', errorMessage(e)); loadInvitations() } finally { setAnswering(null) }
  }

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setBusy('create')
    try { const r = await createRoom(name || 'Our booth'); navigate(`/rooms/${r.id}`) } catch (err) { toast('error', errorMessage(err)) } finally { setBusy(null) }
  }
  const join = (e: FormEvent) => {
    e.preventDefault()
    const c = code.trim().split('/').pop() ?? ''
    if (c) navigate(`/join/${encodeURIComponent(c)}`)
  }

  return (
    <div>
      <PageHeader eyebrow="Shared booth" title={<>One booth, <em className="font-normal">many cities</em></>}>
        Create a private room and invite friends wherever they are — Jaipur, Mumbai, Delhi or anywhere with internet. Everyone shoots from their own phone, and the photos land in one shared roll in real time.
      </PageHeader>

      {invitations.length > 0 && (
        <section className="mb-8" aria-labelledby="room-invitations-h">
          <h2 id="room-invitations-h" className="mb-3 flex items-center gap-2 font-display text-xl font-semibold"><Mail className="h-5 w-5 text-red" /> Invitations from friends</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {invitations.map((inv) => (
              <div key={inv.room_id} className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-butter bg-card p-4 shadow-print" data-testid="room-invitation">
                <Avatar url={avatarUrl(inv.inviter_avatar)} name={inv.inviter_name} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-lg font-semibold">{inv.room_name}</p>
                  <p className="text-xs text-ink-3">{inv.inviter_name} invited you · {inv.member_count} member{inv.member_count === 1 ? '' : 's'} · {timeAgo(inv.created_at)}</p>
                </div>
                <Button size="sm" variant="primary" loading={answering === inv.room_id} onClick={() => answer(inv, true)}>Join</Button>
                <Button size="sm" variant="ghost" disabled={answering === inv.room_id} onClick={() => answer(inv, false)} aria-label={`Decline the invitation to ${inv.room_name}`}>Decline</Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <form onSubmit={create} className="rounded-3xl bg-booth p-6 text-paper shadow-lift booth-scope">
          <Sparkles className="mb-6 h-6 w-6 text-butter" />
          <h2 className="font-display text-2xl font-semibold">Start a room</h2>
          <p className="mb-5 mt-1 text-sm text-paper/60">You’ll get an invite link and QR code to send to friends.</p>
          <div className="flex gap-2">
            <input className="field" placeholder="Name it — e.g. Saturday at Aanya’s" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" variant="primary" loading={busy === 'create'}>Create</Button>
          </div>
        </form>
        <form onSubmit={join} className="rounded-3xl bg-card p-6 shadow-print">
          <DoorOpen className="mb-6 h-6 w-6 text-ink-3" />
          <h2 className="font-display text-2xl font-semibold">Join with an invite</h2>
          <p className="mb-5 mt-1 text-sm text-ink-3">Paste the link or code your friend sent you.</p>
          <div className="flex gap-2">
            <input className="field" placeholder="Invite link or code" value={code} onChange={(e) => setCode(e.target.value)} />
            <Button type="submit" variant="ink" disabled={!code.trim()}>Join</Button>
          </div>
        </form>
      </div>

      <h2 className="mb-4 mt-14 font-display text-2xl font-semibold">Your rooms</h2>
      {rooms === null ? <Spinner /> : rooms.length === 0 ? (
        <EmptyState icon={<Users className="h-6 w-6" />} title="No rooms yet" body="Rooms you create or join appear here." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((r) => (
            <Link key={r.id} to={`/rooms/${r.id}`} className="group rounded-2xl bg-card p-5 shadow-print transition hover:-translate-y-0.5 hover:shadow-lift">
              <div className="flex items-start justify-between">
                <h3 className="font-display text-xl font-semibold">{r.name}</h3>
                {r.is_locked && <Lock className="h-4 w-4 text-ink-3" />}
              </div>
              <p className="mt-1 text-sm text-ink-3">{r.member_count} member{r.member_count === 1 ? '' : 's'} · created {timeAgo(r.created_at)}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// /join/:code
// ---------------------------------------------------------------------------
export function JoinRoomPage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const [info, setInfo] = useState<Awaited<ReturnType<typeof previewInvite>> | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  useEffect(() => { previewInvite(code).then(setInfo).catch(() => setInfo(null)) }, [code])
  if (info === undefined) return <Spinner label="Checking invitation" />
  if (!info) return <div className="mx-auto max-w-md"><EmptyState icon={<X className="h-6 w-6" />} title="Invitation not valid" body="This invite link is wrong or the room owner has reset it. Ask them for a new one." /></div>
  if (info.already_member) return <Navigate to={`/rooms/${info.room_id}`} replace />
  return (
    <div className="mx-auto max-w-md text-center">
      <div className="mx-auto mb-6 grid h-20 w-16 rotate-[-5deg] place-items-center rounded-lg bg-card shadow-lift"><Users className="h-7 w-7 text-red" /></div>
      <p className="label-mono">You’re invited by {info.owner_name}</p>
      <h1 className="mt-2 font-display text-4xl font-semibold">{info.name}</h1>
      <p className="mt-2 text-ink-3">{info.member_count} member{info.member_count === 1 ? '' : 's'} already inside</p>
      {info.is_locked ? (
        <p className="mt-8 rounded-2xl bg-card p-4 text-sm shadow-print"><Lock className="mr-1 inline h-4 w-4" /> This room is locked. Ask {info.owner_name} to unlock it.</p>
      ) : (
        <Button variant="primary" size="lg" className="mt-8" loading={busy} onClick={async () => {
          setBusy(true)
          try { const id = await joinRoom(code); navigate(`/rooms/${id}`, { replace: true }) } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
        }}><DoorOpen className="h-5 w-5" /> Join the booth</Button>
      )}
      <p className="mt-6 text-xs text-ink-3">Members can see and add photos in this room. You can leave at any time.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// /rooms/:id
// ---------------------------------------------------------------------------
interface PresenceMeta { user_id: string; name: string }

export function RoomPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [room, setRoom] = useState<Room | null | undefined>(undefined)
  const [members, setMembers] = useState<RoomMember[]>([])
  const [photos, setPhotos] = useState<RoomPhoto[]>([])
  const [online, setOnline] = useState<Set<string>>(new Set())
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [camOpen, setCamOpen] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [friendsOpen, setFriendsOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [confirm, setConfirm] = useState<null | 'delete' | 'leave'>(null)
  const [viewer, setViewer] = useState<RoomPhoto | null>(null)
  const [live, setLive] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const isOwner = !!room && room.owner_id === user?.id
  const { profile } = useAuth()

  const memberMap = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])

  const refreshMembers = useCallback(() => listMembers(id).then(setMembers).catch(() => {}), [id])

  useEffect(() => {
    let cancelled = false
    Promise.all([getRoom(id), listMembers(id), listRoomPhotos(id)]).then(([r, m, p]) => {
      if (cancelled) return
      setRoom(r); setMembers(m); setPhotos(p)
    }).catch(() => !cancelled && setRoom(null))
    return () => { cancelled = true }
  }, [id])

  // real-time: new photos, deletions, membership changes and who is online
  useEffect(() => {
    if (!room || !user) return
    const ch = supabase.channel(`room:${room.id}`, { config: { private: true, presence: { key: user.id } } })
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_photos', filter: `room_id=eq.${room.id}` }, (payload) => {
      const p = payload.new as RoomPhoto
      setPhotos((xs) => (xs.some((x) => x.id === p.id) ? xs : [p, ...xs]))
    })
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'room_photos' }, (payload) => {
      const old = payload.old as { id?: string }
      if (old.id) setPhotos((xs) => xs.filter((x) => x.id !== old.id))
    })
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${room.id}` }, () => refreshMembers())
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'room_members' }, (payload) => {
      const old = payload.old as { user_id?: string; room_id?: string }
      if (old.room_id === room.id && old.user_id === user.id) {
        toast('info', 'You are no longer a member of this room')
        navigate('/rooms', { replace: true })
      } else refreshMembers()
    })
    ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` }, (payload) => setRoom((r) => (r ? { ...r, ...(payload.new as Room) } : r)))
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'rooms' }, (payload) => {
      if ((payload.old as { id?: string }).id === room.id) { toast('info', 'This room was deleted by its owner'); navigate('/rooms', { replace: true }) }
    })
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<PresenceMeta>()
      setOnline(new Set(Object.values(state).flat().map((m) => m.user_id)))
    })
    // broadcast lets members see new uploads instantly even before the DB event arrives
    ch.on('broadcast', { event: 'photo' }, ({ payload }) => {
      const p = payload as RoomPhoto
      if (p?.room_id === room.id) setPhotos((xs) => (xs.some((x) => x.id === p.id) ? xs : [p, ...xs]))
    })
    ch.subscribe(async (status) => {
      setLive(status === 'SUBSCRIBED')
      if (status === 'SUBSCRIBED') await ch.track({ user_id: user.id, name: displayName(profile) })
    })
    channelRef.current = ch
    return () => { supabase.removeChannel(ch); channelRef.current = null }
  }, [room?.id, user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // sign thumbnails in batches
  useEffect(() => {
    const missing = photos.flatMap((p) => [p.thumb_path ?? p.storage_path]).filter((p) => !urls[p])
    if (missing.length) resolvePaths('room-photos', missing).then((u) => setUrls((cur) => ({ ...cur, ...u })))
  }, [photos]) // eslint-disable-line react-hooks/exhaustive-deps

  const contribute = async (blobs: Blob[]) => {
    setUploading((n) => n + blobs.length)
    for (const b of blobs) {
      try {
        const p = await uploadRoomPhoto(id, b)
        setPhotos((xs) => (xs.some((x) => x.id === p.id) ? xs : [p, ...xs]))
        channelRef.current?.send({ type: 'broadcast', event: 'photo', payload: p })
      } catch (e) { toast('error', errorMessage(e)) } finally { setUploading((n) => n - 1) }
    }
  }

  const makeStrip = () => {
    const chosen = selected.map((sid) => photos.find((p) => p.id === sid)).filter(Boolean) as RoomPhoto[]
    const refs: AssetRef[] = chosen.map((p) => ({ bucket: 'room-photos', path: p.storage_path }))
    const layout = layoutsFor(refs.length).some((l) => l.id === 'grid') && refs.length >= 4 ? 'grid' : 'strip'
    draftStore.set({
      doc: generateDesign({ count: refs.length, layout, themeId: 'friendship', title: room?.name, photos: refs }),
      title: `${room?.name ?? 'Room'} strip`, kind: 'room', roomId: id, backTo: `/rooms/${id}`,
      tray: photos.slice(0, 40).map((p) => ({ bucket: 'room-photos', path: p.storage_path })),
    })
    navigate('/edit/new')
  }

  if (room === undefined) return <Spinner label="Entering room" />
  if (!room) return <EmptyState icon={<Lock className="h-6 w-6" />} title="Room not available" body="This room doesn’t exist, or you’re not a member. Ask the owner for an invite link." action={<Link to="/rooms" className="font-medium underline">Back to rooms</Link>} />

  const canUpload = isOwner || room.members_can_upload
  return (
    <div>
      <div className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="label-mono mb-2 flex items-center gap-2">
            Shared booth
            <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 normal-case tracking-normal', live ? 'bg-sage/20 text-[#4d6b50]' : 'bg-ink/5')}>
              <Wifi className="h-3 w-3" /> {live ? 'live' : 'connecting…'}
            </span>
          </div>
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{room.name}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <div className="flex -space-x-2">
              {members.slice(0, 8).map((m) => (
                <div key={m.user_id} className="relative" title={`${displayName(m.profile)}${online.has(m.user_id) ? ' · online' : ''}`}>
                  <Avatar url={avatarUrl(m.profile?.avatar_path)} name={displayName(m.profile)} size={34} />
                  {online.has(m.user_id) && <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#5fb36b] ring-2 ring-paper" />}
                </div>
              ))}
            </div>
            <span className="text-sm text-ink-3">{members.length} member{members.length === 1 ? '' : 's'} · {online.size} online now</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setInviteOpen(true)}><Users className="h-4 w-4" /> Invite & members</Button>
          {!room.is_locked && <Button variant="outline" onClick={() => setFriendsOpen(true)}><Heart className="h-4 w-4" /> Invite friends</Button>}
          {isOwner && <Button variant="outline" onClick={() => setShareOpen(true)}><QrCode className="h-4 w-4" /> Share gallery</Button>}
        </div>
      </div>

      {/* contribute bar */}
      <div className="sticky top-16 z-20 -mx-4 mb-6 flex flex-wrap items-center gap-2 border-y border-line/80 bg-paper/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        {canUpload ? (
          <>
            <Button size="sm" variant="ink" onClick={() => setCamOpen(true)}><Camera className="h-4 w-4" /> Take a photo</Button>
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> Upload</Button>
          </>
        ) : <span className="text-sm text-ink-3">The owner has paused uploads.</span>}
        {uploading > 0 && <span className="label-mono animate-pulse">Uploading {uploading}…</span>}
        <div className="ml-auto flex gap-2">
          {selecting ? (
            <>
              <span className="self-center text-sm text-ink-3">{selected.length} selected</span>
              <Button size="sm" variant="ghost" onClick={() => { setSelecting(false); setSelected([]) }}>Cancel</Button>
              <Button size="sm" variant="primary" disabled={!selected.length} onClick={makeStrip}><Sparkles className="h-4 w-4" /> Make strip</Button>
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={!photos.length} onClick={() => setSelecting(true)}><Sparkles className="h-4 w-4" /> Create a shared strip</Button>
          )}
        </div>
      </div>

      {photos.length === 0 ? (
        <EmptyState icon={<Camera className="h-6 w-6" />} title="The roll is empty" body="Take the first photo — everyone in the room will see it appear instantly." />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <AnimatePresence initial={false}>
            {photos.map((p) => {
              const owner = memberMap.get(p.uploader_id)
              const sel = selected.indexOf(p.id)
              return (
                <motion.div key={p.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
                  className="group relative bg-card p-1.5 pb-2 shadow-print">
                  <button className="block aspect-square w-full overflow-hidden bg-paper-2"
                    onClick={() => selecting ? setSelected((s) => (sel >= 0 ? s.filter((x) => x !== p.id) : s.length < MAX_PHOTOS ? [...s, p.id] : s)) : setViewer(p)}>
                    {urls[p.thumb_path ?? p.storage_path] && <img src={urls[p.thumb_path ?? p.storage_path]} alt="" loading="lazy" className="h-full w-full animate-develop object-cover" />}
                  </button>
                  {selecting && (
                    <span className={clsx('absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full text-sm font-bold ring-2 ring-white', sel >= 0 ? 'bg-red text-white' : 'bg-black/30')}>{sel >= 0 ? sel + 1 : ''}</span>
                  )}
                  <div className="mt-1.5 flex items-center gap-1.5 px-0.5">
                    <Avatar url={avatarUrl(owner?.profile?.avatar_path)} name={displayName(owner?.profile)} size={18} />
                    <span className="truncate text-xs text-ink-3">{displayName(owner?.profile)} · {timeAgo(p.created_at)}</span>
                  </div>
                </motion.div>
              )
            })}
          </AnimatePresence>
        </div>
      )}

      <div className="mt-14 flex flex-wrap gap-2 border-t border-line pt-6">
        {isOwner ? (
          <Button variant="danger" size="sm" onClick={() => setConfirm('delete')}><Trash2 className="h-4 w-4" /> Delete room</Button>
        ) : (
          <Button variant="danger" size="sm" onClick={() => setConfirm('leave')}><LogOut className="h-4 w-4" /> Leave room</Button>
        )}
      </div>

      <input ref={fileRef} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; contribute(f) }} />
      <CameraCaptureModal open={camOpen} onClose={() => setCamOpen(false)} title={`Snap for “${room.name}”`} onCaptured={(img) => contribute([img.blob])} />

      <InviteFriendsToRoomModal open={friendsOpen} onClose={() => setFriendsOpen(false)} roomId={room.id} roomName={room.name} memberIds={members.map((m) => m.user_id)} />
      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} room={room} setRoom={setRoom} members={members} online={online} isOwner={isOwner}
        meId={user?.id} onRemove={async (uid) => { await removeMember(room.id, uid); refreshMembers() }} />
      {isOwner && <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} target={{ type: 'room', id: room.id, title: room.name }} />}

      <Modal open={!!viewer} onClose={() => setViewer(null)} wide title={viewer ? `By ${displayName(memberMap.get(viewer.uploader_id)?.profile)}` : ''}>
        {viewer && <FullPhoto path={viewer.storage_path} />}
        {viewer && (viewer.uploader_id === user?.id || isOwner) && (
          <div className="mt-4 flex justify-end">
            <Button variant="danger" size="sm" onClick={async () => {
              try { await deleteRoomPhoto(viewer); setPhotos((xs) => xs.filter((x) => x.id !== viewer.id)); setViewer(null) } catch (e) { toast('error', errorMessage(e)) }
            }}><Trash2 className="h-4 w-4" /> Remove photo</Button>
          </div>
        )}
      </Modal>

      <ConfirmModal open={confirm === 'delete'} onClose={() => setConfirm(null)} title="Delete this room?"
        body="All photos in the room are permanently deleted for everyone, and invite and share links stop working. Strips members already saved stay in their galleries, though photos from this room will no longer load in them."
        onConfirm={async () => { try { await deleteRoom(room.id); navigate('/rooms') } catch (e) { toast('error', errorMessage(e)) } }} />
      <ConfirmModal open={confirm === 'leave'} onClose={() => setConfirm(null)} title="Leave this room?" confirmLabel="Leave"
        body="You’ll lose access to the shared photos. Your uploads stay in the room unless the owner removes them."
        onConfirm={async () => { try { await removeMember(room.id, user!.id); navigate('/rooms') } catch (e) { toast('error', errorMessage(e)) } }} />
    </div>
  )
}

function FullPhoto({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { resolvePaths('room-photos', [path]).then((u) => setUrl(u[path] ?? null)) }, [path])
  return url ? <img src={url} alt="" className="w-full rounded-xl" /> : <Spinner />
}

function InviteModal({ open, onClose, room, setRoom, members, online, isOwner, meId, onRemove }: {
  open: boolean; onClose: () => void; room: Room; setRoom: (r: Room) => void; members: RoomMember[]; online: Set<string>; isOwner: boolean; meId?: string
  onRemove: (userId: string) => Promise<void>
}) {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const url = inviteUrl(room.invite_code)
  const set = async (patch: Partial<Room>) => {
    try { await updateRoom(room.id, patch); setRoom({ ...room, ...patch }) } catch (e) { toast('error', errorMessage(e)) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Invite friends" wide>
      <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
        <div>
          <QrImage text={url} label="Room invite QR code" />
          <p className="mt-2 text-center text-xs text-ink-3">Scan to join — sign-in required</p>
        </div>
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2.5"><span className="truncate font-mono text-sm">{url}</span></div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy invite'}
            </Button>
            {'share' in navigator && <Button size="sm" variant="outline" onClick={() => navigator.share({ title: room.name, text: `Join my SNAPROOM booth “${room.name}”`, url }).catch(() => {})}><Share2 className="h-4 w-4" /> Send…</Button>}
            {isOwner && <Button size="sm" variant="ghost" onClick={async () => {
              if (!window.confirm('Reset the invite? The current link and QR code will stop working.')) return
              try { const code = await resetInvite(room.id); setRoom({ ...room, invite_code: code }); toast('success', 'New invite link created') } catch (e) { toast('error', errorMessage(e)) }
            }}><RefreshCw className="h-4 w-4" /> Reset link</Button>}
          </div>
          {isOwner && (
            <div className="rounded-2xl bg-paper p-3">
              <Toggle checked={room.is_locked} onChange={(v) => set({ is_locked: v })} label={<span className="inline-flex items-center gap-1.5">{room.is_locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />} Lock room</span>} hint="No one new can join, even with the link." />
              <Toggle checked={room.members_can_upload} onChange={(v) => set({ members_can_upload: v })} label="Members can add photos" hint="Turn off to make the roll read-only for others." />
            </div>
          )}
        </div>
      </div>
      <div className="mt-8">
        <div className="label-mono mb-3">Members · {members.length}/{room.max_members}</div>
        <ul className="divide-y divide-line/70">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3 py-2.5">
              <div className="relative">
                <Avatar url={avatarUrl(m.profile?.avatar_path)} name={displayName(m.profile)} size={36} />
                {online.has(m.user_id) && <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#5fb36b] ring-2 ring-card" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{displayName(m.profile)} {m.user_id === meId && <span className="text-ink-3">(you)</span>}</div>
                <div className="text-xs text-ink-3">@{m.profile?.username} · joined {timeAgo(m.joined_at)}</div>
              </div>
              {m.role === 'owner' ? <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-3"><Crown className="h-3.5 w-3.5 text-butter" /> Owner</span> : isOwner && (
                <Button size="sm" variant="ghost" onClick={async () => { if (window.confirm(`Remove ${displayName(m.profile)} from the room?`)) { try { await onRemove(m.user_id) } catch (e) { toast('error', errorMessage(e)) } } }}>
                  <UserMinus className="h-4 w-4" /> Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
