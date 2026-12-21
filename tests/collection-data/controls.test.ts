// @vitest-environment happy-dom
import { Render, type Data } from '@puckeditor/core'
import { act, createElement } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { planCollectionData } from '../../src/collection-data/expand.js'
import { ListControls } from '../../src/collection-data/ListControls.js'

const config = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
const component = (props: Record<string, unknown> = {}) => {
  const template = { root: {}, content: [{ type: 'CollectionList', props: {
    id: 'list', source: 'books', showMore: 'yes', initiallyVisible: 1, perClick: 2,
    moreLabel: 'More books', moreVariant: 'outline', ...props,
    content: [{ type: 'Heading', props: { id: 'book', text: '{books.title}', level: 'h3' } }],
  } }] } as Data
  const rows = ['One', 'Two', 'Three', 'Four'].map((title) => ({ id: title, values: { 'books.title': title } }))
  const data = planCollectionData(template, config).expand([rows])
  return createElement(Render, { data, config })
}
let container: HTMLDivElement
let root: Root
const button = () => container.querySelector('button')
const visible = () => [...container.querySelectorAll('h3')].filter((h) => !h.closest('.puck-more-hidden')).map((h) => h.textContent)
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.body.appendChild(document.createElement('div'))
})
afterEach(() => {
  act(() => root?.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('renders every record in HTML, hydrates, and reveals batches with no request or focus loss', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const page = component()
  container.innerHTML = renderToString(page)
  expect(container.querySelectorAll('h3')).toHaveLength(4)
  expect(visible()).toEqual(['One'])
  const error = vi.fn()
  await act(async () => { root = hydrateRoot(container, page, { onRecoverableError: error }) })
  expect(error).not.toHaveBeenCalled()
  expect(button()?.textContent).toBe('More books')
  expect(button()?.parentElement?.style.gridColumn).toBe('1 / -1')
  expect(button()?.className).toContain('border-input')
  await act(async () => button()!.click())
  expect(visible()).toEqual(['One', 'Two', 'Three'])
  await act(async () => button()!.click())
  expect(visible()).toEqual(['One', 'Two', 'Three', 'Four'])
  expect(button()).toBeNull()
  expect(document.activeElement?.textContent).toBe('Four')
  expect(fetch).not.toHaveBeenCalled()
})

it('handles a short list, a grid button and malformed stored settings', async () => {
  root = createRoot(container)
  await act(async () => root.render(component({ initiallyVisible: 10 })))
  expect(button()).toBeNull()
  await act(async () => root.render(component({ initiallyVisible: -1, morePlacement: 'item', moreVariant: 'unknown', moreLabel: ' ' })))
  expect(visible()).toHaveLength(3)
  expect(button()?.textContent).toBe('Show more')
  expect(button()?.parentElement?.style.gridColumn).toBe('')
  expect(button()?.className).toContain('bg-primary')
})

it('shuffles only after hydration and keeps that order when revealing more', async () => {
  const items = ['One', 'Two', 'Three'].map((title) => createElement('h3', { key: title }, title))
  const page = createElement(ListControls, { items, initial: 1, step: 2, shuffle: true, label: 'More', variant: 'link', below: true })
  container.innerHTML = renderToString(page)
  expect(visible()).toEqual(['One'])
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const error = vi.fn()
  await act(async () => { root = hydrateRoot(container, page, { onRecoverableError: error }) })
  expect(error).not.toHaveBeenCalled()
  expect(visible()).toEqual(['Two'])
  await act(async () => button()!.click())
  expect(visible()).toEqual(['Two', 'Three', 'One'])
})

it('keeps inline separators inside each reveal and focuses the first newly visible link', async () => {
  const page = component({ layout: 'inline', itemText: '{books.title}', itemLink: '/{books.title}',
    prefix: 'Read ', suffix: '.', separator: ' · ' })
  container.innerHTML = renderToString(page)
  const error = vi.fn()
  await act(async () => { root = hydrateRoot(container, page, { onRecoverableError: error }) })
  const sentence = () => {
    const copy = container.cloneNode(true) as HTMLElement
    copy.querySelectorAll('noscript, style, .puck-more-hidden, .puck-more-button').forEach((el) => el.remove())
    return copy.textContent
  }
  expect(sentence()).toBe('Read One.')
  await act(async () => button()!.click())
  expect(sentence()).toBe('Read One · Two · Three.')
  expect(document.activeElement?.textContent).toBe('Two')
  await act(async () => button()!.click())
  expect(sentence()).toBe('Read One · Two · Three · Four.')
  expect(error).not.toHaveBeenCalled()
})

it('moves "and" to the last record shown as more are revealed', async () => {
  const page = component({ layout: 'inline', itemText: '{books.title}', join: 'and', listLocale: 'en-US', initiallyVisible: 2 })
  container.innerHTML = renderToString(page)
  await act(async () => { root = hydrateRoot(container, page) })
  const sentence = () => {
    const copy = container.cloneNode(true) as HTMLElement
    copy.querySelectorAll('noscript, style, .puck-more-hidden, .puck-more-button, .puck-gap-nojs').forEach((el) => el.remove())
    return copy.textContent
  }
  expect(sentence()).toBe('One and Two')
  await act(async () => button()!.click())
  expect(sentence()).toBe('One, Two, Three, and Four')
})

it('focuses the next link, not the joining words, after Show more', async () => {
  const page = component({ layout: 'inline', itemText: '{books.title}', itemLink: '/{books.title}', join: 'and', listLocale: 'en-US', initiallyVisible: 2, perClick: 1 })
  container.innerHTML = renderToString(page)
  await act(async () => { root = hydrateRoot(container, page) })
  await act(async () => button()!.click())
  expect(document.activeElement?.tagName).toBe('A')
  expect(document.activeElement?.textContent).toBe('Three')
})

it('joins the whole list for visitors without JavaScript', () => {
  container.innerHTML = renderToString(component({ layout: 'inline', itemText: '{books.title}', join: 'and', listLocale: 'en-US', initiallyVisible: 2 }))
  // What the noscript style shows: every record, the full-list gaps, no button.
  const copy = container.cloneNode(true) as HTMLElement
  copy.querySelectorAll('noscript, style, .puck-gap-js, .puck-more-button').forEach((el) => el.remove())
  expect(copy.textContent).toBe('One, Two, Three, and Four')
  expect(container.querySelectorAll('a, span:not([class])').length).toBeGreaterThan(0)
  expect(container.textContent!.match(/Three/g)).toHaveLength(1)
})
