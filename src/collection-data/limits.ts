// Shared by the editor, planner and server. Only the Payload plugin sets these.
export const DEFAULT_MAX_RECORDS = 24
export const DEFAULT_LIMIT = 6
export const MAX_QUERIES = 20
export const MAX_ROWS = 200

export interface CollectionDataLimits {
  /** Maximum records per list, also subject to each source's maxRecords. Default 100. */
  perList?: number
  /** Page-wide budget for rows and template copies. Default 200 or twice perList, whichever is higher. */
  perPage?: number
  /** Total serialized characters across expanded copies. Default 5,000 per page row, at least 1,000,000. */
  expandedCharacters?: number
}

export function collectionLimits(options: CollectionDataLimits = {}) {
  const {
    perList = 100,
    perPage = Math.max(MAX_ROWS, 2 * perList),
    expandedCharacters = Math.max(1_000_000, perPage * 5_000),
  } = options
  for (const [key, value] of Object.entries({ perList, perPage, expandedCharacters })) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new RangeError(`[payload-puck] collection-data: limits.${key} must be a positive integer`)
    }
  }
  if (perPage < perList) throw new RangeError('[payload-puck] collection-data: limits.perPage must be at least limits.perList')
  return { perList, perPage, expandedCharacters }
}

export const DEFAULT_LIMITS = collectionLimits()
