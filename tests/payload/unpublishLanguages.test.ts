/**
 * Payload 4 keeps a status per language when a collection has drafts and
 * localized fields. Unpublish is about the page, so it covers every language.
 */

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createPuckPlugin } from '../../src/plugin/index.js'

let config: SanitizedConfig
let payload: Payload
let headers: Record<string, string>

const send = (path: string, init: RequestInit = {}) => handleEndpoints({ config, request: new Request(`http://localhost/api${path}`, init) })

/** The titles a visitor gets, in English and Spanish. */
async function visitor(id: string) {
  const titles = []
  for (const locale of ['en', 'es']) {
    const response = await send(`/pages/${id}?locale=${locale}&fallback-locale=none`)
    titles.push(response.status === 200 ? (await response.json()).summary : null)
  }
  return titles
}

async function publishedInBoth(slug: string) {
  const { id } = await payload.create({ overrideAccess: true, collection: 'pages', draft: true, data: { title: slug, slug } as never })
  for (const [locale, summary] of [['en', 'Hello'], ['es', 'Hola']] as const) {
    const response = await send(`/puck/pages/${id}?locale=${locale}`, { method: 'PATCH', headers, body: JSON.stringify({ summary, _status: 'published' }) })
    expect(response.status).toBe(200)
  }
  expect(await visitor(id as string)).toEqual(['Hello', 'Hola'])
  return id as string
}

beforeAll(async () => {
  config = await buildConfig({
    secret: 'unpublish-languages-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    localization: { locales: ['en', 'es'], defaultLocale: 'en' },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
    ],
    plugins: [
      createPuckPlugin({
        access: { update: ({ req }) => Boolean(req.user) },
        additionalFields: [{ name: 'summary', type: 'text', localized: true }],
      }),
    ],
  })
  payload = await getPayload({ config })
  const account = { email: 'admin@example.com', password: 'a-long-password' }
  await payload.create({ overrideAccess: true, collection: 'users', data: account as never })
  headers = { 'Content-Type': 'application/json', Authorization: `JWT ${(await payload.login({ collection: 'users', data: account })).token}` }
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

const editor = { _status: 'draft', unpublish: true }
const olderEditor = { _status: 'draft' }

it.each([['the editor', editor], ['an editor from before the update', olderEditor]])('the endpoint unpublishes every language for %s', async (_, body) => {
  const id = await publishedInBoth(`endpoint-${Object.keys(body).length}`)
  expect((await send(`/puck/pages/${id}`, { method: 'PATCH', headers, body: JSON.stringify(body) })).status).toBe(200)
  expect(await visitor(id)).toEqual([null, null])
})

async function factoryPatch(id: string, body: object, canPublish = true) {
  const { PATCH } = createPuckApiRoutesWithId({
    collection: 'pages',
    payloadConfig: Promise.resolve(config),
    auth: {
      authenticate: async (request) => {
        const { user } = await payload.auth({ headers: request.headers })
        return user ? { authenticated: true, user: user as never } : { authenticated: false }
      },
      canPublish: () => ({ allowed: canPublish }),
    },
  })
  const response = await PATCH(
    new NextRequest(`http://localhost/api/puck/pages/${id}`, { method: 'PATCH', headers, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) },
  )
  return response.status
}

it.each([['the editor', editor], ['an editor from before the update', olderEditor]])('the route factory unpublishes every language for %s', async (_, body) => {
  const id = await publishedInBoth(`factory-${Object.keys(body).length}`)
  expect(await factoryPatch(id, body)).toBe(200)
  expect(await visitor(id)).toEqual([null, null])
})

it('asks canPublish when only another language is public', async () => {
  const id = await publishedInBoth('spanish-only')
  await payload.update({ overrideAccess: true, collection: 'pages', id, locale: 'en', data: { _status: 'draft' } as never })
  const before = await visitor(id)
  // Payload 3 keeps one status, so there the page is offline already.
  expect(before).toEqual(process.env.PAYLOAD_MAJOR === '4' ? [null, 'Hola'] : [null, null])
  expect(await factoryPatch(id, olderEditor, false)).toBe(process.env.PAYLOAD_MAJOR === '4' ? 403 : 200)
  expect(await visitor(id)).toEqual(before)
})
