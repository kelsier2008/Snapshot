import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Profile } from './types'

interface AuthState {
  session: Session | null
  user: User | null
  profile: Profile | null
  loading: boolean
  recovering: boolean
  /** True after this tab chose to log out, until someone signs in again (an expired session leaves it false). */
  signedOut: boolean
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovering, setRecovering] = useState(false)
  const [signedOut, setSignedOut] = useState(false)

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) return setProfile(null)
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
    setProfile((data as Profile) ?? null)
  }, [])

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return
      setSession(data.session)
      await loadProfile(data.session?.user.id)
      if (active) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      setSession(next)
      if (next) setSignedOut(false)
      // defer DB calls out of the auth callback (supabase-js recommendation)
      setTimeout(() => loadProfile(next?.user.id), 0)
    })
    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading,
      recovering,
      signedOut,
      refreshProfile: () => loadProfile(session?.user.id),
      signOut: async () => {
        // set first, so pages behind RequireAuth go home instead of asking to log in again
        setSignedOut(true)
        await supabase.auth.signOut()
        setProfile(null)
      },
    }),
    [session, profile, loading, recovering, signedOut, loadProfile],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export function displayName(p: Pick<Profile, 'display_name' | 'username'> | null | undefined) {
  if (!p) return 'Someone'
  return p.display_name?.trim() || p.username || 'Someone'
}
