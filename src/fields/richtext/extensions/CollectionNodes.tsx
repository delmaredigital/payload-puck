'use client'

/**
 * Record fields inside rich text, for blocks in a Collection List.
 *
 * Both nodes are stored as plain HTML elements that name a record field and
 * hold its placeholder as text, so a page shows `{show.title}` wherever no
 * record fills it in:
 *
 * - `collectionField`, inline: `<span data-collection-field="show.title">{show.title}</span>`.
 *   Filled with the field's value as plain text.
 * - `collectionContent`, a block: `<div data-collection-html="show.body">{show.body}</div>`.
 *   Filled with the field's whole rich text, sanitized.
 *
 * They are always registered, so content that holds them survives any editor.
 * The integration fills them (`src/collection-data/richText.ts`) and offers
 * the menu control that inserts them.
 */

import { createContext, useContext, type CSSProperties } from 'react'
import { Node } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { sanitizeRichTextHtml } from '../../../sanitize/html.js'
import { COLLECTION_FIELD_KEY, htmlKey } from './collectionKeys.js'

/**
 * A sample record's values while editing a list template: what the nodes show
 * in the canvas. `null` outside a list, or before the sample has loaded.
 */
export const CollectionSample = createContext<Readonly<Record<string, string>> | null>(null)

const fieldAttribute = (name: string) => ({
  default: '',
  parseHTML: (element: HTMLElement) => {
    const value = element.getAttribute(name) ?? ''
    return COLLECTION_FIELD_KEY.test(value) ? value : ''
  },
  renderHTML: () => ({}),
})

const chip: CSSProperties = {
  borderRadius: 4,
  padding: '0 4px',
  backgroundColor: 'rgba(0, 86, 164, 0.12)',
  boxShadow: 'inset 0 0 0 1px rgba(0, 86, 164, 0.35)',
}

function FieldView({ node }: NodeViewProps) {
  const sample = useContext(CollectionSample)
  const field = String(node.attrs.field)
  const value = sample && Object.hasOwn(sample, field) ? sample[field] : ''
  return (
    <NodeViewWrapper as="span" style={{ ...chip, whiteSpace: 'pre-line' }} data-collection-field={field}>
      {value || `{${field}}`}
    </NodeViewWrapper>
  )
}

function ContentView({ node }: NodeViewProps) {
  const sample = useContext(CollectionSample)
  const field = String(node.attrs.field)
  const key = htmlKey(field)
  const html = sample && Object.hasOwn(sample, key) ? sample[key] : ''
  return (
    <NodeViewWrapper style={{ ...chip, padding: html ? 0 : '4px 8px' }} data-collection-html={field}>
      {html
        ? <div dangerouslySetInnerHTML={{ __html: sanitizeRichTextHtml(html) }} />
        : `{${field}}`}
    </NodeViewWrapper>
  )
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    collectionField: {
      /** Insert a record field's value at the cursor. */
      insertCollectionField: (field: string) => ReturnType
    }
    collectionContent: {
      /** Insert a record field's whole rich text as a block. */
      insertCollectionContent: (field: string) => ReturnType
    }
  }
}

export const CollectionField = Node.create({
  name: 'collectionField',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ field: fieldAttribute('data-collection-field') }),
  parseHTML: () => [{ tag: 'span[data-collection-field]' }],
  renderHTML: ({ node }) => ['span', { 'data-collection-field': node.attrs.field }, `{${node.attrs.field}}`],
  renderText: ({ node }) => `{${node.attrs.field}}`,
  addNodeView: () => ReactNodeViewRenderer(FieldView, { as: 'span' }),
  addCommands: () => ({
    insertCollectionField: (field) => ({ commands }) =>
      COLLECTION_FIELD_KEY.test(field) && commands.insertContent({ type: 'collectionField', attrs: { field } }),
  }),
})

export const CollectionContent = Node.create({
  name: 'collectionContent',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: () => ({ field: fieldAttribute('data-collection-html') }),
  parseHTML: () => [{ tag: 'div[data-collection-html]' }],
  renderHTML: ({ node }) => ['div', { 'data-collection-html': node.attrs.field }, `{${node.attrs.field}}`],
  addNodeView: () => ReactNodeViewRenderer(ContentView),
  addCommands: () => ({
    insertCollectionContent: (field) => ({ commands }) =>
      COLLECTION_FIELD_KEY.test(field) && commands.insertContent({ type: 'collectionContent', attrs: { field } }),
  }),
})
