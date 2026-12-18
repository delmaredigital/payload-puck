// Optional Next.js 16 example for sites with cacheComponents enabled.
// Use only for public data. Keep authenticated previews outside this cache.
import { cacheLife, cacheTag, revalidateTag } from 'next/cache'
import { getPayload, type CollectionAfterChangeHook, type CollectionAfterDeleteHook } from 'payload'
import config from '@payload-config'
import type { Data } from '@puckeditor/core'
import { resolveCollectionData } from '@delmaredigital/payload-puck/collection-data'
import { renderConfig } from './render-config'

const tag = (slug: string) => 'puck-list-' + slug

export async function cachedPublicLists(template: Data, contentLocale: string) {
  'use cache'
  cacheLife('minutes')
  return resolveCollectionData(template, {
    payload: await getPayload({ config }),
    config: renderConfig,
    contentLocale,
    onDependencies: (slugs) => { for (const slug of slugs) cacheTag(tag(slug)) },
  })
}

// Register these on each source and related collection when changes go
// through a Next.js Route Handler. For separate workers, invalidate through
// your own authenticated webhook after the database transaction commits.
export const listsChanged: CollectionAfterChangeHook = ({ collection, doc }) => {
  revalidateTag(tag(collection.slug), { expire: 0 })
  return doc
}
export const listsDeleted: CollectionAfterDeleteHook = ({ collection, doc }) => {
  revalidateTag(tag(collection.slug), { expire: 0 })
  return doc
}
