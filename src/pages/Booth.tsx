import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Camera, Check, FlipHorizontal, ImagePlus, Minus, Plus, RefreshCw, Trash2, Upload, X, Zap } from 'lucide-react'
import { Button, Logo, Segmented, Spinner, useToast } from '../components/ui'
import { CameraView, COUNTDOWNS, useCamera, type CameraViewHandle } from '../components/Camera'
import { LAYOUTS, generateDesign, layoutsFor } from '../lib/layouts'
import { LayoutMini } from '../components/LayoutMini'
import { THEMES, getTheme, type LayoutKind } from '../lib/themes'
import { MAX_PHOTOS, fillSlots, countPhotoSlots, type AssetRef } from '../lib/design'
import { prepareUpload, registerLocal, getLocal } from '../lib/images'
import { draftChatTarget, draftStore } from '../lib/draft'
import { getTemplate } from '../lib/api'
import { errorMessage } from '../lib/supabase'
import type { CustomTemplate } from '../lib/types'

type Step = 'count' | 'layout' | 'theme' | 'shoot' | 'review'
const STEPS: { id: Step; label: string }[] = [
  { id: 'count', label: 'Photos' }, { id: 'layout', label: 'Layout' }, { id: 'theme', label: 'Theme' }, { id: 'shoot', label: 'Shoot' }, { id: 'review', label: 'Review' },
]


export function BoothPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  const templateId = params.get('template')
  const [template, setTemplate] = useState<CustomTemplate | null>(null)
  const [loadingTpl, setLoadingTpl] = useState(!!templateId)

  const [step, setStep] = useState<Step>('count')
  const [count, setCount] = useState(Math.min(MAX_PHOTOS, Math.max(1, Number(params.get('count')) || 4)))
  const [layout, setLayout] = useState<LayoutKind>('strip')
  const [themeId, setThemeId] = useState(params.get('theme') ?? 'classic')
  const [shots, setShots] = useState<(AssetRef | undefined)[]>([])
  const [target, setTarget] = useState<number | null>(null) // retake a specific index
  const [countdown, setCountdown] = useState<number>(3)
  const [mirror, setMirror] = useState(true)
  const [running, setRunning] = useState(false)
  // opened from a chat? keep the "send back to the chat" target; otherwise forget any stale one
  const [chatTarget] = useState(() => {
    if (params.get('for') !== 'chat') { draftChatTarget.clear(); return null }
    return draftChatTarget.get()
  })
  const stopRun = useRef(false)
  const cam = useCamera()
  const view = useRef<CameraViewHandle>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const uploadTarget = useRef<number | null>(null)

  useEffect(() => {
    if (!templateId) return
    getTemplate(templateId).then((t) => {
      if (!t) { toast('error', 'Template not found'); return }
      setTemplate(t)
      setCount(Math.max(1, countPhotoSlots(t.design)))
      setStep('shoot')
    }).catch((e) => toast('error', errorMessage(e))).finally(() => setLoadingTpl(false))
  }, [templateId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!layoutsFor(count).some((l) => l.id === layout)) setLayout('strip') }, [count, layout])
  useEffect(() => { setShots((s) => s.slice(0, count)) }, [count])
  // camera only runs on the shoot step
  const { stop } = cam
  useEffect(() => { if (step !== 'shoot') { stop(); stopRun.current = true } }, [step, stop])
  useEffect(() => { setMirror(cam.facing === 'user') }, [cam.facing])

  const theme = getTheme(themeId)
  const filled = shots.filter(Boolean).length
  const nextEmpty = () => { for (let i = 0; i < count; i++) if (!shots[i]) return i; return -1 }
  const remaining = count - filled
  const visibleSteps = template ? STEPS.filter((s) => s.id === 'shoot' || s.id === 'review') : STEPS

  const setShot = (i: number, ref: AssetRef | undefined) => setShots((s) => { const n = [...s]; n[i] = ref; return n })

  const shootOne = async (index: number) => {
    const r = await view.current?.shoot(countdown)
    if (!r) return false
    setShot(index, registerLocal(r.blob, r.width, r.height))
    return true
  }

  const runSession = async () => {
    if (cam.status !== 'live') return
    stopRun.current = false
    setRunning(true)
    try {
      if (target !== null) {
        await shootOne(target)
        setTarget(null)
        setStep('review')
        return
      }
      const local = [...shots]
      for (let i = 0; i < count; i++) {
        if (local[i]) continue
        if (stopRun.current) break
        const r = await view.current?.shoot(countdown)
        if (!r) break
        local[i] = registerLocal(r.blob, r.width, r.height)
        setShots([...local])
        await new Promise((res) => setTimeout(res, 700)) // breathe between poses
      }
      if (local.filter(Boolean).length >= count) setStep('review')
    } catch (e) { toast('error', errorMessage(e)) } finally { setRunning(false) }
  }

  const onUpload = async (files: FileList | null) => {
    if (!files?.length) return
    const local = [...shots]
    const t = uploadTarget.current
    for (const f of Array.from(files)) {
      let idx = t !== null ? t : local.findIndex((s, i) => i < count && !s)
      if (idx === -1 && local.length < count) idx = local.length
      if (idx === -1 || idx >= count) { toast('info', `All ${count} photos are filled`); break }
      try {
        const img = await prepareUpload(f)
        local[idx] = registerLocal(img.blob, img.width, img.height)
        if (t !== null) break
      } catch (e) { toast('error', errorMessage(e)) }
    }
    setShots(local)
    uploadTarget.current = null
    if (local.filter(Boolean).length >= count) setStep('review')
  }
  const pickUpload = (index: number | null, multiple = true) => {
    uploadTarget.current = index
    if (fileRef.current) { fileRef.current.multiple = multiple; fileRef.current.click() }
  }

  const finish = () => {
    const refs = Array.from({ length: count }, (_, i) => shots[i])
    const doc = template
      ? fillSlots(template.design, refs)
      : generateDesign({ count, layout, themeId, photos: refs })
    draftStore.set({
      doc, title: template ? template.name : `${theme.name} · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`,
      kind: 'strip', tray: refs.filter(Boolean) as AssetRef[], backTo: '/booth',
    })
    navigate('/edit/new')
  }

  if (loadingTpl) return <div className="min-h-[100dvh] bg-booth"><Spinner className="text-paper/60" label="Loading template" /></div>

  return (
    <div className="booth-scope relative min-h-[100dvh] overflow-hidden bg-booth text-paper">
      {/* curtain + sign */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-40 opacity-50" style={{ backgroundImage: 'repeating-linear-gradient(90deg, #5a1a12 0 22px, #7a2418 22px 44px)', maskImage: 'linear-gradient(to bottom, black, transparent)' }} />
      <header className="relative z-10 mx-auto flex max-w-6xl items-center gap-4 px-4 pt-4 sm:px-6">
        <button onClick={() => navigate(-1)} className="rounded-full p-2 hover:bg-paper/10" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <Logo light className="hidden sm:inline-flex" />
        <div className="mx-auto rounded-md border-2 border-red/80 bg-booth-2 px-4 py-1 font-display text-sm font-black tracking-[0.4em] text-red shadow-[0_0_24px_rgba(217,64,43,0.45)]">PHOTOS</div>
        <div className="w-10 sm:w-[132px]" />
      </header>

      {chatTarget && (
        <p className="relative z-10 mx-auto mt-4 w-fit rounded-full border border-paper/15 bg-booth-2 px-4 py-1.5 text-center text-sm text-paper/80">
          Making a strip for <b className="text-paper">{chatTarget.name}</b> — you can send it to the chat from the editor.
        </p>
      )}
      <nav className="relative z-10 mx-auto mt-6 flex max-w-xl items-center justify-center gap-1 px-4" aria-label="Booth steps">
        {visibleSteps.map((s, i) => {
          const idx = visibleSteps.findIndex((x) => x.id === step)
          const done = i < idx
          return (
            <div key={s.id} className="flex items-center gap-1">
              <button disabled={!done || running} onClick={() => setStep(s.id)}
                className={clsx('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition',
                  s.id === step ? 'bg-paper text-ink' : done ? 'text-paper/80 hover:bg-paper/10' : 'text-paper/35')}>
                <span className={clsx('grid h-4 w-4 place-items-center rounded-full text-[10px]', s.id === step ? 'bg-red text-white' : done ? 'bg-sage text-ink' : 'bg-paper/15')}>
                  {done ? <Check className="h-2.5 w-2.5" /> : i + 1}
                </span>
                <span className="hidden sm:inline">{s.label}</span>
              </button>
              {i < visibleSteps.length - 1 && <span className="h-px w-3 bg-paper/20 sm:w-6" />}
            </div>
          )
        })}
      </nav>

      <div className="relative z-10 mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6">
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
            {step === 'count' && (
              <StepShell title="How many photos?" hint="Pick any number — the layout adapts.">
                <div className="mx-auto grid max-w-2xl grid-cols-4 gap-3 sm:grid-cols-8">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <button key={n} onClick={() => setCount(n)}
                      className={clsx('group flex aspect-[3/4] flex-col items-center justify-center rounded-2xl border-2 transition',
                        count === n ? 'border-red bg-red/10' : 'border-paper/10 bg-booth-2 hover:border-paper/30')}>
                      <span className="font-display text-4xl font-semibold">{n}</span>
                      <span className="mt-1 flex gap-0.5">{Array.from({ length: Math.min(n, 4) }, (_, i) => <span key={i} className="h-1.5 w-1.5 rounded-full bg-paper/40" />)}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-6 flex items-center justify-center gap-3">
                  <span className="text-sm text-paper/60">Custom</span>
                  <Button variant="light" size="icon" aria-label="Fewer" onClick={() => setCount((c) => Math.max(1, c - 1))}><Minus className="h-4 w-4" /></Button>
                  <span className="w-10 text-center font-mono text-xl">{count}</span>
                  <Button variant="light" size="icon" aria-label="More" onClick={() => setCount((c) => Math.min(MAX_PHOTOS, c + 1))}><Plus className="h-4 w-4" /></Button>
                  <span className="text-xs text-paper/40">up to {MAX_PHOTOS}</span>
                </div>
                <NextBar onNext={() => setStep('layout')} label="Choose layout" />
              </StepShell>
            )}

            {step === 'layout' && (
              <StepShell title="Pick a layout" hint={`${count} photo${count > 1 ? 's' : ''} — generated just for you.`}>
                <div className="flex flex-wrap items-end justify-center gap-5">
                  {layoutsFor(count).map((l) => (
                    <button key={l.id} onClick={() => setLayout(l.id)} className="group flex flex-col items-center gap-3">
                      <div className={clsx('flex h-56 w-40 items-center justify-center rounded-2xl border-2 p-3 transition', layout === l.id ? 'border-red bg-red/10' : 'border-paper/10 bg-booth-2 group-hover:border-paper/30')}>
                        <LayoutMini kind={l.id} count={count} className="max-h-full max-w-full drop-shadow-lg" />
                      </div>
                      <span className="text-sm font-medium">{l.name}</span>
                      <span className="-mt-2 text-xs text-paper/50">{l.hint}</span>
                    </button>
                  ))}
                </div>
                {LAYOUTS.length > layoutsFor(count).length && <p className="mt-6 text-center text-xs text-paper/40">Some layouts need a different number of photos.</p>}
                <NextBar onBack={() => setStep('count')} onNext={() => setStep('theme')} label="Choose theme" />
              </StepShell>
            )}

            {step === 'theme' && (
              <StepShell title="Choose your booth" hint="Every theme has its own frames, type, colours and stickers.">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {THEMES.map((t) => (
                    <button key={t.id} onClick={() => setThemeId(t.id)}
                      className={clsx('group relative flex flex-col overflow-hidden rounded-2xl border-2 text-left transition', themeId === t.id ? 'border-red' : 'border-transparent hover:border-paper/30')}>
                      <div className="flex h-40 items-center justify-center p-3" style={{ background: t.swatch.bg }}>
                        <LayoutMini kind={layout} count={count} theme={t} className="h-full drop-shadow-md" />
                      </div>
                      <div className="bg-booth-2 p-3">
                        <div className="text-sm font-semibold">{t.name}</div>
                        <div className="line-clamp-2 text-xs text-paper/50">{t.blurb}</div>
                      </div>
                      {themeId === t.id && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-red"><Check className="h-3.5 w-3.5" /></span>}
                    </button>
                  ))}
                </div>
                <NextBar onBack={() => setStep('layout')} onNext={() => setStep('shoot')} label="Enter the booth" />
              </StepShell>
            )}

            {step === 'shoot' && (
              <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
                <div>
                  <CameraView ref={view} cam={cam} mirror={mirror} onUpload={() => pickUpload(null)} className="mx-auto max-h-[62dvh] w-full shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] ring-1 ring-paper/10">
                    {cam.status === 'live' && (
                      <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/50 px-3 py-1.5 font-mono text-xs backdrop-blur">
                        <span className={clsx('h-2 w-2 rounded-full', running ? 'animate-pulse bg-red' : 'bg-sage')} />
                        {target !== null ? `RETAKE ${target + 1}` : remaining > 0 ? `SHOT ${Math.min(count, filled + 1)} / ${count}` : 'ALL DONE'}
                      </div>
                    )}
                  </CameraView>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                    <Segmented dark value={String(countdown)} onChange={(v) => setCountdown(Number(v))}
                      options={COUNTDOWNS.map((c) => ({ value: String(c), label: c ? `${c}s` : <span className="inline-flex items-center gap-1"><Zap className="h-3 w-3" />Now</span> }))} />
                    {cam.status === 'live' && (
                      <>
                        <Button variant="light" size="icon" aria-label="Mirror preview" aria-pressed={mirror} onClick={() => setMirror(!mirror)} className={mirror ? '!bg-paper/25' : ''}><FlipHorizontal className="h-4 w-4" /></Button>
                        {cam.canSwitch && <Button variant="light" size="icon" aria-label="Switch camera" onClick={cam.switchCamera}><RefreshCw className="h-4 w-4" /></Button>}
                      </>
                    )}
                  </div>
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    {cam.status === 'live' && (running ? (
                      <Button size="lg" variant="light" onClick={() => { stopRun.current = true }}><X className="h-5 w-5" /> Stop after this shot</Button>
                    ) : (
                      <button onClick={runSession} disabled={remaining === 0 && target === null}
                        className="group relative grid h-20 w-20 place-items-center rounded-full bg-paper/10 ring-2 ring-paper/30 transition hover:ring-paper/60 disabled:opacity-40" aria-label="Start capturing">
                        <span className="grid h-16 w-16 place-items-center rounded-full bg-red shadow-[0_0_30px_rgba(217,64,43,0.6)] transition group-active:scale-90"><Camera className="h-7 w-7" /></span>
                      </button>
                    ))}
                  </div>
                  {cam.status === 'live' && !running && remaining > 0 && target === null && (
                    <p className="mt-3 text-center text-sm text-paper/50">Press the button — the booth will take {remaining} photo{remaining > 1 ? 's' : ''} {countdown ? `with a ${countdown}-second countdown each` : 'in a row'}.</p>
                  )}
                </div>
                <aside className="rounded-3xl bg-booth-2 p-4 ring-1 ring-paper/10">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="label-mono !text-paper/60">Your strip</span>
                    <span className="font-mono text-xs text-paper/60">{filled}/{count}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 lg:grid-cols-2">
                    {Array.from({ length: count }, (_, i) => (
                      <ShotThumb key={i} index={i} ref_={shots[i]} active={target === i || (target === null && i === nextEmpty())}
                        onClick={() => { if (!running) setTarget(shots[i] ? i : null) }} onUpload={() => pickUpload(i, false)} />
                    ))}
                  </div>
                  <Button variant="light" size="sm" className="mt-4 w-full" onClick={() => pickUpload(null)}><Upload className="h-4 w-4" /> Upload photos</Button>
                  <Button variant="primary" size="sm" className="mt-2 w-full" disabled={filled === 0 || running} onClick={() => { setTarget(null); setStep('review') }}>Review <ArrowRight className="h-4 w-4" /></Button>
                </aside>
              </div>
            )}

            {step === 'review' && (
              <StepShell title="How did we do?" hint="Retake or replace any photo, then decorate your strip.">
                <div className="mx-auto grid max-w-4xl grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                  {Array.from({ length: count }, (_, i) => (
                    <ReviewCard key={i} index={i} ref_={shots[i]}
                      onRetake={() => { setTarget(i); setStep('shoot') }}
                      onReplace={() => pickUpload(i, false)}
                      onRemove={() => setShot(i, undefined)} />
                  ))}
                </div>
                <NextBar
                  onBack={() => { setTarget(null); setStep('shoot') }} backLabel={remaining > 0 ? `Take ${remaining} more` : 'Back to camera'}
                  onNext={finish} label={remaining > 0 ? `Continue with ${filled} photo${filled === 1 ? '' : 's'}` : 'Decorate my strip'}
                  disabled={filled === 0} />
              </StepShell>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { onUpload(e.target.files); e.target.value = '' }} />
    </div>
  )
}

function StepShell({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-8 text-center">
        <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        {hint && <p className="mt-2 text-paper/60">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

function NextBar({ onBack, onNext, label, backLabel = 'Back', disabled }: { onBack?: () => void; onNext: () => void; label: string; backLabel?: string; disabled?: boolean }) {
  return (
    <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
      {onBack && <Button variant="light" size="lg" onClick={onBack}><ArrowLeft className="h-4 w-4" /> {backLabel}</Button>}
      <Button variant="primary" size="lg" onClick={onNext} disabled={disabled}>{label} <ArrowRight className="h-4 w-4" /></Button>
    </div>
  )
}

function useLocalUrl(ref: AssetRef | undefined) {
  return ref && 'local' in ref ? getLocal(ref.local)?.url ?? null : null
}

function ShotThumb({ index, ref_, active, onClick, onUpload }: { index: number; ref_?: AssetRef; active: boolean; onClick: () => void; onUpload: () => void }) {
  const url = useLocalUrl(ref_)
  return (
    <div className={clsx('group relative aspect-[4/3] overflow-hidden rounded-lg ring-2 transition', active ? 'ring-red' : 'ring-transparent')}>
      {url ? (
        <button onClick={onClick} className="h-full w-full" title="Retake this photo">
          <img src={url} alt={`Photo ${index + 1}`} className="h-full w-full animate-develop object-cover" />
          <span className="absolute inset-0 grid place-items-center bg-black/50 text-[10px] font-medium opacity-0 transition group-hover:opacity-100"><RefreshCw className="h-4 w-4" /></span>
        </button>
      ) : (
        <button onClick={onUpload} className="grid h-full w-full place-items-center bg-booth-3 text-paper/40 hover:text-paper/80" title="Upload into this slot">
          <span className="font-mono text-xs">{index + 1}</span>
        </button>
      )}
    </div>
  )
}

function ReviewCard({ index, ref_, onRetake, onReplace, onRemove }: { index: number; ref_?: AssetRef; onRetake: () => void; onReplace: () => void; onRemove: () => void }) {
  const url = useLocalUrl(ref_)
  return (
    <div className="rotate-[-1deg] bg-[#fffdf8] p-2 pb-3 text-ink shadow-[0_20px_40px_-15px_rgba(0,0,0,0.7)] even:rotate-[1.5deg]">
      <div className="aspect-[4/3] overflow-hidden bg-paper-2">
        {url ? <img src={url} alt={`Photo ${index + 1}`} className="h-full w-full animate-develop object-cover" /> : (
          <div className="grid h-full place-items-center text-ink-3"><ImagePlus className="h-6 w-6" /></div>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="font-hand text-xl">no. {index + 1}</span>
        <div className="flex gap-0.5">
          <button onClick={onRetake} className="rounded-full p-1.5 hover:bg-ink/5" title="Retake"><Camera className="h-4 w-4" /></button>
          <button onClick={onReplace} className="rounded-full p-1.5 hover:bg-ink/5" title="Replace with upload"><Upload className="h-4 w-4" /></button>
          {url && <button onClick={onRemove} className="rounded-full p-1.5 hover:bg-ink/5" title="Remove"><Trash2 className="h-4 w-4" /></button>}
        </div>
      </div>
    </div>
  )
}
