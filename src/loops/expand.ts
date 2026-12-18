/**
 * Filling a Loop's blocks with one record.
 *
 * A placeholder is `{token.field}` inside any string prop of the blocks in the
 * Loop: a heading's text, a button's link, a rich text's HTML. Each row
 * gets a copy of the blocks with the placeholders replaced, so blocks need
 * no knowledge of Loops and render the same on the server and in the editor.
 *
 * Plain module, no React or Payload: used by the server and the editor preview.
 */

/** One record as a Loop renders it: the placeholder values, already formatted. */
export interface LoopRow {
  id: string
  /** `show.title` → `Hamlet`. Only opted-in fields the reader may read. */
  values: Record<string, string>
}

const PLACEHOLDER = /\{\s*([A-Za-z_][\w-]*)\.([\w.-]+)\s*\}/g

/**
 * A string that holds markup, such as a rich text field's HTML: a tag anywhere
 * in it, not only at its start, so "Hello <b>{show.title}</b>" is markup too.
 */
const MARKUP = /<[a-z!/]/i

/** Schemes a link must not have. Browsers ignore control characters and spaces inside a scheme. */
const UNSAFE_SCHEME = /^(?:javascript|vbscript|data):/i

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** True when the string would run script if used as a link. */
export function isUnsafeUrl(value: string): boolean {
  // eslint-disable-next-line no-control-regex
  return UNSAFE_SCHEME.test(value.replace(/[\u0000- ]/g, ''))
}

/** An attribute a browser follows or loads as a URL, with its value quoted or not. Browsers also take `/` before a name. */
const URL_ATTRIBUTE = /([\s/])((?:xlink:)?href|src|action|formaction|poster|cite|background|data|ping)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi

const ENTITY = /&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos|colon|tab|newline));?/gi
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n' }

/** An attribute value as the browser reads it: the entities a scheme can hide behind decoded. */
function decodeEntities(text: string): string {
  return text.replace(ENTITY, (_, decimal: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()]
    const code = decimal ? Number(decimal) : parseInt(hex as string, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd'
  })
}

/** Markup with every URL attribute that would run script emptied. */
function withoutUnsafeUrls(html: string): string {
  return html.replace(URL_ATTRIBUTE, (match, space: string, name: string, equals: string, value: string) => {
    const unquoted = /^["']/.test(value) ? value.slice(1, -1) : value
    return isUnsafeUrl(decodeEntities(unquoted)) ? `${space}${name}${equals}""` : match
  })
}

/** Where a placeholder sits in markup, which decides how its value is written. */
type Slot =
  /** Between tags, or in a comment. */
  | { kind: 'text' }
  /** Inside script or style: code, where escaping does not help. */
  | { kind: 'code' }
  /** Inside a tag, where attribute names go. */
  | { kind: 'tag' }
  /** In an attribute value. */
  | { kind: 'value'; attribute: string; quoted: boolean }

const RAW_TEXT = new Set(['script', 'style'])
const TAG_NAME = /\/?[A-Za-z][^\s/>]*/y
const SPACE = /[\t\n\f\r ]/

/**
 * The slot of each placeholder in `html`, by offset: one forward scan that
 * follows tags, quoted and unquoted attribute values, comments and script or
 * style content as a browser does. Placeholders are skipped as opaque text; one
 * the scan steps over (inside a tag name) gets no slot.
 */
function markupSlots(html: string, placeholders: { index: number; length: number }[]): Map<number, Slot> {
  const slots = new Map<number, Slot>()
  let state: 'text' | 'comment' | 'raw' | 'tag' | 'quoted' | 'unquoted' = 'text'
  let tag = ''
  let name = ''
  let nameEnded = false
  let attribute = ''
  let afterEquals = false
  let quote = ''
  let next = 0
  let i = 0

  const slot = (): Slot => {
    if (state === 'text' || state === 'comment') return { kind: 'text' }
    if (state === 'raw') return { kind: 'code' }
    if (state === 'tag') return afterEquals ? { kind: 'value', attribute, quoted: false } : { kind: 'tag' }
    return { kind: 'value', attribute, quoted: state === 'quoted' }
  }
  const startName = (text: string) => {
    if (nameEnded) name = ''
    nameEnded = false
    name += text
  }

  while (i < html.length) {
    while (next < placeholders.length && placeholders[next].index < i) next += 1
    const placeholder = placeholders[next]
    if (placeholder && placeholder.index === i) {
      slots.set(i, slot())
      if (state === 'tag' && afterEquals) state = 'unquoted'
      else if (state === 'tag') startName(html.slice(i, i + placeholder.length))
      i += placeholder.length
      next += 1
      continue
    }
    const c = html[i]
    if (state === 'text') {
      if (html.startsWith('<!--', i)) {
        state = 'comment'
        i += 4
        continue
      }
      TAG_NAME.lastIndex = i + 1
      const tagName = c === '<' ? TAG_NAME.exec(html) : null
      if (tagName) {
        tag = tagName[0].toLowerCase()
        state = 'tag'
        name = ''
        nameEnded = false
        afterEquals = false
        i += 1 + tagName[0].length
        continue
      }
      i += 1
    } else if (state === 'comment') {
      if (html.startsWith('-->', i)) {
        state = 'text'
        i += 3
      } else i += 1
    } else if (state === 'raw') {
      if (html.slice(i, i + tag.length + 2).toLowerCase() === `</${tag}`) state = 'text'
      else i += 1
    } else if (state === 'tag') {
      if (c === '>') {
        state = RAW_TEXT.has(tag) ? 'raw' : 'text'
        i += 1
      } else if (afterEquals) {
        if (c === '"' || c === "'") {
          quote = c
          state = 'quoted'
          i += 1
        } else if (SPACE.test(c)) i += 1
        else state = 'unquoted'
      } else if (c === '=' && name) {
        // Also "name = value": the = belongs to the name before the space.
        attribute = name.toLowerCase()
        afterEquals = true
        i += 1
      } else if (SPACE.test(c) || c === '/') {
        nameEnded = true
        i += 1
      } else {
        startName(c)
        i += 1
      }
    } else if (state === 'quoted') {
      if (c === quote) {
        state = 'tag'
        afterEquals = false
        nameEnded = true
      }
      i += 1
    } else {
      if (SPACE.test(c)) {
        state = 'tag'
        afterEquals = false
        nameEnded = true
        i += 1
      } else if (c === '>') {
        state = 'tag'
        afterEquals = false
      } else i += 1
    }
  }
  return slots
}

/** An attribute whose value is run as script or as a document. */
const isScriptAttribute = (name: string): boolean => name.startsWith('on') || name === 'srcdoc'

/** A record value as it may be written into a slot of markup. */
function writeInMarkup(value: string, slot: Slot | undefined): string {
  if (!slot || slot.kind === 'code' || slot.kind === 'tag') return ''
  if (slot.kind === 'text') return escapeHtml(value)
  if (isScriptAttribute(slot.attribute)) return ''
  const escaped = escapeHtml(value)
  // Unquoted, a space would end the value and start an attribute of the value's own.
  return slot.quoted ? escaped : escaped.replace(/[\t\n\f\r =`]/g, (char) => `&#${char.charCodeAt(0)};`)
}

/**
 * Replaces the placeholders of one token in a string. Other tokens are left
 * alone, so an outer Loop's placeholders survive an inner Loop. A field the
 * row has no value for (not opted in, or not readable) becomes empty.
 */
export function fillPlaceholders(text: string, token: string, values: Record<string, string>): string {
  if (!text.includes('{')) return text
  const markup = MARKUP.test(text)
  // In markup a value is written for where it sits: text, an attribute, a tag, code.
  const slots = markup ? markupSlots(text, [...text.matchAll(PLACEHOLDER)].map((match) => ({ index: match.index, length: match[0].length }))) : undefined
  let replaced = false
  const result = text.replace(PLACEHOLDER, (match, name: string, path: string, offset: number) => {
    if (name !== token) return match
    replaced = true
    const value = values[`${name}.${path}`] ?? ''
    return slots ? writeInMarkup(value, slots.get(offset)) : value
  })
  if (!replaced) return result
  // A record value must not turn a link into script, whatever prop it lands in:
  // in markup each link of it, otherwise the whole string, which may be a link prop.
  if (markup) return withoutUnsafeUrls(result)
  return isUnsafeUrl(result) ? '' : result
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const isComponent = (value: unknown): value is { type: string; props: Record<string, unknown> } =>
  isRecord(value) && typeof value.type === 'string' && isRecord(value.props)

/**
 * A copy of `template` (a slot's array of blocks) for one row: placeholders
 * filled, and every block id suffixed with the row id so ids stay unique.
 */
export function expandTemplate<T>(template: T, token: string, row: LoopRow): T {
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return fillPlaceholders(value, token, row.values)
    if (Array.isArray(value)) return value.map(walk)
    if (isComponent(value)) {
      const props: Record<string, unknown> = {}
      for (const [key, prop] of Object.entries(value.props)) {
        props[key] = key === 'id' && typeof prop === 'string' ? `${prop}:${row.id}` : walk(prop)
      }
      return { ...value, props }
    }
    if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)]))
    return value
  }
  return walk(template) as T
}
