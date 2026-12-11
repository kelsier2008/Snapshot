/* A conversation's memory wall: every shared photo, Polaroid and strip, plus albums, pins and captions. Members only. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import clsx from 'clsx'
import { motion } from 'framer-motion'
import { ArrowLeft, FolderPlus, ImagePlus, Pin, PinOff, Trash2, Download, MessageSquare, Pencil, Bookmark, MessageCircleQuestion } from 'lucide-react'
import { Button, ConfirmModal, EmptyState, Modal, Segmented, Spinner, useToast } from '../components/ui'
import { useAuth, displayName } from '../lib/auth'
import { errorMessage } from '../lib/supabase'
import { useConversationChannel } from '../lib/messaging'
import {
  addWallPhoto, createAlbum, deleteAlbum, deleteWallItem, getConversation, listAlbums, listDailyHistory, listMembers, listSaved, listWall,
  personName, previewText, renameAlbum, updateWallItem,
  type Album, type Conversation, type DailyAnswer, type Member, type Message, type WallItem,
} from '../lib/messages'
import { MediaImage, useMediaUrls } from '../components/messages/parts'

type Tab = 'wall' | 'pinned' | 'albums' | 'daily' | 'favourites'

function monthLabel(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

function WallCard({ item, names, onOpen, i }: { item: WallItem; names: Map<string, string>; onOpen: () => void; i: number }) {
  const tilt = ((item.id.charCodeAt(0) + i) % 5) - 2
  return (
    <motion.button type="button" onClick={onOpen} whileHover={{ rotate: 0, y: -3 }} style={{ rotate: tilt * 0.7 }}
      className="group relative mb-5 block w-full break-inside-avoid bg-card p-2 pb-3 text-left shadow-print transition-shadow hover:shadow-lift" data-testid="wall-item">
      {/* washi tape */}
      <span aria-hidden className="absolute -top-2.5 left-1/2 h-5 w-16 -translate-x-1/2 rotate-[-3deg] bg-butter/70 shadow-sm" style={{ clipPath: 'polygon(4% 0,100% 6%,96% 100%,0 94%)' }} />
      {item.pinned && <Pin className="absolute right-2 top-2 z-10 h-4 w-4 rotate-12 fill-red text-red drop-shadow" aria-label="Pinned" />}
      <MediaImage path={item.path} alt={item.caption || 'Memory'} develop className="w-full" />
      <p className="mt-2 line-clamp-2 min-h-[1.5rem] font-hand text-lg leading-tight">{item.caption || <span className="text-ink-3/60">no caption</span>}</p>
      <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-3">
        {new Date(`${item.memory_date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · {names.get(item.added_by) ?? 'someone'}
      </p>
    </motion.button>
  )
}

export function MemoryWallPage() {
  const { id = '' } = useParams()
  const { user, profile } = useAuth()
  const me = user!.id
  const toast = useToast()
  const [conv, setConv] = useState<Conversation | null | undefined>(undefined)
  const [members, setMembers] = useState<Member[]>([])
  const [items, setItems] = useState<WallItem[] | null>(null)
  const [albums, setAlbums] = useState<Album[]>([])
  const [tab, setTab] = useState<Tab>('wall')
  const [album, setAlbum] = useState<string | null>(null)
  const [open, setOpen] = useState<WallItem | null>(null)
  const [adding, setAdding] = useState<File[] | null>(null)
  const [daily, setDaily] = useState<(DailyAnswer & { prompt?: string })[] | null>(null)
  const [favs, setFavs] = useState<Message[] | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const [c, mem, w, a] = await Promise.all([getConversation(id), listMembers(id), listWall(id), listAlbums(id)])
      setConv(c); setMembers(mem); setItems(w); setAlbums(a)
    } catch (e) { toast('error', errorMessage(e)); setConv(null) }
  }, [id, toast])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (tab === 'daily' && daily === null) listDailyHistory(id).then(setDaily).catch(() => setDaily([]))
    if (tab === 'favourites' && favs === null) listSaved(id).then(setFavs).catch(() => setFavs([]))
  }, [tab, id, daily, favs])
  useConversationChannel(conv ? id : null, { id: me, name: displayName(profile) }, {
    onWall: () => { listWall(id).then(setItems).catch(() => {}); listAlbums(id).then(setAlbums).catch(() => {}) },
    onDaily: () => setDaily(null),
    onResync: load,
  })

  const names = useMemo(() => new Map(members.map((m) => [m.user_id, m.user_id === me ? 'you' : personName(m.profile)])), [members, me])
  const myRole = members.find((m) => m.user_id === me)?.role
  const isAdmin = conv?.kind === 'group' && (myRole === 'owner' || myRole === 'admin')
  const title = conv?.kind === 'group' ? conv.title : personName(members.find((m) => m.user_id !== me)?.profile)

  const shown = useMemo(() => {
    let list = items ?? []
    if (tab === 'pinned') list = list.filter((i) => i.pinned)
    if (tab === 'albums' && album) list = list.filter((i) => i.album_id === album)
    return list
  }, [items, tab, album])
  const groups = useMemo(() => {
    const g: { label: string; items: WallItem[] }[] = []
    for (const it of shown) {
      const label = monthLabel(it.memory_date)
      if (g[g.length - 1]?.label !== label) g.push({ label, items: [] })
      g[g.length - 1].items.push(it)
    }
    return g
  }, [shown])
  const dailyPaths = useMemo(() => (daily ?? []).map((d) => d.photo_path), [daily])
  useMediaUrls(dailyPaths)

  if (conv === undefined) return <Spinner label="Opening the wall" />
  if (conv === null) return <EmptyState title="This memory wall isn’t available" body="Only people in the conversation can see its memories." action={<Link className="underline" to="/messages">Back to messages</Link>} />

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link to={`/messages/${id}`} className="mb-2 inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink"><ArrowLeft className="h-4 w-4" /> Back to the chat</Link>
          <p className="label-mono">Memory wall</p>
          <h1 className="font-display text-4xl font-semibold leading-tight">{title}</h1>
          <p className="mt-1 text-sm text-ink-3">Private to the {members.filter((m) => m.status === 'active').length} people in this conversation.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={async () => {
            const name = window.prompt('Name the new album')?.trim()
            if (!name) return
            try { const a = await createAlbum(id, name.slice(0, 40)); setAlbums((x) => [...x, a]); setTab('albums'); setAlbum(a.id) } catch (e) { toast('error', errorMessage(e)) }
          }}><FolderPlus className="h-4 w-4" /> New album</Button>
          <Button variant="primary" onClick={() => file.current?.click()}><ImagePlus className="h-4 w-4" /> Add photos</Button>
          <input ref={file} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []).slice(0, 20); e.target.value = ''; if (f.length) setAdding(f) }} />
        </div>
      </div>

      <Segmented value={tab} onChange={(v) => { setTab(v); setAlbum(null) }} className="mb-6" options={[
        { value: 'wall', label: 'Everything' }, { value: 'pinned', label: 'Pinned' }, { value: 'albums', label: 'Albums' },
        { value: 'daily', label: 'Daily answers' }, { value: 'favourites', label: 'My favourites' },
      ]} />

      {tab === 'albums' && (
        <div className="mb-6 flex flex-wrap gap-2">
          {albums.length === 0 && <p className="text-sm text-ink-3">No albums yet. Make one, then file memories into it from their detail view.</p>}
          {albums.map((a) => {
            const count = (items ?? []).filter((i) => i.album_id === a.id).length
            return (
              <div key={a.id} className={clsx('flex items-center gap-1 rounded-full border py-1 pl-3 pr-1 text-sm', album === a.id ? 'border-ink bg-ink text-paper' : 'border-line bg-card')}>
                <button type="button" onClick={() => setAlbum(album === a.id ? null : a.id)}>{a.name} <span className="opacity-60">· {count}</span></button>
                <button type="button" className="rounded-full p-1 hover:bg-ink/10" aria-label={`Rename ${a.name}`} onClick={async () => {
                  const name = window.prompt('Rename album', a.name)?.trim()
                  if (!name) return
                  try { await renameAlbum(a.id, name.slice(0, 40)); setAlbums((x) => x.map((y) => (y.id === a.id ? { ...y, name } : y))) } catch (e) { toast('error', errorMessage(e)) }
                }}><Pencil className="h-3 w-3" /></button>
                {(a.created_by === me || isAdmin) && (
                  <button type="button" className="rounded-full p-1 hover:bg-ink/10" aria-label={`Delete album ${a.name}`} onClick={async () => {
                    if (!window.confirm(`Delete the album “${a.name}”? The photos stay on the wall.`)) return
                    try { await deleteAlbum(a.id); setAlbums((x) => x.filter((y) => y.id !== a.id)); setAlbum(null); load() } catch (e) { toast('error', errorMessage(e)) }
                  }}><Trash2 className="h-3 w-3" /></button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {tab === 'daily' ? (
        daily === null ? <Spinner /> : daily.length === 0 ? <EmptyState icon={<MessageCircleQuestion className="h-6 w-6" />} title="No answers yet" body="Turn on the daily question in the chat’s menu. Answers collect here." /> : (
          <div className="columns-1 gap-5 sm:columns-2 lg:columns-3">
            {daily.map((a) => (
              <div key={a.id} className="mb-5 break-inside-avoid rounded-xl bg-card p-4 shadow-print">
                <p className="label-mono">{new Date(`${a.day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · {names.get(a.user_id) ?? 'someone'}</p>
                <p className="mt-1 font-display font-semibold">{a.prompt}</p>
                {a.photo_path && <MediaImage path={a.photo_path} alt="Answer photo" className="mt-2 rounded-lg" />}
                {a.body && <p className="mt-2 whitespace-pre-wrap font-hand text-xl leading-snug">{a.body}</p>}
              </div>
            ))}
          </div>
        )
      ) : tab === 'favourites' ? (
        favs === null ? <Spinner /> : favs.length === 0 ? <EmptyState icon={<Bookmark className="h-6 w-6" />} title="No favourites yet" body="Save any message in the chat with “Save to favourites”. Only you see this list." /> : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {favs.map((m) => (
              <li key={m.id} className="rounded-xl bg-card p-4 shadow-print">
                <p className="label-mono">{names.get(m.sender_id) ?? 'someone'} · {new Date(m.created_at).toLocaleDateString()}</p>
                {m.attachments.some((a) => a.kind === 'image') && <MediaImage path={m.attachments.find((a) => a.kind === 'image')!.path} alt="" className="mt-2 max-h-60 rounded-lg" />}
                <p className="mt-2 line-clamp-4 text-[15px]">{previewText(m.kind, m.body)}</p>
                <Link to={`/messages/${id}?m=${m.id}`} className="mt-2 inline-flex items-center gap-1 text-sm text-ink-3 underline"><MessageSquare className="h-3.5 w-3.5" /> Show in chat</Link>
              </li>
            ))}
          </ul>
        )
      ) : items === null ? <Spinner /> : shown.length === 0 ? (
        <EmptyState icon={<ImagePlus className="h-6 w-6" />} title={tab === 'pinned' ? 'Nothing pinned yet' : album ? 'This album is empty' : 'No memories yet'}
          body={tab === 'pinned' ? 'Open a memory and pin it to keep it at the top of your story.' : 'Photos, Polaroids and group strips you share in the chat appear here automatically. You can also add photos directly.'} />
      ) : (
        <>
          {tab === 'wall' && (items ?? []).some((i) => i.pinned) && (
            <section className="mb-10">
              <h2 className="mb-4 font-hand text-3xl">Pinned</h2>
              <div className="columns-2 gap-5 sm:columns-3 lg:columns-4">
                {(items ?? []).filter((i) => i.pinned).map((it, i) => <WallCard key={it.id} item={it} names={names} i={i} onOpen={() => setOpen(it)} />)}
              </div>
            </section>
          )}
          {groups.map((g) => (
            <section key={g.label} className="mb-10">
              <h2 className="mb-4 inline-block rotate-[-1deg] bg-butter/70 px-3 font-hand text-3xl">{g.label}</h2>
              <div className="columns-2 gap-5 sm:columns-3 lg:columns-4">
                {g.items.map((it, i) => <WallCard key={it.id} item={it} names={names} i={i} onOpen={() => setOpen(it)} />)}
              </div>
            </section>
          ))}
        </>
      )}

      <WallItemModal item={open} onClose={() => setOpen(null)} albums={albums} canDelete={!!open && (open.added_by === me || isAdmin)} names={names}
        onChanged={(next) => { setItems((x) => (x ?? []).map((i) => (i.id === next.id ? next : i))); setOpen(next) }}
        onDeleted={(gone) => { setItems((x) => (x ?? []).filter((i) => i.id !== gone.id)); setOpen(null) }} conversationId={id} />
      <AddPhotosModal files={adding} onClose={() => setAdding(null)} albums={albums} conversationId={id}
        onAdded={(it) => setItems((x) => [it, ...(x ?? [])].sort((a, b) => b.memory_date.localeCompare(a.memory_date) || b.created_at.localeCompare(a.created_at)))} />
    </div>
  )
}

function WallItemModal({ item, onClose, albums, canDelete, names, onChanged, onDeleted, conversationId }: {
  item: WallItem | null; onClose: () => void; albums: Album[]; canDelete: boolean; names: Map<string, string>
  onChanged: (i: WallItem) => void; onDeleted: (i: WallItem) => void; conversationId: string
}) {
  const toast = useToast()
  const [caption, setCaption] = useState('')
  const [confirm, setConfirm] = useState(false)
  const urls = useMediaUrls([item?.path])
  useEffect(() => { setCaption(item?.caption ?? '') }, [item])
  if (!item) return <Modal open={false} onClose={onClose}>{null}</Modal>
  const save = async (patch: Partial<Pick<WallItem, 'caption' | 'pinned' | 'album_id' | 'memory_date'>>) => {
    try { await updateWallItem(item.id, patch); onChanged({ ...item, ...patch }) } catch (e) { toast('error', errorMessage(e)) }
  }
  return (
    <Modal open={!!item} onClose={onClose} wide title={item.caption || 'Memory'}>
      <MediaImage path={item.path} alt={item.caption || 'Memory'} className="max-h-[56vh] w-full rounded-lg bg-paper-2 [&_img]:object-contain" />
      <p className="mt-2 text-xs text-ink-3">Added by {names.get(item.added_by) ?? 'someone'}{item.source === 'message' ? ' in the chat' : ''}</p>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); save({ caption: caption.trim().slice(0, 200) }) }}>
        <input className="field font-hand text-xl" maxLength={200} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Write a caption" aria-label="Caption" />
        <Button type="submit" variant="ink" disabled={caption.trim() === item.caption}>Save</Button>
      </form>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label-mono">Date</span>
          <input type="date" className="field mt-1" value={item.memory_date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => e.target.value && save({ memory_date: e.target.value })} />
        </label>
        <label className="block"><span className="label-mono">Album</span>
          <select className="field mt-1" value={item.album_id ?? ''} onChange={(e) => save({ album_id: e.target.value || null })}>
            <option value="">No album</option>
            {albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => save({ pinned: !item.pinned })}>{item.pinned ? <><PinOff className="h-4 w-4" /> Unpin</> : <><Pin className="h-4 w-4" /> Pin</>}</Button>
          {urls[item.path] && <a href={urls[item.path]} target="_blank" rel="noreferrer" download className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-card px-3.5 text-sm font-medium hover:border-ink"><Download className="h-4 w-4" /> Download</a>}
          {item.message_id && <Link to={`/messages/${conversationId}?m=${item.message_id}`} className="inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium hover:bg-ink/5"><MessageSquare className="h-4 w-4" /> In chat</Link>}
        </div>
        {canDelete && <Button variant="danger" size="sm" onClick={() => setConfirm(true)}><Trash2 className="h-4 w-4" /> Remove</Button>}
      </div>
      <ConfirmModal open={confirm} onClose={() => setConfirm(false)} title="Remove this memory?" confirmLabel="Remove"
        body={item.source === 'upload' ? 'The photo is deleted from the wall for everyone.' : 'It leaves the wall; the original message stays in the chat.'}
        onConfirm={async () => { try { await deleteWallItem(item); setConfirm(false); onDeleted(item) } catch (e) { toast('error', errorMessage(e)) } }} />
    </Modal>
  )
}

function AddPhotosModal({ files, onClose, albums, conversationId, onAdded }: { files: File[] | null; onClose: () => void; albums: Album[]; conversationId: string; onAdded: (i: WallItem) => void }) {
  const toast = useToast()
  const [caption, setCaption] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [albumId, setAlbumId] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(0)
  const previews = useMemo(() => (files ?? []).map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])
  useEffect(() => { if (files) { setCaption(''); setDone(0) } }, [files])
  return (
    <Modal open={!!files} onClose={() => !busy && onClose()} title={`Add ${files?.length ?? 0} photo${files?.length === 1 ? '' : 's'} to the wall`}>
      <div className="mb-3 flex gap-2 overflow-x-auto pb-1 scroll-thin">{previews.map((u) => <img key={u} src={u} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />)}</div>
      <input className="field font-hand text-xl" maxLength={200} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption (optional)" aria-label="Caption for the new photos" />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label-mono">Date</span><input type="date" className="field mt-1" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="block"><span className="label-mono">Album</span>
          <select className="field mt-1" value={albumId} onChange={(e) => setAlbumId(e.target.value)}>
            <option value="">No album</option>
            {albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-3 text-xs text-ink-3">Location data in photos is removed before upload. Only people in this conversation can see them.</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} onClick={async () => {
          setBusy(true)
          try {
            for (const f of files ?? []) { onAdded(await addWallPhoto(conversationId, f, { caption: caption.trim(), date, albumId: albumId || null })); setDone((n) => n + 1) }
            toast('success', 'Added to the memory wall')
            onClose()
          } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
        }}>{busy ? `Adding ${done + 1}/${files?.length ?? 0}` : 'Add to wall'}</Button>
      </div>
    </Modal>
  )
}
