'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import type { Config as PuckConfig, Data, DndConfig, Plugin as PuckPlugin, Overrides as PuckOverrides } from '@puckeditor/core'
import type { ReactNode } from 'react'
import type { LayoutStyle } from './components/IframeWrapper.js'
import type { ThemeConfig } from '../theme/index.js'
import type { LayoutDefinition } from '../layouts/index.js'
import type { AiExamplePrompt, ComponentAiOverrides } from '../ai/types.js'
import { LoadingState } from './components/LoadingState.js'
import { injectPageTreeFields } from './utils/injectPageTreeFields.js'
import { hasPageTreeFields } from './utils/detectPageTree.js'
import { usePuckConfig } from '../views/PuckConfigContext.js'
import { injectAiConfig, hasAiConfig } from '../ai/utils/injectAiConfig.js'
import { comprehensiveComponentAiConfig } from '../ai/presets/index.js'
import { warnOnce, type PuckIntegration } from '../config/merge.js'
import { withBlockVisibility } from '../visibility/withBlockVisibility.js'
import { setupIntegrations } from './integration.js'
import type { PuckSaveResult } from './saveEvents.js'
import type { NewBlocks, PageLanguage } from '../types/languages.js'
import type { ServerPreview } from '../integrations/registry.js'

// Dynamic import with ssr: false to prevent hydration mismatch
// Puck generates random IDs for drag-and-drop that differ between server/client
const PuckEditorImpl = dynamic(
  () => import('./PuckEditorImpl.client.js').then((mod) => mod.PuckEditorImpl),
  {
    ssr: false,
    loading: () => <LoadingState />,
  }
)

export interface PuckEditorProps {
  /**
   * Page ID for save operations
   */
  pageId: string
  /**
   * Slug of the collection the page belongs to, reported in each save result
   * (`onSaveComplete` and the `payload-puck:save` event). Set by the admin
   * editor views; pass it when you mount the editor yourself.
   */
  collection?: string
  /**
   * Initial Puck data to load
   */
  initialData: Data
  /**
   * Puck configuration with components and settings.
   * If not provided, will attempt to read from PuckConfigContext.
   */
  config?: PuckConfig
  /**
   * Page title for display
   */
  pageTitle: string
  /**
   * Page slug for preview URL
   */
  pageSlug: string
  /**
   * API endpoint for save operations
   * @default '/api/puck/pages'
   */
  apiEndpoint?: string
  /**
   * URL to navigate to when back button is clicked
   */
  backUrl?: string
  /**
   * Preview URL or function to generate preview URL from slug
   */
  previewUrl?: string | ((slug: string) => string)
  /**
   * URL prefix for preview (e.g., '/acme' for org-scoped pages).
   * When provided, the preview URL will be built as:
   * - Homepage: `{prefix}`
   * - Regular pages: `{prefix}/{slug}`
   * This is useful for Server Components where functions can't be passed.
   */
  previewUrlPrefix?: string
  /**
   * Whether to enable viewport switching
   * @default true
   */
  enableViewports?: boolean
  /**
   * Additional Puck plugins to use.
   * Order: headingAnalyzer, prop plugins, context plugins, integration plugins
   * (context integrations before prop integrations), version history, then AI plugins.
   * Named integration plugins are deduped against prop, context and earlier
   * integration plugins; prop, context and unnamed plugins are always kept.
   * Set to `false` to disable all plugins, including integration plugins.
   */
  plugins?: PuckPlugin[] | false
  /** Bundles applied after the host config. Create the array once at module scope. */
  integrations?: readonly PuckIntegration[]
  /**
   * Layout definitions for the editor preview.
   * The editor reads header, footer, editorBackground, and editorDarkMode
   * from the layout definition matching the selected pageLayout.
   */
  layouts?: LayoutDefinition[]
  /**
   * Layout style configurations for theme-aware preview
   * @deprecated Use `layouts` prop instead. layoutStyles will be removed in a future version.
   */
  layoutStyles?: Record<string, LayoutStyle>
  /**
   * Key in root.props to read layout value from
   * @default 'pageLayout'
   */
  layoutKey?: string
  /**
   * Custom actions to render at the start of the header
   */
  headerActionsStart?: ReactNode
  /**
   * Custom actions to render at the end of the header
   */
  headerActionsEnd?: ReactNode
  /**
   * Puck overrides to merge with defaults
   */
  overrides?: Partial<PuckOverrides>
  /**
   * Callback on successful save
   */
  onSaveSuccess?: (data: Data) => void
  /**
   * Callback on save error
   */
  onSaveError?: (error: Error) => void
  /**
   * Called once when a save, publish or unpublish completes or fails, with the
   * operation, document id, resulting status and, on failure, the error.
   * The same result is dispatched as a `payload-puck:save` DOM event
   * (`PUCK_SAVE_EVENT`) on the editor root, for code that doesn't mount the
   * editor itself; see `onPuckSave`.
   */
  onSaveComplete?: (result: PuckSaveResult) => void
  /**
   * Callback when data changes
   */
  onChange?: (data: Data) => void
  /**
   * Initial document status from Payload (_status field)
   * Automatically populated when using PuckEditorView
   */
  initialStatus?: 'draft' | 'published'
  /**
   * Whether visitors can open the page now, in any language. `initialStatus` does
   * not say this for a page with a newer draft. The header then shows
   * "Unpublished changes" and offers Unpublish.
   * Automatically populated by the admin view.
   * @default initialStatus === 'published'
   */
  initialPublished?: boolean
  /**
   * The languages of the page and what there is in each, for the menu in the header.
   * Choosing one loads the current address again with `?locale=`.
   * Automatically populated by the admin view.
   */
  languages?: PageLanguage[]
  /**
   * Code of the language whose content `initialData` holds, if the page has none in
   * the one being edited. The editor then says so.
   * Automatically populated by the admin view.
   */
  contentFrom?: string
  /**
   * The blocks that this language lacks and the one it is translated from has. The menu
   * for the languages then offers to add them.
   * Automatically populated by the admin view.
   */
  newBlocks?: NewBlocks[]
  /**
   * Has Preview prepared on the server by the site's integrations, as the page
   * is for visitors. If you render the editor yourself, get it from
   * `getServerPreview(payload)` in `/integrations`.
   * Automatically populated by the admin view.
   */
  serverPreview?: ServerPreview
  /**
   * Code of the language that `initialData` is in, and that is saved.
   * Automatically populated by the admin view.
   * @default the language chosen in the Payload admin
   */
  locale?: string
  /**
   * Theme configuration for customizing component styles
   * When provided, components will use themed styles
   */
  theme?: ThemeConfig

  // Page-tree integration props

  /**
   * Enable page-tree integration (folder picker, page segment, computed slug).
   * When true, injects folder/pageSegment/slug fields into root config.
   * Requires @delmaredigital/payload-page-tree plugin to be installed.
   * @default false
   */
  hasPageTree?: boolean
  /**
   * Initial folder ID for page-tree integration.
   * Only used when hasPageTree is true.
   */
  folder?: string | null
  /**
   * Initial page segment for page-tree integration.
   * Only used when hasPageTree is true.
   */
  pageSegment?: string

  // Editor iframe styling props

  /**
   * Stylesheet URLs to inject into the editor iframe.
   * Use this to provide frontend CSS (Tailwind, CSS variables, etc.)
   * that header/footer components need for proper styling.
   * Takes precedence over stylesheets from PuckConfigProvider.
   *
   * @example
   * ```tsx
   * <PuckEditor
   *   editorStylesheets={['/editor-styles.css']}
   *   // ...
   * />
   * ```
   */
  editorStylesheets?: string[]
  /**
   * Raw CSS to inject into the editor iframe.
   * Useful for CSS variables or style overrides.
   * Takes precedence over CSS from PuckConfigProvider.
   *
   * @example
   * ```tsx
   * <PuckEditor
   *   editorCss=":root { --primary: blue; }"
   *   // ...
   * />
   * ```
   */
  editorCss?: string

  // AI integration props

  /**
   * Enable AI features in the editor.
   * When true, adds the AI chat plugin to the editor.
   * Requires @puckeditor/plugin-ai to be installed and
   * PUCK_API_KEY environment variable to be set.
   * @default false
   */
  enableAi?: boolean

  /**
   * Copy block / Paste after / Paste inside in each block's action bar, and
   * Cmd/Ctrl+C and Cmd/Ctrl+V on a selected block. The copied block is kept in
   * the browser for 24 hours for the signed-in user, so it can be pasted on
   * another page; without a signed-in user it lasts only for the tab.
   * `false` turns it off. `{ scope }` adds your own scope (a tenant or site)
   * to the user's, so a copy can't be pasted in another tenant or site.
   * @default true
   */
  copyPaste?: boolean | { scope?: string }

  /**
   * AI plugin configuration options.
   * Only used when enableAi is true.
   */
  aiOptions?: {
    /**
     * API host for AI requests.
     * @default '/api/puck/ai'
     */
    host?: string
    /**
     * Example prompts to show in the chat interface.
     * Users can click these to quickly send common prompts.
     */
    examplePrompts?: AiExamplePrompt[]
    /**
     * Intercept and modify outgoing AI requests before they are sent.
     * Use this to add custom headers, credentials, or body data.
     */
    prepareRequest?: (opts: {
      body?: { chatId?: string; trigger?: string; [key: string]: any }
      headers?: HeadersInit
      credentials?: RequestCredentials
    }) => any | Promise<any>
    /**
     * Enable automatic scroll tracking during AI generation.
     * @default true
     */
    scrollTracking?: boolean
  }

  /**
   * Example prompts from plugin config.
   * These are merged with aiOptions.examplePrompts if both are provided.
   * Typically set automatically by PuckEditorView from plugin config.
   */
  aiExamplePrompts?: AiExamplePrompt[]

  /**
   * Whether the puck-ai-prompts collection is enabled.
   * When true, the prompt editor plugin is added to the plugin rail.
   * Typically set automatically by PuckEditorView from plugin config.
   */
  hasPromptsCollection?: boolean

  /**
   * Whether the puck-ai-context collection is enabled.
   * When true, the context editor plugin is added to the plugin rail.
   * Typically set automatically by PuckEditorView from plugin config.
   */
  hasContextCollection?: boolean

  /**
   * Custom component AI instructions to override or extend defaults.
   * When AI is enabled, built-in component instructions are auto-applied.
   * Use this to customize instructions for your brand/use case.
   * Typically set automatically by PuckEditorView from plugin config.
   */
  aiComponentInstructions?: ComponentAiOverrides

  /**
   * Enable experimental full screen canvas mode.
   * When enabled, the canvas takes up the full viewport with a floating viewport switcher.
   * This is an experimental Puck feature.
   * @default false
   */
  experimentalFullScreenCanvas?: boolean

  /**
   * Drag-and-drop options passed to Puck's `dnd` prop.
   * The action-bar drag handle is on by default, which makes components in
   * deeply nested layouts easier to move; pass `{ enableDragHandle: false }` to hide it.
   * @default { enableDragHandle: true }
   */
  dnd?: DndConfig

  // Dark mode props

  /**
   * Auto-detect dark mode from PayloadCMS admin.
   * When true (default), dark mode CSS is automatically injected when Payload is in dark mode.
   * Set to false to disable automatic dark mode detection.
   * @default true
   */
  autoDetectDarkMode?: boolean

  /**
   * Whether the signed-in user may publish. When false, the Publish and Unpublish
   * buttons are hidden and the editor only saves drafts. This hides the buttons
   * only: enforce the rule with collection access or hooks.
   * @default true
   */
  canPublish?: boolean

  /**
   * Show the preview dark mode toggle near the viewport switcher.
   * Allows toggling the preview iframe between light/dark modes independently.
   * @default true
   */
  showPreviewDarkModeToggle?: boolean

  /**
   * Whether the preview starts dark (true) or light (false).
   * Not set: it follows `editorDarkMode` of the page's layout until someone uses the toggle.
   * Only used when showPreviewDarkModeToggle is true.
   */
  initialPreviewDarkMode?: boolean
}

/**
 * Puck Editor - The primary editor component
 *
 * A full-featured visual page builder with:
 * - Save draft and publish functionality
 * - Unsaved changes tracking with beforeunload warning
 * - Interactive/Edit mode toggle
 * - Theme-aware preview backgrounds
 * - Responsive viewport switching
 * - Optional page-tree integration (folder-based URL structure)
 *
 * @example Basic usage
 * ```tsx
 * 'use client'
 *
 * import { PuckEditor } from '@delmaredigital/payload-puck/editor'
 * import { editorConfig } from '@delmaredigital/payload-puck/config/editor'
 *
 * export function PageEditor({ page }) {
 *   return (
 *     <PuckEditor
 *       pageId={page.id}
 *       initialData={page.puckData}
 *       config={editorConfig}
 *       pageTitle={page.title}
 *       pageSlug={page.slug}
 *       apiEndpoint="/api/puck/pages"
 *       backUrl="/admin/pages"
 *     />
 *   )
 * }
 * ```
 *
 * @example With page-tree integration
 * ```tsx
 * <PuckEditor
 *   pageId={page.id}
 *   initialData={page.puckData}
 *   config={editorConfig}
 *   pageTitle={page.title}
 *   pageSlug={page.slug}
 *   apiEndpoint="/api/puck/pages"
 *   hasPageTree={true}
 *   folder={page.folder}
 *   pageSegment={page.pageSegment}
 * />
 * ```
 */
export function PuckEditor({
  pageId,
  collection,
  initialData,
  config: configProp,
  pageTitle,
  pageSlug,
  apiEndpoint,
  backUrl,
  previewUrl,
  previewUrlPrefix,
  enableViewports,
  plugins,
  integrations,
  layouts: layoutsProp,
  layoutStyles,
  layoutKey,
  headerActionsStart,
  headerActionsEnd,
  overrides,
  onSaveSuccess,
  onSaveError,
  onSaveComplete,
  onChange,
  initialStatus,
  initialPublished,
  languages,
  contentFrom,
  newBlocks,
  serverPreview,
  locale,
  theme: themeProp,
  // Page-tree props
  hasPageTree = false,
  folder,
  pageSegment,
  // Editor iframe styling props
  editorStylesheets: editorStylesheetsProp,
  editorCss: editorCssProp,
  // AI integration props
  enableAi = false,
  copyPaste = true,
  aiOptions,
  aiExamplePrompts,
  hasPromptsCollection = false,
  hasContextCollection = false,
  aiComponentInstructions,
  experimentalFullScreenCanvas = false,
  dnd,
  // Dark mode props
  autoDetectDarkMode = true,
  canPublish = true,
  showPreviewDarkModeToggle = true,
  initialPreviewDarkMode,
}: PuckEditorProps) {
  // Get config from context as fallback
  const {
    config: configFromContext,
    layouts: layoutsFromContext,
    theme: themeFromContext,
    plugins: pluginsFromContext,
    integrations: integrationsFromContext,
    editorStylesheets: editorStylesheetsFromContext,
    editorCss: editorCssFromContext,
  } = usePuckConfig()

  // Use prop config if provided, otherwise fall back to context
  const baseConfig = configProp || configFromContext
  const theme = themeProp || themeFromContext

  // Props take precedence, followed by context and integration plugins.
  const mergedPlugins = useMemo(() => {
    const combinedIntegrations = [...(integrationsFromContext || []), ...(integrations || [])]
    if (plugins === false) {
      for (const integration of combinedIntegrations) {
        if (integration.plugins?.length) {
          warnOnce(`[payload-puck] integration "${integration.name}": plugins disabled by plugins={false}; skipped`)
        }
      }
      return false
    }

    const combined: PuckPlugin[] = [...(plugins || []), ...(pluginsFromContext || [])]
    const names = new Set<string>()
    for (const plugin of combined) {
      if (plugin.name !== undefined) names.add(plugin.name)
    }
    const append = (plugin: PuckPlugin, integrationName: string) => {
      if (plugin.name !== undefined) {
        if (names.has(plugin.name)) {
          warnOnce(`[payload-puck] integration "${integrationName}": plugin "${plugin.name}" duplicate; skipped`)
          return
        }
        names.add(plugin.name)
      }
      combined.push(plugin)
    }
    for (const integration of combinedIntegrations) {
      for (const plugin of [...(integration.plugins || [])]) append(plugin, integration.name)
    }
    return combined.length > 0 ? combined : undefined
  }, [plugins, pluginsFromContext, integrations, integrationsFromContext])

  // Props take precedence over context for editor stylesheets
  const editorStylesheets = editorStylesheetsProp || editorStylesheetsFromContext
  const editorCss = editorCssProp || editorCssFromContext

  // Merge layouts from props and context
  // Props may have metadata (value, label, editorBackground) but no React components
  // Context may have React components (header, footer) that can't be serialized through props
  // Merge by matching on 'value', combining properties, preferring context for components
  const layouts = useMemo(() => {
    // If no layouts from either source, return undefined
    if (!layoutsProp && !layoutsFromContext) return undefined
    // If only one source, use it
    if (!layoutsProp) return layoutsFromContext
    if (!layoutsFromContext) return layoutsProp

    // Merge: for each prop layout, find matching context layout and combine
    return layoutsProp.map((propLayout) => {
      const contextLayout = layoutsFromContext.find((c) => c.value === propLayout.value)
      if (!contextLayout) return propLayout

      // Prop values first. Context has what can't be serialized through server
      // props, such as React components, and what the props leave out
      const given = Object.entries(propLayout).filter(([, value]) => value !== undefined && value !== null)
      return { ...contextLayout, ...Object.fromEntries(given) } as LayoutDefinition
    })
  }, [layoutsProp, layoutsFromContext])

  // Conditionally inject page-tree fields and AI config into config
  const finalConfig = useMemo(() => {
    if (!baseConfig) return null

    const installed = [...(integrationsFromContext || []), ...(integrations || [])]
    let config: PuckConfig = setupIntegrations(baseConfig, installed)

    // Every block, including host and integration blocks, can be shown or hidden
    config = withBlockVisibility(config)

    // Inject AI component instructions when AI is enabled
    if (enableAi && !hasAiConfig(config)) {
      // Merge comprehensive instructions with user-provided overrides
      const mergedAiConfig = aiComponentInstructions
        ? { ...comprehensiveComponentAiConfig, ...aiComponentInstructions }
        : comprehensiveComponentAiConfig

      config = injectAiConfig(config, mergedAiConfig)
    }

    // Inject page-tree fields if enabled
    if (hasPageTree && !hasPageTreeFields(config)) {
      config = injectPageTreeFields(config)
    }

    return config
  }, [baseConfig, integrations, integrationsFromContext, hasPageTree, enableAi, aiComponentInstructions])

  // Merge page-tree initial values into initialData
  const finalInitialData = useMemo(() => {
    if (!hasPageTree) return initialData

    return {
      ...initialData,
      root: {
        ...initialData.root,
        props: {
          ...(initialData.root as any)?.props,
          // Only set if provided and hasPageTree is true
          ...(folder !== undefined && { folder }),
          ...(pageSegment !== undefined && { pageSegment }),
        },
      },
    }
  }, [initialData, hasPageTree, folder, pageSegment])

  // Show error if no config available
  if (!finalConfig) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: 'calc(100vh - 120px)',
          padding: '40px',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            backgroundColor: 'var(--theme-elevation-50)',
            border: '1px solid var(--theme-elevation-150)',
            borderRadius: '8px',
            padding: '32px 48px',
            maxWidth: '560px',
          }}
        >
          <h2
            style={{
              color: 'var(--theme-elevation-800)',
              fontSize: '18px',
              fontWeight: 600,
              margin: '0 0 12px 0',
            }}
          >
            Puck Configuration Required
          </h2>
          <p
            style={{
              color: 'var(--theme-elevation-500)',
              fontSize: '14px',
              lineHeight: 1.6,
              margin: '0 0 16px 0',
            }}
          >
            Either pass <code style={{ backgroundColor: 'var(--theme-elevation-100)', padding: '2px 6px', borderRadius: '4px', fontSize: '13px' }}>config</code> prop directly, or wrap your application with{' '}
            <code style={{ backgroundColor: 'var(--theme-elevation-100)', padding: '2px 6px', borderRadius: '4px', fontSize: '13px' }}>PuckConfigProvider</code>
          </p>
          <pre
            style={{
              backgroundColor: 'var(--theme-elevation-100)',
              padding: '16px',
              borderRadius: '6px',
              fontSize: '12px',
              textAlign: 'left',
              overflow: 'auto',
              margin: 0,
            }}
          >
{`// Option 1: Pass config directly
<PuckEditor config={editorConfig} ... />

// Option 2: Use context provider
<PuckConfigProvider config={editorConfig}>
  <PuckEditor ... />
</PuckConfigProvider>`}
          </pre>
        </div>
      </div>
    )
  }

  // Merge example prompts from plugin config and aiOptions prop
  const mergedAiOptions = useMemo(() => {
    if (!enableAi) return undefined

    const mergedPrompts = [
      ...(aiExamplePrompts || []),
      ...(aiOptions?.examplePrompts || []),
    ]

    return {
      host: aiOptions?.host || '/api/puck/ai',
      examplePrompts: mergedPrompts.length > 0 ? mergedPrompts : undefined,
    }
  }, [enableAi, aiExamplePrompts, aiOptions])

  // Compute preview URL from prefix (for Server Component compatibility)
  // previewUrlPrefix takes precedence if provided
  const finalPreviewUrl = useMemo(() => {
    if (previewUrlPrefix) {
      // Convert prefix to a function that builds the full URL
      return (slug: string) => (slug ? `${previewUrlPrefix}/${slug}` : previewUrlPrefix)
    }
    return previewUrl
  }, [previewUrlPrefix, previewUrl])

  return (
    <PuckEditorImpl
      pageId={pageId}
      collection={collection}
      initialData={finalInitialData}
      config={finalConfig}
      pageTitle={pageTitle}
      pageSlug={pageSlug}
      apiEndpoint={apiEndpoint}
      backUrl={backUrl}
      previewUrl={finalPreviewUrl}
      enableViewports={enableViewports}
      plugins={mergedPlugins}
      layouts={layouts}
      layoutStyles={layoutStyles}
      layoutKey={layoutKey}
      headerActionsStart={headerActionsStart}
      headerActionsEnd={headerActionsEnd}
      overrides={overrides}
      onSaveSuccess={onSaveSuccess}
      onSaveError={onSaveError}
      onSaveComplete={onSaveComplete}
      onChange={onChange}
      initialStatus={initialStatus}
      initialPublished={initialPublished}
      languages={languages}
      contentFrom={contentFrom}
      newBlocks={newBlocks}
      serverPreview={serverPreview}
      locale={locale}
      theme={theme}
      editorStylesheets={editorStylesheets}
      editorCss={editorCss}
      enableAi={enableAi}
      copyPaste={copyPaste}
      aiOptions={mergedAiOptions}
      hasPromptsCollection={hasPromptsCollection}
      hasContextCollection={hasContextCollection}
      experimentalFullScreenCanvas={experimentalFullScreenCanvas}
      dnd={dnd}
      autoDetectDarkMode={autoDetectDarkMode}
      canPublish={canPublish}
      showPreviewDarkModeToggle={showPreviewDarkModeToggle}
      initialPreviewDarkMode={initialPreviewDarkMode}
    />
  )
}
