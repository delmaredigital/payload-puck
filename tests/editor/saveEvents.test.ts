// @vitest-environment happy-dom

/**
 * The save-completed signal through the real editor: PuckEditor →
 * PuckEditorImpl → HeaderActions, rendered by Puck. Each save, publish and
 * unpublish reports one result to `onSaveComplete` and as a `payload-puck:save`
 * event on the editor root. Only the Next.js and Payload admin hooks and
 * `fetch` are faked.
 */

import { act, createElement, lazy, Suspense, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createUsePuck, type Config } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PuckSaveResult } from '../../src/editor/saveEvents.js'

vi.mock('next/dynamic', () => ({
  default: (load: () => Promise<ComponentType<any>>) => {
    const Lazy = lazy(() => load().then((component) => ({ default: component })))
    return (props: Record<string, unknown>) => createElement(Suspense, null, createElement(Lazy, props))
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
/** Without localization, `useLocale` gives an empty object on Payload 3 and null on Payload 4. */
let locale: { code?: string } | null = { code: 'en' }
vi.mock('@payloadcms/ui', () => ({ useLocale: () => locale, useAuth: () => ({ user: null }) }))

const { PuckEditor, PUCK_SAVE_EVENT, PUCK_EDITOR_ROOT_ATTRIBUTE, onPuckSave } = await import('../../src/editor/index.js')

const config: Config = { components: {} }
const initialData = { content: [], root: { props: {} } }

const usePuck = createUsePuck()

/** Header button that edits the page, so Save (disabled while clean) enables */
function EditTitle() {
  const dispatch = usePuck((state) => state.dispatch)
  const data = usePuck((state) => state.appState.data)
  return createElement('button', {
    type: 'button',
    onClick: () => dispatch({ type: 'setData', data: { ...data, root: { props: { title: `Edited ${Date.now()}` } } } }),
  }, 'Edit')
}

let root: Root
let container: HTMLDivElement
let respond: (body: Record<string, unknown>) => Response
let requests: { url: string; method?: string; body: Record<string, unknown> }[]
let events: { result: PuckSaveResult; target: EventTarget | null }[]
let stopListening: () => void

function onWindowSave(event: Event) {
  events.push({ result: (event as CustomEvent<PuckSaveResult>).detail, target: event.target })
}

async function mount(props: Record<string, unknown> = {}) {
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '42', pageTitle: 'Home', pageSlug: 'home', initialData, config, apiEndpoint: '/api/puck/pages',
      headerActionsStart: createElement(EditTitle), ...props,
    }))
  })
  // The editor loads lazily, which can take over a second on a busy machine.
  await vi.waitFor(() => expect(button('Save')).toBeDefined(), { timeout: 4000 })
}

/** A button in the editor, or in a dialog on the page around it */
function button(label: string) {
  return [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label)
}

async function click(label: string) {
  await act(async () => { button(label)!.click() })
}

/** Opens or closes the menu at the end of the header, where Unpublish is */
async function toggleMenu() {
  await act(async () => { container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click() })
}

async function unpublish() {
  await toggleMenu()
  await click('Unpublish')
}

async function offersUnpublish() {
  await toggleMenu()
  const offered = Boolean(button('Unpublish'))
  await toggleMenu()
  return offered
}

/** Edit the page, then save it as a draft */
async function save() {
  await click('Edit')
  await vi.waitFor(() => expect(button('Save')!.disabled).toBe(false))
  await click('Save')
}

/** The editor's writes to the page (version history and the like also fetch) */
function writes() {
  return requests.filter((request) => request.method === 'PATCH')
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  requests = []
  events = []
  respond = () => new Response('{}', { status: 200 })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    requests.push({ url, method: init?.method, body: JSON.parse(String(init?.body ?? '{}')) })
    if (init?.method !== 'PATCH') return new Response('{"docs":[]}', { status: 200 })
    return respond(requests.at(-1)!.body)
  }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.addEventListener(PUCK_SAVE_EVENT, onWindowSave)
  stopListening = () => window.removeEventListener(PUCK_SAVE_EVENT, onWindowSave)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  stopListening()
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('save-completed signal', () => {
  it('reports a draft save to the prop and as a bubbling event from the editor root', async () => {
    const onSaveComplete = vi.fn()
    await mount({ onSaveComplete, initialStatus: 'published', collection: 'pages' })
    await save()

    const expected = { operation: 'save', ok: true, id: '42', collection: 'pages', apiEndpoint: '/api/puck/pages', locale: 'en', status: 'draft' }
    await vi.waitFor(() => expect(onSaveComplete).toHaveBeenCalledTimes(1))
    expect(onSaveComplete).toHaveBeenCalledWith(expected)
    expect(events.map((event) => event.result)).toEqual([expected])
    expect((events[0].target as Element).hasAttribute(PUCK_EDITOR_ROOT_ATTRIBUTE)).toBe(true)
    expect(writes()[0].url).toBe('/api/puck/pages/42?locale=en')
  })

  it('reports a publish with the published status', async () => {
    await mount({ initialStatus: 'draft' })
    await click('Publish')
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0].result).toMatchObject({ operation: 'publish', ok: true, status: 'published' })
    expect(writes()[0].body._status).toBe('published')
  })

  it('reports a failure with the error message and the status the document kept', async () => {
    respond = () => new Response(JSON.stringify({ error: 'Slug is taken' }), { status: 400 })
    const onSaveComplete = vi.fn()
    await mount({ onSaveComplete, initialStatus: 'published' })
    await click('Publish')

    await vi.waitFor(() => expect(onSaveComplete).toHaveBeenCalledTimes(1))
    expect(onSaveComplete).toHaveBeenCalledWith({
      operation: 'publish', ok: false, error: 'Slug is taken', id: '42', apiEndpoint: '/api/puck/pages', locale: 'en', status: 'published',
    })
    expect(events).toHaveLength(1)
  })

  it('reports an unpublish, without a locale, and nothing when the user cancels it', async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    await mount({ initialStatus: 'published' })

    await unpublish()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(writes()).toHaveLength(0)
    expect(events).toHaveLength(0)

    confirm.mockReturnValue(true)
    await unpublish()
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0].result).toStrictEqual({ operation: 'unpublish', ok: true, id: '42', collection: undefined, apiEndpoint: '/api/puck/pages', status: 'draft' })
  })

  it('asks the server to take the page offline, which a draft save never does', async () => {
    vi.stubGlobal('confirm', () => true)
    respond = () => new Response(JSON.stringify({ doc: {}, published: false, unpublished: true }), { status: 200 })
    await mount({ initialStatus: 'published' })
    await unpublish()
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(writes()[0].body).toEqual({ _status: 'draft', unpublish: true })
    expect(container.textContent).not.toContain('Unpublished changes')

    await save()
    await vi.waitFor(() => expect(writes()).toHaveLength(2))
    expect(writes()[1].body).not.toHaveProperty('unpublish')
  })

  it('offers Unpublish after publishing, unless the collection has no drafts and its pages no status', async () => {
    for (const [doc, offered] of [[{ id: '42', _status: 'published' }, true], [{ id: '42' }, false]] as const) {
      respond = () => new Response(JSON.stringify({ doc, published: true }), { status: 200 })
      await mount({ key: String(offered) })
      await click('Publish')
      await vi.waitFor(() => expect(events.at(-1)?.result).toMatchObject({ operation: 'publish', ok: true }))
      expect(await offersUnpublish()).toBe(offered)
      events = []
    }
  })

  it('reports a failure when a server from before the update only saved a draft', async () => {
    vi.stubGlobal('confirm', () => true)
    respond = () => new Response(JSON.stringify({ doc: { _status: 'draft' }, published: false }), { status: 200 })
    await mount({ initialStatus: 'published' })
    await unpublish()
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0].result).toMatchObject({ operation: 'unpublish', ok: false, status: 'published' })
    expect(await offersUnpublish()).toBe(true)
  })

  it.each([[{}], [null]])('saves on a site without languages (useLocale: %j)', async (none) => {
    locale = none
    try {
      await mount()
      await save()
      await vi.waitFor(() => expect(events).toHaveLength(1))
      expect(events[0].result).toMatchObject({ operation: 'save', ok: true })
      expect(writes()[0].url).not.toContain('locale')
    } finally {
      locale = { code: 'en' }
    }
  })

  /** Edits the page, then saves it by following a link in the Preview */
  async function saveFromPreview() {
    await click('Edit')
    await click('Preview')
    const link = await vi.waitFor(() => {
      const found = [...document.querySelectorAll('a')].find((candidate) => candidate.textContent === 'Next page')
      expect(found).toBeDefined()
      return found!
    })
    await act(async () => { link.click() })
    await click('Save & Navigate')
  }
  const withLink = {
    config: { components: { Link: { render: () => createElement('a', { href: '#/next' }, 'Next page') } } },
    initialData: { content: [{ type: 'Link', props: { id: 'link' } }], root: { props: {} } },
  }

  it('saves from Preview like the Save button, in the language being edited', async () => {
    await mount({ ...withLink, initialStatus: 'published' })
    await save()
    await vi.waitFor(() => expect(events).toHaveLength(1))
    await saveFromPreview()

    await vi.waitFor(() => expect(events).toHaveLength(2))
    const [fromButton, fromPreview] = writes()
    expect(fromPreview.url).toBe('/api/puck/pages/42?locale=en')
    expect(fromPreview.url).toBe(fromButton.url)
    expect(Object.keys(fromPreview.body)).toEqual(Object.keys(fromButton.body))
    expect(fromPreview.body).toMatchObject({ draft: true, puckData: { content: withLink.initialData.content } })
    expect(events[1].result).toEqual(events[0].result)
  })

  it('names the language when a save from Preview fails, too', async () => {
    respond = () => new Response(JSON.stringify({ error: 'Slug is taken' }), { status: 400 })
    await mount({ ...withLink, initialStatus: 'published' })
    await saveFromPreview()
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0].result).toMatchObject({ operation: 'save', ok: false, error: 'Slug is taken', locale: 'en', status: 'published' })
  })

  it('reports nothing when the user declines a homepage swap', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false))
    respond = () => new Response(JSON.stringify({ data: { existingHomepage: { id: '1', title: 'Old', slug: 'old' } } }), { status: 409 })
    await mount()
    await save()
    await vi.waitFor(() => expect(writes()).toHaveLength(1))
    await act(async () => {})
    expect(events).toHaveLength(0)
  })

  it('still dispatches the event and reports success when the callback throws', async () => {
    const onSaveError = vi.fn()
    await mount({ onSaveError, onSaveComplete: () => { throw new Error('listener bug') } })
    await save()
    await vi.waitFor(() => expect(events).toHaveLength(1))
    expect(events[0].result.ok).toBe(true)
    expect(onSaveError).not.toHaveBeenCalled()
  })

  it('onPuckSave subscribes and unsubscribes', async () => {
    const listener = vi.fn()
    const stop = onPuckSave(listener)
    await mount()
    await save()
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1))
    expect(listener.mock.calls[0][0]).toMatchObject({ operation: 'save', ok: true })

    stop()
    await save()
    await vi.waitFor(() => expect(events).toHaveLength(2))
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
