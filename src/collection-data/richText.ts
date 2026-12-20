/**
 * Filling record fields into stored rich text. Shared by the route and Preview,
 * so no Payload and no editor code here.
 *
 * Only the two elements the editor's record nodes write are filled, found by
 * their attribute, never by looking for placeholder text in the markup:
 * `span[data-collection-field]` takes the field's value as escaped text, its
 * line breaks as `<br>`, and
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

export function fillBudget() {
  let remaining = MAX_FILLED
  const sanitized = new Map<string, string>()
  function spend(text: string): string {
    if (text.length > remaining) {
      remaining = 0
      return ''
    }
    remaining -= text.length
    return text
  }
  return {
    spend,
    inline(raw: string) {
      if (!remaining) return ''
      return spend(raw.length > remaining ? raw : escapeHtmlText(raw).replace(/\r?\n/g, '<br>'))
    },
    block(key: string, raw: string) {
      if (!remaining) return ''
      let html = sanitized.get(key)
      if (html === undefined) sanitized.set(key, html = sanitizeRichTextHtml(raw))
      return spend(html)
    },
  }
}

/** Share the budget across one template copy only, even when queries repeat. */
export function fillRichText(html: string, values: Readonly<Record<string, string>>, budget = fillBudget()): string {
  return sanitizeRichTextHtml(html, {
    replace(tag, attributes) {
      const inline = tag === 'span' ? attribute(attributes, 'data-collection-field') : undefined
      if (inline !== undefined) {
        return COLLECTION_FIELD_KEY.test(inline) ? budget.inline(value(values, inline)) : ''
      }
      const block = tag === 'div' ? attribute(attributes, 'data-collection-html') : undefined
      if (block !== undefined) {
        return COLLECTION_FIELD_KEY.test(block) ? budget.block(block, value(values, htmlKey(block))) : ''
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
