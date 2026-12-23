/**
 * A site's own `afterChange` hook can save another page with the same `req`, and that save
 * inherits the request's `context`. What the plugin puts there is about one page only.
 */

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { NextRequest } from 'next/server'
import { buildConfig, createLocalReq, getPayload, type CollectionAfterChangeHook, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPuckApiRoutesVersions, createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createRestoreHandler, createUpdateHandler } from '../../src/endpoints/index.js'
import { createIsHomepageUniqueHook } from '../../src/plugin/index.js'

type Id = string | number
type Doc = Record<string, any> & { id: Id }

let config: SanitizedConfig
let payload: Payload
let user: Doc

/** What the site's hook saves once, the next time that the page `after` changes. */
let nested: { after: Id; collection: string; id: Id; data: object; locale?: string; draft?: boolean } | undefined
const siteHook: CollectionAfterChangeHook = async ({ doc, req }) => {
  if (!nested || nested.after !== doc.id) return
  const { after: _, ...save } = nested
  nested = undefined
  await req.payload.update({ ...save, req, overrideAccess: true } as never)
}

const collections = ['pages', 'nodrafts', 'ownhome']
beforeAll(async () => {
  const collection = (slug: string, options: object = {}, localized = false) => ({
    slug, ...options, access: { create: () => true, read: () => true, update: () => true, readVersions: () => true },
    hooks: { beforeChange: [createIsHomepageUniqueHook()], afterChange: [siteHook] },
    fields: [
      { name: 'title', type: 'text' }, { name: 'slug', type: 'text', localized: true }, { name: 'editorVersion', type: 'text' }, { name: 'puckData', type: 'json' },
      { name: 'isHomepage', type: 'checkbox', localized },
    ],
  })
  config = await buildConfig({
    secret: 'nested-saves-test', telemetry: false, typescript: { autoGenerate: false },
    localization: { locales: ['en', 'fr'], defaultLocale: 'en' },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      collection('pages', { versions: { drafts: true } }), collection('nodrafts', { versions: true }), collection('ownhome', { versions: { drafts: true } }, true),
    ],
  } as never)
  payload = await getPayload({ config })
  user = { ...(await payload.create({ collection: 'users', overrideAccess: true, data: { email: 'editor@example.test', password: 'nested-test' } as never })), collection: 'users' } as never
}, 60_000)

afterAll(() => payload?.destroy())

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  nested = undefined
  for (const collection of collections) await payload.delete({ collection, overrideAccess: true, where: { id: { exists: true } } } as never)
  return () => vi.restoreAllMocks()
})

const create = (collection: string, data: object) =>
  payload.create({ collection, overrideAccess: true, data: { _status: 'published', ...data } } as never) as unknown as Promise<Doc>
const read = (collection: string, id: Id, options: object = {}) => payload.findByID({ collection, id, overrideAccess: true, ...options } as never) as unknown as Promise<Doc>
const homepages = async (collection: string, locale = 'en') =>
  ((await payload.find({ collection, overrideAccess: true, locale, where: { isHomepage: { equals: true } } } as never)).docs as unknown as Doc[]).map((doc) => doc.title)

const send = {
  endpoint: async (kind: 'patch' | 'restore', collection: string, id: Id, body: object, locale?: string) => {
    const req = await createLocalReq({ user: user as never }, payload)
    Object.assign(req, { routeParams: { collection, id: String(id) }, query: { ...(locale && { locale }) }, json: async () => body })
    const response = await (kind === 'patch' ? createUpdateHandler : createRestoreHandler)({ collections })(req)
    return response.status
  },
  factory: async (kind: 'patch' | 'restore', collection: string, id: Id, body: object, locale?: string) => {
    const settings = { collection, payloadConfig: Promise.resolve(config), auth: { authenticate: async () => ({ authenticated: true, user }) } } as never
    const handler = kind === 'patch' ? createPuckApiRoutesWithId(settings).PATCH : createPuckApiRoutesVersions(settings).POST
    const request = new NextRequest(`http://localhost/x${locale ? `?locale=${locale}` : ''}`, { method: 'POST', body: JSON.stringify(body) })
    return (await handler(request, { params: Promise.resolve({ id: String(id) }) })).status
  },
}

describe.each(['endpoint', 'factory'] as const)('a save by a site hook during a request to the %s', (via) => {
  describe.each(['pages', 'nodrafts'])('in %s', (collection) => {
    const restoreFirst = async (page: Doc) => {
      const { docs } = await payload.findVersions({ collection, overrideAccess: true, where: { parent: { equals: page.id } }, sort: 'createdAt' } as never)
      return send[via]('restore', collection, page.id, { versionId: docs[0].id })
    }

    it('makes no second homepage while the homepage is restored', async () => {
      const home = await create(collection, { title: 'Home', isHomepage: true })
      const other = await create(collection, { title: 'Other' })
      nested = { after: home.id, collection, id: other.id, data: { title: 'Touched' } }
      expect(await restoreFirst(home)).toBe(200)
      expect(await read(collection, other.id)).toMatchObject({ title: 'Touched' })
      expect(await homepages(collection)).toEqual(['Home'])
    })

    it('keeps the homepage while another page is restored', async () => {
      const home = await create(collection, { title: 'Home', isHomepage: true })
      const page = await create(collection, { title: 'Page' })
      nested = { after: page.id, collection, id: home.id, data: { title: 'Touched' } }
      expect(await restoreFirst(page)).toBe(200)
      expect(await homepages(collection)).toEqual(['Touched'])
    })

    it('can change the previous homepage during a swap', async () => {
      const old = await create(collection, { title: 'Old', isHomepage: true })
      const next = await create(collection, { title: 'Next' })
      nested = { after: next.id, collection, id: old.id, data: { title: 'Touched' } }
      expect(await send[via]('patch', collection, next.id, { swapHomepage: true, isHomepage: true, _status: 'published' })).toBe(200)
      expect(await homepages(collection)).toEqual(['Next'])
      expect(await read(collection, old.id)).toMatchObject({ title: 'Touched' })
    })

    it('cannot make a third page the homepage during a swap', async () => {
      await create(collection, { title: 'Old', isHomepage: true })
      const next = await create(collection, { title: 'Next' })
      const third = await create(collection, { title: 'Third' })
      nested = { after: next.id, collection, id: third.id, data: { isHomepage: true } }
      expect(await send[via]('patch', collection, next.id, { swapHomepage: true, isHomepage: true, _status: 'published' })).not.toBe(200)
      expect((await read(collection, third.id)).isHomepage).not.toBe(true)
    })
  })

  it('is checked in its own language', async () => {
    await create('ownhome', { title: 'English home', isHomepage: true })
    const page = await create('ownhome', { title: 'Page' })
    const other = await create('ownhome', { title: 'Other' })
    nested = { after: page.id, collection: 'ownhome', id: other.id, locale: 'en', data: { isHomepage: true } }
    await send[via]('patch', 'ownhome', page.id, { title: 'Changed', _status: 'published' }, 'fr')
    expect(nested).toBeUndefined()
    expect(await homepages('ownhome')).toEqual(['English home'])
  })
})

it('still lets a site skip the check with `skipIsHomepageHook: true`', async () => {
  await create('pages', { title: 'One', isHomepage: true })
  const two = await create('pages', { title: 'Two' })
  await payload.update({ collection: 'pages', id: two.id, overrideAccess: true, data: { isHomepage: true }, context: { skipIsHomepageHook: true } } as never)
  expect((await homepages('pages')).sort()).toEqual(['One', 'Two'])
})
