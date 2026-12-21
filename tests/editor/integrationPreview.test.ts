// @vitest-environment happy-dom
import type { ComponentConfig, Data } from '@puckeditor/core'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { baseConfig } from '../../src/config/index.js'
import { resetIntegrationWarningsForTests, type IntegrationPreview, type PuckIntegration } from '../../src/config/merge.js'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { EditorLocale, previewLoaders, setupIntegrations } from '../../src/editor/integration.js'
import { PreviewModal } from '../../src/editor/components/PreviewModal.js'

const block = (tag: string): ComponentConfig<any> => ({ render: ({ text }) => createElement(tag, null, text) })
const addOn = (name: string, load: IntegrationPreview['load'], extra: Partial<IntegrationPreview> = {}): PuckIntegration =>
  ({ name, components: { [name]: block('p') }, preview: { load, ...extra } })
/** Adds to the text of every block of this type, wherever it is, without changing the input. */
const append = (data: Data, type: string, text: string): Data => JSON.parse(JSON.stringify(data), (_, value) =>
  value?.type === type && value.props ? { ...value, props: { ...value.props, text: value.props.text + text } } : value)
const page = (...content: unknown[]) => ({ root: { props: {} }, content }) as unknown as Data
const setup = (...integrations: PuckIntegration[]) => setupIntegrations(baseConfig, integrations)

let root: Root
const show = (data: Data, config: ReturnType<typeof setup>, isOpen = true, locale = 'de') => act(async () => {
  root.render(createElement(EditorLocale.Provider, { value: locale },
    createElement(PreviewModal, { isOpen, data, config, onClose: vi.fn() })))
})
const texts = () => [...document.querySelectorAll('p')].map((p) => p.textContent)

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  resetIntegrationWarningsForTests()
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('fills blocks from an add-on alongside Collection List, inside its records too', async () => {
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.endsWith('/fields')
    ? { sources: {} }
    : { rows: [[{ id: '1', values: { 'show.title': 'Hamlet' } }, { id: '2', values: { 'show.title': 'Lear' } }]] }))
  const load = vi.fn<IntegrationPreview['load']>(async (data) => append(data, 'Signup', ' open'))
  const config = setup(collectionDataPuckEditor(), addOn('Signup', load))
  const data = page(
    { type: 'CollectionList', props: { id: 'list', source: 'shows', content: [
      { type: 'Heading', props: { id: 'title', text: '{show.title}', level: 'h3' } },
      { type: 'Signup', props: { id: 'inner', text: 'Inner' } },
    ] } },
    { type: 'Signup', props: { id: 'outer', text: 'Outer' } },
  )
  const original = structuredClone(data)
  await show(data, config)
  await vi.waitFor(() => expect(texts()).toEqual(['Inner open', 'Inner open', 'Outer open']))
  expect([...document.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Hamlet', 'Lear'])
  expect(load).toHaveBeenCalledOnce()
  expect(load.mock.calls[0][1]).toMatchObject({ config, locale: 'de' })
  expect(data).toEqual(original)
})

it('runs loaders in install order, each with what the last one returned, sync or async', async () => {
  const both = addOn('A', (data) => append(data, 'A', '1'))
  const config = setup(both, addOn('B', async (data) => append(data, 'A', '2')), { name: 'no-blocks', preview: { load: (data) => append(data, 'A', '3') } })
  await show(page({ type: 'A', props: { id: 'a', text: '' } }), config)
  expect(texts()).toEqual(['123'])
})

it.each([
  ['a rejection', async () => { throw new Error('offline') }],
  ['a synchronous throw', () => { throw new Error('offline') }],
])('shows the message of the integration that failed after %s, and stops there', async (_, load) => {
  const later = vi.fn((data: Data) => data)
  const config = setup(addOn('A', (data) => data, { failure: 'Wrong one' }), addOn('B', load, { failure: 'Forms are offline' }), addOn('C', later))
  await show(page({ type: 'A', props: { id: 'a', text: 'Hidden' } }), config)
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Forms are offline')
  expect(texts()).toEqual([])
  expect(later).not.toHaveBeenCalled()
})

it('aborts on close, starts no later loader and shows default messages', async () => {
  let signal: AbortSignal | undefined
  let finish = (_: Data) => {}
  const later = vi.fn((data: Data) => data)
  const config = setup(addOn('A', (_, context) => {
    signal = context.signal
    return new Promise((resolve) => { finish = resolve })
  }), addOn('B', later))
  const data = page({ type: 'A', props: { id: 'a', text: '' } })
  await show(data, config)
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Loading…')
  await show(data, config, false)
  expect(signal?.aborted).toBe(true)
  await act(async () => finish(data))
  expect(later).not.toHaveBeenCalled()

  await show(data, setup(addOn('A', () => { throw new Error('offline') })))
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Could not load the preview')
  await show(data, setup(addOn('A', () => undefined as unknown as Data)))
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Could not load the preview')
})

it('runs an integration once when it is given twice, and not at all when its blocks were skipped', () => {
  const collections = collectionDataPuckEditor()
  const forms = addOn('A', (data) => data)
  expect(setup(collections, forms, collections, forms)[previewLoaders]).toHaveLength(2)
  // Another copy, and one whose block the host already has.
  expect(setup(forms, addOn('A', (data) => data))[previewLoaders]).toHaveLength(1)
  expect(setup(addOn('Heading', (data) => data))[previewLoaders]).toBeUndefined()

  // A factory called twice wraps the same block in two integrations.
  const Signup = block('p')
  const signup = (): PuckIntegration => ({ name: 'signup', components: { Signup }, preview: { load: (data) => data } })
  expect(setup(signup(), signup())[previewLoaders]).toHaveLength(1)
  const host = { ...baseConfig, components: { ...baseConfig.components, Signup } }
  expect(setupIntegrations(host, [signup()])[previewLoaders]).toBeUndefined()
})

it('shows the message of the loader that is running', async () => {
  let finish = () => {}
  const wait = (data: Data) => new Promise<Data>((resolve) => { finish = () => resolve(data) })
  const status = () => document.querySelector('[role="status"]')?.textContent
  await show(page({ type: 'A', props: { id: 'a', text: 'Ready' } }),
    setup(addOn('A', wait, { loading: 'Loading forms' }), addOn('B', wait, { loading: 'Loading maps' }), addOn('C', wait)))
  expect(status()).toBe('Loading forms')
  await act(async () => finish())
  expect(status()).toBe('Loading maps')
  await act(async () => finish())
  expect(status()).toBe('Loading…')
  await act(async () => finish())
  expect(texts()).toEqual(['Ready'])
})

it('never shows an earlier result while the same language loads again', async () => {
  const finish: Array<() => void> = []
  const data = page({ type: 'A', props: { id: 'a', text: '' } })
  const config = setup(addOn('A', (input, { locale }) =>
    new Promise((resolve) => { const n = finish.length; finish.push(() => resolve(append(input, 'A', `${locale} ${n}`))) })))
  await show(data, config)
  await act(async () => finish[0]())
  expect(texts()).toEqual(['de 0'])
  await show(data, config, true, 'fr')
  await show(data, config)
  expect(texts()).toEqual([])
  await act(async () => finish[1]())
  expect(texts()).toEqual([])
  await act(async () => finish[2]())
  expect(texts()).toEqual(['de 2'])
})
