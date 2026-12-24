import { NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'
import type { Payload, PayloadRequest } from 'payload'
import type {
  PuckApiRoutesConfig,
  PuckApiRouteWithIdHandlers,
  UpdatePageBody,
  RouteHandlerWithIdContext,
} from './types.js'
import { mapRootPropsToPayloadFields, deepMerge } from './utils/mapRootProps.js'
import {
  createAccessResolver,
  accessMisconfigurationResponse,
} from './utils/access.js'
import type { PayloadAccessArgs } from './utils/access.js'
import { resolveLocaleFromNextRequest } from '../utils/locale.js'
import { documentId, typedId } from '../utils/documentId.js'
import { payloadErrorResponse } from '../utils/payloadErrors.js'
import { isLive, languageOf, mayBePublished, ownTransaction, readAllLanguages } from './utils/liveDocument.js'
import { mayChangeLivePage } from './utils/publishPermission.js'
import { keepHomepage, takeOffline } from './utils/unpublish.js'
import { collectionHasDrafts, requireHomepageLanguages, unsetHomepageAs } from '../plugin/hooks/isHomepageUnique.js'

/**
 * Create API route handlers for /api/puck/pages/[id]
 *
 * Provides GET (fetch page), PATCH (update page), and DELETE (delete page)
 * handlers with configurable authentication and authorization.
 *
 * @example
 * ```typescript
 * // src/app/api/puck/pages/[id]/route.ts
 * import { createPuckApiRoutesWithId } from '@delmaredigital/payload-puck/api'
 * import config from '@payload-config'
 *
 * export const { GET, PATCH, DELETE } = createPuckApiRoutesWithId({
 *   collection: 'pages',
 *   payloadConfig: config,
 *   auth: {
 *     authenticate: async (request) => {
 *       const session = await getSession(request)
 *       if (!session?.user) return { authenticated: false }
 *       return { authenticated: true, user: session.user }
 *     },
 *     canPublish: async (user) => {
 *       return { allowed: user.role === 'admin' }
 *     },
 *   },
 *   rootPropsMapping: [
 *     { from: 'customField', to: 'customPayloadField' },
 *   ],
 * })
 * ```
 */
export function createPuckApiRoutesWithId(
  routeConfig: PuckApiRoutesConfig
): PuckApiRouteWithIdHandlers {
  const {
    collection = 'pages',
    payloadConfig,
    auth,
    rootPropsMapping,
    onError,
  } = routeConfig

  // Resolves { overrideAccess, user } for every Payload call below. Built once
  // so the opt-out warning is logged per factory, not per request.
  const resolveAccess = createAccessResolver(routeConfig)

  /**
   * GET /api/puck/pages/[id]
   * Fetch a single page by ID
   */
  async function GET(
    request: NextRequest,
    context: RouteHandlerWithIdContext
  ): Promise<Response> {
    try {
      // Get page ID from params
      const params = await context.params

      if (!params.id) {
        return NextResponse.json(
          { error: 'Page ID is required' },
          { status: 400 }
        )
      }

      // Authenticate
      const authResult = await auth.authenticate(request)
      if (!authResult.authenticated || !authResult.user) {
        return NextResponse.json(
          { error: authResult.error || 'Unauthorized' },
          { status: 401 }
        )
      }

      // Get Payload instance with provided config
      const config = await payloadConfig
      const payload = await getPayload({ config })

      // Before any hook, so that they judge the page that is read and written
      const id = await documentId(payload, collection, params.id)
      if (id === null) {
        return NextResponse.json({ error: 'Page not found' }, { status: 404 })
      }

      // Check view permission
      if (auth.canView) {
        const permission = await auth.canView(authResult.user, String(id))
        if (!permission.allowed) {
          return NextResponse.json(
            { error: permission.error || 'Forbidden' },
            { status: 403 }
          )
        }
      }

      // Check if caller wants draft or published version
      // Default to draft=true for editor use (load latest draft)
      const url = new URL(request.url)
      const wantsDraft = url.searchParams.get('draft') !== 'false'
      const locale = resolveLocaleFromNextRequest(payload, request)

      const access = await resolveAccess(authResult, request)

      const page = await payload.findByID({
        collection,
        ...access(),
        id,
        draft: wantsDraft, // Load draft version by default for editing
        ...(locale && { locale }),
      })

      if (!page) {
        return NextResponse.json({ error: 'Page not found' }, { status: 404 })
      }

      // The newest draft does not say whether an older version is public
      const published = (page as { _status?: unknown })._status === 'published' || (await isLive(payload, access, collection, id))
      return NextResponse.json({ doc: page, published })
    } catch (error) {
      const params = await context.params
      if (onError) {
        onError(error, { operation: 'read', request, pageId: params.id })
      }
      const misconfigured = accessMisconfigurationResponse(error)
      if (misconfigured) return misconfigured
      console.error('Error fetching page:', error)
      // An access denial is a 403, not a server fault. Mapping it keeps the
      // access-control layer visible to clients and out of error monitoring.
      const mapped = payloadErrorResponse(error)
      if (mapped) return mapped

      return NextResponse.json(
        { error: 'Failed to fetch page' },
        { status: 500 }
      )
    }
  }

  /**
   * PATCH /api/puck/pages/[id]
   * Update a page with Puck data
   *
   * Request Body:
   * - puckData?: PuckData - Full Puck editor data
   * - title?: string - Override title (also synced from root.props)
   * - slug?: string - Override slug (also synced from root.props)
   * - status?: 'draft' | 'published' - Publishing status, of the request's language if
   *   the collection keeps one per language. Without it a public page stays public: the
   *   change goes live, or into the newer draft if there is one.
   * - unpublish?: boolean - Take the live page offline, in every language
   *
   * The content language is `?locale=`, as in Payload's REST API.
   *
   * Root props from puckData are automatically synced to Payload fields
   * based on the configured mappings.
   */
  async function PATCH(
    request: NextRequest,
    context: RouteHandlerWithIdContext
  ): Promise<Response> {
    try {
      // Get page ID from params
      const params = await context.params

      if (!params.id) {
        return NextResponse.json(
          { error: 'Page ID is required' },
          { status: 400 }
        )
      }

      // Authenticate
      const authResult = await auth.authenticate(request)
      if (!authResult.authenticated || !authResult.user) {
        return NextResponse.json(
          { error: authResult.error || 'Unauthorized' },
          { status: 401 }
        )
      }

      // Get Payload instance with provided config
      const config = await payloadConfig
      const payload = await getPayload({ config })

      // Before any hook, so that they judge the page that is read and written
      const id = await documentId(payload, collection, params.id)
      if (id === null) {
        return NextResponse.json({ error: 'Page not found' }, { status: 404 })
      }

      // Check edit permission
      if (auth.canEdit) {
        const permission = await auth.canEdit(authResult.user, String(id))
        if (!permission.allowed) {
          return NextResponse.json(
            { error: permission.error || 'Forbidden' },
            { status: 403 }
          )
        }
      }

      // Parse request body
      const body = (await request.json()) as UpdatePageBody
      const { puckData, title, slug, status: statusField, _status, unpublish, draft: draftField, _locale, isHomepage, swapHomepage, folder, pageSegment } = body
      // Accept both `status` and `_status` (editor sends `_status` per Payload convention)
      const requestedStatus = statusField || _status
      // Unpublishing writes the live document, so it is never a draft save
      const unpublishing = unpublish === true && requestedStatus !== 'published'
      const status = unpublishing ? 'draft' : requestedStatus
      const draft = unpublishing ? false : draftField

      // Check publish permission only if explicitly publishing
      if (status === 'published') {
        const canPublish = auth.canPublish || auth.canEdit
        if (canPublish) {
          const permission = await canPublish(authResult.user, String(id))
          if (!permission.allowed) {
            return NextResponse.json(
              { error: permission.error || 'Not authorized to publish pages' },
              { status: 403 }
            )
          }
        }
      }

      const locale = resolveLocaleFromNextRequest(payload, request, _locale)

      const access = await resolveAccess(authResult, request)

      const collectionConfig = payload.collections?.[collection]?.config
      const hasDrafts = collectionHasDrafts(collectionConfig)

      if (unpublish === true && unpublishing && !hasDrafts) {
        return NextResponse.json(
          { error: 'This collection has no drafts, so its pages are always public. Delete the page to take it offline.' },
          { status: 400 }
        )
      }

      const mayChangeLive = (pageId: string | number) =>
        mayChangeLivePage({ auth, user: authResult.user!, payload, access, collection, id: pageId, locale, canEditAsked: pageId === id })

      // Without `draft: true` this writes the live page, whatever status it asks for,
      // or none. On a public page that changes what visitors see, so it needs the
      // same permission as publishing.
      const writesLive = hasDrafts && status !== 'published' && draft !== true
      const live = writesLive
        ? await readAllLanguages(payload, access, { collection, id, draft: false, disableErrors: true })
        : null
      const isPublic = writesLive && mayBePublished(live)
      if (isPublic || unpublishing) {
        const permission = await mayChangeLive(id)
        if (!permission.allowed) {
          return NextResponse.json(
            { error: permission.error || 'Not authorized to change a published page' },
            { status: 403 }
          )
        }
      }
      const takesOffline = unpublishing || (isPublic && status === 'draft')
      // `status` belongs to the language of the request where each has its own, as in
      // Payload's API. `unpublish` is about the page, so it covers all of them.
      const language = languageOf(payload, locale)
      const onlyLanguage = !unpublishing && typeof live?._status === 'object' ? language : undefined

      // With no status, Payload writes the newest version over the live page, status
      // included. If that is an unfinished draft, the change is saved in the draft:
      // nobody asked to publish the draft or to take the page offline.
      let joinsDraft = false
      if (isPublic && !status) {
        const newest = await payload.findByID({
          collection, ...access(), id, draft: true, depth: 0, ...(locale && { locale }), disableErrors: true,
        }) as Record<string, unknown> | null
        joinsDraft = newest?._status !== 'published'
      }

      // Only a page that visitors can open may take over as the homepage. A draft
      // save, or a page going offline, would leave the site without one.
      const isSwap =
        swapHomepage === true && isHomepage === true && (!hasDrafts || status === 'published' || (isPublic && !takesOffline && !joinsDraft))

      const previousHomepages: (string | number)[] = []
      if (isSwap) {
        const existingHomepage = await payload.find({
          collection,
          ...access(),
          where: {
            and: [
              { isHomepage: { equals: true } },
              { id: { not_equals: id } },
            ],
          },
          pagination: false,
          depth: 0,
          ...(locale && { locale }),
        })
        previousHomepages.push(...existingHomepage.docs.map((doc) => typedId(payload, collection, String(doc.id)) ?? doc.id))
        // The swap changes that page for visitors too. Ask before anything is written.
        for (const homepageId of previousHomepages) {
          const permission = await mayChangeLive(homepageId)
          if (!permission.allowed) {
            return NextResponse.json(
              { error: permission.error || 'Not authorized to change the current homepage' },
              { status: 403 }
            )
          }
        }
      }

      // Extract root props from puckData for syncing to Payload fields
      const rootProps =
        (puckData?.root as { props?: Record<string, unknown> })?.props || {}

      // Build update data starting with editorVersion
      const updateData: Record<string, unknown> = {
        editorVersion: 'puck',
      }

      // Add puckData if provided
      if (puckData) {
        updateData.puckData = puckData
      }

      // Map root.props to Payload fields
      const mappedFields = mapRootPropsToPayloadFields(rootProps, rootPropsMapping)

      // Merge mapped fields into update data (deep merge for nested objects)
      deepMerge(updateData, mappedFields)

      // Explicit title/slug override the mapped values
      if (title !== undefined) {
        updateData.title = title
      }
      if (slug !== undefined) {
        updateData.slug = slug
      }

      // Homepage flag: explicit isHomepage overrides the mapped value
      if (isHomepage !== undefined) {
        updateData.isHomepage = isHomepage
      }

      // Page-tree integration: explicit folder/pageSegment override the mapped values
      if (folder !== undefined) {
        updateData.folder = folder
      }
      if (pageSegment !== undefined) {
        updateData.pageSegment = pageSegment
      }

      if (takesOffline) {
        keepHomepage(updateData, live, collectionConfig, language)
      }

      // A live write without a status must not publish a page that is offline
      if (status) {
        updateData._status = status
      } else if (writesLive && !isPublic) {
        updateData._status = 'draft'
      }

      const { transaction, transactionID } = ownTransaction(payload, access)

      if (takesOffline) {
        // Not a change of editor: a legacy page that goes offline stays legacy
        if (!puckData) delete updateData.editorVersion
        const doc = await takeOffline({ payload, transaction, collection, id, data: updateData, locale, onlyLanguage })
        return NextResponse.json({ doc })
      }

      // Call payload.update with draft parameter for Payload's versions.drafts system
      // When _status is set to 'published', the document is published regardless of draft param
      // When draft=true and no _status set, saves without publishing
      // When draft=false or omitted, updates the main collection
      const save = (access: () => PayloadAccessArgs) =>
        payload.update({
          collection,
          ...access(),
          id,
          data: updateData,
          ...(locale && { locale }),
          context: { ...(locale && { locale }), ...(isSwap && { replacesHomepages: { collection, id, pages: previousHomepages } }) },
          // Only pass draft: true when explicitly saving as draft (not publishing)
          // When publishing (_status: 'published'), we omit the draft option entirely
          // to let Payload handle it correctly
          ...((joinsDraft || (draft === true && status !== 'published')) && { draft: true }),
        })

      // In a transaction the previous homepage is unset first, as the caller: a second
      // swap at the same moment waits for that row, and the uniqueness hook then refuses
      // it. Without one this page is saved first, so that the site still has a homepage
      // if the second write fails. The hook also refuses a homepage this user cannot see.
      const updatedPage = previousHomepages.length
        ? await transaction(async (access) => {
            const { localization } = payload.config
            const publishing = status === 'published' && localization ? locale ?? localization.defaultLocale : undefined
            await requireHomepageLanguages(access, payload, collection, id, previousHomepages, publishing)
            const unsetPrevious = async () => {
              for (const homepageId of previousHomepages) {
                await unsetHomepageAs(access, payload, collection, homepageId, locale)
              }
            }
            const canUndo = Boolean(transactionID())
            if (canUndo) await unsetPrevious()
            const saved = await save(access)
            if (!canUndo) await unsetPrevious()
            return saved
          })
        : await save(access)

      return NextResponse.json({ doc: updatedPage })
    } catch (error) {
      const params = await context.params
      if (onError) {
        onError(error, { operation: 'update', request, pageId: params.id })
      }
      const misconfigured = accessMisconfigurationResponse(error)
      if (misconfigured) return misconfigured
      console.error('Error updating page:', error)

      // Handle Payload validation errors gracefully
      if (error instanceof Error && error.name === 'ValidationError') {
        const validationError = error as Error & {
          data?: { errors?: Array<{ field: string; message: string }> }
        }
        const fieldErrors = validationError.data?.errors || []

        // Check for common validation issues and provide friendly messages
        const slugError = fieldErrors.find((e) => e.field === 'slug')
        if (slugError) {
          return NextResponse.json(
            {
              error: 'A page with this slug already exists. Please choose a different slug.',
              field: 'slug',
              details: fieldErrors,
            },
            { status: 400 }
          )
        }

        // Generic validation error
        return NextResponse.json(
          {
            error: `Validation failed: ${fieldErrors.map((e) => e.message || e.field).join(', ')}`,
            details: fieldErrors,
          },
          { status: 400 }
        )
      }

      // An access denial is a 403, not a server fault. Mapping it keeps the
      // access-control layer visible to clients and out of error monitoring.
      const mapped = payloadErrorResponse(error)
      if (mapped) return mapped

      return NextResponse.json(
        { error: 'Failed to update page' },
        { status: 500 }
      )
    }
  }

  /**
   * DELETE /api/puck/pages/[id]
   * Delete a page by ID
   */
  async function DELETE(
    request: NextRequest,
    context: RouteHandlerWithIdContext
  ): Promise<Response> {
    try {
      // Get page ID from params
      const params = await context.params

      if (!params.id) {
        return NextResponse.json(
          { error: 'Page ID is required' },
          { status: 400 }
        )
      }

      // Authenticate
      const authResult = await auth.authenticate(request)
      if (!authResult.authenticated || !authResult.user) {
        return NextResponse.json(
          { error: authResult.error || 'Unauthorized' },
          { status: 401 }
        )
      }

      // Get Payload instance with provided config
      const config = await payloadConfig
      const payload = await getPayload({ config })

      // Before any hook, so that they judge the page that is read and written
      const id = await documentId(payload, collection, params.id)
      if (id === null) {
        return NextResponse.json({ error: 'Page not found' }, { status: 404 })
      }

      // Check delete permission
      if (auth.canDelete) {
        const permission = await auth.canDelete(authResult.user, String(id))
        if (!permission.allowed) {
          return NextResponse.json(
            { error: permission.error || 'Forbidden' },
            { status: 403 }
          )
        }
      }

      const access = await resolveAccess(authResult, request)

      await payload.delete({
        collection,
        ...access(),
        id,
      })

      return NextResponse.json({ success: true })
    } catch (error) {
      const params = await context.params
      if (onError) {
        onError(error, { operation: 'delete', request, pageId: params.id })
      }
      const misconfigured = accessMisconfigurationResponse(error)
      if (misconfigured) return misconfigured
      console.error('Error deleting page:', error)
      // An access denial is a 403, not a server fault. Mapping it keeps the
      // access-control layer visible to clients and out of error monitoring.
      const mapped = payloadErrorResponse(error)
      if (mapped) return mapped

      return NextResponse.json(
        { error: 'Failed to delete page' },
        { status: 500 }
      )
    }
  }

  return { GET, PATCH, DELETE }
}
