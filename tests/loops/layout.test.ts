// @vitest-environment happy-dom
/**
 * A Loop renders no element of its own: each record's copy of its blocks
 * lands in the layout around the Loop, with Puck's client Render and with its
 * RSC Render.
 */

import { Render as ClientRender, type Data } from '@puckeditor/core'
import { Render as ServerRender } from '@puckeditor/core/rsc'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { expandTemplate } from '../../src/loops/expand.js'
import { loopsPuck } from '../../src/loops/index.js'

const config = extendConfig({ base: baseConfig, integrations: [loopsPuck()] })
const titles = ['Hamlet', 'Macbeth', 'Lear']

const page = (blocks: unknown[]) => {
  const rows = titles.map((title, index) => ({
    content: expandTemplate(blocks, 'show', { id: String(index), values: { 'show.title': title } }),
  }))
  return {
    root: { props: {} },
    content: [
      {
        type: 'Grid',
        props: {
          id: 'grid',
          numColumns: 3,
          content: [{ type: 'Loop', props: { id: 'loop', source: 'shows', preset: 'all', limit: 6, emptyText: '', content: [], rows } }],
        },
      },
    ],
    zones: {},
  } as unknown as Data
}

const heading = { type: 'Heading', props: { id: 'h', text: '{show.title}', level: 'h3' } }

describe.each([
  ['client Render', ClientRender],
  ['RSC Render', ServerRender],
])('a Loop inside a Grid, %s', (_, Render) => {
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
    // A heading and a spacer per record, side by side: no Loop element in between.
    expect(children).toHaveLength(titles.length * 2)
  })

  it('makes one grid cell per record when the Loop holds one Flex', () => {
    const card = { type: 'Flex', props: { id: 'card', content: [heading] } }
    const { children } = grid(page([card]))
    expect(children.map((child) => child.querySelector('h3')?.textContent)).toEqual(titles)
  })
})
