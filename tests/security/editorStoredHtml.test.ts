// @vitest-environment happy-dom

/**
 * Opening a page in the editor must not run what another user stored in it.
 * Puck writes a richtext field's stored string into the canvas and sidebar as
 * HTML while its editor loads, so the data PuckEditor hands to <Puck> has to
 * be sanitized already. <Puck> is replaced here to capture that data
 * (GHSA-p58h-gw58-8m93).
 */

import { act, createElement, lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Config, Data } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/dynamic', () => ({
  default: (load: () => Promise<ComponentType<any>>) => {
    const Lazy = lazy(() => load().then((component) => ({ default: component })))
    return (props: Record<string, unknown>) => createElement(Suspense, null, createElement(Lazy, props))
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
const puckProps = vi.hoisted(() => ({ current: null as null | { data: any; config: any } }))
vi.mock('@puckeditor/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@puckeditor/core')>()),
  Puck: (props: { data: unknown; config: unknown }) => {
    puckProps.current = props
    return null
  },
}))
vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: 'en' }), useAuth: () => ({ user: null }) }))

const { PuckEditor } = await import('../../src/editor/PuckEditor.js')

const config = {
  components: {
    Note: {
      fields: { body: { type: 'richtext' } },
      render: ({ body }: { body: ReactNode }) => createElement('article', { 'data-note': '' }, body),
    },
  },
} as unknown as Config

const hostile = '<p>kept text</p><img src="x" onerror="window.__XSS_FIRED = 1"><script>window.__XSS_FIRED = 1</script><a href="javascript:window.__XSS_FIRED = 1">link</a>'
const initialData = { content: [{ type: 'Note', props: { id: 'Note-1', body: hostile } }], root: { props: {} }, zones: {} } as unknown as Data

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the editor with hostile stored rich text', () => {
  it('hands <Puck> sanitized data and leaves the page data it was given alone', async () => {
    await act(async () => {
      root.render(createElement(PuckEditor, { pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData, config }))
    })
    // The editor loads lazily, which can take over a second on a busy machine.
    await vi.waitFor(() => expect(puckProps.current).not.toBeNull(), { timeout: 4000 })

    const body = puckProps.current!.data.content[0].props.body as string
    expect(body).toBe('<p>kept text</p><img src="x"><a>link</a>')
    // The config <Puck> got still declares the field, so this is the string Puck renders
    expect(puckProps.current!.config.components.Note.fields.body.type).toBe('richtext')
    expect((initialData.content[0].props as { body: string }).body).toBe(hostile)
  })
})
