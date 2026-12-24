/** What the page settings are called and in which order they come. */

import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Config, CustomField } from '@puckeditor/core'
import type { Condition, Field } from 'payload'
import { describe, expect, it } from 'vitest'
import { editorConfig } from '../../src/config/config.editor.js'
import { pageTreeRoot } from '../../src/config/presets.js'
import { injectPageTreeFields } from '../../src/editor/utils/injectPageTreeFields.js'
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

describe('the page fields in the admin', () => {
  const fields = getPuckFields({ includeIsHomepage: true }) as (Field & { name: string; label?: string; admin?: { description?: string } })[]
  const named = (name: string, among = fields) => among.find((field) => field.name === name)!

  it('have no help that repeats their label', () => {
    expect(named('isHomepage')).toMatchObject({ label: 'Homepage' })
    expect(named('isHomepage').admin?.description).toBeUndefined()
    expect(named('pageLayout').admin?.description).toBeUndefined()
    const meta = (named('meta') as unknown as { fields: typeof fields }).fields
    expect(named('noindex', meta)).toMatchObject({ label: 'Hide from search engines' })
    expect(named('nofollow', meta)).toMatchObject({ label: 'Tell search engines not to follow links' })
    for (const name of ['noindex', 'nofollow', 'excludeFromSitemap']) expect(named(name, meta).admin?.description).toBeUndefined()
  })

  it('show Editor Version only for a page with old blocks', () => {
    const shown = (field: Field, data: object) => (field as { admin: { condition: Condition } }).admin.condition(data, data, {} as never)
    const field = createEditorVersionField()
    expect(shown(field, { editorVersion: 'puck' })).toBe(false)
    expect(shown(field, {})).toBe(false)
    expect(shown(field, { editorVersion: 'puck', layout: [] })).toBe(false)
    expect(shown(field, { editorVersion: 'legacy' })).toBe(true)
    // Moved to Puck, with the old blocks still there: someone may want to go back
    expect(shown(field, { editorVersion: 'puck', layout: [{ blockType: 'hero' }] })).toBe(true)
    expect(shown(createEditorVersionField('puck', true, 'blocks'), { blocks: [{ blockType: 'hero' }] })).toBe(true)
  })
})
