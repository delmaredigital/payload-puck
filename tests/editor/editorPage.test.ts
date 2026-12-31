// @vitest-environment happy-dom

/**
 * `useEditorPage()` tells blocks and editor plugins which page is open, so
 * that they don't have to read it from the admin's address. The real
 * PuckEditor → PuckEditorImpl → Puck, with only the Next.js and Payload admin
 * hooks faked.
 */

import { readFileSync } from 'node:fs'
import { act, createElement, Fragment, lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Config } from '@puckeditor/core'
import ts from 'typescript'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorPage } from '../../src/editor/editorPage.js'
import { previewPage } from '../helpers/previewFrame.js'

vi.mock('next/dynamic', () => ({
  default: (load: () => Promise<ComponentType<any>>) => {
    const Lazy = lazy(() => load().then((component) => ({ default: component })))
    return (props: Record<string, unknown>) => createElement(Suspense, null, createElement(Lazy, props))
  },
}))
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
const admin = vi.hoisted(() => ({ locale: 'de' as string | undefined }))
vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: admin.locale }), useAuth: () => ({ user: null }) }))

const { PuckEditor } = await import('../../src/editor/PuckEditor.js')
const { useEditorPage } = await import('../../src/editor/editorPage.js')

const seen: Record<string, EditorPage | undefined> = {}

function Reader({ name }: { name: string }) {
  const page = useEditorPage()
  seen[name] = page
  return createElement('output', null, page && `${page.collection} ${page.id} ${page.locale}`)
}

const config: Config = {
  components: { Menu: { render: () => createElement(Reader, { name: 'block' }) } },
}
const initialData = { content: [{ type: 'Menu', props: { id: 'menu-1' } }], root: { props: { title: 'Home' } } }
const overrides = { puck: ({ children }: { children: ReactNode }) => createElement(Fragment, null, createElement(Reader, { name: 'plugin' }), children) }

let root: Root
let container: HTMLDivElement

async function mount(props: Record<string, unknown> = {}) {
  await act(async () => {
    root.render(createElement(PuckEditor, {
      pageId: '42', pageTitle: 'Home', pageSlug: 'home', initialData, config, overrides, ...props,
    }))
  })
  // The editor is loaded lazily; the first load in a busy run can take a while
  await vi.waitFor(() => expect(seen.plugin).toBeDefined(), { timeout: 10_000 })
}

beforeEach(() => {
  for (const name of Object.keys(seen)) delete seen[name]
  admin.locale = 'de'
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // What the editor reads about the page on load is not under test here
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({})))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('gives editor plugins and blocks in the canvas the page being edited, in its language', async () => {
  await mount({ collection: 'pages' })
  expect(seen.plugin).toEqual({ collection: 'pages', id: '42', locale: 'de' })
  await vi.waitFor(() => expect(seen.block).toEqual({ collection: 'pages', id: '42', locale: 'de' }), { timeout: 10_000 })
})

it('leaves out what the editor was not told', async () => {
  admin.locale = undefined
  await mount()
  expect(seen.plugin).toEqual({ id: '42' })
})

it('gives blocks in Preview the same page', async () => {
  await mount({ collection: 'pages' })
  const button = [...document.querySelectorAll('button')].find((each) => each.textContent?.trim() === 'Preview')
  await act(async () => { button!.click() })
  await vi.waitFor(() => expect(previewPage().querySelector('output')?.textContent).toBe('pages 42 de'))
})

it('gives the ID as a string when the app passes on a number', async () => {
  await mount({ collection: 'pages', pageId: 42 })
  expect(seen.plugin?.id).toBe('42')
})

it('brings nothing but React to a site whose blocks import it', () => {
  const source = readFileSync('src/editor/editorPage.ts', 'utf8')
  const { importedFiles } = ts.preProcessFile(source)
  expect(importedFiles.map(({ fileName }) => fileName)).toEqual(['react'])
})

it('is undefined outside the editor', () => {
  renderToStaticMarkup(createElement(Reader, { name: 'site' }))
  expect(seen.site).toBeUndefined()
})
