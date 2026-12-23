// @vitest-environment node

/**
 * Restoring a draft version from History leaves the live page alone. It runs
 * against a real Payload with an in-memory SQLite database, because the bug was
 * in what Payload does with the call: without `draft`, a restore overwrites the
 * live document, status included.
 */

import { buildConfig, getPayload, type Payload } from 'payload'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { createPuckApiRoutesVersions } from '../../src/api/createPuckApiRoutesVersions.js'
import { createRestoreHandler } from '../../src/endpoints/index.js'
import { localRequest } from '../../src/utils/localRequest.js'
import { testDatabase } from '../database.js'

/** A signed-in user. Payload 3 and 4 name this type differently. */
type TypedUser = NonNullable<Parameters<typeof handler>[0]['user']>

let payload: Payload
let editor: TypedUser
let author: TypedUser
let routes: ReturnType<typeof createPuckApiRoutesVersions>

const pages = 'pages' as never
const handler = createRestoreHandler({ collections: ['pages'] })
const content = (title: string) => ({ root: { props: { title } }, content: [] })

beforeAll(async () => {
  const config = buildConfig({
    secret: 'restore-test-secret',
    telemetry: false,
    localization: { locales: ['en', 'fr'], defaultLocale: 'en' },
    typescript: { autoGenerate: false },
    db: await testDatabase(),
    collections: [
      { slug: 'users', auth: true, fields: [{ name: 'canPublish', type: 'checkbox' }] },
      {
        slug: 'pages',
        versions: { drafts: true },
        access: {
          read: ({ req }) => (req.user ? true : { _status: { equals: 'published' } }),
          // Anyone signed in may save drafts, only publishers may publish
          update: ({ req, data }) => Boolean(req.user) && (data?._status !== 'published' || Boolean((req.user as { canPublish?: boolean }).canPublish)),
        },
        fields: [
          { name: 'title', type: 'text' },
          { name: 'puckData', type: 'json', localized: true },
        ],
      },
    ],
  })
  payload = await getPayload({ config })
  const user = async (email: string, canPublish: boolean) => ({
    ...(await payload.create({ overrideAccess: true, collection: 'users', data: { email, canPublish, password: 'restore-test' } as never })),
    collection: 'users',
  }) as TypedUser
  editor = await user('editor@example.com', true)
  author = await user('author@example.com', false)
  routes = createPuckApiRoutesVersions({
    collection: 'pages',
    payloadConfig: config,
    auth: { authenticate: async () => ({ authenticated: true, user: editor as never }) },
  })
}, 60_000)

afterEach(() => { vi.restoreAllMocks() })

const save = (id: string | number, title: string, _status: 'draft' | 'published', locale = 'en') => payload.update({
  overrideAccess: true, collection: pages, id, locale: locale as never, draft: _status === 'draft', data: { title, puckData: content(title), _status } as never,
})

/** A page that went live as "First", then as "Live", with an older draft in between and a newer one */
async function pageWithHistory() {
  const { id } = await payload.create({
    overrideAccess: true, collection: pages, data: { title: 'First', puckData: content('First'), _status: 'published' } as never,
  })
  await save(id, 'Old draft', 'draft')
  await save(id, 'Live', 'published')
  await save(id, 'New draft', 'draft')
  return id
}

async function versionId(id: string | number, title: string) {
  const { docs } = await payload.findVersions({ overrideAccess: true, collection: pages, where: { and: [{ parent: { equals: id } }, { 'version.title': { equals: title } }] } })
  return docs[0].id
}

async function restore(id: string | number, title: string, { user = editor as TypedUser | null, locale = 'en' } = {}) {
  const body = { versionId: await versionId(id, title), locale }
  const req = await localRequest(payload, { user: user ?? undefined })
  Object.assign(req, { routeParams: { collection: 'pages', id: String(id) }, query: {}, json: async () => body })
  return handler(req)
}

/** The page as a visitor gets it, or undefined when it is not on the site */
async function visitorPage(id: string | number, locale = 'en') {
  const { docs } = await payload.find({ collection: pages, overrideAccess: false, locale: locale as never, where: { id: { equals: id } } })
  return docs[0] as unknown as { title: string; puckData: unknown } | undefined
}

/** The page as the editor opens it */
const editorPage = (id: string | number, locale = 'en') =>
  payload.findByID({ overrideAccess: true, collection: pages, id, draft: true, locale: locale as never })

describe('restoring a version on the Puck restore endpoint', () => {
  it('restores a draft version as a draft and leaves the live page alone', async () => {
    const id = await pageWithHistory()

    const response = await restore(id, 'Old draft')

    expect(response.status).toBe(200)
    expect((await response.json()).doc).toMatchObject({ _status: 'draft', puckData: content('Old draft') })
    expect(await visitorPage(id)).toMatchObject({ title: 'Live', puckData: content('Live') })
    expect(await editorPage(id)).toMatchObject({ title: 'Old draft', puckData: content('Old draft'), _status: 'draft' })
  })

  it('puts a restored published version live, as before', async () => {
    const id = await pageWithHistory()

    const response = await restore(id, 'First')

    expect((await response.json()).doc).toMatchObject({ _status: 'published', puckData: content('First') })
    expect(await visitorPage(id)).toMatchObject({ title: 'First' })
  })

  it('restores every language and answers with the one being edited', async () => {
    const id = await pageWithHistory()
    await save(id, 'Brouillon', 'draft', 'fr')
    await save(id, 'Plus tard', 'draft', 'fr')

    const response = await restore(id, 'Brouillon', { locale: 'fr' })

    expect((await response.json()).doc.puckData).toEqual(content('Brouillon'))
    expect((await editorPage(id, 'fr') as { puckData?: unknown }).puckData).toEqual(content('Brouillon'))
    expect((await editorPage(id) as { puckData?: unknown }).puckData).toEqual(content('New draft'))
    expect(await visitorPage(id)).toMatchObject({ title: 'Live' })
  })

  it('checks the access of the user for the status it restores', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const id = await pageWithHistory()

    expect((await restore(id, 'Old draft', { user: null })).status).toBe(403)
    expect(await editorPage(id)).toMatchObject({ title: 'New draft' })

    // Someone who may not publish gets a published version back as a draft
    expect((await (await restore(id, 'First', { user: author })).json()).doc).toMatchObject({ _status: 'draft', puckData: content('First') })
    expect(await visitorPage(id)).toMatchObject({ title: 'Live' })

    expect((await restore(id, 'Old draft', { user: author })).status).toBe(200)
    expect(await visitorPage(id)).toMatchObject({ title: 'Live' })
  })

  it('does the same through the Next.js route factory', async () => {
    const id = await pageWithHistory()
    await save(id, 'Brouillon', 'draft', 'fr')
    const post = async (title: string, locale: string) => {
      const request = new NextRequest('http://localhost/api/puck/pages/1/restore', {
        method: 'POST', body: JSON.stringify({ versionId: await versionId(id, title), locale }),
      })
      const response = await routes.POST(request, { params: Promise.resolve({ id: String(id) }) })
      return (await response.json()).doc
    }

    expect(await post('Brouillon', 'fr')).toMatchObject({ _status: 'draft', puckData: content('Brouillon') })
    expect(await visitorPage(id)).toMatchObject({ title: 'Live' })

    expect(await post('First', 'en')).toMatchObject({ _status: 'published' })
    expect(await visitorPage(id)).toMatchObject({ title: 'First' })
  })
})
