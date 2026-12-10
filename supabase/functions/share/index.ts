// Share links / QR codes — logic in ../_shared/handlers.js (also served by Vercel at /api/share).
import { handlers } from '../_shared/env.ts'

Deno.serve((req) => handlers.share(req))
