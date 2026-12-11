/**
 * The Message Booth — data access.
 *
 * Every write goes through a SECURITY DEFINER function in the database (see
 * supabase/migrations/20261211000001_message_booth.sql) that checks membership,
 * so this file never decides who may do what: it only calls those functions
 * and reads rows that Row Level Security already filtered.
 *
 * Media lives in the private "message-media" bucket at
 *   <conversation id>/<uploader id>/<random>.<ext>
 * and is only ever shown through short-lived signed URLs.
 */
import { supabase } from './supabase'
import { compressImage, prepareUpload, resolvePaths } from './images'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type ConversationKind = 'direct' | 'group'
export type MemberRole = 'owner' | 'admin' | 'member'
export type MessageKind = 'text' | 'photo' | 'voice' | 'polaroid' | 'letter' | 'capsule' | 'strip' | 'system'

export interface ConversationSummary {
  id: string
  kind: ConversationKind
  title: string | null
  avatar_path: string | null
  created_at: string
  my_role: MemberRole
  my_status: 'active' | 'invited'
  muted: boolean
  member_count: number
  invited_by_name: string | null
  other_id: string | null
  other_name: string | null
  other_username: string | null
  other_avatar: string | null
  other_last_seen: string | null
  last_id: string | null
  last_kind: MessageKind | null
  last_body: string | null
  last_sender: string | null
  last_deleted: boolean | null
  last_at: string | null
  unread_count: number
  daily_question: boolean
  streak_enabled: boolean
  streak_count: number
  streak_longest: number
  streak_last_day: string | null
}

export interface Conversation {
  id: string
  kind: ConversationKind
  title: string | null
  avatar_path: string | null
  created_by: string | null
  invite_code: string | null
  daily_question: boolean
  last_message_at: string
  created_at: string
}

export interface PersonLite {
  id: string
  username: string
  display_name: string | null
  avatar_path: string | null
}

export interface Member {
  conversation_id: string
  user_id: string
  role: MemberRole
  status: 'active' | 'invited'
  invited_by: string | null
  joined_at: string
  muted: boolean
  profile: PersonLite | null
}

export interface Attachment {
  id: string
  message_id: string
  uploader_id: string
  path: string
  kind: 'image' | 'audio'
  mime: string
  size_bytes: number
  width: number | null
  height: number | null
  duration_ms: number | null
  slot: number | null
  created_at: string
}

export interface Reaction {
  message_id: string
  user_id: string
  reaction: string
  created_at: string
}

export type LetterEnvelope = 'kraft' | 'airmail' | 'blush' | 'midnight' | 'meadow'
export type LetterPaper = 'cream' | 'lined' | 'grid' | 'parchment' | 'floral'
export type LetterFont = 'Caveat' | 'Homemade Apple' | 'Dancing Script' | 'Pacifico' | 'Permanent Marker' | 'Fraunces'

/** A sticker placed on a letter, in percent of the paper's size. */
export interface PlacedSticker { id: string; x: number; y: number; r: number; s: number }

/** Typed in a handwriting font, or drawn with a finger / mouse (SVG paths in a 300×100 box). */
export type Signature =
  | { type: 'typed'; text: string; font: string; color: string }
  | { type: 'drawn'; paths: string[]; color: string }

export interface Letter {
  message_id: string
  envelope: LetterEnvelope
  paper: LetterPaper
  font: LetterFont
  ink: string
  body: string
  stickers: PlacedSticker[]
  signature: Signature | null
  created_at: string
}

export type CapsuleDesign = 'tin' | 'wax' | 'bottle' | 'gift'
export interface Capsule {
  message_id: string
  unlock_at: string
  design: CapsuleDesign
  body: string
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  kind: MessageKind
  body: string
  reply_to: string | null
  meta: Record<string, unknown>
  client_id: string | null
  created_at: string
  edited_at: string | null
  deleted_at: string | null
  attachments: Attachment[]
  reactions: Reaction[]
  letter: Letter | null
  capsule: Capsule | null
  opens: { user_id: string; opened_at: string }[]
}

export interface Receipt { user_id: string; last_read_at: string }

export interface WallItem {
  id: string
  conversation_id: string
  added_by: string
  source: 'message' | 'upload'
  message_id: string | null
  attachment_id: string | null
  path: string
  width: number | null
  height: number | null
  caption: string
  album_id: string | null
  pinned: boolean
  memory_date: string
  created_at: string
}

export interface Album { id: string; conversation_id: string; name: string; created_by: string; created_at: string }

export interface DailyQuestion { id: number; prompt: string; day: string }
export interface DailyAnswer {
  id: string
  conversation_id: string
  user_id: string
  day: string
  question_id: number
  body: string
  photo_path: string | null
  skipped: boolean
  created_at: string
  updated_at: string
}

export type NotificationKind = 'message' | 'group_invite' | 'photo_reply' | 'letter' | 'capsule' | 'memory'
  | 'friend_request' | 'friend_accepted' | 'invite_join' | 'room_invite'
export interface AppNotification {
  id: string
  kind: NotificationKind
  conversation_id: string | null
  message_id: string | null
  /** Friend request or shared booth this notification is about. */
  entity_id: string | null
  actor_id: string | null
  count: number
  preview: string
  visible_at: string
  read_at: string | null
  actor?: PersonLite | null
}

export interface NotificationPrefs {
  messages: boolean
  group_invites: boolean
  photo_replies: boolean
  letters: boolean
  capsules: boolean
  memories: boolean
  friend_requests: boolean
  friend_accepted: boolean
  invite_joins: boolean
  room_invites: boolean
}
export const DEFAULT_PREFS: NotificationPrefs = {
  messages: true, group_invites: true, photo_replies: true, letters: true, capsules: true, memories: true,
  friend_requests: true, friend_accepted: true, invite_joins: true, room_invites: true,
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export const MEDIA_BUCKET = 'message-media'
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024
export const MAX_VOICE_MS = 120_000
export const MAX_VOICE_POLAROID_MS = 60_000
export const PAGE_SIZE = 40
const ONLINE_WINDOW_MS = 2 * 60_000

function fail(error: unknown): never {
  throw error instanceof Error ? error : Object.assign(new Error((error as { message?: string })?.message ?? 'Request failed'), error)
}

async function me(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new Error('Please sign in first')
  return id
}

export function newClientId() {
  return crypto.randomUUID()
}

export function isOnline(lastSeen: string | null | undefined, now = Date.now()) {
  return !!lastSeen && now - new Date(lastSeen).getTime() < ONLINE_WINDOW_MS
}

export function personName(p: Pick<PersonLite, 'display_name' | 'username'> | null | undefined) {
  if (!p) return 'Someone'
  return p.display_name?.trim() || p.username || 'Someone'
}

export function conversationName(c: Pick<ConversationSummary, 'kind' | 'title' | 'other_name'>) {
  return c.kind === 'group' ? c.title ?? 'Group' : c.other_name ?? 'Someone'
}

/** Strip codec parameters ("audio/webm;codecs=opus" → "audio/webm") — the bucket allowlist matches bare types. */
export function bareMime(type: string) {
  return type.split(';')[0].trim().toLowerCase()
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
}
export const ALLOWED_MEDIA = Object.keys(EXT)

/** Upload one file into the caller's folder of a conversation. Returns its storage path. */
export async function uploadMedia(conversationId: string, blob: Blob, type = blob.type): Promise<string> {
  const uid = await me()
  const mime = bareMime(type || 'image/jpeg')
  const ext = EXT[mime]
  if (!ext) throw new Error('That kind of file can’t be sent here')
  if (blob.size > MAX_MEDIA_BYTES) throw new Error('That file is larger than 10 MB')
  if (blob.size === 0) throw new Error('That file is empty')
  const path = `${conversationId}/${uid}/${crypto.randomUUID()}.${ext}`
  const body = blob.type === mime ? blob : new Blob([blob], { type: mime })
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, body, { contentType: mime, upsert: false })
  if (error) fail(error)
  return path
}

/** Compress a photo (strips EXIF / location) and upload it. */
export async function uploadPhoto(conversationId: string, source: Blob | HTMLCanvasElement, maxSide = 2000) {
  const img = await compressImage(source, maxSide, 'image/jpeg', 0.88)
  const path = await uploadMedia(conversationId, img.blob, 'image/jpeg')
  return { path, width: img.width, height: img.height }
}

/** Validate + normalise a file the user picked, then upload it. */
export async function uploadPickedPhoto(conversationId: string, file: File) {
  const img = await prepareUpload(file)
  return uploadPhoto(conversationId, img.blob)
}

async function removeMedia(paths: string[]) {
  const list = paths.filter(Boolean)
  if (list.length) await supabase.storage.from(MEDIA_BUCKET).remove(list)
}

export function mediaUrls(paths: (string | null | undefined)[]) {
  return resolvePaths(MEDIA_BUCKET, [...new Set(paths.filter((p): p is string => !!p))])
}

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------
export async function listConversations(): Promise<ConversationSummary[]> {
  const { data, error } = await supabase.rpc('my_conversations')
  if (error) fail(error)
  return (data ?? []) as ConversationSummary[]
}

export async function getConversation(id: string): Promise<Conversation | null> {
  const { data, error } = await supabase.from('conversations').select('*').eq('id', id).maybeSingle()
  if (error) fail(error)
  return data as Conversation | null
}

export async function listMembers(conversationId: string): Promise<Member[]> {
  const { data, error } = await supabase.from('conversation_members')
    .select('conversation_id, user_id, role, status, invited_by, joined_at, muted, profile:profiles!conversation_members_user_id_fkey(id, username, display_name, avatar_path)')
    .eq('conversation_id', conversationId)
    .order('joined_at')
  if (error) fail(error)
  return (data ?? []) as unknown as Member[]
}

export async function findPerson(username: string): Promise<PersonLite | null> {
  const { data, error } = await supabase.rpc('find_person', { p_username: username })
  if (error) fail(error)
  return ((data ?? []) as PersonLite[])[0] ?? null
}

export async function myContacts(): Promise<PersonLite[]> {
  const { data, error } = await supabase.rpc('my_contacts')
  if (error) fail(error)
  return (data ?? []) as PersonLite[]
}

export async function startDirect(userId: string): Promise<string> {
  const { data, error } = await supabase.rpc('start_direct', { p_user: userId })
  if (error) fail(error)
  return data as string
}

export async function createGroup(title: string, members: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('create_group', { p_title: title, p_members: members })
  if (error) fail(error)
  return data as string
}

export async function inviteToGroup(conversationId: string, userId: string) {
  const { error } = await supabase.rpc('invite_to_group', { p_conversation: conversationId, p_user: userId })
  if (error) fail(error)
}

export async function respondToInvite(conversationId: string, accept: boolean) {
  const { error } = await supabase.rpc('respond_to_invite', { p_conversation: conversationId, p_accept: accept })
  if (error) fail(error)
}

export interface GroupInvitePreview { conversation_id: string; title: string; member_count: number; already_member: boolean }
export async function previewGroupInvite(code: string): Promise<GroupInvitePreview | null> {
  const { data, error } = await supabase.rpc('preview_group_invite', { p_code: code })
  if (error) fail(error)
  return ((data ?? []) as GroupInvitePreview[])[0] ?? null
}

export async function joinGroup(code: string): Promise<string> {
  const { data, error } = await supabase.rpc('join_group', { p_code: code })
  if (error) fail(error)
  return data as string
}

export async function resetGroupInvite(conversationId: string): Promise<string> {
  const { data, error } = await supabase.rpc('reset_group_invite', { p_conversation: conversationId })
  if (error) fail(error)
  return data as string
}

export function groupInviteUrl(code: string) {
  return `${window.location.origin}/messages/join/${code}`
}

export async function renameGroup(conversationId: string, title: string) {
  const { error } = await supabase.rpc('update_group', { p_conversation: conversationId, p_title: title })
  if (error) fail(error)
}

/** Upload a new group picture (members-only, private) and swap it in. */
export async function setGroupPicture(conversationId: string, file: File | null, previous: string | null) {
  if (!file) {
    const { error } = await supabase.rpc('update_group', { p_conversation: conversationId, p_clear_avatar: true })
    if (error) fail(error)
  } else {
    const img = await prepareUpload(file)
    const small = await compressImage(img.blob, 512, 'image/jpeg', 0.88)
    const path = await uploadMedia(conversationId, small.blob, 'image/jpeg')
    const { error } = await supabase.rpc('update_group', { p_conversation: conversationId, p_avatar_path: path })
    if (error) { await removeMedia([path]); fail(error) }
  }
  if (previous) await removeMedia([previous]).catch(() => {})
}

export async function setMemberRole(conversationId: string, userId: string, role: 'admin' | 'member') {
  const { error } = await supabase.rpc('set_member_role', { p_conversation: conversationId, p_user: userId, p_role: role })
  if (error) fail(error)
}

export async function removeMember(conversationId: string, userId: string) {
  const { error } = await supabase.rpc('remove_member', { p_conversation: conversationId, p_user: userId })
  if (error) fail(error)
}

export async function leaveConversation(conversationId: string) {
  const { error } = await supabase.rpc('leave_conversation', { p_conversation: conversationId })
  if (error) fail(error)
}

export async function clearHistory(conversationId: string) {
  const { error } = await supabase.rpc('clear_history', { p_conversation: conversationId })
  if (error) fail(error)
}

export async function setMuted(conversationId: string, muted: boolean) {
  const uid = await me()
  const { error } = await supabase.from('conversation_members').update({ muted }).eq('conversation_id', conversationId).eq('user_id', uid)
  if (error) fail(error)
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------
const MESSAGE_SELECT = `*,
  attachments:message_attachments(*),
  reactions:message_reactions(message_id, user_id, reaction, created_at),
  letter:digital_letters(*),
  capsule:time_capsules(message_id, unlock_at, design, body),
  opens:letter_opens(user_id, opened_at)`

function normalise(row: Record<string, unknown>): Message {
  const r = row as unknown as Message & { letter: Letter | Letter[] | null; capsule: Capsule | Capsule[] | null }
  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null)
  return {
    ...r,
    meta: (r.meta ?? {}) as Record<string, unknown>,
    attachments: [...(r.attachments ?? [])].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0) || a.created_at.localeCompare(b.created_at)),
    reactions: r.reactions ?? [],
    letter: one(r.letter),
    capsule: one(r.capsule),
    opens: r.opens ?? [],
  }
}

/** Newest first; pass the oldest loaded timestamp to page backwards. */
export async function listMessages(conversationId: string, before?: string, limit = PAGE_SIZE): Promise<Message[]> {
  let q = supabase.from('messages').select(MESSAGE_SELECT).eq('conversation_id', conversationId)
    .order('created_at', { ascending: false }).limit(limit)
  if (before) q = q.lt('created_at', before)
  const { data, error } = await q
  if (error) fail(error)
  return (data ?? []).map((r) => normalise(r as Record<string, unknown>))
}

export async function getMessages(ids: string[]): Promise<Message[]> {
  if (!ids.length) return []
  const { data, error } = await supabase.from('messages').select(MESSAGE_SELECT).in('id', ids)
  if (error) fail(error)
  return (data ?? []).map((r) => normalise(r as Record<string, unknown>))
}

export async function listReceipts(conversationId: string): Promise<Receipt[]> {
  const { data, error } = await supabase.from('message_receipts').select('user_id, last_read_at').eq('conversation_id', conversationId)
  if (error) fail(error)
  return (data ?? []) as Receipt[]
}

export interface AttachmentInput { path: string; width?: number; height?: number; duration_ms?: number; slot?: number }

interface SendInput {
  conversationId: string
  kind: 'text' | 'photo' | 'voice' | 'polaroid' | 'strip'
  body?: string
  replyTo?: string | null
  meta?: Record<string, unknown>
  attachments?: AttachmentInput[]
  clientId?: string
}

export async function sendMessage(input: SendInput): Promise<string> {
  const { data, error } = await supabase.rpc('send_message', {
    p_conversation: input.conversationId,
    p_kind: input.kind,
    p_body: input.body ?? '',
    p_reply_to: input.replyTo ?? null,
    p_meta: input.meta ?? {},
    p_attachments: input.attachments ?? [],
    p_client_id: input.clientId ?? newClientId(),
  })
  if (error) {
    // the files were uploaded only for this message — don't leave them behind
    await removeMedia((input.attachments ?? []).map((a) => a.path)).catch(() => {})
    fail(error)
  }
  return data as string
}

export function sendText(conversationId: string, body: string, replyTo?: string | null, clientId?: string) {
  return sendMessage({ conversationId, kind: 'text', body, replyTo, clientId })
}

/** One or more photos with an optional caption (a "photo reply" when replyTo is set). */
export async function sendPhotos(conversationId: string, photos: (Blob | HTMLCanvasElement)[], opts: { caption?: string; replyTo?: string | null; look?: string; clientId?: string } = {}) {
  const uploaded: AttachmentInput[] = []
  try {
    for (const p of photos.slice(0, 10)) uploaded.push(await uploadPhoto(conversationId, p))
  } catch (e) {
    await removeMedia(uploaded.map((u) => u.path)).catch(() => {})
    throw e
  }
  return sendMessage({
    conversationId, kind: 'photo', body: opts.caption ?? '', replyTo: opts.replyTo,
    meta: opts.look ? { look: opts.look } : {}, attachments: uploaded, clientId: opts.clientId,
  })
}

export async function sendVoice(conversationId: string, audio: Blob, durationMs: number, replyTo?: string | null) {
  if (durationMs > MAX_VOICE_MS) throw new Error('Voice notes can be up to 2 minutes long')
  const path = await uploadMedia(conversationId, audio, audio.type)
  return sendMessage({ conversationId, kind: 'voice', replyTo, attachments: [{ path, duration_ms: Math.round(durationMs) }] })
}

export interface PolaroidMeta {
  border: string
  background: string
  font: string
  stickers: number
  signed: boolean
}

/** A Polaroid is sent as one rendered card image (design + photo together) and, optionally, a voice note. */
export async function sendPolaroid(conversationId: string, card: Blob, size: { width: number; height: number }, caption: string, meta: PolaroidMeta,
  voice?: { blob: Blob; durationMs: number } | null, replyTo?: string | null) {
  if (voice && voice.durationMs > MAX_VOICE_POLAROID_MS) throw new Error('A voice Polaroid can hold up to a minute of audio')
  const attachments: AttachmentInput[] = []
  try {
    attachments.push({ path: await uploadMedia(conversationId, card, card.type || 'image/jpeg'), width: size.width, height: size.height })
    if (voice) attachments.push({ path: await uploadMedia(conversationId, voice.blob, voice.blob.type), duration_ms: Math.round(voice.durationMs) })
  } catch (e) {
    await removeMedia(attachments.map((a) => a.path)).catch(() => {})
    throw e
  }
  return sendMessage({ conversationId, kind: 'polaroid', body: caption, replyTo, meta: { ...meta, voice: !!voice }, attachments })
}

/** A group photo strip: everyone fills a frame from the chat. */
export async function startStrip(conversationId: string, slots: number, title: string, firstPhoto?: Blob | HTMLCanvasElement | null) {
  const attachments: AttachmentInput[] = []
  if (firstPhoto) attachments.push({ ...(await uploadPhoto(conversationId, firstPhoto, 1400)), slot: 0 })
  return sendMessage({ conversationId, kind: 'strip', body: title, meta: { slots }, attachments })
}

export async function addStripPhoto(conversationId: string, messageId: string, slot: number, photo: Blob | HTMLCanvasElement) {
  const up = await uploadPhoto(conversationId, photo, 1400)
  const { error } = await supabase.rpc('add_strip_photo', { p_message: messageId, p_slot: slot, p_attachment: up })
  if (error) { await removeMedia([up.path]).catch(() => {}); fail(error) }
}

export async function editMessage(messageId: string, body: string) {
  const { error } = await supabase.rpc('edit_message', { p_message: messageId, p_body: body })
  if (error) fail(error)
}

/** Deletes for everyone and removes the files from storage. */
export async function deleteMessage(messageId: string) {
  const { data, error } = await supabase.rpc('delete_message', { p_message: messageId })
  if (error) fail(error)
  await removeMedia((data ?? []) as string[]).catch(() => {})
}

export async function react(messageId: string, reaction: string) {
  const uid = await me()
  const { error } = await supabase.from('message_reactions').insert({ message_id: messageId, user_id: uid, reaction })
  if (error && error.code !== '23505') fail(error)
}

export async function unreact(messageId: string, reaction: string) {
  const uid = await me()
  const { error } = await supabase.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', uid).eq('reaction', reaction)
  if (error) fail(error)
}

export async function markRead(conversationId: string, upTo?: string) {
  const { error } = await supabase.rpc('mark_read', { p_conversation: conversationId, p_up_to: upTo ?? null })
  if (error) fail(error)
}

export async function searchMessages(query: string) {
  const { data, error } = await supabase.rpc('search_messages', { p_query: query })
  if (error) fail(error)
  return (data ?? []) as { id: string; conversation_id: string; sender_id: string; kind: MessageKind; body: string; created_at: string }[]
}

// ---------------------------------------------------------------------------
// Saved messages (personal favourites)
// ---------------------------------------------------------------------------
export async function listSavedIds(conversationId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('saved_messages').select('message_id').eq('conversation_id', conversationId)
  if (error) fail(error)
  return new Set((data ?? []).map((r) => r.message_id as string))
}

export async function listSaved(conversationId: string): Promise<Message[]> {
  const { data, error } = await supabase.from('saved_messages').select('message_id').eq('conversation_id', conversationId)
    .order('created_at', { ascending: false }).limit(200)
  if (error) fail(error)
  const msgs = await getMessages((data ?? []).map((r) => r.message_id as string))
  return msgs.filter((m) => !m.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function setSaved(messageId: string, saved: boolean) {
  const uid = await me()
  if (saved) {
    const { error } = await supabase.from('saved_messages').insert({ message_id: messageId, user_id: uid })
    if (error && error.code !== '23505') fail(error)
  } else {
    const { error } = await supabase.from('saved_messages').delete().eq('message_id', messageId).eq('user_id', uid)
    if (error) fail(error)
  }
}

// ---------------------------------------------------------------------------
// Letters and time capsules
// ---------------------------------------------------------------------------
export interface LetterInput {
  envelope: LetterEnvelope
  paper: LetterPaper
  font: LetterFont
  ink: string
  body: string
  stickers: PlacedSticker[]
  signature: Signature | null
}

export async function sendLetter(conversationId: string, l: LetterInput, clientId = newClientId()) {
  const { data, error } = await supabase.rpc('send_letter', {
    p_conversation: conversationId, p_envelope: l.envelope, p_paper: l.paper, p_font: l.font, p_ink: l.ink,
    p_body: l.body, p_stickers: l.stickers, p_signature: l.signature, p_client_id: clientId,
  })
  if (error) fail(error)
  return data as string
}

export async function openLetter(messageId: string) {
  const { error } = await supabase.rpc('open_letter', { p_message: messageId })
  if (error) fail(error)
}

export async function sendCapsule(conversationId: string, unlockAt: Date, design: CapsuleDesign, body: string, photos: Blob[]) {
  const attachments: AttachmentInput[] = []
  try {
    for (const p of photos.slice(0, 6)) attachments.push(await uploadPhoto(conversationId, p))
  } catch (e) {
    await removeMedia(attachments.map((a) => a.path)).catch(() => {})
    throw e
  }
  const { data, error } = await supabase.rpc('send_capsule', {
    p_conversation: conversationId, p_unlock_at: unlockAt.toISOString(), p_design: design, p_body: body,
    p_attachments: attachments, p_client_id: newClientId(),
  })
  if (error) { await removeMedia(attachments.map((a) => a.path)).catch(() => {}); fail(error) }
  return data as string
}

/** The server decides when a capsule opens; the client only re-reads it. */
export async function refreshCapsule(messageId: string): Promise<Message | null> {
  return (await getMessages([messageId]))[0] ?? null
}

// ---------------------------------------------------------------------------
// Memory wall
// ---------------------------------------------------------------------------
export async function listWall(conversationId: string): Promise<WallItem[]> {
  const { data, error } = await supabase.from('memory_wall_items').select('*').eq('conversation_id', conversationId)
    .order('memory_date', { ascending: false }).order('created_at', { ascending: false }).limit(1000)
  if (error) fail(error)
  return (data ?? []) as WallItem[]
}

export async function listAlbums(conversationId: string): Promise<Album[]> {
  const { data, error } = await supabase.from('memory_albums').select('*').eq('conversation_id', conversationId).order('created_at')
  if (error) fail(error)
  return (data ?? []) as Album[]
}

export async function createAlbum(conversationId: string, name: string): Promise<Album> {
  const uid = await me()
  const { data, error } = await supabase.from('memory_albums').insert({ conversation_id: conversationId, name: name.trim(), created_by: uid }).select().single()
  if (error) fail(error)
  return data as Album
}

export async function renameAlbum(id: string, name: string) {
  const { error } = await supabase.from('memory_albums').update({ name: name.trim() }).eq('id', id)
  if (error) fail(error)
}

export async function deleteAlbum(id: string) {
  const { error } = await supabase.from('memory_albums').delete().eq('id', id)
  if (error) fail(error)
}

export async function addWallPhoto(conversationId: string, file: File, opts: { caption?: string; date?: string; albumId?: string | null } = {}) {
  const up = await uploadPickedPhoto(conversationId, file)
  const row: Record<string, unknown> = {
    conversation_id: conversationId, source: 'upload', path: up.path, width: up.width, height: up.height,
    caption: (opts.caption ?? '').slice(0, 200), album_id: opts.albumId ?? null,
  }
  if (opts.date) row.memory_date = opts.date
  const { data, error } = await supabase.from('memory_wall_items').insert(row).select().single()
  if (error) { await removeMedia([up.path]).catch(() => {}); fail(error) }
  return data as WallItem
}

export async function updateWallItem(id: string, patch: Partial<Pick<WallItem, 'caption' | 'pinned' | 'album_id' | 'memory_date'>>) {
  const { error } = await supabase.from('memory_wall_items').update(patch).eq('id', id)
  if (error) fail(error)
}

/** Removing a photo that came from a message only takes it off the wall; an upload is deleted. */
export async function deleteWallItem(item: WallItem) {
  const { error, count } = await supabase.from('memory_wall_items').delete({ count: 'exact' }).eq('id', item.id)
  if (error) fail(error)
  if (!count) throw new Error('Only the person who added this memory, or a group admin, can remove it')
  if (item.source === 'upload') await removeMedia([item.path]).catch(() => {})
}

// ---------------------------------------------------------------------------
// Daily question & streaks
// ---------------------------------------------------------------------------
export async function dailyQuestionToday(): Promise<DailyQuestion | null> {
  const { data, error } = await supabase.rpc('daily_question_today')
  if (error) fail(error)
  return ((data ?? []) as DailyQuestion[])[0] ?? null
}

export async function listDailyAnswers(conversationId: string, day: string): Promise<DailyAnswer[]> {
  const { data, error } = await supabase.from('daily_answers').select('*').eq('conversation_id', conversationId).eq('day', day)
  if (error) fail(error)
  return (data ?? []) as DailyAnswer[]
}

export async function listDailyHistory(conversationId: string): Promise<(DailyAnswer & { prompt?: string })[]> {
  const { data, error } = await supabase.from('daily_answers').select('*, q:daily_questions(prompt)').eq('conversation_id', conversationId)
    .eq('skipped', false).order('day', { ascending: false }).limit(300)
  if (error) fail(error)
  return (data ?? []).map((r) => ({ ...(r as DailyAnswer), prompt: (r as { q?: { prompt: string } }).q?.prompt }))
}

export async function setDailyQuestion(conversationId: string, on: boolean) {
  const { error } = await supabase.rpc('set_daily_question', { p_conversation: conversationId, p_on: on })
  if (error) fail(error)
}

export async function answerDaily(conversationId: string, body: string, photo?: Blob | null) {
  const up = photo ? await uploadPhoto(conversationId, photo, 1600) : null
  const { error } = await supabase.rpc('answer_daily', { p_conversation: conversationId, p_body: body, p_photo_path: up?.path ?? null, p_skip: false })
  if (error) { if (up) await removeMedia([up.path]).catch(() => {}); fail(error) }
}

export async function skipDaily(conversationId: string) {
  const { error } = await supabase.rpc('answer_daily', { p_conversation: conversationId, p_skip: true })
  if (error) fail(error)
}

export async function takeBackDailyAnswer(a: DailyAnswer) {
  const { error } = await supabase.from('daily_answers').delete().eq('id', a.id)
  if (error) fail(error)
  if (a.photo_path) await removeMedia([a.photo_path]).catch(() => {})
}

export async function setStreaks(conversationId: string, on: boolean) {
  const { error } = await supabase.rpc('set_streaks', { p_conversation: conversationId, p_on: on })
  if (error) fail(error)
}

export async function getStreak(conversationId: string) {
  const { data, error } = await supabase.from('photo_streaks').select('*').eq('conversation_id', conversationId).maybeSingle()
  if (error) fail(error)
  return data as { enabled: boolean; current_count: number; longest_count: number; last_complete_day: string | null } | null
}

/** Did each member post a photo today (UTC)? Used for the streak's "today" ticks. */
export async function photoDays(conversationId: string) {
  const { data, error } = await supabase.from('conversation_members').select('user_id, last_photo_day').eq('conversation_id', conversationId).eq('status', 'active')
  if (error) fail(error)
  return (data ?? []) as { user_id: string; last_photo_day: string | null }[]
}

// ---------------------------------------------------------------------------
// Presence
// ---------------------------------------------------------------------------
export async function heartbeat() {
  await supabase.rpc('heartbeat')
}

export async function setPresenceSharing(on: boolean) {
  const { error } = await supabase.rpc('set_presence_sharing', { p_on: on })
  if (error) fail(error)
}

export async function myPresenceSharing(): Promise<boolean> {
  const uid = await me()
  const { data } = await supabase.from('user_presence').select('share_presence').eq('user_id', uid).maybeSingle()
  return data?.share_presence ?? true
}

export async function lastSeen(userIds: string[]): Promise<Record<string, string>> {
  if (!userIds.length) return {}
  const { data, error } = await supabase.from('user_presence').select('user_id, last_seen_at').in('user_id', userIds)
  if (error) fail(error)
  return Object.fromEntries((data ?? []).map((r) => [r.user_id as string, r.last_seen_at as string]))
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export async function listNotifications(limit = 40): Promise<AppNotification[]> {
  const { data, error } = await supabase.from('notifications')
    .select('id, kind, conversation_id, message_id, entity_id, actor_id, count, preview, visible_at, read_at, actor:profiles!notifications_actor_id_fkey(id, username, display_name, avatar_path)')
    .order('visible_at', { ascending: false }).limit(limit)
  if (error) fail(error)
  return (data ?? []) as unknown as AppNotification[]
}

export async function unreadNotificationCount(): Promise<number> {
  const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
  if (error) return 0
  return count ?? 0
}

export async function markNotificationsRead(ids?: string[]) {
  let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
  if (ids) q = q.in('id', ids)
  const { error } = await q
  if (error) fail(error)
}

export async function clearNotifications() {
  const uid = await me()
  const { error } = await supabase.from('notifications').delete().eq('user_id', uid).not('read_at', 'is', null)
  if (error) fail(error)
}

export async function getNotificationPrefs(): Promise<NotificationPrefs> {
  const uid = await me()
  const { data, error } = await supabase.from('notification_prefs').select('*').eq('user_id', uid).maybeSingle()
  if (error) fail(error)
  return { ...DEFAULT_PREFS, ...(data ?? {}) }
}

export async function saveNotificationPrefs(prefs: NotificationPrefs) {
  const uid = await me()
  const { error } = await supabase.from('notification_prefs').upsert({ user_id: uid, ...prefs })
  if (error) fail(error)
}

// ---------------------------------------------------------------------------
// Housekeeping
// ---------------------------------------------------------------------------
/** Remove the caller's chat uploads that nothing points to any more (e.g. after a group was deleted). */
export async function deleteOrphanMessageMedia(): Promise<number> {
  const { data, error } = await supabase.rpc('my_orphan_message_media')
  if (error) fail(error)
  const paths = (data ?? []) as string[]
  for (let i = 0; i < paths.length; i += 100) await removeMedia(paths.slice(i, i + 100))
  return paths.length
}

// ---------------------------------------------------------------------------
// Previews used by the inbox and notifications
// ---------------------------------------------------------------------------
export function previewText(kind: MessageKind | null | undefined, body: string | null | undefined, deleted?: boolean | null) {
  if (deleted) return 'Message deleted'
  switch (kind) {
    case 'text': return body ?? ''
    case 'photo': return body ? `📷 ${body}` : '📷 Photo'
    case 'voice': return '🎙 Voice note'
    case 'polaroid': return body ? `Polaroid · ${body}` : 'Polaroid'
    case 'letter': return '✉ A sealed letter'
    case 'capsule': return '⏳ A time capsule'
    case 'strip': return body ? `Group strip · ${body}` : 'Group photo strip'
    case 'system': return 'Booth update'
    default: return ''
  }
}
