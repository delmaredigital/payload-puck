// @vitest-environment happy-dom

/** Following a link in Preview must not cost the editor its unsaved changes. */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Config, Data } from '@puckeditor/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: 'en' }) }))
const { PreviewModal } = await import('../../src/editor/components/PreviewModal.js')

const onOwnClick = vi.fn((event: { preventDefault(): void }) => event.preventDefault())
const config = {
  components: {
    Link: { render: ({ href, rel }: { href: string; rel?: string }) => createElement('a', { href, rel, onClick: onOwnClick }, createElement('b', null, 'Go')) },
  },
} as unknown as Config

let root: Root
let container: HTMLDivElement
const onClose = vi.fn()

/** Clicks a link in Preview. Returns the link and whether the browser may follow it. */
async function follow(href: string, rel?: string) {
  const data = { content: [{ type: 'Link', props: { id: 'link', href, rel } }], root: { props: {} } } as Data
  await act(async () => {
    root.render(createElement(PreviewModal, { isOpen: true, onClose, config, data, hasUnsavedChanges: true, onOpenInNewTab: vi.fn() }))
  })
  const event = new MouseEvent('click', { bubbles: true, cancelable: true })
  const link = container.querySelector('a')!
  // Happy DOM would load the page; what matters here is whether the click was let through
  let followed = false
  const last = (e: Event) => { followed = !e.defaultPrevented; e.preventDefault() }
  window.addEventListener('click', last)
  await act(async () => { link.querySelector('b')!.dispatchEvent(event) })
  window.removeEventListener('click', last)
  return { link, followed: followed || !event.defaultPrevented }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  onOwnClick.mockImplementation((event) => event.preventDefault())
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

it.each(['/rooms', 'https://example.com/', '?page=2'])('opens %s in a new tab, without a question', async (href) => {
  const { link, followed } = await follow(href, 'nofollow')
  expect(followed).toBe(true)
  expect(link.target).toBe('_blank')
  expect(link.rel.split(' ').sort()).toEqual(['nofollow', 'noopener'])
  // The block's own handler could take this tab somewhere else
  expect(onOwnClick).not.toHaveBeenCalled()
  expect(document.body.textContent).not.toContain('Navigate')
  expect(onClose).not.toHaveBeenCalled()
})

it.each(['#prices', 'mailto:hello@example.com', 'tel:+15550100'])('leaves %s to the browser, in this tab', async (href) => {
  onOwnClick.mockImplementation(() => {})
  const { link, followed } = await follow(href)
  expect(followed).toBe(true)
  expect(link.target).toBe('')
})

it("does not follow an empty address, which would load the editor again", async () => {
  onOwnClick.mockImplementation(() => {})
  expect((await follow('')).followed).toBe(false)
})

it('follows no other kind of address', async () => {
  expect((await follow('data:text/html,hi')).followed).toBe(false)
})
