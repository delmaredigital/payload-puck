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
 * The text to place before each of `count` items, in display order. "and" and
 * "or" come from the site's language: "A, B and C", or "A, B und C" in German.
 */
export function inlineGaps(count: number, format: InlineFormat): string[] {
  const plain = () => Array.from({ length: count }, (_, i) => i ? format.separator : '')
  if (format.join === 'separator' || count < 2) return plain()
  try {
    const list = new Intl.ListFormat(format.locale || 'en-US', { type: format.join === 'or' ? 'disjunction' : 'conjunction' })
    const gaps: string[] = []
    let pending = ''
    for (const part of list.formatToParts(Array.from({ length: count }, (_, i) => String(i)))) {
      if (part.type === 'element') {
        gaps.push(pending)
        pending = ''
      } else pending += part.value
    }
    return gaps.length === count ? gaps : plain()
  } catch {
    // An unknown locale falls back to the separator rather than failing the page.
    return plain()
  }
}

/** The Text block's size and color for an inline list. Unset values inherit. */
export function inlineStyle(props: InlineStyleProps): { className?: string; style?: CSSProperties } {
  const className = typeof props.textSize === 'string' && Object.hasOwn(textSizeMap, props.textSize)
    ? textSizeMap[props.textSize] : undefined
  const color = colorValueToCSS(props.textColor)
  return { ...(className ? { className } : {}), ...(color ? { style: { color } } : {}) }
}
