/**
 * SNAPROOM Friends — security and behaviour tests against a real local Supabase stack:
 *   npx supabase start && npm run test:integration
 * Ana and Ben become friends; Cara is a stranger who tries everything she shouldn't be able to do.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } })
const anon = () => createClient(URL, ANON, { auth: { persistSession: false } })
const PASSWORD = 'correct-horse-battery'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
interface U { client: SupabaseClient; id: string; username: string; snapId: string; name: string; email: string }

const suffix = () => Math.random().toString(36).slice(2, 7)
async function makeUser(tag: string): Promise<U> {
  const name = `${tag}${suffix()}`
  const email = `${tag}-${Date.now()}-${suffix()}@test.snaproom.dev`
  const client = anon()
  const { data, error } = await client.auth.signUp({ email, password: PASSWORD, options: { data: { display_name: name } } })
  if (error) throw error
  const { data: p } = await client.from('profiles').select('username, snap_id').eq('id', data.user!.id).single()
  return { client, id: data.user!.id, username: p!.username, snapId: p!.snap_id, name, email }
}

async function call(u: U | SupabaseClient, fn: string, args: Row = {}) {
  const client = 'client' in u ? u.client : u
  return client.rpc(fn, args) as unknown as Promise<{ data: Row[] & Row & string & number; error: { message: string } | null }>
}
async function rows(u: U, fn: string, args: Row = {}): Promise<Row[]> {
  const { data, error } = await call(u, fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data as Row[]
}
const state = async (u: U, other: U) => (await call(u, 'friend_state', { p_user: other.id })).data as unknown as string
async function befriend(a: U, b: U) {
  const { data: req, error } = await call(a, 'send_friend_request', { p_user: b.id })
  if (error) throw new Error(error.message)
  const r = await call(b, 'respond_friend_request', { p_request: req, p_accept: true })
  if (r.error) throw new Error(r.error.message)
  return req as unknown as string
}
const privacy = (u: U, patch: Row) => u.client.from('user_privacy_settings').update(patch).eq('user_id', u.id)
const notificationsOf = async (u: U, kind: string) =>
  ((await u.client.from('notifications').select('kind, actor_id, entity_id, read_at').eq('kind', kind)).data ?? []) as Row[]
const doc = () => ({
  version: 1, width: 600, height: 900, background: { color: '#fff', pattern: 'none', patternColor: '#000' }, meta: {}, elements: [],
})
const png = () => new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], { type: 'image/png' })

let A: U, B: U, C: U

beforeAll(async () => {
  expect(ANON, 'SUPABASE_ANON_KEY env').not.toBe('')
  ;[A, B, C] = await Promise.all([makeUser('ana'), makeUser('ben'), makeUser('cara')])
})
afterAll(async () => {
  for (const u of [A, B, C]) await u?.client.removeAllChannels()
})

describe('finding people (test 1)', () => {
  it('finds someone by exact username or SNAPROOM ID, and never shows account details', async () => {
    const found = await rows(A, 'search_people', { p_query: '@' + B.username })
    expect(found).toHaveLength(1)
    expect(Object.keys(found[0]).sort()).toEqual(['avatar_path', 'bio', 'display_name', 'id', 'mutual_count', 'snap_id', 'state', 'username'])
    expect(found[0]).toMatchObject({ id: B.id, state: 'none', mutual_count: 0, snap_id: B.snapId })
    expect(JSON.stringify(found)).not.toContain('@test.snaproom.dev')
    const byId = await rows(A, 'search_people', { p_query: `#${B.snapId.slice(0, 4)}-${B.snapId.slice(4).toLowerCase()}` })
    expect(byId.map((r) => r.id)).toEqual([B.id])
    expect(B.snapId).toMatch(/^[A-HJ-NP-Z2-9]{8}$/)
  })

  it('names and partial usernames only find people who chose to appear in search', async () => {
    const part = B.name.slice(0, 6)
    expect((await rows(A, 'search_people', { p_query: part })).map((r) => r.id)).not.toContain(B.id)
    await privacy(B, { discoverability: 'everyone' })
    expect((await rows(A, 'search_people', { p_query: part })).map((r) => r.id)).toContain(B.id)
    expect((await rows(A, 'search_people', { p_query: B.username.slice(0, 5) })).map((r) => r.id)).toContain(B.id)
    await privacy(B, { discoverability: 'nobody' })
    expect(await rows(A, 'search_people', { p_query: B.username })).toEqual([])
    expect(await rows(A, 'search_people', { p_query: B.snapId })).toEqual([])
    expect(await rows(A, 'get_profile', { p_handle: B.username })).toEqual([])
    await privacy(B, { discoverability: 'username' })
  })

  it('profiles are not a browsable directory', async () => {
    // Cara can open Ben's page by his exact username, but can't list profiles she has no link to
    expect((await rows(C, 'get_profile', { p_handle: B.username }))[0]).toMatchObject({ id: B.id, state: 'none' })
    expect((await C.client.from('profiles').select('id').eq('id', B.id)).data).toEqual([])
    expect((await C.client.from('profiles').select('id').neq('id', C.id).limit(50)).data!.map((p) => p.id)).not.toContain(B.id)
    // short queries return nothing; wildcards are literal
    expect(await rows(C, 'search_people', { p_query: 'a' })).toEqual([])
    expect(await rows(C, 'search_people', { p_query: '%%%' })).toEqual([])
  })

  it('anonymous visitors cannot search or open profiles', async () => {
    const v = anon()
    expect((await call(v, 'search_people', { p_query: B.username })).error).not.toBeNull()
    expect((await call(v, 'get_profile', { p_handle: B.username })).error).not.toBeNull()
    expect((await v.from('friendships').select('id')).data ?? []).toEqual([])
    expect((await v.from('user_privacy_settings').select('user_id')).data ?? []).toEqual([])
  })
})

describe('friend requests (tests 2–5, 10)', () => {
  let req: string
  it('Ana sends Ben a request; both see the right state; Ben is notified', async () => {
    const { data, error } = await call(A, 'send_friend_request', { p_user: B.id })
    expect(error).toBeNull()
    req = data as unknown as string
    expect(await state(A, B)).toBe('request_sent')
    expect(await state(B, A)).toBe('request_received')
    const received = await rows(B, 'friend_requests')
    expect(received).toHaveLength(1)
    expect(received[0]).toMatchObject({ id: req, direction: 'received', user_id: A.id, username: A.username })
    expect((await rows(A, 'friend_requests'))[0]).toMatchObject({ id: req, direction: 'sent', user_id: B.id })
    expect(await notificationsOf(B, 'friend_request')).toEqual([{ kind: 'friend_request', actor_id: A.id, entity_id: req, read_at: null }])
    const { data: view } = await B.client.from('user_notifications').select('type, related_user_id, related_entity_id, is_read')
    expect(view).toContainEqual({ type: 'friend_request', related_user_id: A.id, related_entity_id: req, is_read: false })
  })

  it('duplicate, reverse and self requests are refused', async () => {
    expect((await call(A, 'send_friend_request', { p_user: B.id })).error?.message).toMatch(/already sent/)
    expect((await call(B, 'send_friend_request', { p_user: A.id })).error?.message).toMatch(/already sent you a friend request/)
    expect((await call(A, 'send_friend_request', { p_user: A.id })).error?.message).toMatch(/yourself/)
    expect((await A.client.from('friendships').select('id')).data).toHaveLength(1)
  })

  it('simultaneous requests between the same two people create one request', async () => {
    const [P, Q] = await Promise.all([makeUser('pia'), makeUser('quin')])
    const results = await Promise.all([call(P, 'send_friend_request', { p_user: Q.id }), call(Q, 'send_friend_request', { p_user: P.id })])
    expect(results.filter((r) => !r.error)).toHaveLength(1)
    expect((await P.client.from('friendships').select('id')).data).toHaveLength(1)
  })

  it('only the receiver can answer, only once, and nobody can write friendships directly', async () => {
    expect((await call(A, 'respond_friend_request', { p_request: req, p_accept: true })).error).not.toBeNull()
    expect((await call(C, 'respond_friend_request', { p_request: req, p_accept: true })).error).not.toBeNull()
    expect((await C.client.from('friendships').select('id').eq('id', req)).data).toEqual([])
    await B.client.from('friendships').update({ status: 'accepted' }).eq('id', req)
    await A.client.from('friendships').update({ status: 'accepted' }).eq('id', req)
    expect(await state(A, B)).toBe('request_sent')
    expect((await C.client.from('friendships').insert({ requester_id: C.id, receiver_id: A.id, status: 'accepted' })).error).not.toBeNull()
    expect((await B.client.from('friendships').delete().eq('id', req).select()).data ?? []).toEqual([])

    expect((await call(B, 'respond_friend_request', { p_request: req, p_accept: true })).error).toBeNull()
    expect((await call(B, 'respond_friend_request', { p_request: req, p_accept: false })).error?.message).toMatch(/already answered/)
    expect((await call(A, 'cancel_friend_request', { p_request: req })).error).not.toBeNull()
    expect(await state(A, B)).toBe('friends')
    expect(await state(B, A)).toBe('friends')
    expect((await rows(A, 'my_friends')).map((f) => f.id)).toEqual([B.id])
    expect((await rows(B, 'my_friends')).map((f) => f.id)).toEqual([A.id])
    expect(await rows(B, 'friend_requests')).toEqual([])
    // Ana hears that Ben accepted; Ben's request notification is marked read
    expect(await notificationsOf(A, 'friend_accepted')).toMatchObject([{ actor_id: B.id, entity_id: req }])
    expect((await notificationsOf(B, 'friend_request'))[0].read_at).not.toBeNull()
    expect((await call(A, 'send_friend_request', { p_user: B.id })).error?.message).toMatch(/already friends/)
  })

  it('profiles show the relationship and mutual friends', async () => {
    await befriend(C, B)
    const p = (await rows(C, 'get_profile', { p_handle: A.username }))[0]
    expect(p).toMatchObject({ id: A.id, state: 'none', mutual_count: 1, can_message: false, direct_id: null })
    expect(Object.keys(p)).not.toContain('email')
    const fromB = (await rows(B, 'get_profile', { p_handle: A.snapId }))[0]
    expect(fromB).toMatchObject({ state: 'friends', mutual_count: 0, can_message: true })
    expect(fromB.friends_since).not.toBeNull()
  })

  it('a declined request is quiet and can’t be re-sent straight away', async () => {
    const [D, E] = await Promise.all([makeUser('dev'), makeUser('eli')])
    const r = (await call(D, 'send_friend_request', { p_user: E.id })).data as unknown as string
    expect((await call(E, 'respond_friend_request', { p_request: r, p_accept: false })).error).toBeNull()
    expect(await state(D, E)).toBe('none')
    expect(await notificationsOf(D, 'friend_accepted')).toEqual([])
    expect(await rows(D, 'friend_requests')).toEqual([])
    expect((await call(D, 'send_friend_request', { p_user: E.id })).error?.message).toMatch(/another request after/)
    // the person who declined can change their mind
    const back = (await call(E, 'send_friend_request', { p_user: D.id })).data as unknown as string
    expect((await call(D, 'respond_friend_request', { p_request: back, p_accept: true })).error).toBeNull()
    expect(await state(D, E)).toBe('friends')
  })

  it('a sender can cancel a pending request and its notification disappears', async () => {
    const [F, G] = await Promise.all([makeUser('fay'), makeUser('gus')])
    const r = (await call(F, 'send_friend_request', { p_user: G.id })).data as unknown as string
    expect(await notificationsOf(G, 'friend_request')).toHaveLength(1)
    expect((await call(G, 'cancel_friend_request', { p_request: r })).error).not.toBeNull()
    expect((await call(F, 'cancel_friend_request', { p_request: r })).error).toBeNull()
    expect(await notificationsOf(G, 'friend_request')).toEqual([])
    expect(await state(G, F)).toBe('none')
    expect((await call(G, 'respond_friend_request', { p_request: r, p_accept: true })).error).not.toBeNull()
    // sending and cancelling can't be used to flood someone
    for (let i = 0; i < 2; i++) {
      const again = (await call(F, 'send_friend_request', { p_user: G.id })).data as unknown as string
      await call(F, 'cancel_friend_request', { p_request: again })
    }
    expect((await call(F, 'send_friend_request', { p_user: G.id })).error?.message).toMatch(/several requests today/)
  })

  it('removing a friend ends the friendship quietly, for both people', async () => {
    const [H, I] = await Promise.all([makeUser('hal'), makeUser('ivy')])
    await befriend(H, I)
    expect((await call(C, 'remove_friend', { p_user: H.id })).error).not.toBeNull()
    expect((await call(I, 'remove_friend', { p_user: H.id })).error).toBeNull()
    expect(await state(H, I)).toBe('none')
    expect(await rows(H, 'my_friends')).toEqual([])
    expect((await H.client.from('notifications').select('kind')).data!.map((n) => n.kind)).not.toContain('friend_removed')
    expect((await call(H, 'send_friend_request', { p_user: I.id })).error).toBeNull()
  })
})

describe('messaging between friends (test 6)', () => {
  it('friends can start a chat; strangers need the person’s permission', async () => {
    expect((await call(C, 'start_direct', { p_user: A.id })).error?.message).toMatch(/only accepts messages from friends/)
    const { data: conv, error } = await call(A, 'start_direct', { p_user: B.id })
    expect(error).toBeNull()
    expect((await rows(A, 'get_profile', { p_handle: B.username }))[0].direct_id).toBe(conv)
    expect((await rows(A, 'my_friends')).find((f) => f.id === B.id)?.direct_id).toBe(conv)
    // Ana closes her messages to everyone: existing chats carry on, new ones are refused
    await privacy(A, { messaging_permission: 'nobody' })
    expect((await call(B, 'start_direct', { p_user: A.id })).data).toBe(conv)
    expect((await B.client.rpc('send_message', { p_conversation: conv, p_kind: 'text', p_body: 'still here' })).error).toBeNull()
    expect((await call(C, 'start_direct', { p_user: A.id })).error?.message).toMatch(/isn.t accepting new conversations/)
    await privacy(A, { messaging_permission: 'everyone' })
    expect((await call(C, 'start_direct', { p_user: A.id })).error).toBeNull()
    await privacy(A, { messaging_permission: 'friends' })
    expect((await call(C, 'create_group', { p_title: 'Cara’s club', p_members: [A.id] })).error).not.toBeNull()
  })
})

describe('invitation links (tests 7–9)', () => {
  let token: string
  let inviteId: string
  it('logged-out visitors see who invited them, and the link never makes a friendship by itself', async () => {
    const made = (await rows(A, 'create_friend_invite', { p_days: 30 }))[0]
    token = made.token
    inviteId = made.id
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/)
    const v = anon()
    const preview = (await rows({ client: v } as U, 'preview_friend_invite', { p_token: token }))[0]
    expect(preview).toMatchObject({ status: 'ok', username: A.username, relationship: 'anonymous', friendship_id: null })
    expect(JSON.stringify(preview)).not.toContain('@test.snaproom.dev')
    expect((await call(v, 'request_friend_via_invite', { p_token: token })).error).not.toBeNull()
    // only a hash of the token is stored, and clients can't read even that
    const { data: stored } = await admin.from('friend_invites').select('token_hash').eq('id', inviteId).single()
    expect(stored!.token_hash).toBe(createHash('sha256').update(token).digest('hex'))
    expect((await A.client.from('friend_invites').select('token_hash')).error).not.toBeNull()
    expect((await A.client.from('friend_invites').select('id, expires_at, use_count')).data).toHaveLength(1)
    expect((await C.client.from('friend_invites').select('id')).data).toEqual([])
  })

  it('after signing up, the visitor sends a request through the link and Ana is notified', async () => {
    const N = await makeUser('nova')
    expect((await rows(N, 'preview_friend_invite', { p_token: token }))[0]).toMatchObject({ status: 'ok', relationship: 'none' })
    const { data: fid, error } = await call(N, 'request_friend_via_invite', { p_token: token })
    expect(error).toBeNull()
    expect(await state(N, A)).toBe('request_sent')
    expect(await notificationsOf(A, 'invite_join')).toMatchObject([{ actor_id: N.id, entity_id: fid }])
    expect((await rows(A, 'friend_requests')).find((r) => r.id === fid)).toMatchObject({ via_invite: true, direction: 'received' })
    expect((await call(A, 'respond_friend_request', { p_request: fid, p_accept: true })).error).toBeNull()
    expect((await rows(N, 'preview_friend_invite', { p_token: token }))[0]).toMatchObject({ relationship: 'friends', friendship_id: fid })
    expect((await call(N, 'request_friend_via_invite', { p_token: token })).error?.message).toMatch(/already friends/)
    expect((await A.client.from('friend_invites').select('use_count').eq('id', inviteId).single()).data).toEqual({ use_count: 1 })
    expect((await call(A, 'request_friend_via_invite', { p_token: token })).error?.message).toMatch(/your own/)
  })

  it('reaches people who are hidden from search', async () => {
    await privacy(A, { discoverability: 'nobody' })
    const M = await makeUser('milo')
    expect(await rows(M, 'search_people', { p_query: A.username })).toEqual([])
    expect((await call(M, 'send_friend_request', { p_user: A.id })).error).not.toBeNull()
    expect((await call(M, 'request_friend_via_invite', { p_token: token })).error).toBeNull()
    await privacy(A, { discoverability: 'username' })
  })

  it('revoked and expired links stop working and reveal nothing about their owner', async () => {
    expect((await call(C, 'revoke_friend_invite', { p_invite: inviteId })).error).not.toBeNull()
    expect((await call(A, 'revoke_friend_invite', { p_invite: inviteId })).error).toBeNull()
    const v = anon()
    expect((await rows({ client: v } as U, 'preview_friend_invite', { p_token: token }))[0]).toMatchObject({ status: 'revoked', username: null, display_name: null })
    const late = await makeUser('lou')
    expect((await call(late, 'request_friend_via_invite', { p_token: token })).error?.message).toMatch(/expired or was turned off/)
    expect((await call(A, 'revoke_friend_invite', { p_invite: inviteId })).error).not.toBeNull()

    const fresh = (await rows(A, 'create_friend_invite', { p_days: 1 }))[0]
    await admin.from('friend_invites').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', fresh.id)
    expect((await rows(late, 'preview_friend_invite', { p_token: fresh.token }))[0]).toMatchObject({ status: 'expired', username: null })
    expect((await call(late, 'request_friend_via_invite', { p_token: fresh.token })).error).not.toBeNull()
    expect(await rows(late, 'preview_friend_invite', { p_token: 'not-a-real-token-at-all-123456' })).toEqual([])
  })

  it('links have sensible limits', async () => {
    const Q = await makeUser('quill')
    expect((await call(Q, 'create_friend_invite', { p_days: 0 })).error).not.toBeNull()
    expect((await call(Q, 'create_friend_invite', { p_days: 400 })).error).not.toBeNull()
    for (let i = 0; i < 5; i++) expect((await call(Q, 'create_friend_invite', { p_days: 7 })).error).toBeNull()
    expect((await call(Q, 'create_friend_invite', { p_days: 7 })).error?.message).toMatch(/up to 5/)
  })
})

describe('blocking (test 11)', () => {
  it('a block ends the friendship and every way of reaching the blocker', async () => {
    const [X, Y] = await Promise.all([makeUser('xia'), makeUser('yan')])
    await befriend(X, Y)
    const conv = (await call(X, 'start_direct', { p_user: Y.id })).data as unknown as string
    const { data: msg } = await X.client.rpc('send_message', { p_conversation: conv, p_kind: 'text', p_body: 'hello' })
    const link = (await rows(X, 'create_friend_invite', { p_days: 7 }))[0].token
    await X.client.from('friend_pins').insert({ friend_id: Y.id })

    expect((await call(X, 'block_user', { p_user: X.id })).error).not.toBeNull()
    expect((await call(X, 'block_user', { p_user: Y.id })).error).toBeNull()
    expect(await state(X, Y)).toBe('blocked')
    expect(await state(Y, X)).toBe('unavailable')
    expect(await rows(Y, 'my_friends')).toEqual([])
    expect((await X.client.from('friend_pins').select('friend_id')).data).toEqual([])
    // Y can't find, open, befriend or message X — in any way
    expect(await rows(Y, 'search_people', { p_query: X.username })).toEqual([])
    expect(await rows(Y, 'get_profile', { p_handle: X.username })).toEqual([])
    expect(await rows(Y, 'find_person', { p_username: X.username })).toEqual([])
    expect((await call(Y, 'send_friend_request', { p_user: X.id })).error).not.toBeNull()
    expect((await call(Y, 'request_friend_via_invite', { p_token: link })).error).not.toBeNull()
    expect((await rows(Y, 'preview_friend_invite', { p_token: link }))[0]).toMatchObject({ status: 'unavailable', username: null })
    expect((await call(Y, 'start_direct', { p_user: X.id })).error).not.toBeNull()
    expect((await Y.client.rpc('send_message', { p_conversation: conv, p_kind: 'text', p_body: 'let me in' })).error).not.toBeNull()
    expect((await Y.client.from('message_reactions').insert({ message_id: msg, conversation_id: conv, reaction: '❤️' })).error).not.toBeNull()
    expect((await Y.client.from('friend_pins').insert({ friend_id: X.id })).error).not.toBeNull()
    // nobody learns who blocked them; the blocker sees their own list
    expect((await Y.client.from('user_blocks').select('*')).data).toEqual([])
    expect((await rows(X, 'my_blocked')).map((b) => b.id)).toEqual([Y.id])
    // the blocker has to unblock before reaching out again
    expect((await call(X, 'send_friend_request', { p_user: Y.id })).error?.message).toMatch(/Unblock/)
    expect((await X.client.rpc('send_message', { p_conversation: conv, p_kind: 'text', p_body: 'x' })).error).not.toBeNull()
    expect((await X.client.from('user_blocks').delete().eq('blocked_id', Y.id).select()).data ?? []).toEqual([])
    expect((await call(Y, 'unblock_user', { p_user: X.id })).error).toBeNull() // no effect on X's block
    expect(await state(Y, X)).toBe('unavailable')

    expect((await call(X, 'unblock_user', { p_user: Y.id })).error).toBeNull()
    expect(await state(Y, X)).toBe('none')
    expect((await call(Y, 'send_friend_request', { p_user: X.id })).error).toBeNull()
    expect((await X.client.rpc('send_message', { p_conversation: conv, p_kind: 'text', p_body: 'ok, we’re fine' })).error).toBeNull()
  })
})

describe('private data stays private (test 12)', () => {
  it('privacy settings belong to their owner, with private defaults', async () => {
    const W = await makeUser('wren')
    expect((await W.client.from('user_privacy_settings').select('discoverability, messaging_permission, activity_visibility, online_status_visibility').single()).data)
      .toEqual({ discoverability: 'username', messaging_permission: 'friends', activity_visibility: 'nobody', online_status_visibility: 'contacts' })
    expect((await C.client.from('user_privacy_settings').select('user_id').eq('user_id', W.id)).data).toEqual([])
    await C.client.from('user_privacy_settings').update({ discoverability: 'everyone' }).eq('user_id', W.id)
    expect((await W.client.from('user_privacy_settings').select('discoverability').single()).data).toEqual({ discoverability: 'username' })
    expect((await privacy(W, { messaging_permission: 'anyone at all' })).error).not.toBeNull()
  })

  it('other people’s friendships, links, pins and activity are invisible', async () => {
    expect((await C.client.from('friendships').select('requester_id, receiver_id')).data!.every((f) => f.requester_id === C.id || f.receiver_id === C.id)).toBe(true)
    expect((await C.client.from('friend_invites').select('id').eq('creator_id', A.id)).data).toEqual([])
    expect((await C.client.from('friend_pins').select('user_id').eq('user_id', A.id)).data).toEqual([])
    expect((await C.client.from('friend_activity').select('id').eq('user_id', A.id)).data).toEqual([])
    expect((await C.client.from('room_invitations').select('room_id').eq('user_id', A.id)).data).toEqual([])
    expect((await C.client.from('friend_request_log').select('*')).error).not.toBeNull()
  })

  it('internal helpers can’t be called from the app', async () => {
    for (const [fn, args] of [
      ['friend_ids', { p_user: A.id }], ['mutual_friend_count', { p_user: A.id }], ['related_to', { p_user: A.id }],
      ['has_blocked', { p_blocker: A.id, p_blocked: C.id }], ['blocked_between', { a: A.id, b: C.id }],
      ['notify_person', { p_user: A.id, p_kind: 'friend_request', p_actor: C.id, p_entity: C.id, p_preview: 'x' }],
      ['request_friend_internal', { p_user: A.id, p_invite: null }], ['log_activity', { p_user: A.id, p_kind: 'room_started', p_entity: null }],
      ['hash_invite_token', { p_token: 'x' }], ['new_snap_id', {}],
    ] as const) {
      expect((await call(C, fn, args)).error, fn).not.toBeNull()
    }
  })

  it('the SNAPROOM ID and join date can’t be edited', async () => {
    const before = (await A.client.from('profiles').select('snap_id, created_at').eq('id', A.id).single()).data!
    await A.client.from('profiles').update({ snap_id: 'AAAAAAAA', created_at: '2000-01-01T00:00:00Z' }).eq('id', A.id)
    expect((await A.client.from('profiles').select('snap_id, created_at').eq('id', A.id).single()).data).toEqual(before)
  })

  it('online status follows each person’s own setting', async () => {
    const [J, K] = await Promise.all([makeUser('jun'), makeUser('kit')])
    await befriend(J, A)
    await privacy(J, { messaging_permission: 'everyone' })
    await call(K, 'start_direct', { p_user: J.id }) // K talks to J but isn't a friend
    await J.client.rpc('heartbeat')
    const sees = async (u: U) => ((await u.client.from('user_presence').select('user_id').eq('user_id', J.id)).data ?? []).length === 1
    expect([await sees(A), await sees(K), await sees(C)]).toEqual([true, true, false])
    await privacy(J, { online_status_visibility: 'friends' })
    expect([await sees(A), await sees(K)]).toEqual([true, false])
    await privacy(J, { online_status_visibility: 'nobody' })
    expect([await sees(A), await sees(K)]).toEqual([false, false])
    expect((await rows(A, 'my_friends')).find((f) => f.id === J.id)?.last_seen).toBeNull()
  })

  it('people can turn off friend notifications', async () => {
    const [R, S] = await Promise.all([makeUser('rae'), makeUser('sol')])
    await R.client.from('notification_prefs').upsert({ user_id: R.id, friend_requests: false })
    await call(S, 'send_friend_request', { p_user: R.id })
    expect(await notificationsOf(R, 'friend_request')).toEqual([])
    expect(await rows(R, 'friend_requests')).toHaveLength(1)
  })
})

describe('pins, creations, activity and rooms', () => {
  it('favourite friends are personal and only for friends', async () => {
    expect((await A.client.from('friend_pins').insert({ friend_id: B.id })).error).toBeNull()
    expect((await rows(A, 'my_friends')).find((f) => f.id === B.id)?.pinned).toBe(true)
    expect((await rows(B, 'my_friends')).find((f) => f.id === A.id)?.pinned).toBe(false)
    expect((await A.client.from('friend_pins').insert({ friend_id: C.id })).error).not.toBeNull()
    expect((await A.client.from('friend_pins').insert({ user_id: B.id, friend_id: A.id })).error).not.toBeNull()
  })

  it('only creations the owner chose to show appear on their profile', async () => {
    const path = `${A.id}/showcase-${suffix()}.png`
    expect((await A.client.storage.from('exports').upload(path, png(), { contentType: 'image/png' })).error).toBeNull()
    const { data: proj } = await A.client.from('photo_projects').insert({ owner_id: A.id, title: 'Sunday strip', design: doc(), export_path: path }).select('id').single()
    const canSign = async (u: U) => !(await u.client.storage.from('exports').createSignedUrl(path, 60)).error
    expect(await rows(B, 'profile_creations', { p_user: A.id })).toEqual([])
    expect(await canSign(B)).toBe(false)
    await A.client.from('photo_projects').update({ on_profile: true }).eq('id', proj!.id)
    expect((await rows(B, 'profile_creations', { p_user: A.id })).map((c) => c.title)).toEqual(['Sunday strip'])
    expect(await canSign(B)).toBe(true)
    // hidden from search: strangers lose access, friends keep it
    await privacy(A, { discoverability: 'nobody' })
    const T = await makeUser('tess')
    expect(await rows(T, 'profile_creations', { p_user: A.id })).toEqual([])
    expect(await canSign(T)).toBe(false)
    expect(await canSign(B)).toBe(true)
    await privacy(A, { discoverability: 'username' })
    // nobody can show someone else's file on their own profile
    const forged = await B.client.from('photo_projects').insert({ owner_id: B.id, title: 'stolen', design: doc(), export_path: path, on_profile: true })
    expect(forged.error).not.toBeNull()
    await A.client.from('photo_projects').update({ on_profile: false }).eq('id', proj!.id)
    expect(await canSign(B)).toBe(false)
  })

  it('a template shared by link still shows who made it, to strangers and signed-out visitors', async () => {
    const maker = await makeUser('mae')
    const preview = `${maker.id}/preview-${suffix()}.png`
    expect((await maker.client.storage.from('templates').upload(preview, png(), { contentType: 'image/png' })).error).toBeNull()
    const { data: tpl, error } = await maker.client.from('community_templates').insert({
      creator_id: maker.id, name: 'Link only', category: 'vintage', design: doc(), preview_path: preview, visibility: 'unlisted',
    }).select('id').single()
    expect(error).toBeNull()
    for (const client of [C.client, anon()]) {
      expect((await client.from('community_feed').select('creator_name').eq('id', tpl!.id)).data).toEqual([{ creator_name: maker.name }])
    }
  })

  it('friends see activity only while the person shares it', async () => {
    const strip = () => A.client.from('photo_projects').insert({ owner_id: A.id, title: 'strip', kind: 'strip', design: doc() })
    const mine = async (u: U) => (await rows(u, 'friend_activity_feed')).filter((a) => a.user_id === A.id)
    await strip()
    expect(await mine(B)).toEqual([])
    await privacy(A, { activity_visibility: 'friends' })
    await strip()
    await strip()
    expect(await mine(B)).toMatchObject([{ kind: 'strip_created', count: 2 }])
    expect(await mine(C)).toEqual([])
    const { data: room } = await A.client.from('rooms').insert({ owner_id: A.id, name: 'Beach day' }).select('id').single()
    expect((await mine(B)).map((a) => a.kind)).toEqual(['room_started', 'strip_created'])
    expect(JSON.stringify(await mine(B))).not.toContain('Beach day') // room names stay private
    await privacy(A, { activity_visibility: 'nobody' })
    expect(await mine(B)).toEqual([])
    await A.client.from('rooms').delete().eq('id', room!.id)
  })

  it('friends can be invited into a shared room, and join only if they accept', async () => {
    const { data: room } = await A.client.from('rooms').insert({ owner_id: A.id, name: 'Goa trip' }).select('id').single()
    expect((await call(A, 'invite_friends_to_room', { p_room: room!.id, p_users: [C.id] })).error?.message).toMatch(/only invite your friends/)
    expect((await call(C, 'invite_friends_to_room', { p_room: room!.id, p_users: [B.id] })).error).not.toBeNull()
    expect((await call(A, 'invite_friends_to_room', { p_room: room!.id, p_users: [B.id] })).data).toBe(1)
    expect((await rows(B, 'my_room_invitations'))[0]).toMatchObject({ room_id: room!.id, room_name: 'Goa trip', invited_by: A.id })
    expect(await notificationsOf(B, 'room_invite')).toMatchObject([{ actor_id: A.id, entity_id: room!.id }])
    expect((await B.client.from('room_members').select('user_id').eq('room_id', room!.id)).data).toEqual([])
    expect((await call(C, 'respond_room_invitation', { p_room: room!.id, p_accept: true })).error).not.toBeNull()
    expect((await call(B, 'respond_room_invitation', { p_room: room!.id, p_accept: true })).data).toBe(room!.id)
    expect((await B.client.from('room_members').select('user_id').eq('room_id', room!.id)).data).toHaveLength(2)
    expect(await rows(B, 'my_room_invitations')).toEqual([])
  })

  it('suggestions are friends of friends who appear in search, never existing connections', async () => {
    const [L, Z] = await Promise.all([makeUser('lia'), makeUser('zed')])
    await befriend(L, B)
    await befriend(Z, B)
    const ids = async (u: U) => (await rows(u, 'friend_suggestions')).map((s) => s.id)
    expect(await ids(L)).not.toContain(Z.id) // Zed hasn't opted into search
    await privacy(Z, { discoverability: 'everyone' })
    const sug = await rows(L, 'friend_suggestions')
    expect(sug.find((s) => s.id === Z.id)).toMatchObject({ mutual_count: 1, reason: 'mutual' })
    expect(sug.map((s) => s.id)).not.toContain(B.id)
    await call(L, 'block_user', { p_user: Z.id })
    expect(await ids(L)).not.toContain(Z.id)
  })
})

describe('syncing across devices (test 13)', () => {
  it('a second device sees the same friends and gets live updates', async () => {
    const second = anon()
    expect((await second.auth.signInWithPassword({ email: A.email, password: PASSWORD })).error).toBeNull()
    const deviceTwo = { ...A, client: second }
    expect((await rows(deviceTwo, 'my_friends')).map((f) => f.id).sort()).toEqual((await rows(A, 'my_friends')).map((f) => f.id).sort())

    const events: unknown[] = []
    const ch = second.channel(`user:${A.id}`, { config: { private: true } })
    const joined = await new Promise<string>((res) => ch.on('broadcast', { event: 'friends' }, (m) => events.push(m.payload))
      .subscribe((s) => { if (s !== 'CLOSED') res(s) }))
    expect(joined).toBe('SUBSCRIBED')
    // the local realtime server starts relaying database broadcasts after the first private join; keep nudging
    for (let i = 0; i < 8 && events.length === 0; i++) {
      await A.client.from('friend_pins').delete().eq('friend_id', B.id)
      await A.client.from('friend_pins').insert({ friend_id: B.id })
      for (let t = 0; t < 15 && events.length === 0; t++) await new Promise((r) => setTimeout(r, 100))
    }
    expect(events.length).toBeGreaterThan(0)
    // a request from someone new reaches the second device live
    events.length = 0
    const V = await makeUser('vic')
    await call(V, 'send_friend_request', { p_user: A.id })
    for (let t = 0; t < 40 && events.length === 0; t++) await new Promise((r) => setTimeout(r, 100))
    expect(events.length).toBeGreaterThan(0)
    expect((await rows(deviceTwo, 'friend_requests')).map((r) => r.user_id)).toContain(V.id)
    // nobody else can listen in
    const spy = C.client.channel(`user:${A.id}`, { config: { private: true } })
    const status = await new Promise<string>((res) => spy.subscribe((s) => { if (s !== 'CLOSED') res(s) }))
    expect(status).not.toBe('SUBSCRIBED')
    await second.removeAllChannels()
  })
})
