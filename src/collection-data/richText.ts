/**
 * Filling record fields into stored rich text. Shared by the route and Preview,
 * so no Payload and no editor code here.
 *
 * Only the two elements the editor's record nodes write are filled, found by
 * their attribute, never by looking for placeholder text in the markup:
 * `span[data-collection-field]` takes the field's value as escaped text, and
 * `div[data-collection-html]` takes the field's whole rich text, sanitized.
 * Everything else is sanitized like any stored rich text.
 */

import { htmlToDOM } from 'html-react-parser'
import { sanitizeRichTextHtml } from '../sanitize/html.js'
import { escapeHtmlText } from '../sanitize/values.js'
import { COLLECTION_FIELD_KEY, htmlKey } from '../fields/richtext/extensions/collectionKeys.js'

const value = (values: Readonly<Record<string, string>>, key: string) =>
  Object.hasOwn(values, key) ? values[key] : ''

const attribute = (attributes: [string, string][], name: string) =>
  attributes.find(([attribute]) => attribute === name)?.[1]

/** Whether stored rich text holds a record node, before parsing it. */
export const hasRecordNodes = (html: string) => html.includes('data-collection-')

/**
 * The most characters one row's record nodes may add, across all its blocks.
 * The expander measures each copy only once it is built: this bounds what one
 * copy can build first.
 */
export const MAX_FILLED = 1_000_000

// Per row: what it may still add, and each whole field sanitized once.
const rooms = new WeakMap<object, { room: number; sanitized: Map<string, string> }>()

/**
 * Stored rich text with its record nodes filled from one row. Unknown or
 * malformed fields become empty, and so does any node once the row's values
 * have filled `MAX_FILLED` characters. The result is sanitized.
 */
export function fillRichText(html: string, values: Readonly<Record<string, string>>): string {
  let budget = rooms.get(values)
  if (!budget) rooms.set(values, budget = { room: MAX_FILLED, sanitized: new Map() })
  const left = budget
  const { sanitized } = budget
  const spend = (text: string) => {
    if (text.length > left.room) {
      left.room = 0
      return ''
    }
    left.room -= text.length
    return text
  }
  const text = (key: string) => {
    if (!left.room) return ''
    const raw = value(values, key)
    // Escaping only lengthens it: skip the work when it cannot fit.
    return spend(raw.length > left.room ? raw : escapeHtmlText(raw))
  }
  return sanitizeRichTextHtml(html, {
    replace(tag, attributes) {
      const inline = tag === 'span' ? attribute(attributes, 'data-collection-field') : undefined
      if (inline !== undefined) {
        // A key never holds `:`, so an inline node cannot reach a field's HTML.
        return COLLECTION_FIELD_KEY.test(inline) ? text(inline) : ''
      }
      const block = tag === 'div' ? attribute(attributes, 'data-collection-html') : undefined
      if (block !== undefined) {
        if (!COLLECTION_FIELD_KEY.test(block) || !left.room) return ''
        let html = sanitized.get(block)
        if (html === undefined) sanitized.set(block, html = sanitizeRichTextHtml(value(values, htmlKey(block))))
        return spend(html)
      }
      return undefined
    },
  })
}

type Parsed = { type: string; name?: string; data?: string; children?: Parsed[] }
const INLINE = new Set(['a', 'abbr', 'img', 'b', 'cite', 'code', 'del', 'dfn', 'em', 'i', 'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'u', 'var'])

/**
 * Rich text as plain text, for a placeholder in a text prop or an inline
 * node. Entities are decoded; blocks and line breaks become single spaces.
 */
export function htmlToText(html: string): string {
  const parts: string[] = []
  const visit = (nodes: Parsed[]) => {
    for (const node of nodes) {
      if (node.type === 'text') parts.push(node.data ?? '')
      else if (node.type === 'tag') {
        const block = !INLINE.has(String(node.name).toLowerCase())
        if (block) parts.push(' ')
        visit(node.children ?? [])
        if (block) parts.push(' ')
      }
    }
  }
  try {
    visit(htmlToDOM(sanitizeRichTextHtml(html)) as unknown as Parsed[])
  } catch {
    return ''
  }
  return parts.join('').replace(/\s+/g, ' ').trim()
}
