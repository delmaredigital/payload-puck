/**
 * Payload 4 keeps a status per language when a collection has drafts and
 * localized fields. Unpublish, the homepage and a restore are about the page, so they
 * cover every language.
 */

import { testDatabase } from '../database.js'
import { NextRequest } from 'next/server'
import { buildConfig, getPayload, handleEndpoints, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createPuckApiRoutesVersions, createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createPuckPlugin } from '../../src/plugin/index.js'

let config: SanitizedConfig
let payload: Payload
let headers: Record<string, string>

const send = (path: string, init: RequestInit = {}) => handleEndpoints({ config, request: new Request(`http://localhost/api${path}`, init) })

/** The titles a visitor gets, in English and Spanish. */
async function visitor(id: string) {
  const titles = []
  for (const locale of ['en', 'es']) {
    const response = await send(`/pages/${id}?locale=${locale}&fallback-locale=none`)
    titles.push(response.status === 200 ? (await response.json()).summary : null)
  }
  return titles
}

async function published(slug: string, languages = ['en', 'es']) {
  const { id } = await payload.create({ overrideAccess: true, collection: 'pages', draft: true, data: { title: slug, slug } as never })
  for (const [locale, summary] of [['en', 'Hello'], ['es', 'Hola']] as const) {
    if (!languages.includes(locale)) continue
    const response = await send(`/puck/pages/${id}?locale=${locale}`, { method: 'PATCH', headers, body: JSON.stringify({ summary, _status: 'published' }) })
    expect(response.status).toBe(200)
  }
  return String(id)
}

beforeAll(async () => {
  config = await buildConfig({
    secret: 'unpublish-languages-secret',
    telemetry: false,
    typescript: { autoGenerate: false },
    localization: { locales: ['en', 'es'], defaultLocale: 'en' },
    db: await testDatabase(),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'media', fields: [{ name: 'alt', type: 'text' }] },
    ],
    plugins: [
      createPuckPlugin({
        access: { update: ({ req }) => Boolean(req.user) },
        additionalFields: [{ name: 'summary', type: 'text', localized: true }],
      }),
    ],
  })
  payload = await getPayload({ config })
  const account = { email: 'admin@example.com', password: 'a-long-password' }
  await payload.create({ overrideAccess: true, collection: 'users', data: account as never })
  headers = { 'Content-Type': 'application/json', Authorization: `JWT ${(await payload.login({ collection: 'users', data: account })).token}` }
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

const editor = { _status: 'draft', unpublish: true }
const olderEditor = { _status: 'draft' }

it.each([['the editor', editor], ['an editor from before the update', olderEditor]])('the endpoint unpublishes every language for %s', async (_, body) => {
  const id = await published(`endpoint-${Object.keys(body).length}`)
  expect(await visitor(id)).toEqual(['Hello', 'Hola'])
  expect((await send(`/puck/pages/${id}`, { method: 'PATCH', headers, body: JSON.stringify(body) })).status).toBe(200)
  expect(await visitor(id)).toEqual([null, null])
})

const factoryOptions = (canPublish = true) => ({
  collection: 'pages',
  payloadConfig: Promise.resolve(config),
  rootPropsMapping: [{ from: 'summary', to: 'summary' }],
  auth: {
    authenticate: async (request: NextRequest) => {
      const { user } = await payload.auth({ headers: request.headers })
      return user ? { authenticated: true, user: user as never } : { authenticated: false }
    },
    canPublish: () => ({ allowed: canPublish }),
  },
})

async function factoryResponse(id: string, body: object, canPublish = true, query = '') {
  const { PATCH } = createPuckApiRoutesWithId(factoryOptions(canPublish))
  return PATCH(
    new NextRequest(`http://localhost/api/puck/pages/${id}${query}`, { method: 'PATCH', headers, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) },
  )
}
const factoryPatch = async (id: string, body: object, canPublish = true) => (await factoryResponse(id, body, canPublish)).status

it('the route factory unpublishes every language for the editor', async () => {
  const id = await published('factory-2')
  expect(await factoryPatch(id, editor)).toBe(200)
  expect(await visitor(id)).toEqual([null, null])
})

it('the route factory takes the default language offline for a status alone, where each has its own', async () => {
  const id = await published('factory-1')
  expect(await factoryPatch(id, olderEditor)).toBe(200)
  expect(await visitor(id)).toEqual(process.env.PAYLOAD_MAJOR === '4' ? [null, 'Hola'] : [null, null])
})

it('asks canPublish when only another language is public', async () => {
  const id = await published('spanish-only')
  await payload.update({ overrideAccess: true, collection: 'pages', id, locale: 'en', data: { _status: 'draft' } as never })
  const before = await visitor(id)
  // Payload 3 keeps one status, so there the page is offline already.
  expect(before).toEqual(process.env.PAYLOAD_MAJOR === '4' ? [null, 'Hola'] : [null, null])
  expect(await factoryPatch(id, olderEditor, false)).toBe(process.env.PAYLOAD_MAJOR === '4' ? 403 : 200)
  expect(await visitor(id)).toEqual(before)
})

const perLanguage = process.env.PAYLOAD_MAJOR === '4'
const restoreVersion = (id: string, versionId: string) => send(`/puck/pages/${id}/restore`, { method: 'POST', headers, body: JSON.stringify({ versionId }) })

it('keeps every language in the history when an unpublish sends content along', async () => {
  const id = await published('history')
  const versions = () => payload.findVersions({ overrideAccess: true, collection: 'pages', where: { parent: { equals: id } }, sort: '-createdAt', locale: 'all', depth: 0 } as never) as Promise<{ docs: any[] }>
  const [newest] = (await versions()).docs
  expect((await send(`/puck/pages/${id}`, { method: 'PATCH', headers, body: JSON.stringify({ ...editor, summary: 'Edited' }) })).status).toBe(200)
  expect(await visitor(id)).toEqual([null, null])
  expect((await versions()).docs.find((version) => version.id === newest.id)?.version.summary).toEqual({ en: 'Hello', es: 'Hola' })
  expect((await restoreVersion(id, newest.id)).status).toBe(200)
  expect(await visitor(id)).toEqual(['Hello', 'Hola'])
})

const swap = { isHomepage: true, swapHomepage: true, _status: 'published' }
it.each([
  ['endpoint', async (id: string) => (await send(`/puck/pages/${id}`, { method: 'PATCH', headers, body: JSON.stringify(swap) }))],
  ['route factory', (id: string) => factoryResponse(id, swap)],
])('never leaves a language without a homepage (%s)', async (name, makeHomepage) => {
  const slug = name.replace(' ', '-')
  const flags = async (...ids: string[]) => Promise.all(ids.map(async (id) => (await payload.findByID({ overrideAccess: true, collection: 'pages', id })).isHomepage))
  const home = await published(`${slug}-home`)
  expect((await makeHomepage(home)).status).toBe(200)

  const english = await published(`${slug}-english`, ['en'])
  const refused = await makeHomepage(english)
  if (perLanguage) {
    expect(refused.status).toBe(400)
    expect((await refused.json()).error).toContain('published in es, but this page is not')
    expect(await flags(home, english)).toEqual([true, false])
    expect(await visitor(home)).toEqual(['Hello', 'Hola'])
  } else {
    // Payload 3 has one status, so this page is public in Spanish too.
    expect(refused.status).toBe(200)
  }

  // A newer draft in one language changes neither language of the previous homepage.
  await send(`/puck/pages/${home}?locale=es`, { method: 'PATCH', headers, body: JSON.stringify({ summary: 'Borrador', _status: 'draft' }) })
  const both = await published(`${slug}-both`)
  expect((await makeHomepage(both)).status).toBe(200)
  expect(await flags(home, english, both)).toEqual([false, false, true])
  expect(await visitor(home)).toEqual(['Hello', 'Hola'])
})

describe.each([
  ['endpoint', async (id: string, versionId: string, locale: string) =>
    (await (await send(`/puck/pages/${id}/restore`, { method: 'POST', headers, body: JSON.stringify({ versionId, locale }) })).json()).doc],
  ['route factory', async (id: string, versionId: string, locale: string) =>
    (await (await createPuckApiRoutesVersions(factoryOptions()).POST(
      new NextRequest('http://localhost/api/puck/pages/1/restore', { method: 'POST', headers, body: JSON.stringify({ versionId, locale }) }),
      { params: Promise.resolve({ id }) },
    )).json()).doc],
])('restoring a version through the %s', (name, restore) => {
  const slug = name.replace(' ', '-')
  const save = async (id: string, locale: string, data: object) =>
    expect((await send(`/puck/pages/${id}?locale=${locale}`, { method: 'PATCH', headers, body: JSON.stringify(data) })).status).toBe(200)
  const newestVersion = async (id: string) => {
    const { docs } = await payload.findVersions({ overrideAccess: true, collection: 'pages', where: { parent: { equals: id } }, sort: '-createdAt', limit: 1, depth: 0 })
    return String(docs[0].id)
  }

  /** English is published in the version, and Spanish is a draft. */
  async function mixedVersion(page: string) {
    const id = await published(`${slug}-${page}`, ['en'])
    await save(id, 'es', { summary: 'Borrador', _status: 'draft' })
    return { id, mixed: await newestVersion(id) }
  }

  it.each(['en', 'es'])('never takes another language offline, or shows its draft (editing %s)', async (locale) => {
    const { id, mixed } = await mixedVersion(`mixed-${locale}`)
    await save(id, 'es', { summary: 'Hola', _status: 'published' })
    await save(id, 'en', { summary: 'Hello again', _status: 'published' })

    expect(await restore(id, mixed, locale)).toMatchObject({ _status: 'draft', summary: locale === 'en' ? 'Hello' : 'Borrador' })
    expect(await visitor(id)).toEqual(['Hello again', 'Hola'])
    // Publishing the restored text publishes that language alone. Payload 3 has one status for all.
    await save(id, 'en', { _status: 'published' })
    expect(await visitor(id)).toEqual(['Hello', perLanguage ? 'Hola' : 'Borrador'])
  })

  it.runIf(perLanguage)('goes live when every public language is published in the version', async () => {
    const { id, mixed } = await mixedVersion('live')
    await save(id, 'en', { summary: 'Hello again', _status: 'published' })
    expect(await restore(id, mixed, 'en')).toMatchObject({ _status: 'published', summary: 'Hello' })
    expect(await visitor(id)).toEqual(['Hello', null])
    // While Spanish is being edited, the version is a draft.
    await save(id, 'en', { summary: 'Hello again', _status: 'published' })
    expect(await restore(id, mixed, 'es')).toMatchObject({ _status: 'draft', summary: 'Borrador' })
    expect(await visitor(id)).toEqual(['Hello again', null])
  })

  it('does not make a second homepage from a version published in another language only', async () => {
    const isHomepage = async (id: string) => (await payload.findByID({ overrideAccess: true, collection: 'pages', id })).isHomepage
    const claim = { isHomepage: true, swapHomepage: true, _status: 'published' }
    const old = await published(`${slug}-old-home`, ['es'])
    await payload.update({ overrideAccess: true, collection: 'pages', where: { isHomepage: { equals: true } }, data: { isHomepage: false } as never })
    await save(old, 'es', claim)
    const version = await newestVersion(old)
    const home = await published(`${slug}-new-home`)
    await save(home, 'es', claim)

    vi.spyOn(console, 'error').mockImplementation(() => {})
    await restore(old, version, 'es')
    vi.restoreAllMocks()
    expect([await isHomepage(old), await isHomepage(home)]).toEqual([false, true])
  })
})

// What the Save button and Preview's Save & Navigate send
it.each([
  ['endpoint', async (id: string, body: object) => (await send(`/puck/pages/${id}?locale=es`, { method: 'PATCH', headers, body: JSON.stringify(body) })).status],
  ['route factory', async (id: string, body: object) => (await factoryResponse(id, body, true, '?locale=es')).status],
])('saves a draft in the language being edited, and nothing else (%s)', async (name, save) => {
  const id = await published(`preview-${name.replace(' ', '-')}`)
  expect(await save(id, { summary: 'Borrador', puckData: { root: { props: { summary: 'Borrador' } }, content: [] }, draft: true })).toBe(200)
  expect(await visitor(id)).toEqual(['Hello', 'Hola'])
  const draft = await payload.findByID({ overrideAccess: true, collection: 'pages', id, draft: true, locale: 'all' } as never) as unknown as { summary: unknown }
  expect(draft.summary).toEqual({ en: 'Hello', es: 'Borrador' })
})
