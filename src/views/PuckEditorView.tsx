/**
 * PuckEditorView - React Server Component for Payload Admin
 *
 * Renders the Puck editor full-viewport under the admin route, without Payload's
 * admin chrome (nav, header). Puck lays out its own panels and auto-zooms the
 * canvas against the space it is given, so wrapping it in `DefaultTemplate`
 * starved the canvas and produced nested scroll contexts. Staying under /admin
 * keeps Payload's session, `req` and access handling; the editor's Back button
 * returns to the document.
 *
 * Registered as a custom view via config.admin.components.views. Payload renders
 * custom views without a template unless the view adds one.
 */

import type { CSSProperties, ReactNode } from 'react'
import type { AdminViewProps } from 'payload'
import { PuckEditor } from '../editor/PuckEditor.js'
import { documentId } from '../utils/documentId.js'
import { configuredLocale } from '../utils/locale.js'
import { isLive, mayPublish } from '../api/utils/liveDocument.js'
import { languageShownInstead, languageStates, pageLanguages } from '../api/utils/languages.js'
import { mapPayloadFieldsToRootProps } from '../api/utils/mapRootProps.js'
import type { RootPropsMapping } from '../api/types.js'
import type { ThemeConfig } from '../theme/types.js'
import { EditorDocumentTitle } from './EditorDocumentTitle.js'

export interface PuckEditorViewProps extends AdminViewProps {
  // Additional props can be passed via plugin config
}

/**
 * Server Component that renders the Puck editor within Payload admin
 *
 * URL pattern: /admin/puck-editor/:collection/:id
 */
export async function PuckEditorView({
  initPageResult,
  params,
  searchParams,
}: PuckEditorViewProps) {
  const { req } = initPageResult
  const { payload } = req

  // Get admin route from config
  const adminRoute = req.payload.config.routes?.admin || '/admin'

  // Parse segments from URL: /admin/puck-editor/:collection/:id
  // params.segments contains the full path after /admin/, e.g. ['puck-editor', 'pages', '1']
  // We need to skip the route prefix ('puck-editor') to get collection and id
  const segments = (await params)?.segments as string[] | undefined
  // segments[0] = 'puck-editor' (route prefix), segments[1] = collection, segments[2] = id
  const collection = segments?.[1] || 'pages'
  const requestedId = segments?.[2]

  if (!requestedId) {
    return (
      <EditorMessage backUrl={`${adminRoute}/collections/${collection}`}>
        No page ID provided. Please navigate from the collection view.
      </EditorMessage>
    )
  }

  // Get puck config from plugin custom settings
  const puckConfig = (payload.config as any).custom?.puck?.config
  const layouts = (payload.config as any).custom?.puck?.layouts
  const theme = (payload.config as any).custom?.puck?.theme as ThemeConfig | undefined
  const explicitPageTreeConfig = (payload.config as any).custom?.puck?.pageTree
  const aiConfig = (payload.config as any).custom?.puck?.ai
  const editorStylesheets = (payload.config as any).custom?.puck?.editorStylesheets as string[] | undefined
  const previewUrlConfig = (payload.config as any).custom?.puck?.previewUrl as
    | string
    | ((page: any, options: { locale?: string }) => string | ((slug: string) => string))
    | undefined
  const copyPaste = (payload.config as any).custom?.puck?.copyPaste as boolean | { scope?: string } | undefined
  const showPreviewDarkModeToggle = (payload.config as any).custom?.puck?.showPreviewDarkModeToggle as boolean | undefined
  const rootPropsMapping = (payload.config as any).custom?.puck?.rootPropsMapping as
    | RootPropsMapping[]
    | undefined

  // Fetch the page data
  // Use depth: 1 if previewUrl is a function (may need relationship data like organization)
  let page: any = null
  let id: string | number = requestedId
  let error: string | null = null
  const needsRelationships = typeof previewUrlConfig === 'function'

  // Read locale from searchParams (e.g. ?locale=bg). Only one the site has: the address is
  // anybody's to write, and `previewUrl` puts this into a link
  const resolvedSearch = await searchParams
  const locale = configuredLocale(payload, resolvedSearch?.locale) ?? configuredLocale(payload, req.locale)

  // Read as the signed-in admin user. Payload 3's Local API defaults to
  // `overrideAccess: true`, which would hand any admin user the draft of a page
  // the collection's read access denies them. Passing `req` carries the user.
  try {
    const found = await documentId(payload, collection, requestedId)
    if (found === null) throw new Error('Not Found')
    id = found
    page = await payload.findByID({
      collection: collection as any,
      id,
      draft: true, // Always get draft for editing
      depth: needsRelationships ? 1 : 0,
      locale,
      req,
      overrideAccess: false,
    })
  } catch (err) {
    console.error('[PuckEditorView] Error fetching page:', err)
    error = err instanceof Error ? err.message : 'Failed to load page'
  }

  // Compute preview URL prefix from config
  // Note: Functions can't be passed to client components, so we extract a string prefix here.
  // The client reconstructs the URL function as: (slug) => slug ? `${prefix}/${slug}` : prefix
  //
  // IMPORTANT: When the config returns a function, we call it with '' to get the prefix.
  // This relies on the function using the pattern: (slug) => slug ? `/${org}/${slug}` : `/${org}`
  // See PuckPluginOptions.previewUrl JSDoc in src/types/index.ts for details.
  let previewUrlPrefix: string | undefined
  if (previewUrlConfig && page) {
    if (typeof previewUrlConfig === 'function') {
      const result = previewUrlConfig(page, { locale })
      if (typeof result === 'string') {
        // Function returned a string prefix directly (e.g., '/acme')
        previewUrlPrefix = result
      } else if (typeof result === 'function') {
        // Function returned a slug-to-URL function - call with '' to extract prefix
        // e.g., (slug) => slug ? `/acme/${slug}` : `/acme` called with '' returns '/acme'
        previewUrlPrefix = result('')
      }
    } else {
      previewUrlPrefix = previewUrlConfig
    }
  }

  // Fetch AI prompts from collection if enabled
  let aiExamplePrompts = aiConfig?.examplePrompts || []
  if (aiConfig?.enabled && aiConfig?.promptsCollection) {
    try {
      const promptsResult = await payload.find({
        collection: 'puck-ai-prompts' as any,
        sort: 'order',
        limit: 50,
        req,
        overrideAccess: false,
      })
      // Merge collection prompts with config prompts (collection prompts first)
      const collectionPrompts = promptsResult.docs.map((doc: any) => ({
        label: doc.label,
        prompt: doc.prompt,
      }))
      aiExamplePrompts = [...collectionPrompts, ...aiExamplePrompts]
    } catch (e) {
      // Collection might not exist yet, or the user can't read it -- either
      // way the editor works without the stored prompts
      console.warn('[PuckEditorView] Could not fetch AI prompts:', e)
    }
  }

  // Determine page-tree config:
  // 1. If explicitly set to false in plugin options, disable
  // 2. If explicit config provided, use it
  // 3. Otherwise, auto-detect by checking for pageSegment field (added by page-tree plugin)
  let pageTreeConfig = null
  if (explicitPageTreeConfig === false) {
    // Explicitly disabled
    pageTreeConfig = null
  } else if (explicitPageTreeConfig) {
    // Use explicit config
    pageTreeConfig = explicitPageTreeConfig
  } else {
    // Auto-detect: check if collection has pageSegment field
    const collectionConfig = payload.collections[collection]?.config
    const hasPageTreeFields = collectionConfig?.fields?.some(
      (field: any) => field.name === 'pageSegment'
    )
    if (hasPageTreeFields) {
      pageTreeConfig = {
        folderSlug: 'payload-folders',
        pageSegmentFieldName: 'pageSegment',
        folderFieldName: 'folder',
      }
    }
  }

  const pageId = String(id)

  // Build back URL to collection
  const backUrl = `${adminRoute}/collections/${collection}/${pageId}`

  // Build initial data, syncing Payload fields to root.props
  let initialData = page?.puckData || { content: [], root: { props: {} } }

  if (page) {
    // Map Payload document fields to root.props format
    // This ensures fields like title, slug, isHomepage, pageLayout are synced.
    // Pass the configured custom mappings so the load direction mirrors the
    // save endpoints (otherwise custom-mapped fields would appear to revert).
    const syncedRootProps = mapPayloadFieldsToRootProps(
      page as Record<string, unknown>,
      rootPropsMapping
    )

    // Handle folder ID specially (could be object or string)
    if (pageTreeConfig && page.folder !== undefined) {
      const folderId = typeof page.folder === 'object' ? page.folder?.id : page.folder
      syncedRootProps.folder = folderId || null
    }

    initialData = {
      ...initialData,
      root: {
        ...initialData.root,
        props: {
          ...initialData.root?.props,
          ...syncedRootProps,
        },
      },
    }
  }

  if (error) {
    return (
      <EditorMessage backUrl={`${adminRoute}/collections/${collection}`} isError>
        Error: {error}
      </EditorMessage>
    )
  }

  // Offer Publish/Unpublish only to users the collection's update access lets
  // publish this page. This is the check Payload's own admin makes, and the
  // same rule the save endpoint enforces, so the buttons can't drift from it.
  // Fails closed: if the check fails, the buttons are hidden.
  const canPublish = await mayPublish(req, collection, id, page)

  // The page above is the newest draft. After it, because this read can change
  // the language of `req` for a moment.
  const initialPublished = await isLive(payload, () => ({ req, overrideAccess: false }) as never, collection, id)

  // Of the language being edited: Payload fills in another one where it has nothing
  const states = await languageStates(req, collection, id)
  const languages = await pageLanguages(req, states)
  const contentFrom = states && page?.puckData ? languageShownInstead(req, states, locale) : undefined
  const initialStatus = states && locale && states[locale] === 'empty' && page?._status ? 'draft' : page?._status

  const pageTitle = page?.title || 'Untitled'

  return (
    <>
      {/* Payload's custom view metadata is static. */}
      <EditorDocumentTitle pageTitle={pageTitle} />
      <PuckEditor
        canPublish={canPublish}
        pageId={pageId}
        collection={collection}
        initialData={initialData}
        pageTitle={pageTitle}
        pageSlug={page?.slug || ''}
        apiEndpoint={`/api/puck/${collection}`}
        initialStatus={initialStatus}
        initialPublished={initialPublished}
        languages={languages}
        contentFrom={contentFrom}
        copyPaste={copyPaste ?? true}
        showPreviewDarkModeToggle={showPreviewDarkModeToggle ?? true}
        backUrl={backUrl}
        previewUrlPrefix={previewUrlPrefix}
        layouts={layouts}
        theme={theme}
        hasPageTree={!!pageTreeConfig}
        folder={pageTreeConfig ? (typeof page?.folder === 'object' ? page?.folder?.id : page?.folder) : undefined}
        pageSegment={pageTreeConfig ? page?.pageSegment : undefined}
        enableAi={aiConfig?.enabled}
        aiExamplePrompts={aiExamplePrompts}
        hasPromptsCollection={!!aiConfig?.promptsCollection}
        hasContextCollection={!!aiConfig?.contextCollection}
        aiComponentInstructions={aiConfig?.componentInstructions}
        editorStylesheets={editorStylesheets}
      />
    </>
  )
}

/**
 * Full-viewport message with a way back, for states where the editor can't load.
 * There is no admin chrome on this route, so the link is the only navigation.
 * Payload v4 renames `--theme-text` to `--color-text`; prefer the new name and
 * fall back so this reads correctly on both.
 */
function EditorMessage({
  backUrl,
  children,
  isError = false,
}: {
  backUrl: string
  children: ReactNode
  isError?: boolean
}) {
  const style: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    height: '100dvh',
    padding: '24px',
    textAlign: 'center',
    color: isError ? 'var(--theme-error-500, #b91c1c)' : 'var(--color-text, var(--theme-text))',
  }
  return (
    <div style={style}>
      <p>{children}</p>
      <a href={backUrl} style={{ color: 'var(--color-text, var(--theme-text))' }}>
        &larr; Back
      </a>
    </div>
  )
}

export default PuckEditorView
