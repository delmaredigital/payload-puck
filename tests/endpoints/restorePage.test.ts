/**
 * Restoring a version on a real Payload never takes something off the site that
 * nobody asked to remove: not another language, and not the homepage.
 */

import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type CollectionConfig, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPuckApiRoutesVersions } from '../../src/api/index.js'
import { createIsHomepageUniqueHook, createPuckPlugin } from '../../src/plugin/index.js'
import { testDatabase } from '../database.js'

type Doc = Record<string, any>

// No empty objects: MongoDB does not store those
const puckData = (text: string) => ({ root: { props: { note: 'kept' } }, content: [{ type: 'Heading', props: { id: 'h', text } }] })
const textOf = (doc: Doc | null | undefined) => doc?.puckData?.content[0].props.text ?? null

let config: SanitizedConfig
let payload: Payload
const tokens: Record<string, string> = {}
let count = 0

const signedIn = (as: string) => ({ 'Content-Type': 'application/json', Authorization: `JWT ${tokens[as]}` })
async function endpoint(method: string, path: string, body: object, as = 'admin') {
  const response = await handleEndpoints({
    config, request: new Request(`http://localhost/api${path}`, { method, headers: signedIn(as), body: JSON.stringify(body) }),
  })
  return { status: response.status, body: (await response.json()) as Doc }
}

const restoreThrough = {
  endpoint: (collection: string, id: string, body: object, as: string) => endpoint('POST', `/puck/${collection}/${id}/restore`, body, as),
  factory: async (collection: string, id: string, body: object, as: string, hooks: object = {}) => {
    const { POST } = createPuckApiRoutesVersions({
      collection,
      payloadConfig: Promise.resolve(config),
      auth: {
        authenticate: async (request) => {
          const { user } = await payload.auth({ headers: request.headers })
          return user ? { authenticated: true, user: user as never } : { authenticated: false }
        },
        ...hooks,
      },
    })
    const request = new NextRequest('http://localhost/api/restore', { method: 'POST', headers: signedIn(as), body: JSON.stringify(body) })
    const response = await POST(request, { params: Promise.resolve({ id }) })
    return { status: response.status, body: (await response.json()) as Doc }
  },
}

async function create(collection: string, data: object = {}) {
  const slug = `page-${++count}`
  const doc = await payload.create({
    overrideAccess: true, collection, data: { title: slug, slug, puckData: puckData('First'), _status: 'published', ...data },
  } as never)
  return String((doc as Doc).id)
}
const save = (collection: string, id: string, data: object, options: object = {}) =>
  payload.update({ overrideAccess: true, collection, id: payload.db.defaultIDType === 'number' ? Number(id) : id, data: { _status: 'published', ...data }, context: { skipIsHomepageHook: true }, ...options } as never)
const saveDraft = (collection: string, id: string, data: object, options: object = {}) => save(collection, id, { ...data, _status: 'draft' }, { draft: true, ...options })
const read = (collection: string, id: string, options: object = {}) =>
  payload.findByID({ overrideAccess: true, collection, id, depth: 0, fallbackLocale: false, ...options } as never) as Promise<Doc>
/** Ids of the page's versions, oldest first. */
async function versions(collection: string, id: string) {
  const { docs } = await payload.findVersions({ overrideAccess: true, collection, where: { parent: { equals: id } }, sort: 'createdAt', limit: 50, depth: 0 } as never)
  return docs.map((version) => version.id as string)
}
/** What someone who is not signed in reads in English and French. Null is a page that is offline. */
const visitor = (collection: string, id: string) => Promise.all(['en', 'fr'].map(async (locale) => {
  const { docs } = await payload.find({ overrideAccess: false, collection, where: { id: { equals: id } }, locale, fallbackLocale: false, depth: 0 } as never)
  return docs[0] ? textOf(docs[0] as Doc) ?? 'empty' : null
}))

const access: CollectionConfig['access'] = {
  read: ({ req }) => (req.user ? true : { _status: { equals: 'published' } }),
  // Writers save drafts and admins publish
  update: ({ req, data }) => Boolean(req.user) && (data?._status !== 'published' || (req.user as { role?: string }).role === 'admin'),
}
const text = { name: 'title', type: 'text' } as const
const localizedData = { name: 'puckData', type: 'json', localized: true } as const

beforeAll(async () => {
  config = await buildConfig({
    secret: 'restore-page-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    localization: { locales: ['en', 'fr'], defaultLocale: 'en' },
    experimental: { localizeStatus: true },
    db: await testDatabase(),
    collections: [
      { slug: 'users', auth: true, fields: [{ name: 'role', type: 'text', saveToJWT: true }] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
      {
        slug: 'translated', access, versions: { drafts: true },
        fields: [
          text, localizedData, { name: 'slug', type: 'text' },
          { name: 'meta', type: 'group', fields: [{ name: 'summary', type: 'text', localized: true }, { name: 'views', type: 'number' }] },
        ],
      },
      // Each language has a status of its own (Payload 3.72 and later)
      { slug: 'perlanguage', access, versions: { drafts: { localizeStatus: true } }, fields: [text, localizedData, { name: 'slug', type: 'text' }] },
      { slug: 'nodrafts', access: { ...access, read: () => true }, versions: true, fields: [text, localizedData, { name: 'slug', type: 'text' }, { name: 'isHomepage', type: 'checkbox' }] },
      // A homepage per language
      {
        slug: 'ownhome', access, versions: { drafts: true }, hooks: { beforeChange: [createIsHomepageUniqueHook()] },
        fields: [text, { name: 'puckData', type: 'json' }, { name: 'slug', type: 'text' }, { name: 'isHomepage', type: 'checkbox', localized: true }],
      },
    ],
    plugins: [
      createPuckPlugin({ access }),
      ...['translated', 'perlanguage', 'nodrafts', 'ownhome'].map((pagesCollection) => createPuckPlugin({ pagesCollection })),
    ],
  } as never)
  payload = await getPayload({ config })
  for (const role of ['admin', 'writer']) {
    const account = { email: `${role}@example.com`, password: 'a-long-password' }
    await payload.create({ overrideAccess: true, collection: 'users', data: { ...account, role } as never })
    tokens[role] = (await payload.login({ collection: 'users', data: account })).token!
  }
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

it('keeps a language that is published while a permission hook answers', async () => {
  const id = await create('translated')
  const [version] = await versions('translated', id)
  await save('translated', id, { puckData: puckData('Second') })
  const canPublish = async () => {
    await save('translated', id, { puckData: puckData('Bonjour') }, { locale: 'fr' })
    return { allowed: true }
  }
  const { body } = await restoreThrough.factory('translated', id, { versionId: version, locale: 'en' }, 'admin', { canPublish })
  expect(body.doc).toMatchObject({ _status: 'draft', puckData: puckData('First') })
  expect(await visitor('translated', id)).toEqual(['Second', 'Bonjour'])
  expect(textOf(await read('translated', id, { draft: true, locale: 'fr' }))).toBe('Bonjour')
})

describe.each(['endpoint', 'factory'] as const)('restoring a version through the %s', (via) => {
  const restore = async (collection: string, id: string, versionId: string, { locale = 'en', as = 'admin' } = {}) => {
    const { status, body } = await restoreThrough[via](collection, id, { versionId, locale }, as)
    expect(status).toBe(200)
    return body.doc as Doc
  }

  describe('in a collection with texts per language', () => {
    /** Published in English, and in French since. Returns the version from before the French text. */
    async function translatedSince(collection = 'translated') {
      const id = await create(collection)
      const [older] = await versions(collection, id)
      await save(collection, id, { puckData: puckData('Bonjour'), meta: { summary: 'Résumé' } }, { locale: 'fr' })
      await save(collection, id, { puckData: puckData('Second') })
      return { id, older }
    }

    it('keeps a language that the version has no text for, now and when the draft is published', async () => {
      const { id, older } = await translatedSince()
      expect(await restore('translated', id, older)).toMatchObject({ _status: 'draft', puckData: puckData('First') })
      expect(await visitor('translated', id)).toEqual(['Second', 'Bonjour'])
      const draft = await read('translated', id, { draft: true, locale: 'fr' })
      expect(draft).toMatchObject({ puckData: puckData('Bonjour'), meta: { summary: 'Résumé' } })

      expect((await endpoint('PATCH', `/puck/translated/${id}?locale=en`, { _status: 'published' })).status).toBe(200)
      expect(await visitor('translated', id)).toEqual(['First', 'Bonjour'])
      expect((await read('translated', id, { locale: 'fr' })).meta.summary).toBe('Résumé')
    })

    it('comes back as a draft when only a field in a group would be lost', async () => {
      const id = await create('translated')
      await save('translated', id, { puckData: puckData('Bonjour') }, { locale: 'fr' })
      const older = (await versions('translated', id)).at(-1)!
      await save('translated', id, { meta: { summary: 'Résumé', views: 5 } }, { locale: 'fr' })
      expect(await restore('translated', id, older)).toMatchObject({ _status: 'draft' })
      expect((await read('translated', id, { locale: 'fr' })).meta.summary).toBe('Résumé')
      const { meta } = await read('translated', id, { draft: true, locale: 'fr' })
      expect([meta.summary, meta.views ?? null]).toEqual(['Résumé', null])
    })

    it('shows the version as it was in the language being edited, and leaves the live text', async () => {
      const { id, older } = await translatedSince()
      const doc = await restore('translated', id, older, { locale: 'fr' })
      expect(doc._status).toBe('draft')
      expect(await visitor('translated', id)).toEqual(['Second', 'Bonjour'])
      // Payload 3.69 keeps the text that is there now, in its own restore too. Releases that
      // old have one status per page.
      const { _status } = await read('perlanguage', await create('perlanguage'), { locale: 'all' })
      expect(textOf(await read('translated', id, { draft: true, locale: 'fr' }))).toBe(typeof _status === 'object' ? null : 'Bonjour')
    })

    it('goes live, with the older texts, when no language loses its text', async () => {
      const { id } = await translatedSince()
      const complete = (await versions('translated', id)).at(-1)!
      await save('translated', id, { puckData: puckData('Salut') }, { locale: 'fr' })
      await save('translated', id, { puckData: puckData('Third') })
      expect(await restore('translated', id, complete)).toMatchObject({ _status: 'published', puckData: puckData('Second') })
      expect(await visitor('translated', id)).toEqual(['Second', 'Bonjour'])
    })

    it('goes live and keeps the other language in a collection without drafts', async () => {
      const id = await create('nodrafts', { _status: undefined })
      const [older] = await versions('nodrafts', id)
      await save('nodrafts', id, { _status: undefined, puckData: puckData('Bonjour') }, { locale: 'fr' })
      await save('nodrafts', id, { _status: undefined, puckData: puckData('Second'), isHomepage: true })
      expect(textOf(await restore('nodrafts', id, older))).toBe('First')
      expect(await visitor('nodrafts', id)).toEqual(['First', 'Bonjour'])
      expect((await read('nodrafts', id)).isHomepage).toBe(true)
    })

    it.each(['en', 'fr'])('never takes another language offline where each has its own status (editing %s)', async (locale) => {
      // Payload 3 itself cannot restore as a draft there: it stores the status in the wrong form
      if (payload.db.name === 'mongoose' && process.env.PAYLOAD_MAJOR !== '4') return
      const { id, older } = await translatedSince('perlanguage')
      expect(await restore('perlanguage', id, older, { locale })).toMatchObject({ _status: 'draft' })
      expect(await visitor('perlanguage', id)).toEqual(['Second', 'Bonjour'])

      // Here French is only a draft in the version
      const page = await create('perlanguage')
      await saveDraft('perlanguage', page, { puckData: puckData('Brouillon') }, { locale: 'fr' })
      const mixed = (await versions('perlanguage', page)).at(-1)!
      await save('perlanguage', page, { puckData: puckData('Bonjour') }, { locale: 'fr' })
      await save('perlanguage', page, { puckData: puckData('Second') })
      expect(await restore('perlanguage', page, mixed, { locale })).toMatchObject({ _status: 'draft' })
      expect(await visitor('perlanguage', page)).toEqual(['Second', 'Bonjour'])
    })
  })

  it('keeps a language that is published at the same moment', async () => {
    for (let round = 0; round < 10; round++) {
      const id = await create('translated')
      const [version] = await versions('translated', id)
      await save('translated', id, { puckData: puckData('Second') })
      const [, saved] = await Promise.allSettled([
        restore('translated', id, version),
        save('translated', id, { puckData: puckData('Bonjour') }, { locale: 'fr' }),
      ])
      // MongoDB refuses one of two writers instead of letting it wait
      if (payload.db.name !== 'mongoose') expect(saved.status).toBe('fulfilled')
      if (saved.status === 'fulfilled') expect((await visitor('translated', id))[1]).toBe('Bonjour')
    }
  })

  describe('of the homepage', () => {
    it('keeps the homepage when the version is from before it became that', async () => {
      const id = await create('pages')
      const [published] = await versions('pages', id)
      await saveDraft('pages', id, { puckData: puckData('Old draft') })
      const draft = (await versions('pages', id)).at(-1)!
      await save('pages', id, { puckData: puckData('Second'), isHomepage: true })

      // Without transactions a failure in between would leave the site without a homepage,
      // so no write may unset it, not even for a moment
      const write = vi.spyOn(payload.db, 'updateOne')
      expect(await restore('pages', id, published)).toMatchObject({ _status: 'published', isHomepage: true, puckData: puckData('First') })
      // In a transaction, the write that locks the page comes first and leaves the setting out
      expect(write.mock.calls.map(([{ data }]) => data as Doc).filter((data) => 'isHomepage' in data).map((data) => data.isHomepage)).toEqual([true])
      expect(await read('pages', id)).toMatchObject({ _status: 'published', isHomepage: true })

      // The draft must not take the homepage away when it is published
      expect(await restore('pages', id, draft)).toMatchObject({ _status: 'draft', isHomepage: true })
      expect(await read('pages', id, { draft: true })).toMatchObject({ isHomepage: true, puckData: puckData('Old draft') })
      await save('pages', id, { isHomepage: false })
    })

    it.each(['admin', 'writer'])('does not bring back a homepage from before another page took over (%s)', async (as) => {
      const id = await create('pages', { isHomepage: true })
      const [version] = await versions('pages', id)
      await save('pages', id, { isHomepage: false, puckData: puckData('Second') })
      const home = await create('pages', { isHomepage: true })

      expect(await restore('pages', id, version, { as })).toMatchObject({ _status: as === 'admin' ? 'published' : 'draft', isHomepage: false })
      expect((await visitor('pages', id))[0]).toBe(as === 'admin' ? 'First' : 'Second')
      expect((await read('pages', id, { draft: true })).isHomepage).toBe(false)
      expect([(await read('pages', id)).isHomepage, (await read('pages', home)).isHomepage]).toEqual([false, true])
      await save('pages', home, { isHomepage: false })
    })

    it.each(['admin', 'writer'])('does so in every language where the site has a homepage per language (%s)', async (as) => {
      const flags = async (id: string, draft = false) => (await read('ownhome', id, { locale: 'all', draft })).isHomepage
      const id = await create('ownhome', { isHomepage: true })
      const [version] = await versions('ownhome', id)
      await save('ownhome', id, { isHomepage: false, puckData: puckData('Second') })
      await save('ownhome', id, { isHomepage: true }, { locale: 'fr' })
      const home = await create('ownhome', { isHomepage: true })

      // On Payload 4 French is public by itself, and was not published in the version
      const { _status } = await read('ownhome', id, { locale: 'all' })
      const goesLive = as === 'admin' && typeof _status !== 'object'
      expect(await restore('ownhome', id, version, { as })).toMatchObject({ _status: goesLive ? 'published' : 'draft', isHomepage: false })
      expect(await flags(id)).toEqual({ en: false, fr: true })
      expect(await flags(id, true)).toEqual({ en: false, fr: true })
      expect((await read('ownhome', home)).isHomepage).toBe(true)
      await save('ownhome', home, { isHomepage: false })
      await save('ownhome', id, { isHomepage: false }, { locale: 'fr' })
    })
  })

  it('brings a version without a status back as a draft', async () => {
    const id = await create('pages')
    const [version] = await versions('pages', id)
    await save('pages', id, { puckData: puckData('Second') })
    // Saved before the collection had drafts
    const { docs: [stored] } = await payload.db.findVersions<Doc>({ collection: 'pages', where: { id: { equals: version } }, locale: 'all' } as never)
    const { id: _, ...versionData } = stored
    await payload.db.updateVersion({ collection: 'pages', id: version, versionData: { ...versionData, version: { ...stored.version, _status: null } } } as never)

    expect(await restore('pages', id, version)).toMatchObject({ _status: 'draft', puckData: puckData('First') })
    expect((await visitor('pages', id))[0]).toBe('Second')
  })
})
