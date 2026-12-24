'use client'

import { Component, useContext, useState, useCallback, memo, useEffect, useMemo, type MouseEvent, type CSSProperties, type ReactNode } from 'react'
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
import { PageRenderer } from '../../render/PageRenderer.js'
import type { LayoutDefinition } from '../../layouts/index.js'
import { overlayColors } from '../overlayColors.js'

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
   * Stylesheet URLs to inject into the preview
   */
  editorStylesheets?: string[]
  /**
   * Raw CSS to inject into the preview
   */
  editorCss?: string
  /**
   * Puck configuration with components for rendering.
   * Required for custom components to render correctly in the preview.
   */
  config?: PuckConfig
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
  // The page's own `position: fixed` parts stay in here, below the bar
  frame: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
    contain: 'layout',
  } as CSSProperties,
  content: {
    height: '100%',
    overflow: 'auto',
    backgroundColor: overlayColors.background,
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

// Mount only while Preview is open. Keep rendered data out of Puck's save state.
function PreviewContent({ data: edited, layouts, config }: { data: PuckData; layouts?: LayoutDefinition[]; config?: PreviewConfig }) {
  const data = useMemo(() => stripEditorOnlyProps(edited), [edited])
  const [attempt, setAttempt] = useState(0)
  const locale = useContext(EditorLocale)
  const loaders = config?.[previewLoaders]
  const renderConfig = useMemo(() => loaders?.reduce<PreviewConfig | undefined>(
    (current, loader) => current && loader.renderConfig ? loader.renderConfig(current) : current, config) ?? config, [config, loaders])
  // A new identity whenever the input changes, so an earlier result is never shown for it.
  const run = useMemo(() => ({}), [loaders, data, config, locale, attempt])
  const [result, setResult] = useState<{ run: object; pending?: boolean; output?: PuckData; message?: string }>()
  useEffect(() => {
    if (!loaders || !config) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      // In order: an integration can hold blocks that a later one fills.
      let output = data
      for (const loader of loaders) {
        setResult({ run, pending: true, message: loader.loading })
        try {
          output = await loader.load(stripEditorOnlyProps(output), config, locale, signal)
          if (!output) throw new Error('An integration returned no data for Preview')
        } catch (error) {
          if (signal.aborted) return
          console.error('[payload-puck] Preview could not load its data:', error)
          setResult({ run, message: loader.failure })
          return
        }
        if (signal.aborted) return
      }
      setResult({ run, output })
    }
    void load()
    return () => controller.abort()
  }, [loaders, data, config, locale, run])
  if (!loaders) return <PageRenderer data={data} layouts={layouts} config={config} />
  if (result?.run !== run || result.pending) {
    const message = result?.run === run ? result.message : loaders[0]?.loading
    return <div role="status" style={styles.emptyState}>{message ?? 'Loading…'}</div>
  }
  if (!result.output) return <PreviewFailure message={result.message} onRetry={() => setAttempt(attempt + 1)} />
  return <PageRenderer data={result.output} layouts={layouts} config={renderConfig} />
}

/** Links that open another program, not a page */
const PROGRAM_LINKS = ['mailto:', 'tel:', 'sms:']

/** Following a link in this tab would leave the editor and lose what is not saved yet. */
function openLinkInNewTab(event: MouseEvent<HTMLDivElement>) {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
  const href = link?.getAttribute('href')?.trim()
  // A place on this page
  if (!link || href?.startsWith('#')) return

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
  hasUnsavedChanges = false,
  editorStylesheets,
  editorCss,
  config,
}: PreviewModalProps) {
  // Inject stylesheets into document head when modal is open
  useEffect(() => {
    if (!isOpen) return

    const injectedElements: HTMLElement[] = []

    // Inject external stylesheets
    if (editorStylesheets && editorStylesheets.length > 0) {
      editorStylesheets.forEach((href, index) => {
        const linkId = `puck-preview-stylesheet-${index}`
        if (!document.getElementById(linkId)) {
          const link = document.createElement('link')
          link.id = linkId
          link.rel = 'stylesheet'
          link.href = href
          document.head.appendChild(link)
          injectedElements.push(link)
        }
      })
    }

    // Inject custom CSS
    if (editorCss) {
      const styleId = 'puck-preview-custom-css'
      if (!document.getElementById(styleId)) {
        const style = document.createElement('style')
        style.id = styleId
        style.textContent = editorCss
        document.head.appendChild(style)
        injectedElements.push(style)
      }
    }

    // Cleanup: remove injected elements when modal closes
    return () => {
      injectedElements.forEach((el) => el.remove())
    }
  }, [isOpen, editorStylesheets, editorCss])

  // Handle escape key
  useEffect(() => {
    if (!isOpen) return

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div style={styles.overlay} role="dialog" aria-modal="true" aria-label="Preview">
      <div style={styles.bar}>
        <button type="button" onClick={onClose} style={styles.barButton} autoFocus>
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

      <div style={styles.frame}>
        <div style={styles.content} onClickCapture={openLinkInNewTab}>
          {data ? (
            <PreviewBoundary showFailure resetOn={data}>
              <PreviewContent data={data} layouts={layouts} config={config} />
            </PreviewBoundary>
          ) : (
            <div style={styles.emptyState}>
              No content to preview
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
