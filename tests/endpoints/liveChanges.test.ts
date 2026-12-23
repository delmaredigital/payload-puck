/**
 * What visitors see, on a real Payload: who may change it, and that nothing else
 * changes it by accident. A page here often has a newer draft than its published
 * version, because Payload builds every live write from the newest version.
 */

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Payload, type PayloadRequest, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPuckApiRoutes, createPuckApiRoutesVersions, createPuckApiRoutesWithId } from '../../src/api/index.js'
import { mayBePublished, readAllLanguages } from '../../src/api/utils/liveDocument.js'
import { createPuckPlugin } from '../../src/plugin/index.js'

type Role = 'admin' | 'writer' | 'blind'
type Doc = Record<string, any>
type Via = 'endpoint' | 'factory'
const BOTH: Via[] = ['endpoint', 'factory']

const roleOf = (req: PayloadRequest) => (req.user as { role?: Role } | null)?.role
const puckData = (text: string) => ({ root: { props: {} }, content: [{ type: 'Heading', props: { id: 'h', text } }], zones: {} })
const textOf = (doc: Doc) => doc.puckData?.content[0].props.text

/** Fields that live in tables of their own: a write of one field must keep them. */
const nested = { sections: [{ label: 'One' }, { label: 'Two' }], tags: ['a', 'b'], blocks: [{ blockType: 'quote', words: 'Hi' }] }

let config: SanitizedConfig
let payload: Payload
const tokens: Partial<Record<Role, string>> = {}
let count = 0
/** What the collection's own `afterChange` hook was given. */
let changes: { id: unknown; before: unknown; after: unknown; title: unknown }[] = []

async function send(method: string, path: string, body?: unknown, as: Role | null = 'admin') {
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(as ? { Authorization: `JWT ${tokens[as]}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  })
  return { status: response.status, body: (await response.json().catch(() => null)) as Doc }
}

/** The same request through the built-in endpoint or through the route factory. */
async function patch(via: Via, id: string, body: object, { as = 'admin', canPublish, collection = 'pages', query = '' }: { as?: Role; canPublish?: boolean; collection?: string; query?: string } = {}) {
  if (via === 'endpoint') return send('PATCH', `/puck/${collection}/${id}${query}`, body, as)
  const response = await createPuckApiRoutesWithId(routes(canPublish, collection)).PATCH(request('PATCH', as, body, query), at(id))
  return { status: response.status, body: (await response.json()) as Doc }
}

const routes = (canPublish?: boolean, collection = 'pages') => ({
  collection,
  payloadConfig: Promise.resolve(config),
  auth: {
    authenticate: async (req: NextRequest) => {
      const { user } = await payload.auth({ headers: req.headers })
      return user ? { authenticated: true, user: user as never } : { authenticated: false }
    },
    ...(canPublish !== undefined && { canPublish: () => ({ allowed: canPublish }) }),
  },
})
const request = (method: string, as: Role, body?: object, query = '') =>
  new NextRequest(`http://localhost/api/puck/pages${query}`, { method, headers: { Authorization: `JWT ${tokens[as]}` }, ...(body && { body: JSON.stringify(body) }) })
const at = (id: string) => ({ params: Promise.resolve({ id }) })

const find = (id: string, options: object = {}) =>
  payload.findByID({ overrideAccess: true, collection: 'pages', id, depth: 0, ...options } as never) as Promise<Doc>
const isPublic = async (id: string, collection = 'pages') => (await send('GET', `/${collection}/${id}`, undefined, null)).status === 200
/** Every version, oldest first. */
async function history(id: string) {
  const { docs } = await payload.findVersions({ overrideAccess: true, collection: 'pages', where: { parent: { equals: id } }, sort: 'createdAt', limit: 50, depth: 0 } as never)
  return (docs as unknown as { id: string; version: Doc }[]).map(({ id, version }) => ({ id, status: version._status, text: textOf(version) }))
}

async function publishedPage(extra: object = {}) {
  const slug = `page-${++count}`
  const page = { title: slug, slug, puckData: puckData('Live'), ...nested, ...extra }
  const id = String((await send('POST', '/puck/pages', { ...page, puckData: puckData('First') })).body.doc.id)
  expect((await patch('endpoint', id, { ...page, swapHomepage: true, _status: 'published' })).status).toBe(200)
  return id
}

/** A published page with a newer draft that is not complete enough to publish. */
async function pageWithDraft(extra: object = {}) {
  const id = await publishedPage(extra)
  expect((await patch('endpoint', id, { puckData: puckData('Unfinished'), must: null, draft: true })).status).toBe(200)
  return id
}

beforeAll(async () => {
  config = await buildConfig({
    secret: 'live-changes-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    localization: { locales: ['en', 'es'], defaultLocale: 'en' },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [{ name: 'role', type: 'text', saveToJWT: true }] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
      {
        slug: 'translated',
        access: { read: () => true },
        versions: { drafts: true },
        fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }, { name: 'puckData', type: 'json', localized: true }],
      },
    ],
    plugins: [
      createPuckPlugin({
        access: {
          // Writers save drafts and admins publish. "blind" may write what it cannot read.
          read: ({ req }) => (roleOf(req) === 'blind' ? false : req.user ? true : { _status: { equals: 'published' } }),
          update: ({ req, data }) => Boolean(req.user) && (data?._status !== 'published' || roleOf(req) !== 'writer'),
        },
        collectionOverrides: {
          hooks: {
            afterChange: [({ doc, previousDoc }) => {
              changes.push({ id: String(doc.id), before: previousDoc?._status, after: doc._status, title: doc.title })
            }],
          },
        },
        additionalFields: [
          { name: 'summary', type: 'text', localized: true },
          { name: 'must', type: 'text', required: true, defaultValue: 'x' },
          { name: 'sections', type: 'array', fields: [{ name: 'label', type: 'text' }] },
          { name: 'tags', type: 'text', hasMany: true },
          { name: 'blocks', type: 'blocks', blocks: [{ slug: 'quote', fields: [{ name: 'words', type: 'text' }] }] },
        ],
      }),
      createPuckPlugin({ pagesCollection: 'translated' }),
      createPuckPlugin({ pagesCollection: 'nodrafts', collectionOverrides: { versions: { drafts: false } } }),
    ],
  })
  payload = await getPayload({ config })
  for (const role of ['admin', 'writer', 'blind'] as const) {
    const account = { email: `${role}@example.com`, password: 'a-long-password' }
    await payload.create({ overrideAccess: true, collection: 'users', data: { ...account, role } as never })
    tokens[role] = (await payload.login({ collection: 'users', data: account })).token
  }
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

beforeEach(() => {
  changes = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

describe.each(BOTH)('unpublishing through the %s', (via) => {
  const unpublish = { _status: 'draft', unpublish: true }

  const expectOffline = async (id: string) => {
    expect((await patch(via, id, unpublish)).status).toBe(200)
    expect(await isPublic(id)).toBe(false)
    const draft = await find(id, { draft: true })
    expect(draft).toMatchObject({ _status: 'draft', must: null, tags: nested.tags })
    expect(textOf(draft)).toBe('Unfinished')
    // What was public can still be restored
    expect((await history(id)).map(({ text }) => text)).toContain('Live')
  }

  it('works while the newest draft is incomplete', async () => {
    await expectOffline(await pageWithDraft())
  })

  it('works on a Payload 3 release that does not know unpublishAllLocales', async () => {
    const id = await pageWithDraft({ summary: 'Hello' })
    const update = payload.update.bind(payload) as (options: object) => Promise<never>
    vi.spyOn(payload, 'update').mockImplementation((({ unpublishAllLocales: _unknown, ...options }: Doc) => update(options)) as never)
    changes = []
    await expectOffline(id)
    // The hook that clears a site's cache hears that a public page went offline.
    expect(changes).toContainEqual({ id, before: 'published', after: 'draft', title: expect.any(String) })
    expect(await find(id)).toMatchObject({ ...nested, summary: 'Hello' })
  })

  it('keeps the published version when content is sent along', async () => {
    const id = await publishedPage()
    expect((await patch(via, id, { ...unpublish, puckData: puckData('Edited') })).status).toBe(200)
    expect(await isPublic(id)).toBe(false)
    const versions = (await history(id)).map(({ status, text }) => [status, text])
    expect(versions.slice(0, 2)).toEqual([['draft', 'First'], ['published', 'Live']])
    expect(versions.at(-1)).toEqual(['draft', 'Edited'])
  })

  it('is refused in a collection without drafts, where every page is public', async () => {
    const { body } = await send('POST', '/puck/nodrafts', { title: 'Always', slug: `always-${++count}` })
    expect(await patch(via, String(body.doc.id), unpublish, { collection: 'nodrafts' })).toMatchObject({ status: 400, body: { error: expect.stringContaining('no drafts') } })
  })
})

describe('the route factory saving content with status draft', () => {
  it('keeps every version of a page that was never published', async () => {
    const slug = `page-${++count}`
    const id = String((await send('POST', '/puck/pages', { title: slug, slug, puckData: puckData('First') })).body.doc.id)
    for (const text of ['Two', 'Three']) expect((await patch('factory', id, { status: 'draft', puckData: puckData(text) }, { canPublish: false })).status).toBe(200)
    expect((await history(id)).map(({ text }) => text)).toEqual(['First', 'Two', 'Three'])
  })

  it('never publishes an offline page when no status is sent', async () => {
    const id = await publishedPage()
    await patch('factory', id, { unpublish: true })
    expect((await patch('factory', id, { title: 'Still offline' }, { canPublish: false })).status).toBe(200)
    expect(await isPublic(id)).toBe(false)
  })

  it('does not turn a legacy page into a Puck page by unpublishing it', async () => {
    const id = await publishedPage()
    await payload.update({ overrideAccess: true, collection: 'pages', id, data: { editorVersion: 'legacy' } } as never)
    await patch('factory', id, { unpublish: true })
    expect((await find(id, { draft: true })).editorVersion).toBe('legacy')
  })
})

describe('someone who may not publish', () => {
  // `canPublish` refuses an admin, or the collection's own rule refuses a writer.
  const refusals = [['canPublish', { as: 'admin', canPublish: false }], ['collection access', { as: 'writer' }]] as const

  it.each(refusals)('cannot change a public page through the route factory (%s)', async (_, who) => {
    for (const make of [publishedPage, pageWithDraft]) {
      const id = await make()
      for (const body of [{ title: 'x' }, { title: 'x', draft: false }, { title: 'x', status: null }, { status: 'draft', title: 'x' }, { unpublish: true }, { status: 'published', title: 'x' }]) {
        expect((await patch('factory', id, body, who)).status, JSON.stringify(body)).toBe(403)
      }
      const live = await find(id)
      expect(live).toMatchObject({ _status: 'published', title: expect.stringMatching(/^page-/) })
      expect(textOf(live)).toBe('Live')
      expect((await patch('factory', id, { puckData: puckData('My draft'), draft: true }, who)).status).toBe(200)
      expect(textOf(await find(id))).toBe('Live')
    }
  })

  it('cannot unpublish through the endpoint', async () => {
    const id = await publishedPage()
    for (const body of [{ _status: 'draft', unpublish: true }, { _status: 'draft' }]) {
      expect((await patch('endpoint', id, body, { as: 'writer' })).status).toBe(403)
      expect(await isPublic(id)).toBe(true)
    }
    expect((await patch('endpoint', id, { _status: 'draft', puckData: puckData('My draft') }, { as: 'writer' })).status).toBe(200)
  })

  it.each([
    ['endpoint, collection access', 'endpoint', { as: 'writer' }],
    ['factory, collection access', 'factory', { as: 'writer' }],
    ['factory, canPublish', 'factory', { as: 'admin', canPublish: false }],
  ] as const)('restores a version as a draft (%s)', async (_, via, who) => {
    const restore = async (id: string, versionId: string) =>
      via === 'endpoint'
        ? (await send('POST', `/puck/pages/${id}/restore`, { versionId }, who.as)).status
        : (await createPuckApiRoutesVersions(routes('canPublish' in who ? who.canPublish : undefined)).POST(request('POST', who.as, { versionId }), at(id))).status

    const id = await publishedPage()
    await patch('endpoint', id, { puckData: puckData('Second live'), _status: 'published' })
    const versions = await history(id)
    for (const { id: versionId, text } of versions.slice(0, 2)) {
      expect(await restore(id, versionId)).toBe(200)
      expect(textOf(await find(id))).toBe('Second live')
      expect(await find(id, { draft: true })).toMatchObject({ _status: 'draft', puckData: puckData(text) })
    }
    // The permission is about this page, so a version of another page is not found.
    const other = await publishedPage()
    expect(await restore(id, (await history(other))[0].id)).toBe(404)
  })

  it('cannot take over the homepage, or create a page as published', async () => {
    const home = await publishedPage({ isHomepage: true })
    const id = await publishedPage()
    const swap = { isHomepage: true, swapHomepage: true }
    for (const status of [{}, { status: 'published' }, { status: 'draft' }]) {
      expect((await patch('factory', id, { ...swap, ...status }, { canPublish: false })).status).toBe(403)
    }
    expect(await find(home)).toMatchObject({ isHomepage: true, _status: 'published' })

    const create = (status: string) => createPuckApiRoutes(routes(false)).POST(request('POST', 'admin', { title: 'New', slug: `new-${++count}`, status }), {} as never)
    expect((await create('published')).status).toBe(403)
    expect((await create('draft')).status).toBe(201)
  })

  it('is refused for a page it cannot read, which may be public', async () => {
    expect(mayBePublished(null)).toBe(true)
    const id = await publishedPage()
    expect((await patch('factory', id, { status: 'draft' }, { as: 'blind', canPublish: false })).status).toBe(403)
    expect(await isPublic(id)).toBe(true)
  })
})

describe.each(BOTH)('a homepage swap through the %s', (via) => {
  const claim = { isHomepage: true, swapHomepage: true, _status: 'published' }

  it('leaves the previous homepage public, with its own content and draft', async () => {
    const home = await pageWithDraft({ isHomepage: true, summary: 'Hello' })
    const next = await publishedPage()
    const before = await find(home)
    changes = []
    expect((await patch(via, next, claim)).status).toBe(200)

    const { updatedAt: _, isHomepage: __, ...content } = before
    expect(await find(home)).toMatchObject({ ...content, isHomepage: false, _status: 'published' })
    expect(textOf(await find(home))).toBe('Live')
    expect(await isPublic(home)).toBe(true)
    expect(await find(next)).toMatchObject({ isHomepage: true, _status: 'published' })

    // The draft is still the newest version, and does not ask for the homepage back.
    const draft = await find(home, { draft: true })
    expect(draft).toMatchObject({ _status: 'draft', must: null, isHomepage: false })
    expect(textOf(draft)).toBe('Unfinished')
    // The hook that clears a site's cache hears about the page that visitors see.
    expect(changes).toContainEqual({ id: home, before: 'published', after: 'published', title: before.title })
  })

  it('works when the previous homepage is offline with an incomplete draft', async () => {
    const home = await pageWithDraft({ isHomepage: true })
    await patch(via, home, { unpublish: true })
    const next = await publishedPage()
    expect((await patch(via, next, claim)).status).toBe(200)
    expect(await find(home)).toMatchObject({ isHomepage: false, _status: 'draft' })
  })
})

it('reads every language without changing the language of the request', async () => {
  const id = await publishedPage({ summary: 'Hello' })
  const req = { payload, locale: 'es', fallbackLocale: 'en' } as unknown as PayloadRequest
  const page = await readAllLanguages(payload, () => ({ req, overrideAccess: true }) as never, { collection: 'pages', id, draft: false })
  expect(page?.summary).toEqual({ en: 'Hello' })
  expect(req).toMatchObject({ locale: 'es', fallbackLocale: 'en' })
})

it('writes the language of the request through the route factory', async () => {
  const { id } = await payload.create({ overrideAccess: true, collection: 'translated', data: { title: 'T', slug: 't', puckData: puckData('English'), _status: 'published' } } as never)
  const text = async (locale: string) => textOf((await payload.findByID({ overrideAccess: true, collection: 'translated', id, locale, fallbackLocale: false } as never)) as Doc) ?? null
  const options = { collection: 'translated' }
  expect((await patch('factory', String(id), { puckData: puckData('Español'), _status: 'published' }, { ...options, query: '?locale=es' })).status).toBe(200)
  expect([await text('en'), await text('es')]).toEqual(['English', 'Español'])

  const response = await createPuckApiRoutesWithId(routes(undefined, 'translated')).GET(request('GET', 'admin', undefined, '?locale=es'), at(String(id)))
  expect(textOf((await response.json()).doc)).toBe('Español')
})
