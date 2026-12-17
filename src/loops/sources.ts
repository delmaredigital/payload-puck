/**
 * Which collections and fields a Loop may read.
 *
 * Nothing is offered by default: the site developer lists every collection and
 * every field. The same definition is read by the Payload plugin, which
 * enforces it on the server, and by the editor, which only uses it for labels
 * and the placeholder list. It holds no functions, so one module can be
 * imported from `payload.config.ts` and from a client component.
 *
 * No React or Payload runtime code in this file.
 */

/** A preset filter. `upcoming` and `past` need a `dateField`. */
export type LoopPreset = 'all' | 'upcoming' | 'past'

export interface LoopFieldDefinition {
  /** Shown in the editor's placeholder list. Defaults to the field name. */
  label?: string
}

export interface LoopSourceDefinition {
  /** Shown in the editor's source select. Defaults to the collection slug. */
  label?: string
  /**
   * The word in front of the dot in placeholders: `{show.title}`. Letters,
   * digits, `_` and `-`. Defaults to the collection slug.
   */
  token?: string
  /**
   * The fields a Loop may read, by name. Top-level fields only (fields inside
   * rows, collapsibles and unnamed tabs count as top-level). Supported types:
   * text, textarea, email, number, checkbox, select, radio, date, upload
   * (gives the file's URL, and `.alt` its alt text) and a single
   * relationship (gives the related record's `useAsTitle` value).
   *
   * A date gives `{show.startsAt}` (with weekday and time when its picker sets
   * a time, otherwise the day), `.weekday` (with weekday, no time), and for a
   * date with a time `.day` (neither) and `.time` (the time alone).
   */
  fields: Record<string, LoopFieldDefinition | true>
  /**
   * Adds `{token.url}`: `prefix` followed by the value of `field`, such as
   * `{ field: 'slug', prefix: '/shows/' }`. `field` need not be listed in
   * `fields`.
   */
  link?: { field: string; prefix?: string }
  /** A date field, for the `upcoming` and `past` presets. Need not be listed in `fields`. */
  dateField?: string
  /** Sort for the `all` preset, as Payload takes it (`-createdAt`). Defaults to the collection's. */
  sort?: string
  /** The most records one Loop may show. Default 24, never more than 100. */
  maxRecords?: number
}

/** Collection slug → what a Loop may read from it. */
export type LoopSources = Record<string, LoopSourceDefinition>

export const DEFAULT_MAX_RECORDS = 24
export const HARD_MAX_RECORDS = 100
export const DEFAULT_LIMIT = 6

/** Identity, for type checking a shared definition. */
export function defineLoopSources<T extends LoopSources>(sources: T): T {
  return sources
}

const TOKEN = /^[A-Za-z_][\w-]*$/

export function sourceToken(slug: string, source: LoopSourceDefinition): string {
  return source.token ?? slug
}

/** The most records a Loop on this source may show. */
export function sourceCap(source: LoopSourceDefinition): number {
  const wanted = Math.floor(Number(source.maxRecords ?? DEFAULT_MAX_RECORDS))
  return Math.max(1, Math.min(Number.isFinite(wanted) ? wanted : DEFAULT_MAX_RECORDS, HARD_MAX_RECORDS))
}

/** A Loop's `limit` as the server applies it. */
export function clampLimit(limit: unknown, source: LoopSourceDefinition): number {
  const wanted = Math.floor(Number(limit))
  const value = Number.isFinite(wanted) && wanted > 0 ? wanted : DEFAULT_LIMIT
  return Math.min(value, sourceCap(source))
}

/** The presets a source supports. */
export function sourcePresets(source: LoopSourceDefinition): LoopPreset[] {
  return source.dateField ? ['all', 'upcoming', 'past'] : ['all']
}

export interface LoopPlaceholder {
  /** `show.title`, written `{show.title}` in a block. */
  key: string
  label: string
}

/** Every placeholder a source offers, for the editor's list. */
export function sourcePlaceholders(slug: string, source: LoopSourceDefinition): LoopPlaceholder[] {
  const token = sourceToken(slug, source)
  const result: LoopPlaceholder[] = Object.entries(source.fields).map(([name, field]) => ({
    key: `${token}.${name}`,
    label: (field !== true && field.label) || name,
  }))
  if (source.link) result.push({ key: `${token}.url`, label: 'URL' })
  return result
}

/**
 * Problems with a definition that do not need the Payload config. The plugin
 * adds the ones that do (unknown collection or field, unsupported type).
 */
export function definitionProblems(sources: LoopSources): string[] {
  const problems: string[] = []
  const tokens = new Map<string, string>()
  for (const [slug, source] of Object.entries(sources)) {
    const token = sourceToken(slug, source)
    if (!TOKEN.test(token)) problems.push(`source "${slug}": token "${token}" may only hold letters, digits, _ and -`)
    const other = tokens.get(token)
    if (other) problems.push(`sources "${other}" and "${slug}" both use the token "${token}"`)
    tokens.set(token, slug)
    if (!source.fields || !Object.keys(source.fields).length) problems.push(`source "${slug}" lists no fields`)
    if (source.link && 'url' in source.fields) {
      problems.push(`source "${slug}": a field named "url" clashes with the link placeholder {${token}.url}`)
    }
  }
  return problems
}
