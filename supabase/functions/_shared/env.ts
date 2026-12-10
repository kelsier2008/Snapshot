// Deno (Supabase Edge Functions) entry for the shared handlers.
import { createHandlers } from './handlers.js'

export const handlers = createHandlers({
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  allowedOrigins: Deno.env.get('ALLOWED_ORIGINS'),
  shareUrl: (url: URL) => `${Deno.env.get('SNAPROOM_FUNCTIONS_URL') ?? `${url.origin}/functions/v1`}/share`,
})
