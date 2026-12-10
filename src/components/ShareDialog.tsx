import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import clsx from 'clsx'
import { Copy, Download, ExternalLink, Link2, QrCode, Share2, ShieldCheck, Trash2, Ban, Eye } from 'lucide-react'
import { Button, Modal, Segmented, Toggle, useToast, timeAgo } from './ui'
import { createShareLink, deleteShareLink, listShareLinks, revokeShareLink, shareUrl } from '../lib/api'
import { errorMessage } from '../lib/supabase'
import type { SharedLink } from '../lib/types'

export async function qrDataUrl(text: string, dark = '#1c1a17') {
  return QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, width: 640, color: { dark, light: '#fffdf8' } })
}

export function QrImage({ text, className, label }: { text: string; className?: string; label?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => { qrDataUrl(text).then(setSrc) }, [text])
  return (
    <div className={clsx('rounded-2xl bg-[#fffdf8] p-3 shadow-print', className)}>
      {src ? <img src={src} alt={label ?? 'QR code'} className="aspect-square w-full" /> : <div className="aspect-square w-full animate-pulse rounded-lg bg-paper-2" />}
    </div>
  )
}

const EXPIRY = [
  { value: '0', label: 'Never', hours: null },
  { value: '1', label: '1 hour', hours: 1 },
  { value: '24', label: '1 day', hours: 24 },
  { value: '168', label: '7 days', hours: 168 },
  { value: '720', label: '30 days', hours: 720 },
] as const

function linkState(l: SharedLink): 'active' | 'revoked' | 'expired' {
  if (l.revoked_at) return 'revoked'
  if (l.expires_at && new Date(l.expires_at) < new Date()) return 'expired'
  return 'active'
}

export function ShareDialog({ open, onClose, target }: { open: boolean; onClose: () => void; target: { type: 'project' | 'room'; id: string; title: string } }) {
  const toast = useToast()
  const [access, setAccess] = useState<'public' | 'signed_in'>('public')
  const [allowDownload, setAllowDownload] = useState(false)
  const [includePhotos, setIncludePhotos] = useState(true)
  const [expiry, setExpiry] = useState<string>('168')
  const [creating, setCreating] = useState(false)
  const [current, setCurrent] = useState<SharedLink | null>(null)
  const [links, setLinks] = useState<SharedLink[]>([])

  const refresh = () => listShareLinks(target.type === 'project' ? { projectId: target.id } : { roomId: target.id }).then(setLinks).catch(() => {})
  useEffect(() => { if (open) { refresh(); setCurrent(null) } }, [open, target.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    setCreating(true)
    try {
      const l = await createShareLink({
        target: { type: target.type, id: target.id }, access, allowDownload, includePhotos,
        expiresInHours: EXPIRY.find((e) => e.value === expiry)?.hours ?? null,
      })
      setCurrent(l)
      refresh()
    } catch (e) { toast('error', errorMessage(e)) } finally { setCreating(false) }
  }

  const url = current ? shareUrl(current.token) : ''
  return (
    <Modal open={open} onClose={onClose} title={current ? 'Your share code' : 'Share via QR code'} wide>
      {!current ? (
        <div className="grid gap-6 sm:grid-cols-[1fr_200px]">
          <div className="space-y-1">
            <p className="mb-3 text-[15px] text-ink-2">
              Create a private link for <strong>“{target.title}”</strong>. Only people with the link or QR code can open it, and you can turn it off at any time.
            </p>
            <div className="py-2">
              <div className="mb-2 text-[15px] font-medium">Who can open it</div>
              <Segmented value={access} onChange={setAccess} options={[{ value: 'public', label: 'Anyone with the link' }, { value: 'signed_in', label: 'SNAPROOM members only' }]} />
            </div>
            <div className="py-2">
              <div className="mb-2 text-[15px] font-medium">Link expires</div>
              <Segmented value={expiry} onChange={setExpiry} options={EXPIRY.map((e) => ({ value: e.value, label: e.label }))} className="flex-wrap" />
            </div>
            <Toggle checked={allowDownload} onChange={setAllowDownload} label="Allow downloads" hint="Viewers can save full-resolution copies." />
            {target.type === 'project' && <Toggle checked={includePhotos} onChange={setIncludePhotos} label="Include individual photos" hint="Show each photo from the session, not just the final strip." />}
          </div>
          <div className="hidden flex-col items-center justify-center rounded-3xl border border-dashed border-line p-4 text-center sm:flex">
            <QrCode className="mb-3 h-16 w-16 text-ink/15" />
            <p className="text-xs text-ink-3">The QR code contains only a random, revocable code — never your photo files.</p>
          </div>
          <div className="sm:col-span-2">
            <Button variant="primary" className="w-full" size="lg" loading={creating} onClick={create}><Link2 className="h-4 w-4" /> Create share link</Button>
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-6 sm:grid-cols-[220px_1fr]">
          <QrImage text={url} />
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2.5">
              <span className="truncate font-mono text-sm">{url}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={async () => { await navigator.clipboard.writeText(url); toast('success', 'Link copied') }}><Copy className="h-4 w-4" /> Copy link</Button>
              <Button size="sm" variant="outline" onClick={async () => {
                const a = document.createElement('a'); a.href = await qrDataUrl(url); a.download = 'snaproom-qr.png'; a.click()
              }}><Download className="h-4 w-4" /> Save QR</Button>
              {'share' in navigator && (
                <Button size="sm" variant="outline" onClick={() => navigator.share({ title: target.title, text: 'Look at our photos on SNAPROOM ✦', url }).catch(() => {})}><Share2 className="h-4 w-4" /> Share…</Button>
              )}
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium hover:bg-ink/5"><Eye className="h-4 w-4" /> Preview</a>
            </div>
            <ul className="space-y-1 text-sm text-ink-3">
              <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-sage" /> {current.access === 'public' ? 'Anyone with this link can view' : 'Viewers must be signed in to SNAPROOM'}</li>
              <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-sage" /> {current.allow_download ? 'Downloads allowed' : 'View only — downloads disabled'}</li>
              <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-sage" /> {current.expires_at ? `Expires ${new Date(current.expires_at).toLocaleString()}` : 'Never expires (you can turn it off)'}</li>
            </ul>
            <Button size="sm" variant="ghost" onClick={() => setCurrent(null)}>Create another link</Button>
          </div>
        </div>
      )}
      {links.length > 0 && (
        <div className="mt-8 border-t border-line pt-5">
          <div className="label-mono mb-3">Links for this {target.type === 'room' ? 'room' : 'creation'}</div>
          <ul className="divide-y divide-line/70">
            {links.map((l) => {
              const st = linkState(l)
              return (
                <li key={l.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className={clsx('h-2 w-2 shrink-0 rounded-full', st === 'active' ? 'bg-sage' : 'bg-ink/20')} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-xs">…{l.token.slice(-10)}</div>
                    <div className="text-ink-3">{st === 'active' ? (l.access === 'public' ? 'Anyone with link' : 'Members only') : st} · {l.view_count} views · {timeAgo(l.created_at)}</div>
                  </div>
                  {st === 'active' && (
                    <>
                      <button className="rounded-lg p-2 hover:bg-ink/5" title="Open" onClick={() => window.open(shareUrl(l.token), '_blank')}><ExternalLink className="h-4 w-4" /></button>
                      <button className="rounded-lg p-2 hover:bg-ink/5" title="Show QR" onClick={() => setCurrent(l)}><QrCode className="h-4 w-4" /></button>
                      <Button size="sm" variant="danger" onClick={async () => { await revokeShareLink(l.id); toast('success', 'Link turned off'); refresh(); if (current?.id === l.id) setCurrent(null) }}><Ban className="h-4 w-4" /> Turn off</Button>
                    </>
                  )}
                  {st !== 'active' && <button className="rounded-lg p-2 text-ink-3 hover:text-red" title="Delete" onClick={async () => { await deleteShareLink(l.id); refresh() }}><Trash2 className="h-4 w-4" /></button>}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Modal>
  )
}
