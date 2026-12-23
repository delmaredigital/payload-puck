/**
 * The rule from the docs (Draft system) for a role that may only save drafts,
 * on every way such a user could change the live page.
 */

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, Forbidden, getPayload, handleEndpoints, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createPuckPlugin } from '../../src/plugin/index.js'

const pages = 'pages' as never
let config: SanitizedConfig
let payload: Payload
const headers: Record<string, Record<string, string>> = {}

beforeAll(async () => {
  config = await buildConfig({
    secret: 'drafts-only-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [{ name: 'role', type: 'text' }] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
    ],
    plugins: [
      createPuckPlugin({
        access: {
          update: ({ req: { user }, data }) =>
            Boolean(user) && (data?._status !== 'published' || (user as { role?: string }).role === 'publisher'),
        },
        collectionOverrides: {
          hooks: {
            beforeOperation: [
              ({ args, operation, req }) => {
                const changesPage = operation === 'update' || operation === 'restoreVersion'
                if (changesPage && !args.overrideAccess && !args.draft && (req.user as { role?: string } | null)?.role !== 'publisher') {
                  throw new Forbidden(req.t)
                }
              },
            ],
          },
        },
      }),
    ],
  })
  payload = await getPayload({ config })
  for (const role of ['writer', 'publisher']) {
    const account = { email: `${role}@example.com`, password: 'a-long-password' }
    await payload.create({ overrideAccess: true, collection: 'users', data: { ...account, role } as never })
    headers[role] = { 'Content-Type': 'application/json', Authorization: `JWT ${(await payload.login({ collection: 'users', data: account })).token}` }
  }
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

let count = 0
async function send(role: string, method: string, path: string, body?: object) {
  const slug = `page-${++count}`
  const { id } = await payload.create({ overrideAccess: true, collection: pages, data: { title: 'Live', slug, _status: 'published' } as never }) as { id: string }
  const { docs } = await payload.findVersions({ overrideAccess: true, collection: pages, where: { parent: { equals: id } } })
  const url = `http://localhost/api${path.replace('ID', id).replace('VERSION', docs[0].id)}`
  const { status } = await handleEndpoints({ config, request: new Request(url, { method, headers: headers[role], ...(body && { body: JSON.stringify(body).replace('VERSION', docs[0].id) }) }) })
  const { title, _status } = await payload.findByID({ overrideAccess: true, collection: pages, id }) as unknown as Record<string, unknown>
  return { status, untouched: title === 'Live' && _status === 'published' }
}

const draft = { title: 'New', _status: 'draft' }

it.each([
  ['a draft in the editor', 'PATCH', '/puck/pages/ID', draft],
  ['a draft in the admin panel', 'PATCH', '/pages/ID?draft=true', draft],
  ['an autosave', 'PATCH', '/pages/ID?draft=true&autosave=true', draft],
  ['an older version as a draft', 'POST', '/pages/versions/VERSION?draft=true', undefined],
  ['an older version restored in the editor', 'POST', '/puck/pages/ID/restore', { versionId: 'VERSION' }],
])('a writer may save %s', async (_, method, path, body) => {
  expect(await send('writer', method, path, body)).toEqual({ status: 200, untouched: true })
})

it.each([
  ['unpublish in the editor', 'PATCH', '/puck/pages/ID', { _status: 'draft', unpublish: true }],
  ['unpublish in the admin panel', 'PATCH', '/pages/ID?unpublishAllLocales=true', { _status: 'draft' }],
  ['unpublish through the API', 'PATCH', '/pages/ID', { _status: 'draft' }],
  ['unpublish many pages', 'PATCH', '/pages?where[id][equals]=ID', { _status: 'draft' }],
  ['change the live page', 'PATCH', '/pages/ID', { title: 'New' }],
  ['publish', 'PATCH', '/puck/pages/ID', { title: 'New', _status: 'published' }],
])('only a publisher may %s', async (_, method, path, body) => {
  expect(await send('writer', method, path, body)).toEqual({ status: 403, untouched: true })
  expect(await send('publisher', method, path, body)).toEqual({ status: 200, untouched: false })
})
