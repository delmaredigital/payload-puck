/**
 * Unpublish on a real Payload: afterwards a visitor must not get the page. The
 * editor's draft saves send `_status: 'draft'` too, and must leave it public.
 */

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createPuckPlugin } from '../../src/plugin/index.js'

const puckData = (text: string) => ({ root: { props: {} }, content: [{ type: 'Heading', props: { id: 'h', text } }], zones: {} })

let config: SanitizedConfig
let payload: Payload
let token: string
let count = 0

async function request(method: string, path: string, { body, signedIn = true }: { body?: unknown; signedIn?: boolean } = {}) {
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(signedIn ? { Authorization: `JWT ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

/** What someone who is not signed in gets, from Payload and from the editor's endpoint. */
async function visitor(id: string) {
  const { docs } = await payload.find({ overrideAccess: false, collection: 'pages', where: { id: { equals: id } }, depth: 0 })
  const direct = await request('GET', `/pages/${id}`, { signedIn: false })
  expect(direct.status === 200).toBe(docs.length === 1)
  return (docs[0] as any)?.puckData.content[0].props.text ?? null
}

async function published() {
  const slug = `page-${++count}`
  const page = { title: slug, slug, puckData: puckData('Live') }
  const id = (await request('POST', '/puck/pages', { body: page })).body.doc.id
  expect((await request('PATCH', `/puck/pages/${id}`, { body: { ...page, _status: 'published' } })).status).toBe(200)
  expect(await visitor(id)).toBe('Live')
  return id as string
}

beforeAll(async () => {
  config = await buildConfig({
    secret: 'unpublish-test-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
    ],
    plugins: [createPuckPlugin({ access: { update: ({ req }) => Boolean(req.user) } })],
  })
  payload = await getPayload({ config })
  const account = { email: 'admin@example.com', password: 'a-long-password' }
  await payload.create({ overrideAccess: true, collection: 'users', data: account as never })
  token = (await payload.login({ collection: 'users', data: account })).token!
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

describe('PATCH /api/puck/:collection/:id', () => {
  it('takes the page offline when asked to unpublish, and can publish it again', async () => {
    const id = await published()
    const response = await request('PATCH', `/puck/pages/${id}`, { body: { _status: 'draft', unpublish: true } })
    expect(response).toMatchObject({ status: 200, body: { published: false, unpublished: true, doc: { _status: 'draft' } } })
    expect(await visitor(id)).toBeNull()

    await request('PATCH', `/puck/pages/${id}`, { body: { puckData: puckData('Back'), _status: 'published' } })
    expect(await visitor(id)).toBe('Back')
  })

  it('keeps a newer draft when it takes the page offline', async () => {
    const id = await published()
    await request('PATCH', `/puck/pages/${id}`, { body: { puckData: puckData('Newer'), draft: true } })
    await request('PATCH', `/puck/pages/${id}`, { body: { _status: 'draft', unpublish: true } })
    expect(await visitor(id)).toBeNull()
    const { body } = await request('GET', `/puck/pages/${id}`)
    expect(body.doc.puckData.content[0].props.text).toBe('Newer')
  })

  it('understands an editor that was opened before the update', async () => {
    const id = await published()
    // Its Unpublish button sends exactly this.
    expect((await request('PATCH', `/puck/pages/${id}`, { body: { _status: 'draft' } })).body.unpublished).toBe(true)
    expect(await visitor(id)).toBeNull()
  })

  it('leaves the page public when a draft is saved', async () => {
    const id = await published()
    for (const status of [{ draft: true }, { _status: 'draft' }, { _status: 'draft', unpublish: false }]) {
      const saved = await request('PATCH', `/puck/pages/${id}`, { body: { puckData: puckData('Draft'), ...status } })
      expect(saved).toMatchObject({ status: 200, body: { published: false } })
      expect(saved.body.unpublished).toBeUndefined()
      expect(await visitor(id)).toBe('Live')
    }
  })

  it('lets only people who may change the page unpublish it', async () => {
    const id = await published()
    expect((await request('PATCH', `/puck/pages/${id}`, { signedIn: false, body: { _status: 'draft', unpublish: true } })).status).toBe(403)
    expect(await visitor(id)).toBe('Live')
  })
})

describe('createPuckApiRoutesWithId', () => {
  const patch = async (id: string, body: unknown) => {
    const { PATCH } = createPuckApiRoutesWithId({
      collection: 'pages',
      payloadConfig: Promise.resolve(config),
      auth: {
        authenticate: async (req) => {
          const { user } = await payload.auth({ headers: req.headers })
          return user ? { authenticated: true, user: user as never } : { authenticated: false }
        },
      },
    })
    const response = await PATCH(
      new NextRequest(`http://localhost/api/puck/pages/${id}`, { method: 'PATCH', headers: { Authorization: `JWT ${token}` }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ id }) },
    )
    return response.status
  }

  it.each([
    ['the editor', { _status: 'draft', unpublish: true }],
    ['the flag alone, whatever else is sent', { unpublish: true, draft: true }],
    ['an editor that was opened before the update', { _status: 'draft' }],
  ])('takes the page offline for %s', async (_, body) => {
    const id = await published()
    expect(await patch(id, body)).toBe(200)
    expect(await visitor(id)).toBeNull()
  })

  it('leaves the page public when the editor saves a draft', async () => {
    const id = await published()
    expect(await patch(id, { puckData: puckData('Draft'), draft: true })).toBe(200)
    expect(await visitor(id)).toBe('Live')
  })
})
