import type { Data } from '@puckeditor/core'
import type { CollectionSlug, Endpoint } from 'payload'
import { checkEditor, errorResponse, NO_STORE } from '../utils/editorGate.js'
import { documentId } from '../utils/documentId.js'
import { configuredLocale } from '../utils/locale.js'
import { RESOLVE_PATH } from './registry.js'
import { PuckIntegrationError, resolvePuckData } from './resolve.js'
import type { ResolvePage } from './types.js'

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** Prepares the page an editor is working on, for Preview, exactly as the site does for visitors. */
export function resolveEndpoint(): Endpoint {
  return {
    path: RESOLVE_PATH,
    method: 'post',
    handler: async (req) => {
      const denied = await checkEditor(req)
      if (denied) return denied
      const { payload } = req
      const body: unknown = await req.json?.().catch(() => null)
      if (!isRecord(body) || !isRecord(body.data) || !Array.isArray(body.data.content)) return errorResponse(400, 'Invalid page')
      const locale = configuredLocale(payload, body.locale)
      if (body.locale !== undefined && payload.config.localization && !locale) return errorResponse(400, 'Unknown content locale')

      let page: ResolvePage | undefined
      if (body.page !== undefined) {
        const collections = (payload.config.custom as { puck?: { collections?: string[] } } | undefined)?.puck?.collections ?? []
        const { collection, id } = isRecord(body.page) ? body.page : {}
        const known = typeof collection === 'string' && collections.includes(collection) ? collection : undefined
        const stored = known && (typeof id === 'string' || typeof id === 'number') ? await documentId(payload, known, id) : null
        // The editor opens a page with the same read.
        const found = known && stored !== null && await payload.findByID({
          collection: known as CollectionSlug, id: stored, draft: true, depth: 0, select: {}, locale: locale as never, req, overrideAccess: false, disableErrors: true,
        })
        if (!known || stored === null || !found) return errorResponse(404, 'Unknown page')
        page = { collection: known, id: stored }
      }
      try {
        const data = await resolvePuckData(body.data as unknown as Data, { payload, locale, page })
        return Response.json({ data }, { headers: NO_STORE })
      } catch (error) {
        payload.logger.error({ err: error }, '[payload-puck] Preview could not prepare the page')
        return errorResponse(500, 'Could not prepare the page', error instanceof PuckIntegrationError ? { integration: error.integration } : undefined)
      }
    },
  }
}
