// @vitest-environment happy-dom
/**
 * A Loop renders no element of its own: each record's Template lands in the
 * layout around the Loop, with Puck's client Render and with its RSC Render.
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

const card = [{ type: 'Template', props: { id: 'card', content: [{ type: 'Heading', props: { id: 'h', text: '{show.title}', level: 'h3' } }] } }]
const rows = ['Hamlet', 'Macbeth', 'Lear'].map((title, index) => ({
  content: expandTemplate(card, 'show', { id: String(index), values: { 'show.title': title } }),
}))

const data = {
  root: { props: {} },
  content: [
    {
      type: 'Grid',
      props: {
        id: 'grid',
        numColumns: 3,
        content: [{ type: 'Loop', props: { id: 'loop', source: 'shows', preset: 'all', limit: 6, emptyText: '', template: [], rows } }],
      },
    },
  ],
  zones: {},
} as unknown as Data

describe.each([
  ['client Render', ClientRender],
  ['RSC Render', ServerRender],
])('a Loop inside a Grid, %s', (_, Render) => {
  it('adds each record as a direct child of the grid', () => {
    const html = renderToStaticMarkup(createElement(Render as never, { config, data }))
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const wrappers = [...doc.querySelectorAll('.template-wrapper')]
    expect(wrappers.map((wrapper) => wrapper.textContent)).toEqual(['Hamlet', 'Macbeth', 'Lear'])
    const parents = new Set(wrappers.map((wrapper) => wrapper.parentElement))
    expect(parents.size).toBe(1)
    const [parent] = parents
    // Only the Templates (and their style tags) sit in the grid.
    expect([...parent!.children].filter((child) => child.tagName !== 'STYLE')).toEqual(wrappers)
  })
})
