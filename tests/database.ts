/**
 * A new, empty database for one test site: SQLite in memory, or Postgres when
 * `POSTGRES_URL` is set (`pnpm test:postgres`, which starts its own server).
 */

import { randomUUID } from 'node:crypto'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import type { Config } from 'payload'

// Payload creates tables once per process. Several sites here share one, each with its own database.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'

export async function testDatabase(idType?: 'uuid'): Promise<Config['db']> {
  const ids = idType && { idType }
  const server = process.env.POSTGRES_URL
  if (!server) return sqliteAdapter({ client: { url: ':memory:' }, ...ids })
  const { postgresAdapter } = await import('@payloadcms/db-postgres')
  // The adapter creates the database.
  return postgresAdapter({ pool: { connectionString: `${server}/test_${randomUUID().replaceAll('-', '')}` }, ...ids })
}
