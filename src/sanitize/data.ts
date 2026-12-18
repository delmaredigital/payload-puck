/**
 * Sanitizing the rich text in page data before Puck sees it.
 *
 * Puck renders a `richtext` field's stored string itself, before the block's
 * own render runs: as raw HTML in its loading fallback, on the page and in the
 * editor. So the string has to be clean in the data handed to Puck. This walks
 * page data with the config and sanitizes every `richtext` field value, at any
 * depth (array items, object fields, slots, legacy zones, root).
 *
 * Unchanged data comes back as the same object, so memoization and the
 * editor's unsaved-changes check are not disturbed.
 */

import type { ComponentData, Config, Data } from '@puckeditor/core'
import { sanitizeRichTextHtml } from './html.js'

type FieldLike = {
  type?: string
  arrayFields?: Record<string, FieldLike | undefined>
  objectFields?: Record<string, FieldLike | undefined>
}
type Fields = Record<string, FieldLike | undefined>
type Sanitizer = (html: string) => string

export interface RichTextComponentOptions {
  /**
   * How this block type's `richtext` field values are sanitized before Puck
   * renders them. Leave unset for the built-in allowlist.
   *
   * Pass a function to use your own sanitizer, for a field whose TipTap
   * extensions produce markup the allowlist removes (an embed, say). Call
   * `sanitizeRichTextHtml` in it and re-add only what you need.
   *
   * `false` turns sanitizing off for this block type. Stored page data is
   * untrusted, so only do that if every user who may save a page is allowed
   * to run script in other users' browsers. Inside a Loop the HTML also holds
   * record values: then the same goes for every user who may write a record
   * of a collection a Loop shows.
   */
  sanitize?: false | Sanitizer
}

const asIs: Sanitizer = (html) => html

/** The sanitizer a block type asks for: the allowlist unless its config says otherwise. */
function sanitizerFor(config: Config, type: string): Sanitizer {
  const option = (config.components?.[type] as { richText?: RichTextComponentOptions } | undefined)?.richText?.sanitize
  if (option === false) return asIs
  if (typeof option !== 'function') return sanitizeRichTextHtml
  return (html) => {
    const result = option(html)
    // A sanitizer that returns something else has failed: fall back to the allowlist
    return typeof result === 'string' ? result : sanitizeRichTextHtml(html)
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** Maps an array, returning the original when no item changed. */
function mapSame<T>(items: T[], map: (item: T) => T): T[] {
  let changed = false
  const next = items.map((item) => {
    const mapped = map(item)
    if (mapped !== item) changed = true
    return mapped
  })
  return changed ? next : items
}

function sanitizeProps(
  props: Record<string, unknown>,
  fields: Fields | undefined,
  config: Config,
  sanitize: Sanitizer = sanitizeRichTextHtml,
): Record<string, unknown> {
  if (!fields) return props
  let next = props
  const set = (name: string, value: unknown) => {
    if (value === props[name]) return
    if (next === props) next = { ...props }
    next[name] = value
  }

  for (const [name, field] of Object.entries(fields)) {
    const value = props[name]
    if (!field || value == null) continue

    if (field.type === 'richtext') {
      if (typeof value === 'string') set(name, sanitize(value))
      // A stored TipTap document is rendered through its schema, not as HTML.
      // Anything else (an array, a number) is not a rich-text value, and Puck
      // would turn it into a string and write that out as HTML: drop it.
      else if (!(isRecord(value) && value.type === 'doc')) set(name, '')
    } else if (field.type === 'slot') {
      if (Array.isArray(value)) set(name, sanitizeRichTextBlocks(value as ComponentData[], config))
    } else if (field.type === 'array' && field.arrayFields) {
      if (Array.isArray(value)) {
        set(name, mapSame(value, (item) => (isRecord(item) ? sanitizeProps(item, field.arrayFields, config, sanitize) : item)))
      }
    } else if (field.type === 'object' && field.objectFields) {
      if (isRecord(value)) set(name, sanitizeProps(value, field.objectFields, config, sanitize))
    }
  }
  return next
}

/** Sanitizes the rich text in one block and in every block inside its slots. */
export function sanitizeRichTextBlock<T extends ComponentData>(block: T, config: Config): T {
  if (!isRecord(block) || !isRecord(block.props)) return block
  const fields = config.components?.[block.type]?.fields as Fields | undefined
  const props = sanitizeProps(block.props, fields, config, sanitizerFor(config, block.type))
  return props === block.props ? block : { ...block, props }
}

/** Sanitizes the rich text in a list of blocks. */
export function sanitizeRichTextBlocks<T extends ComponentData>(blocks: T[], config: Config): T[] {
  return Array.isArray(blocks) ? mapSame(blocks, (block) => sanitizeRichTextBlock(block, config)) : blocks
}

/**
 * Sanitizes every `richtext` field value in page data, as `config` defines
 * them. Call it on data you pass to Puck's own `<Render>` or `<Puck>`;
 * `PageRenderer`, `HybridPageRenderer`, `EmailRenderer`, `renderToEmailHtml`
 * and `PuckEditor` already do. Returns `data` itself when nothing changed.
 */
export function sanitizeRichTextData<T extends Partial<Data>>(data: T, config: Config): T {
  if (!isRecord(data) || !config) return data
  let next = data
  const set = (patch: Partial<Data>) => {
    next = { ...next, ...patch }
  }

  if (Array.isArray(data.content)) {
    const content = sanitizeRichTextBlocks(data.content, config)
    if (content !== data.content) set({ content })
  }

  if (isRecord(data.zones)) {
    let zones = data.zones as Record<string, ComponentData[]>
    for (const [zone, blocks] of Object.entries(zones)) {
      if (!Array.isArray(blocks)) continue
      const cleaned = sanitizeRichTextBlocks(blocks, config)
      if (cleaned !== blocks) zones = { ...zones, [zone]: cleaned }
    }
    if (zones !== data.zones) set({ zones })
  }

  const root = data.root as { props?: unknown } | undefined
  const rootFields = config.root?.fields as Fields | undefined
  if (isRecord(root) && rootFields) {
    if (isRecord(root.props)) {
      const props = sanitizeProps(root.props, rootFields, config)
      if (props !== root.props) set({ root: { ...root, props } as Data['root'] })
    } else {
      // Legacy root: props stored directly on `root`
      const cleaned = sanitizeProps(root, rootFields, config)
      if (cleaned !== root) set({ root: cleaned as Data['root'] })
    }
  }

  return next
}
