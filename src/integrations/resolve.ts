import type { Config, Data } from '@puckeditor/core'
import { Forbidden, type Payload, type Where } from 'payload'
import { configuredLocale } from '../utils/locale.js'
import { hasBlock } from './blocks.js'
import { markFilled, refuseFilled } from './finished.js'
import { serverIntegrations, storedRenderConfig } from './registry.js'
import type { PuckResolveContext, PuckServerIntegration, ResolvePage, ResolveUser } from './types.js'

export interface ResolvePuckDataOptions {
  payload: Payload
  /** The config passed to `PageRenderer`. Default: the plugin's `renderConfig`. */
  config?: Config
  /** The language of the page. */
  locale?: string
  /** Which page this is, for blocks that need to know, such as a menu that marks it. */
  page?: ResolvePage
  /**
   * For your site's own draft view: reads as this user. Never cache the result.
   * Without it the page is prepared for visitors.
   */
  preview?: { user: ResolveUser; draft?: boolean }
  /** For cache tags: the collections the page was filled from. Not called for a `preview`. */
  onDependencies?: (collections: string[]) => void
}

/** An integration could not fill in the page. `cause` is its own error. */
export class PuckIntegrationError extends Error {
  override readonly name = 'PuckIntegrationError'
  constructor(readonly integration: string, cause: unknown) {
    super(`[payload-puck] The integration "${integration}" could not fill in the page: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
  }
}

function readerFind(payload: Payload, { user, draft, locale }: Pick<PuckResolveContext, 'user' | 'draft' | 'locale'>, dependsOn: PuckResolveContext['dependsOn']): PuckResolveContext['find'] {
  return async ({ collection, where, sort, limit, page, pagination, select, locale: other }) => {
    dependsOn(collection)
    // Not `all` either: the published filter below holds for one language at a time.
    if (other !== undefined && payload.config.localization && !configuredLocale(payload, other)) {
      throw new Error(`This site has no language "${other}". \`find\` reads one language at a time.`)
    }
    const versions = payload.collections[collection]?.config.versions
    // A draft that was never published is in the collection like any other document.
    const published: Where[] = !draft && versions && versions.drafts ? [{ _status: { equals: 'published' } }] : []
    const conditions = [...published, ...(where ? [where] : [])]
    try {
      return await payload.find({
        collection, sort, limit, page, pagination,
        select: select as never,
        where: conditions.length ? { and: conditions } : undefined,
        locale: (configuredLocale(payload, other) ?? locale) as never,
        depth: 0,
        overrideAccess: false,
        user,
        draft,
      }) as never
    } catch (error) {
      if (!(error instanceof Forbidden)) throw error
      return {
        docs: [], totalDocs: 0, limit: limit ?? 0, totalPages: 1, page: 1, pagingCounter: 1,
        hasPrevPage: false, hasNextPage: false, prevPage: null, nextPage: null,
      }
    }
  }
}

/**
 * Fills in a page's blocks with every integration the site has, before it is
 * rendered. The editor's Preview does the same. Returns a copy that is only for
 * rendering: never save it.
 */
export async function resolvePuckData<T extends Data | null | undefined>(data: T, options: ResolvePuckDataOptions): Promise<T> {
  const { payload, preview } = options
  if (preview && !preview.user) throw new Error('[payload-puck] A draft view needs a signed-in user.')
  if (!data) return data
  refuseFilled(data, 'resolvePuckData')

  const listed = serverIntegrations(payload)
  const applies = (page: Data, { blocks }: PuckServerIntegration) => !blocks || hasBlock(page, blocks)
  const collections = new Set<string>()
  let output: Data = data
  if (listed.some((integration) => applies(data, integration))) {
    const config = options.config ?? await storedRenderConfig(payload)?.()
    if (!config) throw new Error('[payload-puck] resolvePuckData needs the config the page is rendered with: pass `config`, or set `renderConfig` in createPuckPlugin()')
    const dependsOn = (...slugs: string[]) => { for (const slug of slugs) collections.add(slug) }
    const reader = { user: preview?.user ?? null, draft: !!preview?.draft, locale: configuredLocale(payload, options.locale) }
    const context: PuckResolveContext = { payload, config, page: options.page, ...reader, find: readerFind(payload, reader, dependsOn), dependsOn }
    // `data` can come from a cache. An integration that changes it in place must not change it there.
    output = structuredClone(data)
    for (const integration of listed) {
      // Looked at again each time: the one before can have copied or removed blocks.
      if (!applies(output, integration)) continue
      try {
        output = await integration.resolve(output, context)
        if (!output || typeof output !== 'object') throw new Error('It returned no page.')
      } catch (error) {
        throw new PuckIntegrationError(integration.name, error)
      }
    }
    markFilled(output)
  }
  if (!preview) options.onDependencies?.([...collections])
  return output as T
}
