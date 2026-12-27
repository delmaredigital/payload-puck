// @vitest-environment happy-dom

/** Following a link in Preview must not cost the editor its unsaved changes. */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Config, Data } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: 'en' }) }))
const { PreviewModal } = await import('../../src/editor/components/PreviewModal.js')
const { frameLoaded, previewPage } = await import('../helpers/previewFrame.js')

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
async function follow(href: string, rel?: string, prepare?: (page: Document) => void) {
  const data = { content: [{ type: 'Link', props: { id: 'link', href, rel } }], root: { props: {} } } as Data
  await act(async () => {
    root.render(createElement(PreviewModal, { isOpen: true, onClose, config, data, hasUnsavedChanges: true, onOpenInNewTab: vi.fn() }))
  })
  await frameLoaded()
  const page = previewPage()
  prepare?.(page)
  const event = new MouseEvent('click', { bubbles: true, cancelable: true })
  const link = page.querySelector('a')!
  // Happy DOM would load the page; what matters here is whether the click was let through
  let followed = false
  const last = (e: Event) => { followed = !e.defaultPrevented; if (followed) e.preventDefault() }
  page.addEventListener('click', last)
  await act(async () => { link.querySelector('b')!.dispatchEvent(event) })
  page.removeEventListener('click', last)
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

it.each(['mailto:hello@example.com', 'tel:+15550100'])('leaves %s to the browser, in this tab', async (href) => {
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

/** In the frame, `#prices` is an address of the admin: the browser would load the editor there. */
describe('a place on the page', () => {
  const scrolled = vi.fn()
  async function followTo(href: string, target: string) {
    onOwnClick.mockImplementation(() => {})
    const { followed } = await follow(href, undefined, (page) => {
      page.defaultView!.scrollTo = scrolled as never
      const place = page.createElement('div')
      place.innerHTML = target
      ;(place.firstElementChild as HTMLElement).scrollIntoView = () => scrolled(target)
      page.body.append(place)
    })
    expect(followed).toBe(false)
    await frameLoaded()
  }

  it.each([
    ['#prices', '<h2 id="prices"></h2>'],
    ['#caf%C3%A9', '<h2 id="café"></h2>'],
    ['#old', '<a name="old"></a>'],
  ])('%s is scrolled to', async (href, target) => {
    await followTo(href, target)
    expect(scrolled).toHaveBeenCalledExactlyOnceWith(target)
    // Its block still hears of the click
    expect(onOwnClick).toHaveBeenCalledOnce()
  })

  it.each([['#', 1], ['#top', 1], ['#missing', 0]])('%s without a target', async (href, times) => {
    await followTo(href, '<p></p>')
    expect(scrolled).toHaveBeenCalledTimes(times)
  })
})

it('leaves the page where it is when the block handles the click, as a tab does', async () => {
  const scrollTo = vi.fn()
  const { followed } = await follow('#top', undefined, (page) => { page.defaultView!.scrollTo = scrollTo as never })
  await frameLoaded()
  expect(followed).toBe(false)
  expect(onOwnClick).toHaveBeenCalledOnce()
  expect(scrollTo).not.toHaveBeenCalled()
})
