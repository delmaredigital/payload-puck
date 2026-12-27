// @vitest-environment happy-dom

/** Preview shows the page in a document of its own, light or dark like the canvas (#91). */

import { act, createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import type { Config, Data } from '@puckeditor/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePuckPreviewTheme } from '../../src/editor/components/IframeWrapper.js'
import { previewLoaders } from '../../src/editor/integration.js'
import { PreviewModal, type PreviewModalProps } from '../../src/editor/components/PreviewModal.js'
import { frameLoaded, previewPage } from '../helpers/previewFrame.js'

function Theme() {
  return createElement('p', null, String(usePuckPreviewTheme()))
}
const config = { components: { Theme: { render: () => createElement(Theme) } } } as unknown as Config
const page = (props: Record<string, unknown> = {}) =>
  ({ content: [{ type: 'Theme', props: { id: 't' } }], root: { props } }) as unknown as Data
const layouts = [
  { value: 'default', label: 'Default', editorCss: '.default {}' },
  { value: 'night', label: 'Night', editorDarkMode: true, editorBackground: '#111827', editorCss: '.night {}', dataAttributes: { 'data-night': '' } },
]
let root: Root
const onClose = vi.fn()
const show = async (props: Partial<PreviewModalProps> = {}) => {
  await act(async () => root.render(createElement(PreviewModal, { isOpen: true, onClose, config, data: page(), ...props })))
  await frameLoaded()
}
const theme = () => previewPage().documentElement.dataset.theme
const css = () => [...previewPage().body.querySelectorAll('style')].map((style) => style.textContent).join('')

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  onClose.mockClear()
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('has the mode it is given, also for blocks, and leaves the admin alone', async () => {
  const admin = document.head.innerHTML
  await show({ isDarkMode: true, editorCss: 'body { color: red }' })
  expect(theme()).toBe('dark')
  expect(previewPage().querySelector('p')?.textContent).toBe('true')
  expect(css()).toContain('body { color: red }')
  expect(document.head.innerHTML).toBe(admin)
  expect(document.documentElement.dataset.theme).toBeUndefined()

  await show({ isDarkMode: false })
  expect(theme()).toBe('light')
  expect(previewPage().querySelector('p')?.textContent).toBe('false')
})

it("follows the page's layout, with its CSS, and takes another layoutKey", async () => {
  await show({ layouts, data: page({ pageLayout: 'night' }) })
  expect(theme()).toBe('dark')
  expect(css()).toContain('.night')
  expect(css()).not.toContain('.default')

  await show({ layouts, layoutKey: 'look', data: page({ look: 'night', pageLayout: 'default' }) })
  expect(theme()).toBe('dark')
  expect(previewPage().querySelector('[data-night]')).not.toBeNull()
})

it("paints the layout's background, but not under a page background", async () => {
  await show({ layouts, data: page({ pageLayout: 'night' }) })
  expect(previewPage().body.style.background).toContain('#111827')
  await show({ layouts, data: page({ pageLayout: 'night', pageBackground: { type: 'solid', solid: { hex: '#ffffff', opacity: 50 } } }) })
  expect(previewPage().body.style.background).toBe('')
})

it('closes with Escape pressed on the page, unless a block used it', async () => {
  await show()
  const press = (prevented = false) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    if (prevented) event.preventDefault()
    previewPage().body.dispatchEvent(event)
  }
  press(true)
  expect(onClose).not.toHaveBeenCalled()
  press()
  expect(onClose).toHaveBeenCalledOnce()
})

it('gives focus back to where it was', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  await show()
  expect(document.activeElement?.textContent).toBe('Close preview')
  await show({ isOpen: false })
  expect(document.activeElement).toBe(opener)
})

it('keeps the layout background when the page background is none, or a picture that was never chosen', async () => {
  for (const pageBackground of [{ type: 'none' }, { type: 'image', image: { media: null } }]) {
    await show({ layouts, data: page({ pageLayout: 'night', pageBackground }) })
    expect(previewPage().body.style.background).toContain('#111827')
  }
})

it('renders the layout whose colors it shows, for an empty or unknown one', async () => {
  const night = () => [theme(), !!previewPage().querySelector('[data-night]')]
  // An old value under the default key
  await show({ layouts, layoutKey: 'look', data: page({ pageLayout: 'night' }) })
  expect(night()).toEqual(['light', false])
  // No default layout: PageRenderer takes the first
  await show({ layouts: [layouts[1]], data: page({ pageLayout: 'default' }) })
  expect(night()).toEqual(['dark', true])
  await show({ layouts: [layouts[1]], data: page({ pageLayout: 'gone' }) })
  expect(night()).toEqual(['light', false])
  await show({ layouts: [layouts[1]], data: page() })
  expect(night()).toEqual(['light', false])
})

it('puts the focus on Close when the frame that had it goes away', async () => {
  await show()
  document.querySelector('iframe')!.focus()
  expect(document.activeElement?.tagName).toBe('IFRAME')
  // A loader that never answers takes the place of the page
  await show({ config: { ...config, [previewLoaders]: [{ load: () => new Promise(() => {}) }] } as never })
  expect(document.querySelector('iframe')).toBeNull()
  expect(document.activeElement?.textContent).toBe('Close preview')
})

it('closes with Escape when that key press also renders the editor again', async () => {
  // Puck's own key listener comes first and does this, with a new onClose each time
  const latest = vi.fn()
  const renderAgain = () => flushSync(() => root.render(
    createElement(PreviewModal, { isOpen: true, onClose: () => latest(), config, data: page() })))
  document.addEventListener('keydown', renderAgain)
  await show()
  await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  document.removeEventListener('keydown', renderAgain)
  expect(latest).toHaveBeenCalledOnce()
})
