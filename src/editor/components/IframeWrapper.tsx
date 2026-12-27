'use client'

import { memo, useEffect, useMemo, createContext, useContext, type ReactNode, type ComponentType } from 'react'
import { createUsePuck } from '@puckeditor/core'
import type { LayoutDefinition } from '../../layouts/index.js'
import type { BackgroundValue } from '../../fields/shared.js'
import { applyPageColors, layoutValue, resolvePageLayout, usePageStyles, type LayoutSettings, type PageLayout } from './pageFrame.js'

// Create usePuck hook for accessing editor state
const usePuck = createUsePuck()

/**
 * Context for preview dark mode state.
 * - `null` = not inside the editor (use DOM-based theme detection)
 * - `boolean` = inside the editor, indicates current dark mode state
 *
 * This allows Puck components to reactively respond to preview theme changes
 * without polling or MutationObserver hacks.
 */
export const PuckPreviewThemeContext = createContext<boolean | null>(null)

/**
 * Hook to get the current preview theme from IframeWrapper context.
 *
 * @returns `null` if not inside the editor, or a `boolean` indicating dark mode state
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const previewTheme = usePuckPreviewTheme()
 *
 *   // If in editor, use context; otherwise fall back to DOM
 *   const isDark = previewTheme !== null
 *     ? previewTheme
 *     : document.documentElement.getAttribute('data-theme') === 'dark'
 *
 *   return <div className={isDark ? 'dark-styles' : 'light-styles'}>...</div>
 * }
 * ```
 */
export const usePuckPreviewTheme = () => useContext(PuckPreviewThemeContext)

/**
 * Layout style configuration for theme-aware preview
 * @deprecated Use LayoutDefinition with editorBackground and editorDarkMode instead
 */
export interface LayoutStyle {
  /**
   * CSS background value (color, gradient, etc.)
   */
  background: string
  /**
   * Whether this layout uses dark mode styling
   */
  isDark: boolean
  /**
   * Header component to render above the page content in the editor preview
   */
  header?: ComponentType
  /**
   * Footer component to render below the page content in the editor preview
   */
  footer?: ComponentType
}

export interface IframeWrapperProps {
  children: ReactNode
  /**
   * The iframe document to apply styles to
   */
  document?: Document
  /**
   * Layout definitions - the primary way to configure layouts.
   * Reads header, footer, editorBackground, and editorDarkMode from each layout.
   */
  layouts?: LayoutDefinition[]
  /**
   * Layout style configurations keyed by layout value
   * @deprecated Use `layouts` prop instead
   */
  layoutStyles?: Record<string, LayoutStyle>
  /**
   * Key in root.props to read layout value from
   * @default 'pageLayout'
   */
  layoutKey?: string
  /**
   * Default layout to use if none specified
   * @default 'default'
   */
  defaultLayout?: string
  /**
   * Stylesheet URLs to render inside the iframe. Those of the page's layout are added.
   * Use this to provide frontend CSS (Tailwind, CSS variables, etc.) that
   * header/footer components need for proper styling.
   *
   * Rendered as ordinary React children (not host-document resources), so
   * this CSS only ever affects the iframe's own document, never the
   * Payload admin page it's embedded in.
   */
  editorStylesheets?: string[]
  /**
   * Raw CSS to render inside the iframe. That of the page's layout is added.
   * Useful for CSS variables or style overrides.
   */
  editorCss?: string
  /**
   * Override the layout's dark mode setting for the preview.
   * When true, forces dark mode in the preview iframe.
   * When false, forces light mode in the preview iframe.
   * When undefined, uses the layout's editorDarkMode setting.
   */
  previewDarkModeOverride?: boolean
}

/** The settings of the layout the page has now, also after it is changed in the sidebar. */
export function useCanvasLayout({ layouts, layoutStyles, layoutKey, defaultLayout }: LayoutSettings): PageLayout {
  const value = usePuck((s) => layoutValue(s.appState.data, layoutKey))
  return useMemo(
    () => resolvePageLayout(value, { layouts, layoutStyles, defaultLayout }),
    [value, layouts, layoutStyles, defaultLayout],
  )
}

/**
 * Theme-aware iframe wrapper component
 *
 * Uses usePuck to read the pageLayout from root.props and applies
 * appropriate background and theme class to the preview iframe.
 *
 * @example
 * ```tsx
 * // Using layouts (recommended)
 * const overrides = {
 *   iframe: ({ children, document }) => (
 *     <IframeWrapper
 *       document={document}
 *       layouts={[
 *         { value: 'default', label: 'Default', header: Header, footer: Footer },
 *         { value: 'landing', label: 'Landing', editorBackground: '#f8fafc' },
 *       ]}
 *     >
 *       {children}
 *     </IframeWrapper>
 *   ),
 * }
 * ```
 */
export const IframeWrapper = memo(function IframeWrapper({
  children,
  document: iframeDoc,
  layouts,
  layoutStyles,
  layoutKey,
  defaultLayout,
  editorStylesheets,
  editorCss,
  previewDarkModeOverride,
}: IframeWrapperProps) {
  const appState = usePuck((s) => s.appState)

  // Check if we're in interactive mode (links should be clickable)
  const isInteractive = appState.ui.previewMode === 'interactive'

  // Read page-level overrides from root props
  const rootProps = appState.data.root?.props as Record<string, unknown> | undefined
  const layoutConfig = useCanvasLayout({ layouts, layoutStyles, layoutKey, defaultLayout })

  // Page-level overrides
  const showHeaderOverride = rootProps?.showHeader as 'default' | 'show' | 'hide' | undefined
  const showFooterOverride = rootProps?.showFooter as 'default' | 'show' | 'hide' | undefined
  const pageBackground = rootProps?.pageBackground as BackgroundValue | null | undefined

  const isDark = previewDarkModeOverride ?? layoutConfig.isDark

  const { styleElements, stylesReady, showPage } = usePageStyles(layoutConfig, editorStylesheets, editorCss)

  useEffect(() => {
    if (!iframeDoc) return

    applyPageColors(iframeDoc, layoutConfig, isDark, pageBackground)

    // Inject richtext-output styles into the iframe for proper heading/list rendering
    const RICHTEXT_STYLES_ID = 'puck-richtext-output-styles'
    if (!iframeDoc.getElementById(RICHTEXT_STYLES_ID)) {
      const style = iframeDoc.createElement('style')
      style.id = RICHTEXT_STYLES_ID
      style.textContent = `
        /* Rich Text Output Styles for Puck Preview */
        .richtext-output {
          font-size: 1.125rem;
          line-height: 1.75;
          color: inherit;
        }
        .richtext-output h1 {
          margin-top: 2rem;
          margin-bottom: 1rem;
          font-weight: 700;
          font-size: 2.25rem;
          line-height: 1.2;
        }
        .richtext-output h1:first-child { margin-top: 0; }
        .richtext-output h2 {
          margin-top: 2rem;
          margin-bottom: 1rem;
          font-weight: 700;
          font-size: 1.875rem;
          line-height: 1.25;
        }
        .richtext-output h2:first-child { margin-top: 0; }
        .richtext-output h3 {
          margin-top: 2rem;
          margin-bottom: 1rem;
          font-weight: 700;
          font-size: 1.5rem;
          line-height: 1.3;
        }
        .richtext-output h3:first-child { margin-top: 0; }
        .richtext-output h4 {
          margin-top: 2rem;
          margin-bottom: 1rem;
          font-weight: 700;
          font-size: 1.25rem;
          line-height: 1.35;
        }
        .richtext-output h4:first-child { margin-top: 0; }
        .richtext-output p {
          margin-bottom: 1.25rem;
        }
        .richtext-output p:last-child { margin-bottom: 0; }
        .richtext-output ul {
          margin-bottom: 1.25rem;
          padding-left: 2rem;
          list-style-type: disc !important;
        }
        .richtext-output ol {
          margin-bottom: 1.25rem;
          padding-left: 2rem;
          list-style-type: decimal !important;
        }
        .richtext-output li {
          margin-bottom: 0.5rem;
          display: list-item !important;
        }
        .richtext-output li::marker {
          color: currentColor;
        }
        .richtext-output ul ul,
        .richtext-output ol ul {
          list-style-type: circle !important;
          margin-top: 0.5rem;
          margin-bottom: 0;
        }
        .richtext-output ul ul ul,
        .richtext-output ol ul ul {
          list-style-type: square !important;
        }
        .richtext-output ol ol,
        .richtext-output ul ol {
          list-style-type: lower-alpha !important;
          margin-top: 0.5rem;
          margin-bottom: 0;
        }
        .richtext-output blockquote {
          margin: 1.5rem 0;
          padding-left: 1.5rem;
          border-left: 4px solid #e5e7eb;
          font-style: italic;
        }
        .richtext-output a {
          color: #2563eb;
          text-decoration: underline;
        }
        .richtext-output a:hover { opacity: 0.8; }
        .richtext-output code {
          background-color: #f3f4f6;
          padding: 0.125rem 0.25rem;
          border-radius: 0.25rem;
          font-size: 0.875rem;
        }
        .richtext-output mark {
          background-color: #fef08a;
          padding: 0.125rem 0.25rem;
          border-radius: 0.125rem;
        }
        .richtext-output s,
        .richtext-output strike {
          text-decoration: line-through;
        }
        @media (max-width: 768px) {
          .richtext-output { font-size: 1rem; }
          .richtext-output h1 { font-size: 1.875rem; }
          .richtext-output h2 { font-size: 1.5rem; }
          .richtext-output h3 { font-size: 1.25rem; }
        }
      `
      iframeDoc.head.appendChild(style)
    }
  }, [iframeDoc, layoutConfig, pageBackground, isDark, stylesReady, styleElements])

  // Get header/footer components from layout config
  const LayoutHeader = layoutConfig.header
  const LayoutFooter = layoutConfig.footer

  // Determine header/footer visibility based on page-level overrides
  // 'default' or undefined = use layout setting
  // 'show' = always show (even if layout doesn't have one - use layout's component)
  // 'hide' = always hide
  const shouldShowHeader =
    showHeaderOverride === 'hide'
      ? false
      : showHeaderOverride === 'show'
        ? !!LayoutHeader
        : !!LayoutHeader

  const shouldShowFooter =
    showFooterOverride === 'hide'
      ? false
      : showFooterOverride === 'show'
        ? !!LayoutFooter
        : !!LayoutFooter

  // If we have header or footer to show, wrap in flex container to ensure proper layout
  if (shouldShowHeader || shouldShowFooter) {
    // Calculate content padding for sticky headers (only if header is actually shown)
    const contentStyle: React.CSSProperties = {
      flex: 1,
      position: 'relative',
      // Add padding-top for sticky headers so content doesn't render behind them
      ...(shouldShowHeader && layoutConfig.stickyHeaderHeight && { paddingTop: layoutConfig.stickyHeaderHeight }),
    }

    // Disable pointer events on header/footer in edit mode to prevent accidental clicks
    const headerFooterStyle: React.CSSProperties = isInteractive
      ? {}
      : { pointerEvents: 'none' }

    return (
      <PuckPreviewThemeContext.Provider value={isDark}>
        {styleElements}
        {showPage && (
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
            {shouldShowHeader && LayoutHeader && (
              <div style={headerFooterStyle}>
                <LayoutHeader />
              </div>
            )}
            <div style={contentStyle}>{children}</div>
            {shouldShowFooter && LayoutFooter && (
              <div style={headerFooterStyle}>
                <LayoutFooter />
              </div>
            )}
          </div>
        )}
      </PuckPreviewThemeContext.Provider>
    )
  }

  return (
    <PuckPreviewThemeContext.Provider value={isDark}>
      {styleElements}
      {showPage && <div>{children}</div>}
    </PuckPreviewThemeContext.Provider>
  )
})
