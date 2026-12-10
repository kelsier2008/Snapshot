// Applies supabase/migrations/*.sql to the hosted database during a Vercel build.
//
// Uses the connection string the Vercel ⇄ Supabase integration provides (POSTGRES_URL_NON_POOLING,
// falling back to POSTGRES_URL). Each migration runs once, in its own transaction, and is recorded in
// supabase_migrations.schema_migrations — the same table the Supabase CLI uses — so `supabase db push`
// and this script never apply a migration twice. Without a connection string (local builds) it does nothing.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import pg from 'pg'

const dir = join(import.meta.dirname, '..', 'supabase', 'migrations')
const candidates = [process.env.SNAPROOM_DATABASE_URL, process.env.POSTGRES_URL_NON_POOLING, process.env.POSTGRES_URL].filter(Boolean)

if (!candidates.length) {
  console.log('[migrate] No database connection string set — skipping (fine for local builds).')
  process.exit(0)
}

function clientFor(conn) {
  const u = new URL(conn)
  const local = ['127.0.0.1', 'localhost'].includes(u.hostname)
  // Supabase requires TLS. Its certificates are issued by Supabase's own CA, which Node does not
  // ship, so the channel is encrypted without CA verification for this build-time connection.
  u.searchParams.delete('sslmode'); u.searchParams.delete('supa'); u.searchParams.delete('pgbouncer')
  return new pg.Client({ connectionString: u.toString(), ssl: local ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 15000 })
}

let client
for (const conn of candidates) {
  const c = clientFor(conn)
  try { await c.connect(); client = c; break }
  catch (e) { console.warn(`[migrate] Could not connect with one connection string (${e.code ?? e.message}); trying the next.`) }
}
if (!client) {
  console.error('[migrate] Could not reach the database. Check that the Supabase integration is connected to this Vercel project.')
  process.exit(1)
}

try {
  await client.query(`create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`)
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  let applied = 0
  for (const f of files) {
    const [version, ...rest] = f.replace(/\.sql$/, '').split('_')
    try {
      await client.query('begin')
      // transaction-scoped lock: safe through connection poolers, released on commit/rollback
      await client.query('select pg_advisory_xact_lock(727001)')
      const seen = await client.query('select 1 from supabase_migrations.schema_migrations where version = $1', [version])
      if (seen.rowCount) { await client.query('commit'); continue }
      console.log(`[migrate] Applying ${f}`)
      const sql = await readFile(join(dir, f), 'utf8')
      await client.query(sql)
      await client.query('insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)', [version, rest.join('_'), [sql]])
      await client.query('commit')
      applied++
    } catch (e) {
      await client.query('rollback').catch(() => {})
      console.error(`[migrate] ${f} failed: ${e.message}`)
      process.exit(1)
    }
  }
  console.log(applied ? `[migrate] Applied ${applied} migration(s).` : '[migrate] Database is up to date.')
} finally {
  await client.end().catch(() => {})
}
