/** Restoring a version, for the plugin's endpoint and the route factory. */

import type { CollectionSlug, FlattenedField, Payload, PayloadRequest } from 'payload'
import { restoreVersionOperation } from 'payload'
import { canonicalNumber } from '../../utils/documentId.js'
import { localRequest } from '../../utils/localRequest.js'
import { collectionHasDrafts, type HomepageFlags } from '../../plugin/hooks/isHomepageUnique.js'
import { languageOf, lockDocument, newestVersion, publishedLanguages, writeLiveDocument, writeNewestVersion, type Transaction, type TransactionAccess } from './liveDocument.js'

type Doc = Record<string, unknown>

const isRecord = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value)
const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && !value.length)

/** The status and the homepage are about the page's place on the site, not its texts. */
const isText = (field: FlattenedField) => field.name !== '_status' && field.name !== 'isHomepage'
const isContainer = (field: FlattenedField): field is FlattenedField & { flattenedFields: FlattenedField[] } =>
  field.type === 'group' || field.type === 'tab'

/** The languages in which a stored document says anything. */
function languagesWithText(fields: FlattenedField[], doc: Doc): string[] {
  return fields.filter(isText).flatMap((field) => {
    const value = doc[field.name]
    if (!isRecord(value)) return []
    if (field.localized) return Object.keys(value).filter((code) => !isEmpty(value[code]))
    return isContainer(field) ? languagesWithText(field.flattenedFields, value) : []
  })
}

/**
 * `version` with the texts of `current` where the version has none, in every language
 * but `language`. Looks at the page's own fields and those in groups and tabs. Returns
 * `version` itself if nothing is missing.
 */
function withOtherLanguages(fields: FlattenedField[], version: Doc, current: Doc, language: string | undefined): Doc {
  let result = version
  for (const field of fields.filter(isText)) {
    const [then, now] = [version[field.name], current[field.name]]
    if (!isRecord(now)) continue
    const restored = isRecord(then) ? then : {}
    let value = restored
    if (field.localized) {
      const missing = Object.entries(now).filter(([code, text]) => code !== language && !isEmpty(text) && isEmpty(restored[code]))
      if (missing.length) value = { ...restored, ...Object.fromEntries(missing) }
    } else if (isContainer(field)) {
      value = withOtherLanguages(field.flattenedFields, restored, now, language)
    }
    if (value !== restored) result = { ...result, [field.name]: value }
  }
  return result
}

/**
 * Whether the version is published wherever that matters: in the language being edited,
 * and in every language that visitors can open now. A restore writes all of them, with
 * the status each had. A version without a status was never published as such.
 */
function isPublishedVersion(version: Doc, live: Doc, language: string | undefined): boolean {
  if (!isRecord(version._status)) return version._status === 'published'
  const published = publishedLanguages(version)
  return Boolean(language && published.includes(language)) && publishedLanguages(live).every((code) => published.includes(code))
}

/**
 * Restore a version of the page `id`, under the caller's access. Returns the page, or
 * null if the version is not one of this page.
 *
 * A restore writes the whole page in every language, as Payload's own does. Unlike
 * Payload's, it never takes something off the site that nobody asked to remove:
 *
 * - The version comes back as a draft, and the live page stays, if the version was not
 *   published, if the user may not publish, or if a public language would lose its text.
 * - In that draft, a language that the version has no text for keeps the text it has now.
 *   Otherwise publishing the draft would remove it after all.
 * - The page stays the homepage, or stays another page, whatever it was at the time.
 */
export async function restorePage({ payload, access, transaction, collection, id, versionId: requested, locale, mayGoLive }: {
  payload: Payload
  access: TransactionAccess
  transaction: Transaction
  collection: string
  id: string | number
  versionId: unknown
  locale?: string
  /** Whether the user may change what visitors see. Asked only when that matters. */
  mayGoLive: () => Promise<boolean>
}): Promise<unknown> {
  const slug = collection as CollectionSlug
  const inLocale = locale ? { locale: locale as never } : {}

  // Versions have the database's kind of id, whatever the collection's own ids are
  const asked = payload.db.defaultIDType === 'number' ? canonicalNumber(String(requested)) : String(requested)
  if (asked === null) return null

  // This read checks access. The permissions below are about the page in the URL, so
  // the version must be its own.
  const allowed = await payload.findVersionByID({ collection: slug, ...access(), id: asked, depth: 0, ...inLocale } as never) as unknown as { id: string | number; parent: unknown }
  if (String(allowed.parent) !== String(id)) return null
  const versionId = allowed.id

  const { config } = payload.collections[slug]
  const fields = payload.config.localization ? config.flattenedFields : []
  const language = languageOf(payload, locale)

  const request = async (access: TransactionAccess, context?: Doc) => {
    const { req, user } = access() as { user?: unknown; req?: unknown }
    return localRequest(payload, { req, user, locale, context })
  }
  const stored = (req: PayloadRequest) =>
    payload.db.findOne<Doc & { id: string }>({ collection: slug, where: { id: { equals: id } }, locale: 'all', req })
  // Read as stored, because it decides what is written. The caller gets none of it.
  const readPages = async (req: PayloadRequest) => {
    const live = await stored(req)
    const { docs: [found] } = await payload.db.findVersions<Doc>({ collection: slug, where: { id: { equals: versionId } }, limit: 1, pagination: false, locale: 'all', req })
    if (!live || !found) return null
    const version = found.version as Doc
    const losesText =
      withOtherLanguages(fields, version, live, language) !== version ||
      (language !== undefined && languagesWithText(fields, live).includes(language) && !languagesWithText(fields, version).includes(language))
    return { live, current: (await newestVersion(payload, { collection, id, req }))?.version ?? live, takesAway: losesText || !isPublishedVersion(version, live, language) }
  }

  const before = await readPages(await request(access))
  if (!before) return null
  const hasDrafts = collectionHasDrafts(config)
  const allowedLive = !hasDrafts || (!before.takesAway && (await mayGoLive()))
  const hasHomepage = config.flattenedFields.some((field) => field.name === 'isHomepage')

  return transaction(async (access) => {
    // Someone can publish a language while the permission hooks answer. So look again, and
    // keep others from changing the page in between, where the database has transactions.
    const reading = await request(access)
    await lockDocument(payload, { collection, id, req: reading })
    const now = await readPages(reading)
    if (!now) return null
    const { live, current } = now
    const asDraft = hasDrafts && (!allowedLive || now.takesAway)

    // A site can make the field localized, with a homepage per language
    const homepage = isRecord(live.isHomepage) ? live.isHomepage : live.isHomepage === true
    // The plugin's hook applies this in the restore itself. What it cannot do, because the
    // field is localized or the collection does not have the hook, is corrected afterwards.
    const req = await request(access, {
      skipIsHomepageHook: { collection, id },
      ...(hasHomepage && typeof homepage === 'boolean' && { restoreWithHomepage: { collection, id, isHomepage: homepage } }),
    } satisfies HomepageFlags)
    // Payload's operation itself, because `payload.restoreVersion` ignores `draft` on
    // Payload 3 and would write the live document.
    const restored = await restoreVersionOperation({
      collection: payload.collections[slug], id: versionId, draft: asDraft, overrideAccess: access().overrideAccess, req,
    } as never)

    const correct = (doc: Doc): Doc | null => {
      const fixed = asDraft || !hasDrafts ? withOtherLanguages(fields, doc, current, language) : doc
      const keepsHomepage = !hasHomepage || JSON.stringify(doc.isHomepage || false) === JSON.stringify(homepage)
      return fixed === doc && keepsHomepage ? null : { ...fixed, ...(hasHomepage && { isHomepage: homepage }) }
    }
    let corrected = false
    const change = (doc: Doc): Doc | null => {
      const values = correct(doc)
      corrected ||= values !== null
      return values
    }
    if (!asDraft) {
      const written = await stored(req)
      if (written && correct(written)) await writeLiveDocument({ payload, collection, id, locale, access, change: (doc) => change(doc) ?? {} })
    }
    await writeNewestVersion({ payload, collection, id, req, change })
    if (!corrected) return restored

    const page = await payload.findByID({ collection: slug, ...access(), id, draft: asDraft, disableErrors: true, ...inLocale } as never)
    return page ?? restored
  })
}
