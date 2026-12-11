import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import clsx from 'clsx'
import { Camera, Flag, Heart, Pencil, Search, Share2, Sparkles, Star, Trash2, EyeOff, Eye, ShieldAlert, Check, X } from 'lucide-react'
import { Avatar, Button, ButtonLink, EmptyState, Modal, PageHeader, Spinner, timeAgo, useToast } from '../components/ui'
import {
  avatarUrl, deleteCommunityTemplate, getCommunityTemplate, listCommunity, listReports, myFavoriteIds, reportTemplate, resolveReport,
  toggleFavorite, updateCommunityTemplate, copyCommunityTemplate, type FeedSort, type ReportRow,
} from '../lib/api'
import { errorMessage, supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { COMMUNITY_CATEGORIES, type CommunityCategory, type CommunityTemplate } from '../lib/types'
import { countPhotoSlots } from '../lib/design'

export function templateImg(path: string) {
  return supabase.storage.from('templates').getPublicUrl(path).data.publicUrl
}

export function CommunityCard({ t, favorite, onFavorite }: { t: CommunityTemplate; favorite?: boolean; onFavorite?: (on: boolean) => void }) {
  return (
    <article className="group">
      <Link to={`/community/${t.id}`} className="relative block overflow-hidden rounded-2xl bg-card p-3 shadow-print transition group-hover:-translate-y-1 group-hover:shadow-lift">
        <img src={templateImg(t.preview_path)} alt={t.name} loading="lazy" className="mx-auto aspect-[3/4] w-full object-contain" />
        {t.is_featured && <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-butter px-2 py-0.5 text-[11px] font-semibold"><Star className="h-3 w-3" /> Featured</span>}
      </Link>
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-medium">{t.name}</h3>
          <p className="flex items-center gap-1.5 text-xs text-ink-3">
            <Avatar url={avatarUrl(t.creator_avatar_path)} name={t.creator_name} size={16} />
            <span className="truncate">{t.creator_name}</span> · <span className="capitalize">{t.category}</span>
          </p>
        </div>
        {onFavorite && (
          <button onClick={() => onFavorite(!favorite)} aria-label={favorite ? 'Unfavourite' : 'Favourite'} className="flex items-center gap-1 rounded-full px-2 py-1 text-xs text-ink-3 hover:bg-ink/5">
            <Heart className={clsx('h-4 w-4', favorite && 'fill-red text-red')} /> {t.favorite_count}
          </button>
        )}
      </div>
    </article>
  )
}

const SORTS: { id: FeedSort; label: string }[] = [
  { id: 'trending', label: 'Trending' }, { id: 'featured', label: 'Featured' }, { id: 'recent', label: 'New' }, { id: 'popular', label: 'Popular' },
]

export function CommunityPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [sort, setSort] = useState<FeedSort>('trending')
  const [category, setCategory] = useState<CommunityCategory | 'all'>('all')
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<CommunityTemplate[] | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [favs, setFavs] = useState<Set<string>>(new Set())

  useEffect(() => { const t = setTimeout(() => setQ(search), 300); return () => clearTimeout(t) }, [search])
  useEffect(() => {
    setItems(null)
    listCommunity({ sort, category, search: q }).then((r) => { setItems(r.items); setTotal(r.total); setPage(0) }).catch((e) => { toast('error', errorMessage(e)); setItems([]) })
  }, [sort, category, q, toast])
  useEffect(() => { if (user) myFavoriteIds().then(setFavs).catch(() => {}) }, [user])

  const fav = async (t: CommunityTemplate, on: boolean) => {
    if (!user) return navigate('/login?next=/community')
    setFavs((s) => { const n = new Set(s); if (on) n.add(t.id); else n.delete(t.id); return n })
    setItems((xs) => xs?.map((x) => (x.id === t.id ? { ...x, favorite_count: x.favorite_count + (on ? 1 : -1) } : x)) ?? null)
    try { await toggleFavorite(t.id, on) } catch (e) { toast('error', errorMessage(e)) }
  }

  return (
    <div>
      <PageHeader eyebrow="Community templates" title={<>Booths made by <em className="font-normal">other snappers</em></>}
        actions={user ? <ButtonLink to="/create" variant="outline"><Sparkles className="h-4 w-4" /> Publish your own</ButtonLink> : undefined}>
        Pick a design, shoot your photos into it, make it yours. Using a template gives you your own copy — the creator’s original is never changed.
      </PageHeader>

      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input className="field !pl-10" placeholder="Search templates" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search templates" />
        </div>
        <div className="flex gap-1 rounded-full bg-paper-2 p-1">
          {SORTS.map((s) => (
            <button key={s.id} onClick={() => setSort(s.id)} className={clsx('rounded-full px-3.5 py-1.5 text-sm font-medium', sort === s.id ? 'bg-card shadow-print' : 'text-ink-3')}>{s.label}</button>
          ))}
        </div>
      </div>
      <div className="-mx-4 mb-8 flex gap-1.5 overflow-x-auto px-4 pb-1 scroll-thin">
        {(['all', ...COMMUNITY_CATEGORIES] as const).map((c) => (
          <button key={c} onClick={() => setCategory(c)} className={clsx('shrink-0 rounded-full border px-3.5 py-1.5 text-sm capitalize', category === c ? 'border-ink bg-ink text-paper' : 'border-line bg-card text-ink-2')}>{c}</button>
        ))}
      </div>

      {items === null ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={<Sparkles className="h-6 w-6" />} title={q ? 'No templates match' : sort === 'featured' ? 'Nothing featured yet' : 'No templates here yet'}
          body={q ? 'Try a different search or category.' : 'Be the first — design a booth and publish it from the editor.'}
          action={<ButtonLink to="/create" variant="primary">Create a booth</ButtonLink>} />
      ) : (
        <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((t) => <CommunityCard key={t.id} t={t} favorite={favs.has(t.id)} onFavorite={(on) => fav(t, on)} />)}
        </div>
      )}
      {items && items.length < total && (
        <div className="mt-10 text-center">
          <Button variant="outline" loading={loadingMore} onClick={async () => {
            setLoadingMore(true)
            try { const r = await listCommunity({ sort, category, search: q, page: page + 1 }); setItems((xs) => [...(xs ?? []), ...r.items]); setPage(page + 1) } finally { setLoadingMore(false) }
          }}>Load more</Button>
        </div>
      )}
    </div>
  )
}

export function CommunityTemplatePage() {
  const { id = '' } = useParams()
  const { user, profile } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [t, setT] = useState<CommunityTemplate | null | undefined>(undefined)
  const [fav, setFav] = useState(false)
  const [busy, setBusy] = useState<null | 'use' | 'customize'>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  useEffect(() => { getCommunityTemplate(id).then(setT).catch(() => setT(null)) }, [id])
  useEffect(() => { if (user) myFavoriteIds().then((s) => setFav(s.has(id))).catch(() => {}) }, [user, id])
  if (t === undefined) return <Spinner />
  if (!t) return <EmptyState title="Template not available" body="It may have been removed by its creator or by moderators." action={<ButtonLink to="/community">Back to community</ButtonLink>} />
  const mine = user?.id === t.creator_id
  const slots = countPhotoSlots(t.design)

  const use = async (then: 'use' | 'customize') => {
    if (!user) return navigate(`/login?next=/community/${id}`)
    setBusy(then)
    try {
      const copyId = await copyCommunityTemplate(t.id)
      toast('success', 'Added to My Templates')
      navigate(then === 'use' ? `/booth?template=${copyId}` : `/templates/${copyId}/edit`)
    } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(null) }
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_380px]">
      <div className="flex items-center justify-center rounded-3xl bg-paper-2 p-6 sm:p-12">
        <img src={templateImg(t.preview_path)} alt={t.name} className="max-h-[75dvh] w-auto rotate-[-1deg] shadow-lift" />
      </div>
      <div>
        <Link to="/community" className="label-mono hover:text-ink">← Community</Link>
        {t.status !== 'published' && <div className="mt-3 rounded-xl bg-butter/40 px-3 py-2 text-sm"><ShieldAlert className="mr-1 inline h-4 w-4" /> This template is {t.status} and not visible to others.</div>}
        <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight">{t.name}</h1>
        <div className="mt-3 flex items-center gap-2 text-sm text-ink-2">
          <Avatar url={avatarUrl(t.creator_avatar_path)} name={t.creator_name} size={28} />
          <span>by {t.creator_username
            ? <Link to={`/u/${encodeURIComponent(t.creator_username)}`} className="font-semibold underline-offset-4 hover:underline" data-testid="template-creator">{t.creator_name}</Link>
            : <strong>{t.creator_name}</strong>}{t.creator_username && <span className="text-ink-3"> @{t.creator_username}</span>}</span>
        </div>
        {t.description && <p className="mt-5 whitespace-pre-line text-[15px] text-ink-2">{t.description}</p>}
        <dl className="mt-6 grid grid-cols-3 gap-3 text-center">
          {[['Photos', slots], ['Uses', t.use_count], ['Favourites', t.favorite_count]].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-card p-3 shadow-print"><dd className="font-display text-2xl font-semibold">{v}</dd><dt className="label-mono">{k}</dt></div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-ink-3"><span className="capitalize">{t.category}</span> · published {timeAgo(t.published_at)}</p>
        <div className="mt-6 grid gap-2">
          <Button variant="primary" size="lg" loading={busy === 'use'} onClick={() => use('use')}><Camera className="h-5 w-5" /> Use this template</Button>
          <Button variant="outline" loading={busy === 'customize'} onClick={() => use('customize')}><Pencil className="h-4 w-4" /> Customize a copy</Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" onClick={async () => {
            if (!user) return navigate(`/login?next=/community/${id}`)
            setFav(!fav); setT({ ...t, favorite_count: t.favorite_count + (fav ? -1 : 1) })
            try { await toggleFavorite(t.id, !fav) } catch (e) { toast('error', errorMessage(e)) }
          }}><Heart className={clsx('h-4 w-4', fav && 'fill-red text-red')} /> {fav ? 'Favourited' : 'Favourite'}</Button>
          <Button variant="ghost" size="sm" onClick={async () => {
            const url = window.location.href
            if (typeof navigator.share === 'function') navigator.share({ title: t.name, url }).catch(() => {})
            else { await navigator.clipboard.writeText(url); toast('success', 'Link copied') }
          }}><Share2 className="h-4 w-4" /> Share</Button>
          {!mine && user && <Button variant="ghost" size="sm" onClick={() => setReportOpen(true)}><Flag className="h-4 w-4" /> Report</Button>}
        </div>
        <p className="mt-6 rounded-2xl bg-paper-2 p-4 text-sm text-ink-3">Using this template creates your own private copy. {t.creator_name}’s original design stays exactly as it is.</p>

        {(mine || profile?.is_admin) && (
          <div className="mt-6 rounded-2xl border border-line p-4">
            <div className="label-mono mb-3">{mine ? 'You published this' : 'Moderation'}</div>
            <div className="flex flex-wrap gap-2">
              {mine && <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}><Pencil className="h-4 w-4" /> Edit details</Button>}
              {mine && t.status === 'published' && <Button size="sm" variant="outline" onClick={async () => { await updateCommunityTemplate(t.id, { status: 'hidden' }); setT({ ...t, status: 'hidden' }) }}><EyeOff className="h-4 w-4" /> Unpublish</Button>}
              {mine && t.status === 'hidden' && <Button size="sm" variant="outline" onClick={async () => { try { await updateCommunityTemplate(t.id, { status: 'published' }); setT({ ...t, status: 'published' }) } catch (e) { toast('error', errorMessage(e)) } }}><Eye className="h-4 w-4" /> Republish</Button>}
              {profile?.is_admin && <Button size="sm" variant="outline" onClick={async () => { await updateCommunityTemplate(t.id, { is_featured: !t.is_featured }); setT({ ...t, is_featured: !t.is_featured }) }}><Star className="h-4 w-4" /> {t.is_featured ? 'Unfeature' : 'Feature'}</Button>}
              {profile?.is_admin && !mine && t.status !== 'removed' && <Button size="sm" variant="danger" onClick={async () => { await updateCommunityTemplate(t.id, { status: 'removed' }); setT({ ...t, status: 'removed' }) }}>Remove</Button>}
              {mine && <Button size="sm" variant="danger" onClick={async () => {
                if (!window.confirm('Delete this published template? Copies others already made are not affected.')) return
                await deleteCommunityTemplate(t); navigate('/community')
              }}><Trash2 className="h-4 w-4" /> Delete</Button>}
            </div>
          </div>
        )}
      </div>
      <ReportModal open={reportOpen} onClose={() => setReportOpen(false)} templateId={t.id} />
      <EditDetailsModal open={editOpen} onClose={() => setEditOpen(false)} t={t} onSaved={(p) => setT({ ...t, ...p })} />
    </div>
  )
}

function ReportModal({ open, onClose, templateId }: { open: boolean; onClose: () => void; templateId: string }) {
  const toast = useToast()
  const [reason, setReason] = useState('inappropriate')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal open={open} onClose={onClose} title="Report template">
      <div className="space-y-2">
        {[['inappropriate', 'Inappropriate content'], ['offensive', 'Hateful or offensive'], ['copyright', 'Copies someone else’s work'], ['spam', 'Spam'], ['other', 'Something else']].map(([v, l]) => (
          <label key={v} className={clsx('flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5', reason === v ? 'border-ink' : 'border-line')}>
            <input type="radio" name="reason" value={v} checked={reason === v} onChange={() => setReason(v)} className="accent-red" /> {l}
          </label>
        ))}
        <textarea className="field mt-2 min-h-20" placeholder="Anything else moderators should know? (optional)" maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} />
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} onClick={async () => {
          setBusy(true)
          try { await reportTemplate(templateId, reason, details); toast('success', 'Thanks — our moderators will take a look.'); onClose() }
          catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
        }}>Send report</Button>
      </div>
    </Modal>
  )
}

function EditDetailsModal({ open, onClose, t, onSaved }: { open: boolean; onClose: () => void; t: CommunityTemplate; onSaved: (p: Partial<CommunityTemplate>) => void }) {
  const toast = useToast()
  const [name, setName] = useState(t.name)
  const [description, setDescription] = useState(t.description)
  const [category, setCategory] = useState<CommunityCategory>(t.category)
  const [visibility, setVisibility] = useState(t.visibility)
  return (
    <Modal open={open} onClose={onClose} title="Edit details">
      <div className="space-y-3">
        <input className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <textarea className="field min-h-20" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        <select className="field capitalize" value={category} onChange={(e) => setCategory(e.target.value as CommunityCategory)}>
          {COMMUNITY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="field" value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'unlisted')}>
          <option value="public">Public — listed in community</option><option value="unlisted">Unlisted — link only</option>
        </select>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={async () => {
          try { const p = { name, description, category, visibility }; await updateCommunityTemplate(t.id, p); onSaved(p); onClose() } catch (e) { toast('error', errorMessage(e)) }
        }}>Save</Button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// /admin — moderation queue
// ---------------------------------------------------------------------------
export function AdminPage() {
  const { profile, loading } = useAuth()
  const toast = useToast()
  const [reports, setReports] = useState<ReportRow[] | null>(null)
  const load = () => listReports('open').then(setReports).catch((e) => { toast('error', errorMessage(e)); setReports([]) })
  useEffect(() => { if (profile?.is_admin) load() }, [profile?.is_admin]) // eslint-disable-line react-hooks/exhaustive-deps
  if (loading) return <Spinner />
  if (!profile?.is_admin) return <EmptyState title="Moderators only" body="You need moderator access to view this page." />
  return (
    <div>
      <PageHeader eyebrow="Moderation" title="Reported templates">Templates with three or more reports are hidden automatically until reviewed.</PageHeader>
      {reports === null ? <Spinner /> : reports.length === 0 ? <EmptyState icon={<Check className="h-6 w-6" />} title="All clear" body="No open reports." /> : (
        <div className="space-y-3">
          {reports.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-4 rounded-2xl bg-card p-4 shadow-print">
              {r.template && <img src={templateImg(r.template.preview_path)} alt="" className="h-20 w-16 rounded object-cover" />}
              <div className="min-w-0 flex-1">
                <Link to={`/community/${r.template_id}`} className="font-medium hover:underline">{r.template?.name ?? 'Deleted template'}</Link>
                <div className="text-sm text-ink-3"><span className="capitalize">{r.reason}</span> · {timeAgo(r.created_at)} · {r.template?.report_count ?? 0} reports · status {r.template?.status}</div>
                {r.details && <p className="mt-1 text-sm text-ink-2">“{r.details}”</p>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={async () => {
                  if (r.template?.status === 'hidden') await updateCommunityTemplate(r.template_id, { status: 'published' })
                  await resolveReport(r.id, 'dismissed'); load()
                }}><X className="h-4 w-4" /> Dismiss</Button>
                <Button size="sm" variant="danger" onClick={async () => {
                  await updateCommunityTemplate(r.template_id, { status: 'removed' }); await resolveReport(r.id, 'actioned'); load()
                }}><Trash2 className="h-4 w-4" /> Remove template</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
