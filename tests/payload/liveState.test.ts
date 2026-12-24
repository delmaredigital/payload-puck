/**
 * The editor loads the newest draft, which says "draft" while an older version
 * is still public. The admin view must tell it whether visitors can open the page.
 */

import { testDatabase } from '../database.js'
import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const PuckEditorStub = vi.fn(() => null)
vi.mock('../../src/editor/PuckEditor.js', () => ({ PuckEditor: PuckEditorStub }))

const { createPuckApiRoutesWithId } = await import('../../src/api/index.js')
const { localRequest } = await import('../../src/utils/localRequest.js')
const { createPuckPlugin } = await import('../../src/plugin/index.js')
const { PuckEditorView } = await import('../../src/views/PuckEditorView.js')

let config: SanitizedConfig
let payload: Payload
const user = { id: 1, collection: 'users', email: 'admin@example.com' }

/** The props the editor opens a page with, for someone editing `locale`. */
async function opened(id: string | number, { locale = 'en', collection = 'pages', signedInAs = user as object } = {}) {
  const req = await localRequest(payload, { user: signedInAs, locale })
  const rendered = await PuckEditorView({
    initPageResult: { req },
    params: Promise.resolve({ segments: ['puck-editor', collection, String(id)] }),
    searchParams: Promise.resolve({ locale }),
  } as never)
  const [, editor] = rendered.props.children
  expect(editor.type).toBe(PuckEditorStub)
  // The request goes on to render the rest of the admin page
  expect(req.locale).toBe(locale)
  return editor.props as { initialStatus?: string; initialPublished?: boolean }
}

const create = async (slug: string, _status: 'draft' | 'published', collection = 'pages') =>
  (await payload.create({ overrideAccess: true, collection: collection as never, data: { title: slug, slug, summary: 'Hello', ...(_status && { _status }) } as never })) as { id: number }

const saveDraft = (id: number, locale = 'en') =>
  payload.update({ overrideAccess: true, collection: 'pages', id, locale: locale as never, draft: true, data: { summary: 'Newer' } as never })

beforeAll(async () => {
  config = await buildConfig({
    secret: 'live-state-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    localization: { locales: ['en', 'es'], defaultLocale: 'en' },
    db: await testDatabase(),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
      { slug: 'plain', access: { read: () => true }, fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }, { name: 'summary', type: 'text' }] },
    ],
    plugins: [
      createPuckPlugin({
        // `drafts-only` may read what is not public yet, and nothing else
        access: { read: ({ req }) => (req.user as { email?: string } | null)?.email === 'drafts@example.com' ? { _status: { equals: 'draft' } } : true },
        additionalFields: [{ name: 'summary', type: 'text', localized: true }],
      }),
    ],
  })
  payload = await getPayload({ config })
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

describe('the editor view says whether the page is live', () => {
  it('for a published page with a newer draft', async () => {
    const { id } = await create('changed', 'published')
    await saveDraft(id)
    expect(await opened(id)).toMatchObject({ initialStatus: 'draft', initialPublished: true })
  })

  it('for a published page without changes', async () => {
    const { id } = await create('published', 'published')
    expect(await opened(id)).toMatchObject({ initialStatus: 'published', initialPublished: true })
  })

  it('for a page that was never published', async () => {
    const { id } = await create('never', 'draft')
    await saveDraft(id)
    expect(await opened(id)).toMatchObject({ initialStatus: 'draft', initialPublished: false })
  })

  it('when only another language is public, because Unpublish covers every language', async () => {
    const { id } = await create('spanish', 'draft')
    await payload.update({ overrideAccess: true, collection: 'pages', id, locale: 'es' as never, data: { title: 'spanish', summary: 'Hola', _status: 'published' } as never })
    expect((await opened(id, { locale: 'en' })).initialPublished).toBe(true)
    expect((await opened(id, { locale: 'es' })).initialPublished).toBe(true)
  })

  it('not for a collection without drafts, where a page has no status', async () => {
    const { id } = (await payload.create({ overrideAccess: true, collection: 'plain' as never, data: { title: 'Plain', slug: 'plain' } as never })) as { id: number }
    const props = await opened(id, { collection: 'plain' })
    expect(props.initialStatus).toBeUndefined()
    expect(props.initialPublished).toBe(false)
  })

  it('only as far as the user may read the live page', async () => {
    const { id } = await create('unreadable', 'published')
    await saveDraft(id)
    expect((await opened(id, { signedInAs: { ...user, email: 'drafts@example.com' } })).initialPublished).toBe(false)
  })
})

/** What an editor page of a site's own gets when it loads a page through the plugin's routes. */
describe('the routes that load a page for editing say whether it is live', () => {
  const headers = new Map<string, Record<string, string>>()
  beforeAll(async () => {
    for (const email of ['admin@example.com', 'drafts@example.com']) {
      const account = { email, password: 'a-long-password' }
      await payload.create({ overrideAccess: true, collection: 'users', data: account as never })
      headers.set(email, { Authorization: `JWT ${(await payload.login({ collection: 'users', data: account })).token}` })
    }
  })

  const routes: [string, (id: number, email: string) => Promise<Response>][] = [
    ['endpoint', (id, email) => handleEndpoints({ config, request: new Request(`http://localhost/api/puck/pages/${id}`, { headers: headers.get(email) }) })],
    ['route factory', (id, email) => createPuckApiRoutesWithId({
      collection: 'pages',
      payloadConfig: Promise.resolve(config),
      auth: {
        authenticate: async (request: NextRequest) => {
          const { user } = await payload.auth({ headers: request.headers })
          return user ? { authenticated: true, user: user as never } : { authenticated: false }
        },
      },
    }).GET(new NextRequest(`http://localhost/api/puck/pages/${id}`, { headers: headers.get(email) }), { params: Promise.resolve({ id: String(id) }) })],
  ]

  it.each(routes)('%s', async (name, load) => {
    const read = async (id: number, email = 'admin@example.com') => {
      const response = await load(id, email)
      expect(response.status).toBe(200)
      const { doc, published } = await response.json()
      return { status: doc._status, published }
    }
    const changed = await create(`route-changed-${name}`, 'published')
    await saveDraft(changed.id)
    expect(await read(changed.id)).toEqual({ status: 'draft', published: true })
    // This user may read the draft, and not the live page
    expect(await read(changed.id, 'drafts@example.com')).toEqual({ status: 'draft', published: false })

    expect(await read((await create(`route-live-${name}`, 'published')).id)).toEqual({ status: 'published', published: true })
    expect(await read((await create(`route-never-${name}`, 'draft')).id)).toEqual({ status: 'draft', published: false })
  })
})
