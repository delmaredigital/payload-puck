/**
 * The admin editor view must read the page as the signed-in user.
 *
 * `PuckEditorView` reads the page's draft with the Local API, whose default is
 * `overrideAccess: true`. Without an explicit access posture, any admin user who
 * opened /admin/puck-editor/:collection/:id got the draft of a page the
 * collection's read access denies them.
 *
 * The fake Payload below behaves like the real one on the point that matters:
 * it skips access control unless the call opts in with `overrideAccess: false`,
 * and then evaluates the collection's read rule against the request's user.
 */

import { describe, expect, it, vi } from 'vitest'
import { Forbidden } from 'payload'

// The real editor is a client component tree; only the props it receives matter.
const PuckEditorStub = vi.fn(() => null)
vi.mock('../../src/editor/PuckEditor.js', () => ({ PuckEditor: PuckEditorStub }))

const { PuckEditorView } = await import('../../src/views/PuckEditorView.js')

const PAGE = { id: 'p1', title: 'Board minutes', slug: 'board', puckData: { content: [], root: { props: {} } } }

type User = { id: string; role: 'admin' | 'author' }

/** Collection read access: admins only. */
const canRead = (user: User | null | undefined) => user?.role === 'admin'

function renderView(user: User, { id = 'p1', db = {} }: { id?: string; db?: object } = {}) {
  const findByID = vi.fn(async (args: Record<string, unknown>) => {
    if (args.overrideAccess !== false) return PAGE
    const req = args.req as { user?: User } | undefined
    const actingUser = (args.user as User | undefined) ?? req?.user
    if (!canRead(actingUser)) throw new Forbidden()
    return PAGE
  })

  const payload = {
    config: { routes: { admin: '/admin' }, custom: { puck: {} } },
    collections: { pages: { config: { fields: [] } } },
    db: { findOne: async () => null, ...db },
    findByID,
    find: vi.fn(async () => ({ docs: [] })),
  }
  const req = { payload, user, locale: undefined }

  const element = PuckEditorView({
    initPageResult: { req } as never,
    params: Promise.resolve({ segments: ['puck-editor', 'pages', id] }),
    searchParams: Promise.resolve({}),
  } as never)

  return { element, findByID }
}

describe('PuckEditorView — page read access', () => {
  it('denies a user without read access on the collection', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { element, findByID } = renderView({ id: 'u2', role: 'author' })
    const rendered = (await element) as { type: unknown; props: Record<string, unknown> }

    expect(findByID).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: false }))
    expect(rendered.type).not.toBe(PuckEditorStub)
    expect(rendered.props.isError).toBe(true)
    expect(JSON.stringify(rendered.props)).not.toContain('Board minutes')
  })

  it('loads the editor for a user with read access', async () => {
    const { element } = renderView({ id: 'u1', role: 'admin' })
    const rendered = await element
    const [, editor] = rendered.props.children

    expect(editor.type).toBe(PuckEditorStub)
    expect(editor.props.pageTitle).toBe('Board minutes')
    expect(editor.props.pageId).toBe('p1')
  })

  it('asks for the page by its real id', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const admin: User = { id: 'u1', role: 'admin' }
    const editorProps = async (view: ReturnType<typeof renderView>) => (await view.element).props.children[1].props

    // An access rule gets a number where the ids are numbers, as from Payload's own API
    const numbers = { db: { defaultIDType: 'number' } }
    const seven = renderView(admin, { id: '7', ...numbers })
    expect((await editorProps(seven)).pageId).toBe('7')
    expect(seven.findByID).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }))

    const other = renderView(admin, { id: '07', ...numbers })
    expect((await other.element).props.isError).toBe(true)
    expect(other.findByID).not.toHaveBeenCalled()

    const capitals = renderView(admin, { id: 'P1', db: { findOne: async () => ({ id: 'p1' }) } })
    expect((await editorProps(capitals)).pageId).toBe('p1')
    expect(capitals.findByID).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }))
  })
})
