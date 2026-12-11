import type { DesignDoc } from './design'

export interface Profile {
  id: string
  username: string | null
  display_name: string
  avatar_path: string | null
  bio: string
  is_admin: boolean
  created_at: string
  /** Public SNAPROOM ID, e.g. K7Q29XZM — set by the server, never edited. */
  snap_id: string
}

export type ProjectKind = 'strip' | 'custom' | 'room'

export interface PhotoProject {
  id: string
  owner_id: string
  title: string
  kind: ProjectKind
  theme_id: string | null
  room_id: string | null
  design: DesignDoc
  photo_count: number
  export_path: string | null
  thumb_path: string | null
  is_favorite: boolean
  /** Shown on the owner's profile to people who can see it (off by default). */
  on_profile?: boolean
  created_at: string
  updated_at: string
}

export interface PhotoRow {
  id: string
  owner_id: string
  project_id: string | null
  storage_path: string
  thumb_path: string | null
  width: number | null
  height: number | null
  source: 'camera' | 'upload'
  created_at: string
}

export interface CustomTemplate {
  id: string
  owner_id: string
  name: string
  description: string
  category: string
  design: DesignDoc
  preview_path: string | null
  source_community_id: string | null
  created_at: string
  updated_at: string
}

export const COMMUNITY_CATEGORIES = [
  'korean', 'vintage', 'retro', 'minimalist', 'friendship', 'birthday',
  'romantic', 'scrapbook', 'film', 'seasonal', 'custom',
] as const
export type CommunityCategory = (typeof COMMUNITY_CATEGORIES)[number]

export interface CommunityTemplate {
  id: string
  name: string
  description: string
  category: CommunityCategory
  preview_path: string
  is_featured: boolean
  use_count: number
  favorite_count: number
  published_at: string
  creator_id: string
  visibility: 'public' | 'unlisted'
  status: 'published' | 'hidden' | 'removed'
  design: DesignDoc
  creator_username: string | null
  creator_name: string
  creator_avatar_path: string | null
  trending_score: number
}

export interface Room {
  id: string
  owner_id: string
  name: string
  invite_code: string
  is_locked: boolean
  members_can_upload: boolean
  max_members: number
  created_at: string
}

export interface RoomMember {
  room_id: string
  user_id: string
  role: 'owner' | 'member'
  joined_at: string
  profile?: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_path'>
}

export interface RoomPhoto {
  id: string
  room_id: string
  uploader_id: string
  storage_path: string
  thumb_path: string | null
  width: number | null
  height: number | null
  caption: string
  created_at: string
}

export interface SharedLink {
  id: string
  owner_id: string
  token: string
  target_type: 'project' | 'room'
  project_id: string | null
  room_id: string | null
  access: 'public' | 'signed_in'
  allow_download: boolean
  include_photos: boolean
  expires_at: string | null
  revoked_at: string | null
  view_count: number
  created_at: string
}

export interface SignatureStyleRow {
  id: string
  owner_id: string
  name: string
  style: Record<string, unknown>
  created_at: string
}
