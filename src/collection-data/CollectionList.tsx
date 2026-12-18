import type { ComponentConfig, Fields, Slot } from '@puckeditor/core'
import { Fragment, type ReactNode } from 'react'
import type { PuckIntegration } from '../config/merge.js'
import { ListControls } from './ListControls.js'
import { SHUFFLE } from './ordering.js'
import { DEFAULT_LIMIT } from './limits.js'
import type { CollectionQuery } from './expand.js'

export interface CollectionListProps extends Omit<CollectionQuery, 'parent'> {
  showMore?: string
  initiallyVisible?: number
  perClick?: number
  moreLabel?: string
  moreVariant?: string
  morePlacement?: string
  content: Slot
  emptyText: string
  rows?: { content: Slot }[]
}

const Bare = ({ children }: { children?: ReactNode }) => <>{children}</>

export const listFields = {
  content: { type: 'slot' },
  rows: { type: 'array', visible: false, arrayFields: { content: { type: 'slot' } } },
} satisfies Pick<Fields<CollectionListProps>, 'content' | 'rows'>

const count = (value?: number) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 3

const listDefaults = {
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
  render: ({ rows, emptyText, order, showMore, initiallyVisible, perClick, moreLabel, moreVariant, morePlacement }) => {
    if (!Array.isArray(rows)) return <></>
    if (!rows.length) return typeof emptyText === 'string' && emptyText ? <p>{emptyText}</p> : <></>
    const items = rows.map(({ content: Content }, i) => (
      <Fragment key={i}><Content as={Bare} /></Fragment>
    ))
    const initial = showMore === 'yes' ? Math.min(count(initiallyVisible), items.length) : items.length
    if (initial === items.length && order !== SHUFFLE) return <>{items}</>
    return <ListControls key={[order === SHUFFLE, initial, items.length].join(':')} items={items} initial={initial}
      step={count(perClick)} shuffle={order === SHUFFLE} below={morePlacement !== 'item'}
      variant={typeof moreVariant === 'string' ? moreVariant : 'default'}
      label={typeof moreLabel === 'string' && moreLabel.trim() ? moreLabel : 'Show more'} />
  },
}

export function collectionDataPuck(): PuckIntegration {
  return {
    name: 'collection-data',
    components: { CollectionList },
    categories: { collections: { title: 'Collections', components: ['CollectionList'] } },
  }
}
