/** Turning a list's richText fields into values. Server only. */

import type { CollectionSlug, FlattenedField, Payload, TypedUser } from 'payload'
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
 * and `html:token.field` as sanitized HTML.
 *
 * The fields are read again at depth 0, with the reader's access, so the
 * converter gets ids where the stored value links other records: Payload
 * would populate them without the list's "published only" rule. A converter
 * that shows a linked record loads it itself, with `user` and `draft`. It runs
 * only for a value Payload returned, so never for a field the reader may not
 * read. A converter that fails leaves the field empty and is logged.
 */
export async function fillRecordHtml(
  rows: CollectionRow[],
  slug: string,
  fields: Map<string, FlattenedField>,
  source: CollectionSource,
  token: string,
  context: Context,
): Promise<void> {
  const rich = [...fields].filter(([, field]) => field.type === 'richText').map(([name]) => name)
  if (!rich.length || !rows.length) return
  for (const row of rows) {
    for (const name of rich) {
      row.values[`${token}.${name}`] = ''
      row.values[htmlKey(`${token}.${name}`)] = ''
    }
  }
  const { docs } = await context.payload.find({
    collection: slug as CollectionSlug,
    overrideAccess: false,
    user: context.user,
    draft: context.draft,
    locale: context.locale as never,
    where: { id: { in: rows.map(({ id }) => id) } },
    select: Object.fromEntries(rich.map((name) => [name, true])) as never,
    depth: 0,
    limit: rows.length,
    pagination: false,
  })
  const byId = new Map(docs.map((doc) => [String((doc as { id: unknown }).id), doc as Record<string, unknown>]))
  await Promise.all(rows.flatMap((row) => rich.map(async (name) => {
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
