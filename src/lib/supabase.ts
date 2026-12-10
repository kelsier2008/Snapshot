import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  realtime: { params: { eventsPerSecond: 10 } },
})

export const FUNCTIONS_URL = `${url ?? ''}/functions/v1`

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
