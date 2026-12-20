/** Optional server-side collection integration. Import editor controls from /collection-data/editor. */
export { defineCollectionSources } from './sources.js'
export type {
  CollectionSources,
  CollectionSource,
  CollectionField,
  CollectionDateFormat,
  CollectionPreset,
  CollectionOrder,
} from './sources.js'
export type { CollectionDataLimits } from './limits.js'
export type { CollectionBindings } from '../config/bindings.js'
export { createCollectionDataPlugin, type CollectionDataPluginOptions } from './plugin.js'
export { resolveCollectionData, type ResolveCollectionDataOptions } from './resolve.js'
