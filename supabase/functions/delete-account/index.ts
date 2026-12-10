// Account deletion — logic in ../_shared/handlers.js (also served by Vercel at /api/delete-account).
import { handlers } from '../_shared/env.ts'

Deno.serve((req) => handlers.deleteAccount(req))
