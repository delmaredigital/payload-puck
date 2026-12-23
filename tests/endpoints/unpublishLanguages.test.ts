// @vitest-environment node

/**
 * The editor's Unpublish takes the page off the site in every language, also where
 * each language has its own status. It runs against a real Payload with an in-memory
 * SQLite database, because it is Payload that decides which languages a call covers.
 */

import { buildConfig, getPayload, type CollectionConfig, type Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'
import { createUpdateHandler } from '../../src/endpoints/index.js'
import { localRequest } from '../../src/utils/localRequest.js'
import { testDatabase } from '../database.js'

/** A signed-in user. Payload 3 and 4 name this type differently. */
type TypedUser = NonNullable<Parameters<typeof handler>[0]['user']>

let payload: Payload
let editor: TypedUser

const handler = createUpdateHandler({ collections: ['localized-pages'] })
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
    // Payload 4 always keeps a status per language. Payload 3 has to be told.
    ...({ experimental: { localizeStatus: true } } as object),
    db: await testDatabase(),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      collection('localized-pages', { drafts: { localizeStatus: true } as object }),
    ],
  })
  payload = await getPayload({ config, key: 'unpublish' } as never)
  const user = await payload.create({ overrideAccess: true, collection: 'users', data: { email: 'editor@example.com', password: 'unpublish-test' } as never })
  editor = { ...user, collection: 'users' } as TypedUser
}, 60_000)

async function publishedPage(slug: string) {
  const { id } = await payload.create({
    overrideAccess: true,
    collection: slug as never,
    data: { title: 'Live', puckData: content('Live'), _status: 'published' } as never,
  })
  return id
}

async function patch(id: string | number, body: Record<string, unknown>, { slug }: { slug: string }) {
  const req = await localRequest(payload, { user: editor })
  Object.assign(req, { routeParams: { collection: slug, id }, query: {}, json: async () => body })
  return handler(req)
}

/** The page as a visitor gets it, or undefined when it is not on the site */
async function visitorPage(id: string | number, { slug, locale = 'en' }: { slug: string; locale?: string }) {
  const { docs } = await payload.find({
    collection: slug as never,
    overrideAccess: false,
    locale: locale as never,
    where: { id: { equals: id } },
  })
  return docs[0] as unknown as { title: string } | undefined
}

describe('Unpublish on the Puck update endpoint', () => {
  it('unpublishes every language when each has its own status', async () => {
    const slug = 'localized-pages'
    const id = await publishedPage(slug)
    await payload.update({
      overrideAccess: true,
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
})
