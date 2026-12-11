/**
 * The Message Booth — security and behaviour tests against a real local Supabase stack:
 *   npx supabase start && npm run test:integration
 * Alice and Bob talk; Cara is an outsider who tries everything she shouldn't be able to do.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } })
const anon = () => createClient(URL, ANON, { auth: { persistSession: false } })

const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), (c) => c.charCodeAt(0))
const jpeg = () => new Blob([JPEG], { type: 'image/jpeg' })
const webm = () => new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])], { type: 'audio/webm' })

interface U { client: SupabaseClient; id: string; username: string }
async function makeUser(tag: string): Promise<U> {
  const email = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.snaproom.dev`
  const client = anon()
  const { data, error } = await client.auth.signUp({ email, password: 'correct-horse-battery', options: { data: { display_name: tag } } })
  if (error) throw error
  const { data: p } = await client.from('profiles').select('username').eq('id', data.user!.id).single()
  return { client, id: data.user!.id, username: p!.username }
}
const rid = () => crypto.randomUUID()
// New accounts only accept chats from friends, so most conversations start with a friendship.
async function befriend(a: U, b: U) {
  const { data: req, error } = await a.client.rpc('send_friend_request', { p_user: b.id })
  if (error) throw error
  const { error: e2 } = await b.client.rpc('respond_friend_request', { p_request: req, p_accept: true })
  if (e2) throw e2
}

async function upload(u: U, conv: string, blob: Blob = jpeg(), ext = 'jpg') {
  const path = `${conv}/${u.id}/${rid()}.${ext}`
  const { error } = await u.client.storage.from('message-media').upload(path, blob, { contentType: blob.type })
  if (error) throw error
  return path
}
async function sendPhoto(u: U, conv: string, opts: { reply_to?: string; caption?: string } = {}) {
  const path = await upload(u, conv)
  const { data, error } = await u.client.rpc('send_message', {
    p_conversation: conv, p_kind: 'photo', p_body: opts.caption ?? '', p_reply_to: opts.reply_to ?? null,
    p_attachments: [{ path, width: 1, height: 1 }],
  })
  if (error) throw error
  return { id: data as string, path }
}
const sendText = (u: U, conv: string, body: string) =>
  u.client.rpc('send_message', { p_conversation: conv, p_kind: 'text', p_body: body })
const canSign = async (u: U, path: string) => !(await u.client.storage.from('message-media').createSignedUrl(path, 60)).error
const myConversation = async (u: U, conv: string) =>
  ((await u.client.rpc('my_conversations')).data as { id: string; unread_count: number }[]).find((c) => c.id === conv)

let A: U, B: U, C: U
let dm: string

beforeAll(async () => {
  expect(ANON, 'SUPABASE_ANON_KEY env').not.toBe('')
  ;[A, B, C] = await Promise.all([makeUser('alice'), makeUser('bob'), makeUser('cara')])
  await befriend(A, B)
  await befriend(C, B)
  const { data: found } = await A.client.rpc('find_person', { p_username: '@' + B.username })
  expect(found).toHaveLength(1)
  const { data, error } = await A.client.rpc('start_direct', { p_user: found![0].id })
  expect(error).toBeNull()
  dm = data as string
})

afterAll(async () => {
  for (const u of [A, B, C]) await u?.client.removeAllChannels()
})

describe('finding people and starting chats', () => {
  it('finds people only by their exact username', async () => {
    expect((await A.client.rpc('find_person', { p_username: B.username.slice(0, 3) })).data).toEqual([])
    expect((await A.client.rpc('find_person', { p_username: B.username.toUpperCase() })).data).toHaveLength(1)
  })
  it('starting the same chat twice returns the same conversation, from either side', async () => {
    expect((await A.client.rpc('start_direct', { p_user: B.id })).data).toBe(dm)
    expect((await B.client.rpc('start_direct', { p_user: A.id })).data).toBe(dm)
  })
  it('new chats follow the other person’s search and messaging settings', async () => {
    const E = await makeUser('erin')
    // by default only friends can start a chat
    expect((await A.client.rpc('start_direct', { p_user: E.id })).error?.message).toMatch(/only accepts messages from friends/)
    await E.client.from('user_privacy_settings').update({ discoverability: 'nobody', messaging_permission: 'nobody' }).eq('user_id', E.id)
    expect((await A.client.rpc('find_person', { p_username: E.username })).data).toEqual([])
    expect((await A.client.rpc('start_direct', { p_user: E.id })).error?.message).toMatch(/isn’t accepting|isn't accepting/)
    await E.client.from('user_privacy_settings').update({ discoverability: 'username', messaging_permission: 'everyone' }).eq('user_id', E.id)
    expect((await A.client.rpc('find_person', { p_username: E.username })).data).toHaveLength(1)
    expect((await A.client.rpc('start_direct', { p_user: E.id })).error).toBeNull()
  })
  it('anonymous visitors get nothing', async () => {
    const v = anon()
    expect((await v.from('messages').select('id')).data ?? []).toEqual([])
    expect((await v.rpc('my_conversations')).error).not.toBeNull()
  })
})

describe('one-to-one messages', () => {
  let textId: string
  it('two accounts can talk, and unread counts and read receipts follow', async () => {
    const { data, error } = await sendText(A, dm, 'hello bob 👋')
    expect(error).toBeNull()
    textId = data as string
    const { data: rows } = await B.client.from('messages').select('body, sender_id').eq('id', textId)
    expect(rows).toEqual([{ body: 'hello bob 👋', sender_id: A.id }])
    expect((await myConversation(B, dm))?.unread_count).toBe(1)
    expect((await myConversation(A, dm))?.unread_count).toBe(0)

    const { data: m } = await B.client.from('messages').select('created_at').eq('id', textId).single()
    await B.client.rpc('mark_read', { p_conversation: dm, p_up_to: m!.created_at })
    expect((await myConversation(B, dm))?.unread_count).toBe(0)
    const { data: receipts } = await A.client.from('message_receipts').select('user_id, last_read_at').eq('conversation_id', dm)
    expect(receipts?.find((r) => r.user_id === B.id)).toBeTruthy()
  })

  it('an outsider cannot read, send, react, or see who is in the conversation', async () => {
    expect((await C.client.from('messages').select('id').eq('conversation_id', dm)).data).toEqual([])
    expect((await C.client.from('conversations').select('id').eq('id', dm)).data).toEqual([])
    expect((await C.client.from('conversation_members').select('user_id').eq('conversation_id', dm)).data).toEqual([])
    expect((await sendText(C, dm, 'let me in')).error).not.toBeNull()
    expect((await C.client.from('message_reactions').insert({ message_id: textId, reaction: 'heart' })).error).not.toBeNull()
    expect((await C.client.rpc('search_messages', { p_query: 'hello bob' })).data).toEqual([])
    expect((await C.client.rpc('mark_read', { p_conversation: dm })).error).toBeNull()
    expect((await A.client.from('message_receipts').select('user_id').eq('conversation_id', dm).eq('user_id', C.id)).data).toEqual([])
  })

  it('messages can only be written through the booth functions', async () => {
    expect((await A.client.from('messages').insert({ conversation_id: dm, sender_id: A.id, kind: 'text', body: 'direct' })).error).not.toBeNull()
    expect((await A.client.from('messages').update({ body: 'sneaky' }).eq('id', textId)).error).not.toBeNull()
    expect((await A.client.from('messages').insert({ conversation_id: dm, sender_id: B.id, kind: 'text', body: 'pretending to be Bob' })).error).not.toBeNull()
  })

  it('only the sender can edit, and edits are marked', async () => {
    expect((await B.client.rpc('edit_message', { p_message: textId, p_body: 'edited by bob' })).error).not.toBeNull()
    expect((await A.client.rpc('edit_message', { p_message: textId, p_body: 'hello again bob' })).error).toBeNull()
    const { data } = await B.client.from('messages').select('body, edited_at').eq('id', textId).single()
    expect(data?.body).toBe('hello again bob')
    expect(data?.edited_at).not.toBeNull()
  })

  it('reactions: original stickers and custom stamps, nothing else, and only from members', async () => {
    expect((await B.client.from('message_reactions').insert({ message_id: textId, reaction: 'heart' })).error).toBeNull()
    expect((await B.client.from('message_reactions').insert({ message_id: textId, reaction: 'stamp:SO COOL!' })).error).toBeNull()
    expect((await B.client.from('message_reactions').insert({ message_id: textId, reaction: '<script>' })).error).not.toBeNull()
    expect((await B.client.from('message_reactions').insert({ message_id: textId, reaction: 'stamp:lowercase' })).error).not.toBeNull()
    const { data } = await A.client.from('message_reactions').select('reaction, user_id').eq('message_id', textId)
    expect(data?.map((r) => r.reaction).sort()).toEqual(['heart', 'stamp:SO COOL!'])
    // Bob can't remove Alice's... and Alice can't remove Bob's
    await A.client.from('message_reactions').delete().eq('message_id', textId).eq('user_id', B.id)
    expect((await A.client.from('message_reactions').select('reaction').eq('message_id', textId)).data).toHaveLength(2)
  })

  it('replies must point at a message in the same conversation', async () => {
    const other = (await C.client.rpc('start_direct', { p_user: B.id })).data as string
    const foreign = (await sendText(C, other, 'secret between cara and bob')).data as string
    const { error } = await A.client.rpc('send_message', { p_conversation: dm, p_kind: 'text', p_body: 'quoting', p_reply_to: foreign })
    expect(error).not.toBeNull()
    expect((await A.client.from('messages').select('id').eq('id', foreign)).data).toEqual([])
  })

  it('a retried send with the same client id is stored once', async () => {
    const client_id = rid()
    const a = await A.client.rpc('send_message', { p_conversation: dm, p_kind: 'text', p_body: 'once', p_client_id: client_id })
    const b = await A.client.rpc('send_message', { p_conversation: dm, p_kind: 'text', p_body: 'once', p_client_id: client_id })
    expect(a.data).toBe(b.data)
  })
})

describe('photos, voice notes and private media', () => {
  let photo: { id: string; path: string }
  it('members can see shared photos; outsiders cannot, even with the exact path', async () => {
    photo = await sendPhoto(A, dm, { caption: 'sunset' })
    expect(await canSign(B, photo.path)).toBe(true)
    expect(await canSign(C, photo.path)).toBe(false)
    expect((await C.client.from('message_attachments').select('id').eq('message_id', photo.id)).data).toEqual([])
    const { data } = await B.client.from('message_attachments').select('kind, mime, size_bytes').eq('message_id', photo.id).single()
    expect(data).toMatchObject({ kind: 'image', mime: 'image/jpeg' })
  })

  it('uploads only go into your own folder of conversations you are in', async () => {
    const intoB = await A.client.storage.from('message-media').upload(`${dm}/${B.id}/forged.jpg`, jpeg(), { contentType: 'image/jpeg' })
    expect(intoB.error).not.toBeNull()
    const outsider = await C.client.storage.from('message-media').upload(`${dm}/${C.id}/x.jpg`, jpeg(), { contentType: 'image/jpeg' })
    expect(outsider.error).not.toBeNull()
    const notMedia = await A.client.storage.from('message-media').upload(`${dm}/${A.id}/x.html`, new Blob(['<h1>hi</h1>'], { type: 'text/html' }), { contentType: 'text/html' })
    expect(notMedia.error).not.toBeNull()
  })

  it('a message can only use files its sender actually uploaded', async () => {
    const missing = await A.client.rpc('send_message', { p_conversation: dm, p_kind: 'photo', p_attachments: [{ path: `${dm}/${A.id}/never-uploaded.jpg` }] })
    expect(missing.error).not.toBeNull()
    const bobs = await upload(B, dm)
    const stolen = await A.client.rpc('send_message', { p_conversation: dm, p_kind: 'photo', p_attachments: [{ path: bobs }] })
    expect(stolen.error).not.toBeNull()
    const textWithFile = await A.client.rpc('send_message', { p_conversation: dm, p_kind: 'text', p_body: 'hi', p_attachments: [{ path: await upload(A, dm) }] })
    expect(textWithFile.error).not.toBeNull()
  })

  it('voice notes and voice Polaroids', async () => {
    const audio = await upload(A, dm, webm(), 'webm')
    const voice = await A.client.rpc('send_message', { p_conversation: dm, p_kind: 'voice', p_attachments: [{ path: audio, duration_ms: 4200 }] })
    expect(voice.error).toBeNull()
    const card = await upload(A, dm)
    const audio2 = await upload(A, dm, webm(), 'webm')
    const pol = await A.client.rpc('send_message', {
      p_conversation: dm, p_kind: 'polaroid', p_body: 'us at the beach',
      p_meta: { border: 'classic', caption: 'us at the beach' }, p_attachments: [{ path: card, width: 1, height: 1 }, { path: audio2, duration_ms: 9000 }],
    })
    expect(pol.error).toBeNull()
    expect(await canSign(B, audio2)).toBe(true)
    const tooLong = await A.client.rpc('send_message', {
      p_conversation: dm, p_kind: 'polaroid', p_attachments: [{ path: await upload(A, dm) }, { path: await upload(A, dm, webm(), 'webm'), duration_ms: 90000 }],
    })
    expect(tooLong.error).not.toBeNull()
  })

  it('photo replies notify as photo replies', async () => {
    const { data: q } = await B.client.rpc('send_message', { p_conversation: dm, p_kind: 'text', p_body: 'what are you up to?' })
    await sendPhoto(A, dm, { reply_to: q as string, caption: 'this!' })
    const { data } = await B.client.from('notifications').select('kind').eq('conversation_id', dm).eq('kind', 'photo_reply')
    expect(data?.length).toBeGreaterThan(0)
  })

  it('deleting a message removes it for everyone and cuts off its files immediately', async () => {
    expect((await B.client.rpc('delete_message', { p_message: photo.id })).error).not.toBeNull()
    const { data: paths, error } = await A.client.rpc('delete_message', { p_message: photo.id })
    expect(error).toBeNull()
    expect(paths).toEqual([photo.path])
    expect(await canSign(B, photo.path)).toBe(false) // before the file itself is removed
    const { data } = await B.client.from('messages').select('body, deleted_at').eq('id', photo.id).single()
    expect(data?.body).toBe('')
    expect(data?.deleted_at).not.toBeNull()
    expect((await A.client.storage.from('message-media').remove([photo.path])).error).toBeNull()
  })
})

describe('letters', () => {
  let letter: string
  it('members read the letter; opening it is remembered; outsiders see nothing', async () => {
    const { data, error } = await A.client.rpc('send_letter', {
      p_conversation: dm, p_envelope: 'airmail', p_paper: 'lined', p_font: 'Caveat', p_ink: '#2b3a67',
      p_body: 'Dear Bob, remember the photo booth?', p_stickers: [{ id: 'heart', x: 0.8, y: 0.1, r: 8, s: 1 }],
      p_signature: { text: 'Alice', font: 'Homemade Apple' },
    })
    expect(error).toBeNull()
    letter = data as string
    const { data: l } = await B.client.from('digital_letters').select('body, envelope').eq('message_id', letter).single()
    expect(l).toEqual({ body: 'Dear Bob, remember the photo booth?', envelope: 'airmail' })
    expect((await C.client.from('digital_letters').select('body').eq('message_id', letter)).data).toEqual([])
    expect((await B.client.rpc('open_letter', { p_message: letter })).error).toBeNull()
    expect((await C.client.rpc('open_letter', { p_message: letter })).error).not.toBeNull()
    const { data: opens } = await A.client.from('letter_opens').select('user_id').eq('message_id', letter)
    expect(opens).toEqual([{ user_id: B.id }])
  })
  it('letters validate their stationery', async () => {
    const bad = await A.client.rpc('send_letter', { p_conversation: dm, p_envelope: 'evil', p_paper: 'lined', p_font: 'Caveat', p_ink: '#000000', p_body: 'x' })
    expect(bad.error).not.toBeNull()
  })
})

describe('time capsules', () => {
  let capsule: string
  let file: string
  it('stay sealed for everyone but the sender until the database clock reaches the unlock time', async () => {
    file = await upload(A, dm)
    const unlock = new Date(Date.now() + 24 * 3600 * 1000).toISOString()
    const { data, error } = await A.client.rpc('send_capsule', {
      p_conversation: dm, p_unlock_at: unlock, p_design: 'tin', p_body: 'Open me next year!', p_attachments: [{ path: file }],
    })
    expect(error).toBeNull()
    capsule = data as string

    // Bob sees that a capsule exists and when it opens — not what is inside
    const { data: m } = await B.client.from('messages').select('kind, body, meta').eq('id', capsule).single()
    expect(m?.kind).toBe('capsule')
    expect(m?.body).toBe('')
    expect(new Date((m?.meta as { unlock_at: string }).unlock_at).getTime()).toBe(new Date(unlock).getTime())
    expect((await B.client.from('time_capsules').select('body').eq('message_id', capsule)).data).toEqual([])
    expect((await B.client.from('message_attachments').select('path').eq('message_id', capsule)).data).toEqual([])
    expect(await canSign(B, file)).toBe(false)
    expect((await B.client.from('notifications').select('id').eq('message_id', capsule).eq('kind', 'capsule')).data).toEqual([])
    // the sender can always look inside
    expect((await A.client.from('time_capsules').select('body').eq('message_id', capsule).single()).data?.body).toBe('Open me next year!')
    expect(await canSign(A, file)).toBe(true)
  })

  it('unlock times in the past or far future are refused', async () => {
    const past = await A.client.rpc('send_capsule', { p_conversation: dm, p_unlock_at: new Date(Date.now() - 60_000).toISOString(), p_design: 'tin', p_body: 'x' })
    expect(past.error).not.toBeNull()
    const far = await A.client.rpc('send_capsule', { p_conversation: dm, p_unlock_at: new Date(Date.now() + 11 * 365 * 86400_000).toISOString(), p_design: 'tin', p_body: 'x' })
    expect(far.error).not.toBeNull()
  })

  it('opens by itself once the unlock time has passed', async () => {
    // simulate the passage of time on the server (only the service role can do this)
    const past = new Date(Date.now() - 1000).toISOString()
    expect((await admin.from('time_capsules').update({ unlock_at: past }).eq('message_id', capsule)).error).toBeNull()
    await admin.from('notifications').update({ visible_at: past }).eq('message_id', capsule)
    expect((await B.client.from('time_capsules').select('body').eq('message_id', capsule).single()).data?.body).toBe('Open me next year!')
    expect(await canSign(B, file)).toBe(true)
    expect((await B.client.from('notifications').select('kind').eq('message_id', capsule).eq('kind', 'capsule')).data).toEqual([{ kind: 'capsule' }])
  })
})

describe('groups', () => {
  let g: string
  let before: string
  it('invitees see the invitation, not the conversation, until they accept', async () => {
    const { data, error } = await A.client.rpc('create_group', { p_title: 'Road trip 🚐', p_members: [B.id] })
    expect(error).toBeNull()
    g = data as string
    before = (await sendText(A, g, 'planning before bob joins')).data as string
    const inv = (await B.client.rpc('my_conversations')).data as { id: string; my_status: string; title: string }[]
    expect(inv.find((c) => c.id === g)).toMatchObject({ my_status: 'invited', title: 'Road trip 🚐' })
    expect((await B.client.from('messages').select('id').eq('conversation_id', g)).data).toEqual([])
    expect((await B.client.from('notifications').select('kind').eq('conversation_id', g)).data).toEqual([{ kind: 'group_invite' }])
    expect((await B.client.rpc('respond_to_invite', { p_conversation: g, p_accept: true })).error).toBeNull()
    expect((await sendText(B, g, 'hi all')).error).toBeNull()
    // history from before Bob joined stays private
    expect((await B.client.from('messages').select('id').eq('id', before)).data).toEqual([])
    expect((await A.client.from('messages').select('id').eq('conversation_id', g)).data!.length).toBeGreaterThanOrEqual(3)
  })

  it('outsiders need the invite link; reset links stop working', async () => {
    expect((await C.client.from('conversations').select('id').eq('id', g)).data).toEqual([])
    const { data: conv } = await A.client.from('conversations').select('invite_code').eq('id', g).single()
    expect((await C.client.rpc('preview_group_invite', { p_code: conv!.invite_code })).data?.[0]?.title).toBe('Road trip 🚐')
    expect((await B.client.rpc('reset_group_invite', { p_conversation: g })).error).not.toBeNull() // members can't
    const { data: fresh } = await A.client.rpc('reset_group_invite', { p_conversation: g })
    expect((await C.client.rpc('join_group', { p_code: conv!.invite_code })).error).not.toBeNull()
    expect((await C.client.rpc('join_group', { p_code: fresh })).data).toBe(g)
    expect((await sendText(C, g, 'thanks for having me')).error).toBeNull()
  })

  it('only admins remove people, and the removed person loses access', async () => {
    expect((await B.client.rpc('remove_member', { p_conversation: g, p_user: C.id })).error).not.toBeNull()
    expect((await B.client.rpc('update_group', { p_conversation: g, p_title: 'Hijacked' })).error).not.toBeNull()
    expect((await A.client.rpc('set_member_role', { p_conversation: g, p_user: B.id, p_role: 'admin' })).error).toBeNull()
    expect((await B.client.rpc('remove_member', { p_conversation: g, p_user: A.id })).error).not.toBeNull() // not the owner
    expect((await B.client.rpc('remove_member', { p_conversation: g, p_user: C.id })).error).toBeNull()
    expect((await C.client.from('messages').select('id').eq('conversation_id', g)).data).toEqual([])
    expect((await sendText(C, g, 'still here?')).error).not.toBeNull()
  })

  it('group pictures are private to members', async () => {
    const pic = await upload(A, g)
    expect((await A.client.rpc('update_group', { p_conversation: g, p_avatar_path: pic })).error).toBeNull()
    expect(await canSign(B, pic)).toBe(true)
    expect(await canSign(C, pic)).toBe(false)
  })

  it('group strips: anyone fills an empty frame, once', async () => {
    const { data: strip } = await A.client.rpc('send_message', { p_conversation: g, p_kind: 'strip', p_meta: { slots: 3, theme: 'classic' } })
    expect((await B.client.rpc('add_strip_photo', { p_message: strip, p_slot: 1, p_attachment: { path: await upload(B, g) } })).error).toBeNull()
    expect((await A.client.rpc('add_strip_photo', { p_message: strip, p_slot: 1, p_attachment: { path: await upload(A, g) } })).error).not.toBeNull()
    expect((await A.client.rpc('add_strip_photo', { p_message: strip, p_slot: 5, p_attachment: { path: await upload(A, g) } })).error).not.toBeNull()
    const { data } = await A.client.from('message_attachments').select('slot, uploader_id').eq('message_id', strip)
    expect(data).toEqual([{ slot: 1, uploader_id: B.id }])
  })

  it('when the owner leaves, the group passes to an admin', async () => {
    expect((await A.client.rpc('leave_conversation', { p_conversation: g })).error).toBeNull()
    const { data } = await B.client.from('conversation_members').select('user_id, role').eq('conversation_id', g)
    expect(data).toEqual([{ user_id: B.id, role: 'owner' }])
  })
})

describe('memory wall', () => {
  let item: string
  let manual: string
  it('photos shared in the chat land on the wall; only members can see it', async () => {
    const p = await sendPhoto(B, dm, { caption: 'picnic day' })
    const { data } = await A.client.from('memory_wall_items').select('id, caption, source').eq('message_id', p.id)
    expect(data).toEqual([{ id: expect.any(String), caption: 'picnic day', source: 'message' }])
    item = data![0].id
    expect((await C.client.from('memory_wall_items').select('id').eq('conversation_id', dm)).data).toEqual([])
  })
  it('members caption, pin and file memories into shared albums', async () => {
    const { data: album, error } = await A.client.from('memory_albums').insert({ conversation_id: dm, name: 'Summer' }).select().single()
    expect(error).toBeNull()
    expect((await A.client.from('memory_wall_items').update({ caption: 'best picnic', pinned: true, album_id: album!.id }).eq('id', item)).error).toBeNull()
    const { data } = await B.client.from('memory_wall_items').select('caption, pinned, album_id').eq('id', item).single()
    expect(data).toEqual({ caption: 'best picnic', pinned: true, album_id: album!.id })
    // structural columns can't be changed
    expect((await A.client.from('memory_wall_items').update({ path: 'x/y/z.jpg' }).eq('id', item)).error).not.toBeNull()
    expect((await C.client.from('memory_albums').insert({ conversation_id: dm, name: 'Intruder' })).error).not.toBeNull()
  })
  it('photos can be added by hand, and only the adder or an admin removes them', async () => {
    const path = await upload(A, dm)
    const { data, error } = await A.client.from('memory_wall_items').insert({ conversation_id: dm, path, caption: 'found this old one', memory_date: '2019-07-04' }).select().single()
    expect(error).toBeNull()
    manual = data!.id
    expect(await canSign(B, path)).toBe(true)
    const forged = await A.client.from('memory_wall_items').insert({ conversation_id: dm, path: `${dm}/${B.id}/not-mine.jpg` })
    expect(forged.error).not.toBeNull()
    await B.client.from('memory_wall_items').delete().eq('id', manual)
    expect((await A.client.from('memory_wall_items').select('id').eq('id', manual)).data).toHaveLength(1)
    const { data: notes } = await B.client.from('notifications').select('kind').eq('conversation_id', dm).eq('kind', 'memory')
    expect(notes?.length).toBeGreaterThan(0)
  })
  it('favourites are personal', async () => {
    const { data: msgs } = await A.client.from('messages').select('id').eq('conversation_id', dm).eq('kind', 'text').limit(1)
    expect((await A.client.from('saved_messages').insert({ message_id: msgs![0].id })).error).toBeNull()
    expect((await B.client.from('saved_messages').select('message_id')).data).toEqual([])
    expect((await C.client.from('saved_messages').insert({ message_id: msgs![0].id })).error).not.toBeNull()
  })
})

describe('daily question and photo streaks (both optional)', () => {
  it('answers need the feature switched on, and can be skipped', async () => {
    expect((await A.client.rpc('answer_daily', { p_conversation: dm, p_body: 'sunshine' })).error).not.toBeNull()
    expect((await A.client.rpc('set_daily_question', { p_conversation: dm, p_on: true })).error).toBeNull()
    const { data: q } = await A.client.rpc('daily_question_today')
    expect(q?.[0]?.prompt).toBeTruthy()
    expect((await A.client.rpc('answer_daily', { p_conversation: dm, p_body: 'sunshine' })).error).toBeNull()
    expect((await B.client.rpc('answer_daily', { p_conversation: dm, p_skip: true })).error).toBeNull()
    const { data } = await B.client.from('daily_answers').select('user_id, body, skipped').eq('conversation_id', dm)
    expect(data?.length).toBe(2)
    expect((await C.client.from('daily_answers').select('id').eq('conversation_id', dm)).data).toEqual([])
  })
  it('a streak day counts once both people shared a photo', async () => {
    expect((await A.client.rpc('set_streaks', { p_conversation: dm, p_on: true })).error).toBeNull()
    await sendPhoto(A, dm)
    expect((await B.client.from('photo_streaks').select('current_count').eq('conversation_id', dm).single()).data?.current_count).toBe(0)
    await sendPhoto(B, dm)
    expect((await B.client.from('photo_streaks').select('current_count').eq('conversation_id', dm).single()).data?.current_count).toBe(1)
    expect((await B.client.rpc('set_streaks', { p_conversation: dm, p_on: false })).error).toBeNull()
    expect((await A.client.from('photo_streaks').select('enabled, current_count').eq('conversation_id', dm).single()).data).toEqual({ enabled: false, current_count: 0 })
  })
})

describe('presence, notifications and preferences', () => {
  it('online status is shared only with people you talk to, and can be hidden', async () => {
    await A.client.rpc('heartbeat')
    expect((await B.client.from('user_presence').select('user_id').eq('user_id', A.id)).data).toHaveLength(1)
    const stranger = await makeUser('dana')
    expect((await stranger.client.from('user_presence').select('user_id').eq('user_id', A.id)).data).toEqual([])
    await A.client.rpc('set_presence_sharing', { p_on: false })
    expect((await B.client.from('user_presence').select('user_id').eq('user_id', A.id)).data).toEqual([])
    await A.client.rpc('set_presence_sharing', { p_on: true })
  })
  it('chatter collapses into one notification per conversation; others cannot read yours', async () => {
    await B.client.rpc('mark_read', { p_conversation: dm })
    for (const t of ['one', 'two', 'three']) await sendText(A, dm, t)
    const { data } = await B.client.from('notifications').select('count, read_at').eq('conversation_id', dm).eq('kind', 'message').is('read_at', null)
    expect(data).toEqual([{ count: 3, read_at: null }])
    expect((await C.client.from('notifications').select('id').eq('user_id', B.id)).data).toEqual([])
    expect((await A.client.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', B.id).select()).data).toEqual([])
  })
  it('muted conversations and switched-off kinds stay quiet', async () => {
    await B.client.rpc('mark_read', { p_conversation: dm })
    await B.client.from('conversation_members').update({ muted: true }).eq('conversation_id', dm).eq('user_id', B.id)
    await sendText(A, dm, 'shh')
    expect((await B.client.from('notifications').select('id').eq('conversation_id', dm).eq('kind', 'message').is('read_at', null)).data).toEqual([])
    await B.client.from('conversation_members').update({ muted: false }).eq('conversation_id', dm).eq('user_id', B.id)
    await B.client.from('notification_prefs').upsert({ user_id: B.id, letters: false })
    await A.client.rpc('send_letter', { p_conversation: dm, p_envelope: 'kraft', p_paper: 'cream', p_font: 'Caveat', p_ink: '#000000', p_body: 'quiet letter' })
    expect((await B.client.from('notifications').select('id').eq('conversation_id', dm).eq('kind', 'letter')).data).toHaveLength(1) // only the earlier one
    // a member can only change their own "muted" flag
    expect((await B.client.from('conversation_members').update({ role: 'owner' }).eq('conversation_id', dm).eq('user_id', B.id)).error).not.toBeNull()
  })
  it('read notifications are kept for 30 days, unread ones until they are read', async () => {
    const old = new Date(Date.now() - 31 * 86400_000).toISOString()
    const { data: seeded, error } = await admin.from('notifications').insert([
      { user_id: B.id, kind: 'letter', conversation_id: dm, actor_id: A.id, preview: 'old and read', read_at: old, visible_at: old, created_at: old },
      { user_id: B.id, kind: 'letter', conversation_id: dm, actor_id: A.id, preview: 'old, never read', visible_at: old, created_at: old },
    ]).select('id, preview')
    expect(error).toBeNull()
    await sendText(A, dm, 'a fresh message')
    const { data } = await admin.from('notifications').select('preview').in('id', seeded!.map((n) => n.id))
    expect(data).toEqual([{ preview: 'old, never read' }])
  })
  it('internal helpers cannot be called from the API', async () => {
    const spam = await A.client.rpc('push_notification', { p_user: B.id, p_kind: 'message', p_conversation: dm, p_message: null, p_actor: A.id, p_preview: 'spam' })
    expect(spam.error).not.toBeNull()
    expect((await A.client.rpc('user_message_media', { p_user: B.id })).error).not.toBeNull()
  })
})

describe('account deletion', () => {
  it('removes every photo and voice note the person uploaded, and their messages', async () => {
    const FN = process.env.SNAPROOM_FUNCTIONS_URL ?? `${URL}/functions/v1`
    const D = await makeUser('dora')
    await befriend(D, A)
    const conv = (await D.client.rpc('start_direct', { p_user: A.id })).data as string
    const p = await sendPhoto(D, conv, { caption: 'bye' })
    expect(await canSign(A, p.path)).toBe(true)
    const { data: s } = await D.client.auth.getSession()
    const res = await fetch(`${FN}/delete-account`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${s.session!.access_token}` },
      body: JSON.stringify({ confirm: true }),
    })
    expect(res.status).toBe(200)
    const { data: left } = await admin.storage.from('message-media').list(`${conv}/${D.id}`)
    expect(left ?? []).toEqual([])
    expect((await A.client.from('messages').select('id').eq('id', p.id)).data).toEqual([])
  })
})

describe('history and realtime', () => {
  it('clearing your history hides older messages for you only', async () => {
    await sendText(A, dm, 'before clearing')
    await B.client.rpc('clear_history', { p_conversation: dm })
    expect((await B.client.from('messages').select('id').eq('conversation_id', dm).eq('body', 'before clearing')).data).toEqual([])
    expect((await A.client.from('messages').select('id').eq('conversation_id', dm).eq('body', 'before clearing')).data).toHaveLength(1)
    await sendText(A, dm, 'after clearing')
    expect((await B.client.from('messages').select('id').eq('conversation_id', dm).eq('body', 'after clearing')).data).toHaveLength(1)
  })

  it('members receive new messages over their private channel; outsiders cannot join it', async () => {
    const got: string[] = []
    const ch = B.client.channel(`conv:${dm}`, { config: { private: true } })
    const joined = new Promise<string>((res) => ch.on('broadcast', { event: 'message' }, (m) => got.push(m.payload.message_id))
      .subscribe((s) => { if (s !== 'CLOSED') res(s) }))
    expect(await joined).toBe('SUBSCRIBED')
    // the local realtime server starts relaying database broadcasts when the first private
    // channel joins, so keep sending (as a chat would) until one arrives
    let delivered = false
    for (let i = 0; i < 6 && !delivered; i++) {
      const { data: id } = await sendText(A, dm, `live ${i}`)
      for (let t = 0; t < 20 && !delivered; t++) {
        delivered = got.includes(id as string)
        if (!delivered) await new Promise((r) => setTimeout(r, 100))
      }
    }
    expect(delivered).toBe(true)

    const spy = C.client.channel(`conv:${dm}`, { config: { private: true } })
    const status = await new Promise<string>((res) => spy.subscribe((s) => { if (s !== 'CLOSED') res(s) }))
    expect(status).not.toBe('SUBSCRIBED')
    const inbox = C.client.channel(`user:${B.id}`, { config: { private: true } })
    const status2 = await new Promise<string>((res) => inbox.subscribe((s) => { if (s !== 'CLOSED') res(s) }))
    expect(status2).not.toBe('SUBSCRIBED')
  })
})
