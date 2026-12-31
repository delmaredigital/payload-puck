/**
 * The same archive rendered by the route and by the editor's endpoints.
 */

import type { Data } from '@puckeditor/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { extendConfig, baseConfig } from '../../src/config/index.js'
import type { Endpoint, PayloadRequest } from 'payload'
import { editorConfig } from '../../src/config/config.editor.js'
import { applyIntegrations, type PuckIntegration } from '../../src/config/merge.js'
import { configureEditor, previewLoaders, type EditorSetup, type PreviewConfig } from '../../src/editor/integration.js'
import { collectionDataPuckEditor } from '../../src/collection-data/editor.js'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { resolveCollectionData } from '../../src/collection-data/index.js'
import { PageRenderer } from '../../src/render/index.js'
import { createFixture, editorRequest } from './fixture.js'

const renderConfig = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })

it('honors an archive of 113 records in public and Preview, with independent server ceilings', async () => {
  const archive = await createFixture({
    sources: { shows: { fields: { title: true }, maxRecords: 113, sort: 'title' } },
    limits: { perList: 120, perPage: 240 },
  })
  const { payload } = archive
  try {
    for (let i = 0; i < 113; i++) {
      await payload.create({ overrideAccess: true, collection: 'shows', data: { title: 'Archive ' + i, _status: 'published' } })
    }
    const request = editorRequest(archive)
    vi.stubGlobal('fetch', request)
    const metadata = await request('/api/puck-collection-data/fields', {})
    expect(await metadata.json()).toMatchObject({ sources: { shows: { maxRecords: 113 } }, limits: { perList: 120, perPage: 240 } })
    const content = ['one', 'two'].map((id) => ({ type: 'CollectionList', props: {
      id, source: 'shows', limit: 1000, content: [{ type: 'Heading', props: { id: 'title-' + id, text: '{shows.title}', level: 'h3' } }],
    } }))
    const data = { root: {}, content } as Data
    const published = await resolveCollectionData(data, { payload, config: renderConfig })
    const html = renderToStaticMarkup(createElement(PageRenderer, { data: published, config: renderConfig }))
    expect(html.match(/<h3/g)).toHaveLength(226)
    const integration = collectionDataPuckEditor() as PuckIntegration & EditorSetup
    const config: PreviewConfig = integration[configureEditor]!(applyIntegrations(editorConfig, [integration]))
    expect(await config[previewLoaders]![0].load!(data, config, 'en', new AbortController().signal)).toEqual(published)
    for (const limits of [[121], [120, 120, 1]]) {
      const queries = limits.map((limit) => ({ source: 'shows', preset: 'all', order: 'default', limit }))
      const res = await request('/api/puck-collection-data/rows', { body: JSON.stringify({ as: 'visitor', queries, limits: { perList: 999 } }) })
      expect(res.status).toBe(400)
    }
  } finally {
    vi.unstubAllGlobals()
    await payload.destroy()
  }
}, 60_000)
