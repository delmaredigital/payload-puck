/** Server-only source definitions. Editors receive labels and field choices only. */
import type { Payload, PayloadRequest, Where } from 'payload'
import { DEFAULT_LIMIT, DEFAULT_MAX_RECORDS, DEFAULT_LIMITS } from './limits.js'

/**
 * The signed-in user. Payload 3 and 4 name this type differently, so it is
 * taken from the request, which both have.
 */
export type RequestUser = NonNullable<PayloadRequest['user']>

/** The one built-in preset: every record the reader may see. */
export type BuiltInPreset = 'all'

/** A built-in preset or the name of one the source defines in `presets`. */
export type PresetName = BuiltInPreset | (string & {})

export const BUILT_IN_PRESETS: readonly BuiltInPreset[] = ['all']

/**
 * A filter the site developer writes, which editors pick by its label. The
 * editor cannot change it: Lists offer no query of the editor's own.
 */
export interface CollectionPreset {
  /** Shown in the editor's select. Defaults to the preset's name. */
  label?: string
  /**
   * A Payload `where`, or a function that builds one from the time the page
   * is rendered (for "this week" and the like). It is combined with "published
   * only" and runs with the reader's access like every list query. It may use
   * any field of the collection without a read rule of its own, opted in or
   * not: what it filters by is never shown unless it is opted in.
   */
  where: Where | ((context: { now: Date }) => Where)
  /** Sort, as Payload takes it (`-startsAt`). Defaults to the source's `sort`. */
  sort?: string
}

/**
 * How a date is written: `full` with weekday and time, `weekday` without the
 * time, `day` with neither, `time` alone.
 */
export type DateShape = 'full' | 'weekday' | 'day' | 'time'

/** `Intl.DateTimeFormat` options. The plugin's `timeZone` decides the zone. */
export type CollectionDateFormat = Omit<Intl.DateTimeFormatOptions, 'timeZone'>

export interface CollectionField {
  /** Shown in the editor's placeholder list. Defaults to the field name. */
  label?: string
  /**
   * `false` keeps the field out of the editor's Order list; it can still be
   * placed in a block. Fields of a type with an order (text, number, date,
   * select, ...) are offered by default.
   */
  sortable?: boolean
  /**
   * Required for a `richText` field: turns its stored value into HTML, such
   * as Lexical's `convertLexicalToHTML({ data: value })`. Called on the server
   * only for a value the reader may read, with the reader's `user`. The value
   * is unpopulated (depth 0): linked records are ids. A converter that shows
   * one loads it itself with `overrideAccess: false`, `user` and `draft`, and
   * outside a draft preview shows only a published one. The result is
   * sanitized. Editors can place it whole in a Rich Text block, or as plain
   * text anywhere.
   */
  html?: (context: CollectionHtmlContext) => string | Promise<string>
  /**
   * Required for an `array` field: the name of the one subfield to show, such
   * as `'text'`. It sits directly in the array and is a text, textarea, email,
   * number, select, radio or date field. The items become one text, one per
   * line. Items that are empty or that the reader may not read are left out.
   */
  item?: string
  /**
   * For a date field: `Intl.DateTimeFormat` options by spelling, each in place
   * of that spelling's defaults. `{ day: { day: '2-digit', month: 'long' } }`
   * writes "06. Februar" in German. `{show.startsAt}` is `full` for a date with
   * a time and `day` for one without; a date without a time also has
   * `weekday`, one with a time also `weekday`, `day` and `time`. An array of
   * dates has the first only.
   */
  dateFormats?: Partial<Record<DateShape, CollectionDateFormat>>
}

export interface CollectionHtmlContext {
  value: unknown
  payload: Payload
  /** `null` for a visitor. */
  user: RequestUser | null
  /** The Payload content locale, when the list asks for one. */
  locale?: string
  draft: boolean
}

/**
 * An order the site developer writes, which editors pick by its label, such
 * as "Venue, then latest first". It may sort by several fields.
 */
export interface CollectionOrder {
  /** Shown in the editor's Order list. Defaults to the order's name. */
  label?: string
  /**
   * As Payload takes it: `'-startsAt'`, or `['venue', '-startsAt']` for one
   * field after another. Any field of the collection without a read rule of
   * its own, opted in or not.
   */
  sort: string | string[]
}

export interface CollectionSource {
  /** Shown in the editor's source select. Defaults to the collection slug. */
  label?: string
  /**
   * The word in front of the dot in placeholders: `{show.title}`. Letters,
   * digits, `_` and `-`. Defaults to the collection slug.
   */
  token?: string
  /**
   * The fields a list may read, by name. Top-level fields only (fields inside
   * rows, collapsibles and unnamed tabs count as top-level). Supported types:
   * text, textarea, email, number, checkbox, select, radio, date, upload
   * (gives the file's URL, and `.alt` its alt text) and a single
   * relationship (gives the related record's `useAsTitle` value), and
   * richText with an `html` converter, and array with an `item` subfield.
   *
   * A date gives `{show.startsAt}` (with weekday and time when its picker sets
   * a time, otherwise the day), `.weekday` (with weekday, no time), and for a
   * date with a time `.day` (neither) and `.time` (the time alone).
   */
  fields: Record<string, CollectionField | true>
  /**
   * Adds `{token.url}`: `prefix` followed by the value of `field`, such as
   * `{ field: 'slug', prefix: '/shows/' }`. `field` need not be listed in
   * `fields`.
   */
  link?: { field: string; prefix?: string }
  /**
   * Allow lists inside this parent source. The field must be a relationship on this collection to
   * the parent, single or hasMany. With hasMany, a record linked to several parents appears under each.
   */
  parent?: { source: string; field: string }
  /** Sort for the `all` preset, as Payload takes it (`-createdAt`). Defaults to the collection's. */
  sort?: string
  /**
   * Presets of the site's own, by name, offered after "All", the only built-in
   * one. "Upcoming" and "Past" are presets like any other:
   * `{ upcoming: { label: 'Upcoming', where: ({ now }) => ({ startsAt: { greater_than_equal: now.toISOString() } }), sort: 'startsAt' } }`.
   * Names may hold letters, digits, `_` and `-`, and may not be `all`.
   */
  presets?: Record<string, CollectionPreset>
  /**
   * Orders of the site's own, by name, offered in the editor's Order list after
   * Automatic. For example, `{ venueThenDate: { label: 'Venue, then date', sort: ['venue', 'startsAt'] } }`.
   * Names may hold letters, digits, `_` and `-`, and may not be `default`.
   */
  orders?: Record<string, CollectionOrder>
  /** The most records one list may show. Default 24, subject to the plugin's perList limit. */
  maxRecords?: number
}

/** Collection slug → what a list may read from it. */
export type CollectionSources = Record<string, CollectionSource>

/** Identity, for type checking a shared definition. */
export function defineCollectionSources<T extends CollectionSources>(sources: T): T {
  return sources
}

const TOKEN = /^[A-Za-z_][\w-]*$/

export function sourceToken(slug: string, source: CollectionSource): string {
  return source.token ?? slug
}

/** The most records a list on this source may show. */
export function sourceCap(source: CollectionSource, perList = DEFAULT_LIMITS.perList): number {
  const wanted = Math.floor(Number(source.maxRecords ?? DEFAULT_MAX_RECORDS))
  return Math.max(1, Math.min(Number.isFinite(wanted) ? wanted : DEFAULT_MAX_RECORDS, perList))
}

/** A list's `limit` as the server applies it. */
export function clampLimit(limit: unknown, source: CollectionSource, perList?: number): number {
  const wanted = Math.floor(Number(limit))
  const value = Number.isFinite(wanted) && wanted > 0 ? wanted : DEFAULT_LIMIT
  return Math.min(value, sourceCap(source, perList))
}

/** The presets a source supports: "All", then its own. */
export function sourcePresets(source: CollectionSource): PresetName[] {
  return [...BUILT_IN_PRESETS, ...Object.keys(source.presets ?? {}).filter((name) => !BUILT_IN_PRESETS.includes(name as never))]
}

/** Order names the list uses itself. */
const BUILT_IN_ORDERS = ['default']

/** An order the source defines itself, or `undefined`. */
export function ownOrder(source: CollectionSource, name: unknown): CollectionOrder | undefined {
  if (typeof name !== 'string' || BUILT_IN_ORDERS.includes(name)) return undefined
  return source.orders && Object.hasOwn(source.orders, name) ? source.orders[name] : undefined
}

/** The field names an order sorts by. */
export function orderFields(order: CollectionOrder): string[] {
  const parts = Array.isArray(order.sort) ? order.sort : [order.sort]
  return parts.map((part) => String(part).replace(/^-/, ''))
}

/** A preset the source defines itself, or `undefined`. */
export function ownPreset(source: CollectionSource, name: unknown): CollectionPreset | undefined {
  if (typeof name !== 'string' || BUILT_IN_PRESETS.includes(name as never)) return undefined
  // Only own keys: a preset named "constructor" must not reach Object.prototype.
  return source.presets && Object.hasOwn(source.presets, name) ? source.presets[name] : undefined
}

/**
 * Problems with a definition that do not need the Payload config. The plugin
 * adds the ones that do (unknown collection or field, unsupported type).
 */
export function definitionProblems(sources: CollectionSources): string[] {
  const problems: string[] = []
  const tokens = new Map<string, string>()
  for (const [slug, source] of Object.entries(sources)) {
    const token = sourceToken(slug, source)
    if (!TOKEN.test(token)) problems.push(`source "${slug}": token "${token}" may only hold letters, digits, _ and -`)
    const other = tokens.get(token)
    if (other) problems.push(`sources "${other}" and "${slug}" both use the token "${token}"`)
    tokens.set(token, slug)
    if (!source.fields || !Object.keys(source.fields).length) problems.push(`source "${slug}" lists no fields`)
    if (source.parent && (!source.parent.field || !Object.hasOwn(sources, source.parent.source))) {
      problems.push(`source "${slug}": parent requires an opted-in source and a relationship field`)
    }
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
