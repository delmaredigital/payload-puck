// @vitest-environment happy-dom
import type { ComponentConfig, Data } from '@puckeditor/core'
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { baseConfig } from '../../src/config/index.js'
import { resetIntegrationWarningsForTests, type IntegrationPreview, type PuckIntegration } from '../../src/config/merge.js'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { EditorLocale, previewLoaders, type PreviewConfig, setupIntegrations } from '../../src/editor/integration.js'
import { PreviewModal } from '../../src/editor/components/PreviewModal.js'
import { frameLoaded, previewPage } from '../helpers/previewFrame.js'

const block = (tag: string): ComponentConfig<any> => ({ render: ({ text }) => createElement(tag, null, text) })
const addOn = (name: string, load: IntegrationPreview['load'], extra: Partial<IntegrationPreview> = {}): PuckIntegration =>
  ({ name, components: { [name]: block('p') }, preview: { load, ...extra } })
/** Adds to the text of every block of this type, wherever it is, without changing the input. */
const append = (data: Data, type: string, text: string): Data => JSON.parse(JSON.stringify(data), (_, value) =>
  value?.type === type && value.props ? { ...value, props: { ...value.props, text: value.props.text + text } } : value)
const page = (...content: unknown[]) => ({ root: { props: {} }, content }) as unknown as Data
const setup = (...integrations: PuckIntegration[]) => setupIntegrations(baseConfig, integrations)

let root: Root
const show = async (data: Data, config: ReturnType<typeof setup>, isOpen = true, locale = 'de') => {
  await act(async () => {
    root.render(createElement(EditorLocale.Provider, { value: locale },
      createElement(PreviewModal, { isOpen, data, config, onClose: vi.fn() })))
  })
  await frameLoaded()
}
const texts = () => [...previewPage().querySelectorAll('p')].map((p) => p.textContent)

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
  const load = vi.fn<NonNullable<IntegrationPreview['load']>>(async (data) => append(data, 'Signup', ' open'))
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
  expect([...previewPage().querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Hamlet', 'Lear'])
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
  // One without `load` only has texts, for the server's part
  const loading = (config: PreviewConfig) => (config[previewLoaders] ?? []).filter(({ load }) => load)
  const collections = collectionDataPuckEditor()
  const forms = addOn('A', (data) => data)
  expect(loading(setup(collections, forms, collections, forms))).toHaveLength(2)
  // Another copy, and one whose block the host already has.
  expect(loading(setup(forms, addOn('A', (data) => data)))).toHaveLength(1)
  expect(loading(setup(addOn('Heading', (data) => data)))).toHaveLength(0)

  // A factory called twice wraps the same block in two integrations.
  const Signup = block('p')
  const signup = (): PuckIntegration => ({ name: 'signup', components: { Signup }, preview: { load: (data) => data } })
  expect(loading(setup(signup(), signup()))).toHaveLength(1)
  const host = { ...baseConfig, components: { ...baseConfig.components, Signup } }
  expect(loading(setupIntegrations(host, [signup()]))).toHaveLength(0)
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
  await frameLoaded()
  expect(texts()).toEqual(['Ready'])
})

it('never shows an earlier result while the same language loads again', async () => {
  const finish: Array<() => void> = []
  const data = page({ type: 'A', props: { id: 'a', text: '' } })
  const config = setup(addOn('A', (input, { locale }) =>
    new Promise((resolve) => { const n = finish.length; finish.push(() => resolve(append(input, 'A', `${locale} ${n}`))) })))
  await show(data, config)
  await act(async () => finish[0]())
  await frameLoaded()
  expect(texts()).toEqual(['de 0'])
  await show(data, config, true, 'fr')
  await show(data, config)
  expect(texts()).toEqual([])
  await act(async () => finish[1]())
  await frameLoaded()
  expect(texts()).toEqual([])
  await act(async () => finish[2]())
  await frameLoaded()
  expect(texts()).toEqual(['de 2'])
})

/** The modal beside something of the editor's own, in one React root. */
const beside = async (data: Data, config: ReturnType<typeof setup>, isOpen = true) => {
  await act(async () => {
    root.render(createElement('div', null, createElement('input', { id: 'editor', defaultValue: 'typed' }),
      createElement(PreviewModal, { isOpen, data, config, onClose: vi.fn() })))
  })
  await frameLoaded()
}
const alertText = () => document.querySelector('[role="alert"]')?.textContent
const button = (label: string) => [...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === label)
const editorIsThere = () => expect((document.getElementById('editor') as HTMLInputElement | null)?.value).toBe('typed')

it.each([
  ['content that is no list', { root: { props: {} }, content: 'x' }],
  ['an empty block', page(null)],
  ['a block without props', page({ type: 'A' })],
])('stays open with a message when a loader returns %s, and can try again', async (_, bad) => {
  let output: unknown = bad
  const config = setup(addOn('A', () => output as Data))
  await beside(page({ type: 'A', props: { id: 'a', text: '' } }), config)
  editorIsThere()
  expect(alertText()).toBe('Could not load the preview')
  expect(button('Close preview')).toBeDefined()
  expect(vi.mocked(console.error).mock.calls).toContainEqual([expect.stringContaining('[payload-puck]'), expect.any(Error)])

  output = page({ type: 'A', props: { id: 'a', text: 'Better' } })
  await act(async () => button('Try again')!.click())
  await frameLoaded()
  expect(alertText()).toBeUndefined()
  expect(texts()).toEqual(['Better'])
})

it('keeps the editor when a block throws, with and without loaders', async () => {
  let broken = true
  const problem = new Error('no such chart')
  const Chart: ComponentConfig<any> = { render: () => { if (broken) throw problem; return createElement('p', null, 'Chart') } }
  const data = page({ type: 'Chart', props: { id: 'c' } })
  for (const integration of [{ name: 'chart', components: { Chart } }, { name: 'chart', components: { Chart }, preview: { load: (input: Data) => input } }]) {
    broken = true
    vi.mocked(console.error).mockClear()
    await beside(data, setup(integration))
    editorIsThere()
    expect(alertText()).toBe('Could not load the preview')
    expect(vi.mocked(console.error).mock.calls).toContainEqual([expect.stringContaining('[payload-puck]'), problem])
    // Opened again, it starts over
    await beside(data, setup(integration), false)
    broken = false
    await beside(data, setup(integration))
    expect(texts()).toEqual(['Chart'])
    await beside(data, setup(integration), false)
  }
})

it('keeps the editor when a block throws while Preview closes', async () => {
  function Player() {
    useEffect(() => () => { throw new Error('already stopped') }, [])
    return createElement('p', null, 'Player')
  }
  const config = setup({ name: 'player', components: { Player: { render: () => createElement(Player) } } })
  const data = page({ type: 'Player', props: { id: 'p' } })
  for (let round = 0; round < 2; round++) {
    await beside(data, config)
    expect(texts()).toEqual(['Player'])
    await beside(data, config, false)
    editorIsThere()
    expect(texts()).toEqual([])
  }
})

it('gives loaders a copy, a new one each time, and leaves alone what cannot be copied', async () => {
  const element = createElement('em', null, 'Hi')
  const onClick = () => {}
  class Money { constructor(public cents: number) {} }
  const price = new Money(500)
  const data = {
    root: { props: { title: 'Mine', seo: { tags: ['a'] } } }, zones: { 'a:old': [{ type: 'A', props: { id: 'z', text: 'zone' } }] },
    content: [{ type: 'A', props: { id: 'a', text: 'Mine', element, onClick, price, items: [{ body: [{ type: 'A', props: { id: 'n', text: 'nested' } }] }] } }],
  } as any
  const before = JSON.stringify(data)
  const seen: any[] = []
  const config = setup(addOn('A', (input: any) => {
    seen.push({ ...input.content[0].props })
    input.root.props.title = 'Changed'
    input.root.props.seo.tags.push('b')
    input.zones['a:old'][0].props.text = 'Changed'
    input.content[0].props.text += '!'
    input.content[0].props.items[0].body[0].props.text = 'Changed'
    input.content.push({ type: 'A', props: { id: 'x', text: 'Added' } })
    return input
  }))
  for (const locale of ['de', 'fr']) {
    await show(data, config, true, locale)
    expect(texts()).toEqual(['Mine!', 'Added'])
  }
  await show(data, config, false, 'fr')
  await show(data, config, true, 'fr')
  expect(texts()).toEqual(['Mine!', 'Added'])
  expect(JSON.stringify(data)).toBe(before)
  expect(data.content).toHaveLength(1)
  expect(seen[0]).toMatchObject({ element, onClick })
  expect(seen[0].element).toBe(element)
  expect(seen[0].price).toBe(price)
})

it('can be closed while a loader never answers, and a late answer or error does nothing', async () => {
  for (const late of ['answer', 'error'] as const) {
    let settle = () => {}
    const config = setup(addOn('A', (data) => new Promise((resolve, reject) => { settle = () => (late === 'answer' ? resolve(data) : reject(new Error('late'))) })))
    const data = page({ type: 'A', props: { id: 'a', text: 'Late' } })
    await beside(data, config)
    expect(button('Close preview')).toBeDefined()
    await beside(data, config, false)
    vi.mocked(console.error).mockClear()
    await act(async () => settle())
    editorIsThere()
    expect(texts()).toEqual([])
    expect(console.error).not.toHaveBeenCalled()
  }
})
