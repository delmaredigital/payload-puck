/** The published page and the editor's Preview are filled in by the same code, as a visitor may see it. */
import type { Config as PuckConfig, Data } from '@puckeditor/core'
import { buildConfig, getPayload, handleEndpoints, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { createCollectionDataPlugin, resolveCollectionData } from '../../src/collection-data/index.js'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { addServerIntegration, getServerPreview, mapBlocks, PuckIntegrationError, resolvePuckData, type PuckResolveContext, type PuckServerIntegration } from '../../src/integrations/index.js'
import { createPuckPlugin } from '../../src/plugin/index.js'
import { testDatabase } from '../database.js'

const renderConfig = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
const loadRenderConfig = vi.fn(async () => renderConfig)
const seen: PuckResolveContext[] = []

/** Lists documents of a collection by title, as a menu would. */
const menu: PuckServerIntegration = {
  name: 'menu',
  blocks: ['Menu'],
  async resolve(data, context) {
    seen.push(context)
    return mapBlocks(data, 'Menu', async (props) => {
      if (props.from === 'broken') throw new Error('No connection to 10.0.0.1')
      const { docs } = await context.find({ collection: props.from as 'users', sort: 'id', limit: 50 })
      return { ...props, entries: docs.map((doc) => (doc as unknown as { title: string }).title), current: context.page?.id }
    })
  },
}
const signature: PuckServerIntegration = {
  name: 'signature', resolve: (data) => mapBlocks(data, 'Heading', (props) => ({ ...props, text: `${props.text}!` })),
}

let config: SanitizedConfig
let payload: Payload
let user: never
let headers: Record<string, string>
let pageId: string | number
let privatePage: string | number
const all = { overrideAccess: true } as const
const drafts = { versions: { drafts: true } }
const fields = [{ name: 'title', type: 'text', localized: true }, { name: 'related', type: 'relationship', relationTo: 'docs' }] as never

beforeAll(async () => {
  config = await buildConfig({
    secret: 'integrations-secret', telemetry: false, typescript: { autoGenerate: false }, db: await testDatabase(),
    routes: { api: '/backend' },
    localization: { locales: ['en', 'de'], defaultLocale: 'en' },
    // Payload 3 needs this for `localizeStatus`, Payload 4 no longer has it
    ...({ experimental: { localizeStatus: true } } as object),
    admin: { user: 'users' },
    collections: [
      { slug: 'users', auth: true, access: { admin: ({ req }) => (req.user as { email?: string } | null)?.email !== 'guest@example.com' }, fields: [] },
      { slug: 'members', auth: true, fields: [] },
      { slug: 'media', fields: [] },
      // Anyone may read, drafts too: the published filter has to come from `find`.
      { slug: 'docs', ...drafts, access: { read: () => true }, fields },
      // Each language is published on its own
      { slug: 'plays', versions: { drafts: { localizeStatus: true } as never }, access: { read: () => true }, fields },
      { slug: 'internal', access: { read: ({ req }) => Boolean(req.user) }, fields },
      { slug: 'pages', ...drafts, access: { read: ({ req }) => (req.user ? (req.locale === 'de' ? true : { title: { not_equals: 'Private' } }) : { _status: { equals: 'published' } }) as never }, fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }] },
    ],
    plugins: [
      createCollectionDataPlugin({ sources: { docs: { token: 'doc', fields: { title: true } } } }),
      createPuckPlugin({ renderConfig: loadRenderConfig, serverIntegrations: [menu] }),
      // A package of its own, without payload-puck as a dependency
      (incoming) => ({ ...incoming, custom: { ...incoming.custom, puckServerIntegrations: [...(incoming.custom?.puckServerIntegrations ?? []), signature] } }),
    ],
  })
  payload = await getPayload({ config })
  const login = async (collection: 'users', email: string) => {
    const data = { email, password: 'a-long-password' }
    const doc = await payload.create({ ...all, collection, data: data as never })
    return { user: { ...doc, collection } as never, headers: { 'Content-Type': 'application/json', Authorization: `JWT ${(await payload.login({ collection, data: data as never })).token}` } }
  }
  ;({ user, headers } = await login('users', 'editor@example.com'))
  guest = (await login('users', 'guest@example.com')).headers
  member = (await login('members' as 'users', 'member@example.com')).headers
  const doc = async (collection: string, title: string, status?: string, more = {}) => (await payload.create({
    ...all, collection: collection as never, draft: status === 'draft', data: { title, ...(status && { _status: status }), ...more } as never,
  }) as { id: string | number }).id
  const live = await doc('docs', 'Live', 'published')
  const hidden = await doc('docs', 'Never published', 'draft')
  await payload.update({ ...all, collection: 'docs' as never, id: live, locale: 'de' as never, data: { title: 'Öffentlich', related: hidden, _status: 'published' } as never })
  await payload.update({ ...all, collection: 'docs' as never, id: live, draft: true, data: { title: 'Newer draft', _status: 'draft' } as never })
  const both = await doc('plays', 'Hamlet', 'published')
  await payload.update({ ...all, collection: 'plays' as never, id: both, locale: 'de' as never, data: { title: 'Hamlet auf Deutsch', _status: 'published' } as never })
  const english = await doc('plays', 'Macbeth', 'published')
  await payload.update({ ...all, collection: 'plays' as never, id: english, locale: 'de' as never, draft: true, data: { title: 'Noch geheim', _status: 'draft' } as never })
  await doc('internal', 'Internal')
  pageId = await doc('pages', 'Home', 'draft', { slug: 'home' })
  privatePage = await doc('pages', 'Private', 'draft', { slug: 'private' })
}, 60_000)
let guest: Record<string, string>
let member: Record<string, string>
afterAll(() => payload?.destroy())
beforeEach(() => { seen.length = 0; loadRenderConfig.mockClear() })

const page = (...content: unknown[]) => ({ root: { props: {} }, content }) as unknown as Data
const Menu = (from: string, id = 'menu', more = {}) => ({ type: 'Menu', props: { id, from, ...more } })
const entries = (data: Data, index = 0) => (data.content[index].props as unknown as { entries: string[] }).entries
const post = async (body: unknown, as: Record<string, string> = headers) => {
  const response = await handleEndpoints({ config, request: new Request('http://localhost/backend/puck-integrations/resolve', { method: 'POST', headers: { 'Content-Type': 'application/json', ...as }, body: JSON.stringify(body) }) })
  return { status: response.status, cache: response.headers.get('Cache-Control'), body: await response.json() as { data: Data; error?: string; integration?: string } }
}

it('shows a visitor published documents only, whatever the read rule allows', async () => {
  const data = page(Menu('docs'), Menu('internal', 'b'))
  const original = structuredClone(data)
  const result = await resolvePuckData(data, { payload })
  expect(entries(result)).toEqual(['Live'])
  expect(entries(result, 1)).toEqual([])
  expect(data).toEqual(original)
})

it('reads in the language of the page, and ignores one the site does not have', async () => {
  const titles = async (locale: string) => entries(await resolvePuckData(page(Menu('docs')), { payload, locale }))
  expect(await titles('de')).toEqual(['Öffentlich'])
  expect(await titles('xx')).toEqual(['Live'])
})

it('reads in another language when asked, with what is published in that one', async () => {
  await resolvePuckData(page(Menu('docs')), { payload, locale: 'en' })
  const titles = async (locale?: string) => (await seen[0].find({ collection: 'plays' as never, sort: 'id', locale })).docs.map((doc) => (doc as unknown as { title: string }).title)
  expect(await titles()).toEqual(['Hamlet', 'Macbeth'])
  expect(await titles('en')).toEqual(['Hamlet', 'Macbeth'])
  expect(await titles('de')).toEqual(['Hamlet auf Deutsch'])
  for (const wrong of ['all', '*', 'xx', '']) await expect(titles(wrong)).rejects.toThrow('no language')
})

it('shows drafts only in the draft view of a signed-in user', async () => {
  const read = async (preview: object) => entries(await resolvePuckData(page(Menu('docs')), { payload, preview: preview as never }))
  expect(await read({ user, draft: true })).toEqual(['Newer draft', 'Never published'])
  expect(await read({ user })).toEqual(['Live'])
  await expect(read({ user: null, draft: true })).rejects.toThrow('signed-in user')
})

it('keeps the limits of `find` when an integration asks for more, and leaves related documents as IDs', async () => {
  await resolvePuckData(page(Menu('docs')), { payload })
  const more = { collection: 'docs', overrideAccess: true, draft: true, depth: 2, user, req: { user }, where: { or: [{ title: { exists: true } }, { _status: { equals: 'draft' } }] } }
  const { docs } = await seen[0].find(more as never)
  expect(docs).toMatchObject([{ title: 'Live' }])
  expect(['string', 'number']).toContain(typeof (docs[0] as unknown as { related: unknown }).related)
})

it('prepares Preview as the published page, for a visitor and with the unsaved page', async () => {
  const data = page(Menu('docs'), Menu('internal', 'b'), { type: 'Heading', props: { id: 'text', text: 'Unsaved' } })
  const options = { page: { collection: 'pages', id: pageId }, locale: 'de' }
  const { status, cache, body } = await post({ data, ...options })
  expect({ status, cache }).toEqual({ status: 200, cache: 'private, no-store' })
  expect(body.data).toEqual(await resolvePuckData(data, { payload, ...options }))
  expect(entries(body.data)).toEqual(['Öffentlich'])
  expect(entries(body.data, 1)).toEqual([])
  expect(body.data.content[0].props).toMatchObject({ current: pageId })
  expect(body.data.content[2].props).toMatchObject({ text: 'Unsaved!' })
  expect(seen.map(({ user }) => user)).toEqual([null, null])
})

it('takes neither a user nor drafts from the request', async () => {
  const { body } = await post({ data: page(Menu('docs'), Menu('internal', 'b')), user, draft: true, preview: { user, draft: true } })
  expect(entries(body.data)).toEqual(['Live'])
  expect(entries(body.data, 1)).toEqual([])
})

it('refuses everyone who may not use the admin', async () => {
  const body = { data: page(Menu('docs')) }
  expect((await post(body, {})).status).toBe(401)
  expect((await post(body, guest)).status).toBe(403)
  expect((await post(body, member)).status).toBe(403)
  expect(seen).toEqual([])
})

it('refuses a page the editor may not open, and one that does not exist', async () => {
  const status = async (page_: unknown) => (await post({ data: page(Menu('docs')), page: page_ })).status
  expect(await status({ collection: 'pages', id: pageId })).toBe(200)
  expect(await status({ collection: 'pages', id: String(pageId) })).toBe(200)
  expect(await status({ collection: 'pages', id: privatePage })).toBe(404)
  expect(await status({ collection: 'pages', id: typeof pageId === 'number' ? 99999 : 'f'.repeat(24) })).toBe(404)
  expect(await status({ collection: 'pages', id: ` ${pageId}` })).toBe(404)
  expect(await status({ collection: 'users', id: 1 })).toBe(404)
  // A rule can depend on the language, and the editor opened the page in this one.
  expect((await post({ data: page(Menu('docs')), page: { collection: 'pages', id: privatePage }, locale: 'de' })).status).toBe(200)
  expect(await status('pages')).toBe(404)
})

it.each([[null], [{}], [{ data: [] }], [{ data: { content: {} } }], [{ data: page(), locale: 'xx' }]])('refuses %j', async (body) => {
  expect((await post(body)).status).toBe(400)
})

it('says which integration failed, and nothing more', async () => {
  const data = page(Menu('broken'))
  const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
  const answer = await post({ data })
  expect(answer).toMatchObject({ status: 500, body: { integration: 'menu' } })
  expect(JSON.stringify(answer.body)).not.toContain('10.0.0.1')
  expect(error).toHaveBeenCalledOnce()
  error.mockRestore()
  const failure = await resolvePuckData(data, { payload }).catch((reason: unknown) => reason)
  expect(failure).toBeInstanceOf(PuckIntegrationError)
  expect(failure).toMatchObject({ integration: 'menu', cause: { message: 'No connection to 10.0.0.1' } })
})

const list = { type: 'CollectionList', props: { id: 'list', source: 'docs', preset: 'all', limit: 3, order: 'default', content: [
  { type: 'Heading', props: { id: 'title', text: '{doc.title}' } }, Menu('docs', 'inner'),
] } }
type Row = { content: { type: string; props: Record<string, unknown> }[] }
const rows = (data: Data) => (data.content[0].props as unknown as { rows: Row[] }).rows

it('fills lists first, wherever they are listed, so that every copy of a block inside is filled', async () => {
  const collections: string[] = []
  const result = await resolvePuckData(page(list), { payload, onDependencies: (slugs) => collections.push(...slugs) })
  expect(rows(result)).toHaveLength(1)
  expect(rows(result)[0].content.map(({ props }) => props.text ?? props.entries)).toEqual(['Live!', ['Live']])
  expect(collections).toEqual(['docs'])
  expect((await post({ data: page(list) })).body.data).toEqual(result)
})

it('refuses a page that is filled in already, for whoever that was', async () => {
  const drafts = await resolveCollectionData(page(list), { payload, config: renderConfig, preview: { user, draft: true } })
  await expect(resolvePuckData(drafts, { payload })).rejects.toThrow('filled in already')
  const both = await resolvePuckData(page(list), { payload })
  await expect(resolvePuckData(both, { payload })).rejects.toThrow('filled in already')
  await expect(resolveCollectionData(both, { payload, config: renderConfig })).rejects.toThrow('filled in already')
  // Nothing was done here, so the page can still be filled in.
  const data = page(list)
  await resolveCollectionData(data, { payload, config: baseConfig })
  expect(rows(await resolvePuckData(data, { payload }))).toHaveLength(1)
})

it('takes no records from what a page has stored', async () => {
  const forged = page({ ...list, props: { ...list.props, rows: [{ content: [{ type: 'Heading', props: { id: 'x', text: 'Forged' } }] }] } })
  expect(JSON.stringify(await resolvePuckData(forged, { payload }))).not.toContain('Forged')
})

it('never changes the page it is given, which can come from a cache', async () => {
  const careless: PuckServerIntegration = { name: 'a', resolve: (data) => { (data.content[0].props as unknown as { text: string }).text += '!'; return data } }
  const own = { config: { custom: { puckServerIntegrations: [careless] } } } as unknown as Payload
  const data = page({ type: 'Heading', props: { id: 'h', text: 'hi' } })
  for (const _ of [1, 2]) expect((await resolvePuckData(data, { payload: own, config: renderConfig })).content[0].props).toMatchObject({ text: 'hi!' })
  expect(data.content[0].props).toMatchObject({ text: 'hi' })
})

it('reports a collection also when it shows nothing, and nothing for a draft view', async () => {
  const onDependencies = vi.fn()
  await resolvePuckData(page(Menu('internal')), { payload, onDependencies })
  expect(onDependencies.mock.calls).toEqual([[['internal']]])
  await resolvePuckData(page(Menu('internal')), { payload, onDependencies, preview: { user, draft: true } })
  expect(onDependencies).toHaveBeenCalledOnce()
})

it('loads the render config only when it is needed, and takes the one it is given', async () => {
  const none = { config: { custom: {} } } as unknown as Payload
  expect(await resolvePuckData(page(), { payload: none })).toEqual(page())
  expect(await resolvePuckData(null, { payload })).toBeNull()
  await resolvePuckData(page(Menu('docs')), { payload, config: { components: {} } as PuckConfig })
  expect(loadRenderConfig).not.toHaveBeenCalled()
  expect(seen[0].config).toEqual({ components: {} })
  const unset = { config: { custom: { puckServerIntegrations: [signature] } } } as unknown as Payload
  await expect(resolvePuckData(page(), { payload: unset })).rejects.toThrow('renderConfig')
})

it('leaves hidden blocks alone, and changes blocks in slots and old drop zones', async () => {
  const data = {
    ...page({ type: 'Section', props: { id: 's', content: [{ type: 'A', props: { id: 'in', inner: [{ type: 'A', props: { id: 'deep' } }] } }] } },
      { type: 'A', props: { id: 'hidden', _visibility: { hidden: true } } }),
    root: { props: { banner: [{ type: 'A', props: { id: 'root' } }] } }, zones: { 's:zone': [{ type: 'A', props: { id: 'zone' } }] },
  } as unknown as Data
  const ids: string[] = []
  // A change that itself looks like a block is not changed again.
  const result = await mapBlocks(data, 'A', (props) => { ids.push(props.id); return { ...props, done: [{ type: 'A', props: { id: 'new' } }] } })
  expect(ids.sort()).toEqual(['deep', 'in', 'root', 'zone'])
  expect(JSON.stringify(result).match(/"done"/g)).toHaveLength(4)
})

it('tells the editor what the server fills in, with the address of the API', () => {
  expect(getServerPreview(payload)).toEqual({
    url: '/backend/puck-integrations/resolve',
    integrations: [{ name: 'collection-data', blocks: ['CollectionList'] }, { name: 'menu', blocks: ['Menu'] }, { name: 'signature' }],
  })
})

it('changes nothing for a site that does not set `renderConfig`, or has no endpoints', async () => {
  const build = async (options: object) => {
    const built = await buildConfig({ secret: 'x', db: await testDatabase(), collections: [{ slug: 'users', auth: true, fields: [] }, { slug: 'media', fields: [] }], plugins: [createPuckPlugin(options), createCollectionDataPlugin({ sources: {} })] })
    return { built, preview: getServerPreview({ config: built } as Payload), paths: built.endpoints.filter(({ path }) => path === '/puck-integrations/resolve').length }
  }
  expect(await build({})).toMatchObject({ preview: undefined, paths: 0 })
  expect(await build({ renderConfig: loadRenderConfig, enableEndpoints: false })).toMatchObject({ preview: undefined, paths: 0 })
  expect(await build({ renderConfig: loadRenderConfig })).toMatchObject({ preview: { url: '/api/puck-integrations/resolve' }, paths: 1 })
  expect(loadRenderConfig).not.toHaveBeenCalled()
})

it('uses the first of two integrations with one name', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const listed = addServerIntegration({ custom: { other: 1 } } as never, menu, { ...signature, name: 'menu' })
  expect(listed.custom).toMatchObject({ other: 1 })
  expect((await resolvePuckData(page({ type: 'Heading', props: { id: 't', text: 'As is' } }), { payload: { config: listed } as never, config: renderConfig })).content[0].props).toMatchObject({ text: 'As is' })
  vi.restoreAllMocks()
})
