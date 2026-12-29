/**
 * What the editor says about each language of a page, through the real view and the real
 * endpoints. Payload 4 keeps a status per language, Payload 3 one for the page: the editor
 * says the same on both unless a test says otherwise.
 */

import { buildConfig, getPayload, handleEndpoints, type CollectionConfig, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createPuckPlugin, puckDataField } from '../../src/plugin/index.js'
import { localRequest } from '../../src/utils/localRequest.js'
import { testDatabase } from '../database.js'

const PuckEditorStub = vi.fn(() => null)
vi.mock('../../src/editor/PuckEditor.js', () => ({ PuckEditor: PuckEditorStub }))
const { PuckEditorView } = await import('../../src/views/PuckEditorView.js')

const payload4 = process.env.PAYLOAD_MAJOR === '4'
const all = { overrideAccess: true } as const
const blocks = (text: string) => ({ content: [{ type: 'Text', props: { id: 'text', text } }], root: { props: {} } })

const collection = (slug: string, more: Partial<CollectionConfig> = {}, localized = true): CollectionConfig => ({
  slug, versions: { drafts: true }, access: { read: () => true, update: ({ req }) => Boolean(req.user) },
  fields: [
    { name: 'title', type: 'text', localized },
    { name: 'slug', type: 'text' },
    { name: 'puckData', type: 'json', localized },
  ],
  ...more,
})

let config: SanitizedConfig
let payload: Payload
let user: Record<string, unknown>
let headers: Record<string, string>

beforeAll(async () => {
  config = await buildConfig({
    secret: 'languages-secret', telemetry: false, typescript: { autoGenerate: false }, db: await testDatabase(),
    localization: {
      defaultLocale: 'de',
      locales: [{ code: 'de', label: 'Deutsch' }, { code: 'fr', label: { de: 'Französisch', en: 'French' } }, { code: 'en', label: 'English' }, { code: 'gb', label: 'British', fallbackLocale: 'en' }],
      filterAvailableLocales: ({ locales, req }) => (req.context?.only ? locales.filter(({ code }) => (req.context.only as string[]).includes(code)) : locales),
    },
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'media', fields: [] },
      collection('articles'),
      // As in the guide: the plugin adds the rest to it
      {
        slug: 'pages',
        fields: [
          { name: 'title', type: 'text', required: true, localized: true },
          { name: 'slug', type: 'text', required: true, unique: true, index: true },
          { ...puckDataField, localized: true },
        ],
      },
      collection('notes', { versions: false }),
      collection('plain', {}, false),
      // The blocks are the same in every language, and only the title differs
      collection('shared', { fields: [{ name: 'title', type: 'text', localized: true }, { name: 'slug', type: 'text' }, { name: 'puckData', type: 'json' }] }),
    ],
    plugins: [createPuckPlugin(), createPuckPlugin({ pagesCollection: 'articles', autoGenerateCollection: false, previewUrl: (_page, { locale }) => `/${locale}` })],
  })
  payload = await getPayload({ config })
  const account = { email: 'admin@example.com', password: 'a-long-password' }
  user = { ...(await payload.create({ ...all, collection: 'users', data: account as never })), collection: 'users' }
  headers = { 'Content-Type': 'application/json', Authorization: `JWT ${(await payload.login({ collection: 'users', data: account })).token}` }
}, 60_000)

afterAll(async () => { await payload?.destroy() })

const write = (id: string | number, locale: string, text: string, status: 'draft' | 'published', slug = 'articles') =>
  payload.update({ ...all, collection: slug as never, id, locale: locale as never, draft: status === 'draft', data: { title: text, puckData: blocks(text), _status: status } as never })

async function page(slug = 'articles', status: 'draft' | 'published' = 'published') {
  const { id } = await payload.create({ ...all, collection: slug as never, locale: 'de' as never, draft: status === 'draft', data: { title: 'Willkommen', slug: 'home', puckData: blocks('Willkommen'), ...(slug !== 'notes' && { _status: status }) } as never })
  return id
}

/** What the editor is opened with. */
async function open(id: string | number, locale: string, slug = 'articles', context: Record<string, unknown> = {}, own = locale) {
  const req = await localRequest(payload, { user, locale: own, context })
  Object.assign(req, { i18n: { language: 'en' } })
  const view = await PuckEditorView({ initPageResult: { req } as never, params: Promise.resolve({ segments: ['puck-editor', slug, String(id)] }), searchParams: Promise.resolve({ locale }) } as never)
  const { props } = view.props.children[1]
  return { ...props, shows: props.initialData.content[0]?.props.text, states: props.languages && Object.fromEntries(props.languages.map(({ code, state }: any) => [code, state])) }
}
const states = async (id: string | number, slug?: string) => (await open(id, 'de', slug)).states

const send = async (id: string | number, body: object, query = '') => {
  const response = await handleEndpoints({ config, request: new Request(`http://localhost/api/puck/articles/${id}${query}`, { method: 'PATCH', headers, body: JSON.stringify(body) }) })
  return { status: response.status, body: await response.json() }
}

describe('opening a page', () => {
  it('tells the languages apart', async () => {
    const id = await page()
    expect(await states(id)).toEqual({ de: 'published', fr: 'empty', en: 'empty', gb: 'empty' })
    await write(id, 'en', 'Welcome', 'draft')
    expect(await states(id)).toEqual({ de: 'published', fr: 'empty', en: 'draft', gb: 'empty' })
    await write(id, 'en', 'Welcome', 'published')
    await write(id, 'de', 'Hallo', 'draft')
    expect(await states(id)).toEqual({ de: 'changed', fr: 'empty', en: 'published', gb: 'empty' })
  })

  it('has only drafts in a page that was never published', async () => {
    expect(await states(await page('articles', 'draft'))).toEqual({ de: 'draft', fr: 'empty', en: 'empty', gb: 'empty' })
  })

  it('says whose content it shows for a language without any', async () => {
    const id = await page()
    expect(await open(id, 'fr')).toMatchObject({ shows: 'Willkommen', contentFrom: 'de', initialStatus: 'draft', initialPublished: true })
    expect((await open(id, 'de')).contentFrom).toBeUndefined()
    // This one falls back to English only, which has nothing either.
    expect(await open(id, 'gb')).toMatchObject({ shows: undefined, contentFrom: undefined, initialStatus: 'draft' })
    await write(id, 'en', 'Welcome', 'draft')
    expect(await open(id, 'gb')).toMatchObject({ shows: 'Welcome', contentFrom: 'en' })
  })

  it('says so too when only the newest draft has nothing in it', async () => {
    const id = await page()
    await write(id, 'fr', 'Bonjour', 'published')
    await payload.update({ ...all, collection: 'articles' as never, id, locale: 'fr' as never, draft: true, data: { puckData: null, _status: 'draft' } as never })
    const editor = await open(id, 'fr')
    expect(editor).toMatchObject({ shows: 'Willkommen', contentFrom: 'de' })
    expect(editor.states.fr).toBe('changed')
  })

  it('offers the languages the site offers this user, named for them', async () => {
    const id = await page()
    expect((await open(id, 'de')).languages.map(({ label }: any) => label)).toEqual(['Deutsch', 'French', 'English', 'British'])
    expect((await open(id, 'de', 'articles', { only: ['de', 'fr'] })).languages.map(({ code }: any) => code)).toEqual(['de', 'fr'])
  })

  it('works with a pages collection set up as in the guide', async () => {
    const id = await page('pages')
    await write(id, 'en', 'Welcome', 'draft', 'pages')
    expect(await states(id, 'pages')).toEqual({ de: 'published', fr: 'empty', en: 'draft', gb: 'empty' })
    expect(await open(id, 'en', 'pages')).toMatchObject({ shows: 'Welcome' })
  })

  it('has nothing to say where a page is the same in every language', async () => {
    expect(await open(await page('plain'), 'fr', 'plain')).toMatchObject({ languages: undefined, contentFrom: undefined, initialStatus: 'published' })
  })

  it('never calls a language empty if all share the blocks', async () => {
    const id = await page('shared')
    expect(await open(id, 'fr', 'shared')).toMatchObject({ shows: 'Willkommen', contentFrom: undefined })
    expect(await states(id, 'shared')).toEqual(payload4
      ? { de: 'published', fr: 'draft', en: 'draft', gb: 'draft' }
      : { de: 'published', fr: 'published', en: 'published', gb: 'published' })
  })

  it('has no drafts in a collection without them', async () => {
    const id = await page('notes')
    expect(await states(id, 'notes')).toEqual({ de: 'published', fr: 'empty', en: 'empty', gb: 'empty' })
    expect(await open(id, 'fr', 'notes')).toMatchObject({ contentFrom: 'de', initialStatus: undefined, initialPublished: false })
  })

  it('gives `previewUrl` the language', async () => {
    expect((await open(await page(), 'fr')).previewUrlPrefix).toBe('/fr')
  })

  it('takes no language from the address that the site does not have', async () => {
    for (const made of ['/example.com', 'xx', 'all']) {
      expect(await open(await page(), made, 'articles', {}, 'en')).toMatchObject({ previewUrlPrefix: '/en', contentFrom: 'de' })
    }
  })
})

describe('blocks a language lacks', () => {
  const list = (...ids: string[]) => ({ content: ids.map((id) => ({ type: 'Text', props: { id, text: id } })), root: { props: {} } })
  const set = (id: string | number, locale: string, ids: string[] | null, status: 'draft' | 'published' = 'draft') =>
    payload.update({ ...all, collection: 'articles' as never, id, locale: locale as never, draft: status === 'draft', data: { puckData: ids && list(...ids), _status: status } as never })
  const missing = (editor: any) => Object.fromEntries(editor.languages.filter((language: any) => language.missing).map(({ code, missing }: any) => [code, missing]))

  it('are those of the newest draft it is translated from', async () => {
    const id = await page()
    await set(id, 'de', ['a', 'b'], 'published')
    await set(id, 'fr', ['a', 'b'], 'published')
    await set(id, 'en', ['x'], 'published')
    expect(missing(await open(id, 'fr'))).toEqual({})
    await set(id, 'de', ['a', 'new', 'b'])
    const french = await open(id, 'fr')
    // English shares no block with German, so it was written on its own
    expect(missing(french)).toEqual({ fr: { count: 1, from: 'de' } })
    expect(french.newBlocks).toEqual([{ blocks: [list('new').content[0]], order: ['a', 'new', 'b'] }])
    const german = await open(id, 'de')
    expect(missing(german)).toEqual({ fr: { count: 1, from: 'de' } })
    expect(german.newBlocks).toBeUndefined()
  })

  it('come from the language it falls back to, and only if the user may choose that one', async () => {
    const id = await page()
    await set(id, 'de', ['a', 'german'])
    await set(id, 'en', ['a', 'english'])
    await set(id, 'gb', ['a'])
    expect((await open(id, 'gb')).newBlocks).toMatchObject([{ blocks: [{ props: { id: 'english' } }] }])
    expect(await open(id, 'gb', 'articles', { only: ['de', 'gb'] })).toMatchObject({ newBlocks: undefined })
    // Without anything in English there is nothing to compare with
    await set(id, 'en', null)
    expect((await open(id, 'gb')).newBlocks).toBeUndefined()
  })

  it('are in the answer to a save, until they are there', async () => {
    const id = await page()
    await set(id, 'de', ['a'])
    await set(id, 'fr', ['a'])
    const german = await send(id, { puckData: list('a', 'new'), draft: true }, '?locale=de')
    expect(german.body.languages).toMatchObject({ missing: { fr: { count: 1, from: 'de' } } })
    expect(german.body.languages.newBlocks).toBeUndefined()
    const french = await send(id, { puckData: list('a', 'own'), draft: true }, '?locale=fr')
    expect(french.body.languages.newBlocks).toHaveLength(1)
    const { languages } = (await send(id, { puckData: list('a', 'new', 'own'), draft: true }, '?locale=fr')).body
    expect([languages.missing, languages.newBlocks]).toEqual([undefined, undefined])
  })

  it('are none where all languages share the blocks, or one shows those of another', async () => {
    expect(await open(await page('shared'), 'fr', 'shared')).toMatchObject({ newBlocks: undefined })
    const editor = await open(await page(), 'fr')
    expect([editor.contentFrom, editor.newBlocks, missing(editor)]).toEqual(['de', undefined, {}])
  })
})

describe('the answer to', () => {
  const save = (text: string, more: object = {}) => ({ puckData: blocks(text), title: text, ...more })

  it('a save and a publish says what there is in each language now', async () => {
    const id = await page()
    const draft = await send(id, save('Bonjour', { draft: true }), '?locale=fr')
    expect(draft).toMatchObject({ status: 200, body: { languages: { states: { de: 'published', fr: 'draft', en: 'empty' }, isPublic: true } } })
    const published = await send(id, save('Bonjour', { _status: 'published' }), '?locale=fr')
    expect(published.body.languages.states).toMatchObject({ de: 'published', fr: 'published', en: 'empty' })
    expect((await send(id, save('Salut', { draft: true }), '?locale=fr')).body.languages.states).toMatchObject({ de: 'published', fr: 'changed' })
  })

  it('a save counts a change to what the languages share for each of them', async () => {
    const id = await page()
    await write(id, 'en', 'Welcome', 'published')
    expect((await send(id, { slug: 'start', draft: true }, '?locale=en')).body.languages.states).toEqual({ de: 'changed', fr: 'empty', en: 'changed', gb: 'empty' })
  })

  it('an unpublish has no language left that is public', async () => {
    const id = await page()
    await write(id, 'en', 'Welcome', 'published')
    expect((await send(id, { _status: 'draft', unpublish: true })).body.languages).toEqual({ states: { de: 'draft', fr: 'empty', en: 'draft', gb: 'empty' }, isPublic: false })
  })

  /** Restores a version, or the oldest one, which has German only. */
  const restore = async (id: string | number, locale: string, versionId?: unknown) => {
    const { docs } = await payload.findVersions({ ...all, collection: 'articles' as never, where: { parent: { equals: id } }, sort: 'updatedAt' } as never)
    const response = await handleEndpoints({ config, request: new Request(`http://localhost/api/puck/articles/${id}/restore`, { method: 'POST', headers, body: JSON.stringify({ versionId: versionId ?? (docs[0] as { id: unknown }).id, locale }) }) })
    return response.json()
  }

  it('a restore too', async () => {
    const id = await page()
    await write(id, 'de', 'Hallo', 'published')
    expect((await restore(id, 'de')).languages).toEqual({ states: { de: 'published', fr: 'empty', en: 'empty', gb: 'empty' }, isPublic: true })
  })

  it('an unpublish still says whose content is on the screen', async () => {
    const id = await page()
    await write(id, 'en', 'Welcome', 'published')
    const { body } = await send(id, { _status: 'draft', unpublish: true }, '?locale=fr')
    expect(body.languages).toEqual({ states: { de: 'draft', fr: 'empty', en: 'draft', gb: 'empty' }, contentFrom: 'de', isPublic: false })
  })

  it('a restore keeps the title of this language over the blocks of another', async () => {
    const id = await page()
    await payload.update({ ...all, collection: 'articles' as never, id, locale: 'de' as never, data: { puckData: { ...blocks('Willkommen'), root: { props: { title: 'Willkommen' } } }, _status: 'published' } as never })
    await payload.update({ ...all, collection: 'articles' as never, id, locale: 'fr' as never, draft: true, data: { title: 'Titre', _status: 'draft' } as never })
    const { docs: [titleOnly] } = await payload.findVersions({ ...all, collection: 'articles' as never, where: { parent: { equals: id } }, sort: '-updatedAt', limit: 1 } as never)
    await write(id, 'fr', 'Bonjour', 'draft')
    const { data, languages } = await restore(id, 'fr', (titleOnly as { id: unknown }).id)
    expect(languages.contentFrom).toBe('de')
    expect(data).toMatchObject({ content: [{ props: { text: 'Willkommen' } }], root: { props: { title: 'Titre' } } })
    expect(data).toEqual((await open(id, 'fr')).initialData)
  })

  it('a restore that leaves this language empty says whose content came back', async () => {
    const id = await page()
    await write(id, 'fr', 'Bonjour', 'draft')
    const french = await restore(id, 'fr')
    expect(french.languages).toMatchObject({ states: { fr: 'empty' }, contentFrom: 'de' })
    expect(french.doc.puckData.content[0].props.text).toBe('Willkommen')
    // This one falls back to English, which has nothing.
    await write(id, 'gb', 'Hello', 'draft')
    const british = await restore(id, 'gb')
    expect(british.languages.states.gb).toBe('empty')
    expect(british.languages.contentFrom).toBeUndefined()
    expect(british.doc.puckData ?? null).toBeNull()
  })
})
