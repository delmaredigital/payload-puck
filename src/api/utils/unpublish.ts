/**
 * Taking a page offline. Shared by the plugin's endpoint and the route factory,
 * which both read the live document first.
 */

import type { CollectionSlug, Payload } from 'payload'
import { Forbidden } from 'payload'
import { documentId } from '../../utils/documentId.js'
import { localRequest } from '../../utils/localRequest.js'
import { inLanguage, languageOf, mayUpdate, writeLiveDocument, writeNewestVersion, type Transaction } from './liveDocument.js'

/**
 * Keep a page from becoming the homepage while it goes offline: the site would
 * have a homepage nobody can open, or a second one, because the uniqueness hook
 * does not check drafts. The request can ask for it, and so can the newest draft,
 * which Payload merges into the live document. A page that already is the homepage
 * stays marked, for when it is published again.
 *
 * `live` has every language in it. A site can make the field localized, with a
 * homepage per language: then `language` is the one that `data` is written in.
 */
export function keepHomepage(
  data: Record<string, unknown>,
  live: { isHomepage?: unknown } | null | undefined,
  collection: { flattenedFields?: { name: string }[] } | undefined,
  language: string | undefined
): void {
  const flag = live?.isHomepage
  const isHomepage = flag && typeof flag === 'object' && language ? (flag as Record<string, unknown>)[language] : flag
  if (isHomepage === true) {
    if (data.isHomepage === true) delete data.isHomepage
  } else if (data.isHomepage !== undefined || collection?.flattenedFields?.some((field) => field.name === 'isHomepage')) {
    data.isHomepage = false
  }
}

/**
 * Take the page offline and save what `data` changes with it: in every language, or
 * in `onlyLanguage` where each has its own status. The newest draft stays the newest,
 * and what was live stays in the version history.
 */
export async function takeOffline({ payload, transaction, collection, id, data, locale, onlyLanguage }: {
  payload: Payload
  transaction: Transaction
  collection: string
  id: string
  data: Record<string, unknown>
  locale?: string
  onlyLanguage?: string
}): Promise<unknown> {
  const { _status: _ignored, ...content } = data
  const offline = { _status: 'draft', ...(content.isHomepage === false && { isHomepage: false }) }
  const hasContent = Object.keys(content).length > Object.keys(offline).length - 1
  const target = { collection: collection as CollectionSlug, id: documentId(payload, collection, id), ...(locale && { locale: locale as never, context: { locale } }) }
  const saveDraft = (access: object) => payload.update({ ...target, ...access, data: { ...content, _status: 'draft' }, draft: true } as never)

  if (onlyLanguage) {
    // Payload would build this from the newest version, and put a draft's shared fields
    // on the page in the languages that stay public. So the live page changes only its status.
    return transaction(async (access) => {
      const doc = await saveDraft(access())
      await writeLiveDocument({
        payload, collection, id, locale, access,
        change: ({ _status }) => ({ _status: inLanguage(_status, 'draft', onlyLanguage) }),
      })
      return doc
    })
  }

  try {
    return await transaction(async (access) => {
      // Payload changes the newest version in place when it unpublishes. Content
      // goes into a version of its own first, or it would replace the published one.
      if (hasContent) await saveDraft(access())
      // With `unpublishAllLocales` Payload checks only these fields, not whether the
      // newest draft is complete, and covers every language if it keeps a status for each.
      return payload.update({ ...target, ...access(), data: offline, draft: false, unpublishAllLocales: true } as never)
    })
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'ValidationError') throw error
    // Older Payload 3 releases do not know `unpublishAllLocales`, and refuse while
    // the newest draft is incomplete. The page must still go offline: save the draft
    // under the caller's access, then change only the status of the live document.
    const change = ({ _status, isHomepage }: Record<string, unknown>) => ({
      _status: _status && typeof _status === 'object' ? Object.fromEntries(Object.keys(_status).map((code) => [code, 'draft'])) : 'draft',
      ...(offline.isHomepage === false && { isHomepage: inLanguage(isHomepage, false, languageOf(payload, locale)) }),
    })
    const { drafts } = payload.collections[collection as CollectionSlug].config.versions ?? {}
    // With `drafts.validate` Payload refuses to save an incomplete draft too. There is
    // nothing to save here but the status, so it is written into the draft directly.
    const refusesDraft = !hasContent && typeof drafts === 'object' && drafts.validate === true
    return transaction(async (access) => {
      if (!refusesDraft) {
        const doc = await saveDraft(access())
        await writeLiveDocument({ payload, collection, id, locale, access, change })
        return doc
      }
      const args: { user?: unknown; req?: unknown; overrideAccess: boolean } = access()
      const req = await localRequest(payload, { req: args.req, user: args.user, locale })
      if (!args.overrideAccess && !(await mayUpdate(req, collection, id, offline))) throw new Forbidden(req.t)
      await writeLiveDocument({ payload, collection, id, locale, access, change })
      await writeNewestVersion({ payload, collection, id, req, change })
      return payload.findByID({ ...target, ...access(), draft: true, disableErrors: true } as never)
    })
  }
}
