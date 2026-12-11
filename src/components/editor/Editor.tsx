import { draftChatTarget, draftStore } from '../../lib/draft'
import { sendPhotos } from '../../lib/messages'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import {
  ArrowLeft, Undo2, Redo2, Save, Download, QrCode, LayoutTemplate, Image as ImageIcon, Type, PenLine, Sticker as StickerIcon,
  Brush, PaintBucket, X, ChevronDown, Printer, Upload, Camera, Globe, Check, Send,
} from 'lucide-react'
import { DesignCanvas, type DesignCanvasHandle } from './DesignCanvas'
import { useDesign } from './useDesign'
import {
  BackgroundPanel, DrawPanel, ElementActions, LayoutPanel, PhotoInspector, SignaturePanel, StickerPanel, TextInspector, TextPanel,
} from './panels'
import { Section } from './controls'
import { CameraCaptureModal } from '../Camera'
import { ShareDialog } from '../ShareDialog'
import { PublishDialog } from '../PublishDialog'
import { Button, Modal, useToast } from '../ui'
import {
  collectRefs, uid, isLocal, photoElements, stripPhotos, refKey,
  type AssetRef, type DesignDoc, type DesignElement, type PhotoEl,
  type TextEl,
} from '../../lib/design'
import { ensureFont } from '../../lib/fonts'
import { canvasToBlob, downloadBlob, loadRef, prepareUpload, registerLocal, safeFilename, resolveRef } from '../../lib/images'
import { loadStickerImage } from '../../lib/stickers'
import { getTheme } from '../../lib/themes'
import { saveProject, saveTemplate } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { errorMessage } from '../../lib/supabase'
import type { ProjectKind } from '../../lib/types'

type Tab = 'layout' | 'photos' | 'text' | 'signature' | 'stickers' | 'draw' | 'background'
const TABS: { id: Tab; label: string; icon: typeof ImageIcon }[] = [
  { id: 'layout', label: 'Layout', icon: LayoutTemplate },
  { id: 'photos', label: 'Photos', icon: ImageIcon },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'signature', label: 'Sign', icon: PenLine },
  { id: 'stickers', label: 'Stickers', icon: StickerIcon },
  { id: 'draw', label: 'Draw', icon: Brush },
  { id: 'background', label: 'Backdrop', icon: PaintBucket },
]

export interface EditorProps {
  initialDoc: DesignDoc
  initialTitle: string
  kind: ProjectKind
  mode: 'project' | 'template'
  projectId?: string
  templateId?: string
  roomId?: string | null
  /** extra photos available in the tray (e.g. from a booth session or a room) */
  tray?: AssetRef[]
  backTo: string
}

async function preload(doc: DesignDoc) {
  await Promise.allSettled([
    ...collectRefs(doc).map((r) => loadRef(r)),
    ...doc.elements.filter((e) => e.type === 'sticker').map((e) => loadStickerImage((e as { sticker: string }).sticker)),
    ...doc.elements.filter((e) => e.type === 'text').map((e) => ensureFont((e as TextEl).fontFamily, (e as TextEl).fontStyle)),
  ])
  await new Promise((r) => requestAnimationFrame(() => r(null))) // let remounted text nodes draw
  await new Promise((r) => setTimeout(r, 300)) // let processed photos settle
}

export function Editor(props: EditorProps) {
  const { initialDoc, kind, mode, roomId, backTo } = props
  const navigate = useNavigate()
  const toast = useToast()
  const { user } = useAuth()
  const d = useDesign(initialDoc)
  const { doc, commit, updateElement, addElement, removeElement, reorder, undo, redo } = d
  const [title, setTitle] = useState(props.initialTitle)
  const [projectId, setProjectId] = useState(props.projectId)
  const [templateId, setTemplateId] = useState(props.templateId)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>(mode === 'template' || kind === 'custom' ? 'layout' : 'photos')
  const [panelOpen, setPanelOpen] = useState(true)
  const [cropMode, setCropMode] = useState(false)
  const [drawing, setDrawing] = useState(false)
  const [drawStyle, setDrawStyle] = useState({ stroke: '#d9402b', strokeWidth: 10 })
  const [saving, setSaving] = useState<null | 'project' | 'template'>(null)
  const [menu, setMenu] = useState<null | 'download' | 'save'>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [templateNameOpen, setTemplateNameOpen] = useState(false)
  const [templateName, setTemplateName] = useState(mode === 'template' ? props.initialTitle : `${props.initialTitle} template`)
  const [cameraFor, setCameraFor] = useState<string | 'new' | null>(null)
  const [tray, setTray] = useState<AssetRef[]>(() => {
    const seen = new Set<string>()
    return [...(props.tray ?? []), ...photoElements(initialDoc).flatMap((p) => (p.src ? [p.src] : []))].filter((r) => {
      const k = refKey(r); if (seen.has(k)) return false; seen.add(k); return true
    })
  })
  const fileInput = useRef<HTMLInputElement>(null)
  const fileTarget = useRef<string | 'many' | null>(null)
  const canvasRef = useRef<DesignCanvasHandle>(null)
  const previewRef = useRef<DesignCanvasHandle>(null)
  const stageBox = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 600, h: 600 })

  const selected = useMemo(() => doc.elements.find((e) => e.id === selectedId) ?? null, [doc.elements, selectedId])
  const theme = getTheme(doc.meta.themeId)
  const photos = photoElements(doc)
  const emptySlots = photos.filter((p) => !p.src).length

  // fit canvas into the available area
  useEffect(() => {
    const el = stageBox.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox({ w: Math.max(100, e.contentRect.width - 32), h: Math.max(100, e.contentRect.height - 32) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => { if (selected?.type !== 'photo') setCropMode(false) }, [selected?.type])
  useEffect(() => { if (drawing) setSelectedId(null) }, [drawing])

  // warn before leaving with unsaved changes
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (d.isDirty()) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [d])

  // keyboard shortcuts
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable]')) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
      else if (selected && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); removeElement(selected.id); setSelectedId(null) }
      else if (selected && e.key.startsWith('Arrow') && !selected.locked) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        updateElement(selected.id, { x: selected.x + dx, y: selected.y + dy }, true)
      } else if (e.key === 'Escape') { setSelectedId(null); setDrawing(false) }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [selected, undo, redo, removeElement, updateElement])

  // ---------------------------------------------------------------------------
  // photos
  // ---------------------------------------------------------------------------
  const placeInto = useCallback((slotId: string | null, ref: AssetRef) => {
    commit((cur) => {
      const target = slotId ? cur.elements.find((e) => e.id === slotId && e.type === 'photo') : photoElements(cur).find((p) => !p.src)
      if (target) {
        return { ...cur, elements: cur.elements.map((e) => (e.id === target.id ? { ...(e as PhotoEl), src: ref, crop: { zoom: 1, ox: 0, oy: 0 } } : e)) }
      }
      return { ...cur, elements: [...cur.elements, newFrame(cur)] .map((e, i, arr) => (i === arr.length - 1 ? { ...(e as PhotoEl), src: ref } : e)) }
    })
  }, [commit])

  const addToTray = (ref: AssetRef) => setTray((t) => (t.some((x) => refKey(x) === refKey(ref)) ? t : [...t, ref]))

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    const target = fileTarget.current
    let placed = 0
    for (const f of Array.from(files).slice(0, 24)) {
      try {
        const img = await prepareUpload(f)
        const ref = registerLocal(img.blob, img.width, img.height)
        addToTray(ref)
        if (target && target !== 'many' && placed === 0) placeInto(target, ref)
        else placeInto(null, ref)
        placed++
      } catch (e) { toast('error', errorMessage(e)) }
    }
    if (placed) toast('success', placed === 1 ? 'Photo added' : `${placed} photos added`)
  }
  const pickFiles = (target: string | 'many', multiple = true) => {
    fileTarget.current = target
    if (fileInput.current) { fileInput.current.multiple = multiple; fileInput.current.click() }
  }

  // ---------------------------------------------------------------------------
  // exports
  // ---------------------------------------------------------------------------
  const renderFull = async (width: number) => {
    await preload(doc)
    return canvasRef.current!.exportCanvas(width)
  }
  const exportWidth = Math.min(3600, Math.max(1200, doc.width * 2))

  const download = async (kindOf: 'png' | 'jpeg' | 'print') => {
    setMenu(null)
    try {
      const name = safeFilename(title)
      if (kindOf === 'print') return printSheet(await renderFull(Math.max(1200, doc.width * 2)))
      const c = await renderFull(exportWidth)
      const blob = await canvasToBlob(c, kindOf === 'png' ? 'image/png' : 'image/jpeg', 0.94)
      downloadBlob(blob, `${name}.${kindOf === 'png' ? 'png' : 'jpg'}`)
    } catch (e) { toast('error', errorMessage(e)) }
  }

  const requireAccount = () => {
    if (user) return true
    // keep the edited design (and its in-memory photos) so it is still here after signing in
    if (mode === 'project') draftStore.set({ doc, title, kind, roomId, tray, backTo })
    toast('info', 'Log in or create a free account to save — your design will be waiting.')
    navigate(`/login?next=${encodeURIComponent('/edit/new')}`)
    return false
  }

  const saveCreation = async () => {
    setMenu(null)
    if (!requireAccount()) return
    if (emptySlots > 0 && !window.confirm(`${emptySlots} photo frame${emptySlots > 1 ? 's are' : ' is'} still empty. Save anyway?`)) return
    setSaving('project')
    try {
      setSelectedId(null)
      const full = await renderFull(exportWidth)
      const thumb = await renderFull(480)
      const saved = await saveProject({
        id: projectId, title, kind, themeId: doc.meta.themeId ?? null, roomId: roomId ?? null, doc,
        exportBlob: await canvasToBlob(full, 'image/png'), thumbBlob: await canvasToBlob(thumb, 'image/jpeg', 0.82),
      })
      d.reset(saved.design)
      setProjectId(saved.id)
      toast('success', 'Saved to your gallery')
      if (!projectId) navigate(`/edit/${saved.id}`, { replace: true, state: { justSaved: true } })
    } catch (e) { toast('error', errorMessage(e)) } finally { setSaving(null) }
  }

  const templatePreview = async () => {
    await preload(stripPhotos(doc))
    await new Promise((r) => setTimeout(r, 100))
    return canvasToBlob(await previewRef.current!.exportCanvas(Math.min(1200, doc.width)), 'image/jpeg', 0.88)
  }

  const saveAsTemplate = async (name: string, asNew: boolean) => {
    if (!requireAccount()) return
    setSaving('template')
    try {
      const t = await saveTemplate({ id: mode === 'template' && !asNew ? templateId : undefined, name, doc, previewBlob: await templatePreview() })
      if (mode === 'template') { setTemplateId(t.id); setTitle(t.name); d.markClean() }
      setTemplateNameOpen(false)
      toast('success', mode === 'template' ? 'Template saved' : 'Saved to My Templates')
    } catch (e) { toast('error', errorMessage(e)) } finally { setSaving(null) }
  }

  const doSave = () => (mode === 'template' ? saveAsTemplate(title, false) : saveCreation())

  // opened from a chat ("Booth" in the Message Booth): offer to send the result straight back
  const [chatTarget] = useState(() => (mode === 'project' ? draftChatTarget.get() : null))
  const [sendingChat, setSendingChat] = useState(false)
  const sendToChat = async () => {
    if (!chatTarget || !requireAccount()) return
    if (emptySlots > 0 && !window.confirm(`${emptySlots} photo frame${emptySlots > 1 ? 's are' : ' is'} still empty. Send anyway?`)) return
    setSendingChat(true)
    try {
      setSelectedId(null)
      const full = await renderFull(Math.min(2000, exportWidth))
      await sendPhotos(chatTarget.conversationId, [full], { caption: title.trim().slice(0, 200), look: 'booth' })
      draftChatTarget.clear()
      d.markClean()
      toast('success', `Sent to ${chatTarget.name}`)
      navigate(`/messages/${chatTarget.conversationId}`)
    } catch (e) { toast('error', errorMessage(e)) } finally { setSendingChat(false) }
  }

  const addFrame = () => {
    const el = newFrame(doc)
    addElement(el)
    setSelectedId(el.id)
  }

  const onResizeCanvas = kind === 'custom' || mode === 'template'
    ? (w: number, h: number) => commit((cur) => ({ ...cur, width: w, height: h, meta: { ...cur.meta, layout: 'freeform' } }))
    : undefined

  const duplicate = (el: DesignElement) => {
    const copy = { ...structuredClone(el), id: uid(el.type), x: el.x + 24, y: el.y + 24 } as DesignElement
    if (copy.type === 'photo') copy.slot = photos.length
    addElement(copy)
    setSelectedId(copy.id)
  }

  const canvasW = panelOpen ? box.w : box.w
  return (
    <div className="flex h-[100dvh] flex-col bg-paper-2/60">
      {/* top bar */}
      <header className="z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-card/90 px-2 backdrop-blur sm:px-4">
        <button onClick={() => { if (!d.isDirty() || window.confirm('Leave without saving your changes?')) navigate(backTo) }}
          className="rounded-full p-2 hover:bg-ink/5" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 80))} aria-label="Title"
          className="min-w-0 flex-1 truncate rounded-lg bg-transparent px-2 py-1 font-display text-lg font-semibold hover:bg-ink/5 focus:bg-ink/5 focus:outline-none sm:max-w-xs" />
        <div className="hidden items-center sm:flex">
          <button onClick={undo} disabled={!d.canUndo} className="rounded-full p-2 hover:bg-ink/5 disabled:opacity-30" aria-label="Undo"><Undo2 className="h-5 w-5" /></button>
          <button onClick={redo} disabled={!d.canRedo} className="rounded-full p-2 hover:bg-ink/5 disabled:opacity-30" aria-label="Redo"><Redo2 className="h-5 w-5" /></button>
        </div>
        {chatTarget && (
          <Button variant="ink" size="sm" loading={sendingChat} onClick={sendToChat} title={`Send this to ${chatTarget.name}`} aria-label={`Send this to ${chatTarget.name}`}>
            <Send className="h-4 w-4" /><span className="hidden md:inline">Send to {chatTarget.name.length > 14 ? 'chat' : chatTarget.name}</span>
          </Button>
        )}
        <div className="relative">
          <Button variant="ghost" size="sm" data-menu-trigger aria-haspopup="menu" aria-expanded={menu === 'download'} onClick={() => setMenu(menu === 'download' ? null : 'download')} aria-label="Download"><Download className="h-4 w-4" /><span className="hidden md:inline">Download</span></Button>
          {menu === 'download' && (
            <Menu onClose={() => setMenu(null)}>
              <MenuItem icon={Download} onClick={() => download('png')} label="High-res PNG" hint={`${exportWidth}px wide, lossless`} />
              <MenuItem icon={Download} onClick={() => download('jpeg')} label="JPEG" hint="Smaller file for messaging" />
              <MenuItem icon={Printer} onClick={() => download('print')} label="Print sheet" hint="4×6 in, 300 dpi, two strips" />
            </Menu>
          )}
        </div>
        {mode === 'project' && (
          <Button variant="ghost" size="sm" disabled={!projectId} title={projectId ? 'Share via QR code' : 'Save first to share'} onClick={() => setShareOpen(true)}>
            <QrCode className="h-4 w-4" /><span className="hidden md:inline">Share</span>
          </Button>
        )}
        <div className="relative flex">
          <Button variant="primary" size="sm" className="rounded-r-none pr-3" loading={saving !== null} onClick={doSave}>
            <Save className="h-4 w-4" /> <span>{mode === 'template' ? 'Save template' : projectId ? 'Save' : 'Save'}</span>
          </Button>
          <Button variant="primary" size="sm" className="rounded-l-none border-l border-white/20 px-2" aria-label="More save options" data-menu-trigger aria-haspopup="menu" aria-expanded={menu === 'save'} onClick={() => setMenu(menu === 'save' ? null : 'save')}><ChevronDown className="h-4 w-4" /></Button>
          {menu === 'save' && (
            <Menu onClose={() => setMenu(null)}>
              {mode === 'project' && <MenuItem icon={Save} onClick={saveCreation} label="Save creation" hint="To your private gallery" />}
              <MenuItem icon={LayoutTemplate} onClick={() => { setMenu(null); if (requireAccount()) setTemplateNameOpen(true) }} label={mode === 'template' ? 'Save as a new template' : 'Save as My Template'} hint="Reuse this design with new photos" />
              <MenuItem icon={Globe} onClick={() => { setMenu(null); if (requireAccount()) setPublishOpen(true) }} label="Publish to community" hint="Photos are never included" />
            </Menu>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
        {/* tool rail + panel */}
        <aside className={clsx('z-10 flex shrink-0 flex-col border-line bg-card lg:h-full lg:w-[400px] lg:flex-row lg:border-r', panelOpen ? 'h-[46dvh] border-t lg:border-t-0' : 'h-auto border-t lg:border-t-0')}>
          <nav className="flex shrink-0 justify-between overflow-x-auto border-b border-line px-1 lg:w-[76px] lg:flex-col lg:justify-start lg:gap-1 lg:border-b-0 lg:border-r lg:px-0 lg:py-3" aria-label="Editor tools">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => { if (tab === t.id && panelOpen && window.innerWidth < 1024) setPanelOpen(false); else { setTab(t.id); setPanelOpen(true) } ; setDrawing(t.id === 'draw' ? drawing : false) }}
                className={clsx('flex min-w-[54px] flex-col items-center gap-1 rounded-xl px-2 py-2 text-[11px] font-medium transition lg:mx-2',
                  tab === t.id && panelOpen ? 'text-red' : 'text-ink-3 hover:text-ink')}>
                <t.icon className="h-5 w-5" />{t.label}
              </button>
            ))}
          </nav>
          {panelOpen && (
            <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
              {selected && (
                <div className="border-b-4 border-paper-2">
                  <div className="flex items-center justify-between px-5 pt-4">
                    <span className="label-mono !text-red">Selected · {selected.type === 'text' && selected.role === 'signature' ? 'signature' : selected.type}</span>
                    <button className="rounded-full p-1 hover:bg-ink/5" onClick={() => setSelectedId(null)} aria-label="Deselect"><X className="h-4 w-4" /></button>
                  </div>
                  <div className="px-5 py-3">
                    <ElementActions el={selected} onUpdate={updateElement} onReorder={(dir) => reorder(selected.id, dir)} onDuplicate={() => duplicate(selected)}
                      onDelete={() => { removeElement(selected.id); setSelectedId(null) }} />
                  </div>
                  {selected.type === 'photo' && (
                    <PhotoInspector el={selected} onUpdate={updateElement} cropMode={cropMode} setCropMode={setCropMode}
                      onReplace={() => pickFiles(selected.id, false)} onCamera={() => setCameraFor(selected.id)}
                      onRemovePhoto={() => updateElement(selected.id, { src: undefined })}
                      onDeleteFrame={() => { removeElement(selected.id); setSelectedId(null); toast('info', 'Frame deleted — Undo brings it back') }} />
                  )}
                  {selected.type === 'text' && <TextInspector el={selected} onUpdate={updateElement} />}
                  {(selected.type === 'sticker' || selected.type === 'doodle') && (
                    <Section title={selected.type}>
                      <p className="text-sm text-ink-3">Drag to move. Use the handles to resize and rotate.</p>
                    </Section>
                  )}
                </div>
              )}
              {tab === 'layout' && <LayoutPanel doc={doc} commit={commit} onAddFrame={addFrame} onResizeCanvas={onResizeCanvas}
                selectedId={selectedId} onSelectFrame={(id) => setSelectedId(id)}
                onDeleteFrame={(id) => { removeElement(id); if (selectedId === id) setSelectedId(null); toast('info', 'Frame deleted — Undo brings it back') }} />}
              {tab === 'photos' && (
                <PhotosTray tray={tray} doc={doc} emptySlots={emptySlots} onUpload={() => pickFiles('many')} onCamera={() => setCameraFor('new')}
                  onPick={(ref) => placeInto(selected?.type === 'photo' ? selected.id : null, ref)} selectedIsPhoto={selected?.type === 'photo'} />
              )}
              {tab === 'text' && <TextPanel doc={doc} onAdd={(el) => { addElement(el); setSelectedId(el.id) }} />}
              {tab === 'signature' && <SignaturePanel doc={doc} selected={selected} signedIn={!!user} onAdd={(el) => { addElement(el); setSelectedId(el.id) }} onUpdate={updateElement} />}
              {tab === 'stickers' && <StickerPanel doc={doc} suggested={doc.meta.themeId ? theme.stickers : undefined} onAdd={(el) => { addElement(el); setSelectedId(el.id) }} />}
              {tab === 'draw' && (
                <DrawPanel active={drawing} setActive={setDrawing} style={drawStyle} setStyle={setDrawStyle}
                  doodleCount={doc.elements.filter((e) => e.type === 'doodle').length}
                  onClearDoodles={() => commit((cur) => ({ ...cur, elements: cur.elements.filter((e) => e.type !== 'doodle') }))} />
              )}
              {tab === 'background' && <BackgroundPanel doc={doc} commit={commit} />}
            </div>
          )}
        </aside>

        {/* canvas */}
        <main ref={stageBox} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const id = e.dataTransfer.getData('text/sticker')
            if (id) setTab('stickers')
            if (e.dataTransfer.files?.length) { fileTarget.current = 'many'; onFiles(e.dataTransfer.files) }
          }}>
          <div className="absolute inset-0 opacity-60" style={{ backgroundImage: 'radial-gradient(#c9bfae 1px, transparent 1px)', backgroundSize: '18px 18px' }} />
          <div className="relative shadow-lift" style={{ lineHeight: 0 }}>
            <DesignCanvas
              ref={canvasRef}
              doc={doc}
              width={canvasW}
              height={box.h}
              selectedId={selectedId}
              onSelect={(id) => { setSelectedId(id); if (id) setPanelOpen(true) }}
              onChangeElement={(id, patch) => updateElement(id, patch)}
              onAddElement={addElement}
              onSlotClick={(el) => { setSelectedId(el.id); pickFiles(el.id, false) }}
              tool={drawing ? 'draw' : 'select'}
              drawStyle={drawStyle}
              cropMode={cropMode}
            />
          </div>
          {drawing && (
            <button onClick={() => setDrawing(false)} className="absolute top-3 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-lift">
              <Check className="mr-1 inline h-4 w-4" /> Done drawing
            </button>
          )}
          {cropMode && (
            <button onClick={() => setCropMode(false)} className="absolute top-3 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-lift">
              <Check className="mr-1 inline h-4 w-4" /> Done cropping
            </button>
          )}
          <div className="absolute bottom-3 left-3 flex gap-1 sm:hidden">
            <button onClick={undo} disabled={!d.canUndo} className="rounded-full bg-card p-2.5 shadow-print disabled:opacity-40" aria-label="Undo"><Undo2 className="h-4 w-4" /></button>
            <button onClick={redo} disabled={!d.canRedo} className="rounded-full bg-card p-2.5 shadow-print disabled:opacity-40" aria-label="Redo"><Redo2 className="h-4 w-4" /></button>
          </div>
          {emptySlots > 0 && (
            <div className="absolute bottom-3 right-3 rounded-full bg-card px-3 py-1.5 text-xs font-medium text-ink-2 shadow-print">
              {emptySlots} empty frame{emptySlots > 1 ? 's' : ''} — tap one to add a photo
            </div>
          )}
        </main>
      </div>

      {/* hidden template-preview renderer (no personal photos) */}
      <div aria-hidden className="pointer-events-none fixed -left-[9999px] top-0 opacity-0">
        <DesignCanvas ref={previewRef} doc={stripPhotos(doc)} width={600} height={1800} interactive={false} />
      </div>

      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />

      <CameraCaptureModal open={cameraFor !== null} onClose={() => setCameraFor(null)} onCaptured={(img) => {
        const ref = registerLocal(img.blob, img.width, img.height)
        addToTray(ref)
        placeInto(cameraFor === 'new' ? null : cameraFor, ref)
      }} />

      {projectId && <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} target={{ type: 'project', id: projectId, title }} />}

      <Modal open={templateNameOpen} onClose={() => setTemplateNameOpen(false)} title="Save as My Template">
        <p className="mb-4 text-[15px] text-ink-2">Your layout, frames, text, stickers and background are saved. Photos are left out so you can reuse it for new sessions.</p>
        <input className="field" value={templateName} maxLength={60} onChange={(e) => setTemplateName(e.target.value)} placeholder="Template name" />
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setTemplateNameOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={saving === 'template'} disabled={!templateName.trim()} onClick={() => saveAsTemplate(templateName, true)}>Save template</Button>
        </div>
      </Modal>

      <PublishDialog open={publishOpen} onClose={() => setPublishOpen(false)} defaultName={mode === 'template' ? title : title.replace(/^Untitled.*/, 'My booth')}
        sourceTemplateId={templateId ?? null} doc={doc} makePreview={templatePreview} />
    </div>
  )
}

function newFrame(doc: DesignDoc): PhotoEl {
  const n = photoElements(doc).length
  const size = Math.min(doc.width, doc.height) * 0.42
  return {
    id: uid('photo'), type: 'photo', slot: n, x: doc.width / 2 - size / 2 + ((n % 3) - 1) * size * 0.15, y: doc.height / 2 - size / 2 + ((n % 2) ? 1 : -1) * size * 0.1,
    w: size, h: size * 1.2, rotation: 0, crop: { zoom: 1, ox: 0, oy: 0 },
    adjust: { brightness: 0, contrast: 0, saturation: 0, filter: 'none' },
    frame: { color: '#ffffff', width: Math.round(size * 0.04), radius: 6, shadow: true },
  }
}

function PhotosTray({ tray, doc, emptySlots, onUpload, onCamera, onPick, selectedIsPhoto }: {
  tray: AssetRef[]; doc: DesignDoc; emptySlots: number; onUpload: () => void; onCamera: () => void; onPick: (r: AssetRef) => void; selectedIsPhoto: boolean
}) {
  const used = new Set(photoElements(doc).flatMap((p) => (p.src ? [refKey(p.src)] : [])))
  return (
    <Section title="Photos">
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" onClick={onUpload}><Upload className="h-4 w-4" /> Upload photos</Button>
        <Button variant="outline" size="sm" onClick={onCamera}><Camera className="h-4 w-4" /> Take a photo</Button>
      </div>
      <p className="text-xs text-ink-3">
        {selectedIsPhoto ? 'Tap a photo to put it in the selected frame.' : emptySlots ? 'Tap a photo to fill the next empty frame. You can select several files at once.' : 'All frames are filled — tap a photo to add a new frame with it.'}
      </p>
      {tray.length > 0 ? (
        <div className="grid grid-cols-3 gap-2">
          {tray.map((r) => <TrayThumb key={refKey(r)} refv={r} used={used.has(refKey(r))} onClick={() => onPick(r)} />)}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-ink-3">Photos you take or upload appear here.</div>
      )}
      <p className="text-xs text-ink-3">Photos stay on this device until you press Save.</p>
    </Section>
  )
}

function TrayThumb({ refv, used, onClick }: { refv: AssetRef; used: boolean; onClick: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { resolveRef(refv).then(setUrl).catch(() => setUrl(null)) }, [refv])
  return (
    <button onClick={onClick} className="group relative aspect-square overflow-hidden rounded-xl bg-paper-2">
      {url && <img src={url} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />}
      {used && <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-ink text-paper"><Check className="h-3 w-3" /></span>}
      {isLocal(refv) && <span className="absolute bottom-1 left-1 rounded bg-ink/70 px-1 text-[9px] font-medium uppercase tracking-wide text-paper">unsaved</span>}
    </button>
  )
}

function Menu({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    // pointerdown outside closes; the menu's own trigger is excluded via data-menu-trigger so it can toggle
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('[data-menu]') && !t.closest('[data-menu-trigger]')) close.current()
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key) }
  }, [])
  return <div data-menu role="menu" className="absolute right-0 top-11 z-30 w-64 overflow-hidden rounded-2xl border border-line bg-card p-1.5 shadow-lift">{children}</div>
}
function MenuItem({ icon: Icon, label, hint, onClick }: { icon: typeof Save; label: string; hint?: string; onClick: () => void }) {
  return (
    <button role="menuitem" onClick={onClick} className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-paper">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" />
      <span><span className="block text-sm font-medium">{label}</span>{hint && <span className="block text-xs text-ink-3">{hint}</span>}</span>
    </button>
  )
}

/** 4×6 inch, 300 dpi print sheet. Tall strips are printed twice side by side (cut down the middle). */
function printSheet(src: HTMLCanvasElement) {
  const W = 1200, H = 1800
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H)
  const ratio = src.width / src.height
  if (ratio < 0.5) {
    const h = H - 60, w = h * ratio
    const colW = W / 2
    for (const i of [0, 1]) ctx.drawImage(src, i * colW + (colW - w) / 2, 30, w, h)
    ctx.strokeStyle = '#cccccc'; ctx.setLineDash([12, 12]); ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke()
  } else {
    const s = Math.min((W - 120) / src.width, (H - 120) / src.height)
    ctx.drawImage(src, (W - src.width * s) / 2, (H - src.height * s) / 2, src.width * s, src.height * s)
  }
  const url = c.toDataURL('image/jpeg', 0.95)
  const win = window.open('', '_blank')
  if (!win) return downloadBlob(dataUrlToBlob(url), 'snaproom-print.jpg')
  win.document.write(`<!doctype html><title>Print — SNAPROOM</title><style>@page{size:4in 6in;margin:0}html,body{margin:0}img{width:4in;height:6in;display:block}</style><img src="${url}" onload="setTimeout(()=>print(),200)">`)
  win.document.close()
}
function dataUrlToBlob(url: string) {
  const [meta, b64] = url.split(',')
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: meta.split(':')[1].split(';')[0] })
}
