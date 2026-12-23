// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPuckPlugin } from '../../src/plugin/index.js'
import { PuckEditorView } from '../../src/views/PuckEditorView.js'

vi.mock('../../src/editor/PuckEditor.js', () => ({ PuckEditor: () => null }))

function renderView(title?: string) {
  const payload = {
    config: {},
    collections: {},
    db: { findOne: async () => null },
    findByID: vi.fn(async () => ({ id: 'p1', title })),
  }
  return PuckEditorView({
    initPageResult: { req: { payload } },
    params: Promise.resolve({ segments: ['puck-editor', 'pages', 'p1'] }),
    searchParams: Promise.resolve({}),
  } as never)
}

describe('PuckEditorView tab title', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    document.title = 'Edit page - Payload'
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    document.title = ''
    vi.unstubAllGlobals()
  })

  it('registers a static title through Payload custom-view metadata', async () => {
    const config = await createPuckPlugin()({ collections: [] } as never)
    expect(config.admin?.components?.views?.puckEditor).toMatchObject({
      meta: { title: 'Edit page' },
    })
  })

  it('uses the loaded title, updates it, and restores the prior title when the view leaves', async () => {
    const home = await renderView('Home')
    act(() => root.render(home))
    expect(document.title).toBe('Home · Edit page')

    const renamed = await renderView('About')
    act(() => root.render(renamed))
    expect(document.title).toBe('About · Edit page')

    act(() => root.render(null))
    expect(document.title).toBe('Edit page - Payload')
  })

  it('uses Untitled for a page with no title', async () => {
    const untitled = await renderView()
    act(() => root.render(untitled))
    expect(document.title).toBe('Untitled · Edit page')
  })

  it('keeps a destination title already set by navigation', async () => {
    const home = await renderView('Home')
    act(() => root.render(home))
    document.title = 'Pages - Payload'

    act(() => root.render(null))
    expect(document.title).toBe('Pages - Payload')
  })
})
