'use client'

import { memo, useEffect, useMemo, useState, useCallback, createContext, useContext, type ReactNode, type ComponentType } from 'react'
import { createUsePuck } from '@puckeditor/core'
import type { LayoutDefinition } from '../../layouts/index.js'
import { backgroundValueToCSS, type BackgroundValue } from '../../fields/shared.js'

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

/**
 * Internal layout config used by the iframe wrapper
 */
interface InternalLayoutConfig {
  /** Not set: the site's own CSS decides */
  background?: string
  isDark: boolean
  header?: ComponentType
  footer?: ComponentType
  stickyHeaderHeight?: number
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
   * Stylesheet URLs to render inside the iframe.
   * These are merged from PuckConfigProvider and layout-specific settings.
   * Use this to provide frontend CSS (Tailwind, CSS variables, etc.) that
   * header/footer components need for proper styling.
   *
   * Rendered as ordinary React children (not host-document resources), so
   * this CSS only ever affects the iframe's own document, never the
   * Payload admin page it's embedded in.
   */
  editorStylesheets?: string[]
  /**
   * Raw CSS to render inside the iframe.
   * Merged from PuckConfigProvider and layout-specific settings.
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

/**
 * Default layout config
 */
const DEFAULT_LAYOUT_CONFIG: InternalLayoutConfig = {
  isDark: false,
}

/** The settings of the layout the page has now, also after it is changed in the sidebar. */
export function useCanvasLayout({
  layouts,
  layoutStyles,
  layoutKey = 'pageLayout',
  defaultLayout = 'default',
}: Pick<IframeWrapperProps, 'layouts' | 'layoutStyles' | 'layoutKey' | 'defaultLayout'>): InternalLayoutConfig {
  const layoutValue = usePuck((s) => (s.appState.data.root?.props as Record<string, unknown> | undefined)?.[layoutKey])
  return useMemo(() => {
    if (!layouts) {
      return layoutStyles?.[layoutValue as string] || layoutStyles?.[defaultLayout] || DEFAULT_LAYOUT_CONFIG
    }
    const layout =
      layouts.find(({ value }) => value === layoutValue) ?? layouts.find(({ value }) => value === defaultLayout)
    if (!layout) return DEFAULT_LAYOUT_CONFIG
    return {
      background: layout.editorBackground,
      isDark: layout.editorDarkMode ?? false,
      header: layout.header,
      footer: layout.footer,
      stickyHeaderHeight: layout.stickyHeaderHeight,
    }
  }, [layouts, layoutStyles, layoutValue, defaultLayout])
}

const FALLBACK_STYLES_ID = 'puck-canvas-fallback-styles'

const DARK_TEXT = { color: '#1f2937', luminance: 0.0232 }
const LIGHT_TEXT = { color: '#ffffff', luminance: 1 }

/**
 * The luminance of what shows behind the page: the background of `<body>`, over
 * that of `<html>`, over white, whether the canvas or the site set it.
 * Undefined for a gradient or picture, and where it can't be measured.
 */
function backgroundLuminance(doc: Document): number | undefined {
  const { documentElement: html, body, defaultView: view } = doc
  const context = doc.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!view || !context) return undefined
  // The color it ends up with, not one on the way there
  for (const { style } of [html, body]) style.setProperty('transition', 'none', 'important')
  const [below, above] = [html, body].map((element) => {
    const { backgroundColor, backgroundImage } = view.getComputedStyle(element)
    // url(…) or a gradient
    return { color: backgroundColor, hasImage: backgroundImage.includes('(') }
  })
  for (const { style } of [html, body]) style.removeProperty('transition')

  // Drawn, because a color can also be in oklch() and the like
  const draw = (...colors: string[]) => {
    context.clearRect(0, 0, 1, 1)
    for (const color of colors) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
    }
    return [...context.getImageData(0, 0, 1, 1).data]
  }
  const coversHtml = draw(above.color)[3] === 255
  if (above.hasImage || (below.hasImage && !coversHtml)) return undefined
  const [red, green, blue] = draw('#ffffff', below.color, above.color).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}

/** White text if `preferLight`, else dark text, unless that is hard to read on the background. */
function readableText(preferLight: boolean, background: number | undefined): string {
  const [preferred, other] = preferLight ? [LIGHT_TEXT, DARK_TEXT] : [DARK_TEXT, LIGHT_TEXT]
  if (background === undefined) return preferred.color
  const [low, high] = [background, preferred.luminance].sort((a, b) => a - b)
  return (high + 0.05) / (low + 0.05) < 3 ? other.color : preferred.color
}

/**
 * Colors the canvas without getting in the way of the site's own CSS.
 *
 * A page background is part of the page, so it always applies. A layout's
 * `editorBackground` was chosen for the layout's own mode: there it applies too.
 * In the other mode it is only a fallback, or a light background would stay
 * under the site's dark-mode text. The text color that goes with either is
 * always a fallback. Without a background the page is left as the site has it.
 *
 * Fallbacks are in the first cascade layer, below any rule of the site, and on
 * `<html>`, below what the site sets on either `<html>` or `<body>`.
 */
function applyCanvasColors(
  doc: Document,
  layout: InternalLayoutConfig,
  isDark: boolean,
  pageBackground: BackgroundValue | null | undefined,
) {
  const { documentElement: html, body } = doc

  // Supports both patterns: CSS classes (.dark/.light) and data attributes ([data-theme='dark'])
  html.classList.toggle('dark', isDark)
  html.classList.toggle('light', !isDark)
  html.setAttribute('data-theme', isDark ? 'dark' : 'light')

  // A browser shows a page without a background on white. The frame is see-through
  const frame = doc.defaultView?.frameElement as HTMLElement | null | undefined
  if (frame) frame.style.backgroundColor = '#ffffff'

  const pageStyles = backgroundValueToCSS(pageBackground)
  const hasPageBackground = Object.keys(pageStyles).length > 0
  const inLayoutMode = isDark === layout.isDark

  for (const property of ['background', 'mask-image', '-webkit-mask-image']) body.style.removeProperty(property)
  if (hasPageBackground) {
    // A solid color would stay under a gradient or picture of the site's
    body.style.backgroundImage = 'none'
    Object.assign(body.style, pageStyles)
  } else if (layout.background && inLayoutMode) {
    body.style.background = layout.background
    body.style.backgroundAttachment = 'fixed'
  }
  body.style.minHeight = '100vh'

  let fallback = doc.getElementById(FALLBACK_STYLES_ID)
  if (!fallback) {
    fallback = doc.createElement('style')
    fallback.id = FALLBACK_STYLES_ID
    // The first layer named is the weakest
    doc.head.prepend(fallback)
  }
  // Through a property, so that the value can't end the rule it is in
  if (layout.background) html.style.setProperty('--puck-canvas-background', layout.background)
  else html.style.removeProperty('--puck-canvas-background')
  // flow-root keeps the first block's margin inside <body>, or this shows above the site's own background
  const background =
    layout.background && !hasPageBackground && !inLayoutMode
      ? 'html { background: var(--puck-canvas-background); background-attachment: fixed; } body { display: flow-root; }'
      : ''
  // First without the text color, which depends on whose background shows
  fallback.textContent = `@layer puck-canvas-fallback { ${background} }`
  if (hasPageBackground || layout.background) {
    const color = readableText(hasPageBackground ? isDark : layout.isDark, backgroundLuminance(doc))
    fallback.textContent = `@layer puck-canvas-fallback { ${background} html { color: ${color}; } }`
  }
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

  // Resolve relative stylesheet URLs to absolute URLs. Puck's iframe uses
  // srcDoc, whose relative-URL resolution can't be relied on to match the
  // host origin, so resolve explicitly against window.location.origin.
  const resolvedStylesheets = useMemo(() => {
    if (!editorStylesheets || editorStylesheets.length === 0) return []
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return editorStylesheets.map((href) => (href.startsWith('/') ? `${origin}${href}` : href))
  }, [editorStylesheets])

  // Track which stylesheet URLs have finished loading (or errored, which we
  // also count as "settled" so a broken URL can't block rendering forever).
  // This accumulates across the component's lifetime rather than resetting
  // per-layout: if a layout switches back to a previously-loaded stylesheet,
  // it's already known-loaded and doesn't need to be waited on again.
  const [loadedHrefs, setLoadedHrefs] = useState<ReadonlySet<string>>(() => new Set())
  const markLoaded = useCallback((href: string) => {
    setLoadedHrefs((prev) => (prev.has(href) ? prev : new Set(prev).add(href)))
  }, [])

  // Gate rendering children until every currently-relevant stylesheet has
  // settled, to avoid a flash of unstyled content. Vacuously true when there
  // are no stylesheets to wait for.
  const stylesReady = resolvedStylesheets.every((href) => loadedHrefs.has(href))

  // Safety net: a <link>'s onLoad can fail to fire for a resource that's
  // already complete in the browser cache before React attaches the
  // handler (a known browser quirk, and the exact reason the pre-refactor
  // implementation carried this same fallback). Without it, a missed event
  // leaves `stylesReady` false forever, permanently blanking the iframe --
  // worse than the FOUC this whole mechanism exists to prevent. `markLoaded`
  // is idempotent, so this is a harmless no-op if the real event already
  // fired first.
  useEffect(() => {
    const timers = resolvedStylesheets.map((href) => setTimeout(() => markLoaded(href), 2000))
    return () => timers.forEach(clearTimeout)
  }, [resolvedStylesheets, markLoaded])

  useEffect(() => {
    if (!iframeDoc) return

    applyCanvasColors(iframeDoc, layoutConfig, isDark, pageBackground)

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
  }, [iframeDoc, layoutConfig, pageBackground, isDark, stylesReady, editorCss])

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

  // Stylesheet <link>/<style> elements, rendered as ordinary React children.
  // Because these render inside the iframe's own portaled tree (not the host
  // document), this CSS only ever applies inside the iframe -- it can never
  // reach the Payload admin page. Being ordinary (non-resource) elements,
  // React's normal reconciliation adds/removes/updates them correctly on
  // every render, including layout switches that change which stylesheets
  // apply -- no special keying tricks needed.
  const styleElements = (
    <>
      {resolvedStylesheets.map((href) => (
        <link
          key={href}
          rel="stylesheet"
          href={href}
          onLoad={() => markLoaded(href)}
          onError={() => markLoaded(href)}
        />
      ))}
      {editorCss ? <style>{editorCss}</style> : null}
    </>
  )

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
        {stylesReady && (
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
      {stylesReady && <div>{children}</div>}
    </PuckPreviewThemeContext.Provider>
  )
})
