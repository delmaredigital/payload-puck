// @vitest-environment happy-dom

import { act, createElement, Fragment, lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useGetPuck, type Data } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { memoryStorage } from '../clipboard/memoryStorage.js'

const auth = vi.hoisted(() => ({ user: { id: 'user-1' } as { id: string } | null }))

vi.mock('next/dynamic', () => ({
  default: (load: () => Promise<ComponentType<any>>) => {
    const Lazy = lazy(() => load().then((component) => ({ default: component })))
    return (props: Record<string, unknown>) => createElement(Suspense, null, createElement(Lazy, props))
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: 'en' }), useAuth: () => ({ user: auth.user }) }))

const { PuckEditor } = await import('../../src/editor/PuckEditor.js')

const { editorConfig } = await import('../../src/config/config.editor.js')
const initialData = {
  root: { props: {} },
  content: [{ type: 'CollectionList', props: {
    id: 'list', source: 'shows', limit: 3, preset: 'all', order: 'default',
    content: [
      { type: 'Heading', props: { id: 'one', text: '{show.title}', level: 'h3' } },
      { type: 'Image', props: { id: 'picture', image: null } },
      { type: 'Poster', props: { id: 'poster', label: '{show.title}' } },
    ],
  } }],
} as Data

let root: Root
let container: HTMLDivElement
let getPuck: ReturnType<typeof useGetPuck>
function Capture() {
  getPuck = useGetPuck()
  return null
}

const overrides = { puck: ({ children }: { children: ReactNode }) => createElement(Fragment, null, createElement(Capture), children) }

const editorProps = (props: Record<string, unknown>) => ({
  pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData, config: editorConfig, overrides, ...props,
})

async function mount(props: Record<string, unknown> = {}) {
  await act(async () => {
    root.render(createElement(PuckEditor, editorProps(props)))
  })
  // The editor is loaded lazily; the first load in a busy run can take a while
  await vi.waitFor(() => expect(getPuck).toBeDefined(), { timeout: 10_000 })
  // Select only once the canvas iframe shows the page: a block selected
  // before then never gets its action bar
  await vi.waitFor(
    () => expect(documents().some((doc) => doc.querySelector('[data-puck-component="one"]'))).toBe(true),
    { timeout: 10_000 },
  )
}

function select(id: string) {
  act(() => {
    getPuck().dispatch({ type: 'setUi', ui: { itemSelector: getPuck().getSelectorForId(id)! } })
  })
}

/** The editor's document and the canvas iframe's: the action bar lives in the iframe. */
const documents = () => [document, ...[...document.querySelectorAll('iframe')].flatMap((frame) => frame.contentDocument ? [frame.contentDocument] : [])]
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

it('samples records after composition and keeps the template editable in the real editor', async () => {
  const rows = [[{ id: '1', values: { 'show.title': 'Hamlet', 'show.image': '/stage.png' } }]]
  const sources = { shows: {
    label: 'Shows', token: 'show', presets: [{ label: 'All', value: 'all' }], maxRecords: 12,
    placeholders: [
      { key: 'show.title', label: 'Title' }, { key: 'show.image', label: 'Photo' },
      { key: 'show.image.alt', label: 'Photo', variant: 'alt' },
    ],
  } }
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (url.endsWith('/fields')) return Response.json({ sources })
    if (url.endsWith('/rows')) return Response.json({ rows })
    return new Response('{}', { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  await mount({ integrations: [collectionDataPuckEditor(), {
    name: 'poster',
    components: { Poster: {
      collectionBindings: { label: 'text' },
      render: ({ label }: { label: string }) => createElement('strong', null, label),
    } },
  }] })
  const canvas = documents().find((doc) => doc.querySelector('[data-puck-component="one"]'))!
  await vi.waitFor(() => expect(canvas.querySelector('h3')?.textContent).toBe('Hamlet'))
  expect(canvas.querySelector('[data-puck-component="poster"]')?.textContent).toContain('Hamlet')
  expect(JSON.parse(String(fetch.mock.calls.find(([url]) => url.endsWith('/rows'))![1].body))).toMatchObject({
    as: 'editor', contentLocale: 'en',
  })
  expect(JSON.stringify(getPuck().appState.data)).not.toContain('Hamlet')
  select('one')
  const field = () => document.querySelector<HTMLSelectElement>('select[aria-label="+ Insert field"]')
  await vi.waitFor(() => expect(field()?.textContent).toContain('Title'))
  act(() => {
    field()!.value = 'show.title'
    field()!.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await vi.waitFor(() => expect(getPuck().selectedItem?.props.text).toBe('{show.title}{show.title}'))
  select('picture')
  const photo = () => document.querySelector<HTMLOptionElement>('option[value="show.image"]')?.closest('select')
  await vi.waitFor(() => expect(photo()?.textContent).toContain('Choose a fixed image'))
  act(() => {
    photo()!.value = 'show.image'
    photo()!.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await vi.waitFor(() => expect(getPuck().selectedItem?.props.image).toEqual({ collectionField: 'show.image' }))
  expect(canvas.querySelector('[data-puck-component="picture"] img')?.getAttribute('src')).toBe('/stage.png')
}, 30000)

it('shares one canvas sample between the parent and its nested list and offers only linked sources', async () => {
  const records = [[{ id: 'r1', values: { 'stage.name': 'Theatre' } }], [
    { id: 'r2', parentId: 'r1', values: { 'show.title': 'Macbeth' } },
  ]]
  const source = { presets: [], placeholders: [], maxRecords: 20 }
  const sources = {
    shows: { ...source, label: 'Shows', parentSource: 'stages' },
    stages: { ...source, label: 'Stages' },
  }
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/fields')) return Response.json({ sources })
    if (!url.endsWith('/rows')) return Response.json({ docs: [] })
    calls.push(String(init.body))
    return Response.json({ rows: records })
  })
  await mount({ integrations: [collectionDataPuckEditor()], initialData: { root: {}, content: [{
    type: 'CollectionList', props: { id: 'outer', source: 'stages', content: [
      { type: 'Heading', props: { id: 'stage', text: '{stage.name}', level: 'h2' } },
      { type: 'CollectionList', props: { id: 'inner', source: 'shows', showMore: 'yes', content: [
        { type: 'Heading', props: { id: 'one', text: '{show.title}', level: 'h3' } },
      ] } },
    ] },
  }] } })
  const canvas = documents().find((doc) => doc.querySelector('[data-puck-component="one"]'))!
  await vi.waitFor(() => expect(canvas.querySelector('h3')?.textContent).toBe('Macbeth'))
  expect(canvas.querySelector('h2')?.textContent).toBe('Theatre')
  expect(calls).toHaveLength(1)
  expect(JSON.parse(calls[0]).queries).toMatchObject([{ source: 'stages' }, { source: 'shows', parent: 0 }])
  select('inner')
  await vi.waitFor(() => expect(document.querySelector('select[aria-label="Source"]')?.textContent).toContain('Shows'))
  expect(document.querySelector('select[aria-label="Source"]')?.textContent).not.toContain('Stages')
  expect(document.body.textContent).toContain('Records per click')
  expect(getPuck().selectedItem?.props.layout).toBeUndefined()
}, 30000)

it('inserts inline fields from the list itself and shows the separator without a slot', async () => {
  const sources = { shows: { label: 'Shows', presets: [], maxRecords: 150,
    placeholders: [{ key: 'show.title', label: 'Title' }, { key: 'show.url', label: 'Link', variant: 'url' }] } }
  const rows = [['Hamlet', 'Macbeth'].map((title) => ({ id: title, values: { 'show.title': title } }))]
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/fields')) return Response.json({ sources, limits: { perList: 150, perPage: 300, expandedCharacters: 1500000 } })
    if (!url.endsWith('/rows')) return Response.json({ docs: [] })
    calls.push(String(init.body))
    return Response.json({ rows })
  })
  await mount({ integrations: [collectionDataPuckEditor()], initialData: { root: {}, content: [{
    type: 'CollectionList', props: { id: 'one', source: 'shows', layout: 'inline', itemText: '', itemLink: '',
      separator: ' · ', prefix: 'See ', suffix: '.', content: [], limit: 113 },
  }] } })
  select('one')
  const fields = () => document.querySelectorAll<HTMLSelectElement>('select[aria-label="+ Insert field"]')
  await vi.waitFor(() => expect(fields().length).toBeGreaterThanOrEqual(2))
  act(() => {
    fields()[0].value = 'show.title'
    fields()[0].dispatchEvent(new Event('change', { bubbles: true }))
  })
  await vi.waitFor(() => expect(getPuck().selectedItem?.props.itemText).toBe('{show.title}'))
  await vi.waitFor(() => expect(documents().some((doc) => doc.body.textContent?.includes('See Hamlet · Macbeth.'))).toBe(true))
  expect(calls).toHaveLength(1)
  expect(JSON.parse(calls[0]).queries[0].limit).toBe(113)
  expect(JSON.stringify(getPuck().appState.data)).not.toContain('Hamlet')
}, 30000)

it('shows Blocks on pre-inline lists without dirtying the page or calling onChange on open', async () => {
  const sources = { shows: { label: 'Shows', presets: [], maxRecords: 12, placeholders: [] } }
  vi.stubGlobal('fetch', async (url: string) => Response.json(
    url.endsWith('/fields') ? { sources } : url.endsWith('/rows') ? { rows: [[]] } : { docs: [] },
  ))
  const changed = vi.fn()
  const props = { id: 'old', source: 'shows', limit: 3, preset: 'all', order: 'default',
    content: [{ type: 'Heading', props: { id: 'one', text: '{show.title}', level: 'h3' } }] }
  await mount({ integrations: [collectionDataPuckEditor()], onChange: changed,
    initialData: { root: { props: {} }, content: [{ type: 'CollectionList', props }] } })
  select('old')
  const option = (label: string) => [...document.querySelectorAll<HTMLInputElement>('input[type=radio]')]
    .find((radio) => radio.closest('label')?.textContent === label)
  await vi.waitFor(() => expect(option('Blocks')?.checked).toBe(true))
  expect(changed).not.toHaveBeenCalled()
  expect(getPuck().selectedItem?.props.layout).toBeUndefined()
  expect(getPuck().selectedItem?.props.separator).toBeUndefined()
  const leave = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(leave)
  expect(leave.defaultPrevented).toBe(false)
  act(() => option('Inline')!.click())
  await vi.waitFor(() => expect(getPuck().selectedItem?.props).toMatchObject({ layout: 'inline', separator: ' · ' }))
  act(() => option('Blocks')!.click())
  await vi.waitFor(() => expect(getPuck().selectedItem?.props).toMatchObject({ layout: 'blocks', content: props.content }))
}, 30000)

it('shows a translated join in a nested inline canvas sample', async () => {
  const source = { presets: [], placeholders: [], maxRecords: 20 }
  const sources = { shows: { ...source, label: 'Shows', parentSource: 'stages' }, stages: { ...source, label: 'Stages' } }
  const rows = [
    [{ id: 'a', values: { 'stage.name': 'North' } }, { id: 'b', values: { 'stage.name': 'South' } }],
    [
      { id: 'r1', parentId: 'a', values: { 'show.title': 'Hamlet' } },
      { id: 'r1', parentId: 'b', values: { 'show.title': 'Hamlet' } },
      { id: 'r2', parentId: 'a', values: { 'show.title': 'Othello' } },
      { id: 'r3', parentId: 'b', values: { 'show.title': 'Lear' } },
    ],
  ]
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/fields')) return Response.json({ sources, locale: 'de-DE' })
    if (!url.endsWith('/rows')) return Response.json({ docs: [] })
    calls.push(String(init.body))
    return Response.json({ rows })
  })
  await mount({ integrations: [collectionDataPuckEditor()], initialData: { root: {}, content: [{
    type: 'CollectionList', props: { id: 'outer', source: 'stages', content: [
      { type: 'Heading', props: { id: 'one', text: '{stage.name}', level: 'h2' } },
      { type: 'CollectionList', props: { id: 'inner', source: 'shows', layout: 'inline', itemText: '{show.title}', join: 'and', content: [] } },
    ] },
  }] } })
  const canvas = documents().find((doc) => doc.querySelector('[data-puck-component="one"]'))!
  const text = () => canvas.querySelector('[data-puck-component="inner"]')?.textContent
  await vi.waitFor(() => expect(text()).toContain('Othello'))
  // One rows request; the sample is the first stage's shows, joined in the plugin's locale.
  expect(calls).toHaveLength(1)
  expect(text()).not.toContain('Lear')
  expect(text()).toContain('Hamlet und Othello')
}, 30_000)
