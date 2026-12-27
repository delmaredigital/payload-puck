// @vitest-environment happy-dom

/**
 * Editing and saving must not remount the editor (#49).
 *
 * Puck renders each override as a component, so an override with a new
 * identity is a new component type and React remounts everything under it:
 * the field being typed in loses focus and the canvas resets. The editor
 * rebuilt its overrides whenever the save state changed (unsaved changes,
 * saving, saved, status, error), so the first key typed after load or after
 * a save landed and focus then dropped to the page body.
 *
 * The real PuckEditor → PuckEditorImpl → Puck, with only the Next.js and
 * Payload admin hooks faked; `<Puck>` is wrapped to record the overrides it
 * is given.
 */

import { act, createElement, Fragment, lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useGetPuck, type Config } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const seen = vi.hoisted(() => ({ overrides: [] as Array<Record<string, unknown> | undefined> }))

vi.mock('next/dynamic', () => ({
  default: (load: () => Promise<ComponentType<any>>) => {
    const Lazy = lazy(() => load().then((component) => ({ default: component })))
    return (props: Record<string, unknown>) => createElement(Suspense, null, createElement(Lazy, props))
  },
}))
// One router object for every render, as Next's app-router `useRouter` returns:
// a fresh object each call would rebuild `handleBack` on every render
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: 'en' }), useAuth: () => ({ user: null }) }))
vi.mock('@puckeditor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@puckeditor/core')>()
  const { createElement } = await import('react')
  function Puck(props: Parameters<typeof actual.Puck>[0]) {
    seen.overrides.push(props.overrides as Record<string, unknown> | undefined)
    return createElement(actual.Puck, props)
  }
  return { ...actual, Puck: Object.assign(Puck, actual.Puck) }
})

const { PuckEditor } = await import('../../src/editor/PuckEditor.js')
const { PuckConfigProvider } = await import('../../src/views/PuckConfigContext.js')

const config: Config = { components: {} }
const initialData = { content: [], root: { props: { title: 'Home' } } }

let root: Root
let container: HTMLDivElement
let getPuck: ReturnType<typeof useGetPuck>
let mounts = 0

/** Mounted inside the host's `puck` override: counts mounts and holds a focusable input. */
function Probe() {
  getPuck = useGetPuck()
  useEffect(() => {
    mounts += 1
  }, [])
  return createElement('input', { 'data-probe': '' })
}

const overrides = { puck: ({ children }: { children: ReactNode }) => createElement(Fragment, null, createElement(Probe), children) }

const probe = () => document.querySelector<HTMLInputElement>('[data-probe]')
const header = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label)) ?? null

async function mount(props: Record<string, unknown> = {}) {
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData, config, overrides, ...props,
    }))
  })
  // The editor is loaded lazily; the first load in a busy run can take a while
  await vi.waitFor(() => expect(button('Save')).not.toBeNull(), { timeout: 10_000 })
  await vi.waitFor(() => expect(getPuck).toBeDefined(), { timeout: 10_000 })
}

/** An edit, as a typed key in a root field would make it. */
function edit(title: string) {
  act(() => {
    getPuck().dispatch({ type: 'replaceRoot', root: { props: { title } } })
  })
}

/** Distinct values of one override (or the whole object) handed to Puck so far. */
const distinct = (key?: string) => new Set(seen.overrides.map((o) => (key ? o?.[key] : o))).size

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
  seen.overrides = []
  mounts = 0
  getPuck = undefined as unknown as typeof getPuck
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

describe('PuckEditor keeps its overrides across save-state changes', { timeout: 30_000 }, () => {
  it('an edit marks the page unsaved without remounting the editor or moving focus', async () => {
    await mount()
    act(() => probe()!.focus())
    expect(document.activeElement).toBe(probe())
    const mountsBefore = mounts

    edit('Changed')

    // The header still follows the save state
    await vi.waitFor(() => expect(header()).toContain('Unsaved'))
    expect(document.activeElement).toBe(probe())
    expect(mounts).toBe(mountsBefore)
    // One overrides object from load through the edit
    expect(distinct()).toBe(1)
    expect(distinct('puck')).toBe(1)
    expect(distinct('headerActions')).toBe(1)
    expect(distinct('iframe')).toBe(1)
  })

  it('saving shows Saved without remounting the editor', async () => {
    await mount()
    edit('Changed')
    await vi.waitFor(() => expect(header()).toContain('Unsaved'))
    const mountsBefore = mounts

    await act(async () => button('Save')!.click())

    await vi.waitFor(() => expect(header()).toContain('Saved'))
    expect(header()).not.toContain('Unsaved')
    expect(mounts).toBe(mountsBefore)
    expect(distinct()).toBe(1)
    expect(distinct('puck')).toBe(1)

    // Typing again after the save keeps focus too
    act(() => probe()!.focus())
    edit('Changed again')
    await vi.waitFor(() => expect(header()).toContain('Unsaved'))
    expect(document.activeElement).toBe(probe())
    expect(mounts).toBe(mountsBefore)
  })

  it('a failed save shows its error in the header, and dismissing it clears it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'boom' }), { status: 500 })))
    await mount()
    edit('Changed')
    await vi.waitFor(() => expect(header()).toContain('Unsaved'))
    const mountsBefore = mounts

    await act(async () => button('Save')!.click())

    await vi.waitFor(() => expect(header()).toContain('boom'))
    expect(mounts).toBe(mountsBefore)
    expect(distinct()).toBe(1)

    act(() => button('Close')!.click())

    await vi.waitFor(() => expect(header()).not.toContain('boom'))
  })

  it('Back still asks before leaving unsaved changes', async () => {
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    await mount()
    edit('Changed')
    await vi.waitFor(() => expect(header()).toContain('Unsaved'))

    act(() => button('Back')!.click())

    expect(confirm).toHaveBeenCalledTimes(1)
    // The answer was no, so it stays
    expect(router.back).not.toHaveBeenCalled()
  })

  describe('the light and dark preview', () => {
    const layouts = [
      { value: 'default', label: 'Default' },
      { value: 'night', label: 'Night', editorDarkMode: true, editorBackground: '#111827' },
    ]
    const pressed = (mode: 'Light' | 'Dark') =>
      document.querySelector(`[aria-label="${mode} mode preview"]`)?.getAttribute('aria-pressed')
    const choose = (mode: 'Light' | 'Dark') =>
      act(() => document.querySelector<HTMLButtonElement>(`[aria-label="${mode} mode preview"]`)!.click())
    const setLayout = (pageLayout: string) =>
      act(() => {
        getPuck().dispatch({ type: 'replaceRoot', root: { props: { title: 'Home', pageLayout } as never } })
      })

    it('follows the layout until someone chooses, without remounting the editor', async () => {
      await mount({ layouts })
      const mountsBefore = mounts
      expect(pressed('Dark')).toBe('false')

      setLayout('night')
      expect(pressed('Dark')).toBe('true')
      setLayout('default')
      expect(pressed('Dark')).toBe('false')

      choose('Dark')
      expect(pressed('Dark')).toBe('true')
      choose('Light')
      setLayout('night')
      expect(pressed('Dark')).toBe('false')

      expect(mounts).toBe(mountsBefore)
      expect(distinct()).toBe(1)
      expect(distinct('iframe')).toBe(1)
    })

    it("loads the chosen layout's own CSS, also what only the provider's layouts have", async () => {
      const canvasCss = () => {
        const doc = document.querySelector<HTMLIFrameElement>('#preview-frame')?.contentDocument
        return [...(doc?.body.querySelectorAll('style') ?? [])].map((style) => style.textContent).join('\n')
      }
      await act(async () => {
        root.render(createElement(PuckConfigProvider, {
          config,
          layouts: [{ ...layouts[0], editorCss: '.day {}' }, { ...layouts[1], editorCss: '.night {}' }],
          children: createElement(PuckEditor, {
            pageId: '1', pageTitle: 'Home', pageSlug: 'home', initialData, config, overrides, editorCss: '.site {}',
            // As the plugin's own option has them: no more than a name
            layouts: [{ value: 'default', label: 'Default' }, { value: 'night', label: 'Night' }],
          }),
        }))
      })
      await vi.waitFor(() => expect(canvasCss()).toBe('.site {}\n.day {}'), { timeout: 10_000 })
      const mountsBefore = mounts
      setLayout('night')
      await vi.waitFor(() => expect(canvasCss()).toBe('.site {}\n.night {}'))
      expect(pressed('Dark')).toBe('true')
      expect(mounts).toBe(mountsBefore)
    })

    it('starts light in a dark layout with initialPreviewDarkMode={false}', async () => {
      await mount({
        layouts,
        initialData: { content: [], root: { props: { title: 'Home', pageLayout: 'night' } } },
        initialPreviewDarkMode: false,
      })
      expect(pressed('Dark')).toBe('false')
    })

    it('has no toggle with showPreviewDarkModeToggle={false}', async () => {
      await mount({ layouts, showPreviewDarkModeToggle: false })
      expect(pressed('Dark')).toBeUndefined()
    })
  })
})
