// @vitest-environment happy-dom
/** Preview has the page prepared on the server when the site is set up for it. */
import type { ComponentConfig, Data } from '@puckeditor/core'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { baseConfig } from '../../src/config/index.js'
import type { IntegrationPreview, PuckIntegration } from '../../src/config/merge.js'
import { PreviewModal } from '../../src/editor/components/PreviewModal.js'
import { EditorLocale, setupIntegrations } from '../../src/editor/integration.js'
import type { PreviewServer } from '../../src/editor/serverPreview.js'
import { RichTextEditorConfig } from '../../src/components/typography/RichText.editor.js'
import { frameLoaded, previewPage } from '../helpers/previewFrame.js'

const block: ComponentConfig<any> = { render: ({ text }) => createElement('p', null, text) }
const addOn = (name: string, preview?: IntegrationPreview): PuckIntegration => ({ name, components: { [name]: block }, preview })
const append = (data: Data, text: string): Data => JSON.parse(JSON.stringify(data), (key, value) => (key === 'text' ? value + text : value))
const page = (...content: unknown[]) => ({ root: { props: {} }, content }) as unknown as Data
const menu = (text = 'Menu') => ({ type: 'menu', props: { id: text, text } })
const server = (...integrations: PreviewServer['integrations']): PreviewServer => ({ url: '/backend/resolve', integrations, page: { collection: 'pages', id: 7 } })

let root: Root
const requests: { url: string; body: { data: Data; locale?: string; page?: unknown } }[] = []
let answer: (data: Data) => Response | Promise<Response>
const show = async (data: Data, integrations: PuckIntegration[], on?: PreviewServer, config = baseConfig) => {
  const composed = setupIntegrations(config, integrations)
  await act(async () => {
    root.render(createElement(EditorLocale.Provider, { value: 'de' }, createElement(PreviewModal, { isOpen: true, data, config: composed, server: on, onClose: vi.fn() })))
  })
  await frameLoaded()
}
const texts = () => [...previewPage().querySelectorAll('p')].map((p) => p.textContent)
const alert = () => document.querySelector('[role="alert"]')?.textContent

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  requests.length = 0
  answer = (data) => Response.json({ data: append(data, ' server') })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as (typeof requests)[number]['body']
    requests.push({ url, body })
    return answer(body.data)
  })
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('shows what the server returns, and sends the unsaved page, its language and which page it is', async () => {
  const data = page(menu())
  await show(data, [addOn('menu')], server({ name: 'menu', blocks: ['menu'] }))
  expect(texts()).toEqual(['Menu server'])
  expect(requests).toEqual([{ url: '/backend/resolve', body: { data, locale: 'de', page: { collection: 'pages', id: 7 } } }])
})

it('goes to the server once, and then to integrations that only load in the browser', async () => {
  const skipped = vi.fn((data: Data) => append(data, ' twice'))
  await show(page(menu()), [
    addOn('browser', { load: (data) => append(data, ' browser') }), addOn('menu', { load: skipped }), addOn('forms'),
  ], server({ name: 'menu', blocks: ['menu'] }, { name: 'forms' }))
  expect(texts()).toEqual(['Menu server browser'])
  expect(requests).toHaveLength(1)
  expect(skipped).not.toHaveBeenCalled()
})

it('does not ask the server for a page without any of its blocks, also inside others', async () => {
  const on = server({ name: 'menu', blocks: ['menu'] })
  await show(page({ type: 'other', props: { id: 'o', text: 'Other' } }), [addOn('other'), addOn('menu')], on)
  expect(texts()).toEqual(['Other'])
  expect(requests).toEqual([])
  await show(page({ type: 'Section', props: { id: 's', content: [menu()] } }), [addOn('menu')], on)
  expect(requests).toHaveLength(1)
})

it('works as before without the server', async () => {
  await show(page(menu()), [addOn('menu', { load: (data) => append(data, ' browser') })])
  expect(texts()).toEqual(['Menu browser'])
  expect(requests).toEqual([])
})

it('shows the words of the integration that failed, and tries again', async () => {
  const load = (data: Data) => data
  const integrations = [addOn('menu', { load, loading: 'Loading menus', failure: 'No menus' }), addOn('forms', { load, failure: 'No forms' })]
  let release = (_: Response) => {}
  answer = () => new Promise((resolve) => { release = resolve })
  await show(page(menu()), integrations, server({ name: 'menu', blocks: ['menu'] }, { name: 'forms' }))
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Loading menus')
  await act(async () => release(Response.json({ error: 'x', integration: 'forms' }, { status: 500 })))
  await vi.waitFor(() => expect(alert()).toContain('No forms'))
  answer = (data) => Response.json({ data })
  await act(async () => document.querySelector<HTMLElement>('[role="alert"] button, [role="alert"] ~ button')?.click())
  await frameLoaded()
  await vi.waitFor(() => expect(texts()).toEqual(['Menu']))
})

it('takes the words of an integration that has no loader of its own', async () => {
  const words = addOn('menu', { loading: 'Loading menus', failure: 'No menus' })
  let release = (_: Response) => {}
  answer = () => new Promise((resolve) => { release = resolve })
  await show(page(menu()), [words], server({ name: 'menu', blocks: ['menu'] }))
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Loading menus')
  await act(async () => release(Response.json({ integration: 'menu' }, { status: 500 })))
  await vi.waitFor(() => expect(alert()).toContain('No menus'))
})

it("keeps the integration's words when the site lists its block itself, and still does not load in the browser", async () => {
  const load = vi.fn((data: Data) => data)
  const menuAddOn = addOn('menu', { load, failure: 'No menus' })
  const config = { ...baseConfig, components: { ...baseConfig.components, menu: block } }
  answer = () => Response.json({ integration: 'menu' }, { status: 500 })
  await show(page(menu()), [menuAddOn], server({ name: 'menu', blocks: ['menu'] }), config)
  await vi.waitFor(() => expect(alert()).toContain('No menus'))
  await show(page(menu('Own')), [menuAddOn], undefined, config)
  await vi.waitFor(() => expect(texts()).toEqual(['Own']))
  expect(load).not.toHaveBeenCalled()
})

it('shows the page as it is when neither the server nor the browser prepares it', async () => {
  await show(page(menu()), [addOn('menu', { loading: 'Loading menus' })])
  expect(texts()).toEqual(['Menu'])
})

it.each([
  ['an error page', () => new Response('<html>', { status: 502 })],
  ['an answer without a page', () => Response.json({})],
  ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
])('shows the general message after %s', async (_, reply) => {
  answer = reply
  await show(page(menu()), [addOn('menu')], server({ name: 'menu' }))
  await vi.waitFor(() => expect(alert()).toContain('Could not load the preview'))
})

it('asks the server for lists too, not the browser, and still shows Rich Text as on the site', async () => {
  const config = { ...baseConfig, components: { ...baseConfig.components, RichText: RichTextEditorConfig as ComponentConfig } }
  const table = '<table><tbody><tr><td>Cell</td></tr></tbody></table>'
  answer = () => Response.json({ data: page({ type: 'CollectionList', props: { id: 'l', rows: [{ content: [{ type: 'RichText', props: { id: 'r', content: table } }] }] } }) })
  await show(page({ type: 'CollectionList', props: { id: 'l', source: 'docs', content: [{ type: 'RichText', props: { id: 'r', content: '' } }] } }),
    [collectionDataPuckEditor()], server({ name: 'collection-data', blocks: ['CollectionList'] }), config)
  expect(requests.map(({ url }) => url)).toEqual(['/backend/resolve'])
  expect(previewPage().querySelector('td')?.textContent).toBe('Cell')
})
