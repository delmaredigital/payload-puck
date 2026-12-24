/** What the page settings are called and in which order they come. */

import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Config, CustomField } from '@puckeditor/core'
import type { Condition, Config as PayloadConfig, Field } from 'payload'
import { describe, expect, it } from 'vitest'
import { editorConfig } from '../../src/config/config.editor.js'
import { pageTreeRoot } from '../../src/config/presets.js'
import { injectPageTreeFields } from '../../src/editor/utils/injectPageTreeFields.js'
import { createPuckPlugin } from '../../src/plugin/index.js'
import { createEditorVersionField, getPuckFields } from '../../src/plugin/fields/index.js'

const markup = (field: unknown, value: unknown) =>
  renderToStaticMarkup(createElement((field as CustomField<unknown>).render as unknown as ComponentType<any>, { field, name: 'x', id: 'x', value, onChange: () => {} }))

describe('the page settings in the editor', () => {
  const withTree = injectPageTreeFields(editorConfig as unknown as Config).root!.fields as Record<string, unknown>

  it.each([['the injected fields', withTree], ['pageTreeRoot', pageTreeRoot.fields]])('%s put the address right after the title', (_, fields) => {
    expect(Object.keys(fields).slice(0, 5)).toEqual(['title', 'folder', 'pageSegment', 'slug', 'isHomepage'])
    expect(Object.keys(fields)).toContain('pageLayout')
  })

  it('adds the address fields at the end when the site has no title field there', () => {
    const fields = injectPageTreeFields({ root: { fields: { theme: { type: 'text' } } }, components: {} } as Config).root!.fields
    expect(Object.keys(fields!)).toEqual(['theme', 'folder', 'pageSegment', 'slug'])
  })

  it('names the address in plain words, and shows the full one as text', () => {
    const segment = markup(withTree.pageSegment, 'about')
    expect(segment).toContain('Page Address')
    expect(segment).not.toMatch(/slug|segment|URL path/i)

    const full = markup(withTree.slug, 'company/about')
    expect(full.replace(/<[^>]+>/g, '')).toBe('Full Address/company/about')
    expect(full).not.toContain('<svg')
  })
})

type NamedField = Field & { name: string; label?: string; admin?: { description?: string } }
const fields = getPuckFields({ includeIsHomepage: true }) as NamedField[]
const named = (name: string, among = fields) => among.find((field) => field.name === name)!

describe('the page fields in the admin', () => {

  it('have no help that repeats their label', () => {
    expect(named('isHomepage')).toMatchObject({ label: 'Homepage' })
    expect(named('isHomepage').admin?.description).toBeUndefined()
    expect(named('pageLayout').admin?.description).toBeUndefined()
    const meta = (named('meta') as unknown as { fields: typeof fields }).fields
    expect(named('noindex', meta)).toMatchObject({ label: 'Hide from search engines' })
    expect(named('nofollow', meta)).toMatchObject({ label: 'Tell search engines not to follow links' })
    for (const name of ['noindex', 'nofollow', 'excludeFromSitemap']) expect(named(name, meta).admin?.description).toBeUndefined()
  })
})

describe('Editor Version', () => {
  const blocks = (name: string): Field => ({ name, type: 'blocks', blocks: [{ slug: 'hero', fields: [] }] })

  /** The field of the pages collection that the plugin makes, or adds Puck to */
  async function inPages(fields: Field[], existing = true) {
    const pages = { slug: 'pages', fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }, ...fields] as Field[] }
    const config = await createPuckPlugin(existing ? {} : { additionalFields: fields })({ collections: existing ? [pages] : [], custom: {} } as unknown as PayloadConfig)
    return config.collections!.find(({ slug }) => slug === 'pages')!.fields.find((field) => 'name' in field && field.name === 'editorVersion')!
  }

  function shown(field: Field, data: object) {
    const { condition } = (field as { admin?: { condition?: Condition } }).admin ?? {}
    return condition ? condition(data, data, {} as never) : true
  }

  it.each([['made by the plugin', false], ['of the site', true]])('is hidden in a collection %s that has no blocks', async (_, existing) => {
    const field = await inPages([], existing)
    expect(shown(field, { editorVersion: 'puck' })).toBe(false)
    expect(shown(field, {})).toBe(false)
    // A page marked as old shows it, so that the mark can be seen and changed
    expect(shown(field, { editorVersion: 'legacy' })).toBe(true)
    // Blocks from a plugin that comes later
    expect(shown(field, { editorVersion: 'puck', body: { content: [{ blockType: 'hero' }] } })).toBe(true)
  })

  it.each<[string, Field[]]>([
    ['under any name', [blocks('content')]],
    ['in a tab', [{ type: 'tabs', tabs: [{ label: 'Content', fields: [blocks('sections')] }] }]],
    ['in a group in a row', [{ type: 'row', fields: [{ name: 'body', type: 'group', fields: [blocks('content')] }] }]],
    ['in an array', [{ name: 'parts', type: 'array', fields: [blocks('content')] }]],
  ])('stays in a collection with blocks %s', async (_, fields) => {
    for (const existing of [true, false]) {
      const field = await inPages(fields, existing)
      expect(shown(field, { editorVersion: 'puck' })).toBe(true)
      expect(shown(field, {})).toBe(true)
    }
  })

  it('stays where a site adds the fields itself, because they cannot know the collection', () => {
    for (const field of [createEditorVersionField(), named('editorVersion', getPuckFields() as never)]) {
      expect(shown(field as Field, { editorVersion: 'puck' })).toBe(true)
    }
  })
})
