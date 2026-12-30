import type { Config, Data } from '@puckeditor/core'
import type { Payload } from 'payload'
import { isFinished, markFinished } from '../integrations/finished.js'
import { planCollectionData } from './expand.js'
import { readCollectionDataConfig } from './plugin.js'
import { loadBatch, sourceFields } from './query.js'
import type { RequestUser } from './sources.js'

export interface ResolveCollectionDataOptions {
  payload: Payload
  /** The same composed config passed to PageRenderer. */
  config: Config
  /** Payload's content locale, independent of date/number formatting. */
  contentLocale?: string
  /** Authenticated route previews only. Never cache a personalized result. */
  preview?: { user: RequestUser; draft?: boolean }
  /** Public renders only. Includes empty lists and the uploads/relationships they display. */
  onDependencies?: (slugs: string[]) => void
  now?: Date
}

/**
 * Return a render-only copy. Save the original template, never this result.
 * `resolvePuckData` does this too, together with the site's other integrations.
 */
export async function resolveCollectionData<T extends Data>(data: T, options: ResolveCollectionDataOptions): Promise<T> {
  // Its lists hold their records already. Expanding them again would leave them empty.
  if (isFinished(data, 'collection-data')) return data
  return markFinished(await expandCollectionData(data, options), ['collection-data'])
}

export async function expandCollectionData<T extends Data>(data: T, options: ResolveCollectionDataOptions): Promise<T> {
  const { payload, config, contentLocale, preview, now = new Date() } = options
  if (preview && !preview.user) throw new Error('Collection previews require a signed-in user.')
  const { sources, ...format } = readCollectionDataConfig(payload)
  const plan = planCollectionData(data, config, format.limits)
  if (!preview && options.onDependencies) {
    const slugs = new Set<string>()
    for (const slug of new Set(plan.queries.map(({ source }) => source))) {
      if (!Object.hasOwn(sources, slug)) continue
      slugs.add(slug)
      for (const field of sourceFields(payload, slug, sources[slug]).values()) {
        if ((field.type === 'upload' || field.type === 'relationship') && typeof field.relationTo === 'string') {
          slugs.add(field.relationTo)
        }
      }
    }
    options.onDependencies([...slugs])
  }
  const results = await loadBatch(plan.queries, {
    ...format,
    payload,
    sources,
    now,
    contentLocale,
    user: preview?.user ?? null,
    draft: !!preview?.draft,
  }, preview ? 'preview' : 'public')
  return plan.expand(results, { locale: format.locale })
}
