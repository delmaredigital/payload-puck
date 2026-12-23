// @vitest-environment node

/**
 * The editor's Unpublish (`PATCH /api/puck/:collection/:id` with only
 * `_status: 'draft'`) takes the page off the site. It runs against a real
 * Payload with an in-memory SQLite database, because the bug was in what
 * Payload does with the call: a draft save leaves the live document as it is.
 */

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, createLocalReq, getPayload, type CollectionConfig, type Payload, type TypedUser } from 'payload'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createUpdateHandler } from '../../src/endpoints/index.js'

let payload: Payload
let editor: TypedUser

const handler = createUpdateHandler({ collections: ['pages', 'localized-pages'] })
const content = (title: string) => ({ root: { props: { title } }, content: [] })

const collection = (slug: string, versions: CollectionConfig['versions']): CollectionConfig => ({
  slug,
  versions,
  access: {
    read: ({ req }) => (req.user ? true : { _status: { equals: 'published' } }),
    update: ({ req }) => Boolean(req.user),
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'puckData', type: 'json', localized: true },
  ],
})

beforeAll(async () => {
  const config = buildConfig({
    secret: 'unpublish-test-secret',
    telemetry: false,
    localization: { locales: ['en', 'fr'], defaultLocale: 'en' },
    typescript: { autoGenerate: false },
    experimental: { localizeStatus: true },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      collection('pages', { drafts: true }),
      collection('localized-pages', { drafts: { localizeStatus: true } }),
    ],
  })
  payload = await getPayload({ config, key: 'unpublish' } as never)
  const user = await payload.create({ collection: 'users', data: { email: 'editor@example.com', password: 'unpublish-test' } as never })
  editor = { ...user, collection: 'users' } as TypedUser
}, 60_000)

afterEach(() => { vi.restoreAllMocks() })

async function publishedPage(slug = 'pages') {
  const { id } = await payload.create({
    collection: slug as never,
    data: { title: 'Live', puckData: content('Live'), _status: 'published' } as never,
  })
  return id
}

async function patch(id: string | number, body: Record<string, unknown>, { slug = 'pages', signedIn = true } = {}) {
  const req = await createLocalReq(signedIn ? { user: editor } : {}, payload)
  Object.assign(req, { routeParams: { collection: slug, id }, query: {}, json: async () => body })
  return handler(req)
}

/** The page as a visitor gets it, or undefined when it is not on the site */
async function visitorPage(id: string | number, { slug = 'pages', locale = 'en' } = {}) {
  const { docs } = await payload.find({
    collection: slug as never,
    overrideAccess: false,
    locale: locale as never,
    where: { id: { equals: id } },
  })
  return docs[0] as unknown as { title: string } | undefined
}

describe('Unpublish on the Puck update endpoint', () => {
  it('takes the page off the site and keeps its content as a draft', async () => {
    const id = await publishedPage()
    expect(await visitorPage(id)).toBeDefined()

    const response = await patch(id, { _status: 'draft' })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ published: false, doc: { _status: 'draft' } })
    expect(await visitorPage(id)).toBeUndefined()
    const draft = await payload.findByID({ collection: 'pages' as never, id, draft: true })
    expect(draft).toMatchObject({ title: 'Live', puckData: content('Live'), _status: 'draft' })
  })

  it('works when a newer draft would not pass validation', async () => {
    const id = await publishedPage()
    expect((await patch(id, { title: '', draft: true })).status).toBe(200)

    expect((await patch(id, { _status: 'draft' })).status).toBe(200)
    expect(await visitorPage(id)).toBeUndefined()
  })

  it('unpublishes every language when each has its own status', async () => {
    const slug = 'localized-pages'
    const id = await publishedPage(slug)
    await payload.update({
      collection: slug as never,
      id,
      locale: 'fr' as never,
      data: { puckData: content('En ligne'), _status: 'published' } as never,
    })
    expect(await visitorPage(id, { slug })).toBeDefined()
    expect(await visitorPage(id, { slug, locale: 'fr' })).toBeDefined()

    expect((await patch(id, { _status: 'draft' }, { slug })).status).toBe(200)
    expect(await visitorPage(id, { slug })).toBeUndefined()
    expect(await visitorPage(id, { slug, locale: 'fr' })).toBeUndefined()
  })

  it.each([
    ['as the editor sends it', { title: 'Newer', puckData: content('Newer'), draft: true }],
    ['with an explicit draft status', { title: 'Newer', puckData: content('Newer'), _status: 'draft' }],
  ])('leaves the live page alone on a draft save %s', async (_, body) => {
    const id = await publishedPage()
    expect((await patch(id, body)).status).toBe(200)
    expect(await visitorPage(id)).toMatchObject({ title: 'Live' })
  })

  it('refuses a caller without update access and leaves the page live', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const id = await publishedPage()
    expect((await patch(id, { _status: 'draft' }, { signedIn: false })).status).toBe(403)
    expect(await visitorPage(id)).toBeDefined()
  })
})
