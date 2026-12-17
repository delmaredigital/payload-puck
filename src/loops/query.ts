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

import { Forbidden, type CollectionSlug, type FlattenedField, type Payload, type TypedUser, type Where } from 'payload'
import type { LoopRow } from './expand.js'
import {
  clampLimit,
  sourcePresets,
  sourceToken,
  type LoopPreset,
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
  /** `null` for a visitor. Pass the signed-in user only for an editor or a preview. */
  user: TypedUser | null
  /**
   * Read the latest drafts instead of the published records. Only for a
   * preview the user asked for; never for a cached or public response.
   */
  draft?: boolean
  /** What `upcoming` and `past` are measured against. Default: now. */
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

/** A field's value as text, plus extra values such as an upload's alt text. */
function formatField(
  payload: Payload,
  field: FlattenedField,
  value: unknown,
  { locale = 'en-US', timeZone }: LoopFormatOptions,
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
      const appearance = String((field.admin as { date?: { pickerAppearance?: string } } | undefined)?.date?.pickerAppearance ?? 'dayOnly')
      const withTime = /time/i.test(appearance) && appearance !== 'dayOnly'
      const format = new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        ...(withTime ? { timeStyle: 'short' } : {}),
        ...(timeZone ? { timeZone } : {}),
      })
      return { text: format.format(date) }
    }
    case 'upload': {
      // Not populated means the reader may not read the file's record.
      if (!isRecord(value)) return { text: '' }
      return {
        text: typeof value.url === 'string' ? value.url : '',
        extra: { alt: typeof value.alt === 'string' ? value.alt : '' },
      }
    }
    case 'relationship': {
      if (!isRecord(value)) return { text: '' }
      const related = payload.collections[field.relationTo as CollectionSlug]?.config
      const titleField = related?.admin?.useAsTitle ?? 'id'
      const title = value[titleField]
      return { text: title === null || title === undefined ? '' : String(title) }
    }
    default:
      return { text: Array.isArray(value) ? value.join(', ') : String(value) }
  }
}

/** The query for a preset. `upcoming` reads soonest first, `past` newest first. */
function presetQuery(
  source: LoopSourceDefinition,
  preset: LoopPreset,
  now: Date,
): { where?: Where; sort?: string } {
  const dateField = source.dateField
  if (!dateField || preset === 'all') return { sort: source.sort }
  if (preset === 'upcoming') return { where: { [dateField]: { greater_than_equal: now.toISOString() } }, sort: dateField }
  return { where: { [dateField]: { less_than: now.toISOString() } }, sort: `-${dateField}` }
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
  const preset = sourcePresets(source).includes(options.preset as LoopPreset) ? (options.preset as LoopPreset) : 'all'
  const { where, sort } = presetQuery(source, preset, now)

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
    // The collection's read rule turned this reader away: show nothing.
    if (error instanceof Forbidden) return []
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
