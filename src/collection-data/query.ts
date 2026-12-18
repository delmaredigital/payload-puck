/**
 * Reading a Loop's records from Payload. Server only.
 *
 * Every query runs with `overrideAccess: false` and an explicit user: `null`
 * for a visitor, the signed-in user for an editor or a preview. So the
 * collection's read rule decides which records come back, and each field's
 * read rule decides which values do. On top of that only the fields the site
 * developer opted in are turned into values; the rest of a record never leaves
 * this file.
 */

import { Forbidden, QueryError, type CollectionSlug, type FlattenedField, type Payload, type TypedUser, type Where } from 'payload'
import type { LoopRow } from './expand.js'
import {
  clampLimit,
  orderFields,
  ownOrder,
  ownPreset,
  sourcePresets,
  sourceToken,
  type LoopPreset,
  type LoopPresetDefinition,
  type LoopSourceDefinition,
  type LoopSources,
} from './sources.js'

export interface LoopFormatOptions {
  /** For dates and numbers. Default `en-US`. */
  locale?: string
  /** For dates. Default: the server's. */
  timeZone?: string
}

export interface LoadRowsOptions extends LoopFormatOptions {
  payload: Payload
  sources: LoopSources
  source: string
  preset?: unknown
  limit?: unknown
  /** `default`, `random` (shuffled in the browser), or `asc:<field>` / `desc:<field>`. */
  order?: unknown
  /** `null` for a visitor. Pass the signed-in user only for an editor or a preview. */
  user: TypedUser | null
  /**
   * Read the latest drafts instead of the published records. Only for a
   * preview the user asked for; never for a cached or public response.
   */
  draft?: boolean
  /** What a preset's `where` function is measured against. Default: now. */
  now?: Date
}

const SUPPORTED = new Set(['text', 'textarea', 'email', 'number', 'checkbox', 'select', 'radio', 'date', 'upload', 'relationship'])

/** Why an opted-in field cannot be read, or `undefined` when it can. */
export function fieldProblem(field: FlattenedField | undefined, name: string): string | undefined {
  if (!field) return `field "${name}" does not exist`
  if (!SUPPORTED.has(field.type)) return `field "${name}" is a ${field.type} field, which a Loop cannot show`
  const many = (field as { hasMany?: boolean }).hasMany
  const relationTo = (field as { relationTo?: unknown }).relationTo
  if ((field.type === 'upload' || field.type === 'relationship') && (many || typeof relationTo !== 'string')) {
    return `field "${name}" relates to more than one record, which a Loop cannot show yet`
  }
  return undefined
}

const labelText = (label: unknown, fallback: string): string => {
  if (typeof label === 'string') return label
  if (label && typeof label === 'object') {
    const table = label as Record<string, unknown>
    const text = table.en ?? Object.values(table)[0]
    if (typeof text === 'string') return text
  }
  return fallback
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * How a date is written: `full` with weekday and time, `weekday` without the
 * time, `day` with neither, `time` alone.
 */
export type DateShape = 'full' | 'weekday' | 'day' | 'time'

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }
const SHAPES: Record<DateShape, Intl.DateTimeFormatOptions> = {
  full: { weekday: 'long', ...DAY, ...TIME },
  weekday: { weekday: 'long', ...DAY },
  day: DAY,
  time: TIME,
}

export function formatDate(date: Date, shape: DateShape, { locale = 'en-US', timeZone }: LoopFormatOptions = {}): string {
  return new Intl.DateTimeFormat(locale, { ...SHAPES[shape], ...(timeZone ? { timeZone } : {}) }).format(date)
}

/** A date field whose picker sets the time as well as the day. */
function hasTime(field: FlattenedField): boolean {
  const appearance = String((field.admin as { date?: { pickerAppearance?: string } } | undefined)?.date?.pickerAppearance ?? 'dayOnly')
  return appearance === 'dayAndTime' || appearance === 'timeOnly'
}

/**
 * A related record (relationship or upload) as Payload populated it, or
 * `undefined` when the Loop must not show it. Payload loads related records
 * by id with the reader's access, but without the Loop's own "published only"
 * filter: a draft that was never published is left out here, except in a
 * draft preview. (Payload itself leaves out records in the trash.)
 */
function shownRelated(value: unknown, draft: boolean): Record<string, unknown> | undefined {
  // Not populated means the reader may not read the related record.
  if (!isRecord(value)) return undefined
  if (!draft && value._status === 'draft') return undefined
  return value
}

/** A field's value as text, plus extra values such as an upload's alt text. */
function formatField(
  payload: Payload,
  field: FlattenedField,
  value: unknown,
  { locale = 'en-US', timeZone, draft = false }: LoopFormatOptions & { draft?: boolean },
): { text: string; extra?: Record<string, string> } {
  if (value === null || value === undefined || value === '') return { text: '' }

  switch (field.type) {
    case 'number':
      return { text: Array.isArray(value) ? value.join(', ') : new Intl.NumberFormat(locale).format(Number(value)) }
    case 'checkbox':
      return { text: value ? 'true' : '' }
    case 'select':
    case 'radio': {
      const options = (field.options ?? []).map((option) =>
        typeof option === 'string' ? { value: option, label: option } : { value: option.value, label: labelText(option.label, option.value) },
      )
      const label = (item: unknown) => options.find((option) => option.value === item)?.label ?? String(item)
      return { text: Array.isArray(value) ? value.map(label).join(', ') : label(value) }
    }
    case 'date': {
      const date = new Date(String(value))
      if (Number.isNaN(date.getTime())) return { text: '' }
      const write = (shape: DateShape) => formatDate(date, shape, { locale, timeZone })
      if (!hasTime(field)) return { text: write('day'), extra: { weekday: write('weekday') } }
      return { text: write('full'), extra: { weekday: write('weekday'), day: write('day'), time: write('time') } }
    }
    case 'upload': {
      const file = shownRelated(value, draft)
      if (!file) return { text: '', extra: { alt: '' } }
      return {
        text: typeof file.url === 'string' ? file.url : '',
        extra: { alt: typeof file.alt === 'string' ? file.alt : '' },
      }
    }
    case 'relationship': {
      const record = shownRelated(value, draft)
      if (!record) return { text: '' }
      const related = payload.collections[field.relationTo as CollectionSlug]?.config
      const titleField = related?.admin?.useAsTitle ?? 'id'
      const title = record[titleField]
      return { text: title === null || title === undefined ? '' : String(title) }
    }
    default:
      return { text: Array.isArray(value) ? value.join(', ') : String(value) }
  }
}

/** A preset's `where`, built for `now` when it is a function. */
function presetWhere(preset: LoopPresetDefinition, now: Date): Where {
  return typeof preset.where === 'function' ? preset.where({ now }) : preset.where
}

/**
 * The query for a preset: "All" with the source's sort, or one of the source's
 * own presets as it says. `undefined` for a preset the source does not offer.
 */
function presetQuery(
  source: LoopSourceDefinition,
  preset: LoopPreset,
  now: Date,
): { where?: Where; sort?: string } | undefined {
  if (!sourcePresets(source).includes(preset)) return undefined
  const own = ownPreset(source, preset)
  if (own) return { where: presetWhere(own, now), sort: own.sort ?? source.sort }
  return { sort: source.sort }
}

/** The field names a `where` reads: the first part of each path. */
function wherePaths(where: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(where)) {
    for (const item of where) wherePaths(item, into)
    return into
  }
  if (!isRecord(where)) return into
  for (const [key, value] of Object.entries(where)) {
    if (key === 'and' || key === 'or') wherePaths(value, into)
    else into.add(key.split('.')[0])
  }
  return into
}

/**
 * Why a source's own presets or orders cannot run, checked when Payload
 * starts: one may use a field that does not exist, or one with a read rule of
 * its own, which would tell visitors something about its values. A preset's
 * `where` function is called with the current time to find its fields.
 */
export function presetAndOrderProblems(payload: Payload, slug: string, source: LoopSourceDefinition): string[] {
  const collection = payload.collections[slug as CollectionSlug]?.config
  if (!collection) return []
  const byName = new Map(collection.flattenedFields.map((field) => [field.name, field]))
  const problems: string[] = []
  // A field an own order sorts by: it must exist, and have no read rule of its
  // own, or the order would give its values away.
  for (const [name, order] of Object.entries(source.orders ?? {})) {
    for (const path of orderFields(order)) {
      if (path === 'id' || path === 'createdAt' || path === 'updatedAt') continue
      const field = byName.get(path)
      if (!field) problems.push(`order "${name}": field "${path}" does not exist`)
      else if ((field as { access?: { read?: unknown } }).access?.read) {
        problems.push(`order "${name}": field "${path}" has a read rule of its own, so an order may not sort by it`)
      }
    }
  }
  for (const [name, preset] of Object.entries(source.presets ?? {})) {
    let where: Where
    try {
      where = presetWhere(preset, new Date())
    } catch (error) {
      problems.push(`preset "${name}": its where function threw: ${(error as Error).message}`)
      continue
    }
    for (const path of wherePaths(where)) {
      if (path === 'id' || path === 'createdAt' || path === 'updatedAt') continue
      const field = byName.get(path)
      if (!field) problems.push(`preset "${name}": field "${path}" does not exist`)
      else if ((field as { access?: { read?: unknown } }).access?.read) {
        problems.push(`preset "${name}": field "${path}" has a read rule of its own, so a preset may not filter by it`)
      }
    }
  }
  return problems
}

const SORTABLE = new Set(['text', 'textarea', 'email', 'number', 'date', 'select', 'radio'])

/**
 * The fields a Loop may sort a source by: opted-in fields and the date field,
 * of a type with an order, and without a read rule of their own. Sorting by a
 * field a visitor may not read would give its values away through the order.
 */
export function sortableFields(payload: Payload, slug: string, source: LoopSourceDefinition): Map<string, FlattenedField> {
  const collection = payload.collections[slug as CollectionSlug]?.config
  const byName = new Map((collection?.flattenedFields ?? []).map((field) => [field.name, field]))
  const result = new Map<string, FlattenedField>()
  for (const name of Object.keys(source.fields)) {
    const own = Object.hasOwn(source.fields, name) ? source.fields[name] : undefined
    // The developer turned the field's order off.
    if (own && own !== true && own.sortable === false) continue
    const field = byName.get(name)
    if (field && SORTABLE.has(field.type) && !(field as { access?: { read?: unknown } }).access?.read) result.set(name, field)
  }
  return result
}

/** The Payload sort for a Loop's `order`, or `undefined` to keep the preset's. */
function orderSort(payload: Payload, slug: string, source: LoopSourceDefinition, order: unknown): string | string[] | undefined {
  if (typeof order !== 'string') return undefined
  // One of the source's own orders, checked when Payload started.
  const own = ownOrder(source, order)
  if (own) return own.sort
  const [direction, name] = order.split(':')
  if ((direction !== 'asc' && direction !== 'desc') || !name) return undefined
  if (!sortableFields(payload, slug, source).has(name)) return undefined
  return direction === 'desc' ? `-${name}` : name
}

/** A placeholder as the editor lists it. `variant` names a date spelling or an upload's alt text. */
export interface LoopFieldDescription {
  key: string
  label: string
  variant?: 'weekday' | 'day' | 'time' | 'alt' | 'url'
}

/** How a sort field's directions are named in the editor. */
export type LoopSortKind = 'text' | 'date' | 'number'

const sortKind = (field: FlattenedField): LoopSortKind => (field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text')

/** A source as the editor needs it: its placeholders, its own orders and the fields it may be sorted by. */
export interface LoopSourceDescription {
  placeholders: LoopFieldDescription[]
  /** The source's own orders, by name, with their labels. */
  orders: { value: string; label: string }[]
  /** `kind` picks the words: `text` A–Z, `date` earliest first, `number` lowest first. */
  sortable: { value: string; label: string; kind: LoopSortKind }[]
}

const fieldLabel = (source: LoopSourceDefinition, name: string, field: FlattenedField | undefined): string => {
  const own = source.fields[name]
  if (own && own !== true && own.label) return own.label
  return labelText((field as { label?: unknown } | undefined)?.label, name)
}

/** Every source with its placeholders, date spellings included, read from the Payload config. */
export function describeLoopSources(payload: Payload, sources: LoopSources): Record<string, LoopSourceDescription> {
  return Object.fromEntries(
    Object.entries(sources).map(([slug, source]) => {
      const token = sourceToken(slug, source)
      const placeholders: LoopFieldDescription[] = []
      for (const [name, field] of sourceFields(payload, slug, source)) {
        const key = `${token}.${name}`
        const label = fieldLabel(source, name, field)
        placeholders.push({ key, label })
        if (field.type === 'upload') placeholders.push({ key: `${key}.alt`, label, variant: 'alt' })
        if (field.type === 'date') {
          placeholders.push({ key: `${key}.weekday`, label, variant: 'weekday' })
          if (hasTime(field)) {
            placeholders.push({ key: `${key}.day`, label, variant: 'day' }, { key: `${key}.time`, label, variant: 'time' })
          }
        }
      }
      if (source.link) placeholders.push({ key: `${token}.url`, label: 'URL', variant: 'url' })
      const sortable = [...sortableFields(payload, slug, source)].map(([name, field]) => ({ value: name, label: fieldLabel(source, name, field), kind: sortKind(field) }))
      const orders = Object.entries(source.orders ?? {}).map(([name, order]) => ({ value: name, label: order.label ?? name }))
      return [slug, { placeholders, orders, sortable }]
    }),
  )
}

/** The fields a Loop reads from a source, by name, resolved against the Payload config. */
export function sourceFields(payload: Payload, slug: string, source: LoopSourceDefinition): Map<string, FlattenedField> {
  const collection = payload.collections[slug as CollectionSlug]?.config
  if (!collection) throw new Error(`[payload-puck] loops: collection "${slug}" does not exist`)
  const byName = new Map(collection.flattenedFields.map((field) => [field.name, field]))
  const fields = new Map<string, FlattenedField>()
  for (const name of Object.keys(source.fields)) {
    const field = byName.get(name)
    const problem = fieldProblem(field, name)
    if (problem) throw new Error(`[payload-puck] loops: source "${slug}": ${problem}`)
    fields.set(name, field!)
  }
  return fields
}

/**
 * The rows a Loop shows: at most the source's cap, filtered by a preset, as
 * the given user may read them. An unknown source gives no rows.
 */
export async function loadRows(options: LoadRowsOptions): Promise<LoopRow[]> {
  const { payload, sources, user, draft = false, now = new Date() } = options
  const slug = typeof options.source === 'string' ? options.source : ''
  // Only own keys: a source named "constructor" must not reach Object.prototype.
  const source = Object.hasOwn(sources, slug) ? sources[slug] : undefined
  if (!source) return []

  const fields = sourceFields(payload, slug, source)
  const token = sourceToken(slug, source)
  // No preset means all. One the source does not offer (a preset that was
  // removed from the code) shows nothing: what it was meant to hide must not
  // appear because it is gone.
  const preset = options.preset === undefined || options.preset === null || options.preset === '' ? 'all' : String(options.preset)
  const query = presetQuery(source, preset, now)
  if (!query) return []
  const { where, sort: presetSort } = query
  const sort = orderSort(payload, slug, source, options.order) ?? presetSort

  const collection = payload.collections[slug as CollectionSlug].config
  const hasDrafts = Boolean(collection.versions && typeof collection.versions === 'object' && collection.versions.drafts)
  // A draft that was never published sits in the collection like any record.
  // A visitor's query must ask for published records, whatever the read rule says.
  const published: Where[] = hasDrafts && !draft ? [{ _status: { equals: 'published' } }] : []
  const conditions = [...published, ...(where ? [where] : [])]

  const select: Record<string, true> = {}
  for (const name of fields.keys()) select[name] = true
  if (source.link) select[source.link.field] = true

  const find = () => payload.find({
    collection: slug as CollectionSlug,
    overrideAccess: false,
    user,
    draft,
    where: conditions.length ? { and: conditions } : undefined,
    ...(sort ? { sort } : {}),
    select: select as never,
    limit: clampLimit(options.limit, source),
    depth: 1,
  })

  let result: Awaited<ReturnType<typeof find>>
  try {
    result = await find()
  } catch (error) {
    // The collection's read rule turned this reader away, or a preset's where
    // reaches a field the reader may not read (through a relationship): show nothing.
    if (error instanceof Forbidden || error instanceof QueryError) return []
    throw error
  }

  return result.docs.map((doc) => {
    const record = doc as Record<string, unknown>
    const values: Record<string, string> = {}
    for (const [name, field] of fields) {
      const { text, extra } = formatField(payload, field, record[name], options)
      values[`${token}.${name}`] = text
      for (const [key, value] of Object.entries(extra ?? {})) values[`${token}.${name}.${key}`] = value
    }
    if (source.link) {
      const target = record[source.link.field]
      values[`${token}.url`] = target === null || target === undefined || target === '' ? '' : `${source.link.prefix ?? ''}${String(target)}`
    }
    return { id: String(record.id), values }
  })
}
