/**
 * The whole flow on the server: a page with a Collection List of shows inside a Flex,
 * resolved and rendered by PageRenderer to HTML, as the page route does it.
 */

import type { Data } from '@puckeditor/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { extendConfig, baseConfig } from '../../src/config/index.js'
import { editorConfig } from '../../src/config/config.editor.js'
import { applyIntegrations, type PuckIntegration } from '../../src/config/merge.js'
import { configureEditor, previewLoaders, type EditorSetup, type PreviewConfig } from '../../src/editor/integration.js'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { resolveCollectionData } from '../../src/collection-data/index.js'
import { PageRenderer } from '../../src/render/index.js'
import { createFixture, editorRequest, NOW, pageWithList, type Fixture } from './fixture.js'

let fixture: Fixture

beforeAll(async () => {
  fixture = await createFixture()
}, 60_000)

afterAll(async () => {
  await fixture?.payload.destroy()
})

const renderConfig = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })

const render = async (list: Record<string, unknown> = {}) => {
  const data = await resolveCollectionData(pageWithList(list) as unknown as Data, { payload: fixture.payload, config: renderConfig, now: NOW })
  return renderToStaticMarkup(createElement(PageRenderer, { data, config: renderConfig }))
}

describe('a Collection List on the page', () => {
  it('puts each show, with title, link and image, in the initial HTML', async () => {
    const html = await render()
    for (const title of ['Hamlet', 'Published Title', 'Macbeth']) expect(html).toContain(`>${title}</h3>`)
    expect(html).toContain('href="/shows/hamlet"')
    expect(html).toMatch(/<img(?=[^>]*src="[^"]*stage\.png")(?=[^>]*alt="Stage photo")/)
    expect(html).toContain('loading="lazy"')
    expect(html).not.toContain('rel="preload"')
    expect(html).not.toContain('No image selected')
    expect(html).not.toContain('Unpublished Draft')
    expect(html).not.toContain('Draft Title')
    expect(html).not.toContain('{show.')
  })

  it('renders inline titles, optional links and punctuation without rendering the inactive card template', async () => {
    const html = await render({ layout: 'inline', itemText: '{show.title}', itemLink: '{show.url}',
      separator: ' · ', prefix: 'Featuring ', suffix: '.' })
    expect(html).toContain('Featuring <a href="/shows/hamlet">Hamlet</a> · <a')
    expect(html).toContain('</a>.</span>')
    expect(html).not.toMatch(/<img|<h3|Details/)
    const empty = await render({ layout: 'inline', itemText: '{show.internal}', prefix: 'Shows ', emptyText: 'No shows' })
    expect(empty).toContain('<span>No shows</span>')
    expect(empty).not.toContain('Shows ')
  })

  it('joins inline records in the plugin locale and styles them like a Text block', async () => {
    const html = await render({ layout: 'inline', itemText: '{show.title}', order: 'asc:title', join: 'and',
      textSize: 'sm', textColor: { hex: '#6b7280' }, prefix: 'With ', suffix: '.' })
    expect(html).toContain('<span class="text-sm" style="color:#6b7280">With <span>Hamlet</span>, <span>Lear</span>, and <span>Macbeth</span>.</span>')
    // A stored value that is not a known size never reaches the class attribute.
    const odd = await render({ layout: 'inline', itemText: '{show.title}', textSize: 'x" onload="y' })
    expect(odd).not.toContain('onload')
    const empty = await render({ layout: 'inline', itemText: '{show.internal}', emptyText: 'None', textSize: 'xs' })
    expect(empty).toContain('<span class="text-xs">None</span>')
  })

  it('colors linked titles too, and ignores a malformed stored color instead of failing', async () => {
    const linked = await render({ layout: 'inline', itemText: '{show.title}', itemLink: '{show.url}', textColor: { hex: '#3b82f6' } })
    expect(linked).toContain('<a href="/shows/hamlet" style="color:inherit">Hamlet</a>')
    const plain = await render({ layout: 'inline', itemText: '{show.title}', itemLink: '{show.url}' })
    expect(plain).toContain('<a href="/shows/hamlet">Hamlet</a>')
    const broken = await render({ layout: 'inline', itemText: '{show.title}', textColor: { hex: 123456 } })
    expect(broken).toContain('<span>Hamlet</span>')
    expect(broken).not.toContain('style="color')
  })

  it('leaves standalone heroes eager while deferring Card and both Image aspect ratios in a list', async () => {
    const hero = { type: 'Image', props: { id: 'hero', image: { url: '/hero.png' }, aspectRatio: 'auto' } }
    const content = [hero, { type: 'CollectionList', props: {
      id: 'list', source: 'shows', order: 'asc:title', limit: 1,
      content: [
        { type: 'Card', props: { id: 'c', heading: '{show.title}', image: { url: '{show.image}' } } },
        ...['auto', '16/9'].map((aspectRatio) => ({ type: 'Image', props: { id: aspectRatio, aspectRatio, image: { collectionField: 'show.image' } } })),
      ],
    } }]
    const data = await resolveCollectionData({ root: {}, content } as Data, { payload: fixture.payload, config: renderConfig })
    const html = renderToStaticMarkup(createElement(PageRenderer, { data, config: renderConfig }))
    const images = html.match(/<img[^>]*>/g)!
    expect(images).toHaveLength(4)
    expect(images[0]).not.toContain('loading=')
    for (const image of images.slice(1)) expect(image).toContain('loading="lazy"')
  })

  it('fills a Card image chosen from the record, as in an Image block', async () => {
    const html = async (image: object) => {
      const card = { type: 'Card', props: { id: 'c', heading: '{show.title}', image } }
      const list = { type: 'CollectionList', props: { id: 'list', source: 'shows', order: 'asc:title', limit: 1, content: [card] } }
      const data = await resolveCollectionData({ root: {}, content: [list] } as Data, { payload: fixture.payload, config: renderConfig })
      return renderToStaticMarkup(createElement(PageRenderer, { data, config: renderConfig }))
    }
    const chosen = await html({ collectionField: 'show.image' })
    expect(chosen).toMatch(/<img(?=[^>]*src="[^"]*stage\.png")(?=[^>]*alt="Stage photo")(?=[^>]*loading="lazy")/)
    // Cards saved with placeholders in the old fields
    expect(await html({ id: '', url: '{show.image}', alt: '{show.image.alt}' })).toBe(chosen)
    const without = await html({ collectionField: 'show.internal' })
    expect(without).toContain('Hamlet')
    expect(without).not.toMatch(/<img|No image/)
  })

  it('shows the empty text when nothing matches', async () => {
    const html = await render({ source: 'members', preset: 'all', emptyText: 'No members yet' })
    expect(html).toContain('No members yet')
  })
})

it('returns the same data from the route and the actual Preview batch handler for a localized page', async () => {
  const { payload, editor } = fixture
  const data = pageWithList({ preset: 'all', order: 'asc:title' }) as unknown as Data
  const original = structuredClone(data)
  const published = await resolveCollectionData(data, { payload, config: renderConfig, contentLocale: 'fr' })
  const integration = collectionDataPuckEditor() as PuckIntegration & EditorSetup
  const config: PreviewConfig = integration[configureEditor]!(applyIntegrations(editorConfig, [integration]))
  vi.stubGlobal('fetch', editorRequest({ payload, editor }))
  try {
    const preview = await config[previewLoaders]![0].load!(data, config, 'fr', new AbortController().signal)
    expect(JSON.stringify(preview)).toContain('Théâtre')
    expect(JSON.stringify(preview)).not.toContain('Editor note')
    expect(preview).toEqual(published)
    expect(data).toEqual(original)
  } finally {
    vi.unstubAllGlobals()
  }
})
