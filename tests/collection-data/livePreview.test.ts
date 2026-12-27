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
import { frameLoaded, previewPage } from '../helpers/previewFrame.js'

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
const render = async (isOpen = true) => {
  await act(async () => {
    root.render(createElement(EditorLocale.Provider, { value: 'fr' },
      createElement(PreviewModal, { isOpen, data, config, onClose: vi.fn() })))
  })
  await frameLoaded()
}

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
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
    url.endsWith('/fields') ? Response.json({ sources: {} }) : fetch(url, init))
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
  expect([...previewPage().querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
    'Unsaved · Data: A Musical', 'Unsaved · Lear', 'Unsaved · Data: A Musical', 'Unsaved · Lear',
  ])
  expect(data).toEqual(original)
})

it('aborts the active request on close and shows failed requests separately from empty lists', async () => {
  const fetch = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
    url.endsWith('/fields') ? Response.json({ sources: {} }) : fetch(url, init))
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

it('preserves the same sanitized rich text in visitor Preview as the public page', async () => {
  const content = '<p><span data-collection-field="show.title">{show.title}</span></p><div data-collection-html="show.body">{show.body}</div>'
  const data = { root: {}, content: [{ type: 'CollectionList', props: { id: 'shows', source: 'shows',
    content: [{ type: 'RichText', props: { id: 'body', content } }] } }] } as Data
  const config = integration[configureEditor]!(applyIntegrations(editorConfig, [integration]))
  const values = { 'show.title': 'Opening <night>', 'html:show.body': '<table><tbody><tr><td>Schedule</td></tr></tbody></table>' }
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('/fields') ? { sources: {} } : { rows: [[{ id: 'one', values }]] }))
  await act(async () => {
    root.render(createElement(PreviewModal, { isOpen: true, data, config, onClose: vi.fn() }))
  })
  await vi.waitFor(() => expect(previewPage().body.textContent).toContain('Opening <night>'))
  expect(previewPage().querySelector('table td')?.textContent).toBe('Schedule')
})
