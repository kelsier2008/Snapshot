// Vercel Functions entry for the shared handlers (files starting with "_" are not routes).
// Reads the variables the Vercel ⇄ Supabase integration sets automatically.
import { createHandlers } from '../supabase/functions/_shared/handlers.js'

export const handlers = createHandlers({
  supabaseUrl: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY,
  allowedOrigins: process.env.ALLOWED_ORIGINS,
  shareUrl: (url) => `${url.origin}/api/share`,
})
