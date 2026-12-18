// @vitest-environment happy-dom
/**
 * A list renders no element of its own: each record's copy of its blocks
 * lands in the layout around the list, with Puck's client Render and with its
 * RSC Render.
 */

import { Render as ClientRender, type Data } from '@puckeditor/core'
import { Render as ServerRender } from '@puckeditor/core/rsc'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { planCollectionData } from '../../src/collection-data/expand.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'

const config = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
const titles = ['Hamlet', 'Macbeth', 'Lear']

const page = (blocks: unknown[]) => {
  const data = {
    root: { props: {} },
    content: [
      {
        type: 'Grid',
        props: {
          id: 'grid',
          numColumns: 3,
          content: [{ type: 'CollectionList', props: { id: 'list', source: 'shows', preset: 'all', limit: 6, emptyText: '', content: blocks } }],
        },
      },
    ],
    zones: {},
  } as unknown as Data
  const records = titles.map((title, index) => ({ id: String(index), values: { 'show.title': title } }))
  return planCollectionData(data, config).expand([records])
}

const heading = { type: 'Heading', props: { id: 'h', text: '{show.title}', level: 'h3' } }

describe.each([
  ['client Render', ClientRender],
  ['RSC Render', ServerRender],
])('a list inside a Grid, %s', (_, Render) => {
  /** The grid's content element and its children, style tags left out. */
  const grid = (data: Data) => {
    const html = renderToStaticMarkup(createElement(Render as never, { config, data }))
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const content = doc.querySelector('[class*="puck-grid-content"]')!
    return { content, children: [...content.children].filter((child) => child.tagName !== 'STYLE') }
  }

  it('adds each record’s blocks as direct children of the grid', () => {
    const { content, children } = grid(page([heading, { type: 'Spacer', props: { id: 's' } }]))
    expect([...content.querySelectorAll('h3')].map((element) => element.textContent)).toEqual(titles)
    // A heading and a spacer per record, side by side: no list element in between.
    expect(children).toHaveLength(titles.length * 2)
  })

  it('keeps the same responsive CSS selectors across server render and hydration', () => {
    const card = { type: 'Flex', props: { id: 'card', content: [heading, { type: 'Spacer', props: { id: 'spacer' } }] } }
    const data = page([card])
    const markup = () => renderToStaticMarkup(createElement(Render as never, { config, data }))
    expect(markup()).toBe(markup())
  })

  it('makes one grid cell per record when the list holds one Flex', () => {
    const card = { type: 'Flex', props: { id: 'card', content: [heading] } }
    const { children } = grid(page([card]))
    expect(children.map((child) => child.querySelector('h3')?.textContent)).toEqual(titles)
  })
})
