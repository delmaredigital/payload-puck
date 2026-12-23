/**
 * Reading a list's records from Payload. Server only.
 *
 * Every query runs with `overrideAccess: false` and an explicit user: `null`
 * for a visitor, the signed-in user for an editor or a preview. So the
 * collection's read rule decides which records come back, and each field's
 * read rule decides which values do. On top of that only the fields the site
 * developer opted in are turned into values; the rest of a record never leaves
 * this file.
 */

import { Forbidden, QueryError, type CollectionSlug, type FlattenedField, type Payload, type Where } from 'payload'
import { SAMPLE, shuffled } from './ordering.js'
import { DEFAULT_LIMITS, MAX_QUERIES } from './limits.js'
import type { CollectionQuery, CollectionRow } from './expand.js'
import {
  clampLimit,
  orderFields,
  ownOrder,
  ownPreset,
  sourceCap,
  sourcePresets,
  sourceToken,
  type PresetName,
  type RequestUser,
  type CollectionPreset,
  type CollectionDateFormat,
  type CollectionField,
  type DateShape,
  type CollectionSource,
  type CollectionSources,
} from './sources.js'
import { htmlKey } from '../fields/richtext/extensions/collectionKeys.js'
import { fillRecordHtml } from './richText.server.js'

export interface CollectionFormatOptions {
  /** For dates and numbers. Default `en-US`. */
  locale?: string
  /** For dates. Default: the server's. */
  timeZone?: string
}

export interface LoadRowsOptions extends CollectionFormatOptions {
  limits?: typeof DEFAULT_LIMITS
  payload: Payload
  sources: CollectionSources
  source: string
  /** Payload content locale, separate from Intl formatting. */
  contentLocale?: string
  preset?: unknown
  limit?: unknown
  /** `default`, a named order, or `asc:<field>` / `desc:<field>`. */
  order?: unknown
  /** `null` for a visitor. Pass the signed-in user only for an editor or a preview. */
  user: RequestUser | null
  /**
   * Read the latest drafts instead of the published records. Only for a
   * preview the user asked for; never for a cached or public response.
   */
  draft?: boolean
  /** What a preset's `where` function is measured against. Default: now. */
  now?: Date
}

const SUPPORTED = new Set(['text', 'textarea', 'email', 'number', 'checkbox', 'select', 'radio', 'date', 'upload', 'relationship'])

/** What one line of an array field may hold. */
const ITEMS = new Set(['text', 'textarea', 'email', 'number', 'select', 'radio', 'date'])

const arrayItem = (field: FlattenedField, own?: CollectionField | true): FlattenedField | undefined =>
  field.type === 'array' && own && own !== true ? field.flattenedFields.find(({ name }) => name === own.item) : undefined

/** The spellings a date field offers, its plain placeholder first. */
const dateShapes = (field: FlattenedField): DateShape[] => (hasTime(field) ? ['full', 'weekday', 'day', 'time'] : ['day', 'weekday'])

function dateFormatProblem(field: FlattenedField, name: string, own: CollectionField): string | undefined {
  if (!own.dateFormats) return undefined
  const date = field.type === 'array' ? arrayItem(field, own) : field
  if (date?.type !== 'date') return `field "${name}" has \`dateFormats\` but holds no date`
  const shapes = field.type === 'array' ? dateShapes(date).slice(0, 1) : dateShapes(date)
  for (const [shape, format] of Object.entries(own.dateFormats)) {
    if (!shapes.includes(shape as DateShape)) return `field "${name}": \`dateFormats\` may only hold ${shapes.join(', ')}, not "${shape}"`
    try {
      formatDate(new Date(0), shape as DateShape, {}, format)
    } catch (error) {
      return `field "${name}": \`dateFormats.${shape}\`: ${(error as Error).message}`
    }
  }
  return undefined
}

/** Why an opted-in field cannot be read, or `undefined` when it can. */
export function fieldProblem(field: FlattenedField | undefined, name: string, own?: CollectionField | true): string | undefined {
  if (!field) return `field "${name}" does not exist`
  const options = own && own !== true ? own : {}
  if (options.item !== undefined && field.type !== 'array') return `field "${name}" has an \`item\` but is a ${field.type} field, not an array`
  if (field.type === 'array') {
    if (!options.item) return `field "${name}" is an array field, which needs an \`item\`: the subfield to show`
    const item = arrayItem(field, own)
    if (!item) return `field "${name}" has no subfield "${options.item}"`
    if (!ITEMS.has(item.type)) return `field "${name}": subfield "${options.item}" is a ${item.type} field, which a list cannot show`
    return dateFormatProblem(field, name, options)
  }
  if (field.type === 'richText') {
    if (options.dateFormats) return dateFormatProblem(field, name, options)
    return own && own !== true && typeof own.html === 'function' ? undefined : `field "${name}" is a richText field, which needs an \`html\` converter`
  }
  if (!SUPPORTED.has(field.type)) return `field "${name}" is a ${field.type} field, which a list cannot show`
  const many = (field as { hasMany?: boolean }).hasMany
  const relationTo = (field as { relationTo?: unknown }).relationTo
  if ((field.type === 'upload' || field.type === 'relationship') && (many || typeof relationTo !== 'string')) {
    return `field "${name}" relates to more than one record, which a list cannot show yet`
  }
  return dateFormatProblem(field, name, options)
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

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }
const SHAPES: Record<DateShape, Intl.DateTimeFormatOptions> = {
  full: { weekday: 'long', ...DAY, ...TIME },
  weekday: { weekday: 'long', ...DAY },
  day: DAY,
  time: TIME,
}

export function formatDate(
  date: Date,
  shape: DateShape,
  { locale = 'en-US', timeZone }: CollectionFormatOptions = {},
  format: CollectionDateFormat = SHAPES[shape],
): string {
  // The zone comes last: a format must not move a calendar date to another day.
  return new Intl.DateTimeFormat(locale, { ...format, timeZone: timeZone || undefined }).format(date)
}

/** A date field whose picker sets the time as well as the day. */
function hasTime(field: FlattenedField): boolean {
  const appearance = String((field.admin as { date?: { pickerAppearance?: string } } | undefined)?.date?.pickerAppearance ?? 'dayOnly')
  return appearance === 'dayAndTime' || appearance === 'timeOnly'
}

/**
 * A related record (relationship or upload) as Payload populated it, or
 * `undefined` when the list must not show it. Payload loads related records
 * by id with the reader's access, but without the list's own "published only"
 * filter: a draft that was never published is left out here, except in a
 * draft preview. (Payload itself leaves out records in the trash.)
 */
function shownRelated(payload: Payload, slug: CollectionSlug, value: unknown, draft: boolean): Record<string, unknown> | undefined {
  // Not populated means the reader may not read the related record.
  if (!isRecord(value)) return undefined
  const versions = payload.collections[slug]?.config.versions
  if (!draft && versions && versions.drafts && value._status !== 'published') return undefined
  return value
}

/** A field's value as text, plus extra values such as an upload's alt text. */
function formatField(
  payload: Payload,
  field: FlattenedField,
  value: unknown,
  { locale = 'en-US', timeZone, draft = false }: CollectionFormatOptions & { draft?: boolean },
  own?: CollectionField | true,
): { text: string; extra?: Record<string, string> } {
  if (value === null || value === undefined || value === '') return { text: '' }

  switch (field.type) {
    case 'array': {
      const item = arrayItem(field, own)
      if (!item || !Array.isArray(value)) return { text: '' }
      const lines = value.map((entry) => isRecord(entry) ? formatField(payload, item, entry[item.name], { locale, timeZone, draft }, own).text : '')
      return { text: lines.filter((line) => line.trim()).join('\n') }
    }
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
      // Day-only values represent calendar dates, independent of the display zone.
      const zone = hasTime(field) ? timeZone : 'UTC'
      const write = (shape: DateShape) => formatDate(date, shape, { locale, timeZone: zone }, own && own !== true ? own.dateFormats?.[shape] : undefined)
      if (!hasTime(field)) return { text: write('day'), extra: { weekday: write('weekday') } }
      return { text: write('full'), extra: { weekday: write('weekday'), day: write('day'), time: write('time') } }
    }
    case 'upload': {
      const file = shownRelated(payload, field.relationTo as CollectionSlug, value, draft)
      if (!file) return { text: '', extra: { alt: '' } }
      return {
        text: typeof file.url === 'string' ? file.url : '',
        extra: { alt: typeof file.alt === 'string' ? file.alt : '' },
      }
    }
    case 'relationship': {
      const record = shownRelated(payload, field.relationTo as CollectionSlug, value, draft)
      if (!record) return { text: '' }
      const related = payload.collections[field.relationTo as CollectionSlug]?.config
      const titleField = related?.admin?.useAsTitle ?? 'id'
      const title = record[titleField]
      return { text: title === null || title === undefined ? '' : String(title) }
    }
    case 'richText':
      // Converted after the query, by the source's own `html`.
      return { text: '' }
    default:
      return { text: Array.isArray(value) ? value.join(', ') : String(value) }
  }
}

/** A preset's `where`, built for `now` when it is a function. */
function presetWhere(preset: CollectionPreset, now: Date): Where {
  return typeof preset.where === 'function' ? preset.where({ now }) : preset.where
}

/**
 * The query for a preset: "All" with the source's sort, or one of the source's
 * own presets as it says. `undefined` for a preset the source does not offer.
 */
function presetQuery(
  source: CollectionSource,
  preset: PresetName,
  now: Date,
): { where?: Where; sort?: string } | undefined {
  if (!sourcePresets(source).includes(preset)) return undefined
  const own = ownPreset(source, preset)
  if (own) return { where: presetWhere(own, now), sort: own.sort ?? source.sort }
  return { sort: source.sort }
}

/** The field names a `where` reads: including nested paths. */
function wherePaths(where: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(where)) {
    for (const item of where) wherePaths(item, into)
    return into
  }
  if (!isRecord(where)) return into
  for (const [key, value] of Object.entries(where)) {
    if (key === 'and' || key === 'or') wherePaths(value, into)
    else into.add(key)
  }
  return into
}

/**
 * Why a source's own presets or orders cannot run, checked when Payload
 * starts: one may use a field that does not exist, or one with a read rule of
 * its own, which would tell visitors something about its values. A preset's
 * `where` function is called with the current time to find its fields.
 */
export function presetAndOrderProblems(payload: Payload, slug: string, source: CollectionSource): string[] {
  const collection = payload.collections[slug as CollectionSlug]?.config
  if (!collection) return []
  const byName = new Map(collection.flattenedFields.map((field) => [field.name, field]))
  const problems: string[] = []
  const validate = (context: string, path: string, sort: boolean) => {
    const [name] = path.split('.')
    const field = byName.get(name)
    if (field?.access?.read) problems.push(`${context}: field "${name}" has a read rule of its own`)
    else if (path !== name) problems.push(`${context}: nested field "${path}" is not supported`)
    else if (name === 'id' || (collection.timestamps && (name === 'createdAt' || name === 'updatedAt'))) return
    else if (!field) problems.push(`${context}: field "${name}" does not exist`)
    else if (sort && !SORTABLE.has(field.type)) problems.push(`${context}: cannot sort by "${name}"`)
  }
  const checkSort = (context: string, sort?: string | string[]) => {
    if (sort !== undefined) for (const path of orderFields({ sort })) validate(context, path, true)
  }
  if (source.parent) {
    const { field, source: parent } = source.parent
    validate('parent', field, false)
    const relation = byName.get(field)
    // Single or hasMany: a record linked to several parents is listed under each of them.
    if (relation?.type !== 'relationship' || relation.relationTo !== parent) {
      problems.push(`parent: "${field}" must be a relationship to "${parent}"`)
    }
  }
  checkSort('source', source.sort)
  for (const [name, order] of Object.entries(source.orders ?? {})) checkSort(`order "${name}"`, order.sort)
  for (const [name, preset] of Object.entries(source.presets ?? {})) {
    checkSort(`preset "${name}"`, preset.sort)
    let where: Where
    try {
      where = presetWhere(preset, new Date())
    } catch (error) {
      problems.push(`preset "${name}": its where function threw: ${(error as Error).message}`)
      continue
    }
    for (const path of wherePaths(where)) validate(`preset "${name}"`, path, false)
  }
  return problems
}

const SORTABLE = new Set(['text', 'textarea', 'email', 'number', 'date', 'select', 'radio'])

/**
 * The fields a list may sort a source by: opted-in fields and the date field,
 * of a type with an order, and without a read rule of their own. Sorting by a
 * field a visitor may not read would give its values away through the order.
 */
export function sortableFields(payload: Payload, slug: string, source: CollectionSource): Map<string, FlattenedField> {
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

/** The Payload sort for a list's `order`, or `undefined` to keep the preset's. */
function orderSort(payload: Payload, slug: string, source: CollectionSource, order: unknown): string | string[] | undefined {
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
export interface CollectionFieldDescription {
  key: string
  label: string
  variant?: 'weekday' | 'day' | 'time' | 'alt' | 'url' | 'html'
}

/** How a sort field's directions are named in the editor. */
export type CollectionSortKind = 'text' | 'date' | 'number'

const sortKind = (field: FlattenedField): CollectionSortKind => (field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text')

/** A source as the editor needs it: its placeholders, its own orders and the fields it may be sorted by. */
export interface CollectionSourceDescription {
  token: string
  label: string
  presets: { label: string; value: string }[]
  maxRecords: number
  parentSource?: string
  placeholders: CollectionFieldDescription[]
  /** The source's own orders, by name, with their labels. */
  orders: { value: string; label: string }[]
  /** `kind` picks the words: `text` A–Z, `date` earliest first, `number` lowest first. */
  sortable: { value: string; label: string; kind: CollectionSortKind }[]
}

const fieldLabel = (source: CollectionSource, name: string, field: FlattenedField | undefined): string => {
  const own = source.fields[name]
  if (own && own !== true && own.label) return own.label
  return labelText((field as { label?: unknown } | undefined)?.label, name)
}

/** Every source with its placeholders, date spellings included, read from the Payload config. */
export function describeCollectionSources(payload: Payload, sources: CollectionSources, limits = DEFAULT_LIMITS): Record<string, CollectionSourceDescription> {
  return Object.fromEntries(
    Object.entries(sources).map(([slug, source]) => {
      const token = sourceToken(slug, source)
      const placeholders: CollectionFieldDescription[] = []
      for (const [name, field] of sourceFields(payload, slug, source)) {
        const key = `${token}.${name}`
        const label = fieldLabel(source, name, field)
        placeholders.push({ key, label })
        if (field.type === 'upload') placeholders.push({ key: `${key}.alt`, label, variant: 'alt' })
        // The whole rich text, for a Rich Text block only: text placeholders cannot name it.
        if (field.type === 'richText') placeholders.push({ key: htmlKey(key), label, variant: 'html' })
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
      const presets = sourcePresets(source).map((value) => ({
        value, label: ownPreset(source, value)?.label ?? (value === 'all' ? 'All' : value),
      }))
      return [slug, { token, label: source.label ?? slug, maxRecords: sourceCap(source, limits.perList), parentSource: source.parent?.source, presets, placeholders, orders, sortable }]
    }),
  )
}

/** The fields a list reads from a source, by name, resolved against the Payload config. */
export function sourceFields(payload: Payload, slug: string, source: CollectionSource): Map<string, FlattenedField> {
  const collection = payload.collections[slug as CollectionSlug]?.config
  if (!collection) throw new Error(`[payload-puck] collection-data: collection "${slug}" does not exist`)
  const byName = new Map(collection.flattenedFields.map((field) => [field.name, field]))
  const fields = new Map<string, FlattenedField>()
  for (const name of Object.keys(source.fields)) {
    const field = byName.get(name)
    const problem = fieldProblem(field, name, source.fields[name])
    if (problem) throw new Error(`[payload-puck] collection-data: source "${slug}": ${problem}`)
    fields.set(name, field!)
  }
  return fields
}

/**
 * The rows a list shows: at most the source's cap, filtered by a preset, as
 * the given user may read them. An unknown source gives no rows.
 */
export async function loadRows(
  options: LoadRowsOptions,
  pool?: number,
  parent?: { source: string; ids: string[] },
): Promise<CollectionRow[]> {
  const { payload, sources, user, draft = false, now = new Date() } = options
  if (draft && !user) throw new Error('Collection previews require a signed-in user.')
  const slug = typeof options.source === 'string' ? options.source : ''
  // Only own keys: a source named "constructor" must not reach Object.prototype.
  const source = Object.hasOwn(sources, slug) ? sources[slug] : undefined
  if (!source) return []

  const relation = parent && source.parent?.source === parent.source ? source.parent.field : undefined
  if (parent && (!relation || !parent.ids.length)) return []
  const { perList } = options.limits ?? DEFAULT_LIMITS
  const limit = clampLimit(options.limit, source, perList)
  const sample = options.order === SAMPLE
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
  const populate: Record<string, Record<string, true>> = {}
  // Rich text must reach its converter unpopulated (see fillRecordHtml). With
  // nothing else to populate, read everything at depth 0; otherwise read rich
  // text again, unpopulated, under the same conditions.
  const linked = [...fields.values()].some((field) => field.type === 'upload' || field.type === 'relationship')
  const richText = [...fields].filter(([, field]) => field.type === 'richText').map(([name]) => name)
  for (const [name, field] of fields) {
    // Arrays are read whole: a subfield's read rule may look at its siblings.
    if (field.type !== 'richText' || !linked) select[name] = true
    if ((field.type !== 'upload' && field.type !== 'relationship') || typeof field.relationTo !== 'string') continue
    const related = payload.collections[field.relationTo].config
    // Request status explicitly even if the site's defaultPopulate omits it.
    const projection = populate[field.relationTo] ??= {}
    if (related.versions && related.versions.drafts) projection._status = true
    if (field.type === 'upload') {
      projection.filename = true
      projection.url = true
      projection.alt = true
    } else {
      projection[related.admin.useAsTitle || 'id'] = true
    }
  }
  if (source.link) select[source.link.field] = true
  if (parent && relation) {
    conditions.push({ [relation]: { in: parent.ids } })
    select[relation] = true
    const projection = populate[parent.source] ??= {}
    projection.id = true
  }

  const capacity = Math.min(pool ?? perList, perList)
  const cap = sourceCap(source, perList)
  // Each parent can display up to the source cap. Reserve unused capacity for
  // one extra batch in case the first parents dominate the sorted result.
  const first = parent
    ? Math.min(capacity, Math.max(cap, (sample ? cap : limit) * parent.ids.length))
    : sample ? Math.min(capacity, cap) : limit
  const find = (take: number, filters = conditions) => payload.find({
    collection: slug as CollectionSlug,
    overrideAccess: false,
    user,
    draft,
    locale: options.contentLocale as never,
    populate: populate as never,
    where: filters.length ? { and: filters } : undefined,
    ...(sort ? { sort } : {}),
    select: select as never,
    limit: take,
    depth: linked ? 1 : 0,
  })

  type Doc = Awaited<ReturnType<typeof find>>['docs'][number]
  const group: { doc: Doc; parentId?: string }[] = []
  const counts = new Map<string, number>()
  const collect = (docs: Doc[]) => {
    for (const doc of sample ? shuffled(docs) : docs) {
      if (!relation || !parent) {
        if (group.length === limit) break
        group.push({ doc })
        continue
      }
      // A hasMany relationship holds several parents: the record belongs under each of them.
      const value = (doc as Record<string, unknown>)[relation]
      const linked = new Set((Array.isArray(value) ? value : [value])
        .map((item) => (isRecord(item) ? item.id : item))
        .filter((id) => id != null)
        .map(String))
      for (const parentId of linked) {
        // One record can fill several parents' lists: the rows, not the records read, stay within capacity.
        if (group.length >= capacity) return
        if (!parent.ids.includes(parentId)) continue
        const count = counts.get(parentId) ?? 0
        if (count >= limit) continue
        counts.set(parentId, count + 1)
        group.push({ doc, parentId })
      }
    }
  }
  try {
    const result = await find(first)
    collect(result.docs)
    if (parent && relation && result.hasNextPage && first < capacity && group.length < capacity) {
      const missing = parent.ids.filter((id) => (counts.get(id) ?? 0) < limit)
      if (missing.length) {
        const rest = await find(Math.min(capacity - first, cap * missing.length), [
          ...conditions,
          { [relation]: { in: missing } },
          { id: { not_in: result.docs.map((doc) => (doc as { id: string | number }).id) } },
        ])
        collect(rest.docs)
      }
    }
  } catch (error) {
    if (error instanceof Forbidden) return []
    throw error
  }
  const rows = group.map(({ doc, parentId }) => {
    const record = doc as Record<string, unknown>
    const values: Record<string, string> = {}
    for (const [name, field] of fields) {
      const { text, extra } = formatField(payload, field, record[name], options, source.fields[name])
      values[`${token}.${name}`] = text
      for (const [key, value] of Object.entries(extra ?? {})) values[`${token}.${name}.${key}`] = value
    }
    if (source.link) {
      const target = record[source.link.field]
      values[`${token}.url`] = target === null || target === undefined || target === '' ? '' : `${source.link.prefix ?? ''}${String(target)}`
    }
    return { id: String(record.id), values, ...(parentId !== undefined ? { parentId } : {}) }
  })
  const readRichText = async (): Promise<Record<string, unknown>[]> => {
    if (!richText.length || !rows.length) return []
    if (!linked) return group.map(({ doc }) => doc as Record<string, unknown>)
    const again = await payload.find({
      collection: slug as CollectionSlug,
      overrideAccess: false,
      user,
      draft,
      locale: options.contentLocale as never,
      where: { and: [...conditions, { id: { in: rows.map(({ id }) => id) } }] },
      select: Object.fromEntries(richText.map((name) => [name, true])) as never,
      depth: 0,
      limit: rows.length,
      pagination: false,
    })
    return again.docs as Record<string, unknown>[]
  }
  await fillRecordHtml(rows, richText, source, token, readRichText, {
    payload, user, draft, locale: options.contentLocale,
  })
  return rows
}

export function withinBudget(queries: CollectionQuery[], limits = DEFAULT_LIMITS): boolean {
  if (queries.length > MAX_QUERIES) return false
  let remaining = limits.perPage
  return queries.every(({ parent, limit }, i) => {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > limits.perList || limit > remaining) return false
    remaining -= limit
    return parent === undefined ||
      (Number.isInteger(parent) && parent >= 0 && parent < i && queries[parent].parent === undefined)
  })
}

/** Share reads for identical selections and use the same clock throughout the page. */
export async function loadBatch(
  queries: CollectionQuery[],
  options: Omit<LoadRowsOptions, 'source'>,
  mode: 'public' | 'preview',
) {
  const limits = options.limits ?? DEFAULT_LIMITS
  if (!withinBudget(queries, limits)) throw new RangeError('Collection query budget exceeded.')
  const now = options.now ?? new Date()
  // Reserve each ordinary selection first, then split unused capacity among
  // child and random pools. Total candidates read and returned stay bounded.
  const spare = limits.perPage - queries.reduce((sum, q) => sum + q.limit, 0)
  const pools = queries.filter((q) => q.order === SAMPLE || q.parent !== undefined).length
  const extra = pools ? Math.floor(spare / pools) : 0
  const pending = new Map<string, Promise<CollectionRow[]>>()
  const results: Promise<CollectionRow[]>[] = []
  for (const { source, preset, order, limit, parent } of queries) {
    const key = JSON.stringify([source, preset, order, limit, parent])
    let rows = pending.get(key)
    if (!rows) {
      const selection = { ...options, now, source, preset, order, limit }
      rows = parent === undefined ? loadRows(selection, limit + extra)
        : results[parent].then((parents) => loadRows(selection, limit + extra, {
          source: queries[parent].source, ids: parents.map(({ id }) => id),
        }))
      // A stale query should not prevent unrelated content from rendering.
      // Surface it to the editor and log it on the public route.
      rows = rows.catch((error) => {
        if (error instanceof Forbidden) return []
        if (mode !== 'public' || !(error instanceof QueryError)) throw error
        options.payload.logger.error({ err: error, source }, 'Could not load collection list')
        return []
      })
      pending.set(key, rows)
    }
    results.push(rows)
  }
  return Promise.all(results)
}
