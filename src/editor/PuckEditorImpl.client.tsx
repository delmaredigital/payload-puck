'use client'

import { useState, useCallback, useMemo, useRef, type ReactNode, createElement, useEffect, createContext, useContext } from 'react'
import { useRouter } from 'next/navigation'
import { Puck, type Config as PuckConfig, type Data, type DndConfig, type Plugin as PuckPlugin, type Overrides as PuckOverrides } from '@puckeditor/core'
import { useAuth, useLocale } from '@payloadcms/ui'
import '@puckeditor/core/puck.css'
import headingAnalyzer from '@puckeditor/plugin-heading-analyzer'
import '@puckeditor/plugin-heading-analyzer/dist/index.css'
import { createAiPlugin } from '@puckeditor/plugin-ai'
import '@puckeditor/plugin-ai/styles.css'
import './ai-plugin-overrides.css'
import './outline.css'
import './header.css'

import { Maximize2 } from 'lucide-react'
import { HeaderActions, type HeaderActionsProps } from './components/HeaderActions.js'
import { IframeWrapper, useCanvasLayout, type IframeWrapperProps, type LayoutStyle } from './components/IframeWrapper.js'
import { EditorLocale } from './integration.js'
import { EditorPageContext, type EditorPage } from './editorPage.js'
import { PreviewModal } from './components/PreviewModal.js'
import { BorrowedContentNotice } from './components/LanguageMenu.js'
import { DarkModeStyles } from './components/DarkModeStyles.js'
import { usePayload4Tokens } from './hooks/usePayload4Tokens.js'
import { useUnsavedChanges } from './hooks/useUnsavedChanges.js'
import { isDataEqual } from './utils/isDataEqual.js'
import { sanitizeRichTextData } from '../sanitize/data.js'
import { createVersionHistoryPlugin } from './plugins/versionHistoryPlugin.js'
import { composeVisibilityOverrides } from '../visibility/editor.js'
import { composeClipboardOverrides, createEditorClipboard, type EditorClipboard } from '../clipboard/editor.js'
import { useClipboardGuard } from '../clipboard/signOut.js'
import { ThemeProvider, type ThemeConfig } from '../theme/index.js'
import { usePuckConfig } from '../views/PuckConfigContext.js'
import type { LayoutDefinition } from '../layouts/index.js'
import type { AiExamplePrompt } from '../ai/types.js'
import type { LanguageReport, NewBlocks, PageLanguage } from '../types/languages.js'
import type { ServerPreview } from '../integrations/registry.js'
import { useAiPrompts } from '../ai/hooks/useAiPrompts.js'
import { emitPuckSaveResult, PUCK_EDITOR_ROOT_ATTRIBUTE, type PuckSaveOperation, type PuckSaveResult } from './saveEvents.js'

/**
 * Default viewports for responsive preview
 */
const DEFAULT_VIEWPORTS = [
  {
    width: 360,
    height: 'auto' as const,
    label: 'Mobile',
    icon: 'Smartphone' as const,
  },
  {
    width: 768,
    height: 'auto' as const,
    label: 'Tablet',
    icon: 'Tablet' as const,
  },
  {
    width: 1280,
    height: 'auto' as const,
    label: 'Desktop',
    icon: 'Monitor' as const,
  },
  {
    width: '100%' as const,
    height: 'auto' as const,
    label: 'Full Width',
    icon: createElement(Maximize2, { size: 16 }),
  },
]

/**
 * Iframe config for `<Puck>`. Module-level so its identity is stable across
 * renders: Puck's canvas viewport effect depends on `iframe`, and while undo
 * history holds a single entry, each run of that effect replaces the entry with
 * the current app state. This component re-renders on every change (it marks
 * the document dirty), so an inline object re-ran the effect after the first
 * move or duplicate - before Puck recorded history - and undo then restored the
 * already-changed state.
 *
 * `syncHostStyles: false` stops Puck from cloning every host-document stylesheet
 * (and the host `<html>`/`<body>` attributes) into the canvas. Inside Payload
 * admin the host is the admin page, so the default leaked Payload's admin CSS,
 * its `data-theme`, and our own `DarkModeStyles` into the page preview. The
 * canvas gets exactly `editorStylesheets` + `editorCss` (via `IframeWrapper`);
 * Puck still injects its own overlay styles into the frame independently.
 */
const PUCK_IFRAME_CONFIG = { waitForStyles: true, syncHostStyles: false }

/**
 * Extended Data type to include our root props
 */
interface PuckDataWithMeta extends Data {
  root: {
    props?: {
      title?: string
      slug?: string
      pageLayout?: string
      // Page-tree integration fields
      folder?: string | null
      pageSegment?: string
      // Homepage field
      isHomepage?: boolean
      [key: string]: unknown
    }
  }
}

/**
 * Adds show/hide (always) and the block clipboard (unless turned off) to the
 * editor's overrides, keeping the host's own overrides in place.
 */
function withEditorBlockActions(
  overrides: Partial<PuckOverrides>,
  clipboard: EditorClipboard | undefined,
): Partial<PuckOverrides> {
  const withVisibility = composeVisibilityOverrides(overrides)
  return clipboard ? composeClipboardOverrides(withVisibility, clipboard) : withVisibility
}

/**
 * The header's save state, which changes on every edit and save. It reaches
 * `HeaderActions` through context instead of through the overrides: Puck
 * renders each override as a component, so a new override function remounts
 * the editor's panels and canvas and drops focus from the field being typed
 * in. Keeping this state out of the overrides keeps their identity (#49).
 */
type EditorSaveState = Pick<
  HeaderActionsProps,
  'onBack' | 'isSaving' | 'hasUnsavedChanges' | 'lastSaved' | 'documentStatus' | 'wasPublished' | 'languages' | 'language' | 'isUnstored' | 'newBlocks' | 'saveError' | 'saveErrorTitle' | 'onRetry'
>

/** A save, publish or unpublish that failed */
interface SaveFailure {
  operation: PuckSaveOperation
  message: string
  /** Set if the same request can succeed now, because someone else was changing the page */
  retry?: () => void
}

const FAILURE_TITLES: Record<PuckSaveOperation, string> = {
  save: "Couldn't save",
  publish: "Couldn't publish",
  unpublish: "Couldn't unpublish",
}

/** The error a refused request answers with */
async function responseError(response: Response, fallback: string): Promise<Error> {
  const { error, message, field, details } = await response.json()
  return Object.assign(new Error(error || message || fallback), { field, details, status: response.status })
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Unknown error')
const isConflict = (error: unknown) => (error as { status?: number } | null)?.status === 409

const EditorSaveStateContext = createContext<EditorSaveState | null>(null)

/** What the light/dark toggle was set to; undefined follows the page's layout. */
interface PreviewMode {
  chosen: boolean | undefined
  choose: (isDark: boolean) => void
}

/** Kept out of the overrides for the same reason as the save state. */
const PreviewModeContext = createContext<PreviewMode | null>(null)

type LayoutProps = Pick<IframeWrapperProps, 'layouts' | 'layoutStyles' | 'layoutKey'>

/** `HeaderActions` with the save state and the preview's mode read from their contexts. */
function EditorHeaderActions({
  layouts,
  layoutStyles,
  layoutKey,
  ...props
}: Omit<HeaderActionsProps, keyof EditorSaveState | 'previewDarkMode' | 'onPreviewDarkModeChange'> & LayoutProps) {
  // Always rendered inside the providers PuckEditorImpl puts around <Puck>
  const saveState = useContext(EditorSaveStateContext)!
  const { chosen, choose } = useContext(PreviewModeContext)!
  const { isDark } = useCanvasLayout({ layouts, layoutStyles, layoutKey })
  return <HeaderActions {...props} {...saveState} previewDarkMode={chosen ?? isDark} onPreviewDarkModeChange={choose} />
}

/** `IframeWrapper` in the mode the toggle was set to. */
function EditorIframe(props: Omit<IframeWrapperProps, 'previewDarkModeOverride'>) {
  return <IframeWrapper {...props} previewDarkModeOverride={useContext(PreviewModeContext)!.chosen} />
}

export interface PuckEditorImplProps {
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
   * Puck configuration with components and settings
   */
  config: PuckConfig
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
   * Whether to enable viewport switching
   * @default true
   */
  enableViewports?: boolean
  /**
   * Additional Puck plugins to use.
   * The headingAnalyzer plugin is included by default.
   * Set to `false` to disable all default plugins.
   */
  plugins?: PuckPlugin[] | false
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
   * Called once when a save, publish or unpublish completes or fails. The same
   * result is dispatched as a `payload-puck:save` DOM event on the editor root.
   */
  onSaveComplete?: (result: PuckSaveResult) => void
  /**
   * Callback when data changes
   */
  onChange?: (data: Data) => void
  /**
   * Initial document status from Payload (_status field)
   * Used to show draft/published badge in the header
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

  /**
   * Stylesheet URLs to inject into the editor iframe.
   * Merged with stylesheets from PuckConfigProvider context.
   */
  editorStylesheets?: string[]
  /**
   * Raw CSS to inject into the editor iframe.
   * Merged with CSS from PuckConfigProvider context.
   */
  editorCss?: string

  // AI integration props

  /**
   * Enable AI features in the editor.
   * When true, adds the AI chat plugin.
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
    host?: string
    examplePrompts?: AiExamplePrompt[]
    prepareRequest?: (opts: {
      body?: { chatId?: string; trigger?: string; [key: string]: any }
      headers?: HeadersInit
      credentials?: RequestCredentials
    }) => any | Promise<any>
    scrollTracking?: boolean
  }

  /**
   * Whether the puck-ai-prompts collection is enabled.
   * When true, adds the prompt editor plugin to the plugin rail.
   * @default false
   */
  hasPromptsCollection?: boolean

  /**
   * Whether the puck-ai-context collection is enabled.
   * When true, adds the context editor plugin to the plugin rail.
   * @default false
   */
  hasContextCollection?: boolean

  /**
   * Enable experimental full screen canvas mode.
   * When enabled, the canvas takes up the full viewport with a floating viewport switcher.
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
 * Full-featured Puck editor implementation
 *
 * Provides a complete editing experience with:
 * - Save draft and publish functionality
 * - Unsaved changes tracking with beforeunload warning
 * - Interactive/Edit mode toggle
 * - Theme-aware preview backgrounds
 * - Responsive viewport switching
 * - Custom header actions
 *
 * Internal implementation component - use PuckEditor instead.
 * @internal
 */
export function PuckEditorImpl({
  pageId,
  collection,
  initialData,
  config,
  pageTitle,
  pageSlug,
  apiEndpoint = '/api/puck/pages',
  backUrl,
  previewUrl,
  enableViewports = true,
  plugins,
  layouts,
  layoutStyles,
  layoutKey = 'pageLayout',
  headerActionsStart,
  headerActionsEnd,
  overrides: customOverrides,
  onSaveSuccess,
  onSaveError,
  onSaveComplete,
  onChange: onChangeProp,
  initialStatus,
  initialPublished = initialStatus === 'published',
  languages: initialLanguages,
  contentFrom: initialContentFrom,
  newBlocks: initialNewBlocks,
  serverPreview,
  locale: loadedLocale,
  theme,
  editorStylesheets: editorStylesheetsProp,
  editorCss: editorCssProp,
  enableAi = false,
  copyPaste = true,
  aiOptions,
  hasPromptsCollection = false,
  hasContextCollection = false,
  experimentalFullScreenCanvas = false,
  dnd,
  autoDetectDarkMode = true,
  canPublish = true,
  showPreviewDarkModeToggle = true,
  initialPreviewDarkMode,
}: PuckEditorImplProps) {
  const router = useRouter()
  const [isSaving, setIsSaving] = useState(false)
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  const [documentStatus, setDocumentStatus] = useState<'draft' | 'published' | undefined>(initialStatus)
  const documentStatusRef = useRef(documentStatus)
  documentStatusRef.current = documentStatus
  const editorRootRef = useRef<HTMLDivElement>(null)
  const onSaveCompleteRef = useRef(onSaveComplete)
  onSaveCompleteRef.current = onSaveComplete
  // One result per completed or failed request, to the prop and the DOM event
  const reportSave = useCallback(
    (operation: PuckSaveOperation, outcome: { status: 'draft' | 'published' } | { error: string }, locale?: string) => {
      const base = { operation, id: pageId, collection, apiEndpoint, ...(locale ? { locale } : {}) }
      const result: PuckSaveResult = 'error' in outcome
        ? { ...base, ok: false, error: outcome.error, status: documentStatusRef.current }
        : { ...base, ok: true, status: outcome.status }
      if ('status' in outcome) documentStatusRef.current = outcome.status
      emitPuckSaveResult(result, editorRootRef.current, onSaveCompleteRef.current)
    },
    [pageId, collection, apiEndpoint],
  )
  // Whether the page is public now, whatever the newest draft says
  const [wasPublished, setWasPublished] = useState(initialPublished)
  // Without drafts a page has no status, is always public, and cannot be unpublished
  const [hasDrafts, setHasDrafts] = useState(true)
  const { hasUnsavedChanges, markClean, markDirty } = useUnsavedChanges()

  usePayload4Tokens()

  // Get current locale code. Without localization, Payload 3 returns {} here
  // and Payload 4 returns null
  const adminLocale = useLocale()?.code
  // The data on the screen is read once, so it stays in the language it was loaded in
  const [dataLocale] = useState(loadedLocale)
  const currentLocale = dataLocale ?? adminLocale
  // Outside Payload's admin the auth context is empty: no user, so the
  // clipboard lasts only for the tab
  const authUserId = (useAuth() as { user?: { id?: string | number } | null } | undefined)?.user?.id
  const clipboardEnabled = copyPaste !== false
  // Deletes another user's leftover copy, and the copy on sign-out while open
  useClipboardGuard(authUserId, { enabled: clipboardEnabled })
  const clipboardHostScope = typeof copyPaste === 'object' ? copyPaste.scope : undefined
  // One clipboard per user and scope: recomputing the overrides (on save,
  // dirty state, a host's inline overrides) must not reset it
  const clipboard = useMemo(
    () => (clipboardEnabled ? createEditorClipboard({ userId: authUserId, scope: clipboardHostScope }) : undefined),
    [clipboardEnabled, authUserId, clipboardHostScope],
  )
  const clipboardRef = useRef(clipboard)
  clipboardRef.current = clipboard
  // Store the initial locale on mount
  const initialLocale = useRef(adminLocale);
  useEffect(() => {
    // If the locale changes from what it was at load, force a hard refresh
    if (initialLocale.current && adminLocale !== initialLocale.current) {
      window.location.reload();
    }
  }, [adminLocale]);

  // How the page stands in its languages, and whose content is on the screen
  const [languages, setLanguages] = useState(initialLanguages)
  const [contentFrom, setContentFrom] = useState(initialContentFrom)
  const [newBlocks, setNewBlocks] = useState(initialNewBlocks)
  /**
   * Take over what a write answered. `status` is what it did to this language. An endpoint
   * that reports no languages, such as an older one, leaves the others as they were.
   */
  const applyWrite = useCallback((operation: PuckSaveOperation | 'restore', status: 'draft' | 'published' | undefined, report?: LanguageReport) => {
    if (status) setDocumentStatus(status)
    if (report) {
      setLanguages((before) => before?.map((language) => ({ ...language, state: report.states[language.code] ?? language.state, missing: report.missing?.[language.code] })))
      setContentFrom(report.contentFrom)
      setNewBlocks(report.newBlocks)
      setWasPublished(report.isPublic)
      return
    }
    // An unpublish stores no content, so what is on the screen is still the other language's
    if (operation !== 'unpublish') setContentFrom(undefined)
    if (operation === 'unpublish') setWasPublished(false)
    else if (status === 'published') setWasPublished(true)
    setLanguages((before) => before?.map((language) => {
      if (operation === 'unpublish') return { ...language, state: language.state === 'empty' ? 'empty' : 'draft' }
      if (!status || language.code !== currentLocale) return language
      const wasPublic = language.state === 'published' || language.state === 'changed'
      return { ...language, state: status === 'published' ? status : wasPublic ? 'changed' : 'draft' }
    }))
  }, [currentLocale])
  // The editor asks first when there are unsaved changes (see useUnsavedChanges)
  const openLanguage = useCallback((code: string) => {
    const url = new URL(window.location.href)
    url.searchParams.set('locale', code)
    window.location.assign(url.href)
  }, [])
  const nameOf = (code: string | undefined) => languages?.find((language) => language.code === code)?.label
  const publicLanguages = languages?.filter(({ state }) => state === 'published' || state === 'changed').map(({ label }) => label)
  const publicNames = languages && languages.length > 1 ? publicLanguages?.join(', ') : undefined

  // Preview modal state
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)

  // Light or dark canvas. Until someone chooses, it follows the page's layout
  const [chosenPreviewDarkMode, setChosenPreviewDarkMode] = useState(initialPreviewDarkMode)
  const previewMode = useMemo<PreviewMode>(
    () => ({
      chosen: showPreviewDarkModeToggle ? chosenPreviewDarkMode : undefined,
      choose: setChosenPreviewDarkMode,
    }),
    [showPreviewDarkModeToggle, chosenPreviewDarkMode],
  )

  // Inject slug into initial data if not present. Stored rich text is
  // untrusted and Puck writes it into the canvas and sidebar as HTML while its
  // editor loads, so it is sanitized before Puck sees it: opening a page must
  // never run what another user stored in it.
  const dataWithSlug = useMemo<PuckDataWithMeta>(() => {
    const data = (config ? sanitizeRichTextData(initialData, config) : initialData) as PuckDataWithMeta
    return {
      ...data,
      root: {
        ...data.root,
        props: {
          ...data.root?.props,
          slug: data.root?.props?.slug || pageSlug,
        },
      },
    }
  }, [initialData, pageSlug]) // eslint-disable-line react-hooks/exhaustive-deps -- <Puck> reads its data once; a new config identity must not rebuild it

  // Use a ref to track latest data without causing re-renders
  const latestDataRef = useRef<PuckDataWithMeta>(dataWithSlug)

  // Track the last loaded/saved data so we can distinguish real user edits from
  // no-op onChange dispatches (e.g. Puck's mount-time resolve pass). Refreshed at
  // every markClean() site (save / publish) so subsequent edits diff against the
  // most recently persisted state.
  const savedDataRef = useRef<PuckDataWithMeta>(dataWithSlug)

  // Get editor stylesheets from PuckConfigProvider context (as fallback)
  const { editorStylesheets: contextStylesheets, editorCss: contextCss } = usePuckConfig()

  // Props take precedence over context
  const baseStylesheets = editorStylesheetsProp || contextStylesheets
  const baseCss = editorCssProp || contextCss

  // Helper to make save request with optional homepage swap
  const makeSaveRequest = useCallback(
    async (
      data: Data,
      options: { publish?: boolean; swapHomepage?: boolean, currentLocale?: string } = {}
    ): Promise<Response> => {
      const typedData = data as PuckDataWithMeta
      return fetch(`${apiEndpoint}/${pageId}${currentLocale ? `?locale=${currentLocale}` : ''}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          puckData: data,
          title: typedData.root?.props?.title || pageTitle,
          slug: typedData.root?.props?.slug || pageSlug,
          isHomepage: typedData.root?.props?.isHomepage,
          swapHomepage: options.swapHomepage,
          // Page-tree integration: include folder and pageSegment if present
          folder: typedData.root?.props?.folder,
          pageSegment: typedData.root?.props?.pageSegment,
          ...(options.publish ? { _status: 'published' } : { draft: true }),
        }),
      })
    },
    [apiEndpoint, pageId, pageTitle, pageSlug, currentLocale]
  )

  // Handle homepage conflict - prompt user to swap
  const handleHomepageConflict = useCallback(
    async (
      existingHomepage: { id: string; title: string; slug: string },
      data: Data,
      publish: boolean
    ): Promise<Response | null> => {
      const confirmed = confirm(
        `"${existingHomepage.title}" (/${existingHomepage.slug}) is currently set as the homepage.\n\nDo you want to make this page the homepage instead?`
      )
      if (!confirmed) {
        return null
      }

      // Retry with swapHomepage flag
      const response = await makeSaveRequest(data, { publish, swapHomepage: true, currentLocale })
      if (!response.ok) {
        throw await responseError(response, 'Failed to swap homepage')
      }
      return response
    },
    [makeSaveRequest, currentLocale]
  )

  // Handle save (as draft)
  const handleSave = useCallback(
    async (data: Data) => {
      setIsSaving(true)
      const typedData = data as PuckDataWithMeta
      try {
        let response = await makeSaveRequest(data, { publish: false, currentLocale})

        if (!response.ok) {
          const { data: conflict } = await response.clone().json()

          // Check for homepage conflict error
          if (conflict?.existingHomepage) {
            const swapped = await handleHomepageConflict(
              conflict.existingHomepage,
              data,
              false
            )
            if (!swapped) {
              // User cancelled - don't show error, just return
              setIsSaving(false)
              return
            }
            // Successfully swapped - continue to success handling below
            response = swapped
          } else {
            throw await responseError(response, 'Failed to save page')
          }
        }
        const result = await response.json().catch(() => null)

        setLastSaved(new Date())
        setFailure(null) // Clear any previous error
        // After saving as draft, update status to draft (shows "Unpublished Changes" if was published)
        applyWrite('save', 'draft', result?.languages)
        savedDataRef.current = typedData
        markClean()
        onSaveSuccess?.(data)
        reportSave('save', { status: 'draft' }, currentLocale)
      } catch (error) {
        console.error('Error saving page:', error)
        setFailure({ operation: 'save', message: messageOf(error), retry: isConflict(error) ? () => handleSave(data) : undefined })
        onSaveError?.(error instanceof Error ? error : new Error('Unknown error'))
        reportSave('save', { error: messageOf(error) }, currentLocale)
      } finally {
        setIsSaving(false)
      }
    },
    [makeSaveRequest, handleHomepageConflict, markClean, onSaveSuccess, onSaveError, reportSave, currentLocale, applyWrite]
  )

  // Handle publish
  const handlePublish = useCallback(
    async (data: Data) => {
      setIsSaving(true)
      const typedData = data as PuckDataWithMeta
      try {
        let response = await makeSaveRequest(data, { publish: true })

        if (!response.ok) {
          const { data: conflict } = await response.clone().json()

          // Check for homepage conflict error
          if (conflict?.existingHomepage) {
            const swapped = await handleHomepageConflict(
              conflict.existingHomepage,
              data,
              true
            )
            if (!swapped) {
              // User cancelled - don't show error, just return
              setIsSaving(false)
              return
            }
            // Successfully swapped - continue to success handling below
            response = swapped
          } else {
            throw await responseError(response, 'Failed to publish page')
          }
        }
        const result = await response.json().catch(() => null)
        if (result?.doc) setHasDrafts('_status' in result.doc)

        setLastSaved(new Date())
        setFailure(null) // Clear any previous error
        applyWrite('publish', 'published', result?.languages)
        savedDataRef.current = typedData
        markClean()
        onSaveSuccess?.(data)
        reportSave('publish', { status: 'published' }, currentLocale)
      } catch (error) {
        console.error('Error publishing page:', error)
        setFailure({ operation: 'publish', message: messageOf(error), retry: isConflict(error) ? () => handlePublish(data) : undefined })
        onSaveError?.(error instanceof Error ? error : new Error('Unknown error'))
        reportSave('publish', { error: messageOf(error) }, currentLocale)
      } finally {
        setIsSaving(false)
      }
    },
    [makeSaveRequest, handleHomepageConflict, markClean, onSaveSuccess, onSaveError, reportSave, currentLocale, applyWrite]
  )

  // Handle unpublish (revert to draft)
  const unpublish = useCallback(
    async () => {
      setIsSaving(true)
      try {
        // The page goes offline in every language. This one is for what the answer says about it
        const response = await fetch(`${apiEndpoint}/${pageId}${currentLocale ? `?locale=${currentLocale}` : ''}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            _status: 'draft',
            // Draft saves are drafts too; only this takes the live page offline
            unpublish: true,
          }),
        })

        if (!response.ok) {
          throw await responseError(response, 'Failed to unpublish page')
        }

        // The plugin's endpoint before it knew `unpublish` saved a draft and left
        // the page public. Other endpoints do not send `published`.
        const result = await response.json().catch(() => null)
        if (result?.published === false && result.unpublished !== true) {
          throw new Error('The page is still public: the server runs an older version. Reload the editor and try again.')
        }

        setLastSaved(new Date())
        setFailure(null)
        // Nothing is live anymore, so later edits are not "Unpublished changes"
        applyWrite('unpublish', 'draft', result?.languages)
        reportSave('unpublish', { status: 'draft' })
      } catch (error) {
        console.error('Error unpublishing page:', error)
        setFailure({ operation: 'unpublish', message: messageOf(error), retry: isConflict(error) ? unpublish : undefined })
        reportSave('unpublish', { error: messageOf(error) })
      } finally {
        setIsSaving(false)
      }
    },
    [apiEndpoint, pageId, reportSave, applyWrite, currentLocale]
  )

  const handleUnpublish = useCallback(() => {
    const question = publicNames
      ? `This takes the page offline in every language (${publicNames}) and returns it to draft status. Continue?`
      : 'This will unpublish the page and return it to draft status. Continue?'
    if (confirm(question)) void unpublish()
  }, [unpublish, publicNames])

  // Handle data change
  const handleChange = useCallback(
    (data: Data) => {
      // A paste at the top of the page is two Puck actions; only its final
      // state is a change (see pasteBlock)
      if (clipboardRef.current?.isPasting()) return
      latestDataRef.current = data as PuckDataWithMeta
      // Only mark dirty when the data actually differs from the last loaded/saved
      // state. Puck fires onChange for no-op mount-time resolves (which can differ
      // from the loaded data only by undefined-valued keys); treating those as
      // edits produces a spurious "Unsaved" flag on load. isDataEqual is
      // undefined-tolerant so those resolves compare equal and clear the flag.
      if (isDataEqual(data, savedDataRef.current)) {
        markClean()
      } else {
        markDirty()
      }
      onChangeProp?.(data)
    },
    [markClean, markDirty, onChangeProp]
  )

  // Handle back navigation
  const handleBack = useCallback(() => {
    if (hasUnsavedChanges) {
      if (!confirm('You have unsaved changes. Are you sure you want to leave?')) {
        return
      }
    }
    if (backUrl) {
      router.push(backUrl)
    } else {
      router.back()
    }
  }, [hasUnsavedChanges, router, backUrl])

  // Handle preview (opens in new tab)
  const handlePreview = useCallback(() => {
    const rootProps = latestDataRef.current?.root?.props
    const currentSlug = rootProps?.slug || pageSlug
    const isHomepage = rootProps?.isHomepage === true
    let url: string
    if (typeof previewUrl === 'function') {
      // If homepage, pass '/' to the function, otherwise pass the slug
      url = previewUrl(isHomepage ? '' : currentSlug)
    } else if (previewUrl) {
      url = previewUrl
    } else {
      // If homepage, navigate to root, otherwise use slug
      url = isHomepage ? '/' : `/${currentSlug}`
    }
    window.open(url, '_blank')
  }, [pageSlug, previewUrl])

  // Handle opening preview modal
  const handleOpenPreview = useCallback(() => {
    setIsPreviewOpen(true)
  }, [])

  // Keyed on the individual options so an inline `dnd` object from the caller
  // doesn't hand <Puck> a new reference on every render
  const dndConfig = useMemo<DndConfig>(
    () => ({ enableDragHandle: true, ...dnd }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dnd?.enableDragHandle, dnd?.behavior, dnd?.disableAutoScroll, dnd?.disableOutlineDrag],
  )

  // Read by EditorHeaderActions; kept out of the overrides below
  const saveState = useMemo<EditorSaveState>(
    () => ({
      onBack: handleBack, isSaving, hasUnsavedChanges, lastSaved, documentStatus, wasPublished, languages, language: currentLocale, isUnstored: Boolean(contentFrom), newBlocks,
      saveError: failure?.message,
      saveErrorTitle: failure ? FAILURE_TITLES[failure.operation] : undefined,
      onRetry: failure?.retry && (() => {
        setFailure(null)
        failure.retry!()
      }),
    }),
    [handleBack, isSaving, hasUnsavedChanges, lastSaved, documentStatus, wasPublished, languages, currentLocale, contentFrom, newBlocks, failure],
  )

  // Memoized overrides. Puck remounts what an override renders whenever the
  // override changes, so nothing that changes on an edit or save belongs in
  // these dependencies (see EditorSaveStateContext)
  const overrides = useMemo<Partial<PuckOverrides>>(
    () => withEditorBlockActions({
      headerActions: ({ children }: { children: ReactNode }) => (
        <EditorHeaderActions
          onPreview={handlePreview}
          onSave={handleSave}
          onPublish={handlePublish}
          onUnpublish={hasDrafts ? handleUnpublish : undefined}
          onOpenPreview={handleOpenPreview}
          onLanguageChange={openLanguage}
          actionsStart={headerActionsStart}
          actionsEnd={headerActionsEnd}
          pageId={pageId}
          apiEndpoint={apiEndpoint}
          onDismissError={() => setFailure(null)}
          showVersionHistory={false}
          showPublish={canPublish}
          showPreviewDarkModeToggle={showPreviewDarkModeToggle}
          layouts={layouts}
          layoutStyles={layoutStyles}
          layoutKey={layoutKey}
        >
          {children}
        </EditorHeaderActions>
      ),
      // Always wrap iframe for richtext styles injection and theme-aware background
      iframe: ({ children, document }: { children: ReactNode; document?: Document }) => (
        <EditorIframe
          document={document}
          layouts={layouts}
          layoutStyles={layoutStyles}
          layoutKey={layoutKey}
          editorStylesheets={baseStylesheets}
          editorCss={baseCss}
        >
          {children}
        </EditorIframe>
      ),
      // Merge custom overrides; withEditorBlockActions then adds show/hide and
      // copy/paste to the resulting actionBar, componentOverlay, iframe and
      // puck overrides without replacing them
      ...customOverrides,
    }, clipboard),
    [
      handlePreview,
      handleSave,
      handlePublish,
      handleUnpublish,
      hasDrafts,
      handleOpenPreview,
      openLanguage,
      headerActionsStart,
      headerActionsEnd,
      pageId,
      apiEndpoint,
      layouts,
      layoutStyles,
      layoutKey,
      customOverrides,
      clipboard,
      baseStylesheets,
      baseCss,
      canPublish,
      showPreviewDarkModeToggle,
    ]
  )

  // Default plugins - headingAnalyzer is always included unless plugins is explicitly false
  const defaultPlugins: PuckPlugin[] = [headingAnalyzer]

  // Restoring a version has already persisted that data server-side, so it
  // becomes the new saved baseline. Without this, the `setData` dispatch the
  // restore performs fires an onChange that diffs against the pre-restore
  // baseline and immediately re-flags the (already saved) document as dirty.
  const handleRestoreSuccess = useCallback(
    (restoredData?: Data, status?: 'draft' | 'published', report?: LanguageReport) => {
      if (restoredData) {
        const typedData = restoredData as PuckDataWithMeta
        savedDataRef.current = typedData
        latestDataRef.current = typedData
      }
      applyWrite('restore', status, report)
      markClean()
    },
    [markClean, applyWrite]
  )

  // Version history plugin for the plugin rail
  const versionHistoryPlugin = useMemo(() => {
    if (!pageId) return null
    return createVersionHistoryPlugin({
      pageId,
      apiEndpoint,
      onRestoreSuccess: handleRestoreSuccess,
    })
  }, [pageId, apiEndpoint, handleRestoreSuccess])

  // Fetch AI prompts client-side when prompts collection is enabled
  // This allows prompts to update in real-time when edited via the prompt editor panel
  const { prompts: clientPrompts, loading: promptsLoading } = useAiPrompts(
    '/api/puck/ai-prompts',
    enableAi && hasPromptsCollection
  )

  // Use refs to store the latest prompts so onClick handlers can access current values
  // without causing the plugin to be recreated (which would cause Puck to remount panels)
  const clientPromptsRef = useRef(clientPrompts)
  clientPromptsRef.current = clientPrompts
  const staticPromptsRef = useRef(aiOptions?.examplePrompts)
  staticPromptsRef.current = aiOptions?.examplePrompts

  // AI plugin - statically imported, only instantiated when enabled
  // IMPORTANT: We intentionally exclude clientPrompts and aiOptions.examplePrompts from deps
  // to prevent plugin recreation. The onClick handlers use refs to access current prompts.
  const aiPlugin = useMemo(() => {
    if (!enableAi) return null
    // Don't create plugin until prompts are loaded (when using prompts collection)
    if (hasPromptsCollection && promptsLoading) return null

    // Use client-fetched prompts when prompts collection is enabled,
    // otherwise fall back to static props from config
    // NOTE: We read from refs in onClick to get current values without causing re-renders
    const getPrompts = () => hasPromptsCollection
      ? (clientPromptsRef.current || [])
      : (staticPromptsRef.current || [])

    // Get initial prompts for labels (labels are stable, only prompts text might change)
    const initialPrompts = getPrompts()

    // Convert our { label, prompt } format to plugin's { label, onClick } format
    // The plugin expects onClick to send the message via window.__PUCK_AI.sendMessage
    const convertedPrompts = initialPrompts.map((item, index) => ({
      label: item.label,
      onClick: () => {
        // Access current prompts via ref to get latest values
        const currentPrompts = getPrompts()
        const currentPrompt = currentPrompts[index]?.prompt || item.prompt
        // Use Puck AI's global API to send the prompt as a user message
        // sendMessage accepts { text: string } as a simpler format
        if (typeof window !== 'undefined' && (window as any).__PUCK_AI?.sendMessage) {
          ;(window as any).__PUCK_AI.sendMessage({ text: currentPrompt })
        }
      },
    }))

    return createAiPlugin({
      host: aiOptions?.host || '/api/puck/ai',
      chat: {
        examplePrompts: convertedPrompts.length > 0 ? convertedPrompts : undefined,
      },
      prepareRequest: aiOptions?.prepareRequest,
      scrollTracking: aiOptions?.scrollTracking,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally omit prompt arrays to prevent recreation
  }, [enableAi, hasPromptsCollection, promptsLoading, aiOptions?.host])

  // Prompt editor plugin - for managing AI prompts in the plugin rail
  const promptEditorPlugin = useMemo(() => {
    if (!enableAi || !hasPromptsCollection) return null

    try {
      // Dynamic require to avoid errors if module not available
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createPromptEditorPlugin } = require('../ai/plugins/promptEditorPlugin')
      return createPromptEditorPlugin({
        apiEndpoint: '/api/puck/ai-prompts',
      })
    } catch (e) {
      console.warn('[PuckEditor] Failed to load prompt editor plugin:', e)
      return null
    }
  }, [enableAi, hasPromptsCollection])

  // Context editor plugin - for managing AI context in the plugin rail
  const contextEditorPlugin = useMemo(() => {
    if (!enableAi || !hasContextCollection) return null

    try {
      // Dynamic require to avoid errors if module not available
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createContextEditorPlugin } = require('../ai/plugins/contextEditorPlugin')
      return createContextEditorPlugin({
        apiEndpoint: '/api/puck/ai-context',
      })
    } catch (e) {
      console.warn('[PuckEditor] Failed to load context editor plugin:', e)
      return null
    }
  }, [enableAi, hasContextCollection])

  const resolvedPlugins = useMemo(() => {
    if (plugins === false) return undefined
    const base = !plugins || plugins.length === 0 ? defaultPlugins : [...defaultPlugins, ...plugins]

    // Add version history plugin if available
    if (versionHistoryPlugin) {
      base.push(versionHistoryPlugin)
    }

    // Add AI plugin if enabled
    if (aiPlugin) {
      base.push(aiPlugin)
    }

    // Add prompt editor plugin if enabled
    if (promptEditorPlugin) {
      base.push(promptEditorPlugin)
    }

    // Add context editor plugin if enabled
    if (contextEditorPlugin) {
      base.push(contextEditorPlugin)
    }

    return base
  }, [plugins, versionHistoryPlugin, aiPlugin, promptEditorPlugin, contextEditorPlugin])

  const previewServer = useMemo(
    () => serverPreview && { ...serverPreview, ...(collection ? { page: { collection, id: pageId } } : {}) },
    [serverPreview, collection, pageId],
  )

  // Payload's own type for an ID is a number on some databases, and an app may pass it on as it is
  const editorPage = useMemo<EditorPage>(
    () => ({ ...(collection ? { collection } : {}), id: String(pageId), ...(currentLocale ? { locale: currentLocale } : {}) }),
    [collection, pageId, currentLocale],
  )

  const editorContent = (
    <EditorLocale.Provider value={currentLocale}>
    <EditorPageContext.Provider value={editorPage}>
      {/* Dark mode CSS injection - automatically detects PayloadCMS dark mode */}
      {autoDetectDarkMode && <DarkModeStyles />}
      {/* Puck lays out its panels and auto-zooms the canvas against this box, so
          it must be the full viewport -- not a guess at what admin chrome leaves. */}
      <div ref={editorRootRef} {...{ [PUCK_EDITOR_ROOT_ATTRIBUTE]: '' }} style={{ height: '100dvh' }}>
        <EditorSaveStateContext.Provider value={saveState}>
        <PreviewModeContext.Provider value={previewMode}>
          <Puck
            config={config}
            data={dataWithSlug}
            onChange={handleChange}
            onPublish={handlePublish}
            headerTitle={pageTitle}
            plugins={resolvedPlugins}
            viewports={enableViewports ? DEFAULT_VIEWPORTS : undefined}
            overrides={overrides}
            iframe={PUCK_IFRAME_CONFIG}
            dnd={dndConfig}
            _experimentalFullScreenCanvas={experimentalFullScreenCanvas}
          />
        </PreviewModeContext.Provider>
        </EditorSaveStateContext.Provider>
      </div>
      {contentFrom && currentLocale && <BorrowedContentNotice language={nameOf(currentLocale) ?? currentLocale} from={nameOf(contentFrom) ?? contentFrom} />}
      <PreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        data={latestDataRef.current}
        pageTitle={pageTitle}
        onOpenInNewTab={handlePreview}
        layouts={layouts}
        layoutStyles={layoutStyles}
        layoutKey={layoutKey}
        isDarkMode={previewMode.chosen}
        hasUnsavedChanges={hasUnsavedChanges}
        editorStylesheets={baseStylesheets}
        editorCss={baseCss}
        config={config}
        server={previewServer}
      />
    </EditorPageContext.Provider>
    </EditorLocale.Provider>
  )

  // Wrap with ThemeProvider if theme is provided
  if (theme) {
    return <ThemeProvider theme={theme}>{editorContent}</ThemeProvider>
  }

  return editorContent
}
