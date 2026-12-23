/**
 * A real Payload with an in-memory SQLite database, so the access tests below
 * run against Payload's own collection and field read rules, not a mock.
 */

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, type Payload, type Endpoint, type PayloadRequest } from 'payload'
import { defineCollectionSources, createCollectionDataPlugin, type CollectionDataPluginOptions } from '../../src/collection-data/index.js'
import type { RequestUser } from '../../src/collection-data/sources.js'

export const DAY = 24 * 60 * 60 * 1000
export const NOW = new Date('2026-06-01T12:00:00.000Z')

export const sources = defineCollectionSources({
  stages: { fields: { name: true }, sort: 'name' },
  shows: {
    parent: { source: 'stages', field: 'stage' },
    label: 'Shows',
    token: 'show',
    fields: { title: { label: 'Title' }, startsAt: true, doorsOpen: { sortable: false }, image: true, notes: true, venue: true, stage: true },
    link: { field: 'slug', prefix: '/shows/' },
    sort: 'startsAt',
    maxRecords: 3,
    orders: {
      // Several fields; nulls sort last in descending order, so Hamlet (the only venue) comes first.
      venueFirst: { label: 'Venue, then title Z–A', sort: ['-venue', '-title'] },
    },
    presets: {
      // "Upcoming" and "Past" are the site's own presets, like any other.
      upcoming: { label: 'Upcoming', where: ({ now }) => ({ startsAt: { greater_than_equal: now.toISOString() } }), sort: 'startsAt' },
      past: { label: 'Past', where: ({ now }) => ({ startsAt: { less_than: now.toISOString() } }), sort: '-startsAt' },
      mainStage: { label: 'Main Stage', where: { venue: { equals: 'Main <Stage> & Bar' } } },
      // Built from the time the page renders; sorted latest first.
      nextWeek: {
        label: 'Next 7 days',
        where: ({ now }) => ({
          and: [
            { startsAt: { greater_than_equal: now.toISOString() } },
            { startsAt: { less_than: new Date(now.getTime() + 7 * DAY).toISOString() } },
          ],
        }),
        sort: '-startsAt',
      },
      // Filters by a field that is not opted in: allowed, and never shown.
      flagged: { where: { internal: { equals: 'Internal value' } } },
      // Would match the newer draft title only.
      draftTitle: { where: { or: [{ title: { equals: 'Draft Title' } }, { title: { equals: 'Unpublished Draft' } }] } },
    },
  },
  members: { fields: { name: true } },
})

export interface Fixture {
  payload: Payload
  editor: RequestUser
}

let counter = 0

export async function createFixture(options?: CollectionDataPluginOptions): Promise<Fixture> {
  const config = buildConfig({
    secret: 'collection-test-secret',
    telemetry: false,
    localization: { locales: ['en', 'fr'], defaultLocale: 'en' },
    // Payload would otherwise start a `generate:types` process on every boot, which
    // cannot find this in-memory config and never exits.
    typescript: { autoGenerate: false },
    db: sqliteAdapter({ client: { url: ':memory:' } }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      {
        slug: 'media',
        upload: { staticDir: mkdtempSync(join(tmpdir(), 'collection-media-')) },
        access: { read: () => true },
        fields: [{ name: 'alt', type: 'text' }],
      },
      {
        // A related collection with drafts and a trash, readable by anyone.
        slug: 'stages',
        versions: { drafts: true },
        trash: true,
        access: { read: () => true },
        admin: { useAsTitle: 'name' },
        defaultPopulate: { name: true },
        fields: [{ name: 'name', type: 'text' }],
      },
      {
        slug: 'shows',
        versions: { drafts: true },
        // Anyone may read: the public filter on drafts must come from the list.
        access: { read: () => true },
        fields: [
          { name: 'title', type: 'text' },
          { name: 'slug', type: 'text' },
          { name: 'startsAt', type: 'date' },
          { name: 'doorsOpen', type: 'date', admin: { date: { pickerAppearance: 'dayAndTime' } } },
          { name: 'image', type: 'upload', relationTo: 'media' },
          { name: 'venue', type: 'text', localized: true },
          { name: 'stage', type: 'relationship', relationTo: 'stages' },
          // Editors only.
          { name: 'notes', type: 'text', access: { read: ({ req }) => Boolean(req.user) } },
          // Readable, but not opted in.
          { name: 'internal', type: 'text' },
        ],
      },
      {
        slug: 'members',
        access: { read: ({ req }) => Boolean(req.user) },
        fields: [{ name: 'name', type: 'text' }],
      },
    ],
    plugins: [createCollectionDataPlugin({ sources, locale: 'en-US', timeZone: 'UTC', ...options })],
  })
  const payload = await getPayload({ config, key: `collection-${++counter}` } as never)

  const editor = (await payload.create({
    overrideAccess: true,
    collection: 'users',
    data: { email: 'editor@example.com', password: 'editor-password' },
  })) as unknown as RequestUser
  editor.collection = 'users'

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
  )
  const image = await payload.create({
    overrideAccess: true,
    collection: 'media',
    data: { alt: 'Stage photo' },
    file: { data: png, mimetype: 'image/png', name: 'stage.png', size: png.length },
  })

  const stage = async (name: string, state: 'published' | 'draft' | 'trashed') => {
    const created = await payload.create({ overrideAccess: true, collection: 'stages', data: { name, _status: state === 'draft' ? 'draft' : 'published' }, draft: state === 'draft' })
    if (state === 'trashed') await payload.update({ overrideAccess: true, collection: 'stages', id: created.id, data: { deletedAt: new Date().toISOString() } })
    return created.id
  }
  const bigHall = await stage('Big Hall', 'published')
  const secretHall = await stage('Secret Hall', 'draft')
  const oldHall = await stage('Old Hall', 'trashed')

  // Payload 4 publishes one language at a time; Payload 3 always publishes them all.
  const show = (data: Record<string, unknown>, draft = false) =>
    payload.create({ overrideAccess: true, collection: 'shows', data: { ...data, _status: draft ? 'draft' : 'published' }, draft, ...(draft ? {} : { publishAllLocales: true }) })

  const hamlet = await show({ title: 'Hamlet', slug: 'hamlet', startsAt: new Date(NOW.getTime() + 2 * DAY).toISOString(), image: image.id, venue: 'Main <Stage> & Bar', stage: bigHall, notes: 'Editor note', internal: 'Internal value', doorsOpen: '2026-06-03T19:30:00.000Z' })
  await payload.update({ overrideAccess: true, collection: 'shows', id: hamlet.id, locale: 'fr', data: { venue: 'Théâtre', _status: 'published' } })
  await show({ title: 'Macbeth', slug: 'macbeth', startsAt: new Date(NOW.getTime() + 5 * DAY).toISOString(), stage: secretHall })
  await show({ title: 'Othello', slug: 'othello', startsAt: new Date(NOW.getTime() - 3 * DAY).toISOString() })
  await show({ title: 'Lear', slug: 'lear', startsAt: new Date(NOW.getTime() + 9 * DAY).toISOString(), stage: oldHall })
  await show({ title: 'Tempest', slug: 'tempest', startsAt: new Date(NOW.getTime() + 12 * DAY).toISOString() })
  // Never published.
  await show({ title: 'Unpublished Draft', slug: 'draft', startsAt: new Date(NOW.getTime() + 1 * DAY).toISOString() }, true)
  // Published, with a newer draft that must not leak.
  const published = await show({ title: 'Published Title', slug: 'pending', startsAt: new Date(NOW.getTime() + 3 * DAY).toISOString() })
  await payload.update({ overrideAccess: true, collection: 'shows', id: published.id, data: { title: 'Draft Title' }, draft: true })

  await payload.create({ overrideAccess: true, collection: 'members', data: { name: 'Members Only' } })

  return { payload, editor }
}

/** A page whose Flex holds a list over the given settings; the list holds a card Flex. */
export function pageWithList(list: Record<string, unknown>) {
  return {
    root: { props: {} },
    content: [
      {
        type: 'Flex',
        props: {
          id: 'grid',
          content: [
            {
              type: 'CollectionList',
              props: {
                id: 'list',
                source: 'shows',
                preset: 'upcoming',
                limit: 6,
                emptyText: '',
                ...list,
                content: [
                  {
                    type: 'Flex',
                    props: {
                      id: 'card',
                      content: [
                        { type: 'Heading', props: { id: 'title', text: '{show.title}', level: 'h3' } },
                        { type: 'Text', props: { id: 'meta', content: '{show.startsAt} · {show.venue} · {show.notes} · {show.internal}' } },
                        { type: 'Image', props: { id: 'img', image: { collectionField: 'show.image' }, aspectRatio: '16/9' } },
                        { type: 'Button', props: { id: 'more', text: 'Details', link: '{show.url}' } },
                      ],
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    ],
    zones: {},
  }
}

export function editorRequest({ payload, editor }: Fixture) {
  return async (url: string, init: RequestInit) => {
    const endpoint = (payload.config.endpoints as Endpoint[]).find(({ path }) => url === '/api' + path)!
    return endpoint.handler({
      user: editor, payload, json: async () => JSON.parse(String(init.body)),
    } as unknown as PayloadRequest)
  }
}
