/**
 * The Payload side of Loops. Server only.
 *
 * `loopsPlugin` records which collections and fields Loops may read, checks
 * that definition against the collections when Payload starts, and adds one
 * endpoint the editor uses for its preview: how many records a Loop shows, and
 * the first of them, which the canvas fills the Loop's blocks with:
 *
 *   GET /api/puck-loops/rows?source=shows&preset=upcoming&limit=6
 *
 * The endpoint answers signed-in users only, reads with their access, never
 * reads drafts and is never cached. The public page does not use it: it gets
 * its records from `resolveLoops` while it renders on the server.
 */

import type { Config, Endpoint, Payload, Plugin } from 'payload'
import { definitionProblems, type LoopSources } from './sources.js'
import { loadRows, sourceFields, type LoopFormatOptions } from './query.js'

export interface LoopsPluginOptions extends LoopFormatOptions {
  /** What Loops may read. Nothing else is offered. */
  sources: LoopSources
  /** Mount the editor's endpoint. Default `true`. */
  endpoint?: boolean
}

interface StoredLoopsConfig extends LoopFormatOptions {
  sources: LoopSources
}

const CUSTOM_KEY = 'payloadPuckLoops'

/** What `loopsPlugin` recorded. Throws if the plugin is not installed. */
export function readLoopsConfig(payload: Payload): StoredLoopsConfig {
  const stored = (payload.config.custom as Record<string, unknown> | undefined)?.[CUSTOM_KEY] as StoredLoopsConfig | undefined
  if (!stored) throw new Error('[payload-puck] loops: add loopsPlugin() to your Payload config before calling resolveLoops()')
  return stored
}

const NO_STORE = { 'Cache-Control': 'private, no-store' }

function rowsEndpoint(): Endpoint {
  return {
    path: '/puck-loops/rows',
    method: 'get',
    handler: async (req) => {
      if (!req.user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
      const { sources, ...format } = readLoopsConfig(req.payload)
      const params = req.searchParams
      const rows = await loadRows({
        payload: req.payload,
        sources,
        source: params.get('source') ?? '',
        preset: params.get('preset'),
        limit: params.get('limit'),
        user: req.user,
        draft: false,
        ...format,
      })
      // Only what the canvas shows: the count and one record.
      return Response.json({ count: rows.length, sample: rows[0] ?? null }, { headers: NO_STORE })
    },
  }
}

/** Lets Loops read the collections and fields in `sources`, and nothing else. */
export function loopsPlugin(options: LoopsPluginOptions): Plugin {
  const { sources, endpoint = true, ...format } = options
  const problems = definitionProblems(sources)
  if (problems.length) throw new Error(`[payload-puck] loops:\n- ${problems.join('\n- ')}`)

  return (incoming: Config): Config => {
    const stored: StoredLoopsConfig = { sources, ...format }
    const previousOnInit = incoming.onInit
    return {
      ...incoming,
      custom: { ...incoming.custom, [CUSTOM_KEY]: stored },
      endpoints: [...(incoming.endpoints ?? []), ...(endpoint ? [rowsEndpoint()] : [])],
      onInit: async (payload) => {
        // Fields are only flattened once Payload has started: check them here,
        // so a typo fails at start-up rather than on the first page view.
        for (const [slug, source] of Object.entries(sources)) {
          sourceFields(payload, slug, source)
          const all = new Map(payload.collections[slug as never].config.flattenedFields.map((field) => [field.name, field]))
          if (source.dateField && all.get(source.dateField)?.type !== 'date') {
            throw new Error(`[payload-puck] loops: source "${slug}": dateField "${source.dateField}" is not a date field`)
          }
          if (source.link && !all.has(source.link.field)) {
            throw new Error(`[payload-puck] loops: source "${slug}": link field "${source.link.field}" does not exist`)
          }
        }
        await previousOnInit?.(payload)
      },
    }
  }
}
