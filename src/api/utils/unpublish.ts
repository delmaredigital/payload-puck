/**
 * Taking a page offline. Shared by the plugin's endpoint and the route factory,
 * which both read the live document first.
 */

import type { CollectionSlug, Payload } from 'payload'
import { readAllLanguages, writeLiveDocument, type Transaction } from './liveDocument.js'

/**
 * Keep a page from becoming the homepage while it goes offline: the site would
 * have a homepage nobody can open, or a second one, because the uniqueness hook
 * does not check drafts. The request can ask for it, and so can the newest draft,
 * which Payload merges into the live document. A page that already is the homepage
 * stays marked, for when it is published again.
 */
export function keepHomepage(
  data: Record<string, unknown>,
  live: { isHomepage?: unknown } | null | undefined,
  collection: { flattenedFields?: { name: string }[] } | undefined
): void {
  if (live?.isHomepage === true) {
    if (data.isHomepage === true) delete data.isHomepage
  } else if (data.isHomepage !== undefined || collection?.flattenedFields?.some((field) => field.name === 'isHomepage')) {
    data.isHomepage = false
  }
}

/**
 * Take the page offline in every language, and save what `data` changes with it.
 * The newest draft stays the newest, and what was live stays in the version history.
 */
export async function takeOffline({ payload, transaction, collection, id, data, locale }: {
  payload: Payload
  transaction: Transaction
  collection: string
  id: string
  data: Record<string, unknown>
  locale?: string
}): Promise<unknown> {
  const { _status: _ignored, ...content } = data
  const offline = { _status: 'draft', ...(content.isHomepage === false && { isHomepage: false }) }
  const target = { collection: collection as CollectionSlug, id, ...(locale && { locale: locale as never, context: { locale } }) }

  try {
    return await transaction(async (access) => {
      // Payload changes the newest version in place when it unpublishes. Content
      // goes into a version of its own first, or it would replace the published one.
      if (Object.keys(content).length > Object.keys(offline).length - 1) {
        await payload.update({ ...target, ...access(), data: { ...content, _status: 'draft' }, draft: true } as never)
      }
      // With `unpublishAllLocales` Payload checks only these fields, not whether the
      // newest draft is complete, and covers every language if it keeps a status for each.
      return payload.update({ ...target, ...access(), data: offline, draft: false, unpublishAllLocales: true } as never)
    })
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'ValidationError') throw error
    // Older Payload 3 releases do not know `unpublishAllLocales`, and refuse while
    // the newest draft is incomplete. The page must still go offline: save the draft
    // under the caller's access, then change only the status of the live document.
    return transaction(async (access) => {
      const doc = await payload.update({ ...target, ...access(), data: { ...content, _status: 'draft' }, draft: true } as never)
      const live = await readAllLanguages(payload, access, { collection, id, draft: false, disableErrors: true })
      const _status = live?._status && typeof live._status === 'object'
        ? Object.fromEntries(Object.keys(live._status).map((code) => [code, 'draft']))
        : 'draft'
      await writeLiveDocument({ payload, collection, id, data: { ...offline, _status }, locale, access })
      return doc
    })
  }
}
