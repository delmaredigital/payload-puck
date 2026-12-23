/**
 * The plugin's own collections, endpoints and route factories on a real Payload.
 *
 * `pnpm test` runs this on Payload 3 and `pnpm test:payload-4` on Payload 4,
 * whose Local API checks access unless told otherwise. Requests go through
 * Payload's router with real sign-ins, so both majors must allow and refuse the
 * same things.
 */

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testDatabase } from '../database.js'
import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Access, type Payload, type PayloadRequest, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPuckApiRoutes, createPuckApiRoutesVersions, createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createPuckPlugin } from '../../src/plugin/index.js'

const PuckEditorStub = vi.fn(() => null)
vi.mock('../../src/editor/PuckEditor.js', () => ({ PuckEditor: PuckEditorStub }))
const { PuckEditorView } = await import('../../src/views/PuckEditorView.js')

type Role = 'admin' | 'writer'
const role = (req: PayloadRequest) => (req.user as { role?: Role } | null)?.role
const admins: Access = ({ req }) => role(req) === 'admin'
const puckData = (text: string) => ({ root: { props: {} }, content: [{ type: 'Heading', props: { id: 'h', text } }], zones: {} })

let config: SanitizedConfig
let payload: Payload
const tokens: Partial<Record<Role, string>> = {}

/** One HTTP request through Payload's router, signed in as `as`. */
async function api(method: string, path: string, { as, body }: { as?: Role; body?: unknown } = {}) {
  const response = await handleEndpoints({
    config,
    request: new Request(`http://localhost/api${path}`, {
      method,
      headers: { ...(as ? { Authorization: `JWT ${tokens[as]}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

/** The live record, whoever may read it. */
const live = (id: unknown) => payload.findByID({ overrideAccess: true, collection: 'pages', id: id as string, depth: 0 }) as Promise<Record<string, any>>

async function newPage(data: Record<string, unknown>, publish = false) {
  const created = await api('POST', '/puck/pages', { as: 'admin', body: data })
  expect(created.status).toBe(200)
  if (publish) expect((await api('PATCH', `/puck/pages/${created.body.doc.id}`, { as: 'admin', body: { ...data, _status: 'published' } })).status).toBe(200)
  return created.body.doc.id as string
}

beforeAll(async () => {
  config = await buildConfig({
    secret: 'pages-test-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: await testDatabase(),
    collections: [
      { slug: 'users', auth: true, fields: [{ name: 'role', type: 'text', saveToJWT: true }] },
      { slug: 'media', upload: { staticDir: mkdtempSync(join(tmpdir(), 'pages-media-')) }, fields: [{ name: 'alt', type: 'text' }] },
    ],
    plugins: [
      createPuckPlugin({
        ai: { enabled: true, promptsCollection: true, contextCollection: true },
        access: {
          // Writers save drafts; only admins publish and delete.
          update: ({ req, data }) => role(req) === 'admin' || (role(req) === 'writer' && data?._status !== 'published'),
          delete: admins,
        },
      }),
    ],
  })
  payload = await getPayload({ config })
  for (const as of ['admin', 'writer'] as const) {
    const account = { email: `${as}@example.com`, password: 'a-long-password' }
    await payload.create({ overrideAccess: true, collection: 'users', data: { ...account, role: as } as never })
    tokens[as] = (await payload.login({ collection: 'users', data: account })).token
  }
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

describe('the editor endpoints', () => {
  it('create, save a draft, publish, unpublish and delete a page', async () => {
    expect(payload.db.name).toBe(process.env.POSTGRES_URL ? 'postgres' : 'sqlite')
    const id = await newPage({ title: 'About', slug: 'about', puckData: puckData('First') })
    const first = await live(id)
    expect(first).toMatchObject({ _status: 'draft', editorVersion: 'puck' })

    const published = await api('PATCH', `/puck/pages/${id}`, { as: 'admin', body: { puckData: puckData('Published'), _status: 'published' } })
    expect(published).toMatchObject({ status: 200, body: { published: true, doc: { _status: 'published' } } })

    await api('PATCH', `/puck/pages/${id}`, { as: 'admin', body: { puckData: puckData('Newer draft'), _status: 'draft' } })
    expect((await live(id)).puckData.content[0].props.text).toBe('Published')
    const edited = await api('GET', `/puck/pages/${id}`, { as: 'admin' })
    expect(edited.body.doc.puckData.content[0].props.text).toBe('Newer draft')

    // What someone who is not signed in gets: the published page, then nothing.
    const visitor = () => api('GET', `/pages/${id}`)
    expect(await visitor()).toMatchObject({ status: 200, body: { puckData: puckData('Published') } })
    const unpublished = await api('PATCH', `/puck/pages/${id}`, { as: 'admin', body: { _status: 'draft', unpublish: true } })
    expect(unpublished).toMatchObject({ status: 200, body: { unpublished: true, doc: { _status: 'draft' } } })
    expect((await visitor()).status).toBe(404)
    expect((await api('GET', '/pages')).body.docs.map((doc: { id: unknown }) => doc.id)).not.toContain(id)

    expect((await api('DELETE', `/puck/pages/${id}`, { as: 'admin' })).status).toBe(200)
    expect((await api('GET', `/puck/pages/${id}`, { as: 'admin' })).status).toBe(404)
  })

  it('refuse what the collection refuses', async () => {
    const id = await newPage({ title: 'Guarded', slug: 'guarded', puckData: puckData('Live') }, true)
    await api('PATCH', `/puck/pages/${id}`, { as: 'admin', body: { title: 'Secret draft', _status: 'draft' } })

    expect((await api('POST', '/puck/pages', { body: { title: 'No', slug: 'no' } })).status).toBe(403)
    expect((await api('PATCH', `/puck/pages/${id}`, { body: { title: 'No' } })).status).toBe(403)
    expect((await api('PATCH', `/puck/pages/${id}`, { as: 'writer', body: { title: 'No', _status: 'published' } })).status).toBe(403)
    expect((await api('DELETE', `/puck/pages/${id}`, { as: 'writer' })).status).toBe(403)
    expect((await api('PATCH', `/puck/pages/${id}`, { as: 'writer', body: { title: 'Writer draft', _status: 'draft' } })).status).toBe(200)

    // A visitor never receives the newer draft, in the list or on its own.
    expect(JSON.stringify([await api('GET', '/puck/pages'), await api('GET', `/puck/pages/${id}`)])).not.toMatch(/Secret draft|Writer draft/)
    expect(await live(id)).toMatchObject({ title: 'Guarded', _status: 'published' })
  })

  it('list versions and restore one', async () => {
    const id = await newPage({ title: 'Versioned', slug: 'versioned', puckData: puckData('One') }, true)
    await api('PATCH', `/puck/pages/${id}`, { as: 'admin', body: { puckData: puckData('Two'), _status: 'published' } })
    const { body } = await api('GET', `/puck/pages/${id}/versions`, { as: 'admin' })
    const old = body.versions.find(({ version }: any) => version._status === 'published' && version.puckData.content[0].props.text === 'One')
    expect(old).toBeDefined()

    const restore = (as?: Role) => api('POST', `/puck/pages/${id}/restore`, { as, body: { versionId: old.id } })
    expect((await restore()).status).toBe(403)
    expect((await live(id)).puckData.content[0].props.text).toBe('Two')
    expect((await restore('admin')).status).toBe(200)
    expect((await live(id)).puckData.content[0].props.text).toBe('One')
  })

  it('keep one homepage, and swap it only for someone who may publish', async () => {
    const home = await newPage({ title: 'Home', slug: 'home', isHomepage: true }, true)
    const next = await newPage({ title: 'New home', slug: 'new-home' }, true)
    const claim = (as: Role, swapHomepage?: boolean) =>
      api('PATCH', `/puck/pages/${next}`, { as, body: { isHomepage: true, swapHomepage, _status: 'published' } })

    expect(await claim('admin')).toMatchObject({ status: 400, body: { data: { existingHomepage: { id: String(home), title: 'Home' } } } })
    expect((await claim('writer', true)).status).toBe(403)
    expect(await live(home)).toMatchObject({ isHomepage: true })

    expect((await claim('admin', true)).status).toBe(200)
    expect(await live(home)).toMatchObject({ isHomepage: false })
    expect(await live(next)).toMatchObject({ isHomepage: true })
  })

  it('manage AI prompts and context for signed-in users only', async () => {
    for (const [path, data] of [
      ['/puck/ai-prompts', { label: 'Landing', prompt: 'Make a landing page' }],
      ['/puck/ai-context', { name: 'Brand', content: 'We are Acme', enabled: true }],
    ] as const) {
      expect((await api('GET', path)).status).toBe(401)
      const created = await api('POST', path, { as: 'admin', body: data })
      expect(created.status).toBe(200)
      const { id } = created.body
      expect((await api('GET', path, { as: 'admin' })).body.docs).toHaveLength(1)
      expect((await api('PATCH', `${path}/${id}`, { as: 'admin', body: { order: 2 } })).status).toBe(200)
      expect((await api('DELETE', `${path}/${id}`, { as: 'admin' })).status).toBe(200)
    }
  })

  it('save and load templates over REST, as the Template block does', async () => {
    const template = { name: 'Hero', content: [{ type: 'Heading', props: { id: 'h', text: 'Hi' } }] }
    expect((await api('POST', '/puck-templates', { body: template })).status).toBe(403)
    const created = await api('POST', '/puck-templates', { as: 'writer', body: template })
    expect(created).toMatchObject({ status: 201, body: { doc: { name: 'Hero' } } })
    expect((await api('GET', '/puck-templates?limit=100&sort=name', { as: 'writer' })).body.docs).toMatchObject([template])
  })
})

describe('the route factories', () => {
  const routes = () => {
    const options = {
      collection: 'pages',
      payloadConfig: Promise.resolve(config),
      auth: {
        authenticate: async (request: NextRequest) => {
          const { user } = await payload.auth({ headers: request.headers })
          return user ? { authenticated: true, user: user as never } : { authenticated: false }
        },
      },
    }
    return { all: createPuckApiRoutes(options), one: createPuckApiRoutesWithId(options), versions: createPuckApiRoutesVersions(options) }
  }
  const request = (method: string, as: Role, body?: unknown) =>
    new NextRequest('http://localhost/api/puck/pages', { method, headers: { Authorization: `JWT ${tokens[as]}` }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const at = (id: unknown) => ({ params: Promise.resolve({ id: String(id) }) })

  it('create, publish, list, restore and delete as the signed-in user', async () => {
    const { all, one, versions } = routes()
    const created = await all.POST(request('POST', 'admin', { title: 'Factory', slug: 'factory', puckData: puckData('One') }), {} as never)
    expect(created.status).toBe(201)
    const { doc } = await created.json()

    expect((await one.PATCH(request('PATCH', 'writer', { title: 'No', _status: 'published' }), at(doc.id))).status).toBe(403)
    expect((await one.PATCH(request('PATCH', 'admin', { _status: 'published' }), at(doc.id))).status).toBe(200)
    expect(await live(doc.id)).toMatchObject({ title: 'Factory', _status: 'published' })
    expect(JSON.stringify(await (await all.GET(request('GET', 'writer'), {} as never)).json())).toContain('Factory')

    const list = await (await versions.GET(request('GET', 'admin'), at(doc.id))).json()
    expect(list.docs.length).toBeGreaterThan(0)
    expect((await versions.POST(request('POST', 'admin', { versionId: list.docs[0].id }), at(doc.id))).status).toBe(200)

    expect((await one.DELETE(request('DELETE', 'writer'), at(doc.id))).status).toBe(403)
    expect((await one.DELETE(request('DELETE', 'admin'), at(doc.id))).status).toBe(200)
  })
})

describe('the admin editor view', () => {
  it('loads the draft for editors and offers Publish only to those who may', async () => {
    const id = await newPage({ title: 'Viewed', slug: 'viewed', puckData: puckData('Draft') })
    for (const [as, canPublish] of [['admin', true], ['writer', false]] as const) {
      const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${tokens[as]}` }) })
      const req = { payload, user, headers: new Headers(), context: {}, query: {}, t: (key: string) => key } as unknown as PayloadRequest
      const view = await PuckEditorView({
        initPageResult: { req }, params: Promise.resolve({ segments: ['puck-editor', 'pages', String(id)] }), searchParams: Promise.resolve({}),
      } as never)
      expect(view.props.children[1].props).toMatchObject({ canPublish, pageTitle: 'Viewed', initialStatus: 'draft', initialData: { content: puckData('Draft').content } })
    }
  })
})
