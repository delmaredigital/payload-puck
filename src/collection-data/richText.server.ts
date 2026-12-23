/** Turning a list's richText fields into values. Server only. */

import type { Payload } from 'payload'
import type { CollectionRow } from './expand.js'
import type { CollectionSource, RequestUser } from './sources.js'
import { sanitizeRichTextHtml } from '../sanitize/html.js'
import { htmlKey } from '../fields/richtext/extensions/collectionKeys.js'
import { htmlToText } from './richText.js'

interface Context {
  payload: Payload
  user: RequestUser | null
  draft: boolean
  locale?: string
}

/**
 * Adds each richText field's values to its row: `token.field` as plain text,
 * and `html:token.field` as sanitized HTML.
 *
 * `read` gives the rows' documents with the rich text fields unpopulated
 * (depth 0), under the list's own conditions and the reader's access: Payload
 * would otherwise populate linked records without the list's "published only"
 * rule. A converter that shows a linked record loads it itself, with `user`
 * and `draft`. It runs only for a value Payload returned, so never for a
 * field the reader may not read, or a record no longer listed. A converter
 * that fails leaves the field empty and is logged.
 */
export async function fillRecordHtml(
  rows: CollectionRow[],
  names: string[],
  source: CollectionSource,
  token: string,
  read: () => Promise<Record<string, unknown>[]>,
  context: Context,
): Promise<void> {
  if (!names.length || !rows.length) return
  for (const row of rows) {
    for (const name of names) {
      row.values[`${token}.${name}`] = ''
      row.values[htmlKey(`${token}.${name}`)] = ''
    }
  }
  const byId = new Map((await read()).map((doc) => [String(doc.id), doc]))
  await Promise.all(rows.flatMap((row) => names.map(async (name) => {
    const key = `${token}.${name}`
    const value = byId.get(row.id)?.[name]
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
