/** Shared by the route and unsaved Preview. Never import Payload or editor code here. */
import type { Config, Data } from '@puckeditor/core'
import { inlineFormat } from './inline.js'
import { listBlock } from './CollectionList.js'
import { warnOnce } from '../config/merge.js'
import { isSafeUrl } from '../sanitize/values.js'
import { isBlockHidden } from '../visibility/core.js'
import { DEFAULT_LIMIT, DEFAULT_LIMITS, MAX_QUERIES } from './limits.js'
import { cardBindings, imageBindings, type CollectionBindings } from '../config/bindings.js'
import { COLLECTION_FIELD_KEY } from '../fields/richtext/extensions/collectionKeys.js'
import { fillBudget, fillRichText, hasRecordNodes } from './richText.js'

export interface CollectionRow {
  id: string
  parentId?: string
  values: Record<string, string>
}

export interface CollectionQuery {
  source: string
  preset: string
  order: string
  limit: number
  /** Index of the root query. Parent IDs come only from its authorized results. */
  parent?: number
}

type Props = Record<string, unknown>
const record = (v: unknown): v is Props => !!v && typeof v === 'object' && !Array.isArray(v)
const nonempty = (v: unknown, fallback: string) => typeof v === 'string' && v ? v : fallback

export function listQuery(props: Props, limits = DEFAULT_LIMITS): CollectionQuery {
  const limit = typeof props.limit === 'number' ? Math.floor(props.limit) : 0
  return {
    source: nonempty(props.source, ''),
    preset: nonempty(props.preset, 'all'),
    order: nonempty(props.order, 'default'),
    limit: Math.min(limit > 0 ? limit : DEFAULT_LIMIT, limits.perList),
  }
}

const placeholder = /\{\s*([A-Za-z_][\w-]*\.[\w.-]+)\s*\}/g

/** Component metadata is trusted. Page data cannot opt props into substitution. */
export function bindProps(props: Props, bindings: CollectionBindings, row: CollectionRow, budget = fillBudget()): Props {
  const result = { ...props }
  for (const [path, kind] of Object.entries(bindings)) {
    const keys = path.split('.')
    const key = keys.pop()!
    let target: Props | undefined = result
    for (const part of keys) {
      const child: unknown = target[part]
      if (!Object.hasOwn(target, part) || !record(child)) {
        target = undefined
        break
      }
      const copy = { ...child }
      target[part] = copy
      target = copy
    }
    if (!target || !Object.hasOwn(target, key)) continue
    const value = target[key]
    if (kind === 'media') {
      if (!record(value) || typeof value.collectionField !== 'string') continue
      const field = value.collectionField
      // Only a field key: a crafted selector must not read a field's HTML.
      if (!COLLECTION_FIELD_KEY.test(field)) {
        target[key] = { collectionField: '' }
        continue
      }
      const url = Object.hasOwn(row.values, field) ? row.values[field] : undefined
      target[key] = url && isSafeUrl(url, 'image')
        ? { url, alt: row.values[field + '.alt'] ?? '' }
        : { collectionField: field }
    } else if (kind === 'richText') {
      if (typeof value === 'string' && hasRecordNodes(value)) target[key] = fillRichText(value, row.values, budget)
    } else if (typeof value === 'string' && value.includes('{')) {
      const filled = value.replace(placeholder, (_, name: string) => budget.spend(row.values[name] ?? ''))
      target[key] = kind === 'text' || isSafeUrl(filled, kind === 'imageUrl' ? 'image' : 'link') ? filled : ''
    }
  }
  // Only built-in list images opt in. Leave standalone images (including
  // above-the-fold heroes) and host components' own loading policies alone.
  if ((bindings === imageBindings || bindings === cardBindings) && record(result.image) && result.image.url) {
    result.imageLoading = 'lazy'
  }
  return result
}

// Inline lists have a text template of their own. Never walk the inactive
// block template, which is retained in the editor when switching layouts.
export function inlineItem(props: Props, row: CollectionRow) {
  const { text, link } = bindProps({ text: props.itemText, link: props.itemLink }, { text: 'text', link: 'url' }, row)
  if (typeof text !== 'string' || !text.trim()) return
  return { text, link: isSafeUrl(link) ? link : '' }
}

type List = { type: string; props: Props }
type Visit = (list: List) => List
const warnLimit = () => warnOnce('[payload-puck] Collection List reached the page limit. Reduce the list count, limits or template size.')

/** Skip hidden subtrees and stop at a list. Saved rows are never inputs. */
function walk(value: unknown, onList: Visit, config: Config, row?: CollectionRow, budget = fillBudget()): unknown {
  if (Array.isArray(value)) return value.map((item) => walk(item, onList, config, row, budget))
  if (!record(value)) return value
  if (typeof value.type === 'string' && record(value.props)) {
    if (isBlockHidden(value)) return value
    if (value.type === 'CollectionList') {
      return onList({ ...value, type: value.type, props: value.props })
    }
    const props = walk(value.props, onList, config, row, budget) as Props
    const bindings = config.components[value.type]?.collectionBindings
    const filled = row && bindings ? bindProps(props, bindings, row, budget) : props
    if (row) filled.id = String(value.props.id) + ':' + row.id
    return { ...value, props: filled }
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, onList, config, row, budget)]))
}

export function planCollectionData<T extends Data>(data: T, config: Config, limits = DEFAULT_LIMITS) {
  const queries: CollectionQuery[] = []
  const indices = new Map<string, number>()
  const indexFor = (props: Props, parent?: number) => indices.get(JSON.stringify({ ...listQuery(props, limits), parent }))
  const component = config.components.CollectionList
  if (!component || !(listBlock in component)) return { queries, indexFor, expand: (_results: CollectionRow[][]) => data }
  let remaining = limits.perPage
  const describe = (list: List, parent?: number) => ({ ...listQuery(list.props, limits), parent })
  const collect = (list: List, parent?: number): List => {
    const query = describe(list, parent)
    const key = JSON.stringify(query)
    const inline = list.props.layout === 'inline'
    const hasTemplate = inline ? typeof list.props.itemText === 'string' && list.props.itemText.trim()
      : Array.isArray(list.props.content) && list.props.content.length
    if (!query.source || !hasTemplate) return list
    let index = indices.get(key)
    if (index === undefined) {
      if (remaining < query.limit || queries.length >= MAX_QUERIES) warnLimit()
      if (!remaining || queries.length >= MAX_QUERIES) return list
      query.limit = Math.min(query.limit, remaining)
      remaining -= query.limit
      index = queries.length
      indices.set(key, index)
      queries.push(query)
    }
    // Two identical outer queries may have different child templates.
    if (!inline && parent === undefined) walk(list.props.content, (child) => collect(child, index), config)
    return list
  }
  walk(data, collect, config)

  return {
    queries, indexFor,
    /** `locale` is the plugin's formatting locale: inline lists join their records in it. */
    expand(results: CollectionRow[][], format: { locale?: string } = {}): T {
      // Count copies as well as query results. Many lists can share one query.
      let budget = limits.expandedCharacters
      let copies = limits.perPage
      function fill(list: List, parent?: number, parentId?: string): List {
        const index = indexFor(list.props, parent)
        const template = Array.isArray(list.props.content) ? list.props.content : []
        const inline = list.props.layout === 'inline' ? inlineFormat(list.props) : undefined
        const rows: { content: unknown; text?: string; link?: string }[] = []
        if (index !== undefined && (inline || template.length)) {
          const cost = inline ? 0 : JSON.stringify(template).length
          const records = (results[index] ?? []).filter((row) => row.parentId === parentId)
          for (const row of records.slice(0, queries[index].limit)) {
            if (!copies || cost > budget) {
              warnLimit()
              break
            }
            if (inline) {
              const item = inlineItem(list.props, row)
              if (!item) continue
              const size = JSON.stringify(item).length + (rows.length ? inline.separator.length : 0)
              if (size > budget) {
                warnLimit()
                break
              }
              rows.push({ content: [], ...item })
              budget -= size
              copies--
              continue
            }
            const before = budget
            budget -= cost
            copies--
            // A record linked to several parents is copied under each: its block ids carry the parent too.
            // The length prefix keeps hyphenated ids apart: north + west-hamlet vs north-west + hamlet.
            const copy = parentId === undefined ? row : { ...row, id: `${parentId.length}-${parentId}-${row.id}` }
            const content = walk(template, (child) => {
              if (parent === undefined) return fill(child, index, row.id)
              return { ...child, props: { id: String(child.props.id) + ':' + copy.id, content: [], rows: [] } }
            }, config, copy)
            // Child rows have already paid for their part of this copy.
            budget = Math.min(budget, before - JSON.stringify(content).length)
            if (budget < 0) {
              warnLimit()
              break
            }
            rows.push({ content })
          }
        }
        const id = parentId === undefined ? list.props.id : String(list.props.id) + ':' + parentId
        // Never trust a stored locale: inline lists take the plugin's, which defaults to en-US like dates.
        const props = { ...list.props }
        delete props.listLocale
        return { ...list, props: { ...props, id, content: [], rows, ...(inline ? { listLocale: format.locale || 'en-US' } : {}) } }
      }
      return walk(data, fill, config) as T
    },
  }
}
