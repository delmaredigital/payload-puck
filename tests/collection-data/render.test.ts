/**
 * The whole flow on the server: a page with a Collection List of shows inside a Flex,
 * resolved and rendered by PageRenderer to HTML, as the page route does it.
 */

import type { Data } from '@puckeditor/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { extendConfig, baseConfig } from '../../src/config/index.js'
import type { Endpoint, PayloadRequest } from 'payload'
import { editorConfig } from '../../src/config/config.editor.js'
import { applyIntegrations, type PuckIntegration } from '../../src/config/merge.js'
import { configureEditor, preparePreview, type EditorSetup, type PreviewConfig } from '../../src/editor/integration.js'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { resolveCollectionData } from '../../src/collection-data/index.js'
import { PageRenderer } from '../../src/render/index.js'
import { createFixture, NOW, pageWithList, type Fixture } from './fixture.js'

let fixture: Fixture

beforeAll(async () => {
  fixture = await createFixture()
}, 60_000)

afterAll(async () => {
  await fixture?.payload.destroy()
})

const renderConfig = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })

const render = async (list: Record<string, unknown> = {}) => {
  const data = await resolveCollectionData(pageWithList(list) as unknown as Data, { payload: fixture.payload, config: renderConfig, now: NOW })
  return renderToStaticMarkup(createElement(PageRenderer, { data, config: renderConfig }))
}

describe('a Collection List on the page', () => {
  it('puts each show, with title, link and image, in the initial HTML', async () => {
    const html = await render()
    for (const title of ['Hamlet', 'Published Title', 'Macbeth']) expect(html).toContain(`>${title}</h3>`)
    expect(html).toContain('href="/shows/hamlet"')
    expect(html).toMatch(/<img(?=[^>]*src="[^"]*stage\.png")(?=[^>]*alt="Stage photo")/)
    expect(html).not.toContain('No image selected')
    expect(html).not.toContain('Unpublished Draft')
    expect(html).not.toContain('Draft Title')
    expect(html).not.toContain('{show.')
  })

  it('shows the empty text when nothing matches', async () => {
    const html = await render({ source: 'members', preset: 'all', emptyText: 'No members yet' })
    expect(html).toContain('No members yet')
  })
})

it('returns the same data from the route and the actual Preview batch handler for a localized page', async () => {
  const { payload, editor } = fixture
  const data = pageWithList({ preset: 'all', order: 'asc:title' }) as unknown as Data
  const original = structuredClone(data)
  const published = await resolveCollectionData(data, { payload, config: renderConfig, contentLocale: 'fr' })
  const integration = collectionDataPuckEditor() as PuckIntegration & EditorSetup
  const config: PreviewConfig = integration[configureEditor]!(applyIntegrations(editorConfig, [integration]))
  const endpoint = (payload.config.endpoints as Endpoint[]).find(({ path }) => path === '/puck-collection-data/rows')!
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => endpoint.handler({
    user: editor, payload, json: async () => JSON.parse(String(init.body)),
  } as unknown as PayloadRequest))
  try {
    const preview = await config[preparePreview]!.load(data, config, 'fr', new AbortController().signal)
    expect(JSON.stringify(preview)).toContain('Théâtre')
    expect(JSON.stringify(preview)).not.toContain('Editor note')
    expect(preview).toEqual(published)
    expect(data).toEqual(original)
  } finally {
    vi.unstubAllGlobals()
  }
})
