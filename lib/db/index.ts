import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

// Server only: DATABASE_URL holds the database credentials and must never
// be bundled into browser code. Fail loudly if this is ever imported from
// a client component.
if (typeof window !== 'undefined') {
  throw new Error('lib/db is server-only')
}

// Pool tuning for many players at once: Postgres has a low default
// connection limit, so keep our pool bounded and fail fast when it is
// saturated instead of queueing forever. PG_POOL_MAX can raise it on a
// bigger database plan (one server instance opens at most this many).
//
// On Vercel every serverless instance creates its own pool, so the default
// is 2 connections there (not 10): a burst of cold instances otherwise
// exhausts the database's connection limit ("too many clients already"),
// which shows up as 500 errors. Raise PG_POOL_MAX once you use a pooler.
const poolMax = Number(process.env.PG_POOL_MAX ?? (process.env.VERCEL ? 2 : 10));
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number.isFinite(poolMax) && poolMax > 0 ? Math.floor(poolMax) : 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 15_000,
})
// A dead idle connection (database restart, network blip) otherwise throws
// an unhandled 'error' event and crashes the whole Node process. Log it
// and let the pool replace the connection instead.
pool.on("error", (err) => {
  console.warn("[db] idle connection error:", err.message);
});

export const db = drizzle(pool, { schema })
