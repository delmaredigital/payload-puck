import type {
  CollectionBeforeChangeHook,
  CollectionSlug,
  PayloadRequest,
  SanitizedCollectionConfig,
} from 'payload'
import { APIError } from 'payload'
import { typedId } from '../../utils/documentId.js'
import { inLanguage, languageOf, mayBePublished, readAllLanguages, sameStatus, writeLiveDocument, type TransactionAccess } from '../../api/utils/liveDocument.js'

/**
 * Information about an existing homepage page
 */
export interface ExistingHomepageInfo {
  id: string
  title: string
  slug: string
}

/**
 * Error thrown when attempting to set a second page as homepage.
 * Contains information about the existing homepage for client-side handling.
 */
export class HomepageConflictError extends APIError {
  existingHomepage: ExistingHomepageInfo

  constructor(existingHomepage: ExistingHomepageInfo) {
    super(
      `Another page is already set as homepage: "${existingHomepage.title}" (/${existingHomepage.slug})`,
      400,
      // Pass existingHomepage in the data parameter so it appears in the API response
      { existingHomepage },
      true // isPublic - allows the message to be shown to the client
    )
    this.name = 'HomepageConflictError'
    this.existingHomepage = existingHomepage
  }
}

/**
 * True when the collection has Payload drafts enabled. On such a collection a
 * draft-only save writes a version and leaves the live document (and so the
 * live homepage) untouched, so homepage uniqueness is enforced, and any swap
 * performed, only when the page is published.
 */
export function collectionHasDrafts(
  collection: Pick<SanitizedCollectionConfig, 'versions'> | undefined
): boolean {
  const versions = collection?.versions
  return Boolean(versions && versions.drafts)
}

/**
 * Options for the isHomepage uniqueness hook
 */
export interface IsHomepageUniqueHookOptions {
  /**
   * Collection slug to query for existing homepage.
   * Defaults to the current collection.
   */
  collectionSlug?: string
}

/**
 * Creates a beforeChange hook that ensures only one page can have isHomepage: true.
 *
 * When a user tries to set isHomepage to true on a page, this hook:
 * 1. Checks if another page already has isHomepage: true
 * 2. If found, throws a HomepageConflictError with the existing page info
 * 3. The client can then prompt the user to swap homepages
 *
 * @example
 * ```typescript
 * import { createIsHomepageUniqueHook } from '@delmaredigital/payload-puck/plugin'
 *
 * const Pages: CollectionConfig = {
 *   slug: 'pages',
 *   hooks: {
 *     beforeChange: [createIsHomepageUniqueHook()],
 *   },
 *   fields: [...],
 * }
 * ```
 */
export function createIsHomepageUniqueHook(
  options: IsHomepageUniqueHookOptions = {}
): CollectionBeforeChangeHook {
  return async ({ data, originalDoc, req, collection, context }) => {
    // Restoring a version brings back the page's content, not its place on the site
    if (typeof context?.restoreWithHomepage === 'boolean') {
      return { ...data, isHomepage: context.restoreWithHomepage }
    }

    // Skip if explicitly bypassed (used during homepage swap)
    if (context?.skipIsHomepageHook) {
      return data
    }

    // A draft save does not change the live homepage. The check runs when the
    // draft is published, which is when the editor offers the swap.
    //
    // Payload sets `_status: 'draft'` on every draft-only save before this hook
    // runs. Match exactly that: a save with no `_status` on a drafts-enabled
    // collection is a *live* write (Local API or REST without `draft: true`),
    // and must still be checked.
    if (collectionHasDrafts(collection) && data?._status === 'draft') {
      return data
    }

    // Only check if isHomepage is being set to true
    if (data?.isHomepage !== true) {
      return data
    }

    // Deliberately no "already the homepage" shortcut on `originalDoc`: Payload
    // passes the latest *version*, which may be a draft saved with isHomepage
    // true, not the live document. The lookup below excludes this page anyway,
    // so a page that really is the only homepage passes it.

    const collectionSlug = options.collectionSlug || collection.slug
    // Use locale from context (passed by endpoint handler) or fall back to req.locale
    const locale = context?.locale || req.locale

    // Query for existing homepage (excluding current document).
    //
    // `overrideAccess: true` is deliberate. This hook runs *inside* an operation
    // whose access Payload already checked, and it enforces a global invariant:
    // only one page may be the homepage. Evaluating it against the editing user's
    // read rules would let someone create a second homepage merely because they
    // cannot see the first — a correctness bug, not a safeguard.
    //
    // `replacesHomepages` lists the pages that a swap unsets right after this save.
    const replaced = Array.isArray(context?.replacesHomepages) ? context.replacesHomepages : []
    const existingHomepage = await req.payload.find({
      collection: collectionSlug,
      overrideAccess: true,
      // See what the save's own transaction has written
      ...(req.transactionID ? { req: { transactionID: req.transactionID } as PayloadRequest } : {}),
      ...(locale ? { locale: locale.toString() } : {}),
      where: {
        and: [
          { isHomepage: { equals: true } },
          // Exclude current document if it has an ID
          ...(originalDoc?.id ? [{ id: { not_equals: originalDoc.id } }] : []),
          ...(replaced.length ? [{ id: { not_in: replaced } }] : []),
        ],
      },
      limit: 1,
      depth: 0,
    })

    if (existingHomepage.docs.length > 0) {
      const existing = existingHomepage.docs[0] as {
        id: string
        title?: string
        slug?: string
      }

      throw new HomepageConflictError({
        id: String(existing.id),
        title: existing.title || 'Untitled',
        slug: existing.slug || '',
      })
    }

    return data
  }
}

/**
 * Unsets isHomepage on the specified page.
 * Used when swapping homepages.
 *
 * This writes with `overrideAccess: true`, so callers must only invoke it *after*
 * the edit that justifies it has passed access control. Pass `req` so the write
 * joins the caller's transaction and rolls back with it.
 */
export async function unsetHomepage(
  payload: any,
  collectionSlug: string,
  pageId: string | number,
  locale?: string,
  req?: PayloadRequest
): Promise<void> {
  // Deliberate, for the same reason as the uniqueness query above: unsetting the
  // previous homepage is invariant maintenance on behalf of an already-authorized
  // edit, not a user-initiated write to that document.
  const access = () => ({ overrideAccess: true as const, ...(req ? { req } : {}) })
  const id = typedId(payload, collectionSlug, String(pageId)) ?? pageId
  await unsetHomepageAs(access as TransactionAccess, payload, collectionSlug, id, locale)
}

/**
 * {@link unsetHomepage} with the access arguments of the caller, for a caller that
 * must be allowed to change the previous homepage itself.
 *
 * The page keeps its place on the site, and a newer draft of it stays a draft.
 */
export async function unsetHomepageAs(
  access: TransactionAccess,
  payload: any,
  collectionSlug: string,
  pageId: string | number,
  locale?: string
): Promise<void> {
  const target = {
    collection: collectionSlug,
    id: pageId,
    // Skip hooks to avoid infinite loops
    context: { skipIsHomepageHook: true },
    ...(locale ? { locale: locale.toString() } : {}),
  }

  const config = payload.collections?.[collectionSlug]?.config as SanitizedCollectionConfig | undefined
  if (collectionHasDrafts(config)) {
    const read = async (draft: boolean) =>
      (await readAllLanguages(payload, access, { collection: collectionSlug, id: pageId, draft }))!
    const live = await read(false)
    // Payload builds a live write from the newest version. With a newer draft, that
    // would take the page offline and replace its content with the draft's.
    if (!mayBePublished(live) || !sameStatus(live, await read(true))) {
      await payload.update({ ...target, ...access(), data: { isHomepage: false }, draft: true })
      await writeLiveDocument({
        payload, collection: collectionSlug, id: pageId, locale, access,
        // A site can make the field localized, with a homepage per language
        change: ({ isHomepage }) => ({ isHomepage: inLanguage(isHomepage, false, languageOf(payload, locale)) }),
      })
      return
    }
  }

  await payload.update({ ...target, ...access(), data: { isHomepage: false } })
}

/**
 * Completes a homepage swap: unsets isHomepage on every page other than
 * `homepageId`.
 *
 * Call this only after `homepageId` itself has been updated under the caller's
 * access control, and inside the same transaction. Running it first let an
 * unauthorized swap request clear the site's homepage before its own update was
 * rejected (GHSA-cphw-vvv5-c8p7).
 */
export async function unsetOtherHomepages(
  req: PayloadRequest,
  collectionSlug: string,
  homepageId: string | number,
  locale?: string
): Promise<void> {
  // `overrideAccess: true` is deliberate, as in the uniqueness hook: the previous
  // homepage must be found even when the editor cannot read it, or the swap
  // leaves two homepages behind.
  const others = await req.payload.find({
    collection: collectionSlug as CollectionSlug,
    req,
    overrideAccess: true,
    where: {
      and: [
        { isHomepage: { equals: true } },
        { id: { not_equals: homepageId } },
      ],
    },
    pagination: false,
    depth: 0,
    ...(locale ? { locale: locale.toString() as any } : {}),
  })

  for (const doc of others.docs) {
    await unsetHomepage(req.payload, collectionSlug, String(doc.id), locale, req)
  }
}
