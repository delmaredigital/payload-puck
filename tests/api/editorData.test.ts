/** What the editor shows for a page, from its document. */

import type { FlattenedField } from 'payload'
import { describe, expect, it } from 'vitest'
import { editorData } from '../../src/api/utils/mapRootProps.js'

const stored = (props: object) => ({ content: [], root: { props } })
const folderOf = (folder: unknown, fields?: object[]) => (editorData({ folder, puckData: stored({ folder: 'stored' }) }, undefined, fields as FlattenedField[] | undefined).root.props as Record<string, unknown>).folder

describe('the folder', () => {
  const pageTree = [{ name: 'folder', type: 'relationship', relationTo: 'payload-folders' }]

  it('of the page tree is its id, populated or not', () => {
    expect([{ id: 7, name: 'Docs' }, 7, null].map((folder) => folderOf(folder, pageTree))).toEqual([7, 7, null])
  })

  it.each([
    ['JSON', { type: 'json' }, { section: 'manuals' }],
    ['a group with an id', { type: 'group' }, { id: 3, name: 'x' }],
    ['several relationships', { type: 'relationship', relationTo: 'tags', hasMany: true }, [1, 2]],
    ['a relationship to one of several collections', { type: 'relationship', relationTo: ['a', 'b'] }, { relationTo: 'a', value: 1 }],
  ])('stays as it is in a field of the site: %s', (_, field, value) => {
    expect(folderOf(value, [{ name: 'folder', ...field }])).toEqual(value)
  })

  it('keeps the stored one when nobody says what the object is', () => {
    expect(folderOf({ id: 7 })).toBe('stored')
    expect(folderOf(7)).toBe(7)
  })
})

it('puts the fields of the document over the copies stored with the blocks', () => {
  const page = { title: 'Titre', meta: { title: 'SEO' }, slogan: 'Neu', puckData: stored({ title: 'Willkommen', slogan: 'Alt', own: 1 }) }
  expect(editorData(page, [{ from: 'slogan', to: 'slogan' }], []).root.props).toEqual({ title: 'Titre', metaTitle: 'SEO', slogan: 'Neu', own: 1 })
  expect(editorData({ title: 'Titre', puckData: null })).toEqual({ content: [], root: { props: { title: 'Titre' } } })
})
