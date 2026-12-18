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

/** An attribute a browser follows or loads as a URL, with its value quoted or not. */
const URL_ATTRIBUTE = /(\s)((?:xlink:)?href|src|action|formaction|poster|cite|background|data|ping)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi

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

/**
 * Replaces the placeholders of one token in a string. Other tokens are left
 * alone, so an outer Loop's placeholders survive an inner Loop. A field the
 * row has no value for (not opted in, or not readable) becomes empty.
 */
export function fillPlaceholders(text: string, token: string, values: Record<string, string>): string {
  if (!text.includes('{')) return text
  const markup = MARKUP.test(text)
  let replaced = false
  const result = text.replace(PLACEHOLDER, (match, name: string, path: string) => {
    if (name !== token) return match
    replaced = true
    const value = values[`${name}.${path}`] ?? ''
    return markup ? escapeHtml(value) : value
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
