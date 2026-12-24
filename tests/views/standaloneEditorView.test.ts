// @vitest-environment happy-dom

/** The editor page a site mounts itself: `PuckEditorView` from the `/editor` export. */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const PuckEditorStub = vi.fn((_props: Record<string, unknown>) => null)
vi.mock('../../src/editor/PuckEditor.js', () => ({ PuckEditor: PuckEditorStub }))
vi.mock('next/navigation', () => ({ useParams: () => ({ id: '7' }), useSearchParams: () => new URLSearchParams() }))

const { PuckEditorView } = await import('../../src/admin/PuckEditorView.js')

let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  PuckEditorStub.mockClear()
  root = createRoot(document.body.appendChild(document.createElement('div')))
})

afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

/** What the editor is told about a page that the route answers with `published`. */
async function initialPublished(published?: boolean, props: { initialPublished?: boolean } = {}) {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ doc: { id: '7', title: 'Home', slug: 'home', _status: 'draft', puckData: null }, published })))
  await act(async () => { root.render(createElement(PuckEditorView, { config: { components: {} }, ...props })) })
  await vi.waitFor(() => expect(PuckEditorStub).toHaveBeenCalled())
  return PuckEditorStub.mock.lastCall![0].initialPublished
}

it.each([true, false])('takes from the route whether the page is live: %s', async (published) => {
  expect(await initialPublished(published)).toBe(published)
})

it("takes the site's own word over the route's, and works with a route that does not say", async () => {
  expect(await initialPublished(false, { initialPublished: true })).toBe(true)
  act(() => root.unmount())
  root = createRoot(document.body)
  PuckEditorStub.mockClear()
  expect(await initialPublished(undefined)).toBeUndefined()
})
