import type { CollectionSlug, Payload } from 'payload'

/**
 * The id of a document as the database has it, from the id in a URL or a request body.
 * Null if no document can have it: answer that like an unknown one.
 *
 * Databases find a document by other spellings of its id too: `01`, ` 1` and `1e0` for
 * page 1, or a UUID in capitals. A permission hook or access rule that refuses `1` would
 * let those through. So call this first in every route that takes an id, and pass the
 * result to all hooks (as a string), reads and writes.
 */
export async function documentId(payload: Payload, collection: string, requested: unknown): Promise<string | number | null> {
  const id = typedId(payload, collection, String(requested))
  if (typeof id !== 'string') return id

  // How text compares is up to the database: its column type, its collation. So ask it.
  // This reads past access rules, only to learn the id, and says nothing to the caller:
  // without a match the id stays as it is, and the route answers as for any unknown one.
  const found = await payload.db.findOne<{ id: string }>({
    collection: collection as CollectionSlug, where: { id: { equals: id } }, joins: false, select: { id: true },
  })
  return found ? String(found.id) : id
}

/**
 * The id in the type the collection's ids have, or null if it is not written the way
 * such an id is. Payload's own API passes numbers on as numbers, so access rules expect them.
 * On Payload 4 an update with `'1'` instead of `1` can also fail as if the page's slug
 * were taken by another page.
 */
export function typedId(payload: Payload, collection: string, id: string): string | number | null {
  const customType = payload.collections?.[collection as CollectionSlug]?.customIDType
  if ((customType ?? payload.db?.defaultIDType) !== 'number') return id
  const number = canonicalNumber(id)
  // An id field of the site's own can hold fractions. The database's ids are whole.
  if (number === null || (!customType && !Number.isInteger(number))) return null
  // Payload takes the number 0 for no id at all
  return number || id
}

/** The number, if this is the one way JavaScript writes it. An id can be negative. */
export function canonicalNumber(id: string): number | null {
  const number = Number(id)
  if (String(number) !== id || !Number.isFinite(number)) return null
  return Number.isInteger(number) && !Number.isSafeInteger(number) ? null : number
}
