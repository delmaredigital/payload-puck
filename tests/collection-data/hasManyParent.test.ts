/**
 * A child list linked to its parent through a hasMany relationship: a show playing on several
 * stages is listed once under each stage a visitor may see, with the usual read rules, drafts and
 * per-parent limits.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Data } from '@puckeditor/core'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, type Payload, type TypedUser } from 'payload'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { extendConfig, baseConfig } from '../../src/config/index.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { createCollectionDataPlugin, defineCollectionSources, resolveCollectionData } from '../../src/collection-data/index.js'
import { planCollectionData } from '../../src/collection-data/expand.js'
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
})

let payload: Payload
let editor: TypedUser
const ids: Record<string, string> = {}
const renderConfig = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })

beforeAll(async () => {
  payload = await getPayload({
    key: 'hasmany-parent',
    config: buildConfig({
      secret: 'hasmany', telemetry: false, typescript: { autoGenerate: false },
      db: sqliteAdapter({ client: { url: ':memory:' } }),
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
          ],
        },
      ],
      plugins: [createCollectionDataPlugin({ sources })],
    }),
  } as never)
  editor = (await payload.create({ collection: 'users', data: { email: 'editor@example.com', password: 'editor-password' } })) as unknown as TypedUser
  editor.collection = 'users'

  const stage = async (name: string, state: 'published' | 'draft' | 'trashed' = 'published') => {
    const created = await payload.create({ collection: 'stages', draft: state === 'draft', data: { name, _status: state === 'draft' ? 'draft' : 'published' } })
    if (state === 'trashed') await payload.update({ collection: 'stages', id: created.id, data: { deletedAt: new Date().toISOString() } })
    ids[name] = String(created.id)
  }
  await stage('Big Hall')
  await stage('Studio')
  await stage('Empty Room')
  await stage('Private Stage')
  await stage('Secret Stage', 'draft')
  await stage('Old Stage', 'trashed')

  const show = (title: string, stages: string[], extra: Record<string, unknown> = {}) => payload.create({
    collection: 'shows', draft: extra._status === 'draft',
    data: { title, stages: stages.map((name) => Number(ids[name])), _status: 'published', ...extra } as never,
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
}, 60_000)

afterAll(async () => { await payload?.destroy() })

const page = (limit: number, preset = 'repertoire') => ({
  root: { props: {} },
  zones: {},
  content: [{
    type: 'CollectionList',
    props: {
      id: 'stages', source: 'stages', preset: 'all', limit: 10, order: 'default',
      content: [
        { type: 'Heading', props: { id: 'stage-name', text: '{stage.name}', level: 'h2' } },
        { type: 'CollectionList', props: {
          id: 'shows', source: 'shows', preset, limit, order: 'default',
          content: [{ type: 'Heading', props: { id: 'show-title', text: '{show.title}', level: 'h3' } }],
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

it('returns no more rows than the read capacity, even when records repeat under several stages', async () => {
  const selection = { payload, sources, user: null, source: 'shows', preset: 'repertoire', limit: 4 }
  // Two records read (Hamlet, Lear) would give three rows: Hamlet under both stages, Lear under Studio.
  const rows = await loadRows(selection, 2, { source: 'stages', ids: [ids['Big Hall'], ids.Studio] })
  expect(rows.map(({ id, parentId }) => [id, parentId])).toHaveLength(2)
})

it('keeps block ids apart when text ids contain hyphens', () => {
  // Stage north with show west-hamlet, and stage north-west with show hamlet, once joined the same way.
  const plan = planCollectionData(page(4), renderConfig)
  const resolved = plan.expand([
    [{ id: 'north', values: { 'stage.name': 'North' } }, { id: 'north-west', values: { 'stage.name': 'North West' } }],
    [{ id: 'west-hamlet', parentId: 'north', values: { 'show.title': 'Hamlet' } }, { id: 'hamlet', parentId: 'north-west', values: { 'show.title': 'Hamlet' } }],
  ])
  const { byStage, allIds } = read(resolved)
  expect(byStage).toEqual({ North: ['Hamlet'], 'North West': ['Hamlet'] })
  expect(new Set(allIds).size).toBe(allIds.length)
})
