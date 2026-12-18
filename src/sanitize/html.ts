/**
 * Sanitizing stored HTML and stored values before they reach markup.
 *
 * Page data is untrusted. The editor only produces formatted text, but anyone
 * who may save a page can store any string through the API, so nothing here
 * assumes the editor wrote it (GHSA-p58h-gw58-8m93).
 *
 * `sanitizeRichTextHtml` is an allowlist: it parses the HTML, keeps the
 * elements, attributes, URL schemes and CSS properties formatted text needs,
 * and writes the result back out escaped. Elements that can run script, load
 * other documents or change how the rest is parsed are removed with their
 * contents; any other unknown element is removed and its text kept.
 *
 * No React and no DOM: it runs the same on the server and in the browser.
 */

import { htmlToDOM } from 'html-react-parser'
import { escapeHtmlAttribute, escapeHtmlText, isSafeUrl, sanitizeStyleAttribute } from './values.js'

// =============================================================================
// Elements and attributes
// =============================================================================

/** Removed along with everything inside them. */
const DROPPED_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'noscript', 'noembed',
  'noframes', 'template', 'svg', 'math', 'textarea', 'select', 'option', 'optgroup', 'datalist', 'title',
  'xmp', 'plaintext', 'listing', 'head', 'audio', 'video', 'source', 'track', 'canvas', 'map', 'area',
  'dialog', 'link', 'meta', 'base', 'slot', 'portal', 'marquee',
])

const VOID_ELEMENTS = new Set(['br', 'hr', 'img', 'input', 'col', 'wbr'])

const ALLOWED_ELEMENTS = new Set([
  'p', 'br', 'hr', 'wbr', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'mark', 'sub', 'sup', 'small',
  'code', 'pre', 'kbd', 'samp', 'var', 'abbr', 'cite', 'q', 'dfn', 'time', 'address',
  'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'label', 'input', 'details', 'summary',
  'section', 'article', 'aside', 'header', 'footer',
])

/** Attributes any allowed element may carry, besides `data-*` and `aria-*`. */
const GLOBAL_ATTRIBUTES = new Set(['class', 'title', 'lang', 'dir', 'role', 'style'])

const ELEMENT_ATTRIBUTES: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel', 'hreflang']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading', 'decoding']),
  ol: new Set(['start', 'type', 'reversed']),
  li: new Set(['value']),
  td: new Set(['colspan', 'rowspan', 'headers', 'colwidth']),
  th: new Set(['colspan', 'rowspan', 'headers', 'scope', 'colwidth', 'abbr']),
  col: new Set(['span', 'width']),
  colgroup: new Set(['span']),
  time: new Set(['datetime']),
  input: new Set(['type', 'checked', 'disabled']),
  details: new Set(['open']),
  blockquote: new Set(['cite']),
  q: new Set(['cite']),
  del: new Set(['cite', 'datetime']),
  ins: new Set(['cite', 'datetime']),
}

const LINK_TARGETS = new Set(['_blank', '_self', '_parent', '_top'])

/** Deeper nesting than any editor produces is dropped rather than recursed into. */
const MAX_DEPTH = 100

type ParsedNode = {
  type: string
  name?: string
  data?: string
  attribs?: Record<string, string>
  children?: ParsedNode[]
}

/** The attributes of one allowed element that survive, in their original order. */
function sanitizeAttributes(tag: string, attribs: Record<string, string>): [string, string][] | null {
  const own = ELEMENT_ATTRIBUTES[tag]
  const kept: [string, string][] = []

  for (const [rawName, rawValue] of Object.entries(attribs)) {
    const name = rawName.toLowerCase()
    let value = String(rawValue ?? '')
    // `data-puck-*` is how Puck's editor finds its own blocks and zones
    const dataOrAria = /^(?:data|aria)-[a-z0-9_.-]+$/.test(name) && !name.startsWith('data-puck')
    if (!dataOrAria && !GLOBAL_ATTRIBUTES.has(name) && !own?.has(name)) continue

    if (name === 'style') {
      value = sanitizeStyleAttribute(value)
      if (!value) continue
    } else if (name === 'href' || name === 'cite') {
      if (!isSafeUrl(value, 'link')) continue
    } else if (name === 'src') {
      if (!isSafeUrl(value, 'image')) continue
    } else if (name === 'target') {
      if (!LINK_TARGETS.has(value.toLowerCase())) continue
    }
    kept.push([name, value])
  }

  if (tag === 'img' && !kept.some(([name]) => name === 'src')) return null
  // Only a checkbox, as in a task list; never something that takes input
  if (tag === 'input') {
    if (!kept.some(([name, value]) => name === 'type' && value.toLowerCase() === 'checkbox')) return null
    if (!kept.some(([name]) => name === 'disabled')) kept.push(['disabled', ''])
  }
  // A link that opens a new window must not hand it a reference to this one
  if (tag === 'a' && kept.some(([name, value]) => name === 'target' && value.toLowerCase() === '_blank')) {
    const rel = kept.find(([name]) => name === 'rel')
    if (!rel) kept.push(['rel', 'noopener noreferrer'])
    else {
      const tokens = rel[1].split(/\s+/).filter((token) => token && token.toLowerCase() !== 'opener')
      if (!tokens.some((token) => token.toLowerCase() === 'noopener')) tokens.push('noopener')
      rel[1] = tokens.join(' ')
    }
  }
  return kept
}

export interface SanitizeRichTextOptions {
  /**
   * Called for each element that is kept, with its tag name and the attributes
   * that survived, to change them: return the attributes to write. They are
   * escaped when written, so this is the safe place to add or drop attributes
   * (rewriting the sanitized string afterwards is not: text and attribute
   * values can contain anything a pattern might match).
   */
  attributes?: (tag: string, attributes: [string, string][]) => [string, string][]
  /**
   * Called for each element that is kept, after `attributes`, to write
   * something else in its place: return markup to write instead of the
   * element and its contents, or `undefined` to keep it. The returned string
   * is written as it is, so it must already be escaped or sanitized.
   */
  replace?: (tag: string, attributes: [string, string][]) => string | undefined
}

function serialize(nodes: ParsedNode[], depth: number, options: SanitizeRichTextOptions): string {
  if (depth > MAX_DEPTH) return ''
  let out = ''
  for (const node of nodes) {
    if (node.type === 'text') {
      out += escapeHtmlText(node.data)
      continue
    }
    // Comments, doctypes, processing instructions and CDATA carry no content
    if (node.type !== 'tag' && node.type !== 'script' && node.type !== 'style') continue

    const tag = String(node.name ?? '').toLowerCase()
    if (node.type !== 'tag' || DROPPED_WITH_CONTENT.has(tag)) continue

    const children = Array.isArray(node.children) ? node.children : []
    if (!ALLOWED_ELEMENTS.has(tag)) {
      out += serialize(children, depth + 1, options)
      continue
    }
    const kept = sanitizeAttributes(tag, node.attribs ?? {})
    if (!kept) continue
    const attributes = options.attributes ? options.attributes(tag, kept) : kept
    const replacement = options.replace?.(tag, attributes)
    if (replacement !== undefined) {
      out += replacement
      continue
    }

    out += `<${tag}`
    for (const [name, value] of attributes) out += ` ${name}="${escapeHtmlAttribute(value)}"`
    out += '>'
    if (!VOID_ELEMENTS.has(tag)) out += `${serialize(children, depth + 1, options)}</${tag}>`
  }
  return out
}

/** Parsing cost grows with nesting, so markup nested deeper than this is not parsed at all. */
const MAX_PARSED_DEPTH = 500

/** Whether open tags pile up deeper than any editor nests them. A cheap scan, not a parse. */
function nestsTooDeep(html: string): boolean {
  let depth = 0
  for (const tag of html.matchAll(/<(\/?)([a-zA-Z][^\s/>]*)/g)) {
    if (VOID_ELEMENTS.has(tag[2].toLowerCase())) continue
    if (tag[1]) depth = Math.max(0, depth - 1)
    else if (++depth > MAX_PARSED_DEPTH) return true
  }
  return false
}

/**
 * Sanitizes stored rich-text HTML for rendering. Returns the string unchanged
 * when it holds no markup; never throws (HTML that can't be parsed becomes '').
 * Markup nested absurdly deep is reduced to its text rather than parsed.
 */
export function sanitizeRichTextHtml(html: string, options: SanitizeRichTextOptions = {}): string {
  if (typeof html !== 'string') return ''
  if (!html.includes('<')) return html
  if (nestsTooDeep(html)) return escapeHtmlText(html.replace(/<[^>]*>?/g, ''))
  try {
    // The browser parser mishandles a carriage return inside an attribute value
    return serialize(htmlToDOM(html.replace(/\r\n?/g, '\n')) as unknown as ParsedNode[], 0, options)
  } catch {
    return ''
  }
}
