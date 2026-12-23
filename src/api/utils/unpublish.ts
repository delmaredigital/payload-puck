/**
 * What taking a page offline may do to it. Shared by the plugin's endpoint and
 * the route factory, which both read the live document first.
 */

interface LiveDocument {
  _status?: unknown
  isHomepage?: unknown
}

/**
 * Whether visitors may be able to open this live document. A status kept per
 * language counts as published if any language is. An unreadable document counts
 * too, so a permission check is never skipped for it.
 */
export function mayBePublished(live: LiveDocument | null | undefined): boolean {
  const status = live?._status
  if (!live) return true
  return status && typeof status === 'object' ? Object.values(status).includes('published') : status === 'published'
}

/**
 * Keep a page from becoming the homepage while it goes offline: the site would
 * have a homepage nobody can open, or a second one, because the uniqueness hook
 * does not check drafts. The request can ask for it, and so can the newest draft,
 * which Payload merges into the live document. A page that already is the homepage
 * stays marked, for when it is published again.
 */
export function keepHomepage(
  data: Record<string, unknown>,
  live: LiveDocument | null | undefined,
  collection: { flattenedFields?: { name: string }[] } | undefined
): void {
  if (live?.isHomepage === true) {
    if (data.isHomepage === true) delete data.isHomepage
  } else if (data.isHomepage !== undefined || collection?.flattenedFields?.some((field) => field.name === 'isHomepage')) {
    data.isHomepage = false
  }
}
