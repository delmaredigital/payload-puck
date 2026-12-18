import type { Config, Data } from '@puckeditor/core'
import type { Payload, TypedUser } from 'payload'
import { planCollectionData } from './expand.js'
import { readCollectionDataConfig } from './plugin.js'
import { loadBatch } from './query.js'

export interface ResolveCollectionDataOptions {
  payload: Payload
  /** The same composed config passed to PageRenderer. */
  config: Config
  /** Payload's content locale, independent of date/number formatting. */
  contentLocale?: string
  /** Authenticated route previews only. Never cache a personalized result. */
  preview?: { user: TypedUser; draft?: boolean }
  now?: Date
}

/** Return a render-only copy. Save the original template, never this result. */
export async function resolveCollectionData<T extends Data>(data: T, options: ResolveCollectionDataOptions): Promise<T> {
  const { payload, config, contentLocale, preview, now = new Date() } = options
  if (preview && !preview.user) throw new Error('Collection previews require a signed-in user.')
  const { sources, ...format } = readCollectionDataConfig(payload)
  const plan = planCollectionData(data, config)
  const results = await loadBatch(plan.queries, {
    ...format,
    payload,
    sources,
    now,
    contentLocale,
    user: preview?.user ?? null,
    draft: !!preview?.draft,
  }, preview ? 'preview' : 'public')
  return plan.expand(results)
}
