/**
 * Working with the live document: the one visitors get, as opposed to the newest
 * draft. `payload.update` always starts from the newest version, so on a page with
 * a newer draft it would put that draft's content live, or take the page offline.
 */

import type { CollectionSlug, Payload, PayloadRequest, SanitizedCollectionConfig, TypeWithID } from 'payload'
import { APIError, commitTransaction, docAccessOperation, initTransaction, killTransaction, restoreVersionOperation } from 'payload'
import { localRequest } from '../../utils/localRequest.js'
import type { PayloadAccessArgs } from './access.js'

interface WithStatus {
  _status?: unknown
}

/**
 * Whether visitors may be able to open this live document. A status kept per
 * language counts as published if any language is. An unreadable document counts
 * too, so a permission check is never skipped for it.
 */
export function mayBePublished(live: WithStatus | null | undefined): boolean {
  if (!live) return true
  const status = live._status
  return status && typeof status === 'object' ? Object.values(status).includes('published') : status === 'published'
}

/** Whether two documents have the same status, in every language if it is kept per language. */
export function sameStatus(a: WithStatus, b: WithStatus): boolean {
  if (typeof a._status !== 'object' || !a._status || typeof b._status !== 'object' || !b._status) return a._status === b._status
  const [left, right] = [a._status, b._status] as Record<string, unknown>[]
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((code) => (left[code] ?? 'draft') === (right[code] ?? 'draft'))
}

/** The languages in which a document is published, if its status is kept per language (Payload 4). */
export function publishedLanguages(doc: WithStatus | null | undefined): string[] {
  const status = doc?._status
  return status && typeof status === 'object' ? Object.keys(status).filter((code) => (status as Record<string, unknown>)[code] === 'published') : []
}

/**
 * Read in every language. Payload keeps the `locale` of a call on its request, so the
 * request's own is put back afterwards.
 */
async function inAllLanguages<Result>(mintAccess: TransactionAccess, read: (access: PayloadAccessArgs) => Promise<Result>): Promise<Result> {
  const access = mintAccess()
  const req = access.req as Partial<PayloadRequest> | undefined
  const { locale, fallbackLocale } = req ?? {}
  try {
    return await read(access)
  } finally {
    if (req) Object.assign(req, { locale, fallbackLocale })
  }
}

/** One document with every language in it, live or as the newest draft. */
export async function readAllLanguages(
  payload: Payload,
  mintAccess: TransactionAccess,
  target: { collection: string; id: string; draft: boolean; disableErrors?: boolean }
): Promise<Record<string, unknown> | null> {
  return inAllLanguages(mintAccess, async (access) =>
    (await payload.findByID({ ...target, ...access, depth: 0, locale: 'all' } as never)) as Record<string, unknown> | null)
}

/** One version with every language in it. */
export async function readVersion(
  payload: Payload,
  mintAccess: TransactionAccess,
  target: { collection: string; id: string }
): Promise<{ parent: unknown; version: WithStatus }> {
  return inAllLanguages(mintAccess, async (access) =>
    (await payload.findVersionByID({ ...target, ...access, depth: 0, locale: 'all' } as never)) as unknown as { parent: unknown; version: WithStatus })
}

/** Mints the access arguments of one Local API call that belongs to a transaction. */
export type TransactionAccess = () => PayloadAccessArgs

/** Runs `work` in one transaction: all of its writes are kept, or none. */
export type Transaction = <Result>(work: (access: TransactionAccess) => Promise<Result>) => Promise<Result>

/**
 * A {@link Transaction} on `holder`, which carries the transaction id: a request,
 * or an object with only `payload`. Joins one that is already open on it.
 */
export function transactionOn(holder: { payload: Payload; transactionID?: unknown }, access: TransactionAccess): Transaction {
  return async (work) => {
    const req = holder as PayloadRequest
    const owned = await initTransaction(req)
    try {
      const result = await work(access)
      if (owned) await commitTransaction(req)
      return result
    } catch (error) {
      if (owned) await killTransaction(req)
      throw error
    }
  }
}

/**
 * Whether the collection's `update` access lets this user save the document as
 * published: the check Payload's own admin makes before it offers Publish. Used for
 * everything that changes what visitors see. Fails closed.
 *
 * The rule also gets the page. Pass it when it is already loaded.
 */
export async function mayPublish(
  req: PayloadRequest,
  collection: string,
  id: string,
  page?: Record<string, unknown> | null
): Promise<boolean> {
  return mayUpdate(req, collection, id, { _status: 'published' }, page)
}

/** Whether `update` access lets this user save the document with these `changes`. Fails closed. */
export async function mayUpdate(
  req: PayloadRequest,
  collection: string,
  id: string,
  changes: Record<string, unknown>,
  page?: Record<string, unknown> | null
): Promise<boolean> {
  try {
    const config = req.payload.collections[collection as CollectionSlug]?.config
    if (!config) return false
    const doc = page ?? await req.payload.findByID({
      collection: collection as CollectionSlug, id, req, overrideAccess: false, draft: true, depth: 0, disableErrors: true,
    })
    const permissions = await docAccessOperation({
      id,
      collection: { config } as never,
      data: { ...doc, ...changes },
      req,
    })
    // A rule that returns a query gives `{ permission, where }`, already checked for this document
    const update = permissions.update as boolean | { permission?: boolean } | undefined
    return typeof update === 'object' ? update.permission === true : update === true
  } catch (error) {
    console.error('[payload-puck] Could not check update access, so it is refused:', error)
    return false
  }
}

/**
 * Whether restoring this version (from {@link readVersion}) over the live page would
 * put a draft there. A restore writes every language, with the status each had. So on
 * Payload 4 a version is only safe if it is published in the language being edited,
 * and in every other language that visitors can open now.
 */
export async function isDraftVersion(
  payload: Payload,
  mintAccess: TransactionAccess,
  { version, collection, id, locale }: { version: WithStatus; collection: string; id: string; locale?: string }
): Promise<boolean> {
  if (!version._status || typeof version._status !== 'object') return version._status === 'draft'
  const { localization } = payload.config
  const language = locale ?? (localization ? localization.defaultLocale : undefined)
  const published = publishedLanguages(version)
  if (!language || !published.includes(language)) return true
  const live = await readAllLanguages(payload, mintAccess, { collection, id, draft: false, disableErrors: true })
  return !live || publishedLanguages(live).some((code) => !published.includes(code))
}

/**
 * Restore a version as the newest draft, under the caller's access. The live document
 * stays as it is. This calls Payload's operation itself, because `payload.restoreVersion`
 * ignores `draft` on Payload 3 and would write the live document.
 */
export async function restoreAsDraft({ payload, access, collection, versionId, locale }: {
  payload: Payload
  access: { req?: unknown; user?: unknown; overrideAccess: boolean }
  collection: string
  versionId: string
  locale?: string
}): Promise<unknown> {
  // A draft never becomes the live homepage, so the uniqueness check does not apply
  const context = { skipIsHomepageHook: true }
  const req = await localRequest(payload, { req: access.req, user: access.user, locale, context })
  return restoreVersionOperation({
    collection: payload.collections[collection as CollectionSlug],
    id: versionId,
    draft: true,
    overrideAccess: access.overrideAccess,
    req,
  } as never)
}

/**
 * Write a few fields of the live document and leave every version alone. This goes
 * to the database, so it checks no access and no validation: call it only after an
 * access-checked write it serves, with that write's `access`, in the same transaction.
 *
 * `change` gets the stored document, with every language in it, and returns the new
 * values. It can run again: the write only succeeds on the document it was given, so
 * a publish at the same moment is not undone. (Payload before 3.96 checks that just
 * before the write, not in it.)
 *
 * The collection's `afterChange` hooks still run, with the live document before and
 * after, because sites clear their page cache there.
 */
export async function writeLiveDocument({ payload, collection, id, change, locale, access }: {
  payload: Payload
  collection: string
  id: string
  change: (stored: Record<string, unknown>) => Record<string, unknown>
  locale?: string
  access: TransactionAccess
}): Promise<void> {
  const args: { user?: unknown; req?: unknown } = access()
  const context = { skipIsHomepageHook: true }
  const req = await localRequest(payload, { req: args.req, user: args.user, locale, context })
  // `overrideAccess: true` is deliberate: hooks get the whole document, and it is not returned to the caller.
  const read = () => payload.findByID({
    collection: collection as CollectionSlug, id, req, overrideAccess: true, draft: false, depth: 0, ...(locale ? { locale: locale as never } : {}),
  })

  let data: Record<string, unknown> = {}
  let previousDoc
  let refusedAt: unknown
  for (let attempt = 1; ; attempt++) {
    previousDoc = await read()
    // Write the whole document back, as Payload does: given only a localized field, the
    // SQL adapters empty the other localized fields and every blocks field.
    const stored = await payload.db.findOne<TypeWithID & Record<string, unknown>>({
      collection: collection as CollectionSlug, where: { id: { equals: id } }, locale: 'all', req,
    })
    if (!stored) throw new APIError('This page no longer exists.', 404, undefined, true)
    data = change(stored)
    // SQLite keeps an imported date as it was given, and a query for it never matches
    // `2026-01-01T00:00:00Z`. If the date is still the same, nobody changed the page.
    const unchanged = stored.updatedAt && stored.updatedAt !== refusedAt ? [{ updatedAt: { equals: stored.updatedAt } }] : []
    const written = await payload.db.updateOne({
      collection: collection as CollectionSlug,
      where: { and: [{ id: { equals: id } }, ...unchanged] },
      data: { ...stored, ...data, updatedAt: new Date().toISOString() },
      req,
    })
    if (written) break
    refusedAt = stored.updatedAt
    if (attempt === 5) throw new APIError('This page is being changed by someone else. Try again.', 409, undefined, true)
  }
  let doc = await read()

  const config: SanitizedCollectionConfig = payload.collections[collection as CollectionSlug].config
  for (const hook of config.hooks?.afterChange ?? []) {
    doc = (await hook({
      collection: config, context: req.context, data, doc, draft: false, operation: 'update', overrideAccess: true, previousDoc, req,
    } as never)) || doc
  }
}
