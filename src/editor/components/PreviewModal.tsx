'use client'

import { Component, useContext, useState, memo, useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Data as PuckData, Config as PuckConfig } from '@puckeditor/core'

/**
 * Editor-only props that should be stripped from data before preview rendering.
 * These props are used for editor/panel synchronization and shouldn't affect
 * how content renders in the preview.
 */
const EDITOR_ONLY_PROPS = ['editorPreviewFilter'] as const

/**
 * Copies the data without the editor-only props of its blocks, at any depth
 * (found by shape: an object with a string `type` and a `props` object). This
 * keeps the preview rendering as the frontend would, and an integration that
 * changes what it gets can't change the page being edited.
 */
function stripEditorOnlyProps(data: PuckData): PuckData {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip)
    // Only plain objects are rebuilt: a Date, a class instance, or a React
    // element (a plain object marked by $$typeof) passes through untouched
    if (!value || typeof value !== 'object') return value
    const proto = Object.getPrototypeOf(value)
    if ((proto !== Object.prototype && proto !== null) || '$$typeof' in value) return value
    const record = value as Record<string, unknown>
    const isBlock = typeof record.type === 'string' && !!record.props && typeof record.props === 'object'
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(record)) out[key] = strip(item)
    if (isBlock) {
      const props = { ...(out.props as Record<string, unknown>) }
      for (const prop of EDITOR_ONLY_PROPS) delete props[prop]
      out.props = props
    }
    return out
  }
  return strip(data) as PuckData
}

/** Tests only. */
export const stripEditorOnlyPropsForTests = stripEditorOnlyProps

import {
  X,
  ExternalLink,
} from 'lucide-react'
import { EditorLocale, previewLoaders, type PreviewConfig } from '../integration.js'
import { previewSteps, type PreviewServer } from '../serverPreview.js'
import { PageRenderer } from '../../render/PageRenderer.js'
import type { LayoutDefinition } from '../../layouts/index.js'
import { overlayColors } from '../overlayColors.js'
import type { BackgroundValue } from '../../fields/shared.js'
import { PuckPreviewThemeContext, type LayoutStyle } from './IframeWrapper.js'
import { applyPageColors, hasOwnBackground, layoutValue, resolvePageLayout, usePageStyles, type PageLayout } from './pageFrame.js'

export interface PreviewModalProps {
  /**
   * Whether the modal is open
   */
  isOpen: boolean
  /**
   * Handler for closing the modal
   */
  onClose: () => void
  /**
   * Puck data to render in the preview
   */
  data: PuckData | null
  /**
   * Page title for the modal header
   */
  pageTitle?: string
  /**
   * Handler for opening the page in a new tab
   */
  onOpenInNewTab?: () => void
  /**
   * Available layouts for rendering
   */
  layouts?: LayoutDefinition[]
  /**
   * Whether there are unsaved changes in the editor
   */
  hasUnsavedChanges?: boolean
  /**
   * @deprecated No longer used: a link opens in a new tab, so nothing needs saving first
   */
  onSave?: () => Promise<void>
  /**
   * @deprecated No longer used, like `onSave`
   */
  isSaving?: boolean
  /**
   * Layout backgrounds and modes for a page without `layouts`
   * @deprecated Use `layouts` instead
   */
  layoutStyles?: Record<string, LayoutStyle>
  /**
   * Key in root.props to read the layout from
   * @default 'pageLayout'
   */
  layoutKey?: string
  /**
   * Show the page in dark (true) or light (false) mode.
   * Not set: the mode of the page's layout.
   */
  isDarkMode?: boolean
  /**
   * Stylesheet URLs of the site, for the frame the page is shown in. Those of
   * the page's layout are added.
   */
  editorStylesheets?: string[]
  /**
   * Raw CSS for the frame the page is shown in. That of the page's layout is added.
   */
  editorCss?: string
  /**
   * Puck configuration with components for rendering.
   * Required for custom components to render correctly in the preview.
   */
  config?: PuckConfig
  /** Has the page prepared on the server, by the same code as on the site */
  server?: PreviewServer
}

// Styles
const styles = {
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 9990,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: overlayColors.background,
  } as CSSProperties,
  bar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    flexShrink: 0,
    padding: '6px 12px',
    fontSize: '14px',
    color: overlayColors.mutedText,
    backgroundColor: overlayColors.background,
    borderBottom: `1px solid ${overlayColors.border}`,
  } as CSSProperties,
  barButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 10px',
    fontSize: '14px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: overlayColors.text,
    background: 'none',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
  } as CSSProperties,
  content: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    backgroundColor: overlayColors.background,
  } as CSSProperties,
  frame: {
    display: 'block',
    width: '100%',
    height: '100%',
    border: 'none',
  } as CSSProperties,
  emptyState: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    color: overlayColors.mutedText,
  } as CSSProperties,
  buttonSecondary: {
    padding: '8px 16px',
    fontSize: '14px',
    fontWeight: 500,
    color: 'var(--theme-elevation-700)',
    backgroundColor: overlayColors.background,
    border: '1px solid var(--theme-elevation-300)',
    borderRadius: '6px',
    transition: 'background-color 0.15s',
    cursor: 'pointer',
  } as CSSProperties,
  icon: {
    width: '16px',
    height: '16px',
  } as CSSProperties,
}

function PreviewFailure({ message = 'Could not load the preview', onRetry }: { message?: string; onRetry: () => void }) {
  return (
    <div style={{ ...styles.emptyState, flexDirection: 'column', gap: '12px' }}>
      <div role="alert">{message}</div>
      <button type="button" onClick={onRetry} style={styles.buttonSecondary}>Try again</button>
    </div>
  )
}

/** Keeps an error in Preview from taking the editor, and its unsaved changes, down with it. */
class PreviewBoundary extends Component<{ resetOn: unknown; showFailure?: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('[payload-puck] Preview failed:', error)
  }
  componentDidUpdate(before: { resetOn: unknown }, { failed }: { failed: boolean }) {
    // Only for an earlier failure: this update may itself be the one that failed.
    if (failed && this.state.failed && before.resetOn !== this.props.resetOn) this.setState({ failed: false })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return this.props.showFailure ? <PreviewFailure onRetry={() => this.setState({ failed: false })} /> : null
  }
}

interface FrameProps {
  layout: PageLayout
  isDark: boolean
  editorStylesheets?: string[]
  editorCss?: string
  onClose: () => void
  /** The frame had the focus and is going away */
  onFocusLost: () => void
}

/** Not a manual one, such as a notification: Escape doesn't close it */
const CLOSABLE_POPOVER = ':popover-open:is([popover=""], [popover="auto" i], [popover="hint" i])'

/** Closes Preview with Escape, unless the page uses the key: for a dialog of its own, say. */
function useEscape(doc: Document | null, onClose: () => void) {
  // The same listener for as long as Preview is open: Puck renders the editor on
  // this key too, and one replaced during the event would not hear of it
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    if (!doc) return
    // The browser closes these after the event, without preventing it
    const isOpen = (selector: string) => {
      try {
        return !!doc.querySelector(selector)
      } catch {
        // A browser that doesn't know the selector
        return false
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isOpen('dialog:modal') || isOpen(CLOSABLE_POPOVER)) return
      onCloseRef.current()
    }
    doc.addEventListener('keydown', handleEscape)
    return () => doc.removeEventListener('keydown', handleEscape)
  }, [doc])
}

/**
 * Shows the page in a document of its own, as the canvas does: the site's CSS
 * applies to the whole page and to nothing of the admin, and the page has its
 * own light or dark mode.
 */
function PageFrame({ children, onClose, onFocusLost, ...props }: FrameProps & { children: ReactNode }) {
  // The page goes in the frame's first document. A form on it can load another,
  // where Escape works too, unless it is from another site
  const [doc, setDoc] = useState<Document | null>(null)
  const [currentDoc, setCurrentDoc] = useState<Document | null>(null)
  useEscape(currentDoc, onClose)

  const frameRef = useRef<HTMLIFrameElement>(null)
  const focusLostRef = useRef(onFocusLost)
  focusLostRef.current = onFocusLost
  useLayoutEffect(() => {
    const frame = frameRef.current
    return () => {
      if (frame && document.activeElement === frame) focusLostRef.current()
    }
  }, [])

  return (
    <>
      {/* Before the frame, so that layout effects of the page end while its document is still there */}
      {doc && createPortal(<FramedPage {...props} doc={doc}>{children}</FramedPage>, doc.body)}
      <iframe
        ref={frameRef}
        title="Page preview"
        srcDoc="<!DOCTYPE html><html><head></head><body></body></html>"
        onLoad={({ currentTarget: { contentDocument } }) => {
          setDoc((first) => first ?? contentDocument)
          setCurrentDoc(contentDocument)
        }}
        style={styles.frame}
      />
    </>
  )
}

function FramedPage({ doc, layout, isDark, editorStylesheets, editorCss, children }: Omit<FrameProps, 'onClose' | 'onFocusLost'> & { doc: Document; children: ReactNode }) {
  const { styleElements, stylesReady, showPage } = usePageStyles(layout, editorStylesheets, editorCss)

  useEffect(() => {
    applyPageColors(doc, layout, isDark, null)
  }, [doc, layout, isDark, stylesReady, styleElements])

  return (
    <PuckPreviewThemeContext.Provider value={isDark}>
      {styleElements}
      {showPage && children}
    </PuckPreviewThemeContext.Provider>
  )
}

// Mount only while Preview is open. Keep rendered data out of Puck's save state.
function PreviewContent({ data: edited, layouts, layoutKey, config, server, frame }: { data: PuckData; layouts?: LayoutDefinition[]; layoutKey?: string; config?: PreviewConfig; server?: PreviewServer; frame: FrameProps }) {
  const data = useMemo(() => {
    const copy = stripEditorOnlyProps(edited)
    if (!layoutKey || layoutKey === 'pageLayout') return copy
    // PageRenderer only knows the default key, which can still have an old value
    return { ...copy, root: { ...copy.root, props: { ...copy.root?.props, pageLayout: layoutValue(copy, layoutKey) } } } as PuckData
  }, [edited, layoutKey])
  const [attempt, setAttempt] = useState(0)
  const locale = useContext(EditorLocale)
  const loaders = config?.[previewLoaders]
  const renderConfig = useMemo(() => loaders?.reduce<PreviewConfig | undefined>(
    (current, loader) => current && loader.renderConfig ? loader.renderConfig(current) : current, config) ?? config, [config, loaders])
  const steps = useMemo(() => previewSteps(data, loaders, server), [data, loaders, server])
  // A new identity whenever the input changes, so an earlier result is never shown for it.
  const run = useMemo(() => ({}), [steps, config, locale, attempt])
  const [result, setResult] = useState<{ run: object; pending?: boolean; output?: PuckData; message?: string }>()
  useEffect(() => {
    if (!steps.length || !config) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      // In order: an integration can hold blocks that a later one fills.
      let output = data
      for (const step of steps) {
        setResult({ run, pending: true, message: step.loading })
        try {
          output = await step.run(stripEditorOnlyProps(output), config, locale, signal)
          if (!output) throw new Error('An integration returned no data for Preview')
        } catch (error) {
          if (signal.aborted) return
          console.error('[payload-puck] Preview could not load its data:', error)
          setResult({ run, message: step.failure(error) })
          return
        }
        if (signal.aborted) return
      }
      setResult({ run, output })
    }
    void load()
    return () => controller.abort()
  }, [steps, data, config, locale, run])
  if (!steps.length || !config) return <PageFrame {...frame}><PageRenderer data={data} layouts={layouts} config={renderConfig} /></PageFrame>
  if (result?.run !== run || result.pending) {
    const message = result?.run === run ? result.message : steps[0]?.loading
    return <div role="status" style={styles.emptyState}>{message ?? 'Loading…'}</div>
  }
  if (!result.output) return <PreviewFailure message={result.message} onRetry={() => setAttempt(attempt + 1)} />
  return <PageFrame {...frame}><PageRenderer data={result.output} layouts={layouts} config={renderConfig} /></PageFrame>
}

/** Links that open another program, not a page */
const PROGRAM_LINKS = ['mailto:', 'tel:', 'sms:']

/**
 * Goes to a place on the page, for the browser: in a frame without an address
 * of its own, `#prices` is the admin's address, and would load the editor there.
 */
function followOnPage({ nativeEvent }: MouseEvent, doc: Document, fragment: string) {
  nativeEvent.preventDefault()
  // A block can handle the click itself, such as a tab. It then prevents it too
  let handled = false
  nativeEvent.preventDefault = () => { handled = true }
  setTimeout(() => {
    if (handled) return
    let name = fragment
    try {
      name = decodeURIComponent(fragment)
    } catch {
      // Not encoded
    }
    const target = doc.getElementById(fragment) ?? doc.getElementById(name) ?? doc.getElementsByName(name)[0]
    if (target) target.scrollIntoView()
    else if (!name || name.toLowerCase() === 'top') doc.defaultView?.scrollTo({ top: 0 })
  })
}

/** Following a link in this tab would leave the editor and lose what is not saved yet. */
function openLinkInNewTab(event: MouseEvent<HTMLDivElement>) {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
  const href = link?.getAttribute('href')?.trim()
  if (!link) return
  if (href?.startsWith('#')) return followOnPage(event, link.ownerDocument, href.slice(1))

  // A block's own click handler, or Next.js, could still change this tab
  event.stopPropagation()
  let protocol = ''
  try {
    // An empty address is this page: following it would load the editor again
    if (href) protocol = new URL(href, window.location.href).protocol
  } catch {
    // Not an address
  }
  if (protocol === 'http:' || protocol === 'https:') {
    link.target = '_blank'
    link.relList.add('noopener')
  } else if (!PROGRAM_LINKS.includes(protocol)) {
    event.preventDefault()
  }
}

/**
 * Full-screen preview modal with client-side rendering
 *
 * Renders the current editor data directly using PageRenderer.
 * Links open in a new tab, so the editor and its unsaved changes stay as they are.
 *
 * Features:
 * - Zero consumer setup required
 * - Shows current editor state (including unsaved changes)
 * - Interactive elements (accordions, hover states) still work
 * - The page is in a frame with the site's CSS, light or dark like the canvas
 */
export const PreviewModal = memo(function PreviewModal(props: PreviewModalProps) {
  // Stays while Preview is closed: a block can also throw as it is removed.
  return (
    <PreviewBoundary resetOn={props.isOpen}>
      <PreviewOverlay {...props} />
    </PreviewBoundary>
  )
})

function PreviewOverlay({
  isOpen,
  onClose,
  data,
  pageTitle,
  onOpenInNewTab,
  layouts,
  layoutStyles,
  layoutKey,
  isDarkMode,
  hasUnsavedChanges = false,
  editorStylesheets,
  editorCss,
  config,
  server,
}: PreviewModalProps) {
  const value = layoutValue(data, layoutKey)
  const hasPageBackground = hasOwnBackground((data?.root?.props as { pageBackground?: BackgroundValue | null } | undefined)?.pageBackground)
  const layout = useMemo(() => {
    const resolved = resolvePageLayout(value, { layouts, layoutStyles })
    // PageRenderer paints the page's own, and the layout's must not show through
    return hasPageBackground ? { ...resolved, background: undefined } : resolved
  }, [value, layouts, layoutStyles, hasPageBackground])

  const closeRef = useRef<HTMLButtonElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  // Focus goes back to where it was, not to the start of the admin
  const openerRef = useRef<Element | null>(null)
  if (isOpen && !openerRef.current && typeof document !== 'undefined') openerRef.current = document.activeElement
  useEffect(() => {
    if (!isOpen) return
    return () => {
      const opener = openerRef.current as HTMLElement | null
      openerRef.current = null
      if (opener?.isConnected) opener.focus?.()
    }
  }, [isOpen])

  useEscape(isOpen && typeof document !== 'undefined' ? document : null, onClose)

  if (!isOpen) return null

  return (
    <div style={styles.overlay} role="dialog" aria-modal="true" aria-label="Preview">
      {/* Tab stays in Preview: from either end it goes on at the other */}
      <div tabIndex={0} aria-hidden="true" onFocus={() => (contentRef.current?.querySelector('iframe') ?? closeRef.current)?.focus()} />
      <div style={styles.bar}>
        <button ref={closeRef} type="button" onClick={onClose} style={styles.barButton} autoFocus>
          <X style={styles.icon} />
          Close preview
        </button>
        {hasUnsavedChanges && <span>Unsaved changes</span>}
        {onOpenInNewTab && (
          <button type="button" onClick={onOpenInNewTab} style={styles.barButton}>
            <ExternalLink style={styles.icon} />
            View page
          </button>
        )}
      </div>

      <div ref={contentRef} style={styles.content} onClickCapture={openLinkInNewTab}>
        {data ? (
          <PreviewBoundary showFailure resetOn={data}>
            <PreviewContent
              data={data}
              layouts={layouts}
              layoutKey={layoutKey}
              config={config}
              server={server}
              frame={{ layout, isDark: isDarkMode ?? layout.isDark, editorStylesheets, editorCss, onClose, onFocusLost: () => closeRef.current?.focus() }}
            />
          </PreviewBoundary>
        ) : (
          <div style={styles.emptyState}>
            No content to preview
          </div>
        )}
      </div>
      <div tabIndex={0} aria-hidden="true" onFocus={() => closeRef.current?.focus()} />
    </div>
  )
}
