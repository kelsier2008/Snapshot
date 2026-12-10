import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Download, Lock, Clock, Link2Off, X } from 'lucide-react'
import { ButtonLink, Logo, Spinner } from '../components/ui'
import { fetchShared, type SharedPayload } from '../lib/api'
import { useAuth } from '../lib/auth'

type Failure = { code?: string; message: string }

/** Public viewer for /s/:token. Images are streamed by the share function; no storage URLs reach the browser. */
export function SharedViewPage() {
  const { token = '' } = useParams()
  const { user, loading: authLoading } = useAuth()
  const [data, setData] = useState<SharedPayload | null>(null)
  const [fail, setFail] = useState<Failure | null>(null)
  const [viewer, setViewer] = useState<SharedPayload['photos'][number] | null>(null)

  useEffect(() => {
    if (authLoading) return
    setData(null); setFail(null)
    fetchShared(token).then(setData).catch((e: Error & { code?: string }) => setFail({ code: e.code, message: e.message }))
  }, [token, authLoading, user?.id])

  return (
    <div className="min-h-[100dvh] bg-booth text-paper">
      <header className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link to="/" aria-label="SNAPROOM home"><Logo light /></Link>
        <ButtonLink to={user ? '/booth' : '/signup'} variant="light" size="sm">Make your own</ButtonLink>
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-20 pt-6 sm:px-6">
        {!data && !fail && <Spinner label="Developing…" className="text-paper" />}
        {fail && <SharedError fail={fail} token={token} />}
        {data && (
          <div>
            <div className="mb-8 text-center">
              <div className="label-mono text-paper/50">Shared by {data.owner_name}</div>
              <h1 className="mt-2 font-display text-3xl font-semibold sm:text-4xl">{data.title || 'Untitled'}</h1>
              {data.expires_at && <p className="mt-2 text-sm text-paper/60"><Clock className="mr-1 inline h-4 w-4" />Link expires {new Date(data.expires_at).toLocaleString()}</p>}
            </div>
            {data.image && (
              <div className="flex flex-col items-center">
                <img src={data.image.url} alt={data.title} className="max-h-[78dvh] w-auto shadow-lift animate-[develop_1.6s_ease-out]" />
                {data.image.download_url && (
                  <a href={data.image.download_url} className="mt-6 inline-flex items-center gap-2 rounded-full bg-red px-6 py-3 font-medium text-white hover:bg-red-deep"><Download className="h-5 w-5" /> Download</a>
                )}
              </div>
            )}
            {data.photos.length > 0 && (
              <section className="mt-12">
                {data.image && <h2 className="label-mono mb-4 text-paper/60">Original photos</h2>}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {data.photos.map((p) => (
                    <button key={p.id} onClick={() => setViewer(p)} className="overflow-hidden rounded-lg bg-white/5">
                      <img src={p.thumb_url} alt="" loading="lazy" className="aspect-square w-full object-cover transition hover:scale-105" />
                    </button>
                  ))}
                </div>
              </section>
            )}
            {!data.image && data.photos.length === 0 && <p className="text-center text-paper/60">No photos here yet.</p>}
            {!data.allow_download && <p className="mt-10 text-center text-xs text-paper/40">The owner has turned off downloads for this link.</p>}
          </div>
        )}
      </main>
      {viewer && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-4" onClick={() => setViewer(null)} role="dialog" aria-modal>
          <button className="absolute right-4 top-4 rounded-full p-2 text-white hover:bg-white/10" aria-label="Close"><X className="h-6 w-6" /></button>
          <img src={viewer.url} alt="" className="max-h-[82dvh] max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
          {viewer.download_url && <a href={viewer.download_url} onClick={(e) => e.stopPropagation()} className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-ink"><Download className="h-4 w-4" /> Download</a>}
        </div>
      )}
    </div>
  )
}

function SharedError({ fail, token }: { fail: Failure; token: string }) {
  const map: Record<string, { icon: React.ReactNode; title: string; body: string }> = {
    sign_in_required: { icon: <Lock className="h-7 w-7" />, title: 'Sign in to view', body: 'The owner shared this with SNAPROOM members only.' },
    revoked: { icon: <Link2Off className="h-7 w-7" />, title: 'Link turned off', body: 'The owner has stopped sharing this.' },
    expired: { icon: <Clock className="h-7 w-7" />, title: 'Link expired', body: 'Ask the owner for a new link.' },
    gone: { icon: <Link2Off className="h-7 w-7" />, title: 'No longer available', body: 'This was deleted by its owner.' },
  }
  const m = (fail.code && map[fail.code]) || { icon: <Link2Off className="h-7 w-7" />, title: 'Link not available', body: fail.message }
  return (
    <div className="mx-auto mt-16 max-w-sm text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/10">{m.icon}</div>
      <h1 className="mt-5 font-display text-3xl font-semibold">{m.title}</h1>
      <p className="mt-2 text-paper/70">{m.body}</p>
      {fail.code === 'sign_in_required' && (
        <div className="mt-6 flex justify-center gap-2">
          <ButtonLink to={`/login?next=/s/${token}`} variant="light">Log in</ButtonLink>
          <ButtonLink to={`/signup?next=/s/${token}`} variant="outline" className="!border-white/30 !text-paper">Sign up</ButtonLink>
        </div>
      )}
    </div>
  )
}
