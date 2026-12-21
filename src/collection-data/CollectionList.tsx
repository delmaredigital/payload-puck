import type { ComponentConfig, Fields, Slot } from '@puckeditor/core'
import { Fragment, type ReactNode } from 'react'
import type { PuckIntegration } from '../config/merge.js'
import { isSafeUrl } from '../sanitize/values.js'
import { inlineDefaults, inlineFormat, inlineGaps, inlineStyle, type InlineFormat, type InlineStyleProps } from './inline.js'
import { ListControls } from './ListControls.js'
import { SHUFFLE } from './ordering.js'
import { DEFAULT_LIMIT } from './limits.js'
import type { CollectionQuery } from './expand.js'

export interface CollectionListProps extends Omit<CollectionQuery, 'parent'>, Partial<Omit<InlineFormat, 'locale'>>, InlineStyleProps {
  /** Render-only: the plugin's formatting locale, set when lists are expanded. */
  listLocale?: string
  layout?: string
  itemText?: string
  itemLink?: string
  showMore?: string
  initiallyVisible?: number
  perClick?: number
  moreLabel?: string
  moreVariant?: string
  morePlacement?: string
  content: Slot
  emptyText: string
  rows?: { content: Slot; text?: string; link?: string }[]
}

const Bare = ({ children }: { children?: ReactNode }) => <>{children}</>

export const listFields = {
  content: { type: 'slot' },
  rows: { type: 'array', visible: false, arrayFields: { content: { type: 'slot' }, text: { type: 'text' }, link: { type: 'text' } } },
} satisfies Pick<Fields<CollectionListProps>, 'content' | 'rows'>

const count = (value?: number) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 3

const listDefaults = {
  layout: 'blocks', itemText: '', itemLink: '', ...inlineDefaults,
  showMore: 'no', initiallyVisible: 3, perClick: 3, moreLabel: 'Show more', moreVariant: 'default', morePlacement: 'below',
  source: '', preset: 'all', limit: DEFAULT_LIMIT, order: 'default', emptyText: '', content: [],
}

// A host may already own the same component name. Only expand our block.
export const listBlock = Symbol('collection-data.list')
export const CollectionList: ComponentConfig<CollectionListProps> & { [listBlock]: true } = {
  [listBlock]: true,
  label: 'Collection List',
  fields: {
    source: { type: 'text' }, preset: { type: 'text' }, order: { type: 'text' },
    limit: { type: 'number' }, emptyText: { type: 'text' }, ...listFields,
  },
  defaultProps: listDefaults,
  render: (props) => {
    const { rows, emptyText, order, showMore, initiallyVisible, perClick, moreLabel, moreVariant, morePlacement } = props
    const inline = props.layout === 'inline' ? inlineFormat(props) : undefined
    if (!Array.isArray(rows)) return <></>
    // An inline list is a run of text: style it like a Text block, inheriting what is unset.
    const look = inline ? inlineStyle(props) : {}
    if (!rows.length) {
      if (typeof emptyText !== 'string' || !emptyText) return <></>
      return inline ? <span {...look}>{emptyText}</span> : <p>{emptyText}</p>
    }
    const labels = rows.map(({ text }) => typeof text === 'string' ? text : '')
    // A chosen color applies to linked titles too, not only the punctuation around them.
    const linkStyle = look.style?.color ? { color: 'inherit' } : undefined
    const items = rows.map(({ content: Content, link }, i) => {
      if (!inline) return <Fragment key={i}><Content as={Bare} /></Fragment>
      return link && isSafeUrl(link) ? <a key={i} href={link} style={linkStyle}>{labels[i]}</a> : <span key={i}>{labels[i]}</span>
    })
    const initial = showMore === 'yes' ? Math.min(count(initiallyVisible), items.length) : items.length
    if (initial === items.length && order !== SHUFFLE) {
      if (!inline) return <>{items}</>
      const gaps = inlineGaps(labels, inline)
      return <span {...look}>{inline.prefix}{items.map((item, i) =>
        <Fragment key={i}>{gaps[i]}{item}</Fragment>)}{inline.suffix}</span>
    }
    const controls = <ListControls inline={inline} labels={inline ? labels : undefined} key={[order === SHUFFLE, initial, items.length].join(':')} items={items} initial={initial}
      step={count(perClick)} shuffle={order === SHUFFLE} below={morePlacement !== 'item'}
      variant={typeof moreVariant === 'string' ? moreVariant : 'default'}
      label={typeof moreLabel === 'string' && moreLabel.trim() ? moreLabel : 'Show more'} />
    return inline && (look.className || look.style) ? <span {...look}>{controls}</span> : controls
  },
}

export function collectionDataPuck(): PuckIntegration {
  return {
    name: 'collection-data',
    components: { CollectionList },
    categories: { collections: { title: 'Collections', components: ['CollectionList'] } },
  }
}
