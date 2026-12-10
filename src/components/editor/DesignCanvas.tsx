import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Stage, Layer, Rect, Group, Image as KImage, Text, Label, Tag, Line, Shape, Transformer, Circle } from 'react-konva'
import type Konva from 'konva'
import type { DesignDoc, DesignElement, PhotoEl, TextEl, StickerEl, DoodleEl, ShapeEl, AssetRef, DesignBackground } from '../../lib/design'
import { refKey } from '../../lib/design'
import { loadRef, processImage, isIdentity } from '../../lib/images'
import { loadStickerImage } from '../../lib/stickers'
import { ensureFont } from '../../lib/fonts'

export interface DesignCanvasHandle {
  /** Render the design at `width` pixels wide (WYSIWYG, without selection UI). */
  exportCanvas: (width?: number) => Promise<HTMLCanvasElement>
  stage: () => Konva.Stage | null
}

interface Props {
  doc: DesignDoc
  width: number
  height: number
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  onChangeElement?: (id: string, patch: Partial<DesignElement>) => void
  onAddElement?: (el: DesignElement) => void
  onSlotClick?: (el: PhotoEl) => void
  interactive?: boolean
  tool?: 'select' | 'draw'
  drawStyle?: { stroke: string; strokeWidth: number }
  cropMode?: boolean
  showPlaceholders?: boolean
}

// ---------------------------------------------------------------------------
// image hooks
// ---------------------------------------------------------------------------
function useAsset(ref: AssetRef | undefined | null) {
  const key = ref ? refKey(ref) : ''
  const [state, setState] = useState<{ key: string; img: HTMLImageElement | null; error: boolean }>({ key: '', img: null, error: false })
  useEffect(() => {
    if (!ref) return
    let live = true
    loadRef(ref).then(
      (img) => live && setState({ key, img, error: false }),
      () => live && setState({ key, img: null, error: true }),
    )
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state.key === key ? state : { key, img: null, error: false }
}

const processedCache = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>()
function useProcessed(img: HTMLImageElement | null, adjust: PhotoEl['adjust']) {
  const [out, setOut] = useState<HTMLCanvasElement | HTMLImageElement | null>(null)
  const sig = `${adjust.filter}|${adjust.brightness.toFixed(2)}|${adjust.contrast.toFixed(2)}|${adjust.saturation.toFixed(2)}`
  useEffect(() => {
    if (!img) return setOut(null)
    if (isIdentity(adjust)) return setOut(img)
    let m = processedCache.get(img)
    if (!m) { m = new Map(); processedCache.set(img, m) }
    const hit = m.get(sig)
    if (hit) return setOut(hit)
    // debounce slider drags
    const t = setTimeout(() => {
      const c = processImage(img, adjust)
      m!.set(sig, c)
      if (m!.size > 12) m!.delete(m!.keys().next().value!)
      setOut(c)
    }, 60)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, sig])
  return out
}

function useSticker(id: string) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  useEffect(() => {
    let live = true
    loadStickerImage(id).then((i) => live && setImg(i)).catch(() => {})
    return () => { live = false }
  }, [id])
  return img
}

// ---------------------------------------------------------------------------
// background
// ---------------------------------------------------------------------------
function drawPattern(ctx: Konva.Context, bg: DesignBackground, w: number, h: number) {
  const c = bg.patternColor
  const raw = ctx._context
  raw.save()
  raw.fillStyle = c
  raw.strokeStyle = c
  const unit = Math.max(w, h) / 40
  switch (bg.pattern) {
    case 'dots': {
      const s = unit * 1.4
      for (let y = s / 2, row = 0; y < h; y += s, row++) for (let x = (row % 2 ? s : s / 2); x < w; x += s * 1.0) {
        raw.beginPath(); raw.arc(x, y, s * 0.14, 0, Math.PI * 2); raw.fill()
      }
      break
    }
    case 'grid': {
      const s = unit * 1.3
      raw.lineWidth = Math.max(1, unit * 0.06)
      for (let x = 0; x < w; x += s) { raw.beginPath(); raw.moveTo(x, 0); raw.lineTo(x, h); raw.stroke() }
      for (let y = 0; y < h; y += s) { raw.beginPath(); raw.moveTo(0, y); raw.lineTo(w, y); raw.stroke() }
      break
    }
    case 'stripes': {
      const s = unit * 2
      for (let x = -h; x < w; x += s * 2) {
        raw.beginPath(); raw.moveTo(x, 0); raw.lineTo(x + s, 0); raw.lineTo(x + s + h, h); raw.lineTo(x + h, h); raw.closePath(); raw.fill()
      }
      break
    }
    case 'checker': {
      const s = unit * 1.6
      for (let y = 0, r = 0; y < h; y += s, r++) for (let x = (r % 2) * s; x < w; x += s * 2) raw.fillRect(x, y, s, s)
      break
    }
    case 'hearts': {
      const s = unit * 2.6
      for (let y = s / 2, r = 0; y < h + s; y += s, r++) for (let x = (r % 2 ? s / 2 : 0) + s / 4; x < w + s; x += s) {
        const k = s * 0.16
        raw.beginPath()
        raw.moveTo(x, y + k * 0.9)
        raw.bezierCurveTo(x - k * 1.6, y - k * 0.4, x - k * 0.6, y - k * 1.5, x, y - k * 0.5)
        raw.bezierCurveTo(x + k * 0.6, y - k * 1.5, x + k * 1.6, y - k * 0.4, x, y + k * 0.9)
        raw.fill()
      }
      break
    }
    case 'paper': {
      // deterministic fibres for a kraft / paper feel
      let seed = 7
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      raw.globalAlpha = 0.5
      raw.lineWidth = Math.max(1, unit * 0.05)
      for (let i = 0; i < 260; i++) {
        const x = rnd() * w, y = rnd() * h, l = unit * (0.4 + rnd() * 1.2), a = rnd() * Math.PI
        raw.beginPath(); raw.moveTo(x, y); raw.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); raw.stroke()
      }
      break
    }
    case 'film': {
      const hw = Math.max(10, w * 0.035), hh = hw * 0.7, gap = hh * 1.1
      const margin = w * 0.012
      for (let y = gap / 2; y < h; y += hh + gap) {
        for (const x of [margin, w - margin - hw]) {
          raw.beginPath()
          raw.roundRect?.(x, y, hw, hh, hw * 0.18)
          raw.fill()
        }
      }
      break
    }
  }
  raw.restore()
}

const Background = memo(function Background({ doc }: { doc: DesignDoc }) {
  const bg = doc.background
  const asset = useAsset(bg.image ?? null)
  const img = asset.img
  let imgProps: { x: number; y: number; width: number; height: number } | null = null
  if (img) {
    const s = Math.max(doc.width / img.naturalWidth, doc.height / img.naturalHeight)
    const w = img.naturalWidth * s, h = img.naturalHeight * s
    imgProps = { x: (doc.width - w) / 2, y: (doc.height - h) / 2, width: w, height: h }
  }
  return (
    <>
      <Rect x={0} y={0} width={doc.width} height={doc.height} fill={bg.color} listening={false} />
      {img && imgProps && <KImage image={img} {...imgProps} opacity={bg.imageOpacity ?? 1} listening={false} />}
      {bg.pattern !== 'none' && (
        <Shape listening={false} sceneFunc={(ctx) => drawPattern(ctx, bg, doc.width, doc.height)} />
      )}
    </>
  )
})

// ---------------------------------------------------------------------------
// elements
// ---------------------------------------------------------------------------
interface ElProps<T> {
  el: T
  draggable: boolean
  onSelect: () => void
  onChange: (patch: Partial<T>) => void
  nodeRef: (n: Konva.Node | null) => void
}

function PhotoNode({ el, draggable, onSelect, onChange, nodeRef, cropMode, showPlaceholder, onSlotClick, selected }: ElProps<PhotoEl> & {
  cropMode: boolean; showPlaceholder: boolean; onSlotClick?: () => void; selected: boolean
}) {
  const asset = useAsset(el.src)
  const processed = useProcessed(asset.img, el.adjust)
  const fw = Math.min(el.frame.width, Math.min(el.w, el.h) / 3)
  const iw = Math.max(1, el.w - fw * 2), ih = Math.max(1, el.h - fw * 2)
  const ir = Math.max(0, el.frame.radius - fw)
  let geo = { x: 0, y: 0, w: iw, h: ih, maxX: 0, maxY: 0 }
  if (processed) {
    const nw = processed.width, nh = processed.height
    const s = Math.max(iw / nw, ih / nh) * el.crop.zoom
    const dw = nw * s, dh = nh * s
    const maxX = (dw - iw) / 2, maxY = (dh - ih) / 2
    geo = { x: (iw - dw) / 2 - el.crop.ox * maxX, y: (ih - dh) / 2 - el.crop.oy * maxY, w: dw, h: dh, maxX, maxY }
  }
  const panning = cropMode && selected && !!processed
  return (
    <Group
      ref={nodeRef}
      id={el.id}
      x={el.x}
      y={el.y}
      rotation={el.rotation}
      draggable={draggable && !panning && !el.locked}
      onMouseDown={onSelect}
      onTap={onSelect}
      onClick={() => !el.src && onSlotClick?.()}
      onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })}
    >
      {el.frame.shadow && (
        <Rect width={el.w} height={el.h} cornerRadius={el.frame.radius} fill={el.frame.color || '#ffffff'} shadowColor="#000" shadowBlur={Math.max(8, el.w * 0.04)} shadowOpacity={0.28} shadowOffsetY={Math.max(3, el.w * 0.012)} />
      )}
      {fw > 0 && <Rect width={el.w} height={el.h} cornerRadius={el.frame.radius} fill={el.frame.color} />}
      <Group
        x={fw}
        y={fw}
        clipFunc={(ctx) => {
          const c = ctx._context
          c.beginPath()
          if (c.roundRect) c.roundRect(0, 0, iw, ih, ir)
          else c.rect(0, 0, iw, ih)
          c.closePath()
        }}
      >
        {processed ? (
          <KImage
            image={processed}
            x={geo.x}
            y={geo.y}
            width={geo.w}
            height={geo.h}
            draggable={panning}
            dragBoundFunc={function (this: Konva.Node, pos) {
              // limit panning to the image overflow (in absolute coords)
              const parent = this.getParent()!.getAbsoluteTransform().copy()
              const inv = parent.copy().invert()
              const local = inv.point(pos)
              const cx = Math.min((iw - geo.w) / 2 + geo.maxX, Math.max((iw - geo.w) / 2 - geo.maxX, local.x))
              const cy = Math.min((ih - geo.h) / 2 + geo.maxY, Math.max((ih - geo.h) / 2 - geo.maxY, local.y))
              return parent.point({ x: cx, y: cy })
            }}
            onDragEnd={(e) => {
              e.cancelBubble = true
              const nx = e.target.x(), ny = e.target.y()
              onChange({
                crop: {
                  zoom: el.crop.zoom,
                  ox: geo.maxX ? Math.max(-1, Math.min(1, -(nx - (iw - geo.w) / 2) / geo.maxX)) : 0,
                  oy: geo.maxY ? Math.max(-1, Math.min(1, -(ny - (ih - geo.h) / 2) / geo.maxY)) : 0,
                },
              })
            }}
          />
        ) : (
          <>
            <Rect width={iw} height={ih} fill={showPlaceholder ? '#00000014' : '#00000008'} />
            {showPlaceholder && (
              <>
                <Rect x={iw / 2 - Math.min(iw, ih) * 0.12} y={ih / 2 - Math.min(iw, ih) * 0.16} width={Math.min(iw, ih) * 0.24} height={Math.min(iw, ih) * 0.17} cornerRadius={Math.min(iw, ih) * 0.03} stroke="#00000040" strokeWidth={Math.max(2, Math.min(iw, ih) * 0.012)} />
                <Circle x={iw / 2} y={ih / 2 - Math.min(iw, ih) * 0.075} radius={Math.min(iw, ih) * 0.045} stroke="#00000040" strokeWidth={Math.max(2, Math.min(iw, ih) * 0.012)} />
                <Text text={asset.error ? 'photo unavailable' : `photo ${el.slot + 1}`} width={iw} y={ih / 2 + Math.min(iw, ih) * 0.08} align="center" fontFamily="Space Mono" fontSize={Math.max(12, Math.min(iw, ih) * 0.065)} fill="#00000066" />
              </>
            )}
          </>
        )}
      </Group>
    </Group>
  )
}

function TextNode({ el, draggable, onSelect, onChange, nodeRef }: ElProps<TextEl>) {
  // Konva measures text when its props change, so a font that finishes loading later would leave
  // stale metrics (wrong centring / wrapping). Remount the Text once the face is ready.
  const fontKey = `${el.fontFamily}|${el.fontStyle}`
  const [readyKey, setReadyKey] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    ensureFont(el.fontFamily, el.fontStyle).then(() => live && setReadyKey(fontKey))
    return () => { live = false }
  }, [el.fontFamily, el.fontStyle, fontKey])
  return (
    <Label
      ref={nodeRef}
      id={el.id}
      x={el.x}
      y={el.y}
      rotation={el.rotation}
      draggable={draggable && !el.locked}
      onMouseDown={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })}
    >
      <Tag fill={el.background ?? undefined} cornerRadius={el.background ? el.fontSize * 0.25 : 0} />
      <Text
        key={readyKey === fontKey ? `ready:${fontKey}` : 'pending'}
        text={el.text || ' '}
        width={el.w}
        fontFamily={el.fontFamily}
        fontSize={el.fontSize}
        fontStyle={el.fontStyle}
        fill={el.fill}
        align={el.align}
        letterSpacing={el.letterSpacing}
        padding={el.background ? Math.max(el.padding, el.fontSize * 0.3) : el.padding}
        lineHeight={1.15}
        wrap="word"
      />
    </Label>
  )
}

function StickerNode({ el, draggable, onSelect, onChange, nodeRef }: ElProps<StickerEl>) {
  const img = useSticker(el.sticker)
  return (
    <Group ref={nodeRef} id={el.id} x={el.x} y={el.y} rotation={el.rotation} draggable={draggable && !el.locked} onMouseDown={onSelect} onTap={onSelect}
      onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })}>
      {img ? <KImage image={img} width={el.w} height={el.h} /> : <Rect width={el.w} height={el.h} fill="transparent" />}
    </Group>
  )
}

function DoodleNode({ el, draggable, onSelect, onChange, nodeRef }: ElProps<DoodleEl>) {
  return (
    <Line
      ref={nodeRef}
      id={el.id}
      x={el.x}
      y={el.y}
      rotation={el.rotation}
      points={el.points}
      stroke={el.stroke}
      strokeWidth={el.strokeWidth}
      lineCap="round"
      lineJoin="round"
      tension={0.4}
      hitStrokeWidth={Math.max(20, el.strokeWidth * 2)}
      draggable={draggable && !el.locked}
      onMouseDown={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })}
    />
  )
}

function ShapeNode({ el, draggable, onSelect, onChange, nodeRef }: ElProps<ShapeEl>) {
  const common = {
    id: el.id, rotation: el.rotation, fill: el.fill, stroke: el.stroke ?? undefined, strokeWidth: el.strokeWidth, opacity: el.opacity,
    draggable: draggable && !el.locked, onMouseDown: onSelect, onTap: onSelect,
  }
  return el.shape === 'circle' ? (
    <Group ref={nodeRef} id={el.id} x={el.x} y={el.y} rotation={el.rotation} draggable={common.draggable} onMouseDown={onSelect} onTap={onSelect}
      onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })}>
      <Circle x={el.w / 2} y={el.h / 2} radius={Math.min(el.w, el.h) / 2} fill={el.fill} stroke={el.stroke ?? undefined} strokeWidth={el.strokeWidth} opacity={el.opacity} />
    </Group>
  ) : (
    <Rect ref={nodeRef} {...common} x={el.x} y={el.y} width={el.w} height={el.h} cornerRadius={el.radius}
      shadowColor="#000" shadowBlur={el.fill === '#fffdf8' ? 14 : 0} shadowOpacity={0.22} shadowOffsetY={4}
      onDragEnd={(e) => onChange({ x: e.target.x(), y: e.target.y() })} />
  )
}

// ---------------------------------------------------------------------------
// canvas
// ---------------------------------------------------------------------------
export const DesignCanvas = forwardRef<DesignCanvasHandle, Props>(function DesignCanvas(props, ref) {
  const {
    doc, width, height, selectedId = null, onSelect, onChangeElement, onAddElement, onSlotClick,
    interactive = true, tool = 'select', drawStyle = { stroke: '#1c1a17', strokeWidth: 8 }, cropMode = false, showPlaceholders = true,
  } = props
  const stageRef = useRef<Konva.Stage>(null)
  const trRef = useRef<Konva.Transformer>(null)
  const nodes = useRef(new Map<string, Konva.Node>())
  const [drawing, setDrawing] = useState<number[] | null>(null)

  const scale = Math.min(width / doc.width, height / doc.height)
  const stageW = Math.max(1, Math.floor(doc.width * scale))
  const stageH = Math.max(1, Math.floor(doc.height * scale))

  const selected = useMemo(() => doc.elements.find((e) => e.id === selectedId) ?? null, [doc.elements, selectedId])

  useEffect(() => {
    const tr = trRef.current
    if (!tr) return
    const node = selectedId ? nodes.current.get(selectedId) : null
    tr.nodes(node && interactive && tool === 'select' && !(cropMode && selected?.type === 'photo') && !selected?.locked ? [node] : [])
    tr.getLayer()?.batchDraw()
  }, [selectedId, doc.elements, interactive, tool, cropMode, selected])

  useImperativeHandle(ref, () => ({
    stage: () => stageRef.current,
    exportCanvas: async (targetWidth = doc.width * 2) => {
      const stage = stageRef.current!
      const tr = trRef.current
      const prev = tr?.nodes() ?? []
      tr?.nodes([])
      // make sure every font in the design is ready
      await Promise.all(doc.elements.filter((e): e is TextEl => e.type === 'text').map((t) => ensureFont(t.fontFamily, t.fontStyle)))
      stage.batchDraw()
      const canvas = stage.toCanvas({ pixelRatio: targetWidth / stageW })
      tr?.nodes(prev)
      return canvas
    },
  }), [doc, stageW])

  const select = (id: string) => () => interactive && tool === 'select' && onSelect?.(id)
  const change = (id: string) => (patch: Partial<DesignElement>) => onChangeElement?.(id, patch)
  const setNode = (id: string) => (n: Konva.Node | null) => {
    if (n) nodes.current.set(id, n)
    else nodes.current.delete(id)
  }

  const onTransformEnd = () => {
    const node = trRef.current?.nodes()[0]
    if (!node || !selected) return
    const sx = node.scaleX(), sy = node.scaleY()
    node.scaleX(1); node.scaleY(1)
    const base = { x: node.x(), y: node.y(), rotation: node.rotation() }
    switch (selected.type) {
      case 'photo': case 'sticker': case 'shape':
        onChangeElement?.(selected.id, { ...base, w: Math.max(10, selected.w * sx), h: Math.max(10, selected.h * sy) })
        break
      case 'text':
        onChangeElement?.(selected.id, { ...base, w: Math.max(30, selected.w * sx), fontSize: Math.max(6, selected.fontSize * sy) })
        break
      case 'doodle':
        onChangeElement?.(selected.id, { ...base, points: selected.points.map((v, i) => v * (i % 2 ? sy : sx)), strokeWidth: selected.strokeWidth * Math.sqrt(sx * sy) })
        break
    }
  }

  const pointer = () => {
    const p = stageRef.current!.getPointerPosition()
    return p ? { x: p.x / scale, y: p.y / scale } : null
  }

  return (
    <Stage
      ref={stageRef}
      width={stageW}
      height={stageH}
      scaleX={scale}
      scaleY={scale}
      style={{ touchAction: tool === 'draw' ? 'none' : 'manipulation', cursor: tool === 'draw' ? 'crosshair' : 'default' }}
      onMouseDown={(e) => {
        if (tool === 'draw' && interactive) {
          const p = pointer(); if (p) setDrawing([p.x, p.y])
          return
        }
        if (e.target === e.target.getStage() || e.target.getParent()?.nodeType === 'Layer' && !e.target.id()) onSelect?.(null)
      }}
      onTouchStart={(e) => {
        if (tool === 'draw' && interactive) {
          const p = pointer(); if (p) setDrawing([p.x, p.y])
          return
        }
        if (e.target === e.target.getStage()) onSelect?.(null)
      }}
      onMouseMove={() => { if (drawing) { const p = pointer(); if (p) setDrawing((d) => (d ? [...d, p.x, p.y] : d)) } }}
      onTouchMove={() => { if (drawing) { const p = pointer(); if (p) setDrawing((d) => (d ? [...d, p.x, p.y] : d)) } }}
      onMouseUp={() => finishDrawing()}
      onTouchEnd={() => finishDrawing()}
      onMouseLeave={() => finishDrawing()}
    >
      <Layer>
        <Background doc={doc} />
        {doc.elements.map((el) => {
          const common = { draggable: interactive && tool === 'select', onSelect: select(el.id), nodeRef: setNode(el.id) }
          switch (el.type) {
            case 'photo':
              return <PhotoNode key={el.id} el={el} {...common} onChange={change(el.id)} cropMode={cropMode} selected={el.id === selectedId}
                showPlaceholder={showPlaceholders} onSlotClick={onSlotClick ? () => onSlotClick(el) : undefined} />
            case 'text': return <TextNode key={el.id} el={el} {...common} onChange={change(el.id)} />
            case 'sticker': return <StickerNode key={el.id} el={el} {...common} onChange={change(el.id)} />
            case 'doodle': return <DoodleNode key={el.id} el={el} {...common} onChange={change(el.id)} />
            case 'shape': return <ShapeNode key={el.id} el={el} {...common} onChange={change(el.id)} />
          }
        })}
        {drawing && drawing.length >= 2 && (
          <Line points={drawing} stroke={drawStyle.stroke} strokeWidth={drawStyle.strokeWidth} lineCap="round" lineJoin="round" tension={0.4} listening={false} />
        )}
        {interactive && (
          <Transformer
            ref={trRef}
            rotateEnabled
            keepRatio={selected?.type === 'text' || selected?.type === 'sticker'}
            enabledAnchors={selected?.type === 'text' || selected?.type === 'sticker'
              ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
              : ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'middle-left', 'middle-right', 'top-center', 'bottom-center']}
            anchorSize={Math.max(10, 14)}
            anchorCornerRadius={7}
            anchorStroke="#d9402b"
            anchorFill="#fffdf8"
            borderStroke="#d9402b"
            borderStrokeWidth={1.5}
            rotateAnchorOffset={28}
            rotationSnaps={[0, 90, 180, 270]}
            rotationSnapTolerance={4}
            padding={2}
            boundBoxFunc={(o, n) => (Math.abs(n.width) < 12 || Math.abs(n.height) < 12 ? o : n)}
            onTransformEnd={onTransformEnd}
          />
        )}
      </Layer>
    </Stage>
  )

  function finishDrawing() {
    if (!drawing) return
    if (drawing.length >= 4) {
      onAddElement?.({ id: `doodle_${Date.now().toString(36)}`, type: 'doodle', x: 0, y: 0, rotation: 0, points: drawing, stroke: drawStyle.stroke, strokeWidth: drawStyle.strokeWidth })
    }
    setDrawing(null)
  }
})
