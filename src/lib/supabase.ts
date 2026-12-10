import { createClient } from '@supabase/supabase-js'
import { authStorage } from './remember'

// VITE_* for local / manual setup; NEXT_PUBLIC_* are set automatically by the Vercel ⇄ Supabase integration.
const env = import.meta.env as Record<string, string | undefined>
const url = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const key = env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

export const isConfigured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: authStorage },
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
  if (/Email not confirmed/i.test(msg)) return 'Please confirm your email first — open the link we sent you.'
  // Supabase's built-in mailer only delivers to the project team's own addresses; anything else
  // fails until the site owner sets up SMTP or turns off "Confirm email".
  if (e.code === 'email_address_not_authorized' || /email address .*not authorized|error sending (confirmation|recovery|magic link)/i.test(msg)) {
    return 'This site can’t send emails to that address yet. Please let the site owner know (they need to set up email sending in Supabase).'
  }
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Could not reach the server. Check your connection.'
  return msg
}
