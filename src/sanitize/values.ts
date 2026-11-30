/**
 * Checks and escaping for single stored values (text, CSS values, URLs)
 * before they are written into markup or stylesheet text. No dependencies.
 */

// =============================================================================
// Escaping
// =============================================================================

/** Escapes text for use between HTML tags. */
export function escapeHtmlText(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Escapes text for use inside a double-quoted HTML attribute. */
export function escapeHtmlAttribute(value: unknown): string {
  return escapeHtmlText(value).replace(/"/g, '&quot;')
}

// =============================================================================
// CSS
// =============================================================================

/** CSS properties formatted text may set inline. Nothing that positions, overlays or loads. */
const CSS_PROPERTIES = new Set([
  'color',
  'background-color',
  'text-align',
  'text-indent',
  'text-transform',
  'text-decoration',
  'text-decoration-line',
  'text-decoration-color',
  'text-decoration-style',
  'text-decoration-thickness',
  'text-underline-offset',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'font-variant',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'white-space',
  'word-break',
  'overflow-wrap',
  'vertical-align',
  'list-style-type',
  'width',
  'min-width',
  'max-width',
  'height',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-style',
  'border-width',
  'border-radius',
  'border-collapse',
  'border-spacing',
  'table-layout',
  'caption-side',
])

/** CSS functions a value may call. `url()` and everything else that fetches is absent. */
const CSS_FUNCTIONS = new Set([
  'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix',
  'calc', 'min', 'max', 'clamp', 'var',
])

/**
 * Whether `value` is safe as one CSS declaration's value, in a style
 * attribute or a stylesheet: no `url()` or other fetching function, and no
 * character that could end the declaration, the rule, the attribute or the
 * `<style>` element (`;`, `{`, `}`, `<`, `>`, `\`, `@`, `:` are all refused).
 */
export function isSafeCssValue(value: unknown): value is string | number {
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'string' || value.length > 300) return false
  if (!/^[a-z0-9\s.,#%()+\-_'"/!*]*$/i.test(value)) return false
  if ((value.match(/"/g)?.length ?? 0) % 2 || (value.match(/'/g)?.length ?? 0) % 2) return false
  if (value.includes('/*') || value.includes('*/')) return false
  for (const call of value.matchAll(/([a-z_-][a-z0-9_-]*)\s*\(/gi)) {
    if (!CSS_FUNCTIONS.has(call[1].toLowerCase())) return false
  }
  return true
}

/**
 * Whether `value` can sit in stylesheet text as one declaration's value
 * without ending the declaration or its rule. Looser than `isSafeCssValue`
 * (it allows `url()`, gradients and transforms, which blocks legitimately
 * use): it only refuses what would let a stored value write rules of its own.
 */
export function isContainedCssValue(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'string' || value.length > 4000) return false
  // eslint-disable-next-line no-control-regex
  if (/[{}<>\\\u0000-\u001f]/.test(value) || value.includes('/*')) return false
  let depth = 0
  let quote = ''
  let previous = ''
  for (const char of value) {
    const before = previous
    previous += char
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      // Inside parentheses a quote only opens a string at the start of an
      // argument: `url(a"b)` is a bad URL that CSS ends at the next `)`
      if (depth > 0 && !/[(,\s]$/.test(before)) return false
      quote = char
    }
    else if (char === '(') depth++
    else if (char === ')') {
      if (--depth < 0) return false
    } else if ((char === ';' || char === '@') && depth === 0) return false
  }
  return depth === 0 && !quote
}

const CSS_UNITS = new Set(['px', 'rem', 'em', '%', 'vh', 'vw', 'vmin', 'vmax', 'svh', 'dvh', 'lvh', 'svw', 'dvw', 'lvw', 'ch', 'ex', 'pt', 'fr'])

/**
 * A CSS length from a stored number and unit. Stored values are untrusted: a
 * value that isn't a number becomes 0 and a unit that isn't a known one
 * becomes `px`, so neither can carry further CSS.
 */
export function cssLength(value: unknown, unit: unknown): string {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : 0
  return `${Number.isFinite(number) ? number : 0}${typeof unit === 'string' && CSS_UNITS.has(unit) ? unit : 'px'}`
}

/** `value` if it is a safe CSS value, else `fallback`. For values interpolated into CSS text. */
export function safeCssValue<F>(value: unknown, fallback: F): string | F {
  return isSafeCssValue(value) && String(value).trim() !== '' ? String(value).trim() : fallback
}

/** Keeps the allowed declarations of a style attribute; returns '' when none survive. */
export function sanitizeStyleAttribute(style: string): string {
  const kept: string[] = []
  for (const declaration of style.split(';')) {
    const colon = declaration.indexOf(':')
    if (colon < 1) continue
    const property = declaration.slice(0, colon).trim().toLowerCase()
    const value = declaration.slice(colon + 1).trim()
    if (!value || !CSS_PROPERTIES.has(property) || !isSafeCssValue(value)) continue
    kept.push(`${property}: ${value}`)
  }
  return kept.join('; ')
}

// =============================================================================
// URLs
// =============================================================================

const LINK_SCHEMES = new Set(['http', 'https', 'mailto', 'tel', 'sms'])
const IMAGE_SCHEMES = new Set(['http', 'https'])
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=]*$/i

/**
 * Whether a URL is safe to link to (`kind: 'link'`) or load as an image.
 * Relative URLs pass. Browsers ignore whitespace and control characters
 * inside a scheme, so they are ignored here too before the scheme is read.
 */
export function isSafeUrl(value: unknown, kind: 'link' | 'image' = 'link'): value is string {
  if (typeof value !== 'string') return false
  // eslint-disable-next-line no-control-regex
  const compact = value.replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\u2060\ufeff]/g, '')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)
  if (!scheme) return !compact.includes('<') // relative, or nothing a browser reads as a scheme
  const name = scheme[1].toLowerCase()
  if (kind === 'image') return IMAGE_SCHEMES.has(name) || DATA_IMAGE.test(compact)
  return LINK_SCHEMES.has(name)
}

// =============================================================================
// Element names
// =============================================================================

/** Elements a layout block may render itself as. */
export const SEMANTIC_ELEMENTS = ['div', 'section', 'article', 'aside', 'nav', 'header', 'footer', 'main', 'ul', 'ol'] as const

/** Heading elements. */
export const HEADING_ELEMENTS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const

/**
 * A stored element name, if it is one of `allowed`, else `fallback`. A block
 * that takes its tag from a prop must use this: a stored `script` or `style`
 * would otherwise become that element.
 */
export function safeElementName<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}
