import { describe, expect, it, vi } from 'vitest'

// The real editor is a client component tree; only the props it receives matter.
const PuckEditorStub = vi.fn(() => null)
vi.mock('../../src/editor/PuckEditor.js', () => ({ PuckEditor: PuckEditorStub }))

const { PuckEditorView } = await import('../../src/views/PuckEditorView.js')

async function editorProps(puck: Record<string, unknown>, config: Record<string, unknown> = {}, custom: Record<string, unknown> = {}) {
  const payload = {
    config: { routes: { admin: '/admin' }, custom: { puck, ...custom }, ...config },
    collections: { pages: { config: { slug: 'pages', fields: [], access: {} } } },
    db: { findOne: async () => null },
    findByID: vi.fn(async () => ({ id: 'p1', title: 'Home', slug: 'home' })),
    find: vi.fn(async () => ({ docs: [] })),
  }
  const rendered = await PuckEditorView({
    initPageResult: { req: { payload, user: { id: 'u1' } } } as never,
    params: Promise.resolve({ segments: ['puck-editor', 'pages', 'p1'] }),
    searchParams: Promise.resolve({}),
  } as never)
  const [, editor] = rendered.props.children
  return editor.props as { copyPaste?: unknown; serverPreview?: unknown; showPreviewDarkModeToggle?: unknown }
}

describe("the plugin's copyPaste reaches the admin editor", () => {
  it.each([
    ['unset', undefined, true],
    ['off', false, false],
    ['scoped', { scope: 'tenant-a' }, { scope: 'tenant-a' }],
  ])('%s', async (_name, option, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await editorProps(option === undefined ? {} : { copyPaste: option })).copyPaste).toEqual(expected)
  })
})

describe("the plugin's showPreviewDarkModeToggle reaches the admin editor", () => {
  it.each([
    ['unset', {}, true],
    ['off', { showPreviewDarkModeToggle: false }, false],
  ])('%s', async (_name, puck, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await editorProps(puck)).showPreviewDarkModeToggle).toBe(expected)
  })
})

describe('the integrations on the server reach the admin editor', () => {
  const custom = { puckServerIntegrations: [{ name: 'menu', blocks: ['Menu'], resolve: (data: unknown) => data }] }
  const config = { endpoints: [{ path: '/puck-integrations/resolve' }] }
  it.each([
    // Only names: a function can't be passed to the browser.
    ['with a render config', { renderConfig: () => ({}) }, { url: '/api/puck-integrations/resolve', integrations: [{ name: 'menu', blocks: ['Menu'] }] }],
    ['not without one', {}, undefined],
  ])('%s', async (_name, puck, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await editorProps(puck, config, custom)).serverPreview).toEqual(expected)
  })
})
