// Minimal, dependency-free admin client for Supabase REST / Storage / Auth.
// (No npm/CDN imports: faster cold starts, nothing to fetch at boot.)
const URL_ = Deno.env.get('SUPABASE_URL')!
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const adminHeaders = { apikey: KEY, Authorization: `Bearer ${KEY}` }

export async function rest<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    ...init,
    headers: { ...adminHeaders, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers ?? {}) },
  })
  if (!res.ok) throw new Error(`rest ${res.status}: ${await res.text()}`)
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

export async function one<T>(path: string): Promise<T | null> {
  const rows = await rest<T[]>(path)
  return rows?.[0] ?? null
}

export async function getUser(jwt: string | null | undefined): Promise<{ id: string } | null> {
  if (!jwt) return null
  const res = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } })
  if (!res.ok) return null
  const u = await res.json()
  return u?.id ? { id: u.id } : null
}

export async function deleteAuthUser(id: string) {
  const res = await fetch(`${URL_}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: adminHeaders })
  if (!res.ok) throw new Error(`delete user ${res.status}`)
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/')

export function downloadObject(bucket: string, path: string) {
  return fetch(`${URL_}/storage/v1/object/${bucket}/${enc(path)}`, { headers: adminHeaders })
}

export async function listObjects(bucket: string, prefix: string, offset = 0): Promise<{ name: string; id: string | null }[]> {
  const res = await fetch(`${URL_}/storage/v1/object/list/${bucket}`, {
    method: 'POST',
    headers: { ...adminHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
  })
  if (!res.ok) return []
  return await res.json()
}

export async function removeObjects(bucket: string, paths: string[]) {
  for (let i = 0; i < paths.length; i += 500) {
    await fetch(`${URL_}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: paths.slice(i, i + 500) }),
    })
  }
}

// HMAC grants let <img> tags fetch shared images without exposing storage URLs.
const keyPromise = crypto.subtle.importKey('raw', new TextEncoder().encode(`snaproom-share:${KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function signGrant(token: string, ttlSeconds: number): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds
  const sig = await crypto.subtle.sign('HMAC', await keyPromise, new TextEncoder().encode(`${token}.${exp}`))
  return `${exp}.${b64url(sig)}`
}

export async function verifyGrant(token: string, grant: string): Promise<boolean> {
  const [expStr, sig] = grant.split('.')
  const exp = Number(expStr)
  if (!exp || exp < Date.now() / 1000 || !sig) return false
  const expected = await crypto.subtle.sign('HMAC', await keyPromise, new TextEncoder().encode(`${token}.${exp}`))
  const a = b64url(expected)
  if (a.length !== sig.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ sig.charCodeAt(i)
  return diff === 0
}
