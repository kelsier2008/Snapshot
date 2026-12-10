import { createClient } from '@supabase/supabase-js'

// VITE_* for local / manual setup; NEXT_PUBLIC_* are set automatically by the Vercel ⇄ Supabase integration.
const env = import.meta.env as Record<string, string | undefined>
const url = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const key = env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

export const isConfigured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  realtime: { params: { eventsPerSecond: 10 } },
})

/** Public (anon / publishable) key — safe in the browser; access is enforced by RLS. */
export const ANON_KEY = key ?? ''

/**
 * Where the share / delete-account functions live: on Vercel they are Vercel Functions under
 * /api (no Supabase CLI deploy needed); elsewhere they are Supabase Edge Functions.
 */
export const FUNCTIONS_URL = env.VITE_FUNCTIONS_URL || (__SNAPROOM_ON_VERCEL__ ? '/api' : `${url ?? ''}/functions/v1`)

/** Turns Supabase / Postgres errors into short human messages. */
export function errorMessage(err: unknown): string {
  if (!err) return 'Something went wrong'
  if (typeof err === 'string') return err
  const e = err as { message?: string; code?: string; error_description?: string }
  const msg = e.message ?? e.error_description ?? 'Something went wrong'
  if (e.code === 'P0429' || /rate limit/i.test(msg)) return 'You are doing that a lot — please wait a little and try again.'
  if (/row-level security/i.test(msg)) return 'You do not have permission to do that.'
  if (/Invalid login credentials/i.test(msg)) return 'That email and password do not match.'
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Could not reach the server. Check your connection.'
  return msg
}
