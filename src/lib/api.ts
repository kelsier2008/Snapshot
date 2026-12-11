import { supabase, FUNCTIONS_URL, ANON_KEY } from './supabase'
import {
  cloneDoc, collectRefs, isLocal, refKey, sanitizeDoc, stripPhotos,
  type AssetRef, type DesignDoc, type DesignElement,
} from './design'
import { compressImage, getLocal, prepareUpload, registerLocal } from './images'
import type {
  CommunityCategory, CommunityTemplate, CustomTemplate, PhotoProject, PhotoRow, ProjectKind,
  Room, RoomMember, RoomPhoto, SharedLink, SignatureStyleRow,
} from './types'

async function requireUser() {
  const { data } = await supabase.auth.getUser()
  if (!data.user) throw new Error('Please sign in first')
  return data.user
}

function newId() {
  return crypto.randomUUID()
}

function fail(error: unknown): never {
  throw error instanceof Error ? error : Object.assign(new Error((error as { message?: string })?.message ?? 'Request failed'), error)
}

// ---------------------------------------------------------------------------
// Persisting local images (explicit user action only)
// ---------------------------------------------------------------------------

/** Upload every unsaved (local) image in a design to the user's private photo folder. */
async function persistLocalRefs(doc: DesignDoc, userId: string, projectId: string | null): Promise<DesignDoc> {
  const map = new Map<string, AssetRef>()
  for (const ref of collectRefs(doc)) {
    if (!isLocal(ref) || map.has(ref.local)) continue
    const entry = getLocal(ref.local)
    if (!entry) throw new Error('A photo from this session is no longer available. Please re-add it.')
    const id = newId()
    const path = `${userId}/${id}.jpg`
    const { error } = await supabase.storage.from('photos').upload(path, entry.blob, { contentType: entry.blob.type || 'image/jpeg', upsert: false })
    if (error) fail(error)
    const thumb = await compressImage(entry.blob, 480, 'image/jpeg', 0.8)
    const thumbPath = `${userId}/${id}_thumb.jpg`
    await supabase.storage.from('photos').upload(thumbPath, thumb.blob, { contentType: 'image/jpeg' })
    const { error: rowErr } = await supabase.from('photos').insert({
      id, owner_id: userId, project_id: projectId, storage_path: path, thumb_path: thumbPath,
      width: entry.width, height: entry.height, source: 'camera',
    })
    if (rowErr) fail(rowErr)
    map.set(ref.local, { bucket: 'photos', path })
  }
  if (!map.size) return doc
  const swap = (r: AssetRef | undefined | null) => (r && isLocal(r) && map.has(r.local) ? map.get(r.local)! : r)
  return {
    ...doc,
    background: { ...doc.background, image: swap(doc.background.image) ?? null },
    elements: doc.elements.map((e) => (e.type === 'photo' ? { ...e, src: swap(e.src) ?? undefined } : e)) as DesignElement[],
  }
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------
export interface SaveProjectInput {
  id?: string
  title: string
  kind: ProjectKind
  themeId?: string | null
  roomId?: string | null
  doc: DesignDoc
  exportBlob: Blob
  thumbBlob: Blob
}

export async function saveProject(input: SaveProjectInput): Promise<PhotoProject> {
  const user = await requireUser()
  const id = input.id ?? newId()
  const doc = await persistLocalRefs(input.doc, user.id, input.id ?? null)
  const photoCount = doc.elements.filter((e) => e.type === 'photo' && e.src).length

  const stamp = Date.now()
  const exportPath = `${user.id}/${id}-${stamp}.png`
  const thumbPath = `${user.id}/${id}-${stamp}_thumb.jpg`
  const up1 = await supabase.storage.from('exports').upload(exportPath, input.exportBlob, { contentType: 'image/png' })
  if (up1.error) fail(up1.error)
  const up2 = await supabase.storage.from('exports').upload(thumbPath, input.thumbBlob, { contentType: 'image/jpeg' })
  if (up2.error) fail(up2.error)

  let previous: Pick<PhotoProject, 'export_path' | 'thumb_path'> | null = null
  if (input.id) {
    const { data } = await supabase.from('photo_projects').select('export_path, thumb_path').eq('id', input.id).maybeSingle()
    previous = data
  }

  const row = {
    id, owner_id: user.id, title: input.title.trim().slice(0, 80) || 'Untitled memory', kind: input.kind,
    theme_id: input.themeId ?? null, room_id: input.roomId ?? null, design: doc, photo_count: photoCount,
    export_path: exportPath, thumb_path: thumbPath,
  }
  const { data, error } = input.id
    ? await supabase.from('photo_projects').update(row).eq('id', input.id).select().single()
    : await supabase.from('photo_projects').insert(row).select().single()
  if (error) {
    await supabase.storage.from('exports').remove([exportPath, thumbPath])
    fail(error)
  }
  // link freshly uploaded photos to the project
  const paths = doc.elements.flatMap((e) => (e.type === 'photo' && e.src && !isLocal(e.src) && e.src.bucket === 'photos' ? [e.src.path] : []))
  if (paths.length) await supabase.from('photos').update({ project_id: id }).in('storage_path', paths).is('project_id', null)
  // clean up the previous export files
  const stale = [previous?.export_path, previous?.thumb_path].filter((p): p is string => !!p)
  if (stale.length) await supabase.storage.from('exports').remove(stale)
  return { ...(data as PhotoProject), design: sanitizeDoc((data as PhotoProject).design) }
}

const PROJECT_LIST_COLS = 'id, owner_id, title, kind, theme_id, room_id, photo_count, export_path, thumb_path, is_favorite, on_profile, created_at, updated_at'

export async function listProjects(opts: { page?: number; pageSize?: number; favorites?: boolean; kind?: ProjectKind | 'all' } = {}) {
  const pageSize = opts.pageSize ?? 24
  const page = opts.page ?? 0
  let q = supabase.from('photo_projects').select(PROJECT_LIST_COLS, { count: 'exact' })
    .order('updated_at', { ascending: false }).range(page * pageSize, page * pageSize + pageSize - 1)
  if (opts.favorites) q = q.eq('is_favorite', true)
  if (opts.kind && opts.kind !== 'all') q = q.eq('kind', opts.kind)
  const { data, error, count } = await q
  if (error) fail(error)
  return { items: (data ?? []) as Omit<PhotoProject, 'design'>[], total: count ?? 0 }
}

export async function getProject(id: string): Promise<PhotoProject | null> {
  const { data, error } = await supabase.from('photo_projects').select('*').eq('id', id).maybeSingle()
  if (error) fail(error)
  if (!data) return null
  return { ...(data as PhotoProject), design: sanitizeDoc((data as PhotoProject).design) }
}

export async function updateProject(id: string, patch: Partial<Pick<PhotoProject, 'title' | 'is_favorite'>>) {
  const { error } = await supabase.from('photo_projects').update(patch).eq('id', id)
  if (error) fail(error)
}

export async function duplicateProject(id: string): Promise<string> {
  const user = await requireUser()
  const p = await getProject(id)
  if (!p) throw new Error('Creation not found')
  const newPid = newId()
  // copy owned photo files so the two creations are fully independent
  const doc = cloneDoc(p.design)
  for (const e of doc.elements) {
    if (e.type === 'photo' && e.src && !isLocal(e.src) && e.src.bucket === 'photos') {
      const pid = newId()
      const to = `${user.id}/${pid}.jpg`
      const { error } = await supabase.storage.from('photos').copy(e.src.path, to)
      if (error) fail(error)
      await supabase.from('photos').insert({ id: pid, owner_id: user.id, project_id: newPid, storage_path: to, source: 'upload' })
      e.src = { bucket: 'photos', path: to }
    }
  }
  const stamp = Date.now()
  const exportPath = p.export_path ? `${user.id}/${newPid}-${stamp}.png` : null
  const thumbPath = p.thumb_path ? `${user.id}/${newPid}-${stamp}_thumb.jpg` : null
  if (p.export_path && exportPath) await supabase.storage.from('exports').copy(p.export_path, exportPath)
  if (p.thumb_path && thumbPath) await supabase.storage.from('exports').copy(p.thumb_path, thumbPath)
  const { error } = await supabase.from('photo_projects').insert({
    id: newPid, owner_id: user.id, title: `${p.title} (copy)`.slice(0, 80), kind: p.kind, theme_id: p.theme_id,
    room_id: p.room_id, design: doc, photo_count: p.photo_count, export_path: exportPath, thumb_path: thumbPath,
  })
  if (error) fail(error)
  return newPid
}

export async function deleteProject(id: string) {
  const p = await getProject(id)
  if (!p) return
  const { data: photos } = await supabase.from('photos').select('storage_path, thumb_path').eq('project_id', id)
  const photoFiles = (photos ?? []).flatMap((r) => [r.storage_path, r.thumb_path]).filter(Boolean) as string[]
  const { error } = await supabase.from('photo_projects').delete().eq('id', id)
  if (error) fail(error)
  await supabase.from('photos').delete().eq('project_id', id)
  if (photoFiles.length) await supabase.storage.from('photos').remove(photoFiles)
  const ex = [p.export_path, p.thumb_path].filter(Boolean) as string[]
  if (ex.length) await supabase.storage.from('exports').remove(ex)
}

// ---------------------------------------------------------------------------
// Individual photos
// ---------------------------------------------------------------------------
export async function listPhotos(page = 0, pageSize = 36) {
  const { data, error, count } = await supabase.from('photos').select('*', { count: 'exact' })
    .order('created_at', { ascending: false }).range(page * pageSize, page * pageSize + pageSize - 1)
  if (error) fail(error)
  return { items: (data ?? []) as PhotoRow[], total: count ?? 0 }
}

export async function deletePhoto(photo: PhotoRow) {
  const { error } = await supabase.from('photos').delete().eq('id', photo.id)
  if (error) fail(error)
  await supabase.storage.from('photos').remove([photo.storage_path, photo.thumb_path].filter(Boolean) as string[])
}

/** Bring saved photos back into the editor as local images. */
export async function photoAsLocal(bucket: string, path: string): Promise<AssetRef> {
  const { data, error } = await supabase.storage.from(bucket).download(path)
  if (error || !data) fail(error ?? new Error('Download failed'))
  const bmp = await createImageBitmap(data)
  const ref = registerLocal(data, bmp.width, bmp.height)
  bmp.close()
  return ref
}

// ---------------------------------------------------------------------------
// Personal templates
// ---------------------------------------------------------------------------
export async function listTemplates(): Promise<CustomTemplate[]> {
  const { data, error } = await supabase.from('custom_templates').select('*').order('updated_at', { ascending: false }).limit(200)
  if (error) fail(error)
  return (data ?? []).map((t) => ({ ...(t as CustomTemplate), design: sanitizeDoc(t.design) }))
}

export async function getTemplate(id: string): Promise<CustomTemplate | null> {
  const { data, error } = await supabase.from('custom_templates').select('*').eq('id', id).maybeSingle()
  if (error) fail(error)
  return data ? { ...(data as CustomTemplate), design: sanitizeDoc(data.design) } : null
}

export async function saveTemplate(input: { id?: string; name: string; description?: string; category?: string; doc: DesignDoc; previewBlob: Blob }): Promise<CustomTemplate> {
  const user = await requireUser()
  const id = input.id ?? newId()
  const doc = await persistLocalRefs(stripPhotos(input.doc), user.id, null)
  const previewPath = `${user.id}/tpl-${id}-${Date.now()}.jpg`
  const up = await supabase.storage.from('exports').upload(previewPath, input.previewBlob, { contentType: 'image/jpeg' })
  if (up.error) fail(up.error)
  const old = input.id ? (await getTemplate(input.id))?.preview_path : null
  const row = {
    id, owner_id: user.id, name: input.name.trim().slice(0, 60) || 'My template',
    description: (input.description ?? '').slice(0, 500), category: input.category ?? 'custom',
    design: doc, preview_path: previewPath,
  }
  const { data, error } = input.id
    ? await supabase.from('custom_templates').update(row).eq('id', input.id).select().single()
    : await supabase.from('custom_templates').insert(row).select().single()
  if (error) fail(error)
  if (old) await supabase.storage.from('exports').remove([old])
  return { ...(data as CustomTemplate), design: sanitizeDoc(data.design) }
}

export async function renameTemplate(id: string, name: string) {
  const { error } = await supabase.from('custom_templates').update({ name: name.slice(0, 60) }).eq('id', id)
  if (error) fail(error)
}

export async function duplicateTemplate(t: CustomTemplate) {
  const user = await requireUser()
  const id = newId()
  let preview: string | null = null
  if (t.preview_path) {
    preview = `${user.id}/tpl-${id}-${Date.now()}.jpg`
    await supabase.storage.from('exports').copy(t.preview_path, preview)
  }
  const { error } = await supabase.from('custom_templates').insert({
    id, owner_id: user.id, name: `${t.name} (copy)`.slice(0, 60), description: t.description,
    category: t.category, design: t.design, preview_path: preview,
  })
  if (error) fail(error)
}

export async function deleteTemplate(t: CustomTemplate) {
  const { error } = await supabase.from('custom_templates').delete().eq('id', t.id)
  if (error) fail(error)
  if (t.preview_path) await supabase.storage.from('exports').remove([t.preview_path])
}

// ---------------------------------------------------------------------------
// Signature styles
// ---------------------------------------------------------------------------
export async function listSignatureStyles(): Promise<SignatureStyleRow[]> {
  const { data, error } = await supabase.from('signature_styles').select('*').order('created_at', { ascending: false }).limit(50)
  if (error) fail(error)
  return (data ?? []) as SignatureStyleRow[]
}
export async function saveSignatureStyle(name: string, style: Record<string, unknown>) {
  const user = await requireUser()
  const { error } = await supabase.from('signature_styles').insert({ owner_id: user.id, name: name.slice(0, 40), style })
  if (error) fail(error)
}
export async function deleteSignatureStyle(id: string) {
  const { error } = await supabase.from('signature_styles').delete().eq('id', id)
  if (error) fail(error)
}

// ---------------------------------------------------------------------------
// Community templates
// ---------------------------------------------------------------------------
export type FeedSort = 'featured' | 'trending' | 'recent' | 'popular'

export async function listCommunity(opts: { sort: FeedSort; category?: CommunityCategory | 'all'; search?: string; page?: number; pageSize?: number }) {
  const pageSize = opts.pageSize ?? 24
  const page = opts.page ?? 0
  let q = supabase.from('community_feed').select('*', { count: 'exact' })
    .eq('status', 'published').eq('visibility', 'public')
  if (opts.category && opts.category !== 'all') q = q.eq('category', opts.category)
  if (opts.search?.trim()) {
    const s = opts.search.trim().replace(/[%_,()]/g, ' ').slice(0, 60)
    q = q.or(`name.ilike.%${s}%,description.ilike.%${s}%`)
  }
  if (opts.sort === 'featured') q = q.eq('is_featured', true).order('published_at', { ascending: false })
  else if (opts.sort === 'trending') q = q.order('trending_score', { ascending: false }).order('published_at', { ascending: false })
  else if (opts.sort === 'popular') q = q.order('use_count', { ascending: false }).order('favorite_count', { ascending: false })
  else q = q.order('published_at', { ascending: false })
  const { data, error, count } = await q.range(page * pageSize, page * pageSize + pageSize - 1)
  if (error) fail(error)
  return { items: (data ?? []) as CommunityTemplate[], total: count ?? 0 }
}

export async function getCommunityTemplate(id: string): Promise<CommunityTemplate | null> {
  const { data, error } = await supabase.from('community_feed').select('*').eq('id', id).maybeSingle()
  if (error) fail(error)
  return data ? { ...(data as CommunityTemplate), design: sanitizeDoc(data.design) } : null
}

export async function listMyPublished(): Promise<CommunityTemplate[]> {
  const user = await requireUser()
  const { data, error } = await supabase.from('community_feed').select('*').eq('creator_id', user.id).order('published_at', { ascending: false })
  if (error) fail(error)
  return (data ?? []) as CommunityTemplate[]
}

/** Copy private assets to the public template bucket so other users can load them. */
async function publishAssets(doc: DesignDoc, userId: string): Promise<DesignDoc> {
  const out = cloneDoc(doc)
  const bg = out.background.image
  if (bg && !isLocal(bg) && bg.bucket !== 'templates') {
    const { data, error } = await supabase.storage.from(bg.bucket).download(bg.path)
    if (error || !data) fail(error ?? new Error('Could not copy background'))
    const path = `${userId}/assets/${newId()}.jpg`
    const up = await supabase.storage.from('templates').upload(path, data, { contentType: data.type || 'image/jpeg' })
    if (up.error) fail(up.error)
    out.background.image = { bucket: 'templates', path }
  } else if (bg && isLocal(bg)) {
    const entry = getLocal(bg.local)
    if (entry) {
      const path = `${userId}/assets/${newId()}.jpg`
      const up = await supabase.storage.from('templates').upload(path, entry.blob, { contentType: 'image/jpeg' })
      if (up.error) fail(up.error)
      out.background.image = { bucket: 'templates', path }
    } else out.background.image = null
  }
  return stripPhotos(out)
}

export async function publishTemplate(input: {
  doc: DesignDoc; name: string; description: string; category: CommunityCategory; visibility: 'public' | 'unlisted';
  previewBlob: Blob; sourceTemplateId?: string | null
}): Promise<string> {
  const user = await requireUser()
  const doc = await publishAssets(input.doc, user.id)
  const preview = await compressImage(input.previewBlob, 1400, 'image/jpeg', 0.88)
  const previewPath = `${user.id}/${newId()}.jpg`
  const up = await supabase.storage.from('templates').upload(previewPath, preview.blob, { contentType: 'image/jpeg' })
  if (up.error) fail(up.error)
  const { data, error } = await supabase.from('community_templates').insert({
    creator_id: user.id, source_template_id: input.sourceTemplateId ?? null, name: input.name.trim().slice(0, 60),
    description: input.description.trim().slice(0, 500), category: input.category, design: doc,
    preview_path: previewPath, visibility: input.visibility,
  }).select('id').single()
  if (error) {
    await supabase.storage.from('templates').remove([previewPath])
    fail(error)
  }
  return data.id as string
}

export async function updateCommunityTemplate(id: string, patch: Partial<Pick<CommunityTemplate, 'name' | 'description' | 'category' | 'visibility' | 'status' | 'is_featured'>>) {
  const { error } = await supabase.from('community_templates').update(patch).eq('id', id)
  if (error) fail(error)
}

export async function deleteCommunityTemplate(t: Pick<CommunityTemplate, 'id' | 'preview_path'>) {
  const { error } = await supabase.from('community_templates').delete().eq('id', t.id)
  if (error) fail(error)
  await supabase.storage.from('templates').remove([t.preview_path])
}

/** Creates a private copy in the caller's library; the original is never modified. */
export async function copyCommunityTemplate(id: string): Promise<string> {
  const { data, error } = await supabase.rpc('use_community_template', { p_template: id })
  if (error) fail(error)
  return data as string
}

export async function myFavoriteIds(): Promise<Set<string>> {
  const { data } = await supabase.from('template_favorites').select('template_id')
  return new Set((data ?? []).map((r) => r.template_id as string))
}

export async function toggleFavorite(templateId: string, on: boolean) {
  const user = await requireUser()
  const { error } = on
    ? await supabase.from('template_favorites').insert({ user_id: user.id, template_id: templateId })
    : await supabase.from('template_favorites').delete().eq('user_id', user.id).eq('template_id', templateId)
  if (error && error.code !== '23505') fail(error)
}

export async function listFavoriteTemplates(): Promise<CommunityTemplate[]> {
  const ids = [...(await myFavoriteIds())]
  if (!ids.length) return []
  const { data, error } = await supabase.from('community_feed').select('*').in('id', ids)
  if (error) fail(error)
  return (data ?? []) as CommunityTemplate[]
}

export async function reportTemplate(templateId: string, reason: string, details: string) {
  const user = await requireUser()
  const { error } = await supabase.from('template_reports').insert({ template_id: templateId, reporter_id: user.id, reason, details: details.slice(0, 500) })
  if (error?.code === '23505') throw new Error('You have already reported this template. Thank you!')
  if (error) fail(error)
}

export interface ReportRow {
  id: string; template_id: string; reporter_id: string; reason: string; details: string; status: string; created_at: string
  template: { id: string; name: string; status: string; preview_path: string; creator_id: string; report_count: number } | null
}
export async function listReports(status: 'open' | 'all' = 'open'): Promise<ReportRow[]> {
  let q = supabase.from('template_reports')
    .select('*, template:community_templates(id, name, status, preview_path, creator_id, report_count)')
    .order('created_at', { ascending: false }).limit(100)
  if (status === 'open') q = q.eq('status', 'open')
  const { data, error } = await q
  if (error) fail(error)
  return (data ?? []) as ReportRow[]
}
export async function resolveReport(id: string, status: 'dismissed' | 'actioned') {
  const { error } = await supabase.from('template_reports').update({ status }).eq('id', id)
  if (error) fail(error)
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------
export async function listMyRooms(): Promise<(Room & { member_count: number })[]> {
  const user = await requireUser()
  const { data, error } = await supabase.from('room_members').select('room:rooms(*, room_members(count))').eq('user_id', user.id)
  if (error) fail(error)
  return (data ?? [])
    .map((r) => (r as unknown as { room: Room & { room_members: { count: number }[] } }).room)
    .filter(Boolean)
    .map((r) => ({ ...r, member_count: r.room_members?.[0]?.count ?? 1 }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function createRoom(name: string): Promise<Room> {
  const user = await requireUser()
  const { data, error } = await supabase.from('rooms').insert({ owner_id: user.id, name: name.trim().slice(0, 60) || 'Our booth' }).select().single()
  if (error) fail(error)
  return data as Room
}

export async function getRoom(id: string): Promise<Room | null> {
  const { data, error } = await supabase.from('rooms').select('*').eq('id', id).maybeSingle()
  if (error) fail(error)
  return data as Room | null
}

export async function updateRoom(id: string, patch: Partial<Pick<Room, 'name' | 'is_locked' | 'members_can_upload'>>) {
  const { error } = await supabase.from('rooms').update(patch).eq('id', id)
  if (error) fail(error)
}

export async function resetInvite(roomId: string): Promise<string> {
  const { data, error } = await supabase.rpc('reset_room_invite', { p_room: roomId })
  if (error) fail(error)
  return data as string
}

export async function previewInvite(code: string) {
  const { data, error } = await supabase.rpc('preview_room_invite', { p_code: code })
  if (error) fail(error)
  return (data as { room_id: string; name: string; owner_name: string; member_count: number; is_locked: boolean; already_member: boolean }[])[0] ?? null
}

export async function joinRoom(code: string): Promise<string> {
  const { data, error } = await supabase.rpc('join_room', { p_code: code })
  if (error) fail(error)
  return data as string
}

export async function listMembers(roomId: string): Promise<RoomMember[]> {
  const { data, error } = await supabase.from('room_members')
    .select('*, profile:profiles(id, username, display_name, avatar_path)').eq('room_id', roomId).order('joined_at')
  if (error) fail(error)
  return (data ?? []) as RoomMember[]
}

export async function removeMember(roomId: string, userId: string) {
  const { error } = await supabase.from('room_members').delete().eq('room_id', roomId).eq('user_id', userId)
  if (error) fail(error)
}

export async function listRoomPhotos(roomId: string): Promise<RoomPhoto[]> {
  const { data, error } = await supabase.from('room_photos').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(300)
  if (error) fail(error)
  return (data ?? []) as RoomPhoto[]
}

export async function uploadRoomPhoto(roomId: string, source: Blob, caption = ''): Promise<RoomPhoto> {
  const user = await requireUser()
  const file = source instanceof File ? await prepareUpload(source) : await compressImage(source)
  const id = newId()
  const path = `${roomId}/${user.id}/${id}.jpg`
  const thumbPath = `${roomId}/${user.id}/${id}_thumb.jpg`
  const up = await supabase.storage.from('room-photos').upload(path, file.blob, { contentType: 'image/jpeg' })
  if (up.error) fail(up.error)
  const thumb = await compressImage(file.blob, 480, 'image/jpeg', 0.8)
  await supabase.storage.from('room-photos').upload(thumbPath, thumb.blob, { contentType: 'image/jpeg' })
  const { data, error } = await supabase.from('room_photos').insert({
    id, room_id: roomId, uploader_id: user.id, storage_path: path, thumb_path: thumbPath,
    width: file.width, height: file.height, caption: caption.slice(0, 120),
  }).select().single()
  if (error) {
    await supabase.storage.from('room-photos').remove([path, thumbPath])
    fail(error)
  }
  return data as RoomPhoto
}

export async function deleteRoomPhoto(p: RoomPhoto) {
  const { error } = await supabase.from('room_photos').delete().eq('id', p.id)
  if (error) fail(error)
  await supabase.storage.from('room-photos').remove([p.storage_path, p.thumb_path].filter(Boolean) as string[])
}

export async function deleteRoom(roomId: string) {
  const photos = await listRoomPhotos(roomId)
  const files = photos.flatMap((p) => [p.storage_path, p.thumb_path]).filter(Boolean) as string[]
  for (let i = 0; i < files.length; i += 100) await supabase.storage.from('room-photos').remove(files.slice(i, i + 100))
  const { error } = await supabase.from('rooms').delete().eq('id', roomId)
  if (error) fail(error)
}

// ---------------------------------------------------------------------------
// Share links + QR
// ---------------------------------------------------------------------------
export async function listShareLinks(filter?: { projectId?: string; roomId?: string }): Promise<SharedLink[]> {
  let q = supabase.from('shared_links').select('*').order('created_at', { ascending: false }).limit(100)
  if (filter?.projectId) q = q.eq('project_id', filter.projectId)
  if (filter?.roomId) q = q.eq('room_id', filter.roomId)
  const { data, error } = await q
  if (error) fail(error)
  return (data ?? []) as SharedLink[]
}

export async function createShareLink(input: {
  target: { type: 'project'; id: string } | { type: 'room'; id: string }
  access: 'public' | 'signed_in'; allowDownload: boolean; includePhotos: boolean; expiresInHours: number | null
}): Promise<SharedLink> {
  const user = await requireUser()
  const { data, error } = await supabase.from('shared_links').insert({
    owner_id: user.id,
    target_type: input.target.type,
    project_id: input.target.type === 'project' ? input.target.id : null,
    room_id: input.target.type === 'room' ? input.target.id : null,
    access: input.access, allow_download: input.allowDownload, include_photos: input.includePhotos,
    expires_at: input.expiresInHours ? new Date(Date.now() + input.expiresInHours * 3600_000).toISOString() : null,
  }).select().single()
  if (error) fail(error)
  return data as SharedLink
}

export async function revokeShareLink(id: string) {
  const { error } = await supabase.from('shared_links').update({ revoked_at: new Date().toISOString() }).eq('id', id)
  if (error) fail(error)
}

export async function deleteShareLink(id: string) {
  const { error } = await supabase.from('shared_links').delete().eq('id', id)
  if (error) fail(error)
}

export function shareUrl(token: string) {
  return `${window.location.origin}/s/${token}`
}
export function inviteUrl(code: string) {
  return `${window.location.origin}/join/${code}`
}

export interface SharedPayload {
  type: 'project' | 'room'
  title: string
  owner_name: string
  created_at: string
  allow_download: boolean
  expires_at: string | null
  image?: { url: string; download_url?: string; width?: number; height?: number }
  photos: { id: string; url: string; thumb_url: string; download_url?: string }[]
}

export async function fetchShared(token: string): Promise<SharedPayload> {
  const { data: s } = await supabase.auth.getSession()
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: ANON_KEY }
  if (s.session) headers.Authorization = `Bearer ${s.session.access_token}`
  const res = await fetch(`${FUNCTIONS_URL}/share`, { method: 'POST', headers, body: JSON.stringify({ token }) })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(body.error ?? 'This link is not available'), { code: body.code, status: res.status })
  return body as SharedPayload
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------
export async function uploadAvatar(file: File): Promise<string> {
  const user = await requireUser()
  const img = await prepareUpload(file)
  const small = await compressImage(img.blob, 512, 'image/jpeg', 0.88)
  const path = `${user.id}/avatar-${Date.now()}.jpg`
  const up = await supabase.storage.from('avatars').upload(path, small.blob, { contentType: 'image/jpeg' })
  if (up.error) fail(up.error)
  const { data: prev } = await supabase.from('profiles').select('avatar_path').eq('id', user.id).single()
  const { error } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', user.id)
  if (error) fail(error)
  if (prev?.avatar_path) await supabase.storage.from('avatars').remove([prev.avatar_path])
  return path
}

export function avatarUrl(path: string | null | undefined) {
  return path ? supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl : null
}

export async function deleteAccount() {
  const { data: s } = await supabase.auth.getSession()
  if (!s.session) throw new Error('Please sign in again')
  const res = await fetch(`${FUNCTIONS_URL}/delete-account`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.session.access_token}`, apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: true }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? 'Could not delete account')
  // the caller signs out through useAuth().signOut, which also sends the page home
}

export async function storageStats() {
  const [projects, photos, templates, links] = await Promise.all([
    supabase.from('photo_projects').select('id', { count: 'exact', head: true }),
    supabase.from('photos').select('id', { count: 'exact', head: true }),
    supabase.from('custom_templates').select('id', { count: 'exact', head: true }),
    supabase.from('shared_links').select('id', { count: 'exact', head: true }).is('revoked_at', null),
  ])
  return { projects: projects.count ?? 0, photos: photos.count ?? 0, templates: templates.count ?? 0, links: links.count ?? 0 }
}

/** Delete saved photos that no creation uses any more. */
export async function deleteUnusedPhotos(): Promise<number> {
  const { data, error } = await supabase.from('photos').select('id, storage_path, thumb_path').is('project_id', null).limit(500)
  if (error) fail(error)
  if (!data?.length) return 0
  // never remove a photo still referenced by a template background
  const templates = await listTemplates()
  const used = new Set(templates.flatMap((t) => collectRefs(t.design).map(refKey)))
  const victims = data.filter((p) => !used.has(`photos/${p.storage_path}`))
  if (!victims.length) return 0
  await supabase.from('photos').delete().in('id', victims.map((v) => v.id))
  await supabase.storage.from('photos').remove(victims.flatMap((v) => [v.storage_path, v.thumb_path]).filter(Boolean) as string[])
  return victims.length
}
