/**
 * What a Loop may show, against a real Payload.
 *
 * The public page must show only what a visitor may read: published records,
 * fields whose read rule lets a visitor in, and only the fields the site
 * developer opted in. A preview reads with the editor's own access and only
 * then sees drafts. The editor's endpoint answers signed-in users only and is
 * never cached.
 */

import type { Data } from '@puckeditor/core'
import type { Endpoint, PayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolveLoops } from '../../src/loops/index.js'
import { createFixture, NOW, pageWithLoop, type Fixture } from './fixture.js'

let fixture: Fixture

beforeAll(async () => {
  fixture = await createFixture()
}, 60_000)

afterAll(async () => {
  await fixture?.payload.destroy()
})

type Row = { content: { type: string; props: Record<string, unknown> }[] }

const loopIn = (data: Data) => {
  const grid = data.content[0] as unknown as { props: { content: { props: Record<string, unknown> }[] } }
  return grid.props.content[0].props
}

const titles = (data: Data) =>
  (loopIn(data).rows as Row[]).map((row) => {
    const card = row.content[0].props.content as { props: Record<string, unknown> }[]
    return card[0].props.text
  })

const resolve = (loop: Record<string, unknown>, options: Partial<Parameters<typeof resolveLoops>[1]> = {}) =>
  resolveLoops(pageWithLoop(loop) as unknown as Data, { payload: fixture.payload, now: NOW, ...options })

describe('public page', () => {
  it('shows published records only, never a draft or a newer draft of a published one', async () => {
    const data = await resolve({})
    expect(titles(data)).toEqual(['Hamlet', 'Published Title', 'Macbeth'])
    const html = JSON.stringify(data)
    expect(html).not.toContain('Unpublished Draft')
    expect(html).not.toContain('Draft Title')
  })

  it('leaves out a field a visitor may not read, and every field that is not opted in', async () => {
    const data = await resolve({})
    const card = (loopIn(data).rows as Row[])[0].content[0].props.content as { props: Record<string, unknown> }[]
    expect(card[1].props.content).toBe('June 3, 2026 · Main <Stage> & Bar ·  · ')
    const html = JSON.stringify(data)
    expect(html).not.toContain('Editor note')
    expect(html).not.toContain('Internal value')
  })

  it('shows nothing of a collection a visitor may not read', async () => {
    const data = await resolve({ source: 'members', preset: 'all' })
    expect(loopIn(data).rows).toEqual([])
    expect(JSON.stringify(data)).not.toContain('Members Only')
  })

  it('shows nothing of a collection that is not opted in', async () => {
    const data = await resolve({ source: 'users', preset: 'all' })
    expect(loopIn(data).rows).toEqual([])
    expect(JSON.stringify(data)).not.toContain('editor@example.com')
  })

  it('fills text, escapes values inside HTML, and fills links and images', async () => {
    const data = await resolve({})
    const card = (loopIn(data).rows as Row[])[0].content[0].props.content as { props: Record<string, unknown> }[]
    expect(card[2].props.content).toBe('<p>At Main &lt;Stage&gt; &amp; Bar</p>')
    expect(card[3].props.src).toMatch(/stage\.png$/)
    expect(card[3].props.alt).toBe('Stage photo')
    expect(card[4].props.link).toBe('/shows/hamlet')
  })

  it('caps the number of records on the server, whatever the block asks for', async () => {
    const data = await resolve({ preset: 'all', limit: 1000 })
    expect(loopIn(data).rows).toHaveLength(3)
  })

  it('applies the past preset newest first', async () => {
    const data = await resolve({ preset: 'past' })
    expect(titles(data)).toEqual(['Othello'])
  })

  it('gives every copied block its own id and empties the Loop’s own blocks', async () => {
    const data = await resolve({})
    const rows = loopIn(data).rows as Row[]
    const ids = rows.map((row) => row.content[0].props.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(loopIn(data).content).toEqual([])
  })

  it('rebuilds rows stored with the page instead of rendering them', async () => {
    const stored = [{ content: [{ type: 'Heading', props: { id: 'x', text: 'Stored row' } }] }]
    const data = await resolve({ source: 'members', preset: 'all', rows: stored })
    expect(loopIn(data).rows).toEqual([])
  })
})

describe('order', () => {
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
    expect(titles(await resolve({ preset: 'all', order: 'venueFirst' }))).toEqual(['Hamlet', 'Tempest', 'Published Title'])
  })

  it('leaves random to the browser: the server keeps the natural order', async () => {
    expect(titles(await resolve({ preset: 'all', order: 'random' }))).toEqual(titles(await resolve({ preset: 'all' })))
  })
})

describe('show more', () => {
  it('loads every record up to the source cap, not just the limit', async () => {
    expect(titles(await resolve({ preset: 'all', limit: 1, showMore: 'card', order: 'asc:title' }))).toEqual(['Hamlet', 'Lear', 'Macbeth'])
    expect(titles(await resolve({ preset: 'all', limit: 1, showMore: 'text', order: 'asc:title' }))).toEqual(['Hamlet', 'Lear', 'Macbeth'])
    // Saved before there were three choices.
    expect(titles(await resolve({ preset: 'all', limit: 1, showMore: true, order: 'asc:title' }))).toEqual(['Hamlet', 'Lear', 'Macbeth'])
    expect(titles(await resolve({ preset: 'all', limit: 1, order: 'asc:title' }))).toEqual(['Hamlet'])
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
    const preview = await resolve({ preset: 'draftTitle' }, { user: fixture.editor, draft: true })
    expect(titles(preview).sort()).toEqual(['Draft Title', 'Unpublished Draft'])
  })

  it('takes the Loop order over its own sort', async () => {
    expect(titles(await resolve({ preset: 'nextWeek', order: 'asc:title' }))).toEqual(['Hamlet', 'Macbeth', 'Published Title'])
  })

  it('shows nothing for a preset that is not defined (any more), rather than everything', async () => {
    expect(titles(await resolve({ preset: 'removedPreset' }))).toEqual([])
    expect(titles(await resolve({ preset: 'constructor' }))).toEqual([])
    expect(titles(await resolve({ source: 'members', preset: 'upcoming' }, { user: fixture.editor }))).toEqual([])
  })

  it('treats a missing preset as all', async () => {
    expect(titles(await resolve({ preset: undefined, order: 'asc:title' }))).toEqual(['Hamlet', 'Lear', 'Macbeth'])
  })
})

describe('limits', () => {
  type LoopNode = { type: string; props: Record<string, unknown> }

  const heading = (id: string) => ({ type: 'Heading', props: { id, text: '{show.title}', level: 'h3' } })
  const loop = (id: string, content: unknown[]) => ({ type: 'Loop', props: { id, source: 'shows', preset: 'all', limit: 6, emptyText: '', content } })
  /** `levels` Loops inside each other, the innermost holding a heading. */
  const nested = (levels: number): LoopNode => (levels === 1 ? loop('l1', [heading('h')]) : loop(`l${levels}`, [nested(levels - 1)]))
  const page = (...content: unknown[]) => ({ root: { props: {} }, content, zones: {} }) as unknown as Data
  const run = (data: Data) => resolveLoops(data, { payload: fixture.payload, now: NOW })
  const rowsOf = (node: LoopNode) => node.props.rows as Row[]

  it('fills a Loop inside a Loop once per outer record', async () => {
    const data = await run(page(nested(2)))
    const outer = data.content[0] as unknown as LoopNode
    expect(rowsOf(outer)).toHaveLength(3)
    for (const row of rowsOf(outer)) expect(rowsOf(row.content[0] as LoopNode)).toHaveLength(3)
  })

  it('shows no records in a Loop nested deeper than the limit', async () => {
    const data = await run(page(nested(4)))
    let node = data.content[0] as unknown as LoopNode
    for (let depth = 0; depth < 3; depth += 1) {
      expect(rowsOf(node)).toHaveLength(3)
      node = rowsOf(node)[0].content[0] as LoopNode
    }
    expect(rowsOf(node)).toEqual([])
  })

  it('adds at most MAX_LOOP_SIZE to a page, keeping the first Loops’ records', async () => {
    // A heading costs 17, so 20 000 of them about 340 000 a copy: the first Loop gets two, the second none.
    const big = (id: string) => loop(id, Array.from({ length: 20_000 }, (_, index) => heading(`${id}-${index}`)))
    const data = await run(page(big('a'), big('b')))
    const [first, second] = data.content as unknown as LoopNode[]
    expect(rowsOf(first)).toHaveLength(2)
    expect(rowsOf(second)).toEqual([])
  })

  it('counts everything a copy holds, not just its blocks', async () => {
    const block = (extra: unknown) => ({ type: 'Heading', props: { id: 'h', text: '{show.title}', level: 'h3', extra } })
    const data = await run(
      page(
        // A long string without a placeholder is shared by every copy: it costs one.
        loop('plain', [block('x'.repeat(400_000))]),
        // A prop no field declares is copied with the block: 3 × 400 000 is too much, two fit.
        loop('array', [block(new Array(400_000).fill(0))]),
        // A string with a placeholder is new in every copy: nothing is left for it.
        loop('filled', [block(`{show.title}${'x'.repeat(400_000)}`)]),
      ),
    )
    const [plain, array, filled] = data.content as unknown as LoopNode[]
    expect(rowsOf(plain)).toHaveLength(3)
    expect(rowsOf(array)).toHaveLength(2)
    expect(rowsOf(filled)).toEqual([])
  })
})

describe('related records', () => {
  const stages = async (options: { user?: typeof fixture.editor | null; draft?: boolean; preset?: string } = {}) => {
    const { loadRows } = await import('../../src/loops/query.js')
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
  it('writes a day-only date without time, and offers it with a weekday', async () => {
    const { loadRows } = await import('../../src/loops/query.js')
    const { sources } = await import('./fixture.js')
    const [hamlet] = await loadRows({ payload: fixture.payload, sources, source: 'shows', preset: 'upcoming', user: null, now: NOW, locale: 'en-US', timeZone: 'UTC' })
    expect(hamlet.values['show.startsAt']).toBe('June 3, 2026')
    expect(hamlet.values['show.startsAt.weekday']).toBe('Wednesday, June 3, 2026')
    expect(hamlet.values['show.startsAt.time']).toBeUndefined()
  })

  it('writes a date with a time in all four spellings', async () => {
    const { loadRows } = await import('../../src/loops/query.js')
    const { sources } = await import('./fixture.js')
    const [hamlet] = await loadRows({ payload: fixture.payload, sources, source: 'shows', preset: 'upcoming', user: null, now: NOW, locale: 'en-US', timeZone: 'UTC' })
    expect(hamlet.values['show.doorsOpen']).toBe('Wednesday, June 3, 2026 at 7:30 PM')
    expect(hamlet.values['show.doorsOpen.weekday']).toBe('Wednesday, June 3, 2026')
    expect(hamlet.values['show.doorsOpen.day']).toBe('June 3, 2026')
    expect(hamlet.values['show.doorsOpen.time']).toBe('7:30 PM')
  })
})

describe('preview', () => {
  it('reads with the editor’s access: restricted fields, and drafts when asked', async () => {
    const data = await resolve({}, { user: fixture.editor, draft: true })
    expect(titles(data)).toEqual(['Unpublished Draft', 'Hamlet', 'Draft Title'])
    expect(JSON.stringify(data)).toContain('Editor note')
    expect(JSON.stringify(data)).not.toContain('Internal value')
  })

  it('reads no drafts unless asked', async () => {
    const data = await resolve({}, { user: fixture.editor })
    expect(titles(data)).toEqual(['Hamlet', 'Published Title', 'Macbeth'])
  })
})

describe('editor endpoint', () => {
  const endpoint = () => {
    const found = (fixture.payload.config.endpoints as Endpoint[]).find((item) => item.path === '/puck-loops/rows')
    if (!found) throw new Error('endpoint missing')
    return found
  }
  const call = (user: unknown, query: string) =>
    endpoint().handler({ payload: fixture.payload, user, searchParams: new URLSearchParams(query) } as unknown as PayloadRequest)

  it('refuses visitors', async () => {
    const response = await call(null, 'source=shows&preset=all')
    expect(response.status).toBe(401)
  })

  it('reads with the editor’s access, without drafts, and is never cached', async () => {
    const response = await call(fixture.editor, 'source=shows&preset=all&limit=50')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const body = (await response.json()) as { rows: { values: Record<string, string> }[] }
    expect(body.rows).toHaveLength(3)
    const text = JSON.stringify(body)
    expect(text).not.toContain('Unpublished Draft')
    expect(text).not.toContain('Internal value')
  })

  it('reads as a visitor for the Preview: no field a visitor may not read', async () => {
    const editor = (await (await call(fixture.editor, 'source=shows&preset=all&order=asc:title&limit=1')).json()) as { rows: { values: Record<string, string> }[] }
    const visitor = (await (await call(fixture.editor, 'source=shows&preset=all&order=asc:title&limit=1&as=visitor')).json()) as typeof editor
    expect(editor.rows[0].values['show.notes']).toBe('Editor note')
    expect(visitor.rows[0].values['show.notes']).toBe('')
    expect((await call(null, 'source=shows&as=visitor')).status).toBe(401)
  })

  it('sends the records the page would show, with their opted-in values only', async () => {
    const response = await call(fixture.editor, 'source=shows&preset=all&order=asc:title&limit=2')
    const body = (await response.json()) as { rows: { id: string; values: Record<string, string> }[] }
    expect(Object.keys(body)).toEqual(['rows'])
    expect(body.rows.map((row) => row.values['show.title'])).toEqual(['Hamlet', 'Lear'])
    expect(Object.keys(body.rows[0])).toEqual(['id', 'values'])
    expect(JSON.stringify(body)).not.toContain('Internal value')
  })
})

describe('fields endpoint', () => {
  const call = (user: unknown) => {
    const found = (fixture.payload.config.endpoints as Endpoint[]).find((item) => item.path === '/puck-loops/fields')!
    return found.handler({ payload: fixture.payload, user } as unknown as PayloadRequest)
  }

  it('refuses visitors', async () => {
    expect((await call(null)).status).toBe(401)
  })

  it('lists placeholders with their date spellings, and the fields a Loop may sort by', async () => {
    const response = await call(fixture.editor)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const { sources } = (await response.json()) as { sources: Record<string, { placeholders: { key: string; variant?: string }[]; sortable: { value: string }[] }> }
    const keys = sources.shows.placeholders.map(({ key }) => key)
    expect(keys).toEqual(expect.arrayContaining(['show.title', 'show.startsAt', 'show.startsAt.weekday', 'show.doorsOpen.time', 'show.image.alt', 'show.url']))
    expect(keys).not.toContain('show.startsAt.time')
    expect(sources.shows.sortable.map(({ value }) => value)).toEqual(['title', 'startsAt', 'venue'])
    expect((sources.shows.sortable as { kind?: string }[]).map(({ kind }) => kind)).toEqual(['text', 'date', 'text'])
    expect((sources.shows as unknown as { orders: unknown }).orders).toEqual([{ value: 'venueFirst', label: 'Venue, then title Z–A' }])
  })
})

describe('start-up', () => {
  const start = (fields: Record<string, true>, presets?: Record<string, unknown>, orders?: Record<string, unknown>) =>
    import('payload').then(async ({ buildConfig, getPayload }) => {
      const { sqliteAdapter } = await import('@payloadcms/db-sqlite')
      const { loopsPlugin } = await import('../../src/loops/index.js')
      const config = buildConfig({
        secret: 'x',
        telemetry: false,
        typescript: { autoGenerate: false },
        db: sqliteAdapter({ client: { url: ':memory:' } }),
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
        plugins: [loopsPlugin({ sources: { things: { fields, presets: presets as never, orders: orders as never } } })],
      })
      return getPayload({ config, key: `start-${Object.keys(fields).join()}-${Object.keys(presets ?? {}).join()}-${Object.keys(orders ?? {}).join()}` } as never)
    })

  it('fails on a field that does not exist', async () => {
    await expect(start({ missing: true })).rejects.toThrow(/field "missing" does not exist/)
  })

  it('fails on a field a Loop cannot show', async () => {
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
    await expect(start({ title: true }, undefined, { random: { sort: 'title' } })).rejects.toThrow(/clashes with the built-in order/)
    await expect(start({ title: true }, undefined, { empty: { sort: [] } })).rejects.toThrow(/order "empty" has no sort/)
  })

  it('fails on a preset named like a built-in one, or without a where', async () => {
    await expect(start({ title: true }, { all: { where: {} } })).rejects.toThrow(/clashes with the built-in preset/)
    await expect(start({ title: true }, { empty: { label: 'Empty' } })).rejects.toThrow(/preset "empty" has no where/)
  })
})
