// @vitest-environment happy-dom

/**
 * A Card right in a column fills it; every other card keeps its width. Checked on
 * what the real renderers write, by asking which cards the columns' CSS reaches.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Config, Data } from '@puckeditor/core'
import { afterEach, describe, expect, it } from 'vitest'
import { baseConfig } from '../../src/config/index.js'
import { collectionDataPuck } from '../../src/collection-data/CollectionList.js'
import { extendConfig } from '../../src/config/presets.js'
import { editorConfig } from '../../src/config/config.editor.js'
import { PageRenderer } from '../../src/render/PageRenderer.js'

type Block = { type: string; props: Record<string, unknown> }

let count = 0
const block = (type: string, props: object = {}): Block => {
  const { defaultProps } = (baseConfig as unknown as Config).components[type]
  return { type, props: { ...structuredClone(defaultProps), ...props, id: `${type}-${++count}` } }
}
const card = (heading: string, props: object = {}) => block('Card', { heading, ...props })
const fade = { mode: 'preset', entrance: 'fade-in' }

/** The headings of the cards that fill their column. */
function filled(content: Block[], config: unknown = baseConfig): string[] {
  document.body.innerHTML = renderToStaticMarkup(createElement(PageRenderer, {
    config: config as Config, data: { root: { props: {} }, content } as unknown as Data,
  }))
  const rules = [...document.querySelectorAll('style')].flatMap((style) =>
    [...style.textContent!.matchAll(/([^{}]+)\{\s*width:\s*100%;?\s*\}/g)].map(([, selector]) => selector.trim()))
  return [...document.querySelectorAll('h3')]
    .filter((heading) => {
      // The element that carries the card's width and margins
      const box = heading.closest('.bg-card')!.parentElement!
      return rules.some((selector) => box.matches(selector))
    })
    .map((heading) => heading.textContent!)
}

afterEach(() => { document.body.innerHTML = '' })

describe.each([['on the page', baseConfig], ['with the editor components', editorConfig]])('a Card %s', (_, config) => {
  it.each([
    ['Columns', (cards: Block[]) => block('Columns', { count: 2, column1: cards.slice(0, 2), column2: cards.slice(2) })],
    ['Grid', (cards: Block[]) => block('Grid', { content: cards })],
  ])('fills its column in %s, also with others, a link, an animation or a size it is hidden on', (_, place) => {
    const cards = [
      card('Plain'),
      card('Linked', { link: '/rooms' }),
      card('Animated', { animation: fade }),
      card('Not on phones', { _visibility: { hideOn: ['phone'] } }),
      card('Both', { animation: fade, link: '/rooms', _visibility: { hideOn: ['phone'] } }),
    ]
    expect(filled([place(cards)], config)).toEqual(['Plain', 'Linked', 'Animated', 'Not on phones', 'Both'])
  })

  it('keeps a width or an alignment that someone chose', () => {
    const dimensions = { mode: 'custom', alignment: 'left', maxWidth: { value: 200, unit: 'px', enabled: true } }
    const column1 = [card('Sized', { dimensions }), ...['left', 'center', 'right'].map((alignment) => card(alignment, { alignment })), card('Free')]
    expect(filled([block('Columns', { column1 })], config)).toEqual(['Free'])
    expect(filled([block('Grid', { content: column1 })], config)).toEqual(['Free'])
  })

  it('keeps its width outside a column, and inside another block in a column', () => {
    const inside = ['Section', 'Container', 'Flex'].map((type) => block(type, { content: [card(type)] }))
    expect(filled([card('Alone'), ...inside], config)).toEqual([])
    expect(filled([block('Columns', { column1: inside, column2: [block('Flex', { animation: fade, content: [card('Animated Flex')] })] })], config)).toEqual([])
    expect(filled([block('Grid', { content: inside })], config)).toEqual([])
  })

  it.each(['no', 'yes'])('fills the cells that a Collection List makes in a Grid (Show more: %s)', (showMore) => {
    const withLists = extendConfig({ base: config as unknown as Config, integrations: [collectionDataPuck()] })
    const rows = ['Hamlet', 'Macbeth'].map((heading) => ({ content: [card(heading, { animation: fade })] }))
    const list = { type: 'CollectionList', props: { id: 'list', layout: 'blocks', rows, showMore, initiallyVisible: 1 } }
    expect(filled([block('Grid', { content: [list] })], withLists)).toEqual(['Hamlet', 'Macbeth'])
    expect(filled([block('Flex', { content: [list] })], withLists)).toEqual([])
  })

  it('fills the innermost column when columns are nested', () => {
    const nested = block('Columns', { column1: [card('Inner')] })
    expect(filled([block('Grid', { content: [nested, card('Outer')] })], config)).toEqual(['Inner', 'Outer'])
  })
})
