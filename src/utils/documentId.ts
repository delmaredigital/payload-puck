import type { CollectionSlug, Payload } from 'payload'

/**
 * The id from a URL as the database has it: a number in most SQL databases. Payload's
 * own API converts it, the Local API does not. On Payload 4 an update with `'1'` instead
 * of `1` can then fail as if the page's slug were taken by another page.
 */
export function documentId(payload: Payload, collection: string, id: string | number): string | number {
  const type = payload.collections?.[collection as CollectionSlug]?.customIDType ?? payload.db?.defaultIDType
  return type === 'number' && String(id).trim() !== '' && Number.isFinite(Number(id)) ? Number(id) : id
}
