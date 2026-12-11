import { useEffect, useState } from 'react'
import clsx from 'clsx'
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Copy, Crop, ImagePlus, Lock, Pencil, RotateCcw, Trash2, Unlock,
  Eraser, Heart, Plus, Bold, Italic, Camera,
} from 'lucide-react'
import type { DesignDoc, DesignElement, PhotoEl, TextEl, BackgroundPattern } from '../../lib/design'
import { uid, MAX_PHOTOS, DEFAULT_ADJUST } from '../../lib/design'
import { FILTER_LABELS, prepareUpload, registerLocal } from '../../lib/images'
import { STICKERS, STICKER_CATEGORIES, stickerDataUrl, STICKER_MAP, type StickerCategory } from '../../lib/stickers'
import { FONT_CHOICES, THEMES, getTheme } from '../../lib/themes'
import { LAYOUTS, regenerate, layoutsFor } from '../../lib/layouts'
import { ColorRow, SliderRow, Section, ChipButton } from './controls'
import { Button, useToast } from '../ui'
import { listSignatureStyles, saveSignatureStyle, deleteSignatureStyle } from '../../lib/api'
import { errorMessage } from '../../lib/supabase'
import type { SignatureStyleRow } from '../../lib/types'

type Update = (id: string, patch: Partial<DesignElement>, coalesce?: boolean) => void

// ---------------------------------------------------------------------------
// element actions (all element types)
// ---------------------------------------------------------------------------
export function ElementActions({ el, onReorder, onDuplicate, onDelete, onUpdate }: {
  el: DesignElement; onReorder: (dir: 'up' | 'down' | 'top' | 'bottom') => void; onDuplicate: () => void; onDelete: () => void; onUpdate: Update
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <ChipButton onClick={() => onReorder('up')} title="Bring forward"><ArrowUp className="h-4 w-4" /> Forward</ChipButton>
      <ChipButton onClick={() => onReorder('down')} title="Send backward"><ArrowDown className="h-4 w-4" /> Back</ChipButton>
      <ChipButton onClick={onDuplicate} title="Duplicate"><Copy className="h-4 w-4" /></ChipButton>
      <ChipButton onClick={() => onUpdate(el.id, { locked: !el.locked })} title={el.locked ? 'Unlock' : 'Lock position'} active={el.locked}>
        {el.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
      </ChipButton>
      <ChipButton onClick={() => onUpdate(el.id, { rotation: 0 })} title="Reset rotation"><RotateCcw className="h-4 w-4" /></ChipButton>
      <ChipButton onClick={onDelete} title={el.type === 'photo' ? 'Delete this frame' : 'Delete'} className="!text-red"><Trash2 className="h-4 w-4" /> {el.type === 'photo' ? 'Delete frame' : 'Delete'}</ChipButton>
    </div>
  )
}

// ---------------------------------------------------------------------------
// photo inspector
// ---------------------------------------------------------------------------
export function PhotoInspector({ el, onUpdate, cropMode, setCropMode, onReplace, onCamera, onRemovePhoto, onDeleteFrame }: {
  el: PhotoEl; onUpdate: Update; cropMode: boolean; setCropMode: (v: boolean) => void
  onReplace: () => void; onCamera: () => void; onRemovePhoto: () => void; onDeleteFrame: () => void
}) {
  const a = el.adjust
  return (
    <>
      <Section title={`Photo ${el.slot + 1}`}>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" onClick={onReplace}><ImagePlus className="h-4 w-4" /> {el.src ? 'Replace' : 'Upload'}</Button>
          <Button variant="outline" size="sm" onClick={onCamera}><Camera className="h-4 w-4" /> Camera</Button>
        </div>
        {el.src && (
          <>
            <ChipButton active={cropMode} onClick={() => setCropMode(!cropMode)} className="w-full">
              <Crop className="h-4 w-4" /> {cropMode ? 'Done adjusting crop' : 'Adjust crop — drag photo inside frame'}
            </ChipButton>
            <SliderRow label="Zoom" min={1} max={4} step={0.01} value={el.crop.zoom} format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => onUpdate(el.id, { crop: { ...el.crop, zoom: v } }, true)} />
            <button className="text-sm text-ink-3 underline-offset-2 hover:text-ink hover:underline" onClick={onRemovePhoto}>Remove photo from frame</button>
          </>
        )}
        <Button variant="outline" size="sm" className="w-full !text-red" onClick={onDeleteFrame}><Trash2 className="h-4 w-4" /> Delete this frame</Button>
      </Section>
      {el.src && (
        <Section title="Filter" action={<button className="text-xs text-ink-3 hover:text-ink" onClick={() => onUpdate(el.id, { adjust: { ...DEFAULT_ADJUST } })}>Reset</button>}>
          <div className="grid grid-cols-3 gap-1.5">
            {FILTER_LABELS.map((f) => (
              <ChipButton key={f.id} active={a.filter === f.id} onClick={() => onUpdate(el.id, { adjust: { ...a, filter: f.id } })}>{f.label}</ChipButton>
            ))}
          </div>
          <SliderRow label="Brightness" min={-1} max={1} step={0.02} value={a.brightness} format={(v) => `${Math.round(v * 100)}`}
            onChange={(v) => onUpdate(el.id, { adjust: { ...a, brightness: v } }, true)} />
          <SliderRow label="Contrast" min={-1} max={1} step={0.02} value={a.contrast} format={(v) => `${Math.round(v * 100)}`}
            onChange={(v) => onUpdate(el.id, { adjust: { ...a, contrast: v } }, true)} />
          <SliderRow label="Saturation" min={-1} max={1} step={0.02} value={a.saturation} format={(v) => `${Math.round(v * 100)}`}
            onChange={(v) => onUpdate(el.id, { adjust: { ...a, saturation: v } }, true)} />
        </Section>
      )}
      <Section title="Frame">
        <ColorRow value={el.frame.color} onChange={(c) => onUpdate(el.id, { frame: { ...el.frame, color: c ?? '#ffffff' } })} />
        <SliderRow label="Border" min={0} max={Math.round(Math.min(el.w, el.h) / 6)} value={el.frame.width} onChange={(v) => onUpdate(el.id, { frame: { ...el.frame, width: v } }, true)} />
        <SliderRow label="Corner radius" min={0} max={Math.round(Math.min(el.w, el.h) / 2)} value={el.frame.radius} onChange={(v) => onUpdate(el.id, { frame: { ...el.frame, radius: v } }, true)} />
        <ChipButton active={el.frame.shadow} onClick={() => onUpdate(el.id, { frame: { ...el.frame, shadow: !el.frame.shadow } })}>Drop shadow</ChipButton>
      </Section>
    </>
  )
}

// ---------------------------------------------------------------------------
// text inspector
// ---------------------------------------------------------------------------
export function TextInspector({ el, onUpdate }: { el: TextEl; onUpdate: Update }) {
  const bold = el.fontStyle.includes('bold'), italic = el.fontStyle.includes('italic')
  const style = (b: boolean, i: boolean) => ((b && i ? 'bold italic' : b ? 'bold' : i ? 'italic' : 'normal') as TextEl['fontStyle'])
  return (
    <>
      <Section title={el.role === 'signature' ? 'Signature text' : 'Text'}>
        <textarea className="field min-h-20 resize-y" value={el.text} maxLength={500} onChange={(e) => onUpdate(el.id, { text: e.target.value }, true)} />
        <div className="grid grid-cols-2 gap-1.5">
          {FONT_CHOICES.map((f) => (
            <button key={f.family} onClick={() => onUpdate(el.id, { fontFamily: f.family })}
              className={clsx('truncate rounded-xl border px-3 py-2 text-left text-[15px] transition', el.fontFamily === f.family ? 'border-ink bg-ink text-paper' : 'border-line bg-card hover:border-ink/40')}
              style={{ fontFamily: `"${f.family}"`, fontSize: f.family === 'Press Start 2P' ? 10 : undefined }}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <ChipButton active={el.align === 'left'} onClick={() => onUpdate(el.id, { align: 'left' })}><AlignLeft className="h-4 w-4" /></ChipButton>
          <ChipButton active={el.align === 'center'} onClick={() => onUpdate(el.id, { align: 'center' })}><AlignCenter className="h-4 w-4" /></ChipButton>
          <ChipButton active={el.align === 'right'} onClick={() => onUpdate(el.id, { align: 'right' })}><AlignRight className="h-4 w-4" /></ChipButton>
          <ChipButton active={bold} onClick={() => onUpdate(el.id, { fontStyle: style(!bold, italic) })}><Bold className="h-4 w-4" /></ChipButton>
          <ChipButton active={italic} onClick={() => onUpdate(el.id, { fontStyle: style(bold, !italic) })}><Italic className="h-4 w-4" /></ChipButton>
        </div>
        <SliderRow label="Size" min={8} max={240} value={el.fontSize} onChange={(v) => onUpdate(el.id, { fontSize: v }, true)} />
        <SliderRow label="Letter spacing" min={-4} max={40} step={0.5} value={el.letterSpacing} onChange={(v) => onUpdate(el.id, { letterSpacing: v }, true)} />
        <SliderRow label="Rotation" min={-180} max={180} value={el.rotation} format={(v) => `${Math.round(v)}°`} onChange={(v) => onUpdate(el.id, { rotation: v }, true)} />
      </Section>
      <Section title="Colour">
        <ColorRow value={el.fill} onChange={(c) => onUpdate(el.id, { fill: c ?? '#1c1a17' })} />
        <ColorRow label="Background" allowNone value={el.background} onChange={(c) => onUpdate(el.id, { background: c })} />
      </Section>
    </>
  )
}

// ---------------------------------------------------------------------------
// add text
// ---------------------------------------------------------------------------
export function TextPanel({ doc, onAdd }: { doc: DesignDoc; onAdd: (el: DesignElement) => void }) {
  const add = (text: string, font: string, size: number, extra: Partial<TextEl> = {}) => {
    const w = doc.width * 0.7
    onAdd({
      id: uid('text'), type: 'text', text, x: (doc.width - w) / 2, y: doc.height * 0.45, w, rotation: 0,
      fontFamily: font, fontSize: size * (doc.width / 600), fill: '#1c1a17', align: 'center', letterSpacing: 0,
      fontStyle: 'normal', background: null, padding: 0, ...extra,
    })
  }
  const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <Section title="Add text">
      <div className="grid gap-2">
        <button className="rounded-xl border border-line bg-card px-4 py-3 text-left font-display text-2xl font-semibold hover:border-ink/40" onClick={() => add('Add a heading', 'Fraunces', 44, { fontStyle: 'bold' })}>Add a heading</button>
        <button className="rounded-xl border border-line bg-card px-4 py-3 text-left text-base hover:border-ink/40" onClick={() => add('Add a caption', 'Inter', 26)}>Add a caption</button>
        <button className="rounded-xl border border-line bg-card px-4 py-3 text-left font-hand text-2xl hover:border-ink/40" onClick={() => add('handwritten note', 'Caveat', 44)}>Handwritten note</button>
        <button className="rounded-xl border border-line bg-card px-4 py-3 text-left font-mono text-sm uppercase tracking-widest hover:border-ink/40" onClick={() => add(date.toUpperCase(), 'Space Mono', 20, { letterSpacing: 3, role: 'date' })}>{date}</button>
        <button className="rounded-xl border border-line bg-card px-4 py-3 text-left text-sm hover:border-ink/40" onClick={() => add('label', 'Inter', 22, { background: '#f2c14e', fontStyle: 'bold' })}>
          <span className="rounded bg-butter px-2 py-0.5 font-semibold">Label with background</span>
        </button>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// signatures
// ---------------------------------------------------------------------------
interface SigStyle { fontFamily: string; fontSize: number; fill: string; align: 'left' | 'center' | 'right'; letterSpacing: number; rotation: number; background: string | null; symbol: string; fontStyle: TextEl['fontStyle'] }
interface SigFields { message: string; names: string; date: string; location: string; event: string }

const year = new Date().getFullYear()
const SIG_PRESETS: { name: string; fields: Partial<SigFields>; style: Partial<SigStyle> }[] = [
  { name: 'Made with love', fields: { message: 'made with love' }, style: { fontFamily: 'Caveat', fontSize: 44, symbol: '♡', fontStyle: 'bold' } },
  { name: 'Our little memories', fields: { message: 'our little memories' }, style: { fontFamily: 'Homemade Apple', fontSize: 30, symbol: '✿' } },
  { name: 'Best day ever', fields: { message: 'BEST DAY EVER' }, style: { fontFamily: 'Permanent Marker', fontSize: 40, symbol: '★', rotation: -4 } },
  { name: 'Together forever', fields: { message: 'together forever' }, style: { fontFamily: 'Dancing Script', fontSize: 46, symbol: '∞', fontStyle: 'bold' } },
  { name: 'A moment to remember', fields: { message: 'a moment to remember' }, style: { fontFamily: 'Fraunces', fontSize: 32, symbol: '✦', fontStyle: 'italic' } },
  { name: 'Friends since…', fields: { message: `friends since ${year - 5}` }, style: { fontFamily: 'Caveat', fontSize: 44, symbol: '☺', fontStyle: 'bold' } },
  { name: 'Date & location', fields: { message: '', location: 'Jaipur, India' }, style: { fontFamily: 'Space Mono', fontSize: 20, letterSpacing: 2, symbol: '', fontStyle: 'normal' } },
]
const SYMBOLS = ['', '♡', '♥', '✦', '★', '☆', '✿', '☺', '∞', '✧', '♪', '☀', '❄']

const defaultStyle: SigStyle = { fontFamily: 'Caveat', fontSize: 44, fill: '#1c1a17', align: 'center', letterSpacing: 0, rotation: 0, background: null, symbol: '♡', fontStyle: 'bold' }

function composeSignature(f: SigFields, s: SigStyle) {
  const lines: string[] = []
  const sym = s.symbol ? ` ${s.symbol}` : ''
  if (f.message.trim()) lines.push(f.message.trim() + sym)
  if (f.names.trim()) lines.push(f.names.trim() + (f.message.trim() ? '' : sym))
  if (f.event.trim()) lines.push(f.event.trim())
  const meta = [f.date.trim(), f.location.trim()].filter(Boolean).join('  ·  ')
  if (meta) lines.push(meta)
  return lines.join('\n') || 'your signature' + sym
}

export function SignaturePanel({ doc, selected, onAdd, onUpdate, signedIn }: {
  doc: DesignDoc; selected: DesignElement | null; onAdd: (el: DesignElement) => void; onUpdate: Update; signedIn: boolean
}) {
  const toast = useToast()
  const today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const [fields, setFields] = useState<SigFields>({ message: 'made with love', names: '', date: today, location: '', event: '' })
  const [style, setStyle] = useState<SigStyle>(defaultStyle)
  const [saved, setSaved] = useState<SignatureStyleRow[]>([])
  const editing = selected?.type === 'text' && selected.role === 'signature' ? selected : null

  useEffect(() => {
    if (signedIn) listSignatureStyles().then(setSaved).catch(() => {})
  }, [signedIn])

  const scale = doc.width / 600
  const toEl = (f = fields, s = style): Partial<TextEl> => ({
    text: composeSignature(f, s), fontFamily: s.fontFamily, fontSize: s.fontSize * scale, fill: s.fill, align: s.align,
    letterSpacing: s.letterSpacing, rotation: s.rotation, background: s.background, fontStyle: s.fontStyle, padding: 0,
  })
  const apply = (f: SigFields, s: SigStyle) => {
    setFields(f); setStyle(s)
    if (editing) onUpdate(editing.id, toEl(f, s), true)
  }
  const add = () => {
    const w = doc.width * 0.8
    onAdd({ id: uid('sig'), type: 'text', role: 'signature', x: (doc.width - w) / 2, y: doc.height - doc.height * 0.1 - 80 * scale, w, ...toEl() } as TextEl)
  }

  return (
    <>
      <Section title="Presets">
        <div className="grid grid-cols-2 gap-1.5">
          {SIG_PRESETS.map((p) => (
            <button key={p.name} onClick={() => apply({ ...fields, message: '', location: '', ...p.fields }, { ...defaultStyle, ...style, ...p.style })}
              className="truncate rounded-xl border border-line bg-card px-3 py-2.5 text-left text-[15px] transition hover:border-ink/40"
              style={{ fontFamily: `"${p.style.fontFamily}"`, fontSize: p.style.fontFamily === 'Space Mono' ? 12 : p.style.fontFamily === 'Homemade Apple' ? 12 : 17 }}>
              {p.name}
            </button>
          ))}
        </div>
      </Section>
      <Section title={editing ? 'Editing selected signature' : 'Your signature'}>
        {([['message', 'Message'], ['names', 'Names — yours & friends'], ['event', 'Event'], ['date', 'Date'], ['location', 'Location']] as const).map(([k, label]) => (
          <label key={k} className="block">
            <span className="mb-1 block text-sm font-medium text-ink-2">{label}</span>
            <input className="field !py-2" value={fields[k]} maxLength={80} placeholder={k === 'names' ? 'Aanya, Kabir & Meera' : k === 'location' ? 'Mumbai' : k === 'event' ? "Riya's 21st" : ''}
              onChange={(e) => apply({ ...fields, [k]: e.target.value }, style)} />
          </label>
        ))}
        <div>
          <div className="label-mono mb-2">Symbol</div>
          <div className="flex flex-wrap gap-1">
            {SYMBOLS.map((s) => (
              <button key={s || 'none'} onClick={() => apply(fields, { ...style, symbol: s })}
                className={clsx('grid h-9 w-9 place-items-center rounded-lg border text-lg', style.symbol === s ? 'border-ink bg-ink text-paper' : 'border-line bg-card')}>
                {s || <span className="text-xs text-ink-3">none</span>}
              </button>
            ))}
          </div>
        </div>
      </Section>
      <Section title="Style">
        <div className="grid grid-cols-2 gap-1.5">
          {FONT_CHOICES.filter((f) => f.kind === 'hand' || f.family === 'Fraunces' || f.family === 'Space Mono' || f.family === 'Inter').map((f) => (
            <button key={f.family} onClick={() => apply(fields, { ...style, fontFamily: f.family })}
              className={clsx('truncate rounded-xl border px-3 py-2 text-left', style.fontFamily === f.family ? 'border-ink bg-ink text-paper' : 'border-line bg-card')}
              style={{ fontFamily: `"${f.family}"` }}>{f.label}</button>
          ))}
        </div>
        <ColorRow value={style.fill} onChange={(c) => apply(fields, { ...style, fill: c ?? '#1c1a17' })} />
        <ColorRow label="Background" allowNone value={style.background} onChange={(c) => apply(fields, { ...style, background: c })} />
        <div className="flex gap-1.5">
          {(['left', 'center', 'right'] as const).map((al) => (
            <ChipButton key={al} active={style.align === al} onClick={() => apply(fields, { ...style, align: al })}>
              {al === 'left' ? <AlignLeft className="h-4 w-4" /> : al === 'center' ? <AlignCenter className="h-4 w-4" /> : <AlignRight className="h-4 w-4" />}
            </ChipButton>
          ))}
        </div>
        <SliderRow label="Size" min={10} max={120} value={style.fontSize} onChange={(v) => apply(fields, { ...style, fontSize: v })} />
        <SliderRow label="Letter spacing" min={-2} max={20} step={0.5} value={style.letterSpacing} onChange={(v) => apply(fields, { ...style, letterSpacing: v })} />
        <SliderRow label="Tilt" min={-30} max={30} value={style.rotation} format={(v) => `${v}°`} onChange={(v) => apply(fields, { ...style, rotation: v })} />
        {!editing && <Button className="w-full" variant="primary" onClick={add}><Pencil className="h-4 w-4" /> Add signature to design</Button>}
        {editing && <p className="text-sm text-ink-3">Changes apply to the selected signature instantly. Drag it on the canvas to position it.</p>}
      </Section>
      {signedIn && (
        <Section title="Favourite styles" action={
          <button className="inline-flex items-center gap-1 text-xs font-medium text-red" onClick={async () => {
            const name = window.prompt('Name this signature style', style.fontFamily)
            if (!name) return
            try {
              await saveSignatureStyle(name, { ...style, ...fields })
              setSaved(await listSignatureStyles())
              toast('success', 'Signature style saved')
            } catch (e) { toast('error', errorMessage(e)) }
          }}><Heart className="h-3.5 w-3.5" /> Save current</button>
        }>
          {saved.length === 0 && <p className="text-sm text-ink-3">Save a style to reuse it on future strips.</p>}
          <div className="space-y-1.5">
            {saved.map((s) => {
              const st = s.style as unknown as SigStyle & SigFields
              return (
                <div key={s.id} className="flex items-center gap-2">
                  <button className="flex-1 truncate rounded-xl border border-line bg-card px-3 py-2 text-left" style={{ fontFamily: `"${st.fontFamily}"`, color: st.fill }}
                    onClick={() => apply(
                      { message: st.message ?? '', names: st.names ?? '', date: today, location: st.location ?? '', event: st.event ?? '' },
                      { ...defaultStyle, ...st },
                    )}>{s.name}</button>
                  <button aria-label="Delete style" className="rounded-lg p-2 text-ink-3 hover:text-red" onClick={async () => {
                    await deleteSignatureStyle(s.id); setSaved((x) => x.filter((y) => y.id !== s.id))
                  }}><Trash2 className="h-4 w-4" /></button>
                </div>
              )
            })}
          </div>
        </Section>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// stickers
// ---------------------------------------------------------------------------
export function StickerPanel({ doc, onAdd, suggested }: { doc: DesignDoc; onAdd: (el: DesignElement) => void; suggested?: string[] }) {
  const [cat, setCat] = useState<StickerCategory | 'theme'>(suggested?.length ? 'theme' : 'hearts')
  const list = cat === 'theme' ? (suggested ?? []).map((id) => STICKER_MAP.get(id)).filter(Boolean) as typeof STICKERS : STICKERS.filter((s) => s.category === cat)
  const add = (id: string) => {
    const size = Math.min(doc.width, doc.height) * 0.2
    const ratio = STICKER_MAP.get(id)?.ratio ?? 1
    const w = size * ratio
    onAdd({
      id: uid('stk'), type: 'sticker', sticker: id, w, h: size,
      x: doc.width / 2 - w / 2 + (Math.random() - 0.5) * doc.width * 0.3,
      y: doc.height / 2 - size / 2 + (Math.random() - 0.5) * doc.height * 0.2,
      rotation: Math.round((Math.random() - 0.5) * 20),
    })
  }
  return (
    <Section title="Stickers">
      <div className="-mx-1 flex gap-1 overflow-x-auto pb-1 scroll-thin">
        {suggested?.length ? <ChipButton active={cat === 'theme'} onClick={() => setCat('theme')} className="shrink-0">Theme</ChipButton> : null}
        {STICKER_CATEGORIES.map((c) => (
          <ChipButton key={c.id} active={cat === c.id} onClick={() => setCat(c.id)} className="shrink-0">{c.label}</ChipButton>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {list.map((s) => (
          <button key={s.id} title={s.name} onClick={() => add(s.id)}
            draggable onDragStart={(e) => e.dataTransfer.setData('text/sticker', s.id)}
            className="grid aspect-square place-items-center rounded-xl border border-transparent bg-paper p-2 transition hover:-rotate-3 hover:scale-105 hover:border-line">
            <img src={stickerDataUrl(s.id)} alt={s.name} className="max-h-full max-w-full" loading="lazy" />
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-3">Tap a sticker to add it, then drag, resize and rotate it on the canvas.</p>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// draw
// ---------------------------------------------------------------------------
export function DrawPanel({ active, setActive, style, setStyle, onClearDoodles, doodleCount }: {
  active: boolean; setActive: (v: boolean) => void; style: { stroke: string; strokeWidth: number }; setStyle: (s: { stroke: string; strokeWidth: number }) => void
  onClearDoodles: () => void; doodleCount: number
}) {
  return (
    <Section title="Doodle">
      <Button className="w-full" variant={active ? 'primary' : 'outline'} onClick={() => setActive(!active)}>
        <Pencil className="h-4 w-4" /> {active ? 'Drawing — tap to stop' : 'Start drawing'}
      </Button>
      <ColorRow value={style.stroke} onChange={(c) => setStyle({ ...style, stroke: c ?? '#1c1a17' })} />
      <SliderRow label="Brush size" min={2} max={40} value={style.strokeWidth} onChange={(v) => setStyle({ ...style, strokeWidth: v })} />
      <div className="flex items-center gap-3 rounded-xl bg-paper p-3">
        <span className="rounded-full" style={{ width: Math.max(4, style.strokeWidth), height: Math.max(4, style.strokeWidth), background: style.stroke }} />
        <span className="text-sm text-ink-3">Draw directly on the design with your finger or mouse.</span>
      </div>
      {doodleCount > 0 && (
        <Button variant="ghost" size="sm" onClick={onClearDoodles}><Eraser className="h-4 w-4" /> Clear all doodles ({doodleCount})</Button>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------------------
// background + layout
// ---------------------------------------------------------------------------
const PATTERNS: { id: BackgroundPattern; label: string }[] = [
  { id: 'none', label: 'Plain' }, { id: 'dots', label: 'Dots' }, { id: 'grid', label: 'Grid' }, { id: 'stripes', label: 'Stripes' },
  { id: 'checker', label: 'Checks' }, { id: 'hearts', label: 'Hearts' }, { id: 'paper', label: 'Paper' }, { id: 'film', label: 'Film' },
]

export function BackgroundPanel({ doc, commit }: { doc: DesignDoc; commit: (d: DesignDoc | ((d: DesignDoc) => DesignDoc), coalesce?: boolean) => void }) {
  const toast = useToast()
  const bg = doc.background
  const set = (patch: Partial<DesignDoc['background']>, co = false) => commit((d) => ({ ...d, background: { ...d.background, ...patch } }), co)
  return (
    <Section title="Background">
      <ColorRow value={bg.color} onChange={(c) => set({ color: c ?? '#ffffff' })} />
      <div>
        <div className="label-mono mb-2">Pattern</div>
        <div className="grid grid-cols-4 gap-1.5">
          {PATTERNS.map((p) => <ChipButton key={p.id} active={bg.pattern === p.id} onClick={() => set({ pattern: p.id })}>{p.label}</ChipButton>)}
        </div>
      </div>
      {bg.pattern !== 'none' && (
        <ColorRow label="Pattern colour" value={bg.patternColor} swatches={['#ffffff99', '#ffffff40', '#00000014', '#00000030', '#f2c14e66', '#f5a3b7aa', '#9cc0d8aa', '#d9402b55', '#ff3fa422']}
          onChange={(c) => set({ patternColor: c ?? '#00000014' })} />
      )}
      <div>
        <div className="label-mono mb-2">Background image</div>
        <div className="flex gap-2">
          <label className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border border-line bg-card text-sm font-medium hover:border-ink">
            <ImagePlus className="h-4 w-4" /> {bg.image ? 'Change image' : 'Upload image'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                const img = await prepareUpload(f)
                set({ image: registerLocal(img.blob, img.width, img.height), imageOpacity: 1 })
              } catch (err) { toast('error', errorMessage(err)) }
            }} />
          </label>
          {bg.image && <Button variant="ghost" size="sm" onClick={() => set({ image: null })}>Remove</Button>}
        </div>
        {bg.image && <div className="mt-3"><SliderRow label="Image opacity" min={0.1} max={1} step={0.05} value={bg.imageOpacity ?? 1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ imageOpacity: v }, true)} /></div>}
      </div>
    </Section>
  )
}

export function LayoutPanel({ doc, commit, onAddFrame, onResizeCanvas, onSelectFrame, onDeleteFrame, selectedId }: {
  doc: DesignDoc; commit: (d: DesignDoc | ((d: DesignDoc) => DesignDoc), coalesce?: boolean) => void
  onAddFrame: () => void; onResizeCanvas?: (w: number, h: number) => void
  onSelectFrame: (id: string) => void; onDeleteFrame: (id: string) => void; selectedId: string | null
}) {
  const frames = doc.elements.filter((e): e is PhotoEl => e.type === 'photo').sort((a, b) => a.slot - b.slot)
  const generated = !!doc.meta.layout && LAYOUTS.some((l) => l.id === doc.meta.layout)
  const count = doc.elements.filter((e) => e.type === 'photo').length
  const theme = getTheme(doc.meta.themeId)
  return (
    <>
      {generated && (
        <>
          <Section title="Theme">
            <div className="grid grid-cols-3 gap-1.5">
              {THEMES.map((t) => (
                <button key={t.id} title={t.name} onClick={() => commit((d) => regenerate(d, { themeId: t.id }))}
                  className={clsx('flex h-14 flex-col justify-end rounded-xl border p-1.5 text-left text-[10px] font-semibold leading-tight transition', doc.meta.themeId === t.id ? 'border-red ring-2 ring-red/30' : 'border-line')}
                  style={{ background: t.swatch.bg, color: t.swatch.fg }}>
                  {t.name}
                </button>
              ))}
            </div>
          </Section>
          <Section title="Layout">
            <div className="grid grid-cols-2 gap-1.5">
              {layoutsFor(count).map((l) => (
                <ChipButton key={l.id} active={doc.meta.layout === l.id} onClick={() => commit((d) => regenerate(d, { layout: l.id }))}>{l.name}</ChipButton>
              ))}
            </div>
            <SliderRow label="Photo spacing" min={0} max={120} value={doc.meta.gap ?? 20} onChange={(v) => commit((d) => regenerate(d, { gap: v }), true)} />
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink-2">Number of photos</span>
              <div className="flex items-center gap-2">
                <ChipButton onClick={() => count > 1 && commit((d) => regenerate(d, { count: count - 1, layout: layoutsFor(count - 1).some((l) => l.id === d.meta.layout) ? undefined : 'strip' }))}>−</ChipButton>
                <span className="w-6 text-center font-mono">{count}</span>
                <ChipButton onClick={() => count < MAX_PHOTOS && commit((d) => regenerate(d, { count: count + 1, layout: layoutsFor(count + 1).some((l) => l.id === d.meta.layout) ? undefined : 'strip' }))}>+</ChipButton>
              </div>
            </div>
            <p className="text-xs text-ink-3">Current theme: {theme.name}. Changing layout keeps your photos, crops and the elements you added.</p>
          </Section>
        </>
      )}
      <Section title="Photo frames">
        <Button variant="outline" size="sm" className="w-full" onClick={onAddFrame} disabled={count >= MAX_PHOTOS}><Plus className="h-4 w-4" /> Add a photo frame</Button>
        {frames.length > 0 && (
          <ul className="space-y-1.5" aria-label="Photo frames in this design">
            {frames.map((f) => (
              <li key={f.id} className={clsx('flex items-center gap-2 rounded-xl border px-2.5 py-1.5', selectedId === f.id ? 'border-red bg-red/5' : 'border-line')}>
                <button className="flex flex-1 items-center gap-2 text-left text-sm" onClick={() => onSelectFrame(f.id)}>
                  <span className="grid h-7 w-7 place-items-center rounded-md bg-paper-2 font-mono text-xs">{f.slot + 1}</span>
                  <span className="font-medium">Frame {f.slot + 1}</span>
                  <span className="text-xs text-ink-3">{f.src ? 'has a photo' : 'empty'}</span>
                </button>
                <button className="rounded-full p-1.5 text-red hover:bg-red/10" onClick={() => onDeleteFrame(f.id)} aria-label={`Delete frame ${f.slot + 1}`} title="Delete frame">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-3">Frames can be placed anywhere — drag, resize and rotate them freely. Tap a frame and press Delete, or use the bin, to remove it. Undo brings it back.</p>
      </Section>
      {onResizeCanvas && (
        <Section title="Canvas size">
          <CanvasSize doc={doc} onResize={onResizeCanvas} />
        </Section>
      )}
    </>
  )
}

function CanvasSize({ doc, onResize }: { doc: DesignDoc; onResize: (w: number, h: number) => void }) {
  const [w, setW] = useState(doc.width)
  const [h, setH] = useState(doc.height)
  useEffect(() => { setW(doc.width); setH(doc.height) }, [doc.width, doc.height])
  return (
    <div className="flex items-end gap-2">
      <label className="flex-1"><span className="mb-1 block text-sm text-ink-2">Width</span><input className="field !py-2" type="number" min={200} max={4000} value={w} onChange={(e) => setW(Number(e.target.value))} /></label>
      <label className="flex-1"><span className="mb-1 block text-sm text-ink-2">Height</span><input className="field !py-2" type="number" min={200} max={6000} value={h} onChange={(e) => setH(Number(e.target.value))} /></label>
      <Button size="sm" variant="outline" onClick={() => onResize(Math.min(4000, Math.max(200, w)), Math.min(6000, Math.max(200, h)))}>Apply</Button>
    </div>
  )
}
