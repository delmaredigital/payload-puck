/**
 * "Visual Editor" in the edit view and in the Pages list must open the editor.
 * The button gets the field Payload sends to the browser, made from the field
 * the plugin adds, so a setting lost on the way there fails here.
 */

import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createClientField, type Config, type Field, type UIField, type UIFieldClient } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PuckAdminConfig } from '../../src/types/index.js'

const admin = vi.hoisted(() => ({ route: '/admin' as string | undefined }))
vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ user: { id: 1 } }),
  useConfig: () => ({ config: { routes: { admin: admin.route } } }),
  useDocumentInfo: () => ({ id: 7, collectionSlug: 'pages' }),
}))

const { createPuckPlugin } = await import('../../src/plugin/index.js')
const { EditWithPuckButton, EditWithPuckLink } = await import('../../src/admin/EditWithPuckButton.js')
const { EditWithPuckCell } = await import('../../src/admin/EditWithPuckCell.js')

async function clientField(settings?: PuckAdminConfig) {
  const config = await createPuckPlugin({ admin: settings })({ collections: [], custom: {} } as unknown as Config)
  const field = config.collections!.find(({ slug }) => slug === 'pages')!.fields.find((f: Field) => 'name' in f && f.name === 'puckEdit') as UIField
  return createClientField({ defaultIDType: 'number', field, i18n: { t: (key: string) => key } as never, importMap: {} }) as UIFieldClient
}

function linkIn(component: ComponentType<any>, props: object) {
  const markup = renderToStaticMarkup(createElement(component, props))
  const [, href] = markup.match(/href="([^"]*)"/) ?? []
  return { href, text: markup.replace(/<[^>]+>/g, '') }
}

async function links(settings?: PuckAdminConfig) {
  const field = await clientField(settings)
  return {
    button: linkIn(EditWithPuckButton, { field }),
    cell: linkIn(EditWithPuckCell, { field, rowData: { id: 7 }, collectionSlug: 'pages' }),
  }
}

beforeEach(() => {
  admin.route = '/admin'
})

describe('the Visual Editor links', () => {
  it('open the editor in the admin, in the edit view and in the list', async () => {
    const { button, cell } = await links()
    expect(button.href).toBe('/admin/puck-editor/pages/7')
    expect(cell.href).toBe('/admin/puck-editor/pages/7')
  })

  it("follow the site's admin route", async () => {
    admin.route = '/cms'
    const { button, cell } = await links()
    expect([button.href, cell.href]).toEqual(['/cms/puck-editor/pages/7', '/cms/puck-editor/pages/7'])
    expect(linkIn(EditWithPuckLink, { id: '7', adminRoute: '/cms' }).href).toBe('/cms/puck-editor/pages/7')
  })

  it.each(['{collection}', '{collectionSlug}'])("use the site's own editorPathPattern, with %s", async (placeholder) => {
    const { button, cell } = await links({ editorPathPattern: `/edit/${placeholder}/{id}?again={id}` })
    expect(button.href).toBe('/edit/pages/7?again=7')
    expect(cell.href).toBe('/edit/pages/7?again=7')
  })

  it("show the site's own buttonLabel, also as the name of the list column", async () => {
    const { button, cell } = await links({ buttonLabel: 'Edit page' })
    expect([button.text, cell.text]).toEqual(['Edit page', 'Edit page'])
    expect((await clientField({ buttonLabel: 'Edit page' })).label).toBe('Edit page')
    expect((await clientField()).label).toBe('Visual Editor')
  })
})
