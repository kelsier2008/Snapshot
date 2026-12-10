// Share links / QR codes.
//
//  POST /share { token }            -> metadata + image URLs that point back at this function
//  GET  /share?t=&g=&a=[&dl=1]      -> streams one image after re-checking the link
//
// Viewers never receive storage paths or storage URLs. Every image request re-checks
// revocation and expiry, so turning a link off takes effect immediately.
import { corsHeaders, json, rateLimited } from '../_shared/cors.ts'
import { downloadObject, getUser, one, rest, signGrant, verifyGrant } from '../_shared/admin.ts'

const GRANT_TTL = 30 * 60
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/

interface Link {
  id: string; owner_id: string; token: string; target_type: 'project' | 'room'; project_id: string | null; room_id: string | null
  access: 'public' | 'signed_in'; allow_download: boolean; include_photos: boolean; expires_at: string | null; revoked_at: string | null; view_count: number
}
interface PhotoEl { type: string; src?: { bucket?: string; path?: string } }

async function loadLink(token: string): Promise<{ link?: Link; error?: [string, string, number] }> {
  if (!TOKEN_RE.test(token)) return { error: ['This link is not valid', 'invalid', 404] }
  const link = await one<Link>(`shared_links?token=eq.${encodeURIComponent(token)}&select=*`)
  if (!link) return { error: ['This link is not valid', 'invalid', 404] }
  if (link.revoked_at) return { error: ['The owner has turned this link off', 'revoked', 410] }
  if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) return { error: ['This link has expired', 'expired', 410] }
  return { link }
}

function projectPhotos(design: { elements?: PhotoEl[] } | null) {
  return (design?.elements ?? []).filter((e) => e.type === 'photo' && e.src?.bucket && e.src.path && ['photos', 'room-photos'].includes(e.src.bucket))
}

const slugify = (s: string) => (s || 'snaproom').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'snaproom'

async function streamAsset(req: Request, url: URL) {
  const token = url.searchParams.get('t') ?? ''
  const grant = url.searchParams.get('g') ?? ''
  const asset = url.searchParams.get('a') ?? ''
  const wantDownload = url.searchParams.get('dl') === '1'
  if (!(await verifyGrant(token, grant))) return new Response('Link expired, reload the page', { status: 403, headers: corsHeaders(req) })
  const { link, error } = await loadLink(token)
  if (!link) return new Response(error![0], { status: error![2], headers: corsHeaders(req) })
  if (wantDownload && !link.allow_download) return new Response('Downloads are disabled for this link', { status: 403, headers: corsHeaders(req) })

  let bucket = '', path = '', title = 'snaproom'
  if (link.target_type === 'project') {
    const p = await one<{ title: string; export_path: string | null; design: { elements?: PhotoEl[] } }>(
      `photo_projects?id=eq.${link.project_id}&select=title,export_path,design`)
    if (!p) return new Response('Gone', { status: 410, headers: corsHeaders(req) })
    title = p.title
    const m = /^p(\d+)(t?)$/.exec(asset)
    if (asset === 'export' && p.export_path) { bucket = 'exports'; path = p.export_path }
    else if (m && link.include_photos) {
      const el = projectPhotos(p.design)[Number(m[1])]
      if (el) { bucket = el.src!.bucket!; path = m[2] ? el.src!.path!.replace(/\.jpg$/, '_thumb.jpg') : el.src!.path! }
    }
  } else {
    const m = /^r([0-9a-f-]{36})(t?)$/.exec(asset)
    if (m) {
      const r = await one<{ storage_path: string; thumb_path: string | null }>(
        `room_photos?id=eq.${m[1]}&room_id=eq.${link.room_id}&select=storage_path,thumb_path`)
      if (r) { bucket = 'room-photos'; path = m[2] && r.thumb_path ? r.thumb_path : r.storage_path }
    }
  }
  if (!bucket) return new Response('Not found', { status: 404, headers: corsHeaders(req) })
  let obj = await downloadObject(bucket, path)
  if (!obj.ok && path.endsWith('_thumb.jpg')) obj = await downloadObject(bucket, path.replace(/_thumb\.jpg$/, '.jpg'))
  if (!obj.ok || !obj.body) return new Response('Not found', { status: 404, headers: corsHeaders(req) })
  const type = obj.headers.get('content-type') ?? 'image/jpeg'
  const ext = type.includes('png') ? 'png' : 'jpg'
  const headers: Record<string, string> = {
    ...corsHeaders(req), 'Content-Type': type, 'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  }
  if (wantDownload) headers['Content-Disposition'] = `attachment; filename="${slugify(title)}-${asset}.${ext}"`
  return new Response(obj.body, { headers })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  const url = new URL(req.url)
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'

  if (req.method === 'GET') {
    if (rateLimited(`img:${ip}`, 600, 60_000)) return new Response('Too many requests', { status: 429 })
    return streamAsset(req, url)
  }
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  if (rateLimited(`share:${ip}`, 60, 60_000)) return json(req, { error: 'Too many requests', code: 'rate_limited' }, 429)

  let token = ''
  try { token = String((await req.json()).token ?? '') } catch { /* ignore */ }
  const { link, error } = await loadLink(token)
  if (!link) return json(req, { error: error![0], code: error![1] }, error![2])

  if (link.access === 'signed_in') {
    const user = await getUser(req.headers.get('Authorization')?.replace(/^Bearer\s+/i, ''))
    if (!user) return json(req, { error: 'Sign in to SNAPROOM to view this', code: 'sign_in_required' }, 401)
  }

  const owner = await one<{ display_name: string; username: string }>(`profiles?id=eq.${link.owner_id}&select=display_name,username`)
  const ownerName = owner?.display_name || owner?.username || 'A SNAPROOM user'
  await rest(`shared_links?id=eq.${link.id}`, { method: 'PATCH', body: JSON.stringify({ view_count: (link.view_count ?? 0) + 1 }), headers: { Prefer: 'return=minimal' } })

  const grant = await signGrant(token, GRANT_TTL)
  const base = `${Deno.env.get('SNAPROOM_FUNCTIONS_URL') ?? `${url.origin}/functions/v1`}/share`
  const assetUrl = (a: string, dl = false) => `${base}?t=${encodeURIComponent(token)}&g=${encodeURIComponent(grant)}&a=${a}${dl ? '&dl=1' : ''}`

  if (link.target_type === 'project') {
    const p = await one<{ title: string; created_at: string; export_path: string | null; design: { elements?: PhotoEl[] } }>(
      `photo_projects?id=eq.${link.project_id}&select=title,created_at,export_path,design`)
    if (!p || !p.export_path) return json(req, { error: 'This creation no longer exists', code: 'gone' }, 410)
    const photos = link.include_photos
      ? projectPhotos(p.design).map((_, i) => ({
          id: `p${i}`, url: assetUrl(`p${i}`), thumb_url: assetUrl(`p${i}t`),
          download_url: link.allow_download ? assetUrl(`p${i}`, true) : undefined,
        }))
      : []
    return json(req, {
      type: 'project', title: p.title, owner_name: ownerName, created_at: p.created_at,
      allow_download: link.allow_download, expires_at: link.expires_at,
      image: { url: assetUrl('export'), download_url: link.allow_download ? assetUrl('export', true) : undefined },
      photos,
    })
  }

  const room = await one<{ id: string; name: string; created_at: string }>(`rooms?id=eq.${link.room_id}&select=id,name,created_at`)
  if (!room) return json(req, { error: 'This room no longer exists', code: 'gone' }, 410)
  const rp = await rest<{ id: string }[]>(`room_photos?room_id=eq.${room.id}&select=id&order=created_at.desc&limit=200`)
  return json(req, {
    type: 'room', title: room.name, owner_name: ownerName, created_at: room.created_at,
    allow_download: link.allow_download, expires_at: link.expires_at,
    photos: (rp ?? []).map((r) => ({
      id: r.id, url: assetUrl(`r${r.id}`), thumb_url: assetUrl(`r${r.id}t`),
      download_url: link.allow_download ? assetUrl(`r${r.id}`, true) : undefined,
    })),
  })
})
