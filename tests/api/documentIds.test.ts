// @vitest-environment node
/**
 * A page has one id, and databases find it by other spellings too: `01` or `1e0` for
 * page 1, a UUID in capitals on Postgres. A rule that refuses one page by its id must
 * hold for all of them, on every route.
 */

import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Payload, type PayloadHandler, type SanitizedConfig } from 'payload'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPromptApiRoutesWithId } from '../../src/ai/plugins/promptApiRoutes.js'
import { createPuckApiRoutesVersions, createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createContextDeleteHandler, createContextUpdateHandler } from '../../src/endpoints/context.js'
import {
  createDeleteHandler, createGetHandler, createRestoreHandler, createUpdateHandler, createVersionsHandler,
} from '../../src/endpoints/index.js'
import { createPromptsDeleteHandler, createPromptsUpdateHandler } from '../../src/endpoints/prompts.js'
import { canonicalNumber, typedId } from '../../src/utils/documentId.js'
import { localRequest } from '../../src/utils/localRequest.js'
import { testDatabase } from '../database.js'

// The route factories ask Payload for its one site. This file has several.
const current = vi.hoisted(() => ({ site: undefined as unknown }))
vi.mock('payload', async (original) => {
  const actual = await original<typeof import('payload')>()
  return { ...actual, getPayload: async (options: { key?: string }) => (options.key ? actual.getPayload(options as never) : current.site) }
})

type Id = string | number
type Doc = Record<string, unknown> & { id: Id }

const capitals = (id: Id) => String(id).toUpperCase()
const kinds: { name: string; idType?: 'uuid'; field?: 'text' | 'number'; ids?: [Id, Id]; spellings: (id: Id) => string[] }[] = [
  { name: 'numbers', spellings: (id) => [`0${id}`, ` ${id}`, `${id} `, `${id}.0`, `${id}e0`, `+${id}`, `0x${Number(id).toString(16)}`, `${id}\n`] },
  { name: 'numbers of its own', field: 'number', ids: [-5, 12], spellings: (id) => [`${id}.0`, ` ${id}`, `${id}e0`, `-05`] },
  { name: 'numbers of its own, among UUIDs', idType: 'uuid', field: 'number', ids: [-5, 12], spellings: (id) => [`${id}.0`, ` ${id}`, `${id}e0`, `-05`] },
  { name: 'UUIDs', idType: 'uuid', spellings: (id) => [capitals(id), ` ${id}`, `${id} `, `{${id}}`, String(id).replaceAll('-', '')] },
  { name: 'text of its own', field: 'text', ids: ['about', 'other'], spellings: (id) => [capitals(id), ` ${id}`, `${id} `, 'About'] },
]

/** What the hooks and access rules were asked about, and which id they refuse. */
const asked = { hooks: [] as unknown[], rules: [] as unknown[] }
let refused: Id | undefined
const rule = ({ id }: { id?: Id }) => {
  if (id !== undefined) asked.rules.push(id)
  return id === undefined || id !== refused
}
const hook = async (_user: unknown, id: string) => {
  asked.hooks.push(id)
  return { allowed: id !== String(refused) }
}

describe.each(kinds)('a collection whose ids are $name', ({ name, idType, field, ids, spellings }) => {
  let payload: Payload
  let config: SanitizedConfig
  let user: Doc
  let page: Doc
  let other: Doc
  let version: Id
  /** The page's id as a rule gets it from Payload's own REST API. */
  let ruleId: Id

  const create = (title: string, id?: Id) =>
    payload.create({ collection: 'pages', overrideAccess: true, data: { ...(id !== undefined && { id }), title, _status: 'published' } as never }) as unknown as Promise<Doc>
  const live = (id: Id) =>
    payload.findByID({ collection: 'pages', id, overrideAccess: true, disableErrors: true }) as unknown as Promise<Doc | null>
  const versions = async (id: Id) =>
    (await payload.findVersions({ collection: 'pages', overrideAccess: true, where: { parent: { equals: id } }, sort: 'createdAt' })).docs as unknown as Doc[]

  /** The ids that rules are asked about for one request to Payload's own REST API. */
  const askedByRest = async (method: string, path: string, body?: object) => {
    asked.rules = []
    const request = new Request(`http://localhost/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) })
    const response = await handleEndpoints({ config, request, payloadInstanceCacheKey: name })
    expect(response.status, `${method} ${path}`).toBe(200)
    return [...new Set(asked.rules)]
  }

  beforeAll(async () => {
    const access = { create: () => true, read: rule, update: rule, delete: rule, readVersions: () => true }
    config = await buildConfig({
      secret: 'document-ids-test', telemetry: false, typescript: { autoGenerate: false },
      db: await testDatabase(idType),
      collections: [
        { slug: 'users', auth: true, fields: [] },
        {
          slug: 'pages', versions: { drafts: true }, access: access as never,
          fields: [
            ...(field ? [{ name: 'id', type: field, required: true } as never] : []),
            { name: 'title', type: 'text' }, { name: 'puckData', type: 'json' }, { name: 'editorVersion', type: 'text' },
          ],
        },
        ...['puck-ai-prompts', 'puck-ai-context'].map((slug) => ({ slug, access: access as never, fields: [{ name: 'label', type: 'text' as const }] })),
      ],
    })
    payload = await getPayload({ config, key: name } as never)
    user = {
      ...(await payload.create({ collection: 'users', overrideAccess: true, data: { email: 'editor@example.test', password: 'ids-test' } as never })), collection: 'users',
    } as unknown as Doc
  }, 60_000)

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    current.site = payload
    refused = undefined
    for (const id of ids ?? []) if (await live(id)) await payload.delete({ collection: 'pages', id, overrideAccess: true })
    page = await create('Live', ids?.[0])
    other = await create('Other', ids?.[1])
    version = (await versions(page.id))[0].id
    ruleId = (await askedByRest('GET', `/pages/${page.id}`))[0] as Id
    asked.hooks = []
    asked.rules = []
  })

  /** Every route and method that takes the id of a page. */
  const routes = () => {
    const auth = { authenticate: async () => ({ authenticated: true, user }) as never, canView: hook, canEdit: hook, canPublish: hook, canDelete: hook }
    const settings = { payloadConfig: Promise.resolve(config), collection: 'pages', auth }
    const byId = createPuckApiRoutesWithId(settings as never)
    const history = createPuckApiRoutesVersions(settings as never)
    type Handler = (request: NextRequest, context: { params: Promise<{ id: string }> }) => Promise<Response>
    const factory = (handler: Handler, body?: unknown) => (id: string) =>
      handler(
        new NextRequest('http://localhost/api/puck/pages/x', body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        { params: Promise.resolve({ id }) }
      )
    const endpoint = (handler: PayloadHandler, body?: unknown) => async (id: string) => {
      const req = await localRequest(payload, { user })
      return handler(Object.assign(req, { routeParams: { collection: 'pages', id }, json: async () => body }) as never)
    }
    const options = { collections: ['pages'] }
    const change = { title: 'Changed', _status: 'published' }
    return {
      'factory GET': factory(byId.GET),
      'factory PATCH, publishing': factory(byId.PATCH, change),
      'factory PATCH, a draft': factory(byId.PATCH, { title: 'Changed', draft: true }),
      'factory PATCH, no status': factory(byId.PATCH, { title: 'Changed' }),
      'factory PATCH, unpublishing': factory(byId.PATCH, { unpublish: true }),
      'factory DELETE': factory(byId.DELETE),
      'factory versions GET': factory(history.GET),
      'factory restore': factory(history.POST, { versionId: version }),
      'endpoint GET': endpoint(createGetHandler(options)),
      'endpoint PATCH, publishing': endpoint(createUpdateHandler(options), change),
      'endpoint PATCH, a draft': endpoint(createUpdateHandler(options), { title: 'Changed', _status: 'draft' }),
      'endpoint PATCH, unpublishing': endpoint(createUpdateHandler(options), { unpublish: true }),
      'endpoint DELETE': endpoint(createDeleteHandler(options)),
      'endpoint versions GET': endpoint(createVersionsHandler(options)),
      'endpoint restore': endpoint(createRestoreHandler(options), { versionId: version }),
    }
  }
  const names = [
    'factory GET', 'factory PATCH, publishing', 'factory PATCH, a draft', 'factory PATCH, no status', 'factory PATCH, unpublishing',
    'factory DELETE', 'factory versions GET', 'factory restore', 'endpoint GET', 'endpoint PATCH, publishing', 'endpoint PATCH, a draft',
    'endpoint PATCH, unpublishing', 'endpoint DELETE', 'endpoint versions GET', 'endpoint restore',
  ] as (keyof ReturnType<typeof routes>)[]

  it('covers every route', () => expect(Object.keys(routes())).toEqual(names))

  it.each(names)('%s refuses the page under every spelling of its id', async (route) => {
    // Payload's restore takes the id from the version, where a number stays one among UUIDs
    refused = route === 'endpoint restore' ? page.id : ruleId
    const before = [await live(page.id), (await versions(page.id)).length]
    asked.hooks = []
    asked.rules = []
    // Payload has no access rule per page for its version history
    const listsVersions = route === 'endpoint versions GET'
    expect((await routes()[route](String(page.id))).status).toBe(listsVersions ? 200 : 403)

    for (const spelling of spellings(page.id)) {
      const response = await routes()[route](spelling)
      // A text that no page has as its id has no versions either
      const listsNone = route === 'factory versions GET' && response.status === 200 && (await response.json()).docs.length === 0
      const answers = typeof page.id === 'string' && (listsVersions || listsNone) ? [200] : [403, 404]
      expect(answers, `${JSON.stringify(spelling)}: ${response.status}`).toContain(response.status)
    }
    expect([await live(page.id), (await versions(page.id)).length]).toEqual(before)
    // Numbers get one spelling only. Hooks get a string.
    if (typeof page.id === 'number') {
      expect(new Set(asked.hooks)).toEqual(new Set(route.startsWith('factory') ? [String(page.id)] : []))
      expect(asked.rules.every((id) => id === ruleId || (route.endsWith('restore') && id === page.id))).toBe(true)
    }
  })

  it.each([['GET', 'GET'], ['PATCH', 'PATCH, publishing'], ['DELETE', 'DELETE'], ['restore', 'restore']])('asks the rules about the same id as Payload does (%s)', async (method, route) => {
    const target = String(page.id)
    const rest = method === 'restore'
      ? await askedByRest('POST', `/pages/versions/${version}`)
      : await askedByRest(method, `/pages/${target}`, method === 'PATCH' ? { title: 'Rest', _status: 'published' } : undefined)
    expect(rest).toHaveLength(1)
    for (const via of ['factory', 'endpoint'] as const) {
      if (method === 'DELETE') {
        if (ids) { if (!(await live(page.id))) await create('Again', page.id) } else page = await create('Again')
      }
      asked.rules = []
      expect((await routes()[`${via} ${route}` as 'factory GET'](String(page.id))).status).toBe(200)
      // Before it restores, the plugin also reads the page and asks who may publish it
      const wanted = method === 'DELETE' && !ids ? [typeof rest[0] === 'number' ? page.id : String(page.id)] : method === 'restore' ? [...new Set([...rest, ruleId])] : rest
      expect(new Set(asked.rules), via).toEqual(new Set(wanted))
    }
  })

  it.each(names)('%s works with the id itself', async (route) => {
    const [target, second] = route.endsWith('restore') ? [page, other] : [other, page]
    refused = typeof ruleId === 'number' ? second.id : String(second.id)
    const response = await routes()[route](String(target.id))
    expect(response.status).toBe(200)
    if (route.startsWith('factory')) expect(new Set(asked.hooks)).toEqual(new Set([String(target.id)]))
    if (route.includes('publishing') && !route.includes('unpublishing')) expect(await live(target.id)).toMatchObject({ title: 'Changed' })
  })

  it.each(['factory restore', 'endpoint restore'] as const)('%s takes a version by its own id only', async (route) => {
    const own = version
    for (const spelling of typeof own === 'number' ? [`0${own}`, ` ${own}`, `${own}.0`, `0x${own.toString(16)}`, { equals: own }] : [` ${own}`, `{${own}}`, { equals: own }]) {
      version = spelling as never
      expect((await routes()[route](String(page.id))).status, JSON.stringify(spelling)).toBe(404)
    }
    version = String(own)
    expect((await routes()[route](String(page.id))).status).toBe(200)
  })

  it('answers 404 for a page that does not exist', async () => {
    const unknown = typeof page.id === 'number' ? ['987654', ...(field ? [] : ['1.5']), 'abc'] : idType ? ['00000000-0000-4000-8000-000000000000', 'abc'] : ['nothing']
    for (const route of ['factory GET', 'factory PATCH, publishing', 'factory DELETE', 'endpoint GET', 'endpoint PATCH, publishing', 'endpoint DELETE'] as const) {
      for (const id of unknown) expect((await routes()[route](id)).status, `${route} ${id}`).toBe(404)
    }
  })

  it.runIf(field === 'number')('treats page 0 as Payload does', async () => {
    if (!(await live(0))) await create('Zero', 0)
    const byRest = async (method: string) => {
      const request = new Request('http://localhost/api/pages/0', { method, headers: { 'Content-Type': 'application/json' }, ...(method === 'PATCH' && { body: '{"title":"Rest"}' }) })
      return (await handleEndpoints({ config, request, payloadInstanceCacheKey: name })).status
    }
    const writes = ['factory PATCH, publishing', 'endpoint PATCH, publishing', 'factory PATCH, unpublishing', 'endpoint PATCH, unpublishing', 'factory DELETE', 'endpoint DELETE'] as const

    // A rule can refuse it, by the type that Payload gives
    refused = typeof ruleId === 'number' ? 0 : '0'
    expect(await byRest('GET')).toBe(403)
    for (const route of ['factory GET', 'endpoint GET', ...writes] as const) expect((await routes()[route]('0')).status, route).not.toBe(200)
    expect(await live(0)).toMatchObject({ title: 'Zero' })

    refused = undefined
    expect(await byRest('GET')).toBe(200)
    for (const route of ['factory GET', 'endpoint GET'] as const) expect((await routes()[route]('0')).status, route).toBe(200)
    if (typeof ruleId === 'number') {
      // The number 0 is no id to Payload when it writes. That must not become a write to every page.
      expect(await byRest('PATCH')).toBe(400)
      for (const route of writes) expect((await routes()[route]('0')).status, route).toBe(400)
      expect(await live(0)).toMatchObject({ title: 'Zero' })
    }
    expect(await live(page.id)).toMatchObject({ title: 'Live', _status: 'published' })
  })

  it('gives the rules of AI prompts and context the id as Payload does', async () => {
    const own = createPromptApiRoutesWithId({ payloadConfig: Promise.resolve(config), auth: { authenticate: async () => ({ authenticated: true, user }) } } as never)
    const context = () => ({ params: Promise.resolve({ id }) })
    let id = ''
    const viaEndpoint = (handler: PayloadHandler) => async () =>
      handler(Object.assign(await localRequest(payload, { user }), { routeParams: { id }, json: async () => ({ label: 'Changed' }) }) as never)
    for (const [collection, call] of [
      ['puck-ai-prompts', () => own.PATCH(new NextRequest('http://localhost/x', { method: 'PATCH', body: '{"label":"Changed"}' }), context() as never)],
      ['puck-ai-prompts', () => own.DELETE(new NextRequest('http://localhost/x', { method: 'DELETE' }), context() as never)],
      ['puck-ai-prompts', viaEndpoint(createPromptsUpdateHandler())], ['puck-ai-prompts', viaEndpoint(createPromptsDeleteHandler())],
      ['puck-ai-context', viaEndpoint(createContextUpdateHandler())], ['puck-ai-context', viaEndpoint(createContextDeleteHandler())],
    ] as const) {
      const doc = (await payload.create({ collection, overrideAccess: true, data: { label: 'Mine' } as never })) as unknown as Doc
      refused = doc.id
      for (const spelling of [String(doc.id), ...(field ? [` ${doc.id}`] : spellings(doc.id))]) {
        id = spelling
        expect([403, 404], JSON.stringify(spelling)).toContain((await call()).status)
      }
      expect(await payload.findByID({ collection, id: doc.id, overrideAccess: true })).toMatchObject({ label: 'Mine' })
      refused = undefined
      id = String(doc.id)
      expect((await call()).status).toBe(200)
    }
  })
})

it('takes fractions only for an id field of the site itself', () => {
  const payload = { db: { defaultIDType: 'number' }, collections: { pages: {}, prices: { customIDType: 'number' }, tags: { customIDType: 'text' } } } as never
  expect(['pages', 'prices', 'tags'].map((collection) => typedId(payload, collection, '1.5'))).toEqual([null, 1.5, '1.5'])
})

it('knows one way to write a number', () => {
  expect(['0', '7', '-7', '1.5', '9007199254740991'].map(canonicalNumber)).toEqual([0, 7, -7, 1.5, 9007199254740991])
  for (const id of ['', ' ', '-0', '07', '7.0', '1e3', '0x7', 'NaN', 'Infinity', '9007199254740992', '9007199254740993', '1e21', '٧', 'abc', 'null']) {
    expect(canonicalNumber(id), JSON.stringify(id)).toBe(null)
  }
})
