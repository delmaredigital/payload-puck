// @vitest-environment happy-dom

/**
 * The header's status badge follows a restore from the History panel, through
 * the real editor: PuckEditor → PuckEditorImpl → VersionHistoryPanel, rendered
 * by Puck. Only the Next.js and Payload admin hooks and `fetch` are faked.
 */

import { act, createElement, lazy, Suspense, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createUsePuck, type Config } from '@puckeditor/core'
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

/** Header button that edits the page, so that Save (disabled while clean) enables */
function EditTitle() {
  const dispatch = usePuck((state) => state.dispatch)
  return createElement('button', { type: 'button', onClick: () => dispatch({ type: 'setData', data: page('Edited') }) }, 'Edit')
}
const page = (title: string) => ({ content: [], root: { props: { title } } })
const version = (id: string, title: string, _status: string) =>
  ({ id, version: { title, _status }, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' })

let root: Root
let container: HTMLDivElement
let restoredStatus: 'draft' | 'published'

/** The page's status in the header, without what it says about saving */
const status = () => container.querySelector('[data-payload-puck-status]')?.firstElementChild?.textContent
const rows = () => [...container.querySelectorAll('[data-payload-puck-version]')]
const button = (label: string) => [...container.querySelectorAll('button')].find((element) => element.textContent?.trim() === label)

async function offersUnpublish() {
  const menu = () => container.querySelector<HTMLElement>('[aria-label="More actions"]')!
  await act(async () => { menu().click() })
  const offered = [...document.querySelectorAll('[data-puck-rte-menu] button')].some((element) => element.textContent === 'Unpublish')
  await act(async () => { menu().click() })
  return offered
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('confirm', () => true)
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === 'POST'
    ? { doc: { puckData: page('Restored'), _status: restoredStatus } }
    : { docs: [version('2', 'Now', 'published'), version('1', 'Before', 'draft')] })))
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
  // The live page stays when a version comes back as a draft, so it can still be unpublished
  { opened: 'published', restored: 'draft', badge: 'Unpublished changes' },
  { opened: 'draft', restored: 'published', badge: 'Published' },
] as const)('says $badge after restoring a $restored version of a page opened as $opened', async ({ opened, restored, badge }) => {
  restoredStatus = restored
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: opened,
    }))
  })
  // The editor loads lazily, which can take over a second on a busy machine.
  await vi.waitFor(() => expect(button('Restore')).toBeDefined(), { timeout: 4000 })
  expect(await offersUnpublish()).toBe(opened === 'published')

  await act(async () => { button('Restore')!.click() })

  await vi.waitFor(() => expect(status()).toBe(badge))
  expect(await offersUnpublish()).toBe(true)
})

it.each([
  { initialPublished: true, badge: 'Unpublished changes' },
  { initialPublished: false, badge: 'Draft' },
])('says $badge for a draft when the live page is public: $initialPublished', async ({ initialPublished, badge }) => {
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: 'draft', initialPublished,
    }))
  })
  await vi.waitFor(() => expect(status()).toBe(badge), { timeout: 4000 })
  expect(await offersUnpublish()).toBe(initialPublished)
})

it('knows that a page is live after restoring a published version, when a draft is saved next', async () => {
  restoredStatus = 'published'
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: 'draft', headerActionsStart: createElement(EditTitle),
    }))
  })
  await vi.waitFor(() => expect(button('Restore')).toBeDefined(), { timeout: 4000 })
  await act(async () => { button('Restore')!.click() })
  await vi.waitFor(() => expect(status()).toBe('Published'))

  await act(async () => { button('Edit')!.click() })
  await vi.waitFor(() => expect(button('Save')!.disabled).toBe(false))
  await act(async () => { button('Save')!.click() })
  await vi.waitFor(() => expect(status()).toBe('Unpublished changes'))
})

it('lists the version that a save just made', async () => {
  const saved = [version('1', 'Before', 'draft')]
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') saved.unshift(version('2', 'Just saved', 'draft'))
    return Response.json(url.includes('/versions') ? { docs: [...saved] } : { doc: {} })
  }))
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: 'draft', headerActionsStart: createElement(EditTitle),
    }))
  })
  await vi.waitFor(() => expect(rows()).toHaveLength(1), { timeout: 4000 })
  await act(async () => { button('Edit')!.click() })
  await vi.waitFor(() => expect(button('Save')!.disabled).toBe(false))
  await act(async () => { button('Save')!.click() })
  await vi.waitFor(() => expect(rows()).toHaveLength(2))
  expect(rows()[0].textContent).toMatch(/Current$/)
})

it('keeps the list in place while it loads again, and when that fails', async () => {
  let answerVersions = async () => Response.json({ docs: [version('2', 'Home', 'published'), version('1', 'Home', 'draft')] })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/versions') ? answerVersions() : Response.json({ doc: {} }))))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: 'draft', headerActionsStart: createElement(EditTitle),
    }))
  })
  await vi.waitFor(() => expect(rows()).toHaveLength(2), { timeout: 4000 })
  // Date and time, then the status in words; the title is the page's own
  expect(rows()[0].textContent).toMatch(/2026.*:00.*PublishedCurrent$/)
  expect(rows()[1].textContent).toMatch(/2026.*:00.*DraftRestore$/)

  const loads = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/versions')).length
  const before = loads()
  let fail = () => {}
  answerVersions = () => new Promise((_, reject) => { fail = () => reject(new Error('Offline')) })
  await act(async () => { button('Edit')!.click() })
  await vi.waitFor(() => expect(button('Save')!.disabled).toBe(false))
  await act(async () => { button('Save')!.click() })
  await vi.waitFor(() => expect(loads()).toBe(before + 1))
  expect(rows()).toHaveLength(2)
  expect(container.textContent).not.toContain('Loading versions')

  await act(async () => fail())
  expect(container.textContent).toContain('Offline')
  expect(rows()).toHaveLength(2)
})

it('goes back to the restored version with Undo after the next edit', async () => {
  restoredStatus = 'draft'
  let history!: { back: () => void }
  let title: unknown
  let edit!: (title: string) => void
  function Probe() {
    const dispatch = usePuck((state) => state.dispatch)
    history = usePuck((state) => state.history)
    title = usePuck((state) => state.appState.data.root.props?.title)
    edit = (value) => dispatch({ type: 'replaceRoot', root: { props: { title: value } } })
    return null
  }
  // Puck adds to its history a moment after each change
  const recorded = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: 'draft', headerActionsStart: createElement(Probe),
    }))
  })
  await vi.waitFor(() => expect(button('Restore')).toBeDefined(), { timeout: 4000 })
  await act(async () => edit('Before the restore'))
  await recorded()
  await act(async () => { button('Restore')!.click() })
  await vi.waitFor(() => expect(title).toBe('Restored'))
  await recorded()
  await act(async () => edit('After the restore'))
  await recorded()

  await act(async () => history.back())
  expect(title).toBe('Restored')
  await act(async () => history.back())
  expect(title).toBe('Before the restore')
})

it('shows an empty page, and not the one from before, when the version has nothing in this language', async () => {
  const text = (value: string) => ({ content: [{ type: 'Text', props: { id: 'text', value } }], root: { props: { title: 'Now' } } })
  const saved: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { saved.push(String(init.body)); return Response.json({ doc: { _status: 'draft' } }) }
    return Response.json(init?.method === 'POST'
      ? { doc: { title: 'Before', slug: 'home', puckData: null, _status: 'draft' }, languages: { states: { en: 'empty', de: 'published' }, isPublic: true } }
      : { docs: [version('2', 'Now', 'draft'), version('1', 'Before', 'draft')] })
  }))
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: text('Old blocks'), initialStatus: 'draft', initialPublished: true,
      config: { components: { Text: { fields: { value: { type: 'text' } }, render: ({ value }: any) => createElement('p', null, value) } } } as Config,
      languages: [{ code: 'en', label: 'English', state: 'draft' }, { code: 'de', label: 'Deutsch', state: 'published' }],
    }))
  })
  await vi.waitFor(() => expect(button('Restore')).toBeDefined(), { timeout: 4000 })
  await act(async () => { button('Restore')!.click() })
  await vi.waitFor(() => expect(status()).toBe('No content yet'))
  await act(async () => { button('Save')!.click() })
  await vi.waitFor(() => expect(saved).toHaveLength(1))
  expect(JSON.parse(saved[0]!).puckData).toMatchObject({ content: [], root: { props: { title: 'Before' } } })
})

it('keeps the title of the document over the one stored with the blocks', async () => {
  const saved: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { saved.push(String(init.body)); return Response.json({ doc: { _status: 'draft' } }) }
    return Response.json(init?.method === 'POST'
      ? { doc: { title: 'Titre', slug: 'home', puckData: page('Willkommen'), _status: 'draft' }, languages: { states: { en: 'empty', de: 'published' }, contentFrom: 'de', isPublic: true } }
      : { docs: [version('2', 'Now', 'draft'), version('1', 'Before', 'draft')] })
  }))
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData: page('Now'), config, initialStatus: 'draft', initialPublished: true,
      languages: [{ code: 'en', label: 'English', state: 'draft' }, { code: 'de', label: 'Deutsch', state: 'published' }],
    }))
  })
  await vi.waitFor(() => expect(button('Restore')).toBeDefined(), { timeout: 4000 })
  await act(async () => { button('Restore')!.click() })
  await vi.waitFor(() => expect(status()).toBe('No content yet'))
  expect(document.querySelector('[data-payload-puck-borrowed-content]')!.textContent).toContain('the content in Deutsch')
  await act(async () => { button('Save')!.click() })
  await vi.waitFor(() => expect(saved).toHaveLength(1))
  expect(JSON.parse(saved[0]!)).toMatchObject({ title: 'Titre', puckData: { root: { props: { title: 'Titre' } } } })
})
