// @vitest-environment happy-dom

/**
 * The language menu in the header, and the notice about another language's content,
 * through the real editor. Only the Next.js and Payload admin hooks and `fetch` are faked.
 */

import { act, createElement, lazy, Suspense, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createUsePuck, type Config, type Data } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/dynamic', () => ({
  default: (load: () => Promise<ComponentType<any>>) => {
    const Lazy = lazy(() => load().then((component) => ({ default: component })))
    return (props: Record<string, unknown>) => createElement(Suspense, null, createElement(Lazy, props))
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }))
vi.mock('@payloadcms/ui', () => ({ useLocale: () => adminLocale, useAuth: () => ({ user: null }) }))

let adminLocale: { code?: string } = { code: 'fr' }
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
const menuButton = () => container.querySelector<HTMLButtonElement>('header button[aria-label^="Language:"]')
const openMenu = () => act(async () => { menuButton()!.click() })
const entries = () => [...document.querySelectorAll('[data-payload-puck-languages] button')].map((entry) => [...entry.querySelectorAll('span')].map((part) => part.textContent))
const addresses = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([url]) => String(url))
const openMore = () => act(async () => { container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click() })
const notice = () => document.querySelector('[data-payload-puck-borrowed-content]')
const languages = (de: string, fr: string, en: string) => [{ code: 'de', label: 'Deutsch', state: de }, { code: 'fr', label: 'Français', state: fr }, { code: 'en', label: 'English', state: en }]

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
  adminLocale = { code: 'fr' }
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

describe('the language menu', () => {
  it('shows the language being edited, and what there is in each', async () => {
    await mount({ languages: languages('changed', 'draft', 'empty') })
    expect(menuButton()!.textContent).toBe('FR')
    expect(menuButton()!.getAttribute('aria-label')).toBe('Language: Français')
    await openMenu()
    expect(entries()).toEqual([['Deutsch', 'Unpublished changes'], ['Français', 'Draft'], ['English', 'No content yet']])
    expect(document.querySelector('[data-payload-puck-languages] [aria-current]')!.textContent).toContain('Français')
  })

  it('is not there without a choice', async () => {
    await mount()
    expect(menuButton()).toBeNull()
    await mount({ languages: languages('published', 'published', 'published').slice(0, 1), pageId: '2' })
    expect(menuButton()).toBeNull()
  })

  it('opens the same page in another language, and keeps the rest of the address', async () => {
    window.history.replaceState(null, '', '/admin/puck-editor/pages/1?locale=fr&tab=seo')
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    await mount({ languages: languages('published', 'draft', 'empty') })
    await openMenu()
    await act(async () => { document.querySelector<HTMLElement>('[data-payload-puck-languages] [lang="fr"]')!.click() })
    expect(assign).not.toHaveBeenCalled()
    await openMenu()
    await act(async () => { document.querySelector<HTMLElement>('[data-payload-puck-languages] [lang="de"]')!.click() })
    const opened = new URL(assign.mock.calls[0]![0] as string)
    expect(opened.pathname + opened.search).toBe('/admin/puck-editor/pages/1?locale=de&tab=seo')
  })

  it('takes what there is now from the answer to a save', async () => {
    await mount({ initialStatus: 'draft', initialPublished: true, languages: languages('published', 'empty', 'draft') })
    // The page is public in German, so it can be taken offline, but this language never was.
    expect(status()).toBe('No content yet')
    answer = () => Response.json({ doc: { _status: 'draft' }, languages: { states: { de: 'changed', fr: 'draft', en: 'draft' }, isPublic: true } })
    await click('Edit')
    await click('Save')
    await vi.waitFor(() => expect(status()).toBe('DraftSaved'))
    await openMenu()
    expect(entries().map(([, state]) => state)).toEqual(['Unpublished changes', 'Draft', 'Draft'])
  })

  it.each([
    ['Save', 'published', 'Unpublished changes'],
    ['Save', 'empty', 'Draft'],
    ['Publish', 'draft', 'Published'],
  ])('changes only this language when an endpoint says nothing about them: %s, %s', async (action, before, after) => {
    await mount({ initialStatus: 'draft', languages: languages('draft', before, 'empty') })
    await click('Edit')
    await click(action)
    await vi.waitFor(() => expect(status()).toBe(`${after}Saved`))
    await openMenu()
    expect(entries().map(([, state]) => state)).toEqual(['Draft', after, 'No content yet'])
  })

  it('has no public language left after Unpublish, which names those it takes offline', async () => {
    const ask = vi.fn((_: string) => true)
    vi.stubGlobal('confirm', ask)
    await mount({ languages: languages('published', 'changed', 'empty') })
    await act(async () => { container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click() })
    await click('Unpublish')
    expect(ask.mock.calls[0]![0]).toContain('in every language (Deutsch, Français)')
    await vi.waitFor(() => expect(status()).toBe('DraftSaved'))
    await openMenu()
    expect(entries().map(([, state]) => state)).toEqual(['Draft', 'Draft', 'No content yet'])
  })
})

describe('blocks this language lacks', () => {
  const text = (id: string, said = `${id} de`) => ({ type: 'Text', props: { id, said } })
  const fields = { said: { type: 'text' as const } }
  const resolveData = vi.fn((data: any) => data)
  const blocks: Config = { components: {
    Text: { fields, render: ({ id, said }: any) => createElement('p', { id }, said) },
    Fixed: { fields, permissions: { insert: false }, render: () => createElement('p') },
    Picky: { fields: {}, blockClipboard: { canPaste: () => 'Not here' }, render: () => createElement('p') },
    Looked: { fields, resolveData, render: () => createElement('p') },
  } } as Config
  let shown: Data
  let undo: () => void
  let selected: unknown
  function Watch() {
    shown = usePuck((state) => state.appState.data)
    undo = usePuck((state) => state.history.back)
    selected = usePuck((state) => state.selectedItem?.props.id)
    return null
  }
  const lacking = (more: object[] = [], count = 1) => ({
    config: blocks, headerActionsEnd: createElement(Watch), initialStatus: 'draft',
    initialData: { content: [text('a', 'a fr'), text('b', 'b fr')], root: { props: { title: 'Now' } } },
    languages: [
      { code: 'de', label: 'Deutsch', state: 'published' },
      { code: 'fr', label: 'Français', state: 'draft', missing: { count, from: 'de' } },
      { code: 'en', label: 'English', state: 'draft', missing: { count: 2, from: 'de' } },
    ],
    newBlocks: [{ blocks: [text('new')], order: ['a', 'new', 'b'] }, ...more],
  })
  const ids = () => shown.content.map(({ props }) => props.id)
  const addButton = () => document.querySelector<HTMLButtonElement>('[data-payload-puck-add-blocks]')
  const add = () => act(async () => { addButton()!.click() })

  it('are counted for the others, and offered for the one being edited', async () => {
    await mount(lacking())
    await openMenu()
    expect(entries()).toEqual([['Deutsch', 'Published'], ['Français', 'Draft'], ['English', 'Draft2 blocks only in Deutsch'], ['Add 1 block from DeutschYour translations stay as they are', 'Your translations stay as they are']])
    expect(addButton()!.textContent).toBe('Add 1 block from DeutschYour translations stay as they are')
  })

  it('are added in one step that can be undone, and stored only by a save', async () => {
    await mount(lacking([{ blocks: [text('last')], order: ['a', 'new', 'b', 'last'] }], 2))
    await openMenu()
    expect(addButton()!.textContent).toBe('Add 2 blocks from DeutschYour translations stay as they are')
    await add()
    expect(shown.content.map(({ props }) => props.said)).toEqual(['a fr', 'new de', 'b fr', 'last de'])
    expect(selected).toBe('new')
    expect(document.querySelector('[data-payload-puck-languages]')).toBeNull()
    expect(status()).toBe('DraftUnsaved changes')
    expect(addresses()).toEqual([])
    await openMenu()
    expect(addButton()).toBeNull()

    // Puck records a change a moment after it
    await act(async () => { await new Promise((done) => setTimeout(done, 400)) })
    await act(async () => { undo() })
    expect(ids()).toEqual(['a', 'b'])
    expect(addButton()).not.toBeNull()
  })

  it('look up their data like a block that is pasted', async () => {
    resolveData.mockClear()
    await mount({ ...lacking(), newBlocks: [{ blocks: [{ type: 'Looked', props: { id: 'looked' } }], order: ['a', 'looked'] }] })
    await openMenu()
    await add()
    await vi.waitFor(() => expect(resolveData).toHaveBeenCalledWith(expect.objectContaining({ props: expect.objectContaining({ id: 'looked' }) }), expect.objectContaining({ trigger: 'insert' })))
  })

  it('are left out where they could not be pasted either', async () => {
    const order = ['a']
    await mount({ ...lacking(), newBlocks: [
      { blocks: [{ type: 'Gone', props: { id: '1' } }], order }, { blocks: [{ type: 'Fixed', props: { id: '2' } }], order }, { blocks: [{ type: 'Picky', props: { id: '3' } }], order },
      { blocks: [text('4')], order, parent: 'gone', slot: 'content' }, { blocks: [text('5')], order, parent: 'a', slot: 'said' },
    ] })
    await openMenu()
    expect(addButton()).toBeNull()
  })

  it('follow the answer to a save', async () => {
    await mount({ ...lacking(), newBlocks: undefined, languages: languages('published', 'draft', 'draft') })
    await openMenu()
    expect(addButton()).toBeNull()
    await act(async () => { menuButton()!.click() })
    answer = () => Response.json({ doc: { _status: 'draft' }, languages: {
      states: { de: 'published', fr: 'draft', en: 'draft' }, isPublic: true, missing: { fr: { count: 1, from: 'de' } }, newBlocks: lacking().newBlocks,
    } })
    await click('Edit')
    await click('Save')
    await vi.waitFor(() => expect(status()).toBe('DraftSaved'))
    await openMenu()
    expect(addButton()!.textContent).toBe('Add 1 block from DeutschYour translations stay as they are')
  })
})

describe('what someone else did meanwhile', () => {
  it('shows after a save: the page is public now, and can be taken offline', async () => {
    await mount({ initialStatus: 'draft', languages: languages('draft', 'draft', 'empty') })
    answer = () => Response.json({ doc: { _status: 'draft' }, languages: { states: { de: 'published', fr: 'draft', en: 'empty' }, isPublic: true } })
    await click('Edit')
    await click('Save')
    await vi.waitFor(() => expect(status()).toBe('DraftSaved'))
    await openMore()
    expect(button('Unpublish')).toBeDefined()
  })

  it('shows after an unpublish', async () => {
    await mount({ languages: languages('published', 'published', 'empty') })
    answer = () => Response.json({ published: false, unpublished: true, languages: { states: { de: 'draft', fr: 'draft', en: 'draft' }, isPublic: false } })
    await openMore()
    await click('Unpublish')
    await vi.waitFor(() => expect(status()).toBe('DraftSaved'))
    await openMenu()
    expect(entries().map(([, state]) => state)).toEqual(['Draft', 'Draft', 'Draft'])
  })
})

describe('outside the Payload admin', () => {
  it('saves in the language it was given', async () => {
    adminLocale = {}
    await mount({ initialStatus: 'draft', locale: 'fr', languages: languages('draft', 'draft', 'empty') })
    expect(menuButton()!.textContent).toBe('FR')
    await click('Edit')
    await click('Save')
    await vi.waitFor(() => expect(addresses()).toEqual(['/api/puck/pages/1?locale=fr']))
  })

  it('has no menu while the language is unknown', async () => {
    adminLocale = {}
    await mount({ initialStatus: 'draft', languages: languages('draft', 'draft', 'empty') })
    expect(menuButton()).toBeNull()
  })
})

describe('the notice about content in another language', () => {
  const borrowed = { initialStatus: 'draft', initialPublished: true, languages: languages('published', 'empty', 'draft'), contentFrom: 'de' }

  it('says whose it is until it is stored for this one', async () => {
    await mount(borrowed)
    expect(notice()!.textContent).toContain('There is no content in Français yet. You see the content in Deutsch, and saving stores it for Français.')
    await click('Edit')
    expect(notice()).not.toBeNull()
    await click('Save')
    await vi.waitFor(() => expect(notice()).toBeNull())
  })

  it('can be saved as it is, because nothing is stored yet', async () => {
    await mount(borrowed)
    expect(button('Save')!.disabled).toBe(false)
    await click('Save')
    await vi.waitFor(() => expect(status()).toBe('DraftSaved'))
    expect(button('Save')!.disabled).toBe(true)
  })

  it('stays after an unpublish, which stores nothing', async () => {
    await mount(borrowed)
    await openMore()
    await click('Unpublish')
    await vi.waitFor(() => expect(addresses()).toEqual(['/api/puck/pages/1?locale=fr']))
    expect(notice()).not.toBeNull()
  })

  it('and can be saved without drafts, where a page has no status', async () => {
    await mount({ ...borrowed, initialStatus: undefined, initialPublished: false })
    expect(status()).toBe('No content yet')
    expect(button('Save')!.disabled).toBe(false)
  })

  it('can be closed', async () => {
    await mount(borrowed)
    await click('OK')
    expect(notice()).toBeNull()
  })

  it('is not there when nothing is borrowed', async () => {
    await mount({ ...borrowed, contentFrom: undefined })
    expect(notice()).toBeNull()
  })
})
