import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Camera as CameraIcon, CameraOff, RefreshCw, Upload, FlipHorizontal } from 'lucide-react'
import { Button, Modal, Segmented } from './ui'
import { compressImage } from '../lib/images'

export type CameraStatus = 'idle' | 'starting' | 'live' | 'denied' | 'unavailable' | 'insecure' | 'error'

/** Camera access — only ever started by an explicit user action. */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const [canSwitch, setCanSwitch] = useState(false)

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setStatus((s) => (s === 'live' || s === 'starting' ? 'idle' : s))
  }, [])

  const start = useCallback(async (face: 'user' | 'environment' = facing) => {
    if (!window.isSecureContext) return setStatus('insecure')
    if (!navigator.mediaDevices?.getUserMedia) return setStatus('unavailable')
    streamRef.current?.getTracks().forEach((t) => t.stop())
    setStatus('starting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: face }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      })
      streamRef.current = stream
      setFacing(face)
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }
      setStatus('live')
      const devices = await navigator.mediaDevices.enumerateDevices()
      setCanSwitch(devices.filter((d) => d.kind === 'videoinput').length > 1)
    } catch (e) {
      const name = (e as DOMException)?.name
      setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'unavailable' : 'error')
    }
  }, [facing])

  // attach stream when the video element mounts later
  const attach = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current
      el.play().catch(() => {})
    }
  }, [])

  // always release the camera when the component using it goes away
  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), [])
  // pause the camera while the tab is hidden
  useEffect(() => {
    const onVis = () => { if (document.hidden && streamRef.current) stop() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [stop])

  /** Grab the current frame. Front camera captures are un-mirrored like a real photo booth print is mirrored back. */
  const capture = useCallback(async (mirror: boolean): Promise<{ blob: Blob; width: number; height: number }> => {
    const v = videoRef.current
    if (!v || !v.videoWidth) throw new Error('Camera is not ready yet')
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    const ctx = c.getContext('2d')!
    if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1) }
    ctx.drawImage(v, 0, 0)
    return compressImage(c, 2400, 'image/jpeg', 0.92)
  }, [])

  return { status, start, stop, capture, attach, facing, canSwitch, switchCamera: () => start(facing === 'user' ? 'environment' : 'user') }
}

export const COUNTDOWNS = [0, 3, 5, 10] as const

export function CameraMessage({ status, onRetry, onUpload, dark = true }: { status: CameraStatus; onRetry: () => void; onUpload?: () => void; dark?: boolean }) {
  const copy: Record<string, { title: string; body: string }> = {
    denied: { title: 'Camera access is blocked', body: 'Allow camera access in your browser’s site settings, then try again — or upload photos instead.' },
    unavailable: { title: 'No camera found', body: 'We couldn’t find a camera on this device. You can still upload photos.' },
    insecure: { title: 'Camera needs a secure connection', body: 'Open SNAPROOM over https to use the camera. Uploading photos still works.' },
    error: { title: 'The camera didn’t start', body: 'Another app may be using it. Close it and try again, or upload photos.' },
  }
  const c = copy[status]
  if (!c) return null
  return (
    <div className={clsx('flex h-full flex-col items-center justify-center gap-3 p-6 text-center', dark ? 'text-paper' : 'text-ink')}>
      <CameraOff className="h-9 w-9 opacity-60" />
      <h3 className="font-display text-xl">{c.title}</h3>
      <p className={clsx('max-w-xs text-sm', dark ? 'text-paper/60' : 'text-ink-3')}>{c.body}</p>
      <div className="mt-2 flex gap-2">
        {status !== 'insecure' && status !== 'unavailable' && <Button variant={dark ? 'light' : 'outline'} size="sm" onClick={onRetry}><RefreshCw className="h-4 w-4" /> Try again</Button>}
        {onUpload && <Button variant="primary" size="sm" onClick={onUpload}><Upload className="h-4 w-4" /> Upload instead</Button>}
      </div>
    </div>
  )
}

/** Large countdown numerals + white flash. */
export function CountdownOverlay({ count, flash }: { count: number | null; flash: boolean }) {
  return (
    <>
      <AnimatePresence>
        {count !== null && count > 0 && (
          <motion.div key={count} initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}
            className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="font-display text-[140px] font-black leading-none text-white drop-shadow-[0_6px_30px_rgba(0,0,0,0.5)]">{count}</span>
          </motion.div>
        )}
      </AnimatePresence>
      {flash && <div className="pointer-events-none absolute inset-0 z-10 animate-flash bg-white" />}
    </>
  )
}

export interface CameraViewHandle { shoot: (countdown: number) => Promise<{ blob: Blob; width: number; height: number } | null> }

/** Viewfinder with countdown + flash. Used by the booth, the editor and shared rooms. */
export const CameraView = forwardRef<CameraViewHandle, {
  cam: ReturnType<typeof useCamera>; mirror: boolean; aspect?: number; className?: string; onUpload?: () => void; children?: React.ReactNode
}>(function CameraView({ cam, mirror, aspect = 4 / 3, className, onUpload, children }, ref) {
  const [count, setCount] = useState<number | null>(null)
  const [flash, setFlash] = useState(false)
  const cancel = useRef(false)
  useEffect(() => { cancel.current = false; return () => { cancel.current = true } }, [])

  useImperativeHandle(ref, () => ({
    shoot: async (seconds: number) => {
      for (let i = seconds; i > 0; i--) {
        if (cancel.current) return null
        setCount(i)
        await new Promise((r) => setTimeout(r, 1000))
      }
      setCount(null)
      if (cancel.current) return null
      setFlash(true)
      setTimeout(() => setFlash(false), 500)
      return cam.capture(mirror)
    },
  }), [cam, mirror])

  return (
    <div className={clsx('relative overflow-hidden rounded-2xl bg-black', className)} style={{ aspectRatio: aspect }}>
      <video
        ref={cam.attach}
        playsInline
        muted
        autoPlay
        className={clsx('h-full w-full object-cover transition-opacity', cam.status === 'live' ? 'opacity-100' : 'opacity-0', mirror && 'scale-x-[-1]')}
      />
      {cam.status === 'starting' && <div className="absolute inset-0 grid place-items-center text-paper/70"><span className="label-mono !text-paper/70">Warming up the camera…</span></div>}
      {(cam.status === 'idle') && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center text-paper">
          <div className="grid h-16 w-16 place-items-center rounded-full border border-paper/20 bg-paper/5"><CameraIcon className="h-7 w-7" /></div>
          <p className="max-w-xs text-sm text-paper/70">Your camera stays off until you turn it on. Nothing is uploaded until you choose to save.</p>
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => cam.start()}><CameraIcon className="h-4 w-4" /> Turn on camera</Button>
            {onUpload && <Button variant="light" onClick={onUpload}><Upload className="h-4 w-4" /> Upload</Button>}
          </div>
        </div>
      )}
      {['denied', 'unavailable', 'insecure', 'error'].includes(cam.status) && (
        <div className="absolute inset-0"><CameraMessage status={cam.status} onRetry={() => cam.start()} onUpload={onUpload} /></div>
      )}
      <CountdownOverlay count={count} flash={flash} />
      {children}
    </div>
  )
})

/** One-off capture dialog (editor slot, shared room). */
export function CameraCaptureModal({ open, onClose, onCaptured, title = 'Take a photo' }: {
  open: boolean; onClose: () => void; onCaptured: (img: { blob: Blob; width: number; height: number }) => void | Promise<void>; title?: string
}) {
  const cam = useCamera()
  const view = useRef<CameraViewHandle>(null)
  const [countdown, setCountdown] = useState<number>(3)
  const [busy, setBusy] = useState(false)
  const [shot, setShot] = useState<{ blob: Blob; width: number; height: number; url: string } | null>(null)
  const { stop } = cam
  useEffect(() => { if (!open) { stop(); setShot((s) => { if (s) URL.revokeObjectURL(s.url); return null }) } }, [open, stop])
  return (
    <Modal open={open} onClose={onClose} title={title} wide dark>
      {shot ? (
        <img src={shot.url} alt="Your capture" className="w-full rounded-2xl" />
      ) : (
        <CameraView ref={view} cam={cam} mirror={cam.facing === 'user'} />
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {!shot ? (
          <>
            <Segmented dark value={String(countdown)} onChange={(v) => setCountdown(Number(v))}
              options={COUNTDOWNS.map((c) => ({ value: String(c), label: c ? `${c}s` : 'Now' }))} />
            <div className="flex gap-2">
              {cam.canSwitch && <Button variant="light" size="icon" aria-label="Switch camera" onClick={cam.switchCamera}><FlipHorizontal className="h-4 w-4" /></Button>}
              <Button variant="primary" disabled={cam.status !== 'live' || busy} loading={busy} onClick={async () => {
                setBusy(true)
                try {
                  const r = await view.current?.shoot(countdown)
                  if (r) setShot({ ...r, url: URL.createObjectURL(r.blob) })
                } finally { setBusy(false) }
              }}><CameraIcon className="h-4 w-4" /> Snap</Button>
            </div>
          </>
        ) : (
          <>
            <Button variant="light" onClick={() => { URL.revokeObjectURL(shot.url); setShot(null) }}><RefreshCw className="h-4 w-4" /> Retake</Button>
            <Button variant="primary" loading={busy} onClick={async () => {
              setBusy(true)
              try { await onCaptured(shot); onClose() } finally { setBusy(false) }
            }}>Use this photo</Button>
          </>
        )}
      </div>
    </Modal>
  )
}
