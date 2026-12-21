import type { CSSProperties } from 'react'
import { colorValueToCSS, textSizeMap, type ColorValue } from '../fields/shared.js'

export type InlineJoin = 'separator' | 'and' | 'or'

export interface InlineFormat {
  separator: string
  prefix: string
  suffix: string
  /** `and` and `or` use the site's language through `Intl.ListFormat`. */
  join: InlineJoin
  /** Set by the server from the plugin's `locale`. Never saved with the page. */
  locale?: string
}

export interface InlineStyleProps {
  /** A text size from the Text block. Empty inherits the surrounding text. */
  textSize?: string
  textColor?: ColorValue | null
}

export const inlineDefaults = { separator: ' · ', prefix: '', suffix: '', join: 'separator' as InlineJoin, textSize: '' }

const joins: readonly string[] = ['separator', 'and', 'or']

export function inlineFormat(props: Partial<InlineFormat> & { listLocale?: unknown }): InlineFormat {
  return {
    separator: typeof props.separator === 'string' ? props.separator : inlineDefaults.separator,
    prefix: typeof props.prefix === 'string' ? props.prefix : '',
    suffix: typeof props.suffix === 'string' ? props.suffix : '',
    join: typeof props.join === 'string' && joins.includes(props.join) ? props.join : 'separator',
    ...(typeof props.listLocale === 'string' && props.listLocale ? { locale: props.listLocale } : {}),
  }
}

/**
 * The text to place before each record, in the order shown. "and" and "or"
 * come from the site's language: "A, B and C", or "A, B und C" in German. The
 * real labels go to Intl, since some languages change the word to suit the
 * next one (Spanish "Ana e Isabel").
 */
export function inlineGaps(labels: string[], format: InlineFormat): string[] {
  const plain = () => labels.map((_, i) => i ? format.separator : '')
  if (format.join === 'separator' || labels.length < 2) return plain()
  try {
    const locale = format.locale || 'en-US'
    // An unsupported locale would silently use the host's language instead.
    if (!Intl.ListFormat.supportedLocalesOf([locale]).length) return plain()
    const list = new Intl.ListFormat(locale, { type: format.join === 'or' ? 'disjunction' : 'conjunction' })
    const gaps: string[] = []
    let pending = ''
    for (const part of list.formatToParts(labels.map((label) => label.trim() ? label : '\u2060'))) {
      if (part.type === 'element') {
        gaps.push(pending)
        pending = ''
      } else pending += part.value
    }
    return gaps.length === labels.length ? gaps : plain()
  } catch {
    // A malformed locale falls back to the separator rather than failing the page.
    return plain()
  }
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** A stored color, or null unless it has the picker's shape. Page data is untrusted. */
export function normalizeColor(value: unknown): ColorValue | null {
  if (!value || typeof value !== 'object') return null
  const { hex, opacity } = value as { hex?: unknown; opacity?: unknown }
  if (typeof hex !== 'string' || !HEX.test(hex)) return null
  // Opacity only applies to six digits downstream, so expand #abc to #aabbcc.
  const full = hex.length === 4 ? '#' + [...hex.slice(1)].map((digit) => digit + digit).join('') : hex
  if (opacity === undefined) return { hex: full }
  return typeof opacity === 'number' && Number.isFinite(opacity) && opacity >= 0 && opacity <= 100 ? { hex: full, opacity } : { hex: full }
}

/** The Text block's size and color for an inline list. Unset values inherit. */
export function inlineStyle(props: { textSize?: unknown; textColor?: unknown }): { className?: string; style?: CSSProperties } {
  const className = typeof props.textSize === 'string' && Object.hasOwn(textSizeMap, props.textSize)
    ? textSizeMap[props.textSize] : undefined
  const color = colorValueToCSS(normalizeColor(props.textColor))
  return { ...(className ? { className } : {}), ...(color ? { style: { color } } : {}) }
}
