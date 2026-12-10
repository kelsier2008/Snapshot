import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { ArrowRight, Camera, LayoutTemplate, Minus, Plus, Sparkles, Upload } from 'lucide-react'
import { Editor } from '../components/editor/Editor'
import { Button, ButtonLink, EmptyState, PageHeader, Spinner, useToast } from '../components/ui'
import { draftStore, type Draft } from '../lib/draft'
import { getProject, getTemplate, listTemplates, photoAsLocal } from '../lib/api'
import { blankDesign, CANVAS_PRESETS } from '../lib/layouts'
import { MAX_PHOTOS, cloneDoc, stripPhotos, type DesignDoc } from '../lib/design'
import { errorMessage } from '../lib/supabase'
import { resolvePath } from '../lib/images'
import type { CustomTemplate } from '../lib/types'
import { useAuth } from '../lib/auth'

/** /edit/new — opens the in-memory draft from the booth / creator / room. */
export function NewEditPage() {
  const [draft] = useState<Draft | null>(() => draftStore.get())
  if (!draft) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24">
        <EmptyState icon={<Camera className="h-6 w-6" />} title="Nothing to edit yet"
          body="Unsaved photos only live in the tab they were taken in. Start a new session to create something."
          action={<div className="flex gap-2"><ButtonLink to="/booth" variant="primary">Open the booth</ButtonLink><ButtonLink to="/create" variant="outline">Create a booth</ButtonLink></div>} />
      </div>
    )
  }
  return <Editor initialDoc={draft.doc} initialTitle={draft.title} kind={draft.kind} mode="project" roomId={draft.roomId} tray={draft.tray} backTo={draft.backTo ?? '/dashboard'} />
}

/** /edit/:id — reopen a saved creation. */
export function EditProjectPage() {
  const { id } = useParams()
  const [state, setState] = useState<{ loading: boolean; error?: string; project?: Awaited<ReturnType<typeof getProject>> }>({ loading: true })
  useEffect(() => {
    if (!id) return
    getProject(id).then((p) => setState({ loading: false, project: p, error: p ? undefined : 'This creation does not exist or is not yours.' }))
      .catch((e) => setState({ loading: false, error: errorMessage(e) }))
  }, [id])
  if (state.loading) return <Spinner label="Opening" className="min-h-[60dvh]" />
  if (!state.project) return <div className="mx-auto max-w-lg px-4 py-24"><EmptyState title="Can’t open this" body={state.error} action={<ButtonLink to="/gallery">Go to gallery</ButtonLink>} /></div>
  const p = state.project
  return <Editor key={p.id} initialDoc={p.design} initialTitle={p.title} kind={p.kind} mode="project" projectId={p.id} roomId={p.room_id} backTo={p.room_id ? `/rooms/${p.room_id}` : '/gallery'} />
}

/** /templates/:id/edit — edit a personal template. */
export function EditTemplatePage() {
  const { id } = useParams()
  const [tpl, setTpl] = useState<CustomTemplate | null | undefined>(undefined)
  useEffect(() => { if (id) getTemplate(id).then(setTpl).catch(() => setTpl(null)) }, [id])
  if (tpl === undefined) return <Spinner label="Opening template" className="min-h-[60dvh]" />
  if (!tpl) return <div className="mx-auto max-w-lg px-4 py-24"><EmptyState title="Template not found" action={<ButtonLink to="/gallery?tab=templates">My templates</ButtonLink>} /></div>
  return <Editor initialDoc={tpl.design} initialTitle={tpl.name} kind="custom" mode="template" templateId={tpl.id} backTo="/gallery?tab=templates" />
}

/** /create — Create Your Own Booth. */
export function CreatePage() {
  const navigate = useNavigate()
  const toast = useToast()
  const { user } = useAuth()
  const [params] = useSearchParams()
  const [preset, setPreset] = useState<string>('strip')
  const [w, setW] = useState(600)
  const [h, setH] = useState(1800)
  const [frames, setFrames] = useState(3)
  const [bg, setBg] = useState('#fffdf8')
  const [templates, setTemplates] = useState<CustomTemplate[] | null>(null)
  const [opening, setOpening] = useState<string | null>(null)

  useEffect(() => { if (user) listTemplates().then(setTemplates).catch(() => setTemplates([])); else setTemplates([]) }, [user])

  // ?template=<id> opens a personal template as a fresh design
  useEffect(() => {
    const tid = params.get('template')
    if (tid) openTemplate(tid)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const choosePreset = (id: string) => {
    const p = CANVAS_PRESETS.find((x) => x.id === id)
    setPreset(id)
    if (p) { setW(p.w); setH(p.h) }
  }
  const swap = () => { setW(h); setH(w); setPreset('custom') }

  const start = (doc: DesignDoc, title: string) => {
    draftStore.set({ doc, title, kind: 'custom', backTo: '/create' })
    navigate('/edit/new')
  }

  async function openTemplate(id: string) {
    setOpening(id)
    try {
      const t = await getTemplate(id)
      if (!t) throw new Error('Template not found')
      const doc = cloneDoc(stripPhotos(t.design))
      // bring a private background image along as a local copy so saving re-uploads it to the new creation
      if (doc.background.image && !('local' in doc.background.image) && doc.background.image.bucket === 'photos') {
        doc.background.image = await photoAsLocal('photos', doc.background.image.path)
      }
      start(doc, t.name)
    } catch (e) { toast('error', errorMessage(e)) } finally { setOpening(null) }
  }

  const ratio = w / h
  return (
    <div>
      <PageHeader eyebrow="Create your own booth" title={<>Design a booth <em className="font-normal">from scratch</em></>}>
        A blank canvas and a few simple tools. Place photos anywhere, style every frame, and save it as a template to reuse forever.
      </PageHeader>

      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <section className="print rounded-3xl p-6 sm:p-8">
          <div className="label-mono mb-3">1 · Canvas</div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {CANVAS_PRESETS.map((p) => (
              <button key={p.id} onClick={() => choosePreset(p.id)}
                className={clsx('flex flex-col items-center gap-2 rounded-2xl border p-3 transition', preset === p.id ? 'border-ink bg-paper' : 'border-line hover:border-ink/40')}>
                <div className="flex h-16 items-center"><div className="rounded-[3px] border-2 border-ink/70 bg-card" style={{ width: 40 * Math.min(1, p.w / p.h), height: 56 * Math.min(1, p.h / p.w) * Math.min(1, (p.w / p.h) < 1 ? 1 : 1) }} /></div>
                <span className="text-xs font-medium">{p.name}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label><span className="mb-1 block text-sm text-ink-2">Width (px)</span><input className="field !w-28" type="number" min={200} max={4000} value={w} onChange={(e) => { setW(Number(e.target.value)); setPreset('custom') }} /></label>
            <label><span className="mb-1 block text-sm text-ink-2">Height (px)</span><input className="field !w-28" type="number" min={200} max={6000} value={h} onChange={(e) => { setH(Number(e.target.value)); setPreset('custom') }} /></label>
            <Button variant="outline" size="sm" onClick={swap}>{ratio > 1 ? 'Make portrait' : 'Make landscape'}</Button>
          </div>

          <div className="label-mono mb-3 mt-8">2 · Photo frames to start with</div>
          <div className="flex items-center gap-3">
            <Button variant="outline" size="icon" aria-label="Fewer frames" onClick={() => setFrames((f) => Math.max(0, f - 1))}><Minus className="h-4 w-4" /></Button>
            <span className="w-8 text-center font-mono text-xl">{frames}</span>
            <Button variant="outline" size="icon" aria-label="More frames" onClick={() => setFrames((f) => Math.min(MAX_PHOTOS, f + 1))}><Plus className="h-4 w-4" /></Button>
            <span className="text-sm text-ink-3">You can add, move and resize frames freely later.</span>
          </div>

          <div className="label-mono mb-3 mt-8">3 · Background</div>
          <div className="flex flex-wrap gap-2">
            {['#fffdf8', '#ffffff', '#1c1a17', '#f7d3da', '#bfe0ff', '#dde8d6', '#ffe5ad', '#d9402b', '#3a1820'].map((c) => (
              <button key={c} onClick={() => setBg(c)} aria-label={c} className={clsx('h-9 w-9 rounded-full border border-ink/10', bg === c && 'ring-2 ring-red ring-offset-2')} style={{ background: c }} />
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg" onClick={() => start(blankDesign(Math.min(4000, Math.max(200, w)), Math.min(6000, Math.max(200, h)), frames, bg), 'My custom booth')}>
              <Sparkles className="h-4 w-4" /> Open blank canvas <ArrowRight className="h-4 w-4" />
            </Button>
            <span className="flex items-center gap-3 text-sm text-ink-3"><Upload className="h-4 w-4" /> Upload or <Camera className="h-4 w-4" /> shoot photos inside the editor</span>
          </div>
        </section>

        <aside>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold">My templates</h2>
            <Link to="/community" className="text-sm text-ink-3 hover:text-ink">Browse community →</Link>
          </div>
          {!user && <EmptyState icon={<LayoutTemplate className="h-6 w-6" />} title="Save designs as templates" body="Log in to save booth designs and reuse them with new photos." action={<ButtonLink to="/login?next=/create" size="sm">Log in</ButtonLink>} />}
          {user && templates === null && <Spinner />}
          {user && templates?.length === 0 && <EmptyState icon={<LayoutTemplate className="h-6 w-6" />} title="No templates yet" body="Design a booth, then choose “Save as My Template” to reuse it." />}
          <div className="grid grid-cols-2 gap-3">
            {templates?.map((t) => (
              <TemplateCard key={t.id} t={t} busy={opening === t.id} onOpen={() => openTemplate(t.id)} onShoot={() => navigate(`/booth?template=${t.id}`)} />
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

export function TemplatePreviewImg({ path, className, alt }: { path: string | null; className?: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { if (path) resolvePath('exports', path).then(setUrl).catch(() => {}) }, [path])
  return url ? <img src={url} alt={alt} loading="lazy" className={className} /> : <div className={clsx('bg-paper-2', className)} />
}

function TemplateCard({ t, onOpen, onShoot, busy }: { t: CustomTemplate; onOpen: () => void; onShoot: () => void; busy: boolean }) {
  return (
    <div className="group">
      <button onClick={onOpen} className="block w-full overflow-hidden rounded-xl bg-card p-2 shadow-print transition hover:-translate-y-0.5 hover:shadow-lift" disabled={busy}>
        <TemplatePreviewImg path={t.preview_path} alt={t.name} className="mx-auto aspect-[3/4] w-full object-contain" />
      </button>
      <div className="mt-2 truncate text-sm font-medium">{t.name}</div>
      <div className="flex gap-2 text-xs">
        <button className="text-ink-3 hover:text-ink" onClick={onOpen}>Use with uploads</button>
        <span className="text-line">·</span>
        <button className="text-ink-3 hover:text-ink" onClick={onShoot}>Shoot in booth</button>
      </div>
    </div>
  )
}
