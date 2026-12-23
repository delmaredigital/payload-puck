/**
 * Record fields in rich text: the inline and whole-field nodes, filled on the
 * route and in Preview, and Payload richText fields turned into values with
 * the site's own converter, against a real Payload.
 */

import type { Data } from '@puckeditor/core'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { buildConfig, getPayload, type Payload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { planCollectionData } from '../../src/collection-data/expand.js'
import { createCollectionDataPlugin, defineCollectionSources, resolveCollectionData } from '../../src/collection-data/index.js'
import type { RequestUser } from '../../src/collection-data/sources.js'
import { describeCollectionSources, loadRows, sourceFields } from '../../src/collection-data/query.js'
import { fillBudget, fillRichText, htmlToText, MAX_FILLED } from '../../src/collection-data/richText.js'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { PageRenderer } from '../../src/render/index.js'

const config = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })

const inline = (field: string) => `<span data-collection-field="${field}">{${field}}</span>`
const block = (field: string) => `<div data-collection-html="${field}">{${field}}</div>`
const hostile = '<p onclick="steal()">Long <em>story</em><img src="x" onerror="alert(1)"><a href="javascript:alert(1)">link</a></p><script>alert(2)</script>'
const values = {
  'show.title': '<b>Hamlet</b> & "Co"',
  'show.body': 'Long story',
  'html:show.body': hostile,
}

describe('filling rich text', () => {
  it('writes a field as escaped text and a whole field as sanitized markup', () => {
    const html = fillRichText(`<p>By ${inline('show.title')}</p>${block('show.body')}`, values)
    expect(html).toContain('<p>By &lt;b&gt;Hamlet&lt;/b&gt; &amp; "Co"</p>')
    expect(html).toContain('<em>story</em>')
    expect(html).not.toMatch(/onclick|onerror|javascript:|<script|alert\(2\)/)
    expect(html).not.toContain('data-collection')
  })

  it('never lets an inline node or a crafted name read a field\'s markup', () => {
    for (const name of ['html:show.body', 'show', '', 'show.body"', 'constructor.x']) {
      expect(fillRichText(`<p>${inline(name).replace(`"${name}"`, JSON.stringify(name))}</p>`, values)).toBe('<p></p>')
    }
    expect(fillRichText(block('html:show.body'), values)).toBe('')
    // Only the elements the editor writes are filled.
    expect(fillRichText('<a data-collection-field="show.title">x</a>', values)).toBe('<a data-collection-field="show.title">x</a>')
    // Text that merely looks like a placeholder is left as written.
    expect(fillRichText('<p>{show.title}</p>', values)).toBe('<p>{show.title}</p>')
  })

  it('sanitizes the rest of the stored markup', () => {
    expect(fillRichText(`<p onmouseover="x()">${inline('show.body')}</p><iframe src="//evil"></iframe>`, values)).toBe('<p>Long story</p>')
  })

  it('stops filling once a row has filled its share, across blocks', () => {
    const big = { 'show.title': 'x'.repeat(MAX_FILLED / 4), 'html:show.body': '<p>' + 'y'.repeat(MAX_FILLED / 4) + '</p>' }
    const template = inline('show.title') + inline('show.title') + block('show.body') + block('show.body')
    const spend = fillBudget()
    expect(fillRichText(template + inline('show.title'), big, spend).length).toBeLessThanOrEqual(MAX_FILLED)
    expect(fillRichText(template, big, spend)).toBe('')
    // Rendering the same record again gets a fresh budget.
    expect(fillRichText(inline('show.title'), big)).toBe(big['show.title'])
  })

  it('sanitizes a whole field once per row, and not at all once the row is full', async () => {
    const html = await import('../../src/sanitize/html.js')
    const sanitize = vi.spyOn(html, 'sanitizeRichTextHtml')
    try {
      const row = { 'html:show.body': '<p>Body</p>' }
      const budget = fillBudget()
      fillRichText(block('show.body') + block('show.body'), row, budget)
      fillRichText(block('show.body'), row, budget)
      const calls = () => sanitize.mock.calls.filter(([input]) => input === '<p>Body</p>').length
      expect(calls()).toBe(1)
      const full = { 'show.title': 'x'.repeat(MAX_FILLED), 'html:show.body': '<p>Late</p>' }
      fillRichText(inline('show.title') + block('show.body'), full)
      expect(sanitize.mock.calls.some(([input]) => input === '<p>Late</p>')).toBe(false)
    } finally {
      sanitize.mockRestore()
    }
  })

  it('reads rich text as plain text with entities decoded', () => {
    expect(htmlToText('<h2>Act&nbsp;I</h2><p>Fish &amp; chips<br>today</p><ul><li>One</li><li>Two</li></ul>')).toBe('Act I Fish & chips today One Two')
    expect(htmlToText(hostile)).toBe('Long storylink')
  })
})

describe('Rich Text blocks', () => {
  const richText = (id: string, content: string) => ({ type: 'RichText', props: { id, content } })
  const page = (outside: string, template: string) => ({
    root: { props: {} },
    content: [
      richText('intro', outside),
      { type: 'CollectionList', props: { id: 'list', source: 'shows', content: [
        richText('about', template),
        { type: 'Image', props: { id: 'img', image: { collectionField: 'html:show.body' } } },
      ] } },
    ],
  }) as unknown as Data

  it('fills each copy from its own record and leaves blocks outside a list alone', () => {
    const data = page(`<p>${inline('show.title')}</p>`, `<p>${inline('show.title')}</p>${block('show.body')}`)
    const plan = planCollectionData(data, config)
    const expanded = plan.expand([[{ id: '1', values }, { id: '2', values: { 'show.title': 'Lear' } }]])
    const list = expanded.content[1].props as { rows: { content: { props: Record<string, unknown> }[] }[] }
    expect(list.rows.map((row) => row.content[0].props.content)).toEqual([
      `<p>&lt;b&gt;Hamlet&lt;/b&gt; &amp; "Co"</p>${fillRichText(block('show.body'), values)}`,
      '<p>Lear</p>',
    ])
    // A crafted media selector cannot read a field's markup.
    expect(list.rows[0].content[1].props.image).toEqual({ collectionField: '' })
    expect(expanded.content[0].props.content).toBe(`<p>${inline('show.title')}</p>`)
  })

  it('renders a block outside a list, or without the integration, with its placeholder', () => {
    const data = page(`<p>Now: ${inline('show.title')}</p>`, '')
    for (const renderConfig of [config, baseConfig]) {
      const html = renderToStaticMarkup(createElement(PageRenderer, { data, config: renderConfig }))
      expect(html).toContain('Now: <span data-collection-field="show.title">{show.title}</span>')
    }
  })
})

// A minimal rich text adapter: Payload needs one for a richText field. The
// list never reads the stored value itself; the site's converter does.
const editor = { CellComponent: '', FieldComponent: '', validate: () => true } as never

const toHtml = vi.fn(({ value }: { value: unknown }) => String((value as { html: string }).html))
const sources = defineCollectionSources({
  posts: {
    token: 'post',
    fields: { title: true, body: { html: toHtml }, secret: { html: toHtml } },
  },
})

const linkedSources = defineCollectionSources({
  posts: {
    token: 'post',
    fields: { cover: true, body: { html: toHtml } },
    presets: { opening: { where: { title: { equals: 'Opening night' } } } },
  },
})

let payload: Payload
let user: RequestUser

beforeAll(async () => {
  payload = await getPayload({
    key: 'collection-rich-text',
    config: buildConfig({
      secret: 'collection-rich-text-secret',
      telemetry: false,
      typescript: { autoGenerate: false },
      db: sqliteAdapter({ client: { url: ':memory:' } }),
      collections: [
        { slug: 'users', auth: true, fields: [] },
        {
          slug: 'posts',
          access: { read: () => true },
          fields: [
            { name: 'title', type: 'text' },
            { name: 'body', type: 'richText', editor },
            // Editors only: a visitor's converter must never see it.
            { name: 'secret', type: 'richText', editor, access: { read: ({ req }) => Boolean(req.user) } },
            { name: 'plain', type: 'richText', editor },
            { name: 'cover', type: 'relationship', relationTo: 'users' },
          ],
        },
      ],
      plugins: [createCollectionDataPlugin({ sources })],
    }),
  } as never)
  user = await payload.create({ overrideAccess: true, collection: 'users', data: { email: 'rich@example.com', password: 'rich-password' } }) as unknown as RequestUser
  user.collection = 'users'
  await payload.create({ overrideAccess: true, collection: 'posts', data: {
    title: 'Opening night',
    body: { html: hostile },
    secret: { html: '<p>Cast list</p>' },
  } as never })
}, 60_000)

afterAll(async () => {
  await payload?.destroy()
})

describe('Payload richText fields', () => {
  it('needs a converter', () => {
    expect(() => sourceFields(payload, 'posts', { fields: { plain: true } })).toThrow(/richText field, which needs an `html` converter/)
    expect(() => sourceFields(payload, 'posts', { fields: { plain: {} } })).toThrow(/html/)
  })

  it('converts only what the reader may read, and sanitizes the result', async () => {
    toHtml.mockClear()
    const [visitor] = await loadRows({ payload, sources, source: 'posts', user: null })
    expect(toHtml).toHaveBeenCalledOnce()
    expect(toHtml.mock.calls[0][0]).toMatchObject({ user: null, draft: false, payload })
    expect(visitor.values['post.secret']).toBe('')
    expect(visitor.values['html:post.secret']).toBe('')
    expect(visitor.values['post.body']).toBe('Long storylink')
    expect(visitor.values['html:post.body']).not.toMatch(/onclick|onerror|javascript:|<script/)
    expect(visitor.values['html:post.body']).toContain('<em>story</em>')

    const [editorRow] = await loadRows({ payload, sources, source: 'posts', user })
    expect(editorRow.values['html:post.secret']).toBe('<p>Cast list</p>')
  })

  it('reads rich text again unpopulated, with the reader\'s access', async () => {
    const find = vi.spyOn(payload, 'find')
    try {
      await loadRows({ payload, sources, source: 'posts', user: null })
      // No upload or relationship field: one read, at depth 0.
      expect(find).toHaveBeenCalledOnce()
      expect(find.mock.calls[0][0]).toMatchObject({ depth: 0, overrideAccess: false, select: { title: true, body: true } })
      find.mockClear()
      await loadRows({ payload, sources: linkedSources, source: 'posts', preset: 'opening', user: null })
      const [main, rich] = find.mock.calls.map(([options]) => options as Record<string, unknown>)
      expect(main).toMatchObject({ depth: 1 })
      expect(main.select).not.toHaveProperty('body')
      // The same conditions again, so a record unpublished in between is not converted.
      expect(rich).toMatchObject({ depth: 0, overrideAccess: false, user: null, draft: false, select: { body: true } })
      expect(JSON.stringify(rich.where)).toContain('"title":{"equals":"Opening night"}')
    } finally {
      find.mockRestore()
    }
  })

  it('leaves a field empty when the converter fails, and logs it', async () => {
    const logger = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
    toHtml.mockImplementationOnce(() => { throw new Error('bad document') })
    try {
      const [row] = await loadRows({ payload, sources, source: 'posts', user: null })
      expect(row.values['post.body']).toBe('')
      expect(row.values['post.title']).toBe('Opening night')
      expect(logger).toHaveBeenCalledOnce()
    } finally {
      logger.mockRestore()
    }
  })

  it('offers the whole field only as rich text', () => {
    const [placeholders] = Object.values(describeCollectionSources(payload, sources)).map((source) => source.placeholders)
    expect(placeholders).toContainEqual({ key: 'post.body', label: 'Body' })
    expect(placeholders).toContainEqual({ key: 'html:post.body', label: 'Body', variant: 'html' })
  })

  it('renders the whole field and inline values on the public page', async () => {
    const data = {
      root: { props: {} },
      content: [{ type: 'CollectionList', props: { id: 'list', source: 'posts', limit: 1, content: [
        { type: 'RichText', props: { id: 'post', content: `<h2>${inline('post.title')}</h2>${block('post.body')}` } },
      ] } }],
    } as unknown as Data
    const resolved = await resolveCollectionData(data, { payload, config })
    const html = renderToStaticMarkup(createElement(PageRenderer, { data: resolved, config }))
    expect(html).toContain('<h2>Opening night</h2>')
    expect(html).toContain('<em>story</em>')
    expect(html).not.toMatch(/onclick|onerror|javascript:|<script|data-collection/)
  })
})
