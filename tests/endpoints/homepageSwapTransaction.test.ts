/**
 * A homepage swap through the route factory on a database with transactions. The
 * previous homepage is unset first there, and a failure undoes that. The order on
 * a database without them is tested in `liveChanges.test.ts`.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { NextRequest } from 'next/server'
import { buildConfig, getPayload, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createPuckPlugin } from '../../src/plugin/index.js'
import { testDatabase } from '../database.js'

type Doc = { id: number; isHomepage?: boolean }

let config: SanitizedConfig
let payload: Payload
/** A real one: Payload 4 stores who changed a page. */
let user: object
let count = 0
/** The pages written, in order. */
let written: number[] = []
// In memory, SQLite loses its tables when a transaction starts
const folder = mkdtempSync(join(tmpdir(), 'puck-swap-'))

beforeAll(async () => {
  config = await buildConfig({
    secret: 'swap-transaction-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: process.env.POSTGRES_URL ? await testDatabase() : sqliteAdapter({ client: { url: `file:${folder}/test.db` }, transactionOptions: {} }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
    ],
    plugins: [
      createPuckPlugin({
        access: { read: () => true, update: () => true },
        additionalFields: [{ name: 'must', type: 'text', required: true }],
        collectionOverrides: { hooks: { afterChange: [({ doc }) => { written.push(doc.id) }] } },
      }),
    ],
  })
  payload = await getPayload({ config })
  const account = await payload.create({ overrideAccess: true, collection: 'users', data: { email: 'a@example.com', password: 'a-long-password' } } as never)
  user = { ...(account as object), collection: 'users' }
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
  rmSync(folder, { recursive: true, force: true })
})

async function page(data: object = {}): Promise<number> {
  const slug = `page-${++count}`
  const doc = await payload.create({ overrideAccess: true, collection: 'pages', data: { title: slug, slug, must: 'x', _status: 'published', ...data } } as never)
  return (doc as unknown as Doc).id
}

async function homepages(): Promise<number[]> {
  const { docs } = await payload.find({ overrideAccess: true, collection: 'pages', where: { isHomepage: { equals: true } }, depth: 0 } as never)
  return (docs as unknown as Doc[]).map(({ id }) => id)
}

async function swap(id: number): Promise<number> {
  const { PATCH } = createPuckApiRoutesWithId({
    collection: 'pages',
    payloadConfig: Promise.resolve(config),
    auth: { authenticate: async () => ({ authenticated: true, user: user as never }) },
  })
  const body = JSON.stringify({ isHomepage: true, swapHomepage: true, _status: 'published' })
  return (await PATCH(new NextRequest('http://localhost/', { method: 'PATCH', body }), { params: Promise.resolve({ id: String(id) }) })).status
}

beforeEach(async () => {
  await payload.delete({ overrideAccess: true, collection: 'pages', where: { id: { exists: true } } } as never)
})

it('unsets the previous homepage before it saves the new one', async () => {
  const [home, next] = [await page({ isHomepage: true }), await page()]
  written = []
  expect(await swap(next)).toBe(200)
  expect(written).toEqual([home, next])
  expect(await homepages()).toEqual([next])
})

it('puts the previous homepage back when the new one cannot be saved', async () => {
  const home = await page({ isHomepage: true })
  const next = await page()
  await payload.update({ overrideAccess: true, collection: 'pages', id: next, draft: true, data: { must: null, _status: 'draft' } } as never)
  written = []
  expect(await swap(next)).toBe(400)
  expect(written).toEqual([home])
  expect(await homepages()).toEqual([home])
})

// SQLite has one writer at a time, so it refuses the second transaction itself.
it.runIf(process.env.POSTGRES_URL)('leaves one homepage when two pages replace it at the same moment', async () => {
  for (let round = 0; round < 5; round++) {
    await page({ isHomepage: true })
    const rivals = [await page(), await page()]
    const statuses = await Promise.all(rivals.map(swap))
    // Both succeed if one is done before the other starts, and then the later one is the homepage
    expect([[200, 200], [200, 400]]).toContainEqual([...statuses].sort())
    const home = await homepages()
    expect(home).toHaveLength(1)
    expect(statuses[rivals.indexOf(home[0])]).toBe(200)
    await payload.delete({ overrideAccess: true, collection: 'pages', where: { id: { exists: true } } } as never)
  }
})
