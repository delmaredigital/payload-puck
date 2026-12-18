/**
 * Which collections and fields a Loop may read.
 *
 * Nothing is offered by default: the site developer lists every collection and
 * every field. The same definition is read by the Payload plugin, which
 * enforces it on the server, and by the editor, which only uses it for labels
 * and the placeholder list. One module can be imported from
 * `payload.config.ts` and from a client component. Import it there: do not
 * pass it from a server component as a prop, as a preset's `where` may be a
 * function.
 *
 * No React or Payload runtime code in this file.
 */

import type { Where } from 'payload'

/** A built-in preset. `upcoming` and `past` need a `dateField`. */
export type LoopBuiltInPreset = 'all' | 'upcoming' | 'past'

/** A built-in preset or the name of one the source defines in `presets`. */
export type LoopPreset = LoopBuiltInPreset | (string & {})

export const BUILT_IN_PRESETS: readonly LoopBuiltInPreset[] = ['all', 'upcoming', 'past']

/**
 * A filter the site developer writes, which editors pick by its label. The
 * editor cannot change it: Loops offer no query of the editor's own.
 */
export interface LoopPresetDefinition {
  /** Shown in the editor's select. Defaults to the preset's name. */
  label?: string
  /**
   * A Payload `where`, or a function that builds one from the time the page
   * is rendered (for "this week" and the like). It is combined with "published
   * only" and runs with the reader's access like every Loop query. It may use
   * any field of the collection without a read rule of its own, opted in or
   * not: what it filters by is never shown unless it is opted in.
   */
  where: Where | ((context: { now: Date }) => Where)
  /** Sort, as Payload takes it (`-startsAt`). Defaults to the source's `sort`. */
  sort?: string
}

export interface LoopFieldDefinition {
  /** Shown in the editor's placeholder list. Defaults to the field name. */
  label?: string
  /**
   * `false` keeps the field out of the editor's Order list; it can still be
   * placed in a block. Fields of a type with an order (text, number, date,
   * select, ...) are offered by default.
   */
  sortable?: boolean
}

/**
 * An order the site developer writes, which editors pick by its label, such
 * as "Venue, then latest first". It may sort by several fields.
 */
export interface LoopOrderDefinition {
  /** Shown in the editor's Order list. Defaults to the order's name. */
  label?: string
  /**
   * As Payload takes it: `'-startsAt'`, or `['venue', '-startsAt']` for one
   * field after another. Any field of the collection without a read rule of
   * its own, opted in or not.
   */
  sort: string | string[]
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
  /**
   * Presets of the site's own, by name, offered after the built-in ones:
   * `{ mainStage: { label: 'Main Stage', where: { venue: { equals: 'Main Stage' } } } }`.
   * Names may hold letters, digits, `_` and `-`, and may not be `all`,
   * `upcoming` or `past`.
   */
  presets?: Record<string, LoopPresetDefinition>
  /**
   * Orders of the site's own, by name, offered in the editor's Order list after
   * Automatic and Random: `{ venueThenDate: { label: 'Venue, then date', sort: ['venue', 'startsAt'] } }`.
   * Names may hold letters, digits, `_` and `-`, and may not be `default` or
   * `random`.
   */
  orders?: Record<string, LoopOrderDefinition>
  /** The most records one Loop may show. Default 24, never more than 100. */
  maxRecords?: number
}

/** Collection slug → what a Loop may read from it. */
export type LoopSources = Record<string, LoopSourceDefinition>

export const DEFAULT_MAX_RECORDS = 24
export const HARD_MAX_RECORDS = 100
export const DEFAULT_LIMIT = 6

/**
 * The "Show more" button: `no` none, `text` the button alone after the
 * records, at its own size, `card` a cell as large as a record's with the
 * button in its middle.
 */
export type LoopMoreMode = 'no' | 'text' | 'card'

/** A Loop's `showMore` as a mode. `true`, from before there were modes, is `card`. */
export function moreMode(value: unknown): LoopMoreMode {
  if (value === 'text' || value === 'card') return value
  return value === true ? 'card' : 'no'
}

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

/** The presets a source supports: the built-in ones, then its own. */
export function sourcePresets(source: LoopSourceDefinition): LoopPreset[] {
  const builtIn: LoopPreset[] = source.dateField ? ['all', 'upcoming', 'past'] : ['all']
  return [...builtIn, ...Object.keys(source.presets ?? {}).filter((name) => !BUILT_IN_PRESETS.includes(name as never))]
}

/** Order names the Loop uses itself. */
const BUILT_IN_ORDERS = ['default', 'random']

/** An order the source defines itself, or `undefined`. */
export function ownOrder(source: LoopSourceDefinition, name: unknown): LoopOrderDefinition | undefined {
  if (typeof name !== 'string' || BUILT_IN_ORDERS.includes(name)) return undefined
  return source.orders && Object.hasOwn(source.orders, name) ? source.orders[name] : undefined
}

/** The field names an order sorts by. */
export function orderFields(order: LoopOrderDefinition): string[] {
  const parts = Array.isArray(order.sort) ? order.sort : [order.sort]
  return parts.map((part) => String(part).replace(/^-/, '').split('.')[0])
}

/** A preset the source defines itself, or `undefined`. */
export function ownPreset(source: LoopSourceDefinition, name: unknown): LoopPresetDefinition | undefined {
  if (typeof name !== 'string' || BUILT_IN_PRESETS.includes(name as never)) return undefined
  // Only own keys: a preset named "constructor" must not reach Object.prototype.
  return source.presets && Object.hasOwn(source.presets, name) ? source.presets[name] : undefined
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
    for (const [name, preset] of Object.entries(source.presets ?? {})) {
      if (BUILT_IN_PRESETS.includes(name as never)) problems.push(`source "${slug}": preset "${name}" clashes with the built-in preset`)
      else if (!TOKEN.test(name)) problems.push(`source "${slug}": preset "${name}" may only hold letters, digits, _ and -`)
      if (!preset || (typeof preset.where !== 'function' && (typeof preset.where !== 'object' || preset.where === null))) {
        problems.push(`source "${slug}": preset "${name}" has no where`)
      }
    }
    for (const [name, order] of Object.entries(source.orders ?? {})) {
      if (BUILT_IN_ORDERS.includes(name)) problems.push(`source "${slug}": order "${name}" clashes with the built-in order`)
      else if (!TOKEN.test(name)) problems.push(`source "${slug}": order "${name}" may only hold letters, digits, _ and -`)
      const parts = order && (Array.isArray(order.sort) ? order.sort : [order.sort])
      if (!parts || !parts.length || parts.some((part) => typeof part !== 'string' || !part.replace(/^-/, ''))) {
        problems.push(`source "${slug}": order "${name}" has no sort`)
      }
    }
  }
  return problems
}
