'use client'

import { Component, useContext, useState, useCallback, memo, useEffect, useMemo, type MouseEvent, type CSSProperties, type ReactNode } from 'react'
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
  AlertTriangle,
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
   * Handler to save the current data before navigating
   */
  onSave?: () => Promise<void>
  /**
   * Whether a save is in progress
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
    backgroundColor: overlayColors.background,
  } as CSSProperties,
  controlPanel: {
    position: 'fixed',
    top: '50%',
    right: '16px',
    transform: 'translateY(-50%)',
    zIndex: 9998,
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    alignItems: 'flex-end',
  } as CSSProperties,
  controlCard: {
    backgroundColor: overlayColors.background,
    borderRadius: '8px',
    boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
    border: '1px solid var(--theme-elevation-200)',
    padding: '8px',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  } as CSSProperties,
  closeButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    fontSize: '14px',
    fontWeight: 500,
    color: overlayColors.background,
    backgroundColor: 'var(--theme-elevation-900, #222)',
    borderRadius: '6px',
    transition: 'background-color 0.15s',
    border: 'none',
    cursor: 'pointer',
  } as CSSProperties,
  viewButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    fontSize: '14px',
    color: overlayColors.mutedText,
    backgroundColor: 'transparent',
    borderRadius: '6px',
    transition: 'background-color 0.15s, color 0.15s',
    border: 'none',
    cursor: 'pointer',
  } as CSSProperties,
  unsavedBadge: {
    backgroundColor: 'var(--theme-warning-100)',
    color: 'var(--theme-warning-700)',
    padding: '6px 12px',
    borderRadius: '9999px',
    fontSize: '12px',
    fontWeight: 500,
    boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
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
  // Navigation dialog styles
  dialogOverlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 9999,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: overlayColors.backdrop,
  } as CSSProperties,
  dialogContainer: {
    backgroundColor: overlayColors.background,
    borderRadius: '8px',
    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
    maxWidth: '448px',
    width: '100%',
    margin: '0 16px',
    overflow: 'hidden',
  } as CSSProperties,
  dialogHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '16px 20px',
    borderBottom: '1px solid var(--theme-elevation-200)',
    backgroundColor: 'var(--theme-warning-50)',
  } as CSSProperties,
  dialogIconWrapper: {
    flexShrink: 0,
    width: '40px',
    height: '40px',
    borderRadius: '50%',
    backgroundColor: 'var(--theme-warning-100)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  } as CSSProperties,
  dialogTitle: {
    fontSize: '16px',
    fontWeight: 600,
    color: overlayColors.text,
    margin: 0,
  } as CSSProperties,
  dialogSubtitle: {
    fontSize: '14px',
    color: 'var(--theme-warning-700)',
    margin: 0,
  } as CSSProperties,
  dialogBody: {
    padding: '16px 20px',
  } as CSSProperties,
  dialogBodyText: {
    fontSize: '14px',
    color: 'var(--theme-elevation-700)',
    margin: 0,
    marginBottom: '8px',
  } as CSSProperties,
  dialogUrl: {
    fontSize: '14px',
    fontFamily: 'monospace',
    backgroundColor: 'var(--theme-elevation-100)',
    padding: '8px 12px',
    borderRadius: '4px',
    color: 'var(--theme-elevation-800)',
    wordBreak: 'break-all',
  } as CSSProperties,
  dialogWarning: {
    fontSize: '14px',
    color: 'var(--theme-warning-700)',
    marginTop: '12px',
    fontWeight: 500,
  } as CSSProperties,
  dialogFooter: {
    padding: '16px 20px',
    backgroundColor: 'var(--theme-elevation-50)',
    borderTop: '1px solid var(--theme-elevation-200)',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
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
  buttonPrimary: {
    padding: '8px 16px',
    fontSize: '14px',
    fontWeight: 500,
    color: overlayColors.background,
    backgroundColor: 'var(--theme-elevation-900, #222)',
    border: 'none',
    borderRadius: '6px',
    transition: 'background-color 0.15s',
    cursor: 'pointer',
  } as CSSProperties,
  buttonDanger: {
    padding: '8px 16px',
    fontSize: '14px',
    fontWeight: 500,
    color: 'var(--theme-error-700)',
    backgroundColor: 'var(--theme-error-50)',
    border: '1px solid var(--theme-error-200)',
    borderRadius: '6px',
    transition: 'background-color 0.15s',
    cursor: 'pointer',
  } as CSSProperties,
  buttonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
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

/**
 * Full-screen preview modal with client-side rendering
 *
 * Renders the current editor data directly using PageRenderer.
 * Links prompt for confirmation before navigating (with option to save first).
 *
 * Features:
 * - Zero consumer setup required
 * - Shows current editor state (including unsaved changes)
 * - Interactive elements (accordions, hover states) still work
 * - Links show confirmation dialog before navigating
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
  onSave,
  isSaving = false,
  editorStylesheets,
  editorCss,
  config,
}: PreviewModalProps) {
  // Navigation confirmation state
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null)
  const [isNavigating, setIsNavigating] = useState(false)
  const [viewButtonHovered, setViewButtonHovered] = useState(false)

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
      if (e.key === 'Escape') {
        if (pendingNavigation) {
          setPendingNavigation(null)
        } else {
          onClose()
        }
      }
    }

    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [isOpen, pendingNavigation, onClose])

  // Intercept link clicks
  const handleContentClick = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    const anchor = target.closest('a')

    if (anchor) {
      const href = anchor.getAttribute('href')

      // Allow hash-only links (scroll to section on same page)
      if (href?.startsWith('#') && !href.includes('/')) {
        return
      }

      // Block navigation and show confirmation
      e.preventDefault()
      e.stopPropagation()

      if (href) {
        setPendingNavigation(href)
      }
    }
  }, [])

  // Handle navigation after confirmation
  const handleNavigate = useCallback((saveFirst: boolean) => {
    if (!pendingNavigation) return

    const navigate = () => {
      setIsNavigating(true)
      onClose()
      window.location.href = pendingNavigation
    }

    if (saveFirst && onSave) {
      onSave().then(navigate).catch(() => {
        setIsNavigating(false)
      })
    } else {
      navigate()
    }
  }, [pendingNavigation, onClose, onSave])

  // Cancel navigation
  const handleCancelNavigation = useCallback(() => {
    setPendingNavigation(null)
  }, [])

  if (!isOpen) return null

  return (
    <div style={styles.overlay}>
      {/* Floating control panel */}
      <div style={styles.controlPanel}>
        <div style={styles.controlCard}>
          {/* Close button */}
          <button
            type="button"
            onClick={onClose}
            style={styles.closeButton}
            title="Close preview (Esc)"
          >
            <X style={styles.icon} />
            Close Preview
          </button>

          {/* View page button */}
          {onOpenInNewTab && (
            <button
              type="button"
              onClick={onOpenInNewTab}
              style={{
                ...styles.viewButton,
                ...(viewButtonHovered ? {
                  backgroundColor: 'var(--theme-elevation-100)',
                  color: 'var(--theme-elevation-900, #222)',
                } : {}),
              }}
              onMouseEnter={() => setViewButtonHovered(true)}
              onMouseLeave={() => setViewButtonHovered(false)}
              title="Open published page in new tab"
            >
              <ExternalLink style={styles.icon} />
              View Page
            </button>
          )}
        </div>

        {/* Status badge */}
        {hasUnsavedChanges && (
          <div style={styles.unsavedBadge}>
            Unsaved changes
          </div>
        )}
      </div>

      {/* Preview content */}
      <div
        style={styles.content}
        onClickCapture={handleContentClick}
      >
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

      {/* Navigation confirmation dialog */}
      {pendingNavigation && createPortal(
        <div style={styles.dialogOverlay}>
          <div
            style={styles.dialogContainer}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div style={styles.dialogHeader}>
              <div style={styles.dialogIconWrapper}>
                <AlertTriangle style={{ width: '20px', height: '20px', color: 'var(--theme-warning-700)' }} />
              </div>
              <div>
                <h3 style={styles.dialogTitle}>Navigate away?</h3>
                <p style={styles.dialogSubtitle}>This will close the preview</p>
              </div>
            </div>

            {/* Body */}
            <div style={styles.dialogBody}>
              <p style={styles.dialogBodyText}>
                You&apos;re about to navigate to:
              </p>
              <p style={styles.dialogUrl}>
                {pendingNavigation}
              </p>
              {hasUnsavedChanges && (
                <p style={styles.dialogWarning}>
                  You have unsaved changes that will be lost.
                </p>
              )}
            </div>

            {/* Footer */}
            <div style={styles.dialogFooter}>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleCancelNavigation}
                  disabled={isNavigating || isSaving}
                  style={{
                    ...styles.buttonSecondary,
                    ...((isNavigating || isSaving) ? styles.buttonDisabled : {}),
                  }}
                >
                  Cancel
                </button>
                {hasUnsavedChanges && onSave && (
                  <button
                    type="button"
                    onClick={() => handleNavigate(true)}
                    disabled={isNavigating || isSaving}
                    style={{
                      ...styles.buttonPrimary,
                      ...((isNavigating || isSaving) ? styles.buttonDisabled : {}),
                    }}
                  >
                    {isSaving ? 'Saving...' : 'Save & Navigate'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleNavigate(false)}
                  disabled={isNavigating || isSaving}
                  style={{
                    ...(hasUnsavedChanges ? styles.buttonDanger : styles.buttonPrimary),
                    ...((isNavigating || isSaving) ? styles.buttonDisabled : {}),
                  }}
                >
                  {isNavigating ? 'Navigating...' : hasUnsavedChanges ? 'Navigate without saving' : 'Navigate'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
