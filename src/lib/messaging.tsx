/**
 * Realtime plumbing for the Message Booth.
 *
 *  - MessagingProvider (app-wide, signed-in only): presence heartbeat, the private
 *    "user:<id>" inbox channel, unread chat / notification counts.
 *  - useConversationChannel: the private "conv:<id>" channel of one conversation.
 *
 * The database only broadcasts ids ("message 123 changed"); clients re-read the rows
 * through Row Level Security, so a broadcast can never leak content. Because a
 * broadcast can be missed (sleeping laptop, flaky network), every consumer also
 * re-syncs when the channel reconnects, when the tab becomes visible, and on a slow poll.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { heartbeat, listConversations, unreadNotificationCount, type ConversationSummary } from './messages'
import { pendingRequestCount } from './friends'

const HEARTBEAT_MS = 45_000
const POLL_MS = 60_000

type InboxListener = (e: { kind: 'inbox' | 'notification' | 'friends'; conversationId?: string }) => void

interface MessagingState {
  conversations: ConversationSummary[] | null
  unreadChats: number
  unreadNotifications: number
  /** Friend requests waiting for an answer. */
  pendingRequests: number
  refresh: () => Promise<void>
  refreshFriends: () => Promise<void>
  refreshNotifications: () => Promise<void>
  subscribe: (fn: InboxListener) => () => void
  /** The conversation open on screen (so its own messages don't count as unread). */
  setActiveConversation: (id: string | null) => void
}

const Ctx = createContext<MessagingState | null>(null)

export function MessagingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const uid = user?.id ?? null
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null)
  const [unreadNotifications, setUnreadNotifications] = useState(0)
  const [pendingRequests, setPendingRequests] = useState(0)
  const listeners = useRef(new Set<InboxListener>())
  const active = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(async () => {
    if (!uid) return
    try { setConversations(await listConversations()) } catch { /* offline — keep what we have */ }
  }, [uid])
  const refreshNotifications = useCallback(async () => {
    if (!uid) return
    setUnreadNotifications(await unreadNotificationCount())
  }, [uid])
  const refreshFriends = useCallback(async () => {
    if (!uid) return
    setPendingRequests(await pendingRequestCount().catch(() => 0))
  }, [uid])

  // coalesce bursts of inbox events into one refetch
  const scheduleRefresh = useCallback(() => {
    if (timer.current) return
    timer.current = setTimeout(() => { timer.current = null; refresh() }, 250)
  }, [refresh])

  useEffect(() => {
    if (!uid) { setConversations(null); setUnreadNotifications(0); setPendingRequests(0); return }
    let alive = true
    refresh(); refreshNotifications(); refreshFriends()
    heartbeat().catch(() => {})

    const ch: RealtimeChannel = supabase.channel(`user:${uid}`, { config: { private: true } })
    ch.on('broadcast', { event: 'inbox' }, ({ payload }) => {
      scheduleRefresh()
      listeners.current.forEach((fn) => fn({ kind: 'inbox', conversationId: payload?.conversation_id }))
    })
    ch.on('broadcast', { event: 'notification' }, () => {
      refreshNotifications()
      listeners.current.forEach((fn) => fn({ kind: 'notification' }))
    })
    // a friendship, request, block or pin changed — on this device or another one
    ch.on('broadcast', { event: 'friends' }, () => {
      refreshFriends()
      listeners.current.forEach((fn) => fn({ kind: 'friends' }))
    })
    let wasDown = false
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED' && wasDown) {
        refresh(); refreshNotifications(); refreshFriends()
        listeners.current.forEach((fn) => fn({ kind: 'friends' }))
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') wasDown = true
    })

    const beat = setInterval(() => { if (!document.hidden) heartbeat().catch(() => {}) }, HEARTBEAT_MS)
    // time capsules become visible by the database clock, without any event: poll gently
    const poll = setInterval(() => { if (!document.hidden) { refresh(); refreshNotifications(); refreshFriends() } }, POLL_MS)
    const onVisible = () => {
      if (document.hidden || !alive) return
      heartbeat().catch(() => {})
      refresh(); refreshNotifications(); refreshFriends()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      alive = false
      clearInterval(beat); clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      supabase.removeChannel(ch)
    }
  }, [uid, refresh, refreshNotifications, refreshFriends, scheduleRefresh])

  // stable identities: consumers use these in effect dependencies
  const subscribe = useCallback((fn: InboxListener) => { listeners.current.add(fn); return () => { listeners.current.delete(fn) } }, [])
  const setActiveConversation = useCallback((id: string | null) => { active.current = id }, [])

  const value = useMemo<MessagingState>(() => {
    const list = conversations ?? []
    const unreadChats = list.filter((c) => c.id !== active.current && !c.muted && (c.my_status === 'invited' || c.unread_count > 0)).length
    return { conversations, unreadChats, unreadNotifications, pendingRequests, refresh, refreshNotifications, refreshFriends, subscribe, setActiveConversation }
  }, [conversations, unreadNotifications, pendingRequests, refresh, refreshNotifications, refreshFriends, subscribe, setActiveConversation])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useMessaging() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useMessaging must be used inside MessagingProvider')
  return c
}

// ---------------------------------------------------------------------------
// One conversation's channel
// ---------------------------------------------------------------------------
export interface ConversationEvents {
  onMessage?: (messageId: string, op: string) => void
  onReaction?: (messageId: string) => void
  onRead?: (userId: string, lastReadAt: string) => void
  onTyping?: (userId: string, name: string) => void
  onLetterOpen?: (messageId: string, userId: string) => void
  onWall?: () => void
  onDaily?: () => void
  onStreak?: () => void
  onMembers?: () => void
  /** Group name or picture changed. */
  onConversation?: () => void
  /** Called after a reconnect or when the tab wakes up: refetch whatever might have been missed. */
  onResync?: () => void
}

const TYPING_THROTTLE_MS = 2500

export function useConversationChannel(conversationId: string | null, me: { id: string; name: string } | null, events: ConversationEvents) {
  const ref = useRef(events)
  useEffect(() => { ref.current = events })
  const channel = useRef<RealtimeChannel | null>(null)
  const lastTyping = useRef(0)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!conversationId || !me) return
    const ch = supabase.channel(`conv:${conversationId}`, { config: { private: true, broadcast: { self: false } } })
    ch.on('broadcast', { event: 'message' }, ({ payload }) => ref.current.onMessage?.(payload?.message_id, payload?.op))
    ch.on('broadcast', { event: 'reaction' }, ({ payload }) => ref.current.onReaction?.(payload?.message_id))
    ch.on('broadcast', { event: 'read' }, ({ payload }) => ref.current.onRead?.(payload?.user_id, payload?.last_read_at))
    ch.on('broadcast', { event: 'letter_open' }, ({ payload }) => ref.current.onLetterOpen?.(payload?.message_id, payload?.user_id))
    ch.on('broadcast', { event: 'wall' }, () => ref.current.onWall?.())
    ch.on('broadcast', { event: 'daily' }, () => ref.current.onDaily?.())
    ch.on('broadcast', { event: 'streak' }, () => ref.current.onStreak?.())
    ch.on('broadcast', { event: 'members' }, () => ref.current.onMembers?.())
    ch.on('broadcast', { event: 'conversation' }, () => ref.current.onConversation?.())
    ch.on('broadcast', { event: 'typing' }, ({ payload }) => {
      // typing is sent by clients, so never trust it for anything but this hint
      if (typeof payload?.user_id === 'string' && payload.user_id !== me.id) ref.current.onTyping?.(payload.user_id, String(payload.name ?? '').slice(0, 40))
    })
    let wasDown = false
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setConnected(true)
        if (wasDown) ref.current.onResync?.()
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { wasDown = true; setConnected(false) }
    })
    channel.current = ch

    const onVisible = () => { if (!document.hidden) ref.current.onResync?.() }
    document.addEventListener('visibilitychange', onVisible)
    // a slow safety net for anything a broadcast didn't carry
    const poll = setInterval(() => { if (!document.hidden) ref.current.onResync?.() }, 30_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(poll)
      supabase.removeChannel(ch)
      channel.current = null
      setConnected(false)
    }
  }, [conversationId, me?.id])

  const sendTyping = useCallback(() => {
    const now = Date.now()
    if (!channel.current || !me || now - lastTyping.current < TYPING_THROTTLE_MS) return
    lastTyping.current = now
    channel.current.send({ type: 'broadcast', event: 'typing', payload: { user_id: me.id, name: me.name } }).catch(() => {})
  }, [me])

  return { sendTyping, connected }
}

/** Who is typing right now (entries expire a few seconds after the last ping). */
export function useTypingList() {
  const [typing, setTyping] = useState<Record<string, { name: string; at: number }>>({})
  useEffect(() => {
    const t = setInterval(() => {
      setTyping((cur) => {
        const now = Date.now()
        const next = Object.fromEntries(Object.entries(cur).filter(([, v]) => now - v.at < 4500))
        return Object.keys(next).length === Object.keys(cur).length ? cur : next
      })
    }, 1000)
    return () => clearInterval(t)
  }, [])
  const ping = useCallback((userId: string, name: string) => setTyping((cur) => ({ ...cur, [userId]: { name, at: Date.now() } })), [])
  const stop = useCallback((userId: string) => setTyping((cur) => {
    if (!cur[userId]) return cur
    const next = { ...cur }; delete next[userId]; return next
  }), [])
  return { typing, ping, stop }
}
