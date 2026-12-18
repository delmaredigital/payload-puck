/**
 * Filling the Loops of a page before it renders. Server only.
 *
 * Puck renders synchronously, so a block cannot fetch its own records. Instead
 * the page route calls `resolveLoops` on the page's data: every Loop gets a
 * `rows` prop with one filled copy of its blocks per record, and the page
 * renders as usual. The records are in the initial HTML, and only the values
 * placed in a Loop's blocks are in the output, not whole records.
 *
 * Page data is untrusted, and every Loop multiplies the blocks inside it, a
 * Loop inside a Loop many times over. So a page gets two limits: how deep
 * Loops may sit inside each other, and how many blocks all its Loops together
 * may add. Past either, Loops show fewer records or none, in page order.
 */

import type { Data } from '@puckeditor/core'
import type { Payload, TypedUser } from 'payload'
import { warnOnce } from '../config/merge.js'
import { expandTemplate, type LoopRow } from './expand.js'
import { readLoopsConfig } from './plugin.js'
import { loadRows } from './query.js'
import { HARD_MAX_RECORDS, moreMode, sourceToken } from './sources.js'

/** How many Loops may sit inside each other. A Loop inside that many shows no records. */
export const MAX_LOOP_DEPTH = 3

/** The most blocks the Loops of one page may add to it, every copy counted. */
export const MAX_LOOP_BLOCKS = 10_000

export interface ResolveLoopsOptions {
  payload: Payload
  /**
   * Whose read access applies. Leave it `null` (the default) for the public
   * page. Pass the signed-in user only for a preview, and never cache what
   * comes back for anyone else.
   */
  user?: TypedUser | null
  /** Read drafts instead of published records. Only for a preview, with a user. */
  draft?: boolean
  /** The component name the Loop is registered under. Default `Loop`. */
  componentName?: string
  /** What a preset's `where` function is measured against. Default: now. */
  now?: Date
}

type Node = { type: string; props: Record<string, unknown> }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const isNode = (value: unknown): value is Node =>
  isRecord(value) && typeof value.type === 'string' && isRecord(value.props)

/** How many blocks `value` holds, at any depth. */
function countBlocks(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + countBlocks(item), 0)
  if (!isRecord(value)) return 0
  if (isNode(value)) return 1 + countBlocks(value.props)
  return Object.values(value).reduce((sum: number, item) => sum + countBlocks(item), 0)
}

/**
 * A copy of `value` in which `onLoop` has replaced the props of every Loop.
 * Inner Loops come first, then the Loop around them; `depth` is the number of
 * Loops around a Loop. Rows stored with the page are dropped: they are never
 * trusted, always rebuilt.
 */
function mapLoops(
  value: unknown,
  componentName: string,
  onLoop: (props: Record<string, unknown>, depth: number) => Record<string, unknown>,
  depth = 0,
): unknown {
  if (Array.isArray(value)) return value.map((item) => mapLoops(item, componentName, onLoop, depth))
  if (!isRecord(value)) return value
  if (!isNode(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapLoops(item, componentName, onLoop, depth)]))
  }
  const loop = value.type === componentName
  const props: Record<string, unknown> = {}
  for (const [key, prop] of Object.entries(value.props)) {
    if (loop && key === 'rows') continue
    props[key] = mapLoops(prop, componentName, onLoop, loop ? depth + 1 : depth)
  }
  return { ...value, props: loop ? onLoop(props, depth) : props }
}

/**
 * A copy of `data` in which every Loop carries its rows. Loops inside a Loop
 * are filled too, up to `MAX_LOOP_DEPTH` deep; an outer Loop's placeholders
 * work inside them. All Loops together add at most `MAX_LOOP_BLOCKS` blocks:
 * a Loop that would add more shows only the records that fit.
 *
 * The result is for rendering only: each Loop's own blocks are emptied, as the
 * rows replace them. Do not save it.
 */
export async function resolveLoops<T extends Data>(data: T, options: ResolveLoopsOptions): Promise<T> {
  const { payload, user = null, draft = false, componentName = 'Loop', now = new Date() } = options
  const { sources, ...format } = readLoopsConfig(payload)

  const sourceOf = (props: Record<string, unknown>, depth: number) => {
    if (depth >= MAX_LOOP_DEPTH) return undefined
    const slug = typeof props.source === 'string' ? props.source : ''
    return Object.hasOwn(sources, slug) ? { slug, source: sources[slug] } : undefined
  }
  // With "Show more" every record up to the source's cap; the browser reveals them.
  const limitOf = (props: Record<string, unknown>) => (moreMode(props.showMore) !== 'no' ? HARD_MAX_RECORDS : props.limit)
  const keyOf = (props: Record<string, unknown>) => JSON.stringify([props.source, props.preset, limitOf(props), props.order])

  // First every query, at once: one per distinct Loop setting, however often it repeats in the page.
  const queries = new Map<string, Promise<LoopRow[]>>()
  mapLoops(data, componentName, (props, depth) => {
    const key = keyOf(props)
    if (sourceOf(props, depth) && !queries.has(key)) {
      queries.set(key, loadRows({ payload, sources, source: props.source as string, preset: props.preset, limit: limitOf(props), order: props.order, user, draft, now, ...format }))
    }
    return props
  })
  const loaded = new Map(await Promise.all([...queries].map(async ([key, rows]) => [key, await rows] as const)))

  // Then the copies, in page order, so the same page always gets the same records.
  let budget = MAX_LOOP_BLOCKS
  return mapLoops(data, componentName, (props, depth) => {
    if (depth >= MAX_LOOP_DEPTH && props.source) warnOnce(`[payload-puck] loops: a Loop inside ${MAX_LOOP_DEPTH} others shows no records.`)
    const found = sourceOf(props, depth)
    const template = Array.isArray(props.content) ? props.content : []
    const rows = found ? (loaded.get(keyOf(props)) ?? []) : []
    const size = Math.max(1, countBlocks(template))
    const fits = Math.min(rows.length, Math.floor(budget / size))
    if (fits < rows.length) warnOnce(`[payload-puck] loops: the Loops of a page may add at most ${MAX_LOOP_BLOCKS} blocks; some show fewer records.`)
    budget -= fits * size
    const token = found ? sourceToken(found.slug, found.source) : ''
    return { ...props, content: [], rows: rows.slice(0, fits).map((row) => ({ content: expandTemplate(template, token, row) })) }
  }) as T
}
