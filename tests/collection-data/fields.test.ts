/** Array fields and per-field date formats, against a real Payload. */

import type { Data } from '@puckeditor/core'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, type Payload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createCollectionDataPlugin, resolveCollectionData } from '../../src/collection-data/index.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { describeCollectionSources, loadRows } from '../../src/collection-data/query.js'
import { fillRichText } from '../../src/collection-data/richText.js'
import { defineCollectionSources, type CollectionField, type CollectionSources, type RequestUser } from '../../src/collection-data/sources.js'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { PageRenderer } from '../../src/render/index.js'

const timed = { date: { pickerAppearance: 'dayAndTime' as const } }

const sources = defineCollectionSources({
  people: {
    token: 'person',
    sort: 'name',
    fields: {
      name: true,
      traits: { label: 'Traits', item: 'text' },
      secrets: { item: 'text' },
      scores: { item: 'score' },
      roles: { item: 'role' },
      tours: { item: 'on', dateFormats: { day: { day: '2-digit', month: '2-digit' } } },
      born: { dateFormats: { day: { day: '2-digit', month: 'long' } } },
      starts: { dateFormats: { full: { dateStyle: 'short', timeStyle: 'short' }, time: { hour: '2-digit', minute: '2-digit', hour12: false } } },
    },
  },
})

let counter = 0
async function boot(definition: CollectionSources, timeZone = 'America/New_York'): Promise<Payload> {
  const config = buildConfig({
    secret: 'collection-test-secret',
    telemetry: false,
    localization: { locales: ['en', 'de'], defaultLocale: 'en' },
    typescript: { autoGenerate: false },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      {
        slug: 'people',
        access: { read: () => true },
        fields: [
          { name: 'name', type: 'text' },
          {
            type: 'row',
            fields: [{
              name: 'traits',
              type: 'array',
              fields: [
                // The rule looks at a sibling that the list does not show.
                { name: 'text', type: 'text', localized: true, access: { read: ({ req, siblingData }) => Boolean(req.user) || !siblingData?.hidden } },
                { name: 'hidden', type: 'checkbox' },
                { name: 'remark', type: 'text' },
                { name: 'boss', type: 'relationship', relationTo: 'people' },
              ],
            }],
          },
          { name: 'secrets', type: 'array', access: { read: ({ req }) => Boolean(req.user) }, fields: [{ name: 'text', type: 'text' }] },
          { name: 'scores', type: 'array', fields: [{ name: 'score', type: 'number' }] },
          { name: 'roles', type: 'array', fields: [{ name: 'role', type: 'select', options: [{ value: 'lead', label: 'Lead' }, { value: 'chorus', label: 'Chorus' }] }] },
          { name: 'tours', type: 'array', fields: [{ name: 'on', type: 'date' }] },
          { name: 'born', type: 'date' },
          { name: 'starts', type: 'date', admin: timed },
        ],
      },
    ],
    plugins: [createCollectionDataPlugin({ sources: definition, locale: 'de-DE', timeZone })],
  })
  return getPayload({ config, key: `collection-fields-${++counter}` } as never)
}

let payload: Payload
let user: RequestUser

beforeAll(async () => {
  payload = await boot(sources)
  user = { ...(await payload.create({ overrideAccess: true, collection: 'users', data: { email: 'editor@example.com', password: 'editor-password' } })), collection: 'users' } as never
  await payload.create({
    overrideAccess: true,
    collection: 'people',
    data: {
      name: 'Ada',
      traits: [
        { text: 'Tall', remark: 'Not opted in' },
        { text: '  ' },
        { text: '<b>Blond</b> & {person.name}' },
        { text: 'Hidden trait', hidden: true },
        {},
      ],
      secrets: [{ text: 'Secret' }],
      scores: [{ score: 1234.5 }, { score: 0 }],
      roles: [{ role: 'lead' }, { role: 'chorus' }],
      tours: [{ on: '2026-02-06T00:00:00.000Z' }, { on: '2026-03-01T00:00:00.000Z' }],
      born: '2026-02-06T00:00:00.000Z',
      starts: '2026-02-06T02:30:00.000Z',
    } as never,
  })
  await payload.create({ overrideAccess: true, collection: 'people', data: { name: 'Bob' } })
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

const load = async (reader: RequestUser | null = null) =>
  (await loadRows({ payload, sources, source: 'people', user: reader, locale: 'de-DE', timeZone: 'America/New_York' })).map(({ values }) => values)

describe('array fields', () => {
  it('gives the named subfield, one item per line, without blanks', async () => {
    const [ada, bob] = await load()
    expect(ada['person.traits']).toBe('Tall\n<b>Blond</b> & {person.name}')
    expect(ada['person.scores']).toBe('1.234,5\n0')
    expect(ada['person.roles']).toBe('Lead\nChorus')
    expect(ada['person.tours']).toBe('06.02.\n01.03.')
    expect(bob['person.traits']).toBe('')
  })

  it('leaves out what the reader may not read, at both levels, and other subfields', async () => {
    const [visitor] = await load()
    expect(visitor['person.secrets']).toBe('')
    expect(JSON.stringify(visitor)).not.toMatch(/Hidden trait|Not opted in|Secret/)
    const [editor] = await load(user)
    expect(editor['person.secrets']).toBe('Secret')
    expect(editor['person.traits']).toContain('Hidden trait')
    expect(JSON.stringify(editor)).not.toContain('Not opted in')
  })

  it('offers the editor one placeholder, no order and no subfield name', () => {
    const { placeholders, sortable } = describeCollectionSources(payload, sources).people
    expect(placeholders.filter(({ key }) => key.startsWith('person.traits'))).toEqual([{ key: 'person.traits', label: 'Traits' }])
    expect(placeholders.filter(({ key }) => key.startsWith('person.tours'))).toHaveLength(1)
    expect(sortable.map(({ value }) => value)).not.toContain('traits')
  })

  it('keeps line breaks on the page as plain text, only where asked', async () => {
    const config = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
    const text = (id: string, extra = {}) => ({ type: 'Text', props: { id, content: '{person.traits}', ...extra } })
    const data = {
      root: { props: {} },
      content: [{
        type: 'CollectionList',
        props: {
          id: 'list', source: 'people', preset: 'all', limit: 1, emptyText: '',
          content: [
            text('kept', { lineBreaks: 'keep' }),
            text('existing'),
            { type: 'RichText', props: { id: 'rich', content: '<p><span data-collection-field="person.traits">x</span></p>' } },
          ],
        },
      }],
    } as unknown as Data
    const html = renderToStaticMarkup(createElement(PageRenderer, { config, data: await resolveCollectionData(data, { payload, config }) }))
    expect(html.match(/white-space:pre-line/g)).toHaveLength(1)
    expect(html).toContain('Tall\n&lt;b&gt;Blond&lt;/b&gt; &amp; {person.name}')
    expect(html).toMatch(/Tall<br\s*\/?>&lt;b&gt;Blond/)
    expect(html).not.toContain('<b>Blond')
  })

  it('counts the added breaks against the fill budget', () => {
    expect(fillRichText('<p><span data-collection-field="a.b">x</span></p>', { 'a.b': '\n'.repeat(300_000) })).toBe('<p></p>')
  })
})

describe('date formats', () => {
  it('replaces only the spellings it names, and keeps a calendar date on its day', async () => {
    const [ada] = await load()
    expect(ada['person.born']).toBe('06. Februar')
    expect(ada['person.born.weekday']).toBe('Freitag, 6. Februar 2026')
    // A date with a time is written in the site's zone: still the evening before.
    expect(ada['person.starts']).toBe('05.02.26, 21:30')
    expect(ada['person.starts.time']).toBe('21:30')
    expect(ada['person.starts.day']).toBe('5. Februar 2026')
  })

  it('ignores a time zone passed past the types', async () => {
    const day = { day: 'numeric', month: 'long', timeZone: 'America/Los_Angeles' } as never
    const rows = await loadRows({ payload, sources: { people: { fields: { born: { dateFormats: { day } } } } }, source: 'people', user: null, locale: 'de-DE', timeZone: 'America/New_York' })
    expect(rows.map(({ values }) => values['people.born'])).toContain('6. Februar')
  })
})

describe('definition problems', () => {
  const problem = (name: string, field: CollectionField | true) =>
    loadRows({ payload, sources: { people: { fields: { [name]: field } } }, source: 'people', user: null })

  it.each([
    ['traits', true, 'needs an `item`'],
    ['traits', { item: 'missing' }, 'no subfield "missing"'],
    ['traits', { item: 'boss' }, 'is a relationship field'],
    ['traits', { item: 'hidden' }, 'is a checkbox field'],
    ['name', { item: 'text' }, 'not an array'],
    ['name', { dateFormats: { day: {} } }, 'holds no date'],
    ['traits', { item: 'text', dateFormats: { day: {} } }, 'holds no date'],
    ['born', { dateFormats: { time: {} } }, 'may only hold day, weekday, not "time"'],
    ['tours', { item: 'on', dateFormats: { weekday: {} } }, 'may only hold day, not "weekday"'],
    ['born', { dateFormats: { day: { month: 'huge' } } }, '`dateFormats.day`'],
  ] as [string, CollectionField | true, string][])('%s %j: %s', async (name, field, message) => {
    await expect(problem(name, field)).rejects.toThrow(message)
  })

  it('stops Payload from starting', async () => {
    await expect(boot({ people: { fields: { traits: true } } })).rejects.toThrow('needs an `item`')
  })
})
