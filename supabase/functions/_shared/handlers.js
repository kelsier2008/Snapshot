// SNAPROOM server functions, written once and run in two places:
//   • Supabase Edge Functions (Deno)  — supabase/functions/share, supabase/functions/delete-account
//   • Vercel Functions (Node)         — api/share.js, api/delete-account.js
// Plain JavaScript on Web-standard APIs (fetch, Request, Response, crypto.subtle) so both
// runtimes load it unchanged. No npm imports.
//
// share:
//   POST { token }            -> metadata + image URLs that point back at this function
//   GET  ?t=&g=&a=[&dl=1]     -> streams one image after re-checking the link
//   Viewers never receive storage paths or storage URLs. Every image request re-checks
//   revocation and expiry, so turning a link off takes effect immediately.
// delete-account:
//   POST { confirm: true } with the user's JWT -> removes their files, then the auth user
//   (every database row cascades from auth.users).

const GRANT_TTL = 30 * 60
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/

/**
 * @param {{ supabaseUrl?: string, serviceKey?: string, allowedOrigins?: string, shareUrl: (url: URL) => string }} cfg
 */
export function createHandlers(cfg) {
  const URL_ = (cfg.supabaseUrl ?? '').replace(/\/+$/, '')
  const KEY = cfg.serviceKey ?? ''
  const configured = Boolean(URL_ && KEY)
  // New-style secret keys (sb_secret_…) go in the apikey header only; legacy keys are JWTs.
  const adminHeaders = KEY.startsWith('sb_') ? { apikey: KEY } : { apikey: KEY, Authorization: `Bearer ${KEY}` }
  const allowed = (cfg.allowedOrigins || '*').split(',').map((s) => s.trim()).filter(Boolean)

  // ---- http helpers --------------------------------------------------------
  const corsHeaders = (req) => {
    const origin = req.headers.get('Origin') ?? ''
    const allowOrigin = allowed.includes('*') ? '*' : allowed.includes(origin) ? origin : allowed[0] ?? ''
    return {
      'Access-Control-Allow-Origin': allowOrigin,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      Vary: 'Origin',
    }
  }
  const json = (req, body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

  // Best-effort per-instance rate limiter (defence in depth).
  const hits = new Map()
  const rateLimited = (key, max, windowMs) => {
    const now = Date.now()
    const h = hits.get(key)
    if (!h || h.reset < now) {
      hits.set(key, { n: 1, reset: now + windowMs })
      if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
      return false
    }
    h.n++
    return h.n > max
  }
  const clientIp = (req) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const bearer = (req) => req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || null

  // ---- admin client for REST / Storage / Auth ------------------------------
  async function rest(path, init = {}) {
    const res = await fetch(`${URL_}/rest/v1/${path}`, {
      ...init,
      headers: { ...adminHeaders, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers ?? {}) },
    })
    if (!res.ok) throw new Error(`rest ${res.status}: ${await res.text()}`)
    const text = await res.text()
    return text ? JSON.parse(text) : null
  }
  async function one(path) {
    const rows = await rest(path)
    return rows?.[0] ?? null
  }
  async function getUser(jwt) {
    if (!jwt) return null
    const res = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } })
    if (!res.ok) return null
    const u = await res.json()
    return u?.id ? { id: u.id } : null
  }
  async function deleteAuthUser(id) {
    const res = await fetch(`${URL_}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: adminHeaders })
    if (!res.ok) throw new Error(`delete user ${res.status}`)
  }
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/')
  const downloadObject = (bucket, path) => fetch(`${URL_}/storage/v1/object/${bucket}/${enc(path)}`, { headers: adminHeaders })
  async function listObjects(bucket, prefix, offset = 0) {
    const res = await fetch(`${URL_}/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    })
    return res.ok ? await res.json() : []
  }
  async function removeObjects(bucket, paths) {
    for (let i = 0; i < paths.length; i += 500) {
      await fetch(`${URL_}/storage/v1/object/${bucket}`, {
        method: 'DELETE',
        headers: { ...adminHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: paths.slice(i, i + 500) }),
      })
    }
  }

  // ---- HMAC grants: let <img> tags fetch shared images without storage URLs --
  let keyPromise = null
  const hmacKey = () => (keyPromise ??= crypto.subtle.importKey('raw', new TextEncoder().encode(`snaproom-share:${KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']))
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  async function signGrant(token, ttlSeconds) {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds
    const sig = await crypto.subtle.sign('HMAC', await hmacKey(), new TextEncoder().encode(`${token}.${exp}`))
    return `${exp}.${b64url(sig)}`
  }
  async function verifyGrant(token, grant) {
    const [expStr, sig] = grant.split('.')
    const exp = Number(expStr)
    if (!exp || exp < Date.now() / 1000 || !sig) return false
    const a = b64url(await crypto.subtle.sign('HMAC', await hmacKey(), new TextEncoder().encode(`${token}.${exp}`)))
    if (a.length !== sig.length) return false
    let diff = 0
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ sig.charCodeAt(i)
    return diff === 0
  }

  // ---- share ---------------------------------------------------------------
  async function loadLink(token) {
    if (!TOKEN_RE.test(token)) return { error: ['This link is not valid', 'invalid', 404] }
    const link = await one(`shared_links?token=eq.${encodeURIComponent(token)}&select=*`)
    if (!link) return { error: ['This link is not valid', 'invalid', 404] }
    if (link.revoked_at) return { error: ['The owner has turned this link off', 'revoked', 410] }
    if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) return { error: ['This link has expired', 'expired', 410] }
    return { link }
  }
  const projectPhotos = (design) =>
    (design?.elements ?? []).filter((e) => e.type === 'photo' && e.src?.bucket && e.src.path && ['photos', 'room-photos'].includes(e.src.bucket))
  const slugify = (s) => (s || 'snaproom').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'snaproom'

  async function streamAsset(req, url) {
    const token = url.searchParams.get('t') ?? ''
    const grant = url.searchParams.get('g') ?? ''
    const asset = url.searchParams.get('a') ?? ''
    const wantDownload = url.searchParams.get('dl') === '1'
    if (!(await verifyGrant(token, grant))) return new Response('Link expired, reload the page', { status: 403, headers: corsHeaders(req) })
    const { link, error } = await loadLink(token)
    if (!link) return new Response(error[0], { status: error[2], headers: corsHeaders(req) })
    if (wantDownload && !link.allow_download) return new Response('Downloads are disabled for this link', { status: 403, headers: corsHeaders(req) })

    let bucket = '', path = '', title = 'snaproom'
    if (link.target_type === 'project') {
      const p = await one(`photo_projects?id=eq.${link.project_id}&select=title,export_path,design`)
      if (!p) return new Response('Gone', { status: 410, headers: corsHeaders(req) })
      title = p.title
      const m = /^p(\d+)(t?)$/.exec(asset)
      if (asset === 'export' && p.export_path) { bucket = 'exports'; path = p.export_path }
      else if (m && link.include_photos) {
        const el = projectPhotos(p.design)[Number(m[1])]
        if (el) { bucket = el.src.bucket; path = m[2] ? el.src.path.replace(/\.jpg$/, '_thumb.jpg') : el.src.path }
      }
    } else {
      const m = /^r([0-9a-f-]{36})(t?)$/.exec(asset)
      if (m) {
        const r = await one(`room_photos?id=eq.${m[1]}&room_id=eq.${link.room_id}&select=storage_path,thumb_path`)
        if (r) { bucket = 'room-photos'; path = m[2] && r.thumb_path ? r.thumb_path : r.storage_path }
      }
    }
    if (!bucket) return new Response('Not found', { status: 404, headers: corsHeaders(req) })
    let obj = await downloadObject(bucket, path)
    if (!obj.ok && path.endsWith('_thumb.jpg')) obj = await downloadObject(bucket, path.replace(/_thumb\.jpg$/, '.jpg'))
    if (!obj.ok || !obj.body) return new Response('Not found', { status: 404, headers: corsHeaders(req) })
    const type = obj.headers.get('content-type') ?? 'image/jpeg'
    const ext = type.includes('png') ? 'png' : 'jpg'
    const headers = {
      ...corsHeaders(req), 'Content-Type': type, 'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    }
    if (wantDownload) headers['Content-Disposition'] = `attachment; filename="${slugify(title)}-${asset}.${ext}"`
    return new Response(obj.body, { headers })
  }

  async function share(req) {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
    if (!configured) return json(req, { error: 'Server is not configured (SUPABASE_URL / service key missing)', code: 'not_configured' }, 500)
    const url = new URL(req.url)
    const ip = clientIp(req)
    if (req.method === 'GET') {
      if (rateLimited(`img:${ip}`, 600, 60_000)) return new Response('Too many requests', { status: 429 })
      return streamAsset(req, url)
    }
    if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
    if (rateLimited(`share:${ip}`, 60, 60_000)) return json(req, { error: 'Too many requests', code: 'rate_limited' }, 429)

    let token = ''
    try { token = String((await req.json()).token ?? '') } catch { /* ignore */ }
    const { link, error } = await loadLink(token)
    if (!link) return json(req, { error: error[0], code: error[1] }, error[2])
    if (link.access === 'signed_in' && !(await getUser(bearer(req)))) {
      return json(req, { error: 'Sign in to SNAPROOM to view this', code: 'sign_in_required' }, 401)
    }

    const owner = await one(`profiles?id=eq.${link.owner_id}&select=display_name,username`)
    const ownerName = owner?.display_name || owner?.username || 'A SNAPROOM user'
    await rest(`shared_links?id=eq.${link.id}`, { method: 'PATCH', body: JSON.stringify({ view_count: (link.view_count ?? 0) + 1 }), headers: { Prefer: 'return=minimal' } })

    const grant = await signGrant(token, GRANT_TTL)
    const base = cfg.shareUrl(url)
    const assetUrl = (a, dl = false) => `${base}?t=${encodeURIComponent(token)}&g=${encodeURIComponent(grant)}&a=${a}${dl ? '&dl=1' : ''}`

    if (link.target_type === 'project') {
      const p = await one(`photo_projects?id=eq.${link.project_id}&select=title,created_at,export_path,design`)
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

    const room = await one(`rooms?id=eq.${link.room_id}&select=id,name,created_at`)
    if (!room) return json(req, { error: 'This room no longer exists', code: 'gone' }, 410)
    const rp = await rest(`room_photos?room_id=eq.${room.id}&select=id&order=created_at.desc&limit=200`)
    return json(req, {
      type: 'room', title: room.name, owner_name: ownerName, created_at: room.created_at,
      allow_download: link.allow_download, expires_at: link.expires_at,
      photos: (rp ?? []).map((r) => ({
        id: r.id, url: assetUrl(`r${r.id}`), thumb_url: assetUrl(`r${r.id}t`),
        download_url: link.allow_download ? assetUrl(`r${r.id}`, true) : undefined,
      })),
    })
  }

  // ---- delete-account ------------------------------------------------------
  async function listAll(bucket, prefix) {
    const out = []
    const walk = async (folder, depth) => {
      for (let offset = 0; ; offset += 1000) {
        const items = await listObjects(bucket, folder, offset)
        for (const item of items) {
          const full = `${folder}/${item.name}`
          if (item.id === null) { if (depth < 4) await walk(full, depth + 1) } else out.push(full)
        }
        if (items.length < 1000) break
      }
    }
    await walk(prefix, 0)
    return out
  }

  async function deleteAccount(req) {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
    if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
    if (!configured) return json(req, { error: 'Server is not configured (SUPABASE_URL / service key missing)' }, 500)
    const user = await getUser(bearer(req))
    if (!user) return json(req, { error: 'Not signed in' }, 401)
    if (rateLimited(`del:${user.id}`, 3, 60_000)) return json(req, { error: 'Too many requests' }, 429)
    const body = await req.json().catch(() => ({}))
    if (body?.confirm !== true) return json(req, { error: 'Confirmation required' }, 400)
    try {
      for (const bucket of ['photos', 'exports', 'avatars', 'templates']) await removeObjects(bucket, await listAll(bucket, user.id))
      const owned = await rest(`rooms?owner_id=eq.${user.id}&select=id`)
      for (const r of owned ?? []) await removeObjects('room-photos', await listAll('room-photos', r.id))
      const memberships = await rest(`room_members?user_id=eq.${user.id}&select=room_id`)
      for (const m of memberships ?? []) await removeObjects('room-photos', await listAll('room-photos', `${m.room_id}/${user.id}`))
      // Message Booth: every photo, voice note and group picture this person uploaded
      const media = await rest('rpc/user_message_media', { method: 'POST', body: JSON.stringify({ p_user: user.id }) })
      await removeObjects('message-media', (media ?? []).filter((p) => typeof p === 'string'))
      await deleteAuthUser(user.id)
    } catch (e) {
      console.error('delete-account failed', e)
      return json(req, { error: 'Could not delete account. Please try again.' }, 500)
    }
    return json(req, { ok: true })
  }

  return { share, deleteAccount }
}
