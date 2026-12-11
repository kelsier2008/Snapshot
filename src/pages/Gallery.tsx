import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { Camera, Copy, Download, Heart, Image as ImageIcon, LayoutTemplate, MoreHorizontal, Pencil, QrCode, Sparkles, Trash2, Users, Globe, Link2, Ban, ExternalLink, Send, UserRound, EyeOff } from 'lucide-react'
import {
  Button, ButtonLink, ConfirmModal, EmptyState, Modal, PageHeader, Segmented, Spinner, timeAgo, useToast,
} from '../components/ui'
import { ShareDialog } from '../components/ShareDialog'
import {
  deletePhoto, deleteProject, deleteTemplate, duplicateProject, duplicateTemplate, listFavoriteTemplates, listMyRooms,
  listPhotos, listProjects, listShareLinks, listTemplates, renameTemplate, revokeShareLink, shareUrl, updateProject, listMyPublished,
} from '../lib/api'
import { resolvePath, resolvePaths, downloadBlob, safeFilename } from '../lib/images'
import { errorMessage, supabase } from '../lib/supabase'
import { useAuth, displayName } from '../lib/auth'
import { getTheme } from '../lib/themes'
import type { CommunityTemplate, CustomTemplate, PhotoProject, PhotoRow, Room, SharedLink } from '../lib/types'
import { TemplatePreviewImg } from './EditorPages'
import { CommunityCard } from './Community'
import { PublishDialog } from '../components/PublishDialog'
import { SendToFriendModal } from '../components/friends'
import { setOnProfile } from '../lib/friends'

type ProjectItem = Omit<PhotoProject, 'design'>

function useSigned(bucket: string, paths: (string | null)[]) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = paths.filter(Boolean).join('|')
  useEffect(() => {
    const ps = paths.filter((p): p is string => !!p)
    if (ps.length) resolvePaths(bucket, ps).then(setUrls).catch(() => {})
  }, [bucket, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return urls
}

async function downloadPath(bucket: string, path: string, name: string) {
  const { data, error } = await supabase.storage.from(bucket).download(path)
  if (error || !data) throw error ?? new Error('Download failed')
  downloadBlob(data, name)
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
export function DashboardPage() {
  const { profile } = useAuth()
  const [recent, setRecent] = useState<ProjectItem[] | null>(null)
  const [rooms, setRooms] = useState<(Room & { member_count: number })[]>([])
  useEffect(() => {
    listProjects({ pageSize: 6 }).then((r) => setRecent(r.items)).catch(() => setRecent([]))
    listMyRooms().then(setRooms).catch(() => {})
  }, [])
  const thumbs = useSigned('exports', (recent ?? []).map((p) => p.thumb_path))
  const hour = new Date().getHours()
  return (
    <div>
      <PageHeader eyebrow={new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        title={<>{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, <span className="italic">{displayName(profile).split(' ')[0]}</span></>} />

      <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <Link to="/booth" className="group relative overflow-hidden rounded-3xl bg-booth p-7 text-paper shadow-lift">
          <div aria-hidden className="absolute inset-0 opacity-40" style={{ backgroundImage: 'repeating-linear-gradient(90deg, #5a1a12 0 18px, #7a2418 18px 36px)', maskImage: 'linear-gradient(to left, black, transparent 70%)' }} />
          <div className="relative">
            <div className="mb-14 inline-block rounded border-2 border-red px-2.5 py-0.5 font-display text-xs font-black tracking-[0.35em] text-red">PHOTOS</div>
            <h2 className="font-display text-3xl font-semibold">Step into the booth</h2>
            <p className="mt-1 max-w-sm text-paper/60">Choose a theme, strike a pose, and get your strip in seconds.</p>
            <span className="mt-5 inline-flex items-center gap-2 rounded-full bg-red px-5 py-2.5 text-sm font-medium transition group-hover:bg-red-deep"><Camera className="h-4 w-4" /> Start a session</span>
          </div>
        </Link>
        <div className="grid gap-4">
          <Link to="/create" className="group flex items-center gap-4 rounded-3xl bg-card p-5 shadow-print transition hover:shadow-lift">
            <div className="grid h-14 w-12 rotate-[-4deg] place-items-center rounded-md border-2 border-dashed border-ink/30 bg-paper text-ink-3 transition group-hover:rotate-0"><Sparkles className="h-5 w-5" /></div>
            <div><h3 className="font-display text-xl font-semibold">Create your own booth</h3><p className="text-sm text-ink-3">Blank canvas, freeform frames</p></div>
          </Link>
          <Link to="/rooms" className="group flex items-center gap-4 rounded-3xl bg-card p-5 shadow-print transition hover:shadow-lift">
            <div className="flex -space-x-3">{['bg-butter', 'bg-blush', 'bg-sky'].map((c, i) => <span key={i} className={clsx('h-10 w-10 rounded-full ring-2 ring-card', c)} />)}</div>
            <div><h3 className="font-display text-xl font-semibold">Shared booth</h3><p className="text-sm text-ink-3">Shoot together from different cities</p></div>
          </Link>
        </div>
      </div>

      <section className="mt-14">
        <div className="mb-4 flex items-end justify-between">
          <h2 className="font-display text-2xl font-semibold">Recent creations</h2>
          <Link to="/gallery" className="text-sm font-medium text-ink-3 hover:text-ink">Open gallery →</Link>
        </div>
        {recent === null ? <Spinner /> : recent.length === 0 ? (
          <EmptyState icon={<ImageIcon className="h-6 w-6" />} title="Your gallery is waiting" body="Strips you save land here — private to you unless you share them." action={<ButtonLink to="/booth" variant="primary">Make your first strip</ButtonLink>} />
        ) : (
          <div className="flex gap-5 overflow-x-auto pb-4 scroll-thin">
            {recent.map((p, i) => (
              <Link key={p.id} to={`/edit/${p.id}`} className={clsx('shrink-0 bg-card p-2.5 pb-4 shadow-print transition hover:-translate-y-1 hover:shadow-lift', i % 2 ? 'rotate-[1.5deg]' : 'rotate-[-1.5deg]')}>
                <div className="flex h-56 w-40 items-center justify-center overflow-hidden bg-paper-2">
                  {thumbs[p.thumb_path ?? ''] ? <img src={thumbs[p.thumb_path!]} alt={p.title} className="max-h-full max-w-full" /> : <ImageIcon className="h-6 w-6 text-ink-3" />}
                </div>
                <div className="mt-2 w-40 truncate font-hand text-xl">{p.title}</div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {rooms.length > 0 && (
        <section className="mt-12">
          <div className="mb-4 flex items-end justify-between">
            <h2 className="font-display text-2xl font-semibold">Your rooms</h2>
            <Link to="/rooms" className="text-sm font-medium text-ink-3 hover:text-ink">All rooms →</Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.slice(0, 3).map((r) => (
              <Link key={r.id} to={`/rooms/${r.id}`} className="flex items-center gap-3 rounded-2xl bg-card p-4 shadow-print hover:shadow-lift">
                <Users className="h-5 w-5 text-ink-3" />
                <div className="min-w-0"><div className="truncate font-medium">{r.name}</div><div className="text-xs text-ink-3">{r.member_count} member{r.member_count === 1 ? '' : 's'}</div></div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Gallery
// ---------------------------------------------------------------------------
type GalleryTab = 'creations' | 'photos' | 'templates' | 'favorites' | 'links'

export function GalleryPage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as GalleryTab) || 'creations'
  return (
    <div>
      <PageHeader eyebrow="Private gallery" title="Your memories" actions={<ButtonLink to="/booth" variant="primary"><Camera className="h-4 w-4" /> New strip</ButtonLink>}>
        Everything here is private to you. Nothing is visible to anyone else unless you share it.
      </PageHeader>
      <div className="-mx-4 mb-8 overflow-x-auto px-4">
        <Segmented value={tab} onChange={(v) => setParams({ tab: v })} options={[
          { value: 'creations', label: 'Creations' }, { value: 'photos', label: 'Photos' }, { value: 'templates', label: 'My templates' },
          { value: 'favorites', label: 'Favourites' }, { value: 'links', label: 'Shared links' },
        ]} />
      </div>
      {tab === 'creations' && <CreationsTab />}
      {tab === 'photos' && <PhotosTab />}
      {tab === 'templates' && <TemplatesTab />}
      {tab === 'favorites' && <FavoritesTab />}
      {tab === 'links' && <LinksTab />}
    </div>
  )
}

function CreationsTab() {
  const toast = useToast()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<'all' | 'favorites' | 'strip' | 'custom' | 'room'>('all')
  const [items, setItems] = useState<ProjectItem[]>([])
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [toDelete, setToDelete] = useState<ProjectItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [sharing, setSharing] = useState<ProjectItem | null>(null)
  const [renaming, setRenaming] = useState<ProjectItem | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [sendTo, setSendTo] = useState<ProjectItem | null>(null)
  const toggleProfile = async (p: ProjectItem) => {
    if (!p.export_path) return toast('info', 'Open this creation and save it first')
    const on = !p.on_profile
    patch(p.id, { on_profile: on })
    try { await setOnProfile(p.id, on); toast('success', on ? 'Shown on your profile' : 'Removed from your profile') }
    catch (e) { patch(p.id, { on_profile: !on }); toast('error', errorMessage(e)) }
  }

  const load = useCallback(async (p: number, reset: boolean) => {
    setLoading(true)
    try {
      const r = await listProjects({ page: p, favorites: filter === 'favorites', kind: filter === 'favorites' || filter === 'all' ? 'all' : filter })
      setItems((cur) => (reset ? r.items : [...cur, ...r.items])); setTotal(r.total); setPage(p)
    } catch (e) { toast('error', errorMessage(e)) } finally { setLoading(false) }
  }, [filter, toast])
  useEffect(() => { load(0, true) }, [load])
  const thumbs = useSigned('exports', items.map((p) => p.thumb_path))

  const patch = (id: string, changes: Partial<ProjectItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...changes } : x)))

  return (
    <>
      <div className="mb-6 flex flex-wrap gap-2">
        {(['all', 'favorites', 'strip', 'custom', 'room'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={clsx('rounded-full border px-3.5 py-1.5 text-sm', filter === f ? 'border-ink bg-ink text-paper' : 'border-line bg-card text-ink-2')}>
            {{ all: 'All', favorites: '♥ Favourites', strip: 'Photo strips', custom: 'Custom booths', room: 'Shared rooms' }[f]}
          </button>
        ))}
      </div>
      {loading && items.length === 0 ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={<ImageIcon className="h-6 w-6" />} title={filter === 'favorites' ? 'No favourites yet' : 'No creations yet'}
          body={filter === 'favorites' ? 'Tap the heart on a creation to keep it here.' : 'Save a strip from the booth or the creator and it will appear here.'}
          action={<ButtonLink to="/booth" variant="primary">Open the booth</ButtonLink>} />
      ) : (
        <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((p) => (
            <article key={p.id} className="group relative">
              <Link to={`/edit/${p.id}`} className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-2xl bg-card p-3 shadow-print transition group-hover:-translate-y-1 group-hover:shadow-lift">
                {thumbs[p.thumb_path ?? ''] ? <img src={thumbs[p.thumb_path!]} alt={p.title} loading="lazy" className="max-h-full max-w-full" /> : <ImageIcon className="h-6 w-6 text-ink-3" />}
              </Link>
              <button aria-label={p.is_favorite ? 'Unfavourite' : 'Favourite'} onClick={async () => { patch(p.id, { is_favorite: !p.is_favorite }); await updateProject(p.id, { is_favorite: !p.is_favorite }).catch(() => patch(p.id, { is_favorite: p.is_favorite })) }}
                className="absolute right-2 top-2 rounded-full bg-card/90 p-2 shadow-print">
                <Heart className={clsx('h-4 w-4', p.is_favorite ? 'fill-red text-red' : 'text-ink-3')} />
              </button>
              {p.on_profile && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-butter px-2 py-1 text-[11px] font-medium shadow-print" title="Visible on your profile"><UserRound className="h-3 w-3" /> On profile</span>}
              <div className="mt-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate font-medium">{p.title}</h3>
                  <p className="text-xs text-ink-3">{p.kind === 'custom' ? 'Custom booth' : p.kind === 'room' ? 'Shared room' : getTheme(p.theme_id).name} · {p.photo_count} photos · {timeAgo(p.created_at)}</p>
                </div>
                <div className="relative">
                  <button className="rounded-full p-1.5 hover:bg-ink/5" aria-label="More" onClick={() => setMenu(menu === p.id ? null : p.id)}><MoreHorizontal className="h-4 w-4" /></button>
                  {menu === p.id && (
                    <div className="absolute right-0 z-20 mt-1 w-56 rounded-2xl border border-line bg-card p-1.5 shadow-lift" onMouseLeave={() => setMenu(null)}>
                      {[
                        { icon: Pencil, label: 'Edit', run: () => navigate(`/edit/${p.id}`) },
                        { icon: Send, label: 'Send to a friend', run: () => (p.export_path ? setSendTo(p) : toast('info', 'Open this creation and save it first')) },
                        { icon: p.on_profile ? EyeOff : UserRound, label: p.on_profile ? 'Hide from my profile' : 'Show on my profile', run: () => toggleProfile(p) },
                        { icon: QrCode, label: 'Share via QR', run: () => setSharing(p) },
                        { icon: Download, label: 'Download PNG', run: () => p.export_path && downloadPath('exports', p.export_path, `${safeFilename(p.title)}.png`) },
                        { icon: Pencil, label: 'Rename', run: () => setRenaming(p) },
                        { icon: Copy, label: 'Duplicate', run: async () => { await duplicateProject(p.id); toast('success', 'Duplicated'); load(0, true) } },
                        { icon: Trash2, label: 'Delete', run: () => setToDelete(p), danger: true },
                      ].map((m) => (
                        <button key={m.label} onClick={async () => { setMenu(null); try { await m.run() } catch (e) { toast('error', errorMessage(e)) } }}
                          className={clsx('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm hover:bg-paper', m.danger && 'text-red')}>
                          <m.icon className="h-4 w-4" /> {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {items.length < total && <div className="mt-10 text-center"><Button variant="outline" loading={loading} onClick={() => load(page + 1, false)}>Load more</Button></div>}

      <ConfirmModal open={!!toDelete} onClose={() => setToDelete(null)} loading={deleting} title="Delete this creation?"
        body={<>“{toDelete?.title}” and the photos saved with it will be permanently deleted. Any share links stop working.</>}
        onConfirm={async () => {
          if (!toDelete) return
          setDeleting(true)
          try { await deleteProject(toDelete.id); setItems((xs) => xs.filter((x) => x.id !== toDelete.id)); toast('success', 'Deleted') }
          catch (e) { toast('error', errorMessage(e)) } finally { setDeleting(false); setToDelete(null) }
        }} />
      {sharing && <ShareDialog open onClose={() => setSharing(null)} target={{ type: 'project', id: sharing.id, title: sharing.title }} />}
      <SendToFriendModal open={!!sendTo} onClose={() => setSendTo(null)} project={sendTo} />
      <RenameModal item={renaming} onClose={() => setRenaming(null)} onSave={async (title) => { await updateProject(renaming!.id, { title }); patch(renaming!.id, { title }) }} />
    </>
  )
}

function RenameModal({ item, onClose, onSave }: { item: { title?: string; name?: string } | null; onClose: () => void; onSave: (v: string) => Promise<void> }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  useEffect(() => { if (item) setValue(item.title ?? item.name ?? '') }, [item])
  return (
    <Modal open={!!item} onClose={onClose} title="Rename">
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onSave(value.trim()); onClose() } catch (err) { toast('error', errorMessage(err)) } finally { setBusy(false) } }}>
        <input className="field" value={value} maxLength={80} onChange={(e) => setValue(e.target.value)} />
        <div className="mt-5 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!value.trim()}>Save</Button></div>
      </form>
    </Modal>
  )
}

function PhotosTab() {
  const toast = useToast()
  const [items, setItems] = useState<PhotoRow[]>([])
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [viewing, setViewing] = useState<PhotoRow | null>(null)
  const [viewUrl, setViewUrl] = useState<string | null>(null)
  const load = useCallback(async (p: number) => {
    setLoading(true)
    try { const r = await listPhotos(p); setItems((c) => (p === 0 ? r.items : [...c, ...r.items])); setTotal(r.total); setPage(p) }
    catch (e) { toast('error', errorMessage(e)) } finally { setLoading(false) }
  }, [toast])
  useEffect(() => { load(0) }, [load])
  const thumbs = useSigned('photos', items.map((p) => p.thumb_path ?? p.storage_path))
  useEffect(() => { setViewUrl(null); if (viewing) resolvePath('photos', viewing.storage_path).then(setViewUrl) }, [viewing])
  if (loading && !items.length) return <Spinner />
  if (!items.length) return <EmptyState icon={<Camera className="h-6 w-6" />} title="No saved photos" body="Individual photos from your saved strips appear here." />
  return (
    <>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {items.map((p) => (
          <button key={p.id} onClick={() => setViewing(p)} className="aspect-square overflow-hidden rounded-xl bg-paper-2">
            {thumbs[p.thumb_path ?? p.storage_path] && <img src={thumbs[p.thumb_path ?? p.storage_path]} alt="" loading="lazy" className="h-full w-full object-cover transition hover:scale-105" />}
          </button>
        ))}
      </div>
      {items.length < total && <div className="mt-8 text-center"><Button variant="outline" loading={loading} onClick={() => load(page + 1)}>Load more</Button></div>}
      <Modal open={!!viewing} onClose={() => setViewing(null)} wide title={viewing ? new Date(viewing.created_at).toLocaleString() : ''}>
        {viewUrl ? <img src={viewUrl} alt="" className="w-full rounded-xl" /> : <Spinner />}
        <div className="mt-4 flex justify-between">
          <Button variant="danger" size="sm" onClick={async () => {
            if (!viewing || !window.confirm('Delete this photo permanently? Creations using it will show an empty frame.')) return
            try { await deletePhoto(viewing); setItems((xs) => xs.filter((x) => x.id !== viewing.id)); setViewing(null); toast('success', 'Photo deleted') } catch (e) { toast('error', errorMessage(e)) }
          }}><Trash2 className="h-4 w-4" /> Delete</Button>
          <Button size="sm" onClick={() => viewing && downloadPath('photos', viewing.storage_path, `snaproom-photo-${viewing.id.slice(0, 8)}.jpg`)}><Download className="h-4 w-4" /> Download</Button>
        </div>
      </Modal>
    </>
  )
}

function TemplatesTab() {
  const toast = useToast()
  const navigate = useNavigate()
  const [items, setItems] = useState<CustomTemplate[] | null>(null)
  const [published, setPublished] = useState<CommunityTemplate[]>([])
  const [renaming, setRenaming] = useState<CustomTemplate | null>(null)
  const [publishing, setPublishing] = useState<CustomTemplate | null>(null)
  const load = () => { listTemplates().then(setItems).catch((e) => { toast('error', errorMessage(e)); setItems([]) }); listMyPublished().then(setPublished).catch(() => {}) }
  useEffect(load, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!items) return <Spinner />
  return (
    <>
      {items.length === 0 ? (
        <EmptyState icon={<LayoutTemplate className="h-6 w-6" />} title="No templates yet" body="In the editor, choose “Save as My Template” to reuse a design with new photos — or grab one from the community."
          action={<div className="flex gap-2"><ButtonLink to="/create" variant="primary">Create a booth</ButtonLink><ButtonLink to="/community" variant="outline">Browse community</ButtonLink></div>} />
      ) : (
        <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((t) => (
            <article key={t.id}>
              <button onClick={() => navigate(`/templates/${t.id}/edit`)} className="block w-full overflow-hidden rounded-2xl bg-card p-3 shadow-print transition hover:-translate-y-1 hover:shadow-lift">
                <TemplatePreviewImg path={t.preview_path} alt={t.name} className="mx-auto aspect-[3/4] w-full object-contain" />
              </button>
              <h3 className="mt-3 truncate font-medium">{t.name}</h3>
              <p className="text-xs text-ink-3">{t.source_community_id ? 'From community · ' : ''}Updated {timeAgo(t.updated_at)}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                <Button size="sm" variant="primary" onClick={() => navigate(`/booth?template=${t.id}`)}><Camera className="h-3.5 w-3.5" /> Use</Button>
                <Button size="sm" variant="outline" onClick={() => navigate(`/templates/${t.id}/edit`)}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button size="sm" variant="ghost" title="Publish" onClick={() => setPublishing(t)}><Globe className="h-3.5 w-3.5" /></Button>
                <Button size="sm" variant="ghost" title="Duplicate" onClick={async () => { await duplicateTemplate(t); load(); toast('success', 'Duplicated') }}><Copy className="h-3.5 w-3.5" /></Button>
                <Button size="sm" variant="ghost" title="Rename" onClick={() => setRenaming(t)}>Aa</Button>
                <Button size="sm" variant="ghost" title="Delete" onClick={async () => {
                  if (!window.confirm(`Delete template “${t.name}”? Published community copies are not affected.`)) return
                  await deleteTemplate(t); setItems((xs) => xs?.filter((x) => x.id !== t.id) ?? null)
                }}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            </article>
          ))}
        </div>
      )}
      {published.length > 0 && (
        <section className="mt-14">
          <h2 className="mb-4 font-display text-2xl font-semibold">Published by you</h2>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
            {published.map((t) => <CommunityCard key={t.id} t={t} />)}
          </div>
        </section>
      )}
      <RenameModal item={renaming} onClose={() => setRenaming(null)} onSave={async (name) => { await renameTemplate(renaming!.id, name); load() }} />
      {publishing && (
        <PublishDialog open onClose={() => setPublishing(null)} doc={publishing.design} defaultName={publishing.name} sourceTemplateId={publishing.id}
          makePreview={async () => {
            if (!publishing.preview_path) throw new Error('No preview')
            const { data } = await supabase.storage.from('exports').download(publishing.preview_path)
            if (!data) throw new Error('No preview')
            return data
          }} />
      )}
    </>
  )
}

function FavoritesTab() {
  const [items, setItems] = useState<CommunityTemplate[] | null>(null)
  useEffect(() => { listFavoriteTemplates().then(setItems).catch(() => setItems([])) }, [])
  if (!items) return <Spinner />
  if (!items.length) return <EmptyState icon={<Heart className="h-6 w-6" />} title="No favourite templates" body="Tap the heart on community templates you love." action={<ButtonLink to="/community" variant="primary">Explore community</ButtonLink>} />
  return <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">{items.map((t) => <CommunityCard key={t.id} t={t} />)}</div>
}

function LinksTab() {
  const toast = useToast()
  const [links, setLinks] = useState<SharedLink[] | null>(null)
  const load = () => listShareLinks().then(setLinks).catch(() => setLinks([]))
  useEffect(() => { load() }, [])
  if (!links) return <Spinner />
  if (!links.length) return <EmptyState icon={<Link2 className="h-6 w-6" />} title="Nothing shared" body="Links and QR codes you create appear here so you can turn them off any time." />
  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-print">
      {links.map((l) => {
        const active = !l.revoked_at && !(l.expires_at && new Date(l.expires_at) < new Date())
        return (
          <div key={l.id} className="flex flex-wrap items-center gap-3 border-b border-line/70 px-5 py-4 last:border-0">
            <span className={clsx('h-2.5 w-2.5 rounded-full', active ? 'bg-sage' : 'bg-ink/20')} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{l.target_type === 'room' ? 'Room gallery' : 'Creation'} · {l.access === 'public' ? 'Anyone with link' : 'Members only'}{l.allow_download ? ' · downloads on' : ''}</div>
              <div className="text-xs text-ink-3">Created {timeAgo(l.created_at)} · {l.view_count} views · {l.revoked_at ? 'turned off' : l.expires_at ? `expires ${new Date(l.expires_at).toLocaleDateString()}` : 'no expiry'}</div>
            </div>
            {active && <a href={shareUrl(l.token)} target="_blank" rel="noreferrer" className="rounded-full p-2 hover:bg-ink/5" title="Open"><ExternalLink className="h-4 w-4" /></a>}
            {active && <Button size="sm" variant="danger" onClick={async () => { await revokeShareLink(l.id); toast('success', 'Link turned off'); load() }}><Ban className="h-4 w-4" /> Turn off</Button>}
          </div>
        )
      })}
    </div>
  )
}
