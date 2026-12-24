// @vitest-environment happy-dom

/** The Card's picture is chosen like the Image block's, and stored cards keep theirs. */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ComponentConfig, CustomField } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardConfig } from '../../src/components/interactive/Card.js'
import { MediaField } from '../../src/fields/MediaField.js'

const field = (CardConfig as ComponentConfig).fields!.image as CustomField<unknown>

let root: Root
let container: HTMLDivElement
let onChange: ReturnType<typeof vi.fn<(value: unknown) => void>>

const button = (label: string) => [...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === label)
const click = (label: string) => act(async () => { button(label)!.click() })

/** Types into a controlled input, as React sees it */
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function show(value: unknown) {
  await act(async () => {
    root.render(createElement(field.render as never, { field, name: 'image', id: 'image', value, onChange } as never))
  })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ docs: [{ id: 5, url: '/media/garden.jpg', alt: '', filename: 'garden.jpg', width: 800, height: 600 }] })))
  onChange = vi.fn()
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe("the Card's image field", () => {
  it('picks from the media library', async () => {
    await show(null)
    await click('Select Image')
    await vi.waitFor(() => expect(document.querySelector('img[src="/media/garden.jpg"]')).not.toBeNull())
    await act(async () => { document.querySelector<HTMLElement>('img[src="/media/garden.jpg"]')!.closest('button')!.click() })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 5, url: '/media/garden.jpg' }))
  })

  it('shows a stored image and its alt text, and changes nothing by itself', async () => {
    await show({ id: '12', url: 'https://example.com/a.jpg', alt: 'A garden' })
    expect(container.querySelector('img')!.getAttribute('src')).toBe('https://example.com/a.jpg')
    expect(container.querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe('A garden')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('edits the alt text and keeps the rest of the image', async () => {
    await show({ id: 5, url: '/media/garden.jpg', alt: '', width: 800 })
    await type(container.querySelector<HTMLInputElement>('input[type="text"]')!, 'Our garden')
    expect(onChange).toHaveBeenCalledWith({ id: 5, url: '/media/garden.jpg', alt: 'Our garden', width: 800 })
  })

  it('treats the empty image that the old fields could store as no image', async () => {
    await show({ id: '', url: '', alt: '' })
    expect(button('Select Image')).toBeDefined()
    expect(container.querySelector('input')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })

  it.each(['/images/room.jpg', '{show.image}'])('takes %s as an address, as the old field did', async (url) => {
    await show(null)
    await click('Select Image')
    await click('From URL')
    await type(document.querySelector<HTMLInputElement>('#image-url')!, url)
    await click('Use This URL')
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ url }))
  })

  it('does not try to load a record placeholder as a picture', async () => {
    await show({ id: '', url: '{show.image}', alt: '' })
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('{show.image}')
  })
})

it("shows the Card's alignment as chosen only when someone chose it", async () => {
  const alignment = (CardConfig as ComponentConfig).fields!.alignment as CustomField<unknown>
  const colors = async (value: unknown) => {
    await act(async () => { root.render(createElement(alignment.render as never, { field: alignment, name: 'a', id: 'a', value, onChange } as never)) })
    return ['Align left', 'Align center', 'Align right'].map((title) => container.querySelector<HTMLElement>(`button[title="${title}"]`)!.style.backgroundColor)
  }
  expect(new Set(await colors(null)).size).toBe(1)
  expect(new Set(await colors('left')).size).toBe(2)
  await act(async () => { container.querySelector<HTMLElement>('button[title="Align left"]')!.click() })
  expect(onChange).toHaveBeenCalledWith('left')
})

describe('the media library in the picker', () => {
  it('names each picture by its alt text or, without one, its file name', async () => {
    vi.mocked(fetch).mockImplementation(async () => Response.json({ docs: [
      { id: 5, url: '/media/garden.jpg', alt: '', filename: 'garden.jpg' },
      { id: 6, url: '/media/river.jpg', alt: 'The river', filename: 'river.jpg' },
    ] }))
    await show(null)
    await click('Select Image')
    await vi.waitFor(() => expect(button('garden.jpg')).toBeDefined())
    expect(button('The river')).toBeDefined()
  })

  it('searches file names too', async () => {
    await show(null)
    await click('Select Image')
    await type(document.querySelector<HTMLInputElement>('input[placeholder="Search images"]')!, 'gar')
    await vi.waitFor(() => {
      const query = new URL(String(vi.mocked(fetch).mock.lastCall![0]), 'http://localhost').searchParams
      expect(Object.fromEntries(query)).toMatchObject({
        'where[mimeType][contains]': 'image',
        'where[or][0][alt][contains]': 'gar',
        'where[or][1][filename][contains]': 'gar',
      })
    })
  })
})

it('other media fields keep their own alt text field', async () => {
  await act(async () => { root.render(createElement(MediaField, { value: { id: 1, url: '/a.jpg' }, onChange })) })
  expect(container.querySelector('input')).toBeNull()
})
