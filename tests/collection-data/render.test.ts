/**
 * The whole flow on the server: a page with a Loop of shows inside a Flex,
 * resolved and rendered by PageRenderer to HTML, as the page route does it.
 */

import type { Data } from '@puckeditor/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { extendConfig, baseConfig } from '../../src/config/index.js'
import { loopsPuck, resolveLoops } from '../../src/loops/index.js'
import { PageRenderer } from '../../src/render/index.js'
import { createFixture, NOW, pageWithLoop, type Fixture } from './fixture.js'

let fixture: Fixture

beforeAll(async () => {
  fixture = await createFixture()
}, 60_000)

afterAll(async () => {
  await fixture?.payload.destroy()
})

const renderConfig = extendConfig({ base: baseConfig, integrations: [loopsPuck()] })

const render = async (loop: Record<string, unknown> = {}) => {
  const data = await resolveLoops(pageWithLoop(loop) as unknown as Data, { payload: fixture.payload, now: NOW })
  return renderToStaticMarkup(createElement(PageRenderer, { data, config: renderConfig }))
}

describe('a Loop on the page', () => {
  it('puts each show, with title, link and image, in the initial HTML', async () => {
    const html = await render()
    for (const title of ['Hamlet', 'Published Title', 'Macbeth']) expect(html).toContain(`>${title}</h3>`)
    expect(html).toContain('href="/shows/hamlet"')
    expect(html).toMatch(/<img[^>]+src="[^"]*stage\.png"[^>]+alt="Stage photo"/)
    expect(html).not.toContain('{show.')
  })

  it('shows the empty text when nothing matches', async () => {
    const html = await render({ source: 'members', preset: 'all', emptyText: 'No members yet' })
    expect(html).toContain('No members yet')
  })
})
