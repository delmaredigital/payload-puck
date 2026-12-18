// @vitest-environment happy-dom
/**
 * The editor's Preview renders the unsaved page in the browser, without
 * `resolveLoops`. A Loop there reads its records as a visitor would see them
 * and shows each, as on the live page.
 */

import { Render, type Data } from '@puckeditor/core'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { baseConfig } from '../../src/config/index.js'
import { applyIntegrations } from '../../src/config/merge.js'
import { loopsPuckEditor, withLoopPreview } from '../../src/loops/editor.js'
import { defineLoopSources } from '../../src/loops/sources.js'

const sources = defineLoopSources({ shows: { token: 'show', fields: { title: true } } })
const config = applyIntegrations(withLoopPreview(baseConfig), [loopsPuckEditor({ sources })])
const records = ['Hamlet', 'Macbeth', 'Lear'].map((title, index) => ({ id: String(index), values: { 'show.title': title } }))

const page = (loop: Record<string, unknown>, blocks: unknown[] = [{ type: 'Heading', props: { id: 'h', text: '{show.title}', level: 'h3' } }]) =>
  ({
    root: { props: {} },
    content: [
      {
        type: 'Grid',
        props: {
          id: 'grid',
          numColumns: 3,
          content: [
            {
              type: 'Loop',
              props: {
                id: 'loop', source: 'shows', preset: 'all', limit: 6, order: 'default', emptyText: '', ...loop,
                content: blocks,
              },
            },
          ],
        },
      },
    ],
    zones: {},
  }) as unknown as Data

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function preview(loop: Record<string, unknown>, blocks?: unknown[]) {
  const fetch = vi.fn(async () => Response.json({ rows: records }))
  vi.stubGlobal('fetch', fetch)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(createElement(Render as never, { config, data: page(loop, blocks) })))
  await act(async () => {})
  return { container, fetch, root }
}

afterEach(() => vi.unstubAllGlobals())

describe('a Loop in the editor’s Preview', () => {
  it('asks for what a visitor sees and shows every record in the layout around it', async () => {
    const { container, fetch, root } = await preview({})
    const url = String((fetch.mock.calls[0] as unknown[])[0])
    expect(url).toContain('/api/puck-loops/rows?')
    expect(url).toContain('as=visitor')
    const grid = container.querySelector('[class*="puck-grid-content"]')!
    const cells = [...grid.children].filter((child) => child.tagName !== 'STYLE')
    expect(cells.map((cell) => cell.textContent)).toEqual(['Hamlet', 'Macbeth', 'Lear'])
    await act(async () => root.unmount())
  })

  it('shows the button and the next records per click with Show more', async () => {
    const { container, fetch, root } = await preview({ limit: 2, showMore: 'text', moreText: 'More' })
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toContain('limit=100')
    const titles = () => [...container.querySelectorAll('h3')].filter((element) => !element.closest('.puck-loop-more-size')).map((element) => element.textContent)
    expect(titles()).toEqual(['Hamlet', 'Macbeth'])
    await act(async () => container.querySelector<HTMLButtonElement>('button.puck-loop-more')!.click())
    expect(titles()).toEqual(['Hamlet', 'Macbeth', 'Lear'])
    await act(async () => root.unmount())
  })

  it('fills rich text and renders it as the page does, not as Puck’s editor', async () => {
    const rich = { type: 'RichText', props: { id: 'r', content: '<p>At <strong>{show.title}</strong>, see <a href="/x">more</a></p>' } }
    const { container, root } = await preview({ limit: 1 }, [rich])
    const prose = container.querySelector('.prose')!
    expect(prose.innerHTML).toBe('<p>At <strong>Hamlet</strong>, see <a href="/x">more</a></p>')
    expect(container.querySelector('.rich-text')).toBeNull()
    await act(async () => root.unmount())
  })
})
