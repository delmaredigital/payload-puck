// @vitest-environment happy-dom

/**
 * Record fields in rich text in the real editor: the canvas shows the sample
 * record, the page data keeps the nodes, and the menu inserts them.
 */

import { act, createElement, Fragment, lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useGetPuck, type Data } from '@puckeditor/core'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
const stored = '<p>By <span data-collection-field="show.title">{show.title}</span></p><div data-collection-html="show.body">{show.body}</div>'
const initialData = {
  root: { props: {} },
  content: [
    { type: 'RichText', props: { id: 'intro', content: '<p>Plain <span data-collection-field="show.title">{show.title}</span></p>' } },
    { type: 'CollectionList', props: {
      id: 'list', source: 'shows', limit: 3, preset: 'all', order: 'default',
      content: [
        { type: 'Heading', props: { id: 'one', text: '{show.title}', level: 'h3' } },
        { type: 'RichText', props: { id: 'about', content: stored } },
      ],
    } },
  ],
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

// Puck 0.24 schedules a loader update on mount with no cleanup. Let any
// pending 500ms callbacks run while happy-dom still owns the window.
afterAll(async () => { await new Promise((resolve) => setTimeout(resolve, 500)) })

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

it('shows record fields in rich text with the sample record and inserts them from the menu', async () => {
  const rows = [[{ id: '1', values: {
    'show.title': 'Hamlet <i>& Co</i>',
    'show.body': 'Long story',
    'html:show.body': '<p>Long <em>story</em><img src="x" onerror="alert(1)"></p>',
  } }]]
  const sources = { shows: {
    label: 'Shows', token: 'show', presets: [{ label: 'All', value: 'all' }], maxRecords: 12,
    placeholders: [
      { key: 'show.title', label: 'Title' }, { key: 'show.body', label: 'Body' },
      { key: 'html:show.body', label: 'Body', variant: 'html' },
    ],
  } }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/fields')) return Response.json({ sources })
    if (url.endsWith('/rows')) return Response.json({ rows })
    return new Response('{}', { status: 404 })
  }))
  await mount({ integrations: [collectionDataPuckEditor()] })
  const canvas = documents().find((doc) => doc.querySelector('[data-puck-component="one"]'))!
  const about = () => canvas.querySelector('[data-puck-component="about"]')
  await vi.waitFor(() => expect(about()?.querySelector('[data-collection-field="show.title"]')?.textContent).toBe('Hamlet <i>& Co</i>'), { timeout: 10_000 })
  await vi.waitFor(() => expect(about()?.querySelector('[data-collection-html="show.body"] em')?.textContent).toBe('story'))
  expect(about()!.innerHTML).not.toContain('onerror')
  // Outside a list the node shows its placeholder.
  await vi.waitFor(() => expect(canvas.querySelector('[data-puck-component="intro"] [data-collection-field]')?.textContent).toBe('{show.title}'))
  // Sample values never enter the page data.
  expect(JSON.stringify(getPuck().appState.data)).not.toContain('Hamlet')

  // The menu's field list appears for a Rich Text block inside the list only.
  const menu = () => document.querySelector<HTMLSelectElement>('select[aria-label="Insert field"]')
  select('intro')
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(menu()).toBeNull()
  select('about')
  await vi.waitFor(() => expect(menu()?.querySelector('optgroup')?.label).toBe('Whole rich text'), { timeout: 10_000 })
  expect([...menu()!.querySelectorAll('optgroup option')].map((option) => option.getAttribute('value'))).toEqual(['html:show.body'])
  act(() => {
    menu()!.value = 'show.title'
    menu()!.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await vi.waitFor(() => expect(String(getPuck().selectedItem?.props.content).match(/data-collection-field="show.title"/g)).toHaveLength(2))
  act(() => {
    menu()!.value = 'html:show.body'
    menu()!.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await vi.waitFor(() => expect(String(getPuck().selectedItem?.props.content).match(/data-collection-html="show.body"/g)).toHaveLength(2))
}, 30000)
