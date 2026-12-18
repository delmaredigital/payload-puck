/** Turning a list's richText fields into values. Server only. */

import type { FlattenedField, Payload, TypedUser } from 'payload'
import type { CollectionRow } from './expand.js'
import type { CollectionSource } from './sources.js'
import { sanitizeRichTextHtml } from '../sanitize/html.js'
import { htmlKey } from '../fields/richtext/extensions/collectionKeys.js'
import { htmlToText } from './richText.js'

interface Context {
  payload: Payload
  user: TypedUser | null
  draft: boolean
  locale?: string
}

/**
 * Adds each richText field's values to its row: `token.field` as plain text,
 * and `html:token.field` as sanitized HTML. The converter runs only for a
 * value Payload returned, so never for a field the reader may not read. A
 * converter that fails leaves the field empty and is logged.
 */
export async function fillRecordHtml(
  rows: CollectionRow[],
  docs: Record<string, unknown>[],
  fields: Map<string, FlattenedField>,
  source: CollectionSource,
  token: string,
  context: Context,
): Promise<void> {
  const rich = [...fields].filter(([, field]) => field.type === 'richText')
  if (!rich.length) return
  await Promise.all(rows.flatMap((row, index) => rich.map(async ([name]) => {
    const key = `${token}.${name}`
    row.values[key] = ''
    row.values[htmlKey(key)] = ''
    const value = docs[index]?.[name]
    if (value === null || value === undefined || value === '') return
    const own = source.fields[name]
    if (own === true || typeof own?.html !== 'function') return
    try {
      const html = sanitizeRichTextHtml(String(await own.html({ value, ...context })))
      row.values[key] = htmlToText(html)
      row.values[htmlKey(key)] = html
    } catch (error) {
      context.payload.logger.error({ err: error, field: key }, 'Could not convert a collection rich text field')
    }
  })))
}
