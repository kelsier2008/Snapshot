// Serves the Vercel Functions in api/ locally the way Vercel invokes them
// (named GET/POST/OPTIONS exports receiving a Web Request), for tests without the Vercel CLI.
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/serve-api.mjs [port] [staticDir]
// With staticDir (e.g. dist) it also serves the built site with the SPA fallback from vercel.json,
// i.e. a local stand-in for a Vercel production deployment.
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const port = Number(process.argv[2] ?? 3999)
const staticDir = process.argv[3]
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png' }
async function serveStatic(pathname, res) {
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '')
  for (const file of [join(staticDir, safe), join(staticDir, 'index.html')]) {
    try {
      const data = await readFile(file)
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(data)
      return
    } catch { /* fall through to SPA index */ }
  }
  res.writeHead(404).end()
}
const routes = {
  '/api/share': await import('../api/share.js'),
  '/api/delete-account': await import('../api/delete-account.js'),
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  const mod = routes[url.pathname]
  if (!mod && staticDir && !url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res)
  const fn = mod?.[req.method]
  if (!fn) { res.writeHead(mod ? 405 : 404).end(); return }
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req)
  const request = new Request(url, { method: req.method, headers: req.headers, body, duplex: 'half' })
  const response = await fn(request)
  res.writeHead(response.status, Object.fromEntries(response.headers))
  if (response.body) Readable.fromWeb(response.body).pipe(res)
  else res.end()
}).listen(port, () => console.log(`api on http://localhost:${port}/api`))
