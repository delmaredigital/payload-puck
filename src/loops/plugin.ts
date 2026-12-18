/**
 * The Payload side of Loops. Server only.
 *
 * `loopsPlugin` records which collections and fields Loops may read, checks
 * that definition against the collections when Payload starts, and adds one
 * endpoint the editor uses for its preview: the records a Loop shows, which
 * the canvas fills the Loop's blocks with:
 *
 *   GET /api/puck-loops/rows?source=shows&preset=upcoming&limit=6
 *
 * With `&as=visitor` it reads as a visitor (published records, public fields):
 * the editor's Preview shows what the live page will.
 *
 * and one that lists each source's placeholders and sort fields, read from the
 * Payload config, as only the server knows which fields are dates:
 *
 *   GET /api/puck-loops/fields
 *
 * Both answer signed-in users only and are never cached; the first reads with
 * the user's access and never reads drafts. The public page does not use it: it gets
 * its records from `resolveLoops` while it renders on the server.
 */

import type { Config, Endpoint, Payload, Plugin } from 'payload'
import { definitionProblems, type LoopSources } from './sources.js'
import { describeLoopSources, loadRows, presetAndOrderProblems, sourceFields, type LoopFormatOptions } from './query.js'

export interface LoopsPluginOptions extends LoopFormatOptions {
  /** What Loops may read. Nothing else is offered. */
  sources: LoopSources
  /** Mount the editor's endpoints. Default `true`. */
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

function fieldsEndpoint(): Endpoint {
  return {
    path: '/puck-loops/fields',
    method: 'get',
    handler: async (req) => {
      if (!req.user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
      const { sources } = readLoopsConfig(req.payload)
      return Response.json({ sources: describeLoopSources(req.payload, sources) }, { headers: NO_STORE })
    },
  }
}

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
        order: params.get('order'),
        // The editor's Preview asks for what a visitor sees; the canvas reads with the user's access.
        user: params.get('as') === 'visitor' ? null : req.user,
        draft: false,
        ...format,
      })
      // What the canvas shows: the records the page would show, opted-in values only.
      return Response.json({ rows }, { headers: NO_STORE })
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
      endpoints: [...(incoming.endpoints ?? []), ...(endpoint ? [rowsEndpoint(), fieldsEndpoint()] : [])],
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
          const [problem] = presetAndOrderProblems(payload, slug, source)
          if (problem) throw new Error(`[payload-puck] loops: source "${slug}": ${problem}`)
        }
        await previousOnInit?.(payload)
      },
    }
  }
}
