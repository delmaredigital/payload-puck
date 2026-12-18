/**
 * Filling the Loops of a page before it renders. Server only.
 *
 * Puck renders synchronously, so a block cannot fetch its own records. Instead
 * the page route calls `resolveLoops` on the page's data: every Loop gets a
 * `rows` prop with one filled copy of its blocks per record, and the page
 * renders as usual. The records are in the initial HTML, and only the values
 * placed in a Loop's blocks are in the output, not whole records.
 */

import type { Data } from '@puckeditor/core'
import type { Payload, TypedUser } from 'payload'
import { expandTemplate } from './expand.js'
import { readLoopsConfig } from './plugin.js'
import { loadRows } from './query.js'
import { HARD_MAX_RECORDS, moreMode, sourceToken } from './sources.js'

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

/**
 * A copy of `data` in which every Loop carries its rows. Loops inside a Loop
 * are filled too; an outer Loop's placeholders work inside them.
 *
 * The result is for rendering only: each Loop's own blocks are emptied, as the
 * rows replace them. Do not save it.
 */
export async function resolveLoops<T extends Data>(data: T, options: ResolveLoopsOptions): Promise<T> {
  const { payload, user = null, draft = false, componentName = 'Loop', now = new Date() } = options
  const { sources, ...format } = readLoopsConfig(payload)
  // One query per distinct Loop setting, however often it repeats in the page.
  const queries = new Map<string, ReturnType<typeof loadRows>>()

  const rowsFor = (props: Record<string, unknown>) => {
    // With "Show more" every record up to the source's cap; the browser reveals them.
    const limit = moreMode(props.showMore) !== 'no' ? HARD_MAX_RECORDS : props.limit
    const key = JSON.stringify([props.source, props.preset, limit, props.order])
    let rows = queries.get(key)
    if (!rows) {
      rows = loadRows({ payload, sources, source: props.source as string, preset: props.preset, limit, order: props.order, user, draft, now, ...format })
      queries.set(key, rows)
    }
    return rows
  }

  const walk = async (value: unknown): Promise<unknown> => {
    if (Array.isArray(value)) return Promise.all(value.map(walk))
    if (!isRecord(value)) return value
    if (!isNode(value)) {
      const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await walk(item)] as const))
      return Object.fromEntries(entries)
    }

    const props: Record<string, unknown> = {}
    for (const [key, prop] of Object.entries(value.props)) {
      // Rows stored with the page are never trusted: they are always rebuilt.
      if (value.type === componentName && key === 'rows') continue
      props[key] = await walk(prop)
    }
    if (value.type !== componentName) return { ...value, props }

    const slug = typeof props.source === 'string' ? props.source : ''
    const source = Object.hasOwn(sources, slug) ? sources[slug] : undefined
    const template = Array.isArray(props.content) ? props.content : []
    const rows = source ? await rowsFor(props) : []
    const token = source ? sourceToken(slug, source) : ''

    return {
      ...value,
      props: {
        ...props,
        content: [],
        rows: rows.map((row) => ({ content: expandTemplate(template, token, row) })),
      },
    }
  }

  return (await walk(data)) as T
}
