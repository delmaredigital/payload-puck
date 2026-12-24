// @vitest-environment happy-dom

/**
 * The editor's header and its error dialog, through the real editor.
 * Only the Next.js and Payload admin hooks and `fetch` are faked.
 */

import { act, createElement, lazy, Suspense, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createUsePuck, type Config, type Data } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VERSION } from '../../src/version.js'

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
let answer: () => Response | Promise<Response>

const button = (label: string) => [...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === label)
const click = (label: string) => act(async () => { button(label)!.click() })
const status = () => container.querySelector('[data-payload-puck-status]')?.textContent
const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const writes = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([, init]) => JSON.parse(String(init!.body)))

async function mount(props: object = {}) {
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config,
      initialStatus: 'published', headerActionsStart: createElement(EditTitle), ...props,
    }))
  })
  // The editor loads lazily, which can take over a second on a busy machine.
  await vi.waitFor(() => expect(button('Edit')).toBeDefined(), { timeout: 4000 })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('confirm', () => true)
  answer = () => Response.json({ doc: { _status: 'draft' } })
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'PATCH' ? answer() : Response.json({ docs: [] }))))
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

describe('the header', () => {
  it('shows the page title without the address, and no version number', async () => {
    await mount()
    const header = container.querySelector('header')!.textContent
    expect(header).toContain('Home')
    expect(header).not.toContain('/home')
    expect(header).not.toContain(VERSION)
  })

  it('says one thing at a time about saving, in a place that keeps its size', async () => {
    await mount()
    const place = container.querySelector<HTMLElement>('[data-payload-puck-status]')!
    const width = place.style.width
    expect(width).toMatch(/px$/)
    expect(status()).toBe('PublishedSaved')

    await click('Edit')
    await vi.waitFor(() => expect(status()).toBe('PublishedUnsaved changes'))

    let finish = (_: Response) => {}
    answer = () => new Promise((resolve) => { finish = resolve })
    await click('Save')
    expect(status()).toBe('PublishedSaving…')

    await act(async () => finish(Response.json({ doc: {} })))
    await vi.waitFor(() => expect(status()).toBe('Unpublished changesSaved'))
    expect(place.style.width).toBe(width)
  })

  it('keeps View page and Unpublish in a menu, so Publish does not move when Unpublish goes', async () => {
    await mount()
    expect(button('Unpublish')).toBeUndefined()
    const labels = () => [...container.querySelectorAll('header button')].map((element) => element.textContent?.trim() || element.getAttribute('aria-label'))
    const before = labels()
    expect(before.slice(-2)).toEqual(['Publish', 'More actions'])

    await act(async () => { container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click() })
    expect(button('View page')).toBeDefined()
    await click('Unpublish')
    await vi.waitFor(() => expect(status()).toBe('DraftSaved'))
    expect(button('View page')).toBeUndefined()
    expect(labels()).toEqual(before)

    await act(async () => { container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click() })
    expect(button('View page')).toBeDefined()
    expect(button('Unpublish')).toBeUndefined()
  })
})

describe('the error dialog', () => {
  const refused = (error: string, status = 400) => () => Response.json({ error }, { status })

  it.each([
    ['Save', "Couldn't save"],
    ['Publish', "Couldn't publish"],
  ])('says what failed after %s, and why, once', async (action, title) => {
    answer = refused('Slug is taken')
    await mount()
    await click('Edit')
    await vi.waitFor(() => expect(button('Save')!.disabled).toBe(false))
    await click(action)
    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    expect(dialog()!.querySelector('h3')!.textContent).toBe(title)
    expect([...dialog()!.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Slug is taken'])
    expect([...dialog()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Close'])
    // No button in the header that does nothing
    expect(button('Error')).toBeUndefined()

    await click('Close')
    expect(dialog()).toBeNull()
    expect(status()).toBe('PublishedUnsaved changes')
  })

  it("says that unpublishing failed", async () => {
    answer = refused('Not allowed', 403)
    await mount()
    await act(async () => { container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click() })
    await click('Unpublish')
    await vi.waitFor(() => expect(dialog()?.querySelector('h3')?.textContent).toBe("Couldn't unpublish"))
  })

  it('offers to try the same thing again when someone else changed the page at that moment', async () => {
    answer = refused('Someone else changed this page at the same moment, so nothing was saved. Please try again.', 409)
    await mount()
    await click('Edit')
    await vi.waitFor(() => expect(button('Save')!.disabled).toBe(false))
    await click('Publish')
    await vi.waitFor(() => expect(button('Try again')).toBeDefined())

    answer = () => Response.json({ doc: { _status: 'published' } })
    await click('Try again')
    await vi.waitFor(() => expect(status()).toBe('PublishedSaved'))
    expect(dialog()).toBeNull()
    const [first, second] = writes()
    expect(second).toEqual(first)
    expect(second).toMatchObject({ _status: 'published', puckData: { root: { props: { title: 'Edited' } } } })
  })
})
