import type { Data } from '@puckeditor/core'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { resolveCollectionData } from '../../src/collection-data/index.js'
import { SAMPLE, SHUFFLE } from '../../src/collection-data/ordering.js'
import { planCollectionData } from '../../src/collection-data/expand.js'
import { loadBatch, presetAndOrderProblems } from '../../src/collection-data/query.js'
import { definitionProblems } from '../../src/collection-data/sources.js'
import { createFixture, NOW, sources, type Fixture } from './fixture.js'

const config = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
let fixture: Fixture
beforeAll(async () => {
  fixture = await createFixture()
  const { payload } = fixture
  const { id } = await payload.create({ overrideAccess: true, collection: 'stages', data: { name: 'Little Hall', _status: 'published' } })
  for (const title of ['Twelfth Night', 'Winter', 'Hidden']) {
    const draft = title === 'Hidden'
    await payload.create({ overrideAccess: true, collection: 'shows', draft, data: {
      title, stage: id, startsAt: NOW.toISOString(), _status: draft ? 'draft' : 'published',
    } })
  }
}, 60_000)
afterAll(async () => { await fixture?.payload.destroy() })

const heading = (text: string) => ({ type: 'Heading', props: { id: text, text } })
const list = (source: string, content: unknown[], limit = 3) => ({
  type: 'CollectionList', props: { source, id: source, limit, content, order: 'asc:title' },
})
const grandchild = list('members', [heading('too deep')])
const inner = list('shows', [heading('{show.title}'), grandchild], 1)
const data = { root: {}, content: [
  list('stages', [heading('{stages.name}'), { type: 'Flex', props: { id: 'card', content: [inner] } }]),
] } as Data

it('groups by parent in a single child read, limits each group and never queries grandchildren', async () => {
  const { payload } = fixture
  const find = vi.spyOn(payload, 'find')
  try {
    const plan = planCollectionData(data, config)
    expect(plan.queries).toHaveLength(2)
    expect(plan.queries[1].parent).toBe(0)
    const page = await resolveCollectionData(data, { config, payload })
    expect(find.mock.calls.filter(([q]) => q.collection === 'shows')).toHaveLength(1)
    const rows = page.content[0].props.rows as unknown[]
    expect(rows).toHaveLength(2)
    expect(JSON.stringify(rows[0])).toMatch(/Big Hall.*Hamlet/)
    expect(JSON.stringify(rows[1])).toMatch(/Little Hall.*Twelfth Night/)
    expect(JSON.stringify(rows[1])).not.toMatch(/Winter|Hamlet|Hidden|too deep/)
    const batch = await loadBatch(plan.queries, { payload, user: null, sources }, 'preview')
    expect(plan.expand(batch)).toEqual(page)
  } finally { find.mockRestore() }
})

it('refuses unauthorised relationships, undeclared sources and fields with read rules', () => {
  const invalid = { ...sources.shows, parent: { field: 'notes', source: 'stages' } }
  expect(presetAndOrderProblems(fixture.payload, 'shows', invalid).join(' ')).toMatch(/read rule.*must be a relationship to "stages"/)
  expect(definitionProblems({ shows: invalid }).join(' ')).toMatch(/opted-in source/)
  const wrongTarget = { ...sources.shows, parent: { field: 'stage', source: 'members' } }
  expect(presetAndOrderProblems(fixture.payload, 'shows', wrongTarget).join(' ')).toMatch(/must be a relationship to "members"/)
})

it('samples before limiting to one and leaves visit shuffling to the browser', async () => {
  const options = { payload: fixture.payload, user: null, sources }
  const query = { source: 'shows', preset: 'all', order: SAMPLE, limit: 1 }
  const random = vi.spyOn(Math, 'random').mockReturnValue(0)
  try {
    const [sample, regular] = await loadBatch([query, { ...query, order: SHUFFLE }], options, 'public')
    expect(sample).toHaveLength(1)
    expect(regular).toHaveLength(1)
    expect(sample[0].id).not.toBe(regular[0].id)
  } finally { random.mockRestore() }
})

it('reserves ordinary records and splits spare read capacity among the candidate pools', async () => {
  const { payload } = fixture
  const find = vi.spyOn(payload, 'find').mockResolvedValue({ docs: [] } as never)
  const query = { source: 'shows', preset: 'all', order: SAMPLE, limit: 1 }
  try {
    await loadBatch([query, { ...query, preset: 'upcoming' }, { ...query, order: 'default', limit: 100 },
      { ...query, order: 'asc:title', limit: 96 }], {
      payload, user: null, sources: { shows: { ...sources.shows, maxRecords: 100 } },
    }, 'public')
    expect(find.mock.calls.map(([q]) => q.limit)).toEqual([2, 2, 100, 96])
  } finally { find.mockRestore() }
})

it('reports opted-in sources and media for empty public lists and skips cache tags for previews', async () => {
  const onDependencies = vi.fn()
  const options = { payload: fixture.payload, config, onDependencies }
  const template = { root: {}, content: [
    list('shows', [heading('a')]), list('shows', [heading('b')]), list('unknown', [heading('c')]),
  ] } as Data
  template.content[0].props.preset = 'draftTitle'
  template.content[1].props.preset = 'draftTitle'
  const result = await resolveCollectionData(template, options)
  expect(result.content[0].props.rows).toEqual([])
  expect(onDependencies).toHaveBeenCalledWith(['shows', 'media', 'stages'])
  await resolveCollectionData(data, { ...options, preview: { user: fixture.editor } })
  expect(onDependencies).toHaveBeenCalledOnce()
})

it('uses one bounded follow-up batch when the first parent fills the pool', async () => {
  const { payload } = fixture
  const { docs: stages } = await payload.find({ overrideAccess: true, collection: 'stages', where: { name: { equals: 'Big Hall' } } })
  for (const title of ['A', 'B', 'C', 'D']) {
    await payload.create({ overrideAccess: true, collection: 'shows', data: { title, stage: stages[0].id, _status: 'published' } })
  }
  const find = vi.spyOn(payload, 'find')
  try {
    const page = await resolveCollectionData(data, { config, payload })
    const rows = page.content[0].props.rows as unknown[]
    expect(JSON.stringify(rows[1])).toMatch(/Little Hall.*Twelfth Night/)
    const reads = find.mock.calls.filter(([q]) => q.collection === 'shows')
    expect(reads).toHaveLength(2)
    expect(reads.every(([q]) => q.overrideAccess === false && q.user === null)).toBe(true)
  } finally { find.mockRestore() }
})
