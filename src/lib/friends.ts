/**
 * SNAPROOM Friends — client side.
 *
 * Every action is a database function that checks who is calling (auth.uid()), so
 * nothing here can act for someone else, skip a block or accept a request twice.
 * Reads come back already filtered by the other person's privacy settings.
 */
import { supabase } from './supabase'

export type FriendState = 'anonymous' | 'self' | 'blocked' | 'unavailable' | 'none' | 'friends' | 'request_sent' | 'request_received'
export type Discoverability = 'everyone' | 'username' | 'nobody'
export type MessagingPermission = 'everyone' | 'friends' | 'nobody'
export type ActivityVisibility = 'friends' | 'nobody'
export type OnlineVisibility = 'contacts' | 'friends' | 'nobody'

export interface PersonBase {
  id: string
  username: string | null
  display_name: string | null
  avatar_path: string | null
  bio?: string | null
  snap_id?: string | null
}
export interface PersonResult extends PersonBase { mutual_count: number; state: FriendState }
export interface Friend extends PersonBase {
  friendship_id: string
  friends_since: string
  pinned: boolean
  last_seen: string | null
  direct_id: string | null
}
export interface FriendRequest extends Omit<PersonBase, 'id'> {
  id: string
  direction: 'received' | 'sent'
  created_at: string
  via_invite: boolean
  user_id: string
  mutual_count: number
}
export interface ProfileView extends PersonBase {
  joined_at: string
  state: FriendState
  friendship_id: string | null
  friends_since: string | null
  mutual_count: number
  last_seen: string | null
  can_message: boolean
  direct_id: string | null
  pinned: boolean
}
export interface Creation {
  id: string
  title: string
  kind: 'strip' | 'custom' | 'room'
  export_path: string
  thumb_path: string | null
  photo_count: number
  updated_at: string
}
export interface Suggestion extends PersonBase { mutual_count: number; reason: 'mutual' | 'contact' }
export interface ActivityItem {
  id: string
  user_id: string
  username: string | null
  display_name: string | null
  avatar_path: string | null
  kind: 'strip_created' | 'template_published' | 'creation_shared' | 'room_started'
  entity_id: string | null
  count: number
  created_at: string
  title: string | null
  image_bucket: 'templates' | 'exports' | null
  image_path: string | null
}
export interface BlockedPerson { id: string; username: string | null; display_name: string | null; avatar_path: string | null; blocked_at: string }
export interface InviteLink {
  id: string
  created_at: string
  expires_at: string
  revoked_at: string | null
  use_count: number
  last_used_at: string | null
  /** Only on the device that made the link — the server keeps just a hash. */
  token: string | null
}
export interface InvitePreview {
  status: 'ok' | 'expired' | 'revoked' | 'unavailable'
  expires_at: string | null
  username: string | null
  display_name: string | null
  avatar_path: string | null
  bio: string | null
  snap_id: string | null
  joined_at: string | null
  relationship: FriendState | null
  friendship_id: string | null
}
export interface PrivacySettings {
  discoverability: Discoverability
  messaging_permission: MessagingPermission
  activity_visibility: ActivityVisibility
  online_status_visibility: OnlineVisibility
}
export const DEFAULT_PRIVACY: PrivacySettings = {
  discoverability: 'username', messaging_permission: 'friends', activity_visibility: 'nobody', online_status_visibility: 'contacts',
}
export interface RoomInvitation {
  room_id: string
  room_name: string
  invited_by: string
  inviter_name: string
  inviter_avatar: string | null
  member_count: number
  created_at: string
}

function fail(error: unknown): never {
  throw error instanceof Error ? error : Object.assign(new Error((error as { message?: string })?.message ?? 'Request failed'), error)
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) fail(error)
  return data as T
}
async function me() {
  const { data } = await supabase.auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new Error('Please sign in first')
  return id
}

// ---------------------------------------------------------------------------
// Names and links
// ---------------------------------------------------------------------------
export function nameOf(p: Pick<PersonBase, 'display_name' | 'username'> | null | undefined) {
  if (!p) return 'Someone'
  return p.display_name?.trim() || p.username || 'Someone'
}
/** "K7Q2-9XZM" — easier to read out loud than eight letters in a row. */
export function formatSnapId(id: string | null | undefined) {
  return id ? `${id.slice(0, 4)}-${id.slice(4)}` : ''
}
export function profilePath(p: Pick<PersonBase, 'username' | 'snap_id'>) {
  return `/u/${encodeURIComponent(p.username ?? p.snap_id ?? '')}`
}
export function inviteUrl(token: string) {
  return `${window.location.origin}/invite/${token}`
}
const ONLINE_MS = 2 * 60_000
export function isOnline(lastSeen: string | null | undefined) {
  return !!lastSeen && Date.now() - new Date(lastSeen).getTime() < ONLINE_MS
}

// ---------------------------------------------------------------------------
// Finding people and profiles
// ---------------------------------------------------------------------------
export const searchPeople = (q: string) => rpc<PersonResult[]>('search_people', { p_query: q })
export async function getProfile(handle: string): Promise<ProfileView | null> {
  const rows = await rpc<ProfileView[]>('get_profile', { p_handle: handle })
  return rows[0] ?? null
}
export const profileCreations = (userId: string) => rpc<Creation[]>('profile_creations', { p_user: userId })
export const friendState = (userId: string) => rpc<FriendState>('friend_state', { p_user: userId })

// ---------------------------------------------------------------------------
// Friends and requests
// ---------------------------------------------------------------------------
export const myFriends = () => rpc<Friend[]>('my_friends')
export const friendRequests = () => rpc<FriendRequest[]>('friend_requests')
export const friendSuggestions = () => rpc<Suggestion[]>('friend_suggestions')
export const friendActivity = () => rpc<ActivityItem[]>('friend_activity_feed')
export const myBlocked = () => rpc<BlockedPerson[]>('my_blocked')

export const sendFriendRequest = (userId: string) => rpc<string>('send_friend_request', { p_user: userId })
export const respondFriendRequest = (requestId: string, accept: boolean) => rpc<void>('respond_friend_request', { p_request: requestId, p_accept: accept })
export const cancelFriendRequest = (requestId: string) => rpc<void>('cancel_friend_request', { p_request: requestId })
export const removeFriend = (userId: string) => rpc<void>('remove_friend', { p_user: userId })
export const blockUser = (userId: string) => rpc<void>('block_user', { p_user: userId })
export const unblockUser = (userId: string) => rpc<void>('unblock_user', { p_user: userId })

export async function pendingRequestCount(): Promise<number> {
  const uid = await me()
  const { count, error } = await supabase.from('friendships').select('id', { count: 'exact', head: true })
    .eq('receiver_id', uid).eq('status', 'pending')
  if (error) return 0
  return count ?? 0
}

export async function setPinned(friendId: string, pinned: boolean) {
  const { error } = pinned
    ? await supabase.from('friend_pins').insert({ friend_id: friendId })
    : await supabase.from('friend_pins').delete().eq('friend_id', friendId)
  if (error && error.code !== '23505') fail(error)
}

// ---------------------------------------------------------------------------
// Invitation links
// ---------------------------------------------------------------------------
const tokenKey = (uid: string) => `snaproom.friend-invites.${uid}`
function savedTokens(uid: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(tokenKey(uid)) ?? '{}') } catch { return {} }
}
function saveTokens(uid: string, map: Record<string, string>) {
  try { localStorage.setItem(tokenKey(uid), JSON.stringify(map)) } catch { /* private mode: the link still works, just isn't remembered */ }
}

export async function listInvites(): Promise<InviteLink[]> {
  const uid = await me()
  const { data, error } = await supabase.from('friend_invites')
    .select('id, created_at, expires_at, revoked_at, use_count, last_used_at').order('created_at', { ascending: false }).limit(20)
  if (error) fail(error)
  const tokens = savedTokens(uid)
  // forget tokens of links that are gone
  const ids = new Set((data ?? []).map((r) => r.id as string))
  const kept = Object.fromEntries(Object.entries(tokens).filter(([id]) => ids.has(id)))
  if (Object.keys(kept).length !== Object.keys(tokens).length) saveTokens(uid, kept)
  return (data ?? []).map((r) => ({ ...(r as Omit<InviteLink, 'token'>), token: kept[r.id as string] ?? null }))
}
export async function createInvite(days: number): Promise<InviteLink> {
  const uid = await me()
  const rows = await rpc<{ id: string; token: string; expires_at: string }[]>('create_friend_invite', { p_days: days })
  const r = rows[0]
  saveTokens(uid, { ...savedTokens(uid), [r.id]: r.token })
  return { id: r.id, token: r.token, expires_at: r.expires_at, created_at: new Date().toISOString(), revoked_at: null, use_count: 0, last_used_at: null }
}
export async function revokeInvite(id: string) {
  await rpc<void>('revoke_friend_invite', { p_invite: id })
}
export const isActiveInvite = (l: InviteLink) => !l.revoked_at && new Date(l.expires_at).getTime() > Date.now()

export async function previewInvite(token: string): Promise<InvitePreview | null> {
  const rows = await rpc<InvitePreview[]>('preview_friend_invite', { p_token: token })
  return rows[0] ?? null
}
export const requestViaInvite = (token: string) => rpc<string>('request_friend_via_invite', { p_token: token })

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------
export async function getPrivacy(): Promise<PrivacySettings> {
  const uid = await me()
  const { data, error } = await supabase.from('user_privacy_settings')
    .select('discoverability, messaging_permission, activity_visibility, online_status_visibility').eq('user_id', uid).maybeSingle()
  if (error) fail(error)
  return { ...DEFAULT_PRIVACY, ...(data ?? {}) } as PrivacySettings
}
export async function savePrivacy(patch: Partial<PrivacySettings>) {
  const uid = await me()
  // the row is created with the account, so this is an update (clients can't rewrite user_id)
  const { data, error } = await supabase.from('user_privacy_settings').update(patch).eq('user_id', uid).select('user_id')
  if (error) fail(error)
  if (!data?.length) {
    const ins = await supabase.from('user_privacy_settings').insert({ user_id: uid, ...patch })
    if (ins.error) fail(ins.error)
  }
}

// ---------------------------------------------------------------------------
// Rooms and creations
// ---------------------------------------------------------------------------
export const inviteFriendsToRoom = (roomId: string, userIds: string[]) => rpc<number>('invite_friends_to_room', { p_room: roomId, p_users: userIds })
export const respondRoomInvitation = (roomId: string, accept: boolean) => rpc<string | null>('respond_room_invitation', { p_room: roomId, p_accept: accept })
export const myRoomInvitations = () => rpc<RoomInvitation[]>('my_room_invitations')

export async function setOnProfile(projectId: string, on: boolean) {
  const { error } = await supabase.from('photo_projects').update({ on_profile: on }).eq('id', projectId)
  if (error) fail(error)
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------
export const ACTIVITY_TEXT: Record<ActivityItem['kind'], (n: number) => string> = {
  strip_created: (n) => (n > 1 ? `made ${n} new photo strips` : 'made a new photo strip'),
  template_published: () => 'published a community template',
  creation_shared: () => 'added a creation to their profile',
  room_started: () => 'started a shared booth',
}
