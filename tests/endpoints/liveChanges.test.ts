/**
 * What visitors see, on a real Payload: who may change it, and that nothing else
 * changes it by accident. A page here often has a newer draft than its published
 * version, because Payload builds every live write from the newest version.
 */

import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Payload, type PayloadRequest, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPuckApiRoutes, createPuckApiRoutesVersions, createPuckApiRoutesWithId } from '../../src/api/index.js'
import { mayBePublished, mayPublish, readAllLanguages } from '../../src/api/utils/liveDocument.js'
import { unsetHomepage } from '../../src/plugin/hooks/isHomepageUnique.js'
import { createPuckPlugin } from '../../src/plugin/index.js'
import { testDatabase } from '../database.js'

type Role = 'admin' | 'writer' | 'blind' | 'owner' | 'reader'
type Doc = Record<string, any>
type Via = 'endpoint' | 'factory'
const BOTH: Via[] = ['endpoint', 'factory']

const roleOf = (req: PayloadRequest) => (req.user as { role?: Role } | null)?.role
// No empty objects: MongoDB does not store those
const puckData = (text: string) => ({ root: { props: { note: 'kept' } }, content: [{ type: 'Heading', props: { id: 'h', text } }] })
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

/** Give a page the date an import can leave behind: SQLite stores it without the milliseconds that queries have. */
const importedDate = (id: string) =>
  payload.db.updateOne({ collection: 'pages', id, data: { updatedAt: '2024-01-01T00:00:00Z' } } as never)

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
    // Payload 4 always keeps a status per language. Payload 3 has to be told.
    ...({ experimental: { localizeStatus: true } } as object),
    db: await testDatabase(),
    collections: [
      { slug: 'users', auth: true, fields: [{ name: 'role', type: 'text', saveToJWT: true }] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
      {
        slug: 'translated',
        access: { read: () => true },
        versions: { drafts: true },
        fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }, { name: 'puckData', type: 'json', localized: true }],
      },
      // Each language has a status of its own (Payload 3.72 and later)
      {
        slug: 'perlanguage',
        access: {
          read: ({ req }) => (req.user ? true : { _status: { equals: 'published' } }),
          update: ({ req, data }) => Boolean(req.user) && (roleOf(req) !== 'reader' || data?._status !== 'published' || data?.title !== 'Legal'),
        },
        versions: { drafts: { localizeStatus: true } as object },
        fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }, { name: 'puckData', type: 'json', localized: true }],
      },
      {
        slug: 'ownhome',
        versions: { drafts: true },
        fields: [{ name: 'title', type: 'text' }, { name: 'isHomepage', type: 'checkbox', localized: true }],
      },
      {
        slug: 'strict',
        access: { read: ({ req }) => (req.user ? true : { _status: { equals: 'published' } }) },
        versions: { drafts: { validate: true } },
        fields: [{ name: 'title', type: 'text' }, { name: 'must', type: 'text', required: true }, { name: 'isHomepage', type: 'checkbox', localized: true }],
      },
    ],
    plugins: [
      createPuckPlugin({
        access: {
          // Writers save drafts and admins publish. "blind" may write what it cannot read.
          read: ({ req }) => (roleOf(req) === 'blind' ? false : req.user ? true : { _status: { equals: 'published' } }),
          // An "owner" may change the pages of a team: a rule that returns a query.
          update: ({ req, data }) =>
            roleOf(req) === 'owner' ? { team: { equals: 'red' } } :
            // A "reader" may do everything but publish the legal pages: a rule about the content.
            roleOf(req) === 'reader' ? data?._status !== 'published' || data?.title !== 'Legal' : Boolean(req.user) && (data?._status !== 'published' || roleOf(req) !== 'writer'),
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
          { name: 'team', type: 'text' },
          { name: 'must', type: 'text', required: true, defaultValue: 'x' },
          { name: 'sections', type: 'array', fields: [{ name: 'label', type: 'text' }] },
          { name: 'tags', type: 'text', hasMany: true },
          { name: 'blocks', type: 'blocks', blocks: [{ slug: 'quote', fields: [{ name: 'words', type: 'text' }] }] },
        ],
      }),
      ...['translated', 'perlanguage', 'ownhome', 'strict'].map((pagesCollection) => createPuckPlugin({ pagesCollection })),
      createPuckPlugin({ pagesCollection: 'nodrafts', collectionOverrides: { versions: { drafts: false } } }),
    ],
  })
  payload = await getPayload({ config })
  for (const role of ['admin', 'writer', 'blind', 'owner', 'reader'] as const) {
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

  it.each([false, true])('works on a Payload 3 release that does not know unpublishAllLocales (imported date: %s)', async (imported) => {
    const id = await pageWithDraft({ summary: 'Hello' })
    if (imported) await importedDate(id)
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

  it.each([false, true])('works while an incomplete draft cannot even be saved (without unpublishAllLocales: %s)', async (older) => {
    const { id } = await payload.create({ overrideAccess: true, collection: 'strict', data: { title: 'T', must: 'x', isHomepage: true, _status: 'published' } } as never)
    // The field became required after this draft was saved
    const { docs: [stored] } = await payload.db.findVersions<Doc>({ collection: 'strict', where: { parent: { equals: id } }, locale: 'all' } as never)
    const { id: version, ...versionData } = stored
    await payload.db.updateVersion({ collection: 'strict', id: version, versionData: { ...versionData, version: { ...stored.version, title: 'Newest', must: null } } } as never)
    const update = payload.update.bind(payload) as (options: object) => Promise<never>
    if (older) vi.spyOn(payload, 'update').mockImplementation((({ unpublishAllLocales: _unknown, ...options }: Doc) => update(options)) as never)

    expect((await patch(via, String(id), unpublish, { collection: 'strict' })).status).toBe(200)
    expect(await isPublic(String(id), 'strict')).toBe(false)
    const newest = (await payload.findByID({ overrideAccess: true, collection: 'strict', id, draft: true } as never)) as Doc
    expect(newest).toMatchObject({ title: 'Newest', _status: 'draft', isHomepage: true })
  })

  it('keeps the homepage of each language marked, and makes no new one', async () => {
    const create = async (isHomepage: boolean) => (await payload.create({ overrideAccess: true, collection: 'ownhome', data: { title: 'T', isHomepage, _status: 'published' } } as never) as Doc).id
    const flags = async (id: string) => ((await payload.findByID({ overrideAccess: true, collection: 'ownhome', id, locale: 'all' } as never)) as Doc).isHomepage
    const home = await create(true)
    expect((await patch(via, String(home), { ...unpublish, isHomepage: true }, { collection: 'ownhome' })).status).toBe(200)
    expect(await flags(home)).toMatchObject({ en: true })
    expect((await flags(home)).es).not.toBe(true)
    const id = await create(false)
    await payload.update({ overrideAccess: true, collection: 'ownhome', id, locale: 'es', data: { isHomepage: true, _status: 'published' } } as never)
    expect((await patch(via, String(id), { ...unpublish, isHomepage: true }, { collection: 'ownhome' })).status).toBe(200)
    expect(await flags(id)).toEqual({ en: false, es: true })
  })

  it('is judged by the live page too, not only by a draft that anyone may edit', async () => {
    const id = await publishedPage({ title: 'Legal' })
    expect((await patch(via, id, unpublish, { as: 'reader' })).status).toBe(403)
    expect((await patch(via, id, { title: 'Renamed', draft: true }, { as: 'reader' })).status).toBe(200)
    expect((await patch(via, id, unpublish, { as: 'reader' })).status).toBe(403)
    expect(await isPublic(id)).toBe(true)

    // The draft counts as well
    const other = await publishedPage()
    await patch(via, other, { title: 'Legal', draft: true })
    expect((await patch(via, other, unpublish, { as: 'reader' })).status).toBe(403)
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

  it('saves a change without a status into a newer draft, and keeps the live page', async () => {
    const id = await pageWithDraft()
    const response = await patch('factory', id, { title: 'Changed' })
    expect(response).toMatchObject({ status: 200, body: { doc: { title: 'Changed', _status: 'draft' } } })
    expect(await isPublic(id)).toBe(true)
    expect(await find(id)).toMatchObject({ title: expect.stringMatching(/^page-/), _status: 'published' })
    const draft = await find(id, { draft: true })
    expect([draft.title, textOf(draft)]).toEqual(['Changed', 'Unfinished'])

    // Without a newer draft there is nothing unfinished, and the change goes live
    const plain = await publishedPage()
    expect((await patch('factory', plain, { title: 'Changed' })).status).toBe(200)
    expect(await find(plain)).toMatchObject({ title: 'Changed', _status: 'published' })
  })

  it('takes one language offline where each has its own status, and otherwise the page', async () => {
    const make = async (collection: string) => {
      const { id } = await payload.create({ overrideAccess: true, collection, data: { title: 'T', slug: `t-${++count}`, puckData: puckData('Hello'), _status: 'published' } } as never)
      await payload.update({ overrideAccess: true, collection, id, locale: 'es', data: { puckData: puckData('Hola'), _status: 'published' } } as never)
      return String(id)
    }
    const stored = (collection: string, id: string) => payload.findByID({ overrideAccess: true, collection, id, locale: 'all' } as never) as Promise<Doc>
    const id = await make('perlanguage')
    const perLanguage = typeof (await stored('perlanguage', id))._status === 'object'
    const response = await patch('factory', id, { status: 'draft', title: 'Draft', puckData: puckData('Borrador') }, { collection: 'perlanguage', query: '?locale=es' })
    expect(response).toMatchObject({ status: 200, body: { doc: { _status: 'draft' } } })
    if (perLanguage) {
      // The title belongs to every language, so on the English page it must not change
      expect(await stored('perlanguage', id)).toMatchObject({ title: 'T', _status: { en: 'published', es: 'draft' }, puckData: { en: puckData('Hello') } })
      expect(await payload.findByID({ overrideAccess: true, collection: 'perlanguage', id, draft: true, locale: 'es' } as never)).toMatchObject({ title: 'Draft', puckData: puckData('Borrador') })
      // `unpublish` is about the page. A status without a language is about the default one.
      for (const [body, query, _status] of [
        [{ unpublish: true, status: 'draft' }, '?locale=es', { en: 'draft', es: 'draft' }],
        [{ status: 'draft' }, '', { en: 'draft', es: 'published' }],
        [{ _status: 'draft' }, '', { en: 'draft', es: 'published' }],
      ] as const) {
        const page = await make('perlanguage')
        expect((await patch('factory', page, body, { collection: 'perlanguage', query })).status).toBe(200)
        expect(await stored('perlanguage', page)).toMatchObject({ _status })
      }
    }
    // Without a status per language the page has only one. Payload 4 always keeps one per language.
    const page = await make('translated')
    if (typeof (await stored('translated', page))._status === 'object') return
    expect((await patch('factory', page, { status: 'draft' }, { collection: 'translated', query: '?locale=es' })).status).toBe(200)
    expect(await stored('translated', page)).toMatchObject({ _status: 'draft', puckData: { en: puckData('Hello'), es: puckData('Hola') } })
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

    // Both hooks are asked about the current homepage, and only `canPublish` again about this page.
    const asked: string[] = []
    const base = routes(true)
    const canEdit = (_: unknown, pageId: string) => { asked.push(pageId); return { allowed: pageId !== home } }
    const { PATCH } = createPuckApiRoutesWithId({ ...base, auth: { ...base.auth, canEdit } })
    const before = await Promise.all([find(home), find(id)])
    for (const status of [{}, { status: 'published' }]) {
      asked.length = 0
      expect((await PATCH(request('PATCH', 'admin', { title: 'Taken over', ...swap, ...status }), at(id))).status).toBe(403)
      expect(asked).toEqual([id, home])
      expect(await Promise.all([find(home), find(id)])).toEqual(before)
    }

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

describe('someone whose update rule is a query', () => {
  it.each(BOTH)('may do everything with the pages it includes, and nothing with others (%s)', async (via) => {
    const restore = async (id: string, versionId: string) =>
      via === 'endpoint'
        ? (await send('POST', `/puck/pages/${id}/restore`, { versionId }, 'owner')).status
        : (await createPuckApiRoutesVersions(routes()).POST(request('POST', 'owner', { versionId }), at(id))).status

    const own = await publishedPage({ team: 'red' })
    const other = await publishedPage({ team: 'blue' })
    const versions = { own: await history(own), other: await history(other) }

    expect((await patch(via, own, { title: 'Changed', _status: 'published' }, { as: 'owner' })).status).toBe(200)
    expect(await find(own)).toMatchObject({ title: 'Changed', _status: 'published' })
    expect((await patch(via, own, { unpublish: true }, { as: 'owner' })).status).toBe(200)
    expect(await isPublic(own)).toBe(false)
    expect(await restore(own, versions.own.at(-1)!.id)).toBe(200)

    for (const body of [{ title: 'Changed', _status: 'published' }, { unpublish: true }, { puckData: puckData('Draft'), draft: true }]) {
      expect((await patch(via, other, body, { as: 'owner' })).status).toBe(403)
    }
    expect(await restore(other, versions.other[0].id)).toBe(403)
    expect(textOf(await find(other))).toBe('Live')
    expect(await isPublic(other)).toBe(true)
  })

  it('counts as allowed to publish exactly those pages, for the editor view', async () => {
    const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${tokens.owner}` }) })
    const may = async (id: string) => mayPublish({ payload, user, context: {}, headers: new Headers() } as never, 'pages', id)
    expect([await may(await publishedPage({ team: 'red' })), await may(await publishedPage({ team: 'blue' }))]).toEqual([true, false])
  })
})

describe('someone whose update rule is about the content', () => {
  const may = async (collection: string, id: string, locale = 'en') => {
    const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${tokens.reader}` }) })
    return mayPublish({ payload, user, locale, context: {}, headers: new Headers() } as never, collection, id)
  }

  it('may publish by what the draft says, while the page is offline', async () => {
    const id = String((await send('POST', '/puck/pages', { title: 'Legal', slug: `page-${++count}` })).body.doc.id)
    expect(await may('pages', id)).toBe(false)
    await patch('endpoint', id, { title: 'Renamed', draft: true })
    expect((await find(id)).title).toBe('Legal')
    expect(await may('pages', id)).toBe(true)
  })

  it('may not when the page is public in another language only', async () => {
    const { id } = (await payload.create({ overrideAccess: true, collection: 'perlanguage', data: { title: 'Legal', slug: `t-${++count}`, puckData: puckData('Hello'), _status: 'published' } } as never)) as Doc
    for (const _status of ['published', 'draft']) {
      await payload.update({ overrideAccess: true, collection: 'perlanguage', id, locale: 'es', data: { puckData: puckData('Hola'), _status } } as never)
    }
    const { _status } = (await payload.findByID({ overrideAccess: true, collection: 'perlanguage', id, locale: 'all' } as never)) as Doc
    if (typeof _status !== 'object') return // Before Payload 3.72 the page has one status
    expect(_status).toEqual({ en: 'published', es: 'draft' })
    await payload.update({ overrideAccess: true, collection: 'perlanguage', id, locale: 'es', draft: true, data: { title: 'Renamed' } } as never)
    expect(await may('perlanguage', String(id), 'es')).toBe(false)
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

  it('leaves the site with a homepage when the second write fails', async () => {
    // SQLite here has no transactions, so nothing is undone.
    const home = await publishedPage({ isHomepage: true })
    const next = await publishedPage()
    const update = payload.update.bind(payload) as (options: object) => Promise<never>
    vi.spyOn(payload, 'update').mockImplementation(((options: Doc) => {
      if (String(options.id) === home) throw new Error('connection lost')
      return update(options)
    }) as never)
    expect((await patch(via, next, claim)).status).toBe(500)
    expect((await find(home)).isHomepage || (await find(next)).isHomepage).toBe(true)
    vi.restoreAllMocks()
    // Asking again completes it.
    expect((await patch(via, next, claim)).status).toBe(200)
    expect([(await find(home)).isHomepage, (await find(next)).isHomepage]).toEqual([false, true])
  })

  it('leaves the previous homepage alone when the new one cannot be saved', async () => {
    // Nothing is undone here either, so the new page must be saved first.
    const home = await publishedPage({ isHomepage: true })
    const next = await pageWithDraft()
    expect((await patch(via, next, claim)).status).toBe(400)
    expect([(await find(home)).isHomepage, (await find(next)).isHomepage]).toEqual([true, false])
  })

  it('keeps what someone publishes on the previous homepage at the same moment', async () => {
    const home = await pageWithDraft({ isHomepage: true })
    const next = await publishedPage()
    const write = payload.db.updateOne.bind(payload.db)
    let raced = false
    vi.spyOn(payload.db, 'updateOne').mockImplementation((async (args: Doc) => {
      // The direct write is the one with a condition
      if (!raced && args.where) {
        raced = true
        await write({ collection: 'pages', id: home, data: { title: 'Newer', updatedAt: new Date(Date.now() + 1000).toISOString() } } as never)
      }
      return write(args as never)
    }) as never)
    let { status } = await patch(via, next, claim)
    if (payload.db.name === 'mongoose' && status === 409) ({ status } = await patch(via, next, claim)) // It refuses the second writer
    expect(status).toBe(200)
    expect(raced).toBe(true)
    expect(await find(home)).toMatchObject({ ...nested, title: 'Newer', isHomepage: false, _status: 'published' })
  })

  it('replaces a homepage whose date was imported without milliseconds', async () => {
    const home = await pageWithDraft({ isHomepage: true })
    await importedDate(home)
    const next = await publishedPage()
    expect((await patch(via, next, claim)).status).toBe(200)
    expect(await find(home)).toMatchObject({ ...nested, isHomepage: false, _status: 'published' })
    expect(textOf(await find(home))).toBe('Live')
    expect((await find(next)).isHomepage).toBe(true)
  })

  it('works when the previous homepage is offline with an incomplete draft', async () => {
    const home = await pageWithDraft({ isHomepage: true })
    await patch(via, home, { unpublish: true })
    const next = await publishedPage()
    expect((await patch(via, next, claim)).status).toBe(200)
    expect(await find(home)).toMatchObject({ isHomepage: false, _status: 'draft' })
  })
})

describe('a homepage per language', () => {
  it('is unset only in the default language when the caller names none', async () => {
    const data = { title: 'T', _status: 'published' }
    const { id } = await payload.create({ overrideAccess: true, collection: 'ownhome', data: { ...data, isHomepage: true } } as never)
    await payload.update({ overrideAccess: true, collection: 'ownhome', id, locale: 'es', data: { isHomepage: true, _status: 'published' } } as never)
    await payload.update({ overrideAccess: true, collection: 'ownhome', id, draft: true, data: { title: 'Draft' } } as never)
    await unsetHomepage(payload, 'ownhome', String(id))
    const { isHomepage, title } = (await payload.findByID({ overrideAccess: true, collection: 'ownhome', id, locale: 'all' } as never)) as Doc
    expect({ isHomepage, title }).toEqual({ isHomepage: { en: false, es: true }, title: 'T' })
  })
})

describe('a language that the site does not have', () => {
  const texts = async (id: string) => ((await find(id, { locale: 'all' })).summary)

  it('is refused by the endpoints that write, before they write', async () => {
    const id = await publishedPage({ summary: 'Hello' })
    const [version] = await history(id)
    for (const [query, body] of [['?locale=en-US', {}], ['?locale=all', {}], ['', { _locale: 'fr' }]] as const) {
      for (const change of [{ summary: 'Lost?', _status: 'published' }, { summary: 'Lost?', _status: 'draft' }, { unpublish: true }]) {
        const { status, body: answer } = await patch('endpoint', id, { ...change, ...body }, { query })
        expect(status).toBe(400)
        expect(answer.error).toContain('Its languages are: en, es')
      }
    }
    expect((await send('POST', `/puck/pages/${id}/restore`, { versionId: version.id, locale: 'fr' })).status).toBe(400)
    expect((await send('POST', '/puck/pages?locale=en-US', { title: 'x', slug: `x-${++count}` })).status).toBe(400)
    expect(await texts(id)).toEqual({ en: 'Hello' })
    expect(await isPublic(id)).toBe(true)
    // Reading falls back, as in Payload's own API
    expect((await send('GET', `/puck/pages/${id}?locale=en-US`)).body.doc.summary).toBe('Hello')
  })

  it('is ignored by the route factories, as before they knew languages', async () => {
    const id = String((await payload.create({ overrideAccess: true, collection: 'translated', data: { title: 'T', slug: `t-${++count}`, puckData: puckData('First'), _status: 'published' } } as never)).id)
    for (const [query, body] of [['?locale=en-US', {}], ['?locale=all', {}], ['', { _locale: 'fr' }]] as const) {
      const text = `Edited ${query}${JSON.stringify(body)}`
      expect((await patch('factory', id, { puckData: puckData(text), _status: 'published', ...body }, { collection: 'translated', query })).status).toBe(200)
      const { puckData: stored } = (await payload.findByID({ overrideAccess: true, collection: 'translated', id, locale: 'all' } as never)) as Doc
      expect(stored).toEqual({ en: puckData(text) })
    }
  })
})

describe('a route factory on a collection without drafts', () => {
  it('asks canEdit, not canPublish, because every save is public', async () => {
    const created = await createPuckApiRoutes(routes(false, 'nodrafts')).POST(request('POST', 'admin', { title: 'New', slug: `new-${++count}`, status: 'published' }), {} as never)
    expect(created.status).toBe(201)
    const id = String((await created.json()).doc.id)
    const options = { collection: 'nodrafts', canPublish: false }
    expect((await patch('factory', id, { title: 'Edited', isHomepage: true, swapHomepage: true }, options)).status).toBe(200)
    const next = String((await send('POST', '/puck/nodrafts', { title: 'Next', slug: `next-${++count}` })).body.doc.id)
    expect((await patch('factory', next, { isHomepage: true, swapHomepage: true }, options)).status).toBe(200)
    const flag = async (id: string) => ((await payload.findByID({ overrideAccess: true, collection: 'nodrafts', id } as never)) as Doc).isHomepage
    expect([await flag(id), await flag(next)]).toEqual([false, true])

    // `canEdit` is asked about the current homepage too, even where collection access is off.
    const base = routes(true, 'nodrafts')
    for (const extra of [{}, { dangerouslyDisableCollectionAccessControl: true as const }]) {
      const canEdit = (_: unknown, pageId: string) => ({ allowed: pageId !== next })
      const { PATCH } = createPuckApiRoutesWithId({ ...base, ...extra, auth: { ...base.auth, canEdit } })
      expect((await PATCH(request('PATCH', 'admin', { title: 'Taken over', isHomepage: true, swapHomepage: true }), at(id))).status).toBe(403)
      expect([await flag(id), await flag(next)]).toEqual([false, true])
      expect(await payload.findByID({ overrideAccess: true, collection: 'nodrafts', id } as never)).toMatchObject({ title: 'Edited' })
    }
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
