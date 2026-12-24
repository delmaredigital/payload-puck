/**
 * Working with the live document: the one visitors get, as opposed to the newest
 * draft. `payload.update` always starts from the newest version, so on a page with
 * a newer draft it would put that draft's content live, or take the page offline.
 */

import type { CollectionSlug, Payload, PayloadRequest, SanitizedCollectionConfig, TypeWithID } from 'payload'
import { APIError, commitTransaction, docAccessOperation, initTransaction, killTransaction } from 'payload'
import { localRequest } from '../../utils/localRequest.js'
import type { AccessArgsFactory, PayloadAccessArgs } from './access.js'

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

/** The languages in which a document is published, if its status is kept per language. */
export function publishedLanguages(doc: WithStatus | null | undefined): string[] {
  const status = doc?._status
  return status && typeof status === 'object' ? Object.keys(status).filter((code) => (status as Record<string, unknown>)[code] === 'published') : []
}

/** The language a request is about: the one it names, or the default one. */
export function languageOf(payload: Payload, locale: string | undefined): string | undefined {
  const { localization } = payload.config
  return locale ?? (localization ? localization.defaultLocale : undefined)
}

/** A stored value with `value` in it: in one language, if the field is kept per language. */
export function inLanguage(stored: unknown, value: unknown, language: string | undefined): unknown {
  if (stored === null || stored === undefined) return stored
  return typeof stored === 'object' && language ? { ...stored, [language]: value } : value
}

/** Whether two documents have the same status, in every language if it is kept per language. */
export function sameStatus(a: WithStatus, b: WithStatus): boolean {
  if (typeof a._status !== 'object' || !a._status || typeof b._status !== 'object' || !b._status) return a._status === b._status
  const [left, right] = [a._status, b._status] as Record<string, unknown>[]
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((code) => (left[code] ?? 'draft') === (right[code] ?? 'draft'))
}

/**
 * One document with every language in it, live or as the newest draft. Payload keeps
 * the `locale` of a call on its request, so the request's own is put back afterwards.
 */
export async function readAllLanguages(
  payload: Payload,
  mintAccess: TransactionAccess,
  target: { collection: string; id: string | number; draft: boolean; disableErrors?: boolean }
): Promise<Record<string, unknown> | null> {
  const access = mintAccess()
  const req = access.req as Partial<PayloadRequest> | undefined
  const { locale, fallbackLocale } = req ?? {}
  try {
    return (await payload.findByID({ ...target, ...access, depth: 0, locale: 'all' } as never)) as Record<string, unknown> | null
  } finally {
    if (req) Object.assign(req, { locale, fallbackLocale })
  }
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

/** A {@link Transaction} of its own, for the route factories, which hold no request. */
export function ownTransaction(payload: Payload, access: AccessArgsFactory) {
  const holder: { payload: Payload; transactionID?: number | string | Promise<number | string> } = { payload }
  // Still a promise when the database has no transactions
  const transactionID = () => (holder.transactionID instanceof Promise ? undefined : holder.transactionID)
  return { transactionID, transaction: transactionOn(holder, () => access(transactionID())) }
}

/**
 * Whether the collection's `update` access lets this user save the document as
 * published: the check Payload's own admin makes before it offers Publish. Used for
 * everything that changes what visitors see. Fails closed.
 *
 * The rule also gets the page. Pass the newest draft when it is already loaded.
 */
export async function mayPublish(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  page?: Record<string, unknown> | null
): Promise<boolean> {
  return mayUpdate(req, collection, id, { _status: 'published' }, page)
}

/**
 * Whether `update` access lets this user save the document with these `changes`. Fails closed.
 *
 * On a public page the rule must allow it for the newest draft and for the live page.
 * Anyone who may save drafts decides what the newest draft says, so a rule about the
 * content could otherwise be passed by editing the draft first.
 */
export async function mayUpdate(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  changes: Record<string, unknown>,
  page?: Record<string, unknown> | null
): Promise<boolean> {
  try {
    const config = req.payload.collections[collection as CollectionSlug]?.config
    if (!config) return false
    const read = (draft: boolean) => req.payload.findByID({
      collection: collection as CollectionSlug, id, req, overrideAccess: false, draft, depth: 0, disableErrors: true,
    }) as Promise<Record<string, unknown> | null>
    const pages = [page ?? await read(true)]
    const live = await read(false)
    if (live && (mayBePublished(live) || (await isPublicInAnyLanguage(req, collection, id)))) pages.push(live)

    for (const doc of pages) {
      const permissions = await docAccessOperation({
        id,
        collection: { config } as never,
        data: { ...doc, ...changes },
        req,
      })
      // A rule that returns a query gives `{ permission, where }`, already checked for the live document
      const update = permissions.update as boolean | { permission?: boolean } | undefined
      if (!(typeof update === 'object' ? update.permission === true : update === true)) return false
    }
    return true
  } catch (error) {
    console.error('[payload-puck] Could not check update access, so it is refused:', error)
    return false
  }
}

/**
 * Whether visitors can open this page, in any language, as far as this user may read
 * the live page. The newest draft does not say: it can be a draft of a public page.
 * Never public without drafts, where a page has no status and cannot be unpublished.
 */
export async function isLive(req: PayloadRequest, collection: string, id: string | number): Promise<boolean> {
  const { payload } = req
  if (!payload.collections?.[collection as CollectionSlug]?.config.versions?.drafts) return false
  const target = { collection, id, draft: false, disableErrors: true }
  const access = (() => ({ req, overrideAccess: false })) as unknown as TransactionAccess
  try {
    const live = payload.config.localization
      ? await readAllLanguages(payload, access, target)
      : await payload.findByID({ ...target, collection: collection as CollectionSlug, req, overrideAccess: false, depth: 0 }) as WithStatus | null
    return live !== null && mayBePublished(live)
  } catch (error) {
    console.error('[payload-puck] Could not check whether the page is published:', error)
    return false
  }
}

async function isPublicInAnyLanguage(req: PayloadRequest, collection: string, id: string | number): Promise<boolean> {
  if (!req.payload.config?.localization) return false
  const access = (() => ({ req, overrideAccess: false })) as unknown as TransactionAccess
  return mayBePublished(await readAllLanguages(req.payload, access, { collection, id, draft: false, disableErrors: true }))
}

/**
 * Make other writers of this page wait until the transaction of `req` ends, so that what
 * is read from here on is still true when it is written. Changes nothing in the page, and
 * does nothing without a transaction. This goes to the database and checks no access: the
 * access-checked write must follow in the same transaction.
 */
export async function lockDocument(payload: Payload, { collection, id, req }: { collection: string; id: string | number; req: PayloadRequest }): Promise<void> {
  if (!(await req.transactionID)) return
  const target = { collection: collection as CollectionSlug, where: { id: { equals: id } }, req }
  const stored = await payload.db.findOne<TypeWithID & { updatedAt?: string }>({ ...target, select: { updatedAt: true } })
  if (stored?.updatedAt) await payload.db.updateOne({ ...target, data: { updatedAt: stored.updatedAt } })
}

/**
 * Change the newest version in place. Like {@link writeLiveDocument} this goes to the
 * database: call it only after an access-checked write it serves, or after an explicit
 * check, with a request in the same transaction.
 */
export async function writeNewestVersion({ payload, collection, id, req, change }: {
  payload: Payload
  collection: string
  id: string | number
  req: PayloadRequest
  /** Gets the version in every language. Returns the new values, or null to leave it alone. */
  change: (version: Record<string, unknown>) => Record<string, unknown> | null
}): Promise<void> {
  const newest = await newestVersion(payload, { collection, id, req })
  const values = newest && change(newest.version)
  if (!newest || !values) return
  const { id: versionId, ...versionData } = newest
  await payload.db.updateVersion({
    collection: collection as CollectionSlug, id: versionId, req,
    // The whole version, for the same reason as in `writeLiveDocument`
    versionData: { ...versionData, version: { ...newest.version, ...values } } as never,
  })
}

/** The newest version as it is stored, in every language. */
export async function newestVersion(payload: Payload, { collection, id, req }: { collection: string; id: string | number; req: PayloadRequest }) {
  const { docs } = await payload.db.findVersions<Record<string, unknown>>({
    collection: collection as CollectionSlug, where: { parent: { equals: id } }, sort: '-updatedAt', limit: 1, pagination: false, locale: 'all', req,
  })
  return docs[0] as { id: string | number; version: Record<string, unknown> } | undefined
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
  id: string | number
  change: (stored: Record<string, unknown>) => Record<string, unknown>
  locale?: string
  access: TransactionAccess
}): Promise<void> {
  const args: { user?: unknown; req?: unknown } = access()
  const context = { skipIsHomepageHook: { collection, id } }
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
