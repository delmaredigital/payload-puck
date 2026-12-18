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

describe('random order', () => {
  const data = page([heading])
  const loop = (data.content[0].props as { content: { props: Record<string, unknown> }[] }).content[0]
  loop.props.order = 'random'

  it('writes the natural order into the HTML', () => {
    const html = renderToStaticMarkup(createElement(ServerRender as never, { config, data }))
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect([...doc.querySelectorAll('h3')].map((element) => element.textContent)).toEqual(titles)
  })

  it('shuffles in the browser once it has taken over, keeping every record', async () => {
    const { createRoot } = await import('react-dom/client')
    const { act } = await import('react')
    const random = Math.random
    Math.random = () => 0
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    await act(async () => root.render(createElement(ClientRender as never, { config, data })))
    const shown = [...container.querySelectorAll('h3')].map((element) => element.textContent)
    Math.random = random
    expect([...shown].sort()).toEqual([...titles].sort())
    expect(shown).not.toEqual(titles)
    await act(async () => root.unmount())
  })
})

describe('show more', () => {
  const withMore = (props: Record<string, unknown>) => {
    const data = page([heading])
    const loop = (data.content[0].props as { content: { props: Record<string, unknown> }[] }).content[0]
    Object.assign(loop.props, { limit: 1, showMore: 'card', moreText: 'More shows', ...props })
    return data
  }

  it('writes the first `limit` records and, as the next grid cell, the button', () => {
    const html = renderToStaticMarkup(createElement(ServerRender as never, { config, data: withMore({}) }))
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const grid = doc.querySelector('[class*="puck-grid-content"]')!
    const cells = [...grid.children].filter((child) => child.tagName !== 'STYLE')
    expect(cells).toHaveLength(2)
    expect(cells[0].tagName).toBe('H3')
    expect(cells[0].textContent).toBe('Hamlet')
    expect(cells[1].className).toBe('puck-loop-more-cell puck-loop-more-cell--card')
    expect(cells[1].querySelector('button.puck-loop-more')?.textContent).toBe('More shows')
    // Sized by the next record, which is invisible and out of reach.
    const ghost = cells[1].querySelector('.puck-loop-more-size') as HTMLElement
    expect(ghost.textContent).toBe('Macbeth')
    expect(ghost.getAttribute('aria-hidden')).toBe('true')
    expect(ghost.hasAttribute('inert')).toBe(true)
    expect(ghost.style.visibility).toBe('hidden')
  })

  it('gives the button the classes of a Button block of the chosen variant', () => {
    const button = (props: Record<string, unknown>) => {
      const html = renderToStaticMarkup(createElement(ServerRender as never, { config, data: withMore(props) }))
      return new DOMParser().parseFromString(html, 'text/html').querySelector('button.puck-loop-more')!.className.split(' ')
    }
    expect(button({})).toEqual(expect.arrayContaining(['puck-loop-more', 'inline-flex', 'rounded-md', 'h-10', 'bg-primary', 'text-primary-foreground']))
    expect(button({ moreVariant: 'outline' })).toEqual(expect.arrayContaining(['border', 'border-input', 'bg-background']))
    expect(button({ moreVariant: 'outline' })).not.toContain('bg-primary')
    // An unknown variant falls back to the default one.
    expect(button({ moreVariant: 'sparkly' })).toContain('bg-primary')
  })

  it('as text, puts only the button in the next cell, at its own size', () => {
    const html = renderToStaticMarkup(createElement(ServerRender as never, { config, data: withMore({ showMore: 'text' }) }))
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const grid = doc.querySelector('[class*="puck-grid-content"]')!
    const cell = [...grid.children].filter((child) => child.tagName !== 'STYLE')[1] as HTMLElement
    expect(cell.className).toBe('puck-loop-more-cell puck-loop-more-cell--text')
    expect(cell.querySelector('.puck-loop-more-size')).toBeNull()
    expect(cell.textContent).toBe('More shows')
    expect(cell.style.justifySelf).toBe('start')
  })

  it('has no button when the limit already shows every record, or when it is off', () => {
    for (const data of [withMore({ limit: 3 }), withMore({ showMore: 'no' }), withMore({ showMore: false })]) {
      const html = renderToStaticMarkup(createElement(ServerRender as never, { config, data }))
      expect(html).not.toContain('puck-loop-more')
    }
  })

  it('shows `limit` more per click and drops the button after the last', async () => {
    const { createRoot } = await import('react-dom/client')
    const { act } = await import('react')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    await act(async () => root.render(createElement(ClientRender as never, { config, data: withMore({ limit: 2, moreText: '' }) })))
    const shown = () => [...container.querySelectorAll('h3')].filter((element) => !element.closest('.puck-loop-more-size')).map((element) => element.textContent)
    const button = () => container.querySelector<HTMLButtonElement>('button.puck-loop-more')
    expect(shown()).toEqual(['Hamlet', 'Macbeth'])
    // An empty text falls back to English.
    expect(button()?.textContent).toBe('Show more')
    await act(async () => button()!.click())
    expect(shown()).toEqual(titles)
    expect(button()).toBeNull()
    expect(container.querySelector('.puck-loop-more-cell')).toBeNull()
    await act(async () => root.unmount())
  })

  it('keeps the keyboard on the button when it moves behind the new records', async () => {
    const { createRoot } = await import('react-dom/client')
    const { act } = await import('react')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => root.render(createElement(ClientRender as never, { config, data: withMore({ limit: 1 }) })))
    const button = () => container.querySelector<HTMLButtonElement>('button.puck-loop-more')!
    button().focus()
    await act(async () => button().click())
    expect(container.querySelector('.puck-loop-more-size')?.textContent).toBe('Lear')
    expect(document.activeElement).toBe(button())
    await act(async () => root.unmount())
  })
})
