import type { ComponentConfig, Fields, Slot } from '@puckeditor/core'
import { Fragment, type ReactNode } from 'react'
import type { PuckIntegration } from '../config/merge.js'
import { DEFAULT_LIMIT } from './limits.js'
import type { CollectionQuery } from './expand.js'

export interface CollectionListProps extends CollectionQuery {
  content: Slot
  emptyText: string
  rows?: { content: Slot }[]
}

const Bare = ({ children }: { children?: ReactNode }) => <>{children}</>

export const listFields = {
  content: { type: 'slot', disallow: ['CollectionList'] },
  rows: { type: 'array', visible: false, arrayFields: { content: { type: 'slot' } } },
} satisfies Pick<Fields<CollectionListProps>, 'content' | 'rows'>

const listDefaults = {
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
  render: ({ rows, emptyText }) => {
    if (!Array.isArray(rows)) return <></>
    if (!rows.length) return emptyText ? <p>{emptyText}</p> : <></>
    return <>{rows.map(({ content: Content }, i) => (
      <Fragment key={i}><Content as={Bare} /></Fragment>
    ))}</>
  },
}

export function collectionDataPuck(): PuckIntegration {
  return {
    name: 'collection-data',
    components: { CollectionList },
    categories: { collections: { title: 'Collections', components: ['CollectionList'] } },
  }
}
