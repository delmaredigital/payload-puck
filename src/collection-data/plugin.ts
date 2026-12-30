import { collectionLimits, MAX_QUERIES, type CollectionDataLimits } from './limits.js'
import type { CollectionQuery } from './expand.js'
import type { Config, Endpoint, Payload, Plugin } from 'payload'
import { addServerIntegration } from '../integrations/registry.js'
import { checkEditor, errorResponse, NO_STORE } from '../utils/editorGate.js'
import { definitionProblems, type CollectionSources } from './sources.js'
import { withinBudget, describeCollectionSources, loadBatch, presetAndOrderProblems, sourceFields, type CollectionFormatOptions } from './query.js'

export interface CollectionDataPluginOptions extends CollectionFormatOptions {
  /** What lists may read. Nothing else is offered. */
  sources: CollectionSources
  limits?: CollectionDataLimits
  /** Mount the editor's endpoints. Default `true`. */
  endpoint?: boolean
}

interface StoredCollectionDataConfig extends CollectionFormatOptions {
  limits: ReturnType<typeof collectionLimits>
  sources: CollectionSources
}

const CUSTOM_KEY = 'payloadPuckCollectionData'

/** What `createCollectionDataPlugin` recorded. Throws if the plugin is not installed. */
export function readCollectionDataConfig(payload: Payload): StoredCollectionDataConfig {
  const stored = (payload.config.custom as Record<string, unknown> | undefined)?.[CUSTOM_KEY] as StoredCollectionDataConfig | undefined
  if (!stored) throw new Error('[payload-puck] collection-data: add createCollectionDataPlugin() to your Payload config before calling resolveCollectionData()')
  return stored
}

function fieldsEndpoint(): Endpoint {
  return {
    path: '/puck-collection-data/fields',
    method: 'get',
    handler: async (req) => {
      const denied = await checkEditor(req)
      if (denied) return denied
      const { sources, limits, locale } = readCollectionDataConfig(req.payload)
      return Response.json({ sources: describeCollectionSources(req.payload, sources, limits), limits, locale }, { headers: NO_STORE })
    },
  }
}

function validQueries(queries: unknown, limits: StoredCollectionDataConfig['limits']): queries is CollectionQuery[] {
  return Array.isArray(queries) && queries.length <= MAX_QUERIES && queries.every((q) =>
    q && [q.source, q.preset, q.order].every((v) => typeof v === 'string' && v.length > 0 && v.length <= 256)
  ) && withinBudget(queries, limits)
}

function rowsEndpoint(): Endpoint {
  return {
    path: '/puck-collection-data/rows',
    method: 'post',
    handler: async (req) => {
      const denied = await checkEditor(req)
      if (denied) return denied
      const body = await req.json?.().catch(() => null)
      const config = readCollectionDataConfig(req.payload)
      if (!body || !validQueries(body.queries, config.limits) || !['editor', 'visitor'].includes(body.as)) {
        return errorResponse(400, 'Invalid collection queries')
      }
      const { localization } = req.payload.config
      const contentLocale = localization ? body.contentLocale ?? req.locale : undefined
      if (contentLocale !== undefined && localization && !localization.localeCodes.includes(contentLocale)) {
        return errorResponse(400, 'Unknown content locale')
      }
      const rows = await loadBatch(body.queries, {
        ...config,
        payload: req.payload,
        contentLocale,
        user: body.as === 'editor' ? req.user : null,
        draft: false,
      }, 'preview')
      return Response.json({ rows }, { headers: NO_STORE })
    },
  }
}

/** Lets lists read the collections and fields in `sources`, and nothing else. */
export function createCollectionDataPlugin(options: CollectionDataPluginOptions): Plugin {
  const { sources, endpoint = true, limits: overrides, ...format } = options
  const limits = collectionLimits(overrides)
  const problems = definitionProblems(sources)
  if (problems.length) throw new Error(`[payload-puck] collection-data:\n- ${problems.join('\n- ')}`)

  return (incoming: Config): Config => {
    const stored: StoredCollectionDataConfig = { sources, limits, ...format }
    const previousOnInit = incoming.onInit
    // Fills in lists for `resolvePuckData`, on the site and in Preview.
    const config = addServerIntegration(incoming, {
      name: 'collection-data',
      blocks: ['CollectionList'],
      phase: 'expand',
      resolve: async (data, { payload, config, locale, user, draft, dependsOn }) => {
        const { expandCollectionData } = await import('./resolve.js')
        return expandCollectionData(data, {
          payload, config, contentLocale: locale, onDependencies: (slugs) => dependsOn(...slugs), ...(user ? { preview: { user, draft } } : {}),
        })
      },
    })
    return {
      ...config,
      custom: { ...config.custom, [CUSTOM_KEY]: stored },
      endpoints: [...(incoming.endpoints ?? []), ...(endpoint ? [rowsEndpoint(), fieldsEndpoint()] : [])],
      onInit: async (payload) => {
        // Fields are only flattened once Payload has started: check them here,
        // so a typo fails at start-up rather than on the first page view.
        for (const [slug, source] of Object.entries(sources)) {
          sourceFields(payload, slug, source)
          const all = new Map(payload.collections[slug as never].config.flattenedFields.map((field) => [field.name, field]))
          if (source.link && !all.has(source.link.field)) {
            throw new Error(`[payload-puck] collection-data: source "${slug}": link field "${source.link.field}" does not exist`)
          }
          const [problem] = presetAndOrderProblems(payload, slug, source)
          if (problem) throw new Error(`[payload-puck] collection-data: source "${slug}": ${problem}`)
        }
        await previousOnInit?.(payload)
      },
    }
  }
}
