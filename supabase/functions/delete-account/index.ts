// Permanently deletes the calling user: their files in every bucket, rooms they own
// (and those rooms' photos), their uploads in other rooms, then the auth user
// (every database row cascades from auth.users).
import { corsHeaders, json, rateLimited } from '../_shared/cors.ts'
import { deleteAuthUser, getUser, listObjects, removeObjects, rest } from '../_shared/admin.ts'

async function listAll(bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (folder: string, depth: number) => {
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  const user = await getUser(req.headers.get('Authorization')?.replace(/^Bearer\s+/i, ''))
  if (!user) return json(req, { error: 'Not signed in' }, 401)
  if (rateLimited(`del:${user.id}`, 3, 60_000)) return json(req, { error: 'Too many requests' }, 429)
  const body = await req.json().catch(() => ({}))
  if (body?.confirm !== true) return json(req, { error: 'Confirmation required' }, 400)

  try {
    for (const bucket of ['photos', 'exports', 'avatars', 'templates']) {
      await removeObjects(bucket, await listAll(bucket, user.id))
    }
    const owned = await rest<{ id: string }[]>(`rooms?owner_id=eq.${user.id}&select=id`)
    for (const r of owned ?? []) await removeObjects('room-photos', await listAll('room-photos', r.id))
    const memberships = await rest<{ room_id: string }[]>(`room_members?user_id=eq.${user.id}&select=room_id`)
    for (const m of memberships ?? []) await removeObjects('room-photos', await listAll('room-photos', `${m.room_id}/${user.id}`))
    await deleteAuthUser(user.id)
  } catch (e) {
    console.error('delete-account failed', e)
    return json(req, { error: 'Could not delete account. Please try again.' }, 500)
  }
  return json(req, { ok: true })
})
