// @vitest-environment happy-dom

/**
 * Preview fails inside the real editor: the unsaved edit survives and saves.
 * Only the Next.js and Payload admin hooks and `fetch` are faked.
 */

import { act, createElement, lazy, Suspense, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createUsePuck, type Config, type Data } from '@puckeditor/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('next/dynamic', () => ({
  default: (load: () => Promise<ComponentType<any>>) => {
    const Lazy = lazy(() => load().then((component) => ({ default: component })))
    return (props: Record<string, unknown>) => createElement(Suspense, null, createElement(Lazy, props))
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: 'en' }), useAuth: () => ({ user: null }) }))

const { PuckEditor } = await import('../../src/editor/PuckEditor.js')

const config: Config = { components: {} }
const usePuck = createUsePuck()
const page = (title: string): Data => ({ content: [], root: { props: { title } } })

function EditTitle() {
  const dispatch = usePuck((state) => state.dispatch)
  return createElement('button', { type: 'button', onClick: () => dispatch({ type: 'setData', data: page('Edited') }) }, 'Edit')
}

let root: Root
let container: HTMLDivElement
const button = (label: string) => [...container.querySelectorAll('button')].find((element) => element.textContent?.trim() === label)

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/versions') ? { docs: [] } : { doc: {} })))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([
  ['returns broken data', () => ({ root: { props: {} }, content: 'x' }) as unknown as Data, 'Could not load the preview'],
  ['changes what it gets', (data: Data) => { (data.root.props as Record<string, unknown>).title = 'Changed'; return data }, undefined],
  ['never answers', () => new Promise<Data>(() => {}), undefined],
])('keeps an unsaved edit when a loader %s', async (_, load, message) => {
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: 'draft',
      integrations: [{ name: 'broken', preview: { load } }], headerActionsStart: createElement(EditTitle),
    }))
  })
  // The editor loads lazily, which can take over a second on a busy machine.
  await vi.waitFor(() => expect(button('Edit')).toBeDefined(), { timeout: 4000 })
  await act(async () => { button('Edit')!.click() })
  await act(async () => { button('Preview')!.click() })
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(message)
  await act(async () => { button('Close Preview')!.click() })
  expect(button('Close Preview')).toBeUndefined()

  expect(button('Save')!.disabled).toBe(false)
  await act(async () => { button('Save')!.click() })
  const save = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PATCH')
  expect(JSON.parse(String(save![1]!.body)).puckData.root.props.title).toBe('Edited')
})
