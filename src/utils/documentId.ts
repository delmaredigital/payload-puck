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
 * The id in the type that Payload's REST API gives access rules, or null if it is not
 * written the way such an id is. That type follows the database: it is a number only
 * where the database's own ids are numbers. With UUIDs or ObjectIDs a rule gets text,
 * also in a collection whose own `id` field is a number.
 *
 * Payload 4 (seen in beta.15) takes a page for another one if the type is not the stored
 * one, and then refuses an update because the slug is taken. A number in a numeric database
 * avoids that. For a number field among UUIDs Payload's own API fails in the same way.
 */
export function typedId(payload: Payload, collection: string, id: string): string | number | null {
  const customType = payload.collections?.[collection as CollectionSlug]?.customIDType
  const defaultType = payload.db?.defaultIDType
  if ((customType ?? defaultType) !== 'number') return id
  const number = canonicalNumber(id)
  // An id field of the site's own can hold fractions. The database's ids are whole.
  if (number === null || (!customType && !Number.isInteger(number))) return null
  // The Local API takes the number 0 for no id at all
  return defaultType === 'number' ? number || id : id
}

/** The number, if this is the one way JavaScript writes it. An id can be negative. */
export function canonicalNumber(id: string): number | null {
  const number = Number(id)
  if (String(number) !== id || !Number.isFinite(number)) return null
  return Number.isInteger(number) && !Number.isSafeInteger(number) ? null : number
}
