/**
 * What a list may show, against a real Payload.
 *
 * The public page must show only what a visitor may read: published records,
 * fields whose read rule lets a visitor in, and only the fields the site
 * developer opted in. A preview reads with the editor's own access and only
 * then sees drafts. The editor's endpoint answers signed-in users only and is
 * never cached.
 */

import type { Data } from '@puckeditor/core'
import { QueryError, type Endpoint, type PayloadRequest } from 'payload'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { resolveCollectionData } from '../../src/collection-data/index.js'
import { createFixture, NOW, pageWithList, type Fixture } from './fixture.js'

const config = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
let fixture: Fixture

beforeAll(async () => {
  fixture = await createFixture()
}, 60_000)

afterAll(async () => {
  await fixture?.payload.destroy()
})

type Row = { content: { type: string; props: Record<string, unknown> }[] }

const listIn = (data: Data) => {
  const grid = data.content[0] as unknown as { props: { content: { props: Record<string, unknown> }[] } }
  return grid.props.content[0].props
}

const titles = (data: Data) =>
  (listIn(data).rows as Row[]).map((row) => {
    const card = row.content[0].props.content as { props: Record<string, unknown> }[]
    return card[0].props.text
  })

const resolve = (list: Record<string, unknown>, options: Partial<Parameters<typeof resolveCollectionData>[1]> = {}) =>
  resolveCollectionData(pageWithList(list) as unknown as Data, { payload: fixture.payload, config, now: NOW, ...options })

describe('public page', () => {
  it('logs stale public queries and surfaces the same error during editor preview', async () => {
    const invalid = new QueryError([{ path: 'retired' }])
    const logger = vi.spyOn(fixture.payload.logger, 'error').mockImplementation(() => {})
    const find = vi.spyOn(fixture.payload, 'find').mockRejectedValueOnce(invalid).mockRejectedValueOnce(invalid)
    try {
      expect(titles(await resolve({}))).toEqual([])
      expect(logger).toHaveBeenCalledOnce()
      await expect(resolve({}, { preview: { user: fixture.editor } })).rejects.toBe(invalid)
    } finally {
      logger.mockRestore()
      find.mockRestore()
    }
  })

  it('shows published records only, never a draft or a newer draft of a published one', async () => {
    const data = await resolve({})
    expect(titles(data)).toEqual(['Hamlet', 'Published Title', 'Macbeth'])
    const html = JSON.stringify(data)
    expect(html).not.toContain('Unpublished Draft')
    expect(html).not.toContain('Draft Title')
  })

  it('leaves out a field a visitor may not read, and every field that is not opted in', async () => {
    const data = await resolve({})
    const card = (listIn(data).rows as Row[])[0].content[0].props.content as { props: Record<string, unknown> }[]
    expect(card[1].props.content).toBe('June 3, 2026 · Main <Stage> & Bar ·  · ')
    const html = JSON.stringify(data)
    expect(html).not.toContain('Editor note')
    expect(html).not.toContain('Internal value')
  })

  it('shows nothing of a collection a visitor may not read', async () => {
    const data = await resolve({ source: 'members', preset: 'all' })
    expect(listIn(data).rows).toEqual([])
    expect(JSON.stringify(data)).not.toContain('Members Only')
  })

  it('shows nothing of a collection that is not opted in', async () => {
    const data = await resolve({ source: 'users', preset: 'all' })
    expect(listIn(data).rows).toEqual([])
    expect(JSON.stringify(data)).not.toContain('editor@example.com')
  })

  it('fills structured images and links', async () => {
    const data = await resolve({})
    const card = (listIn(data).rows as Row[])[0].content[0].props.content as { props: Record<string, unknown> }[]
    expect(card[2].props.image).toMatchObject({ url: expect.stringMatching(/stage\.png$/), alt: 'Stage photo' })
    expect(card[3].props.link).toBe('/shows/hamlet')
  })

  it('uses the requested Payload locale independently of number and date formatting', async () => {
    const data = await resolve({}, { contentLocale: 'fr' })
    expect(JSON.stringify(data)).toContain('June 3, 2026 · Théâtre')
  })

  it('caps the number of records on the server, whatever the block asks for', async () => {
    const data = await resolve({ preset: 'all', limit: 1000 })
    expect(listIn(data).rows).toHaveLength(3)
  })

  it('applies the past preset newest first', async () => {
    const data = await resolve({ preset: 'past' })
    expect(titles(data)).toEqual(['Othello'])
  })

  it('gives every copied block its own id and empties the list’s own blocks', async () => {
    const data = await resolve({})
    const rows = listIn(data).rows as Row[]
    const ids = rows.map((row) => row.content[0].props.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(listIn(data).content).toEqual([])
  })

  it('rebuilds rows stored with the page instead of rendering them', async () => {
    const stored = [{ content: [{ type: 'Heading', props: { id: 'x', text: 'Stored row' } }] }]
    const data = await resolve({ source: 'members', preset: 'all', rows: stored })
    expect(listIn(data).rows).toEqual([])
  })
})

describe('order', () => {
  it('accepts a descending source sort at startup and applies it when no order is selected', async () => {
    const { loadRows, presetAndOrderProblems } = await import('../../src/collection-data/query.js')
    const { sources } = await import('./fixture.js')
    const shows = { ...sources.shows, sort: '-startsAt' }
    expect(presetAndOrderProblems(fixture.payload, 'shows', shows)).toEqual([])
    const rows = await loadRows({ payload: fixture.payload, sources: { shows }, source: 'shows', user: null })
    expect(rows.map((row) => row.values['show.title'])).toEqual(['Tempest', 'Lear', 'Macbeth'])
  })

  it('sorts on the server, before the cap', async () => {
    expect(titles(await resolve({ preset: 'all', order: 'asc:title' }))).toEqual(['Hamlet', 'Lear', 'Macbeth'])
    expect(titles(await resolve({ preset: 'all', order: 'desc:title' }))).toEqual(['Tempest', 'Published Title', 'Othello'])
    expect(titles(await resolve({ preset: 'upcoming', order: 'desc:startsAt' }))).toEqual(['Tempest', 'Lear', 'Macbeth'])
  })

  it('ignores a field with its own read rule, and one that is not opted in', async () => {
    const natural = titles(await resolve({ preset: 'all' }))
    expect(titles(await resolve({ preset: 'all', order: 'desc:notes' }))).toEqual(natural)
    expect(titles(await resolve({ preset: 'all', order: 'asc:internal' }))).toEqual(natural)
    expect(titles(await resolve({ preset: 'all', order: 'sideways:title' }))).toEqual(natural)
    // Turned off by the developer.
    expect(titles(await resolve({ preset: 'all', order: 'desc:doorsOpen' }))).toEqual(natural)
    expect(titles(await resolve({ preset: 'all', order: 'nowhere' }))).toEqual(natural)
  })

  it('applies an order of the source, over several fields', async () => {
    // Only Hamlet has a venue. In descending order SQLite puts empty values last, Postgres first.
    expect(titles(await resolve({ preset: 'all', order: 'venueFirst' }))).toEqual(
      process.env.POSTGRES_URL ? ['Tempest', 'Published Title', 'Othello'] : ['Hamlet', 'Tempest', 'Published Title'])
  })
})

describe('presets of the source', () => {
  it('filters by its where', async () => {
    expect(titles(await resolve({ preset: 'mainStage' }))).toEqual(['Hamlet'])
  })

  it('builds a where function from the render time and uses its sort', async () => {
    expect(titles(await resolve({ preset: 'nextWeek' }))).toEqual(['Macbeth', 'Published Title', 'Hamlet'])
  })

  it('may filter by a field that is not opted in, which still never appears', async () => {
    const data = await resolve({ preset: 'flagged' })
    expect(titles(data)).toEqual(['Hamlet'])
    expect(JSON.stringify(data)).not.toContain('Internal value')
  })

  it('still shows published records only, even when its where reaches a draft', async () => {
    expect(titles(await resolve({ preset: 'draftTitle' }))).toEqual([])
    const preview = await resolve({ preset: 'draftTitle' }, { preview: { user: fixture.editor, draft: true } })
    expect(titles(preview).sort()).toEqual(['Draft Title', 'Unpublished Draft'])
  })

  it('takes the list order over its own sort', async () => {
    expect(titles(await resolve({ preset: 'nextWeek', order: 'asc:title' }))).toEqual(['Hamlet', 'Macbeth', 'Published Title'])
  })

  it('shows nothing for a preset that is not defined (any more), rather than everything', async () => {
    expect(titles(await resolve({ preset: 'removedPreset' }))).toEqual([])
    expect(titles(await resolve({ preset: 'constructor' }))).toEqual([])
    expect(titles(await resolve({ source: 'members', preset: 'upcoming' }, { preview: { user: fixture.editor } }))).toEqual([])
  })

  it('treats a missing preset as all', async () => {
    expect(titles(await resolve({ preset: undefined, order: 'asc:title' }))).toEqual(['Hamlet', 'Lear', 'Macbeth'])
  })
})

describe('related records', () => {
  const stages = async (options: { user?: typeof fixture.editor | null; draft?: boolean; preset?: string } = {}) => {
    const { loadRows } = await import('../../src/collection-data/query.js')
    const { sources } = await import('./fixture.js')
    const rows = await loadRows({ payload: fixture.payload, sources, source: 'shows', preset: options.preset ?? 'all', order: 'asc:title', user: options.user ?? null, draft: options.draft, now: NOW })
    return Object.fromEntries(rows.map((row) => [row.values['show.title'], row.values['show.stage']]))
  }

  // Payload leaves the trashed one out itself; the test keeps that in view.
  it('shows a published related record, never a draft-only or trashed one', async () => {
    expect(await stages()).toEqual({ Hamlet: 'Big Hall', Lear: '', Macbeth: '' })
  })

  it('shows a draft-only related record in a draft preview', async () => {
    expect(await stages({ user: fixture.editor, draft: true, preset: 'nextWeek' })).toMatchObject({ Hamlet: 'Big Hall', Macbeth: 'Secret Hall' })
  })
})

describe('dates', () => {
  it.each(['Pacific/Auckland', 'Pacific/Honolulu'])('keeps calendar days unchanged in %s', async (timeZone) => {
    const { loadRows } = await import('../../src/collection-data/query.js')
    const { sources } = await import('./fixture.js')
    const [hamlet] = await loadRows({ payload: fixture.payload, sources, source: 'shows', preset: 'upcoming', user: null, now: NOW, locale: 'en-US', timeZone })
    expect(hamlet.values['show.startsAt']).toBe('June 3, 2026')
    expect(hamlet.values['show.startsAt.weekday']).toBe('Wednesday, June 3, 2026')
    expect(hamlet.values['show.startsAt.time']).toBeUndefined()
  })

  it('writes a date with a time in all four spellings', async () => {
    const { loadRows } = await import('../../src/collection-data/query.js')
    const { sources } = await import('./fixture.js')
    const [hamlet] = await loadRows({ payload: fixture.payload, sources, source: 'shows', preset: 'upcoming', user: null, now: NOW, locale: 'en-US', timeZone: 'UTC' })
    expect(hamlet.values['show.doorsOpen']).toBe('Wednesday, June 3, 2026 at 7:30 PM')
    expect(hamlet.values['show.doorsOpen.weekday']).toBe('Wednesday, June 3, 2026')
    expect(hamlet.values['show.doorsOpen.day']).toBe('June 3, 2026')
    expect(hamlet.values['show.doorsOpen.time']).toBe('7:30 PM')
  })
})

describe('preview', () => {
  it('requires an explicit user to opt into a draft preview', async () => {
    await expect(resolve({}, { preview: { user: null as never, draft: true } })).rejects.toThrow(/signed-in user/)
  })

  it('reads with the editor’s access: restricted fields, and drafts when asked', async () => {
    const data = await resolve({}, { preview: { user: fixture.editor, draft: true } })
    expect(titles(data)).toEqual(['Unpublished Draft', 'Hamlet', 'Draft Title'])
    expect(JSON.stringify(data)).toContain('Editor note')
    expect(JSON.stringify(data)).not.toContain('Internal value')
  })

  it('reads no drafts unless asked', async () => {
    const data = await resolve({}, { preview: { user: fixture.editor } })
    expect(titles(data)).toEqual(['Hamlet', 'Published Title', 'Macbeth'])
  })
})

describe('editor endpoint', () => {
  const query = { source: 'shows', preset: 'all', limit: 1, order: 'asc:title' }
  const call = async (user: unknown, body: unknown = { queries: [query], as: 'editor' }, locale?: string) => {
    const endpoint = (fixture.payload.config.endpoints as Endpoint[]).find((item) => item.path === '/puck-collection-data/rows')!
    expect(endpoint.method).toBe('post')
    return endpoint.handler({ payload: fixture.payload, user, locale, json: async () => body } as unknown as PayloadRequest)
  }

  it.each([
    { locale: 'fr', contentLocale: undefined, venue: 'Théâtre' },
    { locale: 'fr', contentLocale: 'en', venue: 'Main <Stage> & Bar' },
    { locale: undefined, contentLocale: undefined, venue: 'Main <Stage> & Bar' },
  ])('uses the body, request and default locales in priority order ($locale, $contentLocale)', async ({ locale, contentLocale, venue }) => {
    const response = await call(fixture.editor, { as: 'visitor', queries: [query], contentLocale }, locale)
    expect(response.status).toBe(200)
    const { rows } = await response.json()
    expect(rows[0][0].values['show.venue']).toBe(venue)
  })

  it('refuses visitors and users outside the admin collection', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call({ ...fixture.editor, collection: 'customers' })).status).toBe(403)
  })

  it('honors the admin read gate even for the admin auth collection', async () => {
    const access = fixture.payload.collections.users.config.access
    const original = access.admin
    try {
      access.admin = () => false
      expect((await call(fixture.editor)).status).toBe(403)
      // Payload 4 rules can also read which auth collection they are asked about.
      access.admin = (({ slug }: { slug: string }) => slug === 'users') as never
      expect((await call(fixture.editor)).status).not.toBe(403)
    } finally {
      access.admin = original
    }
  })

  it('batches identical requests once, returning capped rows in order with only the requested content locale', async () => {
    const find = vi.spyOn(fixture.payload, 'find')
    try {
      const response = await call(fixture.editor, { as: 'editor', contentLocale: 'fr', queries: [query, query, { ...query, limit: 100 }] })
      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('private, no-store')
      const { rows } = await response.json()
      expect(rows[0]).toHaveLength(1)
      expect(rows[0]).toEqual(rows[1])
      expect(rows[2]).toHaveLength(3)
      expect(rows[0][0].values).toMatchObject({ 'show.title': 'Hamlet', 'show.venue': 'Théâtre', 'show.notes': 'Editor note' })
      expect(JSON.stringify(rows)).not.toMatch(/Internal value|Unpublished Draft|Draft Title/)
      expect(find.mock.calls.filter(([arg]) => arg.collection === 'shows')).toHaveLength(2)
    } finally {
      find.mockRestore()
    }
  })

  it('shows a record only in the languages it is published in, where Payload keeps that per language', async () => {
    const { id } = await fixture.payload.create({
      overrideAccess: true, collection: 'shows', locale: 'en',
      data: { title: 'English Only', startsAt: new Date(NOW.getTime() + 60 * 60 * 1000).toISOString(), _status: 'published' },
    })
    try {
      const { config } = fixture.payload.collections.shows
      const perLanguage = Boolean((config.versions!.drafts as { localizeStatus?: boolean }).localizeStatus)
      expect(perLanguage).toBe(process.env.PAYLOAD_MAJOR === '4')
      const titles = async (contentLocale: string) => {
        const response = await call(fixture.editor, { as: 'visitor', contentLocale, queries: [{ ...query, limit: 100 }] })
        return JSON.stringify((await response.json()).rows)
      }
      expect(await titles('en')).toContain('English Only')
      expect((await titles('fr')).includes('English Only')).toBe(!perLanguage)
    } finally {
      await fixture.payload.delete({ overrideAccess: true, collection: 'shows', id })
    }
  })

  it('never extends the allowed sources or visitor access through a request', async () => {
    const queries = ['users', 'members'].map((source) => ({ ...query, source }))
    const response = await call(fixture.editor, { as: 'visitor', queries })
    expect(await response.json()).toEqual({ rows: [[], []] })
  })

  it('reads Preview as a visitor and ignores extra query options', async () => {
    const response = await call(fixture.editor, {
      as: 'visitor', queries: [{ ...query, limit: 100, draft: true, user: fixture.editor }],
    })
    const text = await response.text()
    expect(text).toContain('Hamlet')
    expect(text).not.toMatch(/Editor note|Internal value|Unpublished Draft|Draft Title/)
  })

  it('derives child keys from readable parents and ignores IDs in the request', async () => {
    const response = await call(fixture.editor, { as: 'visitor', queries: [
      { ...query, source: 'stages', order: 'default' },
      { ...query, parent: 0, parentIds: ['2', '3'], limit: 3 },
      { ...query, parent: 0, source: 'members' },
    ] })
    const { rows } = await response.json()
    expect(rows[0]).toHaveLength(1)
    expect(rows[1]).toHaveLength(1)
    expect(rows[1][0]).toMatchObject({ parentId: rows[0][0].id, values: { 'show.title': 'Hamlet', 'show.notes': '' } })
    expect(rows[2]).toEqual([])
    expect(JSON.stringify(rows)).not.toMatch(/Secret Hall|Old Hall|Macbeth|Editor note/)
  })

  it('rejects malformed or over-budget batches before querying', async () => {
    const find = vi.spyOn(fixture.payload, 'find')
    try {
      for (const queries of [Array(21).fill(query), Array(3).fill({ ...query, limit: 80 }),
        [{ ...query, parent: 0 }], [query, { ...query, parent: 0 }, { ...query, parent: 1 }],
        [query, { ...query, parent: '0' }], [query, { ...query, parent: -1 }],
        [{ ...query, limit: 0 }], [{ ...query, limit: 101 }], [{}], [null], null]) {
        expect((await call(fixture.editor, { as: 'visitor', queries })).status).toBe(400)
      }
      expect((await call(fixture.editor, { as: 'visitor', queries: [query], contentLocale: 'all' })).status).toBe(400)
      expect((await call(fixture.editor, { as: 'visitor', queries: [query], contentLocale: 'unknown' })).status).toBe(400)
      expect(find).not.toHaveBeenCalled()
    } finally {
      find.mockRestore()
    }
  })
})

describe('fields endpoint', () => {
  const call = (user: unknown) => {
    const found = (fixture.payload.config.endpoints as Endpoint[]).find((item) => item.path === '/puck-collection-data/fields')!
    return found.handler({ payload: fixture.payload, user } as unknown as PayloadRequest)
  }

  it('refuses visitors and customer accounts', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call({ ...fixture.editor, collection: 'customers' })).status).toBe(403)
  })

  it('lists placeholders with their date spellings, and the fields a list may sort by', async () => {
    const response = await call(fixture.editor)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const { sources } = (await response.json()) as { sources: Record<string, { placeholders: { key: string; variant?: string }[]; sortable: { value: string }[] }> }
    expect(sources.shows).toMatchObject({ label: 'Shows', token: 'show', maxRecords: 3,
      presets: expect.arrayContaining([{ label: 'Upcoming', value: 'upcoming' }]) })
    expect(JSON.stringify(sources)).not.toContain('where')
    const keys = sources.shows.placeholders.map(({ key }) => key)
    expect(keys).toEqual(expect.arrayContaining(['show.title', 'show.startsAt', 'show.startsAt.weekday', 'show.doorsOpen.time', 'show.image.alt', 'show.url']))
    expect(keys).not.toContain('show.startsAt.time')
    expect(sources.shows.sortable.map(({ value }) => value)).toEqual(['title', 'startsAt', 'venue'])
    expect((sources.shows.sortable as { kind?: string }[]).map(({ kind }) => kind)).toEqual(['text', 'date', 'text'])
    expect((sources.shows as unknown as { orders: unknown }).orders).toEqual([{ value: 'venueFirst', label: 'Venue, then title Z–A' }])
  })
})

describe('start-up', () => {
  const start = (fields: Record<string, true>, presets?: Record<string, unknown>, orders?: Record<string, unknown>, sort?: string) =>
    import('payload').then(async ({ buildConfig, getPayload }) => {
      const { testDatabase } = await import('../database.js')
      const { createCollectionDataPlugin } = await import('../../src/collection-data/index.js')
      const config = buildConfig({
        secret: 'x',
        telemetry: false,
        typescript: { autoGenerate: false },
        db: await testDatabase(),
        collections: [
          {
            slug: 'things',
            fields: [
              { name: 'title', type: 'text' },
              { name: 'data', type: 'json' },
              { name: 'secret', type: 'text', access: { read: ({ req }) => Boolean(req.user) } },
            ],
          },
        ],
        plugins: [createCollectionDataPlugin({ sources: { things: { fields, sort, presets: presets as never, orders: orders as never } } })],
      })
      return getPayload({ config, key: `start-${sort}-${Object.keys(fields).join()}-${Object.keys(presets ?? {}).join()}-${Object.keys(orders ?? {}).join()}` } as never)
    })

  it('applies the same sort rules to source, preset and named orders', async () => {
    await expect(start({ title: true }, undefined, undefined, '-secret')).rejects.toThrow(/source: field "secret" has a read rule/)
    await expect(start({ title: true }, { badSort: { where: {}, sort: 'wrong' } })).rejects.toThrow(/field "wrong" does not exist/)
    await expect(start({ title: true }, undefined, { nested: { sort: 'title.name' } })).rejects.toThrow(/nested field/)
  })

  it('refuses nested preset paths', async () => {
    await expect(start({ title: true }, { nestedFilter: { where: { 'title.name': { equals: 'x' } } } }))
      .rejects.toThrow(/nested field/)
  })

  it('fails on a field that does not exist', async () => {
    await expect(start({ missing: true })).rejects.toThrow(/field "missing" does not exist/)
  })

  it('fails on a field a list cannot show', async () => {
    await expect(start({ data: true })).rejects.toThrow(/json field/)
  })

  it('fails on a preset that filters by a field that does not exist', async () => {
    await expect(start({ title: true }, { typo: { where: { titel: { equals: 'x' } } } })).rejects.toThrow(/preset "typo": field "titel" does not exist/)
  })

  it('fails on a preset that filters by a field with a read rule of its own, also inside a function', async () => {
    await expect(
      start({ title: true }, { hidden: { where: () => ({ or: [{ title: { exists: true } }, { 'secret.value': { equals: 'x' } }] }) } }),
    ).rejects.toThrow(/preset "hidden": field "secret" has a read rule/)
  })

  it('fails on an order that sorts by a missing field or by one with a read rule of its own', async () => {
    await expect(start({ title: true }, undefined, { typo: { sort: 'titel' } })).rejects.toThrow(/order "typo": field "titel" does not exist/)
    await expect(start({ title: true }, undefined, { hidden: { sort: ['title', '-secret'] } })).rejects.toThrow(/order "hidden": field "secret" has a read rule/)
  })

  it('fails on an order named like a built-in one, or without a sort', async () => {
    await expect(start({ title: true }, undefined, { default: { sort: 'title' } })).rejects.toThrow(/clashes with the built-in order/)
    await expect(start({ title: true }, undefined, { empty: { sort: [] } })).rejects.toThrow(/order "empty" has no sort/)
  })

  it('fails on a preset named like a built-in one, or without a where', async () => {
    await expect(start({ title: true }, { all: { where: {} } })).rejects.toThrow(/clashes with the built-in preset/)
    await expect(start({ title: true }, { empty: { label: 'Empty' } })).rejects.toThrow(/preset "empty" has no where/)
  })
})
