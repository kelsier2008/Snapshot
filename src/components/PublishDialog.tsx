import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Globe, ImagePlus, Link2, ShieldCheck } from 'lucide-react'
import { Button, Modal, Segmented, useToast } from './ui'
import { COMMUNITY_CATEGORIES, type CommunityCategory } from '../lib/types'
import { publishTemplate } from '../lib/api'
import { prepareUpload } from '../lib/images'
import { errorMessage } from '../lib/supabase'
import type { DesignDoc } from '../lib/design'
import { getTheme } from '../lib/themes'

export function PublishDialog({ open, onClose, doc, defaultName, sourceTemplateId, makePreview }: {
  open: boolean; onClose: () => void; doc: DesignDoc; defaultName: string; sourceTemplateId: string | null; makePreview: () => Promise<Blob>
}) {
  const toast = useToast()
  const navigate = useNavigate()
  const [name, setName] = useState(defaultName)
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<CommunityCategory>(doc.meta.themeId ? getTheme(doc.meta.themeId).category : 'custom')
  const [visibility, setVisibility] = useState<'public' | 'unlisted'>('public')
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null)
  const [customPreview, setCustomPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [agree, setAgree] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(defaultName)
    setCustomPreview(false)
    let live = true
    makePreview().then((blob) => live && setPreview({ blob, url: URL.createObjectURL(blob) })).catch(() => {})
    return () => { live = false }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const publish = async () => {
    if (!preview) return
    setBusy(true)
    try {
      const id = await publishTemplate({ doc, name, description, category, visibility, previewBlob: preview.blob, sourceTemplateId })
      toast('success', visibility === 'public' ? 'Published to the community!' : 'Published as an unlisted template')
      onClose()
      navigate(`/community/${id}`)
    } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Publish to community" wide>
      <div className="grid gap-6 sm:grid-cols-[180px_1fr]">
        <div>
          <div className="overflow-hidden rounded-xl bg-paper-2 shadow-print">
            {preview ? <img src={preview.url} alt="Template preview" className="w-full" /> : <div className="aspect-[1/2] animate-pulse" />}
          </div>
          <label className="mt-2 flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium text-ink-3 hover:text-ink">
            <ImagePlus className="h-3.5 w-3.5" /> {customPreview ? 'Change preview' : 'Upload your own preview'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''
              if (!f) return
              try {
                const img = await prepareUpload(f)
                setPreview({ blob: img.blob, url: URL.createObjectURL(img.blob) })
                setCustomPreview(true)
              } catch (err) { toast('error', errorMessage(err)) }
            }} />
          </label>
        </div>
        <div className="space-y-4">
          <label className="block"><span className="mb-1 block text-sm font-medium">Template name</span>
            <input className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
          <label className="block"><span className="mb-1 block text-sm font-medium">Description</span>
            <textarea className="field min-h-20" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} placeholder="What makes this booth special?" /></label>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Category</span>
            <div className="flex flex-wrap gap-1.5">
              {COMMUNITY_CATEGORIES.map((c) => (
                <button key={c} onClick={() => setCategory(c)} className={`rounded-full border px-3 py-1 text-sm capitalize ${category === c ? 'border-ink bg-ink text-paper' : 'border-line bg-card'}`}>{c}</button>
              ))}
            </div>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Visibility</span>
            <Segmented value={visibility} onChange={setVisibility} options={[
              { value: 'public', label: <span className="inline-flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" /> Public</span> },
              { value: 'unlisted', label: <span className="inline-flex items-center gap-1.5"><Link2 className="h-3.5 w-3.5" /> Unlisted</span> },
            ]} />
            <p className="mt-1.5 text-xs text-ink-3">{visibility === 'public' ? 'Listed in Community Templates for everyone.' : 'Hidden from listings — only people with the link can find it.'} To keep it fully private, save it as My Template instead.</p>
          </div>
          <div className="flex items-start gap-2 rounded-xl bg-paper p-3 text-sm text-ink-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
            Your photos are removed before publishing — only the layout, styling, stickers and background are shared. Others always get their own copy; your original can’t be changed by anyone else.
          </div>
          <label className="flex items-start gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 accent-red" />
            I created this design (or have the rights to share it) and it follows the community guidelines.
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!name.trim() || !preview || !agree} onClick={publish}><Globe className="h-4 w-4" /> Publish</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
