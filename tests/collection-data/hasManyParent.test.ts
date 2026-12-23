/**
 * A child list linked to its parent through a hasMany relationship: a show playing on several
 * stages is listed once under each stage a visitor may see, with the usual read rules, drafts and
 * per-parent limits.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Data } from '@puckeditor/core'
import { testDatabase } from '../database.js'
import { buildConfig, getPayload, type Endpoint, type Payload, type PayloadRequest } from 'payload'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { extendConfig, baseConfig } from '../../src/config/index.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { createCollectionDataPlugin, defineCollectionSources, resolveCollectionData } from '../../src/collection-data/index.js'
import type { RequestUser } from '../../src/collection-data/sources.js'
import type { CollectionRow } from '../../src/collection-data/expand.js'
import { loadRows, presetAndOrderProblems } from '../../src/collection-data/query.js'

const sources = defineCollectionSources({
  stages: { token: 'stage', fields: { name: true }, sort: 'name' },
  shows: {
    token: 'show',
    parent: { source: 'stages', field: 'stages' },
    fields: { title: true },
    sort: 'title',
    // Small, so a few records are enough to make the first stage fill the first read.
    maxRecords: 4,
    presets: { repertoire: { where: { filler: { not_equals: true } } } },
  },
  // Text ids with hyphens, which a plain "parent-record" block id cannot keep apart.
  rooms: { token: 'room', fields: { name: true }, sort: 'name' },
  acts: { token: 'act', parent: { source: 'rooms', field: 'rooms' }, fields: { title: true }, sort: 'title' },
})

let payload: Payload
let editor: RequestUser
const ids: Record<string, string> = {}
const renderConfig = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })

beforeAll(async () => {
  payload = await getPayload({
    key: 'hasmany-parent',
    config: buildConfig({
      secret: 'hasmany', telemetry: false, typescript: { autoGenerate: false },
      db: await testDatabase(),
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'media', upload: { staticDir: mkdtempSync(join(tmpdir(), 'hasmany-')) }, fields: [] },
        {
          slug: 'stages', versions: { drafts: true }, trash: true, admin: { useAsTitle: 'name' },
          // Visitors may not read the private stage.
          access: { read: ({ req }) => (req.user ? true : { name: { not_equals: 'Private Stage' } }) },
          fields: [{ name: 'name', type: 'text' }],
        },
        {
          slug: 'shows', versions: { drafts: true },
          access: { read: ({ req }) => (req.user ? true : { membersOnly: { not_equals: true } }) },
          fields: [
            { name: 'title', type: 'text' },
            { name: 'stages', type: 'relationship', relationTo: 'stages', hasMany: true },
            { name: 'membersOnly', type: 'checkbox', defaultValue: false },
            { name: 'filler', type: 'checkbox', defaultValue: false },
            // Not usable as a parent: its own read rule, and a polymorphic relationship.
            { name: 'plannedStages', type: 'relationship', relationTo: 'stages', hasMany: true, access: { read: ({ req }) => Boolean(req.user) } },
            { name: 'places', type: 'relationship', relationTo: ['stages', 'users'], hasMany: true },
            { name: 'poster', type: 'upload', relationTo: 'media' },
          ],
        },
        { slug: 'rooms', access: { read: () => true }, fields: [{ name: 'id', type: 'text' }, { name: 'name', type: 'text' }] },
        {
          slug: 'acts', access: { read: () => true },
          fields: [
            { name: 'id', type: 'text' },
            { name: 'title', type: 'text' },
            { name: 'rooms', type: 'relationship', relationTo: 'rooms', hasMany: true },
          ],
        },
      ],
      plugins: [createCollectionDataPlugin({ sources })],
    }),
  } as never)
  editor = (await payload.create({ overrideAccess: true, collection: 'users', data: { email: 'editor@example.com', password: 'editor-password' } })) as unknown as RequestUser
  editor.collection = 'users'

  const stage = async (name: string, state: 'published' | 'draft' | 'trashed' = 'published') => {
    const created = await payload.create({ overrideAccess: true, collection: 'stages', draft: state === 'draft', data: { name, _status: state === 'draft' ? 'draft' : 'published' } })
    if (state === 'trashed') await payload.update({ overrideAccess: true, collection: 'stages', id: created.id, data: { deletedAt: new Date().toISOString() } })
    ids[name] = String(created.id)
  }
  await stage('Big Hall')
  await stage('Studio')
  await stage('Empty Room')
  await stage('Private Stage')
  await stage('Secret Stage', 'draft')
  await stage('Old Stage', 'trashed')

  const show = (title: string, stages: string[], extra: Record<string, unknown> = {}) => payload.create({
    overrideAccess: true,
    collection: 'shows', draft: extra._status === 'draft',
    data: { title, stages: stages.map((name) => (payload.db.defaultIDType === 'number' ? Number(ids[name]) : ids[name])), _status: 'published', ...extra } as never,
  })
  await show('Hamlet', ['Big Hall', 'Studio'])
  // The same stage twice: the show is still listed once there.
  await show('Lear', ['Studio', 'Studio'])
  await show('Othello', ['Big Hall', 'Studio'])
  // Only Studio is visible to visitors.
  await show('Tempest', ['Secret Stage', 'Old Stage', 'Private Stage', 'Studio'])
  await show('Draft Show', ['Big Hall', 'Studio'], { _status: 'draft' })
  await show('Members Only', ['Big Hall', 'Studio'], { membersOnly: true })
  // Sorted first and on Big Hall only, so the first read leaves Studio empty.
  for (const n of [1, 2, 3, 4]) await show(`Act ${n}`, ['Big Hall'], { filler: true })

  // "north" + "west-hamlet" and "north-west" + "hamlet" both read "north-west-hamlet".
  await payload.create({ overrideAccess: true, collection: 'rooms' as never, data: { id: 'north', name: 'North' } as never })
  await payload.create({ overrideAccess: true, collection: 'rooms' as never, data: { id: 'north-west', name: 'North West' } as never })
  await payload.create({ overrideAccess: true, collection: 'acts' as never, data: { id: 'west-hamlet', title: 'West Hamlet', rooms: ['north'] } as never })
  await payload.create({ overrideAccess: true, collection: 'acts' as never, data: { id: 'hamlet', title: 'Hamlet', rooms: ['north-west'] } as never })
}, 60_000)

afterAll(async () => { await payload?.destroy() })

const page = (limit: number, preset = 'repertoire', [parent, child] = ['stages', 'shows']) => ({
  root: { props: {} },
  zones: {},
  content: [{
    type: 'CollectionList',
    props: {
      id: parent, source: parent, preset: 'all', limit: 10, order: 'default',
      content: [
        { type: 'Heading', props: { id: 'parent-name', text: `{${sources[parent as 'stages'].token}.name}`, level: 'h2' } },
        { type: 'CollectionList', props: {
          id: child, source: child, preset, limit, order: 'default',
          content: [{ type: 'Heading', props: { id: 'child-title', text: `{${sources[child as 'shows'].token}.title}`, level: 'h3' } }],
        } },
      ],
    },
  }],
}) as unknown as Data

/** Stage name → the show titles listed under it, plus every block id on the page. */
const read = (data: Data) => {
  const byStage: Record<string, string[]> = {}
  const allIds: string[] = []
  const collectIds = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(collectIds)
    if (!value || typeof value !== 'object') return
    const block = value as { type?: string; props?: Record<string, unknown> }
    if (typeof block.type === 'string' && block.props) allIds.push(String(block.props.id))
    Object.values(block.props ?? value).forEach(collectIds)
  }
  collectIds(data.content)
  const stages = (data.content[0].props as { rows: { content: { type: string; props: Record<string, any> }[] }[] }).rows
  for (const { content } of stages) {
    const name = content.find((block) => block.type === 'Heading')!.props.text
    const list = content.find((block) => block.type === 'CollectionList')!
    byStage[name] = (list.props.rows as { content: { props: { text: string } }[] }[]).map(({ content: [heading] }) => heading.props.text)
  }
  return { byStage, allIds }
}

it('accepts a hasMany relationship to the parent, but not one with its own read rule or several targets', () => {
  expect(presetAndOrderProblems(payload, 'shows', sources.shows)).toEqual([])
  const restricted = { ...sources.shows, parent: { source: 'stages', field: 'plannedStages' } }
  expect(presetAndOrderProblems(payload, 'shows', restricted).join(' ')).toMatch(/read rule/)
  const polymorphic = { ...sources.shows, parent: { source: 'stages', field: 'places' } }
  expect(presetAndOrderProblems(payload, 'shows', polymorphic).join(' ')).toMatch(/must be a relationship to "stages"/)
})

it('lists a show once under every stage a visitor may see, with unique block ids', async () => {
  const { byStage, allIds } = read(await resolveCollectionData(page(4), { payload, config: renderConfig }))
  // No drafts, no members-only show, and no draft, trashed or private stage.
  expect(byStage).toEqual({
    'Big Hall': ['Hamlet', 'Othello'],
    'Empty Room': [],
    Studio: ['Hamlet', 'Lear', 'Othello', 'Tempest'],
  })
  expect(new Set(allIds).size).toBe(allIds.length)
})

it('shows drafts and restricted records under each of their stages in a draft preview', async () => {
  const { byStage } = read(await resolveCollectionData(page(4), { payload, config: renderConfig, preview: { user: editor, draft: true } }))
  expect(byStage['Big Hall']).toEqual(['Draft Show', 'Hamlet', 'Members Only', 'Othello'])
  expect(byStage['Private Stage']).toEqual(['Tempest'])
  expect(byStage['Secret Stage']).toEqual(['Tempest'])
  expect(byStage).not.toHaveProperty('Old Stage')
})

it('applies the child limit to each stage on its own', async () => {
  const { byStage } = read(await resolveCollectionData(page(1), { payload, config: renderConfig }))
  expect(byStage).toEqual({ 'Big Hall': ['Hamlet'], 'Empty Room': [], Studio: ['Hamlet'] })
})

it('lists the shows of each stage inline as well', async () => {
  const data = page(4)
  const shows = (data.content[0].props as { content: { type: string; props: Record<string, unknown> }[] }).content[1]
  Object.assign(shows.props, { layout: 'inline', itemText: '{show.title}', content: [] })
  const resolved = await resolveCollectionData(data, { payload, config: renderConfig })
  const stages = (resolved.content[0].props as { rows: { content: { type: string; props: Record<string, any> }[] }[] }).rows
  const inline = Object.fromEntries(stages.map(({ content }) => [
    content[0].props.text,
    (content[1].props.rows as { text: string }[]).map(({ text }) => text),
  ]))
  expect(inline).toEqual({
    'Big Hall': ['Hamlet', 'Othello'],
    'Empty Room': [],
    Studio: ['Hamlet', 'Lear', 'Othello', 'Tempest'],
  })
})

it('refills stages that the first read left short', async () => {
  // The first read holds the four Big Hall fillers; Studio's show comes from the second read.
  const { byStage } = read(await resolveCollectionData(page(1, 'all'), { payload, config: renderConfig }))
  expect(byStage).toEqual({ 'Big Hall': ['Act 1'], 'Empty Room': [], Studio: ['Hamlet'] })
})

const stageName = (id?: string) => Object.keys(ids).find((name) => ids[name] === id)
/** Stage name → the show titles that loadRows filed under it, in their order. */
const byStageName = (rows: CollectionRow[]) => {
  const grouped: Record<string, string[]> = {}
  for (const { values, parentId } of rows) (grouped[stageName(parentId)!] ??= []).push(values['show.title'])
  return grouped
}

it('returns no more rows than the read capacity, even when records repeat under several stages', async () => {
  const selection = { payload, sources, user: null, source: 'shows', preset: 'repertoire', limit: 4 }
  // Two records read (Hamlet, Lear) would give three rows: Hamlet under both stages, Lear under Studio.
  const rows = await loadRows(selection, 2, { source: 'stages', ids: [ids['Big Hall'], ids.Studio] })
  expect(byStageName(rows)).toEqual({ 'Big Hall': ['Hamlet'], Studio: ['Hamlet'] })
})

it('gives each copy of a record its own block ids, even when text ids contain hyphens', async () => {
  const { byStage, allIds } = read(await resolveCollectionData(page(4, 'all', ['rooms', 'acts']), { payload, config: renderConfig }))
  expect(byStage).toEqual({ North: ['West Hamlet'], 'North West': ['Hamlet'] })
  expect(new Set(allIds).size).toBe(allIds.length)
})

it('groups shows the same way when an upload field makes the read populate relationships', async () => {
  const withPoster = { ...sources, shows: { ...sources.shows, fields: { title: true as const, poster: true as const } } }
  const find = vi.spyOn(payload, 'find')
  try {
    const selection = { payload, sources: withPoster, user: null, source: 'shows', preset: 'repertoire', limit: 4 }
    const rows = await loadRows(selection, 10, { source: 'stages', ids: [ids['Big Hall'], ids.Studio] })
    // The stages come back as records (depth 1), not as plain ids.
    const read = await find.mock.results[0].value as { docs: { stages: unknown[] }[] }
    expect(find.mock.calls[0][0]).toMatchObject({ depth: 1 })
    expect(read.docs[0].stages.every((stage) => typeof stage === 'object')).toBe(true)
    expect(rows.map(({ values, parentId }) => [values['show.title'], stageName(parentId)])).toEqual([
      ['Hamlet', 'Big Hall'], ['Hamlet', 'Studio'],
      ['Lear', 'Studio'],
      ['Othello', 'Big Hall'], ['Othello', 'Studio'],
      ['Tempest', 'Studio'],
    ])
  } finally {
    find.mockRestore()
  }
})

it('returns rows for the selected stage only through the editor endpoint', async () => {
  const endpoint = (payload.config.endpoints as Endpoint[]).find((item) => item.path === '/puck-collection-data/rows')!
  // One stage (Big Hall, first by name), then its shows: Hamlet and Othello also play in Studio.
  const queries = [
    { source: 'stages', preset: 'all', order: 'default', limit: 1 },
    { source: 'shows', preset: 'repertoire', order: 'default', limit: 4, parent: 0 },
  ]
  const response = await endpoint.handler({ payload, user: editor, json: async () => ({ as: 'visitor', queries }) } as unknown as PayloadRequest)
  expect(response.status).toBe(200)
  const { rows } = await response.json() as { rows: CollectionRow[][] }
  expect(rows[0].map(({ id }) => stageName(id))).toEqual(['Big Hall'])
  expect(rows[1].map(({ values, parentId }) => [values['show.title'], stageName(parentId)])).toEqual([
    ['Hamlet', 'Big Hall'],
    ['Othello', 'Big Hall'],
  ])
})
