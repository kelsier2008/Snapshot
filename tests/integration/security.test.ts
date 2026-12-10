/**
 * Security integration tests — run against a real local Supabase stack:
 *   npx supabase start && npm run test:integration
 * They act as several independent users through the public API, exactly like an attacker would.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const FN = process.env.SNAPROOM_FUNCTIONS_URL ?? `${URL}/functions/v1` // set to http://localhost:3999/api to test the Vercel Functions

const admin = createClient(URL, SERVICE, { auth: { persistSession: false } })
const anon = () => createClient(URL, ANON, { auth: { persistSession: false } })

// 1×1 JPEG
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), (c) => c.charCodeAt(0))
const jpegBlob = () => new Blob([JPEG], { type: 'image/jpeg' })

interface U { client: SupabaseClient; id: string; email: string; token: string }
async function makeUser(tag: string): Promise<U> {
  const email = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.snaproom.dev`
  const client = anon()
  const { data, error } = await client.auth.signUp({ email, password: 'correct-horse-battery', options: { data: { display_name: tag } } })
  if (error) throw error
  return { client, id: data.user!.id, email, token: data.session!.access_token }
}

const doc = (path?: string) => ({
  version: 1, width: 600, height: 900, background: { color: '#fff', pattern: 'none', patternColor: '#000' }, meta: {},
  elements: [{ id: 'p1', type: 'photo', slot: 0, x: 0, y: 0, w: 100, h: 100, rotation: 0, src: path ? { bucket: 'photos', path } : undefined,
    crop: { zoom: 1, ox: 0, oy: 0 }, adjust: { brightness: 0, contrast: 0, saturation: 0, filter: 'none' }, frame: { color: '#fff', width: 0, radius: 0, shadow: false } }],
})

async function callShare(token: string, jwt?: string) {
  const res = await fetch(`${FN}/share`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
    body: JSON.stringify({ token }),
  })
  return { status: res.status, body: await res.json() }
}

let A: U, B: U, C: U
let projectId: string
let photoPath: string
let exportPath: string

beforeAll(async () => {
  expect(ANON, 'SUPABASE_ANON_KEY env').not.toBe('')
  ;[A, B, C] = await Promise.all([makeUser('alice'), makeUser('bob'), makeUser('cara')])
  photoPath = `${A.id}/photo-1.jpg`
  exportPath = `${A.id}/export-1.png`
  expect((await A.client.storage.from('photos').upload(photoPath, jpegBlob(), { contentType: 'image/jpeg' })).error).toBeNull()
  expect((await A.client.storage.from('exports').upload(exportPath, jpegBlob(), { contentType: 'image/png' })).error).toBeNull()
  const { data, error } = await A.client.from('photo_projects')
    .insert({ owner_id: A.id, title: 'Alice private strip', design: doc(photoPath), export_path: exportPath, photo_count: 1 })
    .select().single()
  expect(error).toBeNull()
  projectId = data!.id
})

describe('profiles & accounts', () => {
  it('creates a profile automatically on sign-up', async () => {
    const { data } = await A.client.from('profiles').select('*').eq('id', A.id).single()
    expect(data?.display_name).toBe('alice')
  })
  it('a user cannot make themselves admin', async () => {
    const { error } = await B.client.from('profiles').update({ is_admin: true }).eq('id', B.id)
    expect(error).not.toBeNull()
  })
  it('a user cannot edit another profile', async () => {
    await B.client.from('profiles').update({ display_name: 'hacked' }).eq('id', A.id)
    const { data } = await A.client.from('profiles').select('display_name').eq('id', A.id).single()
    expect(data?.display_name).toBe('alice')
  })
})

describe('private projects & photos', () => {
  it('owner can read their project', async () => {
    const { data } = await A.client.from('photo_projects').select('id').eq('id', projectId)
    expect(data).toHaveLength(1)
  })
  it('another user cannot read, update or delete it', async () => {
    const { data } = await B.client.from('photo_projects').select('*').eq('id', projectId)
    expect(data).toHaveLength(0)
    await B.client.from('photo_projects').update({ title: 'pwned' }).eq('id', projectId)
    await B.client.from('photo_projects').delete().eq('id', projectId)
    const { data: still } = await A.client.from('photo_projects').select('title').eq('id', projectId).single()
    expect(still?.title).toBe('Alice private strip')
  })
  it('anonymous visitors cannot list any projects', async () => {
    const { data } = await anon().from('photo_projects').select('*')
    expect(data ?? []).toHaveLength(0)
  })
  it('cannot create a project owned by someone else', async () => {
    const { error } = await B.client.from('photo_projects').insert({ owner_id: A.id, title: 'forged', design: doc() })
    expect(error).not.toBeNull()
  })
  it('cannot register a photo row pointing into another user folder', async () => {
    const { error } = await B.client.from('photos').insert({ owner_id: B.id, storage_path: `${A.id}/photo-1.jpg` })
    expect(error).not.toBeNull()
  })
  it('storage: another user cannot download or sign the private photo', async () => {
    const dl = await B.client.storage.from('photos').download(photoPath)
    expect(dl.error).not.toBeNull()
    const signed = await B.client.storage.from('photos').createSignedUrl(photoPath, 60)
    expect(signed.error).not.toBeNull()
    const pub = await fetch(`${URL}/storage/v1/object/public/photos/${photoPath}`)
    expect(pub.ok).toBe(false)
  })
  it('storage: another user cannot overwrite or upload into the owner folder', async () => {
    const up = await B.client.storage.from('photos').upload(`${A.id}/evil.jpg`, jpegBlob(), { contentType: 'image/jpeg' })
    expect(up.error).not.toBeNull()
    const over = await B.client.storage.from('photos').upload(photoPath, jpegBlob(), { upsert: true, contentType: 'image/jpeg' })
    expect(over.error).not.toBeNull()
  })
  it('storage: rejects non-image uploads', async () => {
    const up = await A.client.storage.from('photos').upload(`${A.id}/x.html`, new Blob(['<script>'], { type: 'text/html' }), { contentType: 'text/html' })
    expect(up.error).not.toBeNull()
  })
})

describe('share links (QR)', () => {
  let publicToken: string
  let linkId: string
  it('only the owner can create a link for a project', async () => {
    const { error } = await B.client.from('shared_links').insert({ owner_id: B.id, target_type: 'project', project_id: projectId })
    expect(error).not.toBeNull()
    const { data, error: e2 } = await A.client.from('shared_links')
      .insert({ owner_id: A.id, target_type: 'project', project_id: projectId, access: 'public', allow_download: false }).select().single()
    expect(e2).toBeNull()
    publicToken = data!.token
    linkId = data!.id
    expect(publicToken.length).toBeGreaterThanOrEqual(32)
  })
  it('other users cannot list the owner links (tokens stay secret)', async () => {
    const { data } = await B.client.from('shared_links').select('*')
    expect(data ?? []).toHaveLength(0)
  })
  it('a valid token resolves to proxied image URLs without exposing storage paths', async () => {
    const r = await callShare(publicToken)
    expect(r.status).toBe(200)
    expect(r.body.title).toBe('Alice private strip')
    expect(r.body.image.url).toContain(`${FN}/share?`)
    expect(JSON.stringify(r.body)).not.toContain('/storage/')
    expect(JSON.stringify(r.body)).not.toContain(A.id) // no raw folder paths
    expect(r.body.image.download_url).toBeUndefined() // download not permitted
    const img = await fetch(r.body.image.url)
    expect(img.ok).toBe(true)
    expect(img.headers.get('content-type')).toMatch(/image/)
    // downloads are refused when not permitted
    expect((await fetch(r.body.image.url + '&dl=1')).status).toBe(403)
    // a forged grant is refused
    expect((await fetch(r.body.image.url.replace(/g=[^&]+/, 'g=9999999999.forged'))).status).toBe(403)
    // a grant for one link cannot be replayed against another token
    expect((await fetch(r.body.image.url.replace(/t=[^&]+/, 't=AAAAAAAAAAAAAAAAAAAAAAAA'))).status).toBe(403)
  })
  it('invalid tokens are rejected', async () => {
    expect((await callShare('not-a-real-token-at-all-123456')).status).toBe(404)
    expect((await callShare('x')).status).toBe(404)
  })
  it('revoked links stop working immediately — even for pages already open', async () => {
    const open = await callShare(publicToken)
    await A.client.from('shared_links').update({ revoked_at: new Date().toISOString() }).eq('id', linkId)
    const r = await callShare(publicToken)
    expect(r.status).toBe(410)
    expect(r.body.code).toBe('revoked')
    expect((await fetch(open.body.image.url)).status).toBe(410)
  })
  it('revocation cannot be undone by tampering with token/target', async () => {
    const { data } = await A.client.from('shared_links').update({ token: 'attacker-chosen-token-123456', project_id: null }).eq('id', linkId).select().single()
    expect(data?.token).toBe(publicToken)
  })
  it('expired links stop working', async () => {
    const { data } = await A.client.from('shared_links')
      .insert({ owner_id: A.id, target_type: 'project', project_id: projectId, expires_at: new Date(Date.now() - 1000).toISOString() }).select().single()
    const r = await callShare(data!.token)
    expect(r.status).toBe(410)
    expect(r.body.code).toBe('expired')
  })
  it('signed-in-only links require an account', async () => {
    const { data } = await A.client.from('shared_links')
      .insert({ owner_id: A.id, target_type: 'project', project_id: projectId, access: 'signed_in', allow_download: true }).select().single()
    expect((await callShare(data!.token)).status).toBe(401)
    const ok = await callShare(data!.token, B.token)
    expect(ok.status).toBe(200)
    expect(ok.body.image.download_url).toBeTruthy()
    expect(ok.body.photos).toHaveLength(1)
  })
})

describe('shared rooms', () => {
  let roomId: string
  let code: string
  it('creating a room makes the creator its owner-member', async () => {
    const { data, error } = await A.client.from('rooms').insert({ owner_id: A.id, name: 'Jaipur · Mumbai · Delhi' }).select().single()
    expect(error).toBeNull()
    roomId = data!.id
    code = data!.invite_code
    const { data: m } = await A.client.from('room_members').select('*').eq('room_id', roomId)
    expect(m).toEqual([expect.objectContaining({ user_id: A.id, role: 'owner' })])
  })
  it('non-members cannot see the room, its members or photos', async () => {
    expect((await B.client.from('rooms').select('*').eq('id', roomId)).data).toHaveLength(0)
    expect((await B.client.from('room_members').select('*').eq('room_id', roomId)).data).toHaveLength(0)
  })
  it('non-members cannot add themselves directly or upload', async () => {
    const { error } = await B.client.from('room_members').insert({ room_id: roomId, user_id: B.id })
    expect(error).not.toBeNull()
    const up = await B.client.storage.from('room-photos').upload(`${roomId}/${B.id}/x.jpg`, jpegBlob(), { contentType: 'image/jpeg' })
    expect(up.error).not.toBeNull()
  })
  it('a wrong invite code does not work', async () => {
    const { error } = await B.client.rpc('join_room', { p_code: 'wrong-code-000' })
    expect(error).not.toBeNull()
  })
  it('joining with the invite code grants access; remote members share photos', async () => {
    expect((await B.client.rpc('join_room', { p_code: code })).error).toBeNull()
    const path = `${roomId}/${B.id}/b1.jpg`
    expect((await B.client.storage.from('room-photos').upload(path, jpegBlob(), { contentType: 'image/jpeg' })).error).toBeNull()
    const { error } = await B.client.from('room_photos').insert({ room_id: roomId, uploader_id: B.id, storage_path: path })
    expect(error).toBeNull()
    const { data } = await A.client.from('room_photos').select('*').eq('room_id', roomId)
    expect(data).toHaveLength(1)
    expect((await A.client.storage.from('room-photos').download(path)).error).toBeNull()
    // C is still an outsider
    expect((await C.client.storage.from('room-photos').download(path)).error).not.toBeNull()
  })
  it('a member cannot upload into someone else\'s folder in the room', async () => {
    const up = await B.client.storage.from('room-photos').upload(`${roomId}/${A.id}/spoof.jpg`, jpegBlob(), { contentType: 'image/jpeg' })
    expect(up.error).not.toBeNull()
  })
  it('a member cannot manage the room or remove others', async () => {
    await B.client.from('rooms').update({ name: 'mine now' }).eq('id', roomId)
    await B.client.from('room_members').delete().eq('room_id', roomId).eq('user_id', A.id)
    expect((await A.client.from('rooms').select('name').eq('id', roomId).single()).data?.name).toBe('Jaipur · Mumbai · Delhi')
    expect((await A.client.from('room_members').select('*').eq('room_id', roomId)).data).toHaveLength(2)
  })
  it('locking the room blocks new joins; resetting the invite kills old links', async () => {
    await A.client.from('rooms').update({ is_locked: true }).eq('id', roomId)
    expect((await C.client.rpc('join_room', { p_code: code })).error?.message).toMatch(/locked/)
    await A.client.from('rooms').update({ is_locked: false }).eq('id', roomId)
    const { data: newCode } = await A.client.rpc('reset_room_invite', { p_room: roomId })
    expect((await C.client.rpc('join_room', { p_code: code })).error).not.toBeNull()
    expect((await C.client.rpc('join_room', { p_code: newCode })).error).toBeNull()
  })
  it('only the owner can reset invites', async () => {
    expect((await B.client.rpc('reset_room_invite', { p_room: roomId })).error).not.toBeNull()
  })
  it('the owner can remove a participant, who then loses access', async () => {
    await A.client.from('room_members').delete().eq('room_id', roomId).eq('user_id', C.id)
    expect((await C.client.from('room_photos').select('*').eq('room_id', roomId)).data).toHaveLength(0)
    expect((await C.client.from('rooms').select('*').eq('id', roomId)).data).toHaveLength(0)
  })
  it('only the owner can delete the room', async () => {
    await B.client.from('rooms').delete().eq('id', roomId)
    expect((await A.client.from('rooms').select('id').eq('id', roomId)).data).toHaveLength(1)
    await A.client.from('rooms').delete().eq('id', roomId)
    expect((await A.client.from('rooms').select('id').eq('id', roomId)).data).toHaveLength(0)
  })
})

describe('community templates', () => {
  let tplId: string
  const previewPath = () => `${A.id}/preview.jpg`
  it('a creator can publish a template', async () => {
    await A.client.storage.from('templates').upload(previewPath(), jpegBlob(), { contentType: 'image/jpeg' })
    const { data, error } = await A.client.from('community_templates').insert({
      creator_id: A.id, name: 'Seoul Pastel', category: 'korean', design: doc(), preview_path: previewPath(),
      is_featured: true, use_count: 999, // must be ignored
    }).select().single()
    expect(error).toBeNull()
    tplId = data!.id
    expect(data!.is_featured).toBe(false)
    expect(data!.use_count).toBe(0)
  })
  it('anyone (even signed out) can discover published templates', async () => {
    const { data } = await anon().from('community_feed').select('id, name, creator_name').eq('id', tplId)
    expect(data?.[0]?.creator_name).toBe('alice')
  })
  it('anonymous visitors cannot read private profile fields', async () => {
    const { error } = await anon().from('profiles').select('is_admin').eq('id', A.id)
    expect(error).not.toBeNull()
  })
  it('using a template creates an independent copy and never changes the original', async () => {
    const { data: copyId, error } = await B.client.rpc('use_community_template', { p_template: tplId })
    expect(error).toBeNull()
    await B.client.from('custom_templates').update({ name: 'Bob version' }).eq('id', copyId)
    const { data: copy } = await B.client.from('custom_templates').select('*').eq('id', copyId).single()
    expect(copy!.owner_id).toBe(B.id)
    expect(copy!.source_community_id).toBe(tplId)
    const { data: orig } = await anon().from('community_templates').select('name, use_count, creator_id').eq('id', tplId).single()
    expect(orig).toEqual({ name: 'Seoul Pastel', use_count: 1, creator_id: A.id })
  })
  it('other users cannot edit or delete the original', async () => {
    await B.client.from('community_templates').update({ name: 'stolen' }).eq('id', tplId)
    await B.client.from('community_templates').delete().eq('id', tplId)
    const { data } = await anon().from('community_templates').select('name').eq('id', tplId).single()
    expect(data?.name).toBe('Seoul Pastel')
  })
  it('creators cannot feature themselves or reset counters', async () => {
    await A.client.from('community_templates').update({ is_featured: true, use_count: 0, report_count: 0 }).eq('id', tplId)
    const { data } = await A.client.from('community_templates').select('is_featured, use_count').eq('id', tplId).single()
    expect(data).toEqual({ is_featured: false, use_count: 1 })
  })
  it('favourites update the counter', async () => {
    await B.client.from('template_favorites').insert({ user_id: B.id, template_id: tplId })
    expect((await anon().from('community_templates').select('favorite_count').eq('id', tplId).single()).data?.favorite_count).toBe(1)
  })
  it('reports are private, de-duplicated, and three reports hide a template', async () => {
    expect((await B.client.from('template_reports').insert({ template_id: tplId, reporter_id: B.id, reason: 'spam' })).error).toBeNull()
    expect((await B.client.from('template_reports').insert({ template_id: tplId, reporter_id: B.id, reason: 'spam' })).error).not.toBeNull()
    expect((await A.client.from('template_reports').select('*').eq('template_id', tplId)).data).toHaveLength(0)
    const D = await makeUser('dan')
    const E = await makeUser('eve')
    await C.client.from('template_reports').insert({ template_id: tplId, reporter_id: C.id, reason: 'offensive' })
    await D.client.from('template_reports').insert({ template_id: tplId, reporter_id: D.id, reason: 'other' })
    void E
    const { data } = await anon().from('community_templates').select('id').eq('id', tplId)
    expect(data).toHaveLength(0) // hidden pending review
    // creator cannot simply re-publish a hidden-by-reports template? (they may hide, but status 'removed' is admin-only)
    await A.client.from('community_templates').update({ status: 'removed' }).eq('id', tplId)
    const { data: own } = await A.client.from('community_templates').select('status').eq('id', tplId).single()
    expect(own?.status).toBe('hidden')
  })
  it('an admin can review reports and remove templates', async () => {
    await admin.from('profiles').update({ is_admin: true }).eq('id', C.id)
    const { data } = await C.client.from('template_reports').select('*').eq('template_id', tplId)
    expect(data!.length).toBe(3)
    await C.client.from('community_templates').update({ status: 'removed' }).eq('id', tplId)
    expect((await admin.from('community_templates').select('status').eq('id', tplId).single()).data?.status).toBe('removed')
    await A.client.from('community_templates').update({ status: 'published' }).eq('id', tplId)
    expect((await admin.from('community_templates').select('status').eq('id', tplId).single()).data?.status).toBe('removed')
  })
})

describe('account deletion', () => {
  it('deletes the user, their rows and their files', async () => {
    const Z = await makeUser('zed')
    const path = `${Z.id}/z.jpg`
    await Z.client.storage.from('photos').upload(path, jpegBlob(), { contentType: 'image/jpeg' })
    await Z.client.from('photo_projects').insert({ owner_id: Z.id, title: 'z', design: doc(path) })
    const res = await fetch(`${FN}/delete-account`, {
      method: 'POST', headers: { Authorization: `Bearer ${Z.token}`, apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    })
    expect(res.status).toBe(200)
    expect((await admin.from('profiles').select('id').eq('id', Z.id)).data).toHaveLength(0)
    expect((await admin.from('photo_projects').select('id').eq('owner_id', Z.id)).data).toHaveLength(0)
    expect((await admin.storage.from('photos').list(Z.id)).data ?? []).toHaveLength(0)
  })
  it('refuses unauthenticated deletion', async () => {
    const res = await fetch(`${FN}/delete-account`, { method: 'POST', headers: { apikey: ANON }, body: '{}' })
    expect(res.status).toBe(401)
  })
})
