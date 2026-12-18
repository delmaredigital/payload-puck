import type { Config } from 'payload'
import { createCollectionDataPlugin } from '@delmaredigital/payload-puck/collection-data'
import { Shows, Stages } from './Shows'
import { collectionSources } from './sources'

// Merge into your buildConfig({...}) next to createPuckPlugin(). Shows uploads
// to a `media` collection, which you need as well.
export const collectionConfig = {
  collections: [Stages, Shows],
  plugins: [createCollectionDataPlugin({ sources: collectionSources, locale: 'en-US' })],
} satisfies Pick<Config, 'collections' | 'plugins'>
