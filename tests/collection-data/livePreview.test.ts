// @vitest-environment happy-dom
import type { Data } from '@puckeditor/core'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editorConfig } from '../../src/config/config.editor.js'
import { baseConfig } from '../../src/config/index.js'
import { applyIntegrations, type PuckIntegration } from '../../src/config/merge.js'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { configureEditor, EditorLocale, type EditorSetup } from '../../src/editor/integration.js'
import { PreviewModal } from '../../src/editor/components/PreviewModal.js'

const integration = collectionDataPuckEditor() as PuckIntegration & EditorSetup
const config = integration[configureEditor]!(applyIntegrations(baseConfig, [integration, {
  name: 'shows',
  components: { Caption: {
    collectionBindings: { caption: 'text' },
    render: ({ caption }) => createElement('h3', null, caption),
  } },
}]))
const data = {
  root: { props: {} },
  content: ['first', 'second'].map((id) => ({
    type: 'CollectionList',
    props: { id, source: 'shows', limit: 2, content: [
      { type: 'Caption', props: { id: 'caption-' + id, caption: 'Unsaved · {show.title}' } },
    ] },
  })),
} as Data
let root: Root
const render = (isOpen = true) => act(async () => {
  root.render(createElement(EditorLocale.Provider, { value: 'fr' },
    createElement(PreviewModal, { isOpen, data, config, onClose: vi.fn() })))
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('previews later integrations, sends only unique queries and never changes the unsaved template', async () => {
  const records = ['Data: A Musical', 'Lear'].map((title, index) => ({ id: String(index), values: { 'show.title': title } }))
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ rows: [records] }))
  vi.stubGlobal('fetch', fetch)
  const original = structuredClone(data)
  await render()
  expect(fetch).toHaveBeenCalledOnce()
  const [url, init] = fetch.mock.calls[0]
  expect(url).toBe('/api/puck-collection-data/rows')
  expect(init.method).toBe('POST')
  expect(JSON.parse(String(init.body))).toEqual({
    queries: [{ source: 'shows', preset: 'all', order: 'default', limit: 2 }],
    as: 'visitor', contentLocale: 'fr',
  })
  expect([...document.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
    'Unsaved · Data: A Musical', 'Unsaved · Lear', 'Unsaved · Data: A Musical', 'Unsaved · Lear',
  ])
  expect(data).toEqual(original)
})

it('aborts the active request on close and shows failed requests separately from empty lists', async () => {
  const fetch = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', fetch)
  await render()
  expect(document.querySelector('[role="status"]')?.textContent).toContain('Loading')
  await render(false)
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true)
  fetch.mockResolvedValueOnce(new Response('', { status: 403 }))
  await render()
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('Could not load')
})

it('preserves component and media field identities across config rebuilds', () => {
  const build = () => integration[configureEditor]!(applyIntegrations(editorConfig, [integration]))
  const a = build()
  const b = build()
  expect(a.components.Heading.render).toBe(b.components.Heading.render)
  const imageField = (config: typeof a) => config.components.Image.fields?.image
  const first = imageField(a)
  const second = imageField(b)
  expect(first?.type).toBe('custom')
  expect(first && 'render' in first && first.render).toBe(second && 'render' in second && second.render)
})
