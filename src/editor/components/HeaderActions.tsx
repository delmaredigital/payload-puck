'use client'

import { memo, useCallback, useState, type ReactNode, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { createUsePuck, type Data } from '@puckeditor/core'
import {
  ArrowLeft,
  Save,
  ExternalLink,
  Loader2,
  MousePointerClick,
  MousePointer,
  Upload,
  AlertTriangle,
  Eye,
  MoreHorizontal,
  EyeOff,
} from 'lucide-react'
import { VersionHistory } from './VersionHistory.js'
import { PreviewModeToggle } from './PreviewModeToggle.js'
import { LANGUAGE_STATES, LanguageMenu } from './LanguageMenu.js'
import type { LanguageState, NewBlocks, PageLanguage } from '../../types/languages.js'
import { overlayColors } from '../overlayColors.js'
import { Dropdown } from '../../fields/richtext/controls/DropdownPortal.js'

/** Render an overlay on document.body, outside Puck's light header */
function inBody(node: ReactNode) {
  return typeof document === 'undefined' ? node : createPortal(node, document.body)
}

/** Left out in a narrow window, where the header has no room for it (see header.css) */
const WIDE_ONLY = 'payload-puck-wide-only'

// Create usePuck hook for accessing editor state
const usePuck = createUsePuck()

export interface HeaderActionsProps {
  /**
   * Default Puck header actions (undo/redo, publish button)
   */
  children: ReactNode
  /**
   * Handler for back button click
   */
  onBack: () => void
  /**
   * Handler for preview button click
   */
  onPreview: () => void
  /**
   * Handler for save button click
   */
  onSave: (data: Data) => void
  /**
   * Handler for publish button click (optional, uses default Puck publish if not provided)
   */
  onPublish?: (data: Data) => void
  /**
   * Handler for unpublish button click (reverts to draft)
   */
  onUnpublish?: () => void
  /**
   * Whether a save operation is in progress
   */
  isSaving: boolean
  /**
   * Whether there are unsaved changes
   */
  hasUnsavedChanges: boolean
  /**
   * Last saved timestamp, shown when pointing at the status
   */
  lastSaved: Date | null
  /**
   * Document status from Payload (_status field)
   * Shows visual indicator for draft vs published
   */
  documentStatus?: 'draft' | 'published'
  /**
   * Whether visitors can open the page now, even if `documentStatus` is `draft`.
   * Then the header says "Unpublished changes" and offers Unpublish
   */
  wasPublished?: boolean
  /**
   * The languages of the page and what there is in each. With two or more, the header
   * has a menu for them, and its status is about the one in `language`
   */
  languages?: PageLanguage[]
  /**
   * Code of the language being edited
   */
  language?: string
  /**
   * What is on the screen isn't stored for this language yet, so it can be saved as it is
   */
  isUnstored?: boolean
  /**
   * The blocks that `language` lacks and the one it is translated from has. The menu
   * then offers to add them
   */
  newBlocks?: NewBlocks[]
  /**
   * Handler for choosing another language in the menu
   */
  onLanguageChange?: (code: string) => void
  /**
   * Custom actions to render at the start of the header
   */
  actionsStart?: ReactNode
  /**
   * Custom actions to render at the end of the header (before publish)
   */
  actionsEnd?: ReactNode
  /**
   * Whether to show the save draft button
   * @default true
   */
  showSaveDraft?: boolean

  /**
   * Show the Publish and Unpublish buttons. Set to false for users who may save
   * drafts but not publish. Only affects the buttons; enforce publishing rules
   * with collection access or hooks.
   * @default true
   */
  showPublish?: boolean
  /**
   * Whether to show the view page button
   * @default true
   */
  showViewPage?: boolean
  /**
   * Whether to show the interactive mode toggle
   * @default false
   * @deprecated Use the Preview button instead
   */
  showInteractiveToggle?: boolean
  /**
   * Whether to show the preview button
   * @default true
   */
  showPreviewButton?: boolean
  /**
   * Handler for opening the preview modal
   */
  onOpenPreview?: () => void
  /**
   * Whether to show the version history button in the header
   * @default true
   * @deprecated Version history has moved to the plugin rail. This prop will be removed in a future version.
   */
  showVersionHistory?: boolean
  /**
   * Page ID for version history (required if showVersionHistory is true)
   */
  pageId?: string
  /**
   * API endpoint base path for version history
   * @default '/api/puck/pages'
   */
  apiEndpoint?: string
  /**
   * Error message to display (e.g., validation errors)
   */
  saveError?: string | null
  /**
   * What failed
   * @default "Couldn't save"
   */
  saveErrorTitle?: string
  /**
   * Handler to dismiss the error message
   */
  onDismissError?: () => void
  /**
   * Repeats what failed. Adds a "Try again" button to the error message
   */
  onRetry?: () => void

  // Preview dark mode toggle props

  /**
   * Whether to show the preview dark mode toggle
   * @default false
   */
  showPreviewDarkModeToggle?: boolean
  /**
   * Current state of preview dark mode
   */
  previewDarkMode?: boolean
  /**
   * Handler for toggling preview dark mode
   */
  onPreviewDarkModeChange?: (isDarkMode: boolean) => void
}

// Shared styles
const styles = {
  buttonBase: {
    display: 'inline-flex',
    alignItems: 'center',
    whiteSpace: 'nowrap',
    fontSize: '14px',
    fontWeight: 500,
    borderRadius: '6px',
    transition: 'background-color 0.15s, border-color 0.15s',
    cursor: 'pointer',
    border: 'none',
  } as CSSProperties,
  buttonSecondary: {
    padding: '6px 12px',
    backgroundColor: 'var(--theme-bg)',
    color: 'var(--theme-elevation-700)',
    border: '1px solid var(--theme-elevation-200)',
  } as CSSProperties,
  buttonPrimary: {
    padding: '6px 12px',
    backgroundColor: 'var(--theme-elevation-900)',
    color: 'var(--theme-bg)',
    border: '1px solid var(--theme-elevation-900)',
  } as CSSProperties,
  buttonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  } as CSSProperties,
  icon: {
    width: '16px',
    height: '16px',
    marginRight: '4px',
    flexShrink: 0,
  } as CSSProperties,
  iconSmall: {
    width: '14px',
    height: '14px',
  } as CSSProperties,
  // Two lines of a fixed size, so nothing around them moves when they change.
  // Placed on Puck's light header.
  status: {
    width: '124px',
    flexShrink: 0,
    alignSelf: 'center',
    fontSize: '12px',
    lineHeight: '16px',
    whiteSpace: 'nowrap',
    color: 'var(--color-base-700, #4a4a4a)',
  } as CSSProperties,
  statusAttention: {
    color: 'var(--color-warning-700, #78460d)',
    fontWeight: 500,
  } as CSSProperties,
  menuButton: {
    padding: '6px 8px',
    backgroundColor: 'var(--theme-bg)',
    color: 'var(--theme-elevation-700)',
    border: '1px solid var(--theme-elevation-200)',
  } as CSSProperties,
  menu: {
    display: 'flex',
    flexDirection: 'column',
    padding: '4px',
  } as CSSProperties,
  menuItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    border: 'none',
    borderRadius: '4px',
    background: 'none',
    color: overlayColors.text,
    fontSize: '14px',
    textAlign: 'left',
    cursor: 'pointer',
  } as CSSProperties,
  modalOverlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 9999,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: overlayColors.backdrop,
  } as CSSProperties,
  modalContainer: {
    backgroundColor: overlayColors.background,
    borderRadius: '8px',
    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
    maxWidth: '448px',
    width: '100%',
    margin: '0 16px',
    overflow: 'hidden',
  } as CSSProperties,
  modalHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '16px 20px',
    borderBottom: '1px solid var(--theme-elevation-150)',
    backgroundColor: 'var(--theme-error-50)',
  } as CSSProperties,
  modalIconWrapper: {
    flexShrink: 0,
    width: '40px',
    height: '40px',
    borderRadius: '50%',
    backgroundColor: 'var(--theme-error-100)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  } as CSSProperties,
  modalTitle: {
    fontSize: '16px',
    fontWeight: 600,
    color: overlayColors.text,
    margin: 0,
  } as CSSProperties,
  modalBody: {
    padding: '16px 20px',
  } as CSSProperties,
  modalBodyText: {
    fontSize: '14px',
    color: overlayColors.mutedText,
    margin: 0,
  } as CSSProperties,
  modalFooter: {
    padding: '16px 20px',
    backgroundColor: 'var(--theme-elevation-50)',
    borderTop: '1px solid var(--theme-elevation-150)',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
  } as CSSProperties,
  toggleContainer: {
    display: 'flex',
    gap: '4px',
  } as CSSProperties,
  toggleButton: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    fontSize: '12px',
    fontWeight: 500,
    borderRadius: '4px',
    transition: 'background-color 0.15s',
    padding: '6px 10px',
    cursor: 'pointer',
  } as CSSProperties,
  toggleActive: {
    backgroundColor: 'var(--theme-elevation-900)',
    color: 'var(--theme-bg)',
    border: '1px solid var(--theme-elevation-900)',
  } as CSSProperties,
  toggleInactive: {
    backgroundColor: 'var(--theme-elevation-100)',
    color: 'var(--theme-elevation-700)',
    border: '1px solid var(--theme-elevation-200)',
  } as CSSProperties,
}

/** Whether the page is public, and under it whether the changes are saved */
function PageStatus({ state, isSaving, hasUnsavedChanges, lastSaved }: Pick<
  HeaderActionsProps, 'isSaving' | 'hasUnsavedChanges' | 'lastSaved'
> & { state: LanguageState | undefined }) {
  const unsaved = hasUnsavedChanges && !isSaving
  return (
    <div
      role="status"
      data-payload-puck-status=""
      style={styles.status}
      title={lastSaved ? `Last saved at ${lastSaved.toLocaleTimeString()}` : undefined}
    >
      {state && <div style={state === 'changed' ? styles.statusAttention : undefined}>{LANGUAGE_STATES[state]}</div>}
      <div style={unsaved ? styles.statusAttention : undefined}>
        {isSaving ? 'Saving…' : hasUnsavedChanges ? 'Unsaved changes' : state === 'empty' ? null : 'Saved'}
      </div>
    </div>
  )
}

/** What is needed now and then: opening the public page, and taking it offline */
function MoreActions({ onView, onUnpublish, disabled }: { onView?: () => void; onUnpublish?: () => void; disabled: boolean }) {
  const [isOpen, setIsOpen] = useState(false)
  if (!onView && !onUnpublish) return null

  const item = (label: string, Icon: typeof ExternalLink, action: () => void) => (
    <button
      type="button"
      onClick={() => {
        setIsOpen(false)
        action()
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = overlayColors.hover
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = 'transparent'
      }}
      style={styles.menuItem}
    >
      <Icon style={{ width: '16px', height: '16px', flexShrink: 0 }} />
      {label}
    </button>
  )

  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      trigger={
        <button
          type="button"
          aria-label="More actions"
          disabled={disabled}
          style={{ ...styles.buttonBase, ...styles.menuButton, ...(disabled ? styles.buttonDisabled : {}) }}
        >
          <MoreHorizontal style={{ width: '18px', height: '18px' }} />
        </button>
      }
    >
      <div style={styles.menu}>
        {onView && item('View page', ExternalLink, onView)}
        {onUnpublish && item('Unpublish', EyeOff, onUnpublish)}
      </div>
    </Dropdown>
  )
}

/**
 * Custom header actions component for the Puck editor
 *
 * Provides Back, the page's status, Preview, Save and Publish, and a menu with
 * View page and Unpublish.
 */
export const HeaderActions = memo(function HeaderActions({
  children,
  onBack,
  onPreview,
  onSave,
  onPublish,
  onUnpublish,
  isSaving,
  hasUnsavedChanges,
  lastSaved,
  documentStatus,
  wasPublished,
  languages,
  language,
  isUnstored,
  newBlocks,
  onLanguageChange,
  actionsStart,
  actionsEnd,
  showSaveDraft = true,
  showPublish = true,
  showViewPage = true,
  showInteractiveToggle = false,
  showPreviewButton = true,
  onOpenPreview,
  showVersionHistory = true,
  pageId,
  apiEndpoint = '/api/puck/pages',
  saveError,
  saveErrorTitle = "Couldn't save",
  onDismissError,
  onRetry,
  showPreviewDarkModeToggle = false,
  previewDarkMode = false,
  onPreviewDarkModeChange,
}: HeaderActionsProps) {
  const appState = usePuck((s) => s.appState)
  const dispatch = usePuck((s) => s.dispatch)

  const isInteractive = appState.ui.previewMode === 'interactive'

  const togglePreviewMode = useCallback(() => {
    dispatch({
      type: 'setUi',
      ui: {
        previewMode: isInteractive ? 'edit' : 'interactive',
      },
    })
  }, [dispatch, isInteractive])

  const handleSaveClick = useCallback(() => {
    onSave(appState.data)
  }, [onSave, appState.data])

  const handlePublishClick = useCallback(() => {
    if (onPublish) {
      onPublish(appState.data)
    }
  }, [onPublish, appState.data])

  // A page has a status only with drafts. Without a language of its own, it is the page's.
  const pageState = documentStatus === 'draft' && wasPublished ? 'changed' : documentStatus
  const ownState = languages?.find(({ code }) => code === language)?.state
  const state = ownState === 'empty' ? ownState : documentStatus && (ownState ?? pageState)

  const canSave = !isSaving && (hasUnsavedChanges || isUnstored || state === 'empty')

  return (
    <>
      {/* Custom actions at start */}
      {actionsStart}

      {/* Back button */}
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        style={{ ...styles.buttonBase, ...styles.buttonSecondary }}
      >
        <ArrowLeft style={styles.icon} />
        <span className={WIDE_ONLY}>Back</span>
      </button>

      {/* Without knowing the language being edited, a save could go to another one */}
      {language && languages && languages.length > 1 && onLanguageChange && (
        <LanguageMenu
          languages={languages}
          language={language}
          newBlocks={newBlocks}
          onChange={onLanguageChange}
          disabled={isSaving}
          buttonStyle={{ ...styles.buttonBase, ...styles.buttonSecondary, ...(isSaving ? styles.buttonDisabled : {}) }}
        />
      )}

      <PageStatus
        state={state}
        isSaving={isSaving}
        hasUnsavedChanges={hasUnsavedChanges}
        lastSaved={lastSaved}
      />

      {/* Interactive mode toggle */}
      {showInteractiveToggle && (
        <div style={styles.toggleContainer}>
          <button
            type="button"
            onClick={() => isInteractive && togglePreviewMode()}
            style={{
              ...styles.toggleButton,
              ...(!isInteractive ? styles.toggleActive : styles.toggleInactive),
            }}
          >
            <MousePointer style={styles.iconSmall} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => !isInteractive && togglePreviewMode()}
            style={{
              ...styles.toggleButton,
              ...(isInteractive ? styles.toggleActive : styles.toggleInactive),
            }}
          >
            <MousePointerClick style={styles.iconSmall} />
            Interactive
          </button>
        </div>
      )}

      {/* Preview dark mode toggle */}
      {showPreviewDarkModeToggle && onPreviewDarkModeChange && (
        <div className={WIDE_ONLY}>
          <PreviewModeToggle
            isDarkMode={previewDarkMode}
            onToggle={onPreviewDarkModeChange}
            disabled={isSaving}
          />
        </div>
      )}

      {/* Error Modal, on document.body so it follows the admin theme rather
          than the light tokens of Puck's header (see DarkModeStyles) */}
      {saveError && inBody(
        <div
          style={styles.modalOverlay}
          onClick={onDismissError}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label={saveErrorTitle}
            style={styles.modalContainer}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={styles.modalHeader}>
              <div style={styles.modalIconWrapper}>
                <AlertTriangle style={{ width: '20px', height: '20px', color: 'var(--theme-error-700)' }} />
              </div>
              <h3 style={styles.modalTitle}>{saveErrorTitle}</h3>
            </div>

            {/* Modal Body */}
            <div style={styles.modalBody}>
              <p style={styles.modalBodyText}>{saveError}</p>
            </div>

            {/* Modal Footer */}
            <div style={styles.modalFooter}>
              <button
                type="button"
                onClick={onDismissError}
                style={{ ...styles.buttonBase, ...(onRetry ? styles.buttonSecondary : styles.buttonPrimary) }}
              >
                Close
              </button>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  style={{ ...styles.buttonBase, ...styles.buttonPrimary }}
                >
                  Try again
                </button>
              )}
            </div>
          </div>
        </div>,
      )}

      {/* Preview modal button */}
      {showPreviewButton && onOpenPreview && (
        <button
          type="button"
          onClick={(event) => {
            // Safari doesn't focus a button that is clicked, and Preview gives the focus back
            event.currentTarget.focus()
            onOpenPreview()
          }}
          disabled={isSaving}
          aria-label="Preview"
          style={{
            ...styles.buttonBase,
            ...styles.buttonSecondary,
            ...(isSaving ? styles.buttonDisabled : {}),
          }}
        >
          <Eye style={styles.icon} />
          <span className={WIDE_ONLY}>Preview</span>
        </button>
      )}

      {/* Version History */}
      {showVersionHistory && pageId && (
        <VersionHistory
          pageId={pageId}
          apiEndpoint={apiEndpoint}
          disabled={isSaving}
        />
      )}

      {/* Save Draft button */}
      {showSaveDraft && (
        <button
          type="button"
          onClick={handleSaveClick}
          disabled={!canSave}
          style={{
            ...styles.buttonBase,
            ...styles.buttonSecondary,
            ...(canSave ? {} : styles.buttonDisabled),
          }}
        >
          {isSaving ? (
            <Loader2 className="payload-puck-button-icon" style={{ ...styles.icon, animation: 'spin 1s linear infinite' }} />
          ) : (
            <Save className="payload-puck-button-icon" style={styles.icon} />
          )}
          Save
        </button>
      )}

      {/* Custom publish button if handler provided */}
      {showPublish && onPublish && (
        <button
          type="button"
          onClick={handlePublishClick}
          disabled={isSaving}
          style={{
            ...styles.buttonBase,
            ...styles.buttonPrimary,
            ...(isSaving ? styles.buttonDisabled : {}),
          }}
        >
          {isSaving ? (
            <Loader2 className="payload-puck-button-icon" style={{ ...styles.icon, animation: 'spin 1s linear infinite' }} />
          ) : (
            <Upload className="payload-puck-button-icon" style={styles.icon} />
          )}
          Publish
        </button>
      )}

      <MoreActions
        onView={showViewPage ? onPreview : undefined}
        onUnpublish={showPublish && (wasPublished || documentStatus === 'published') ? onUnpublish : undefined}
        disabled={isSaving}
      />

      {/* Custom actions at end */}
      {actionsEnd}

      {/* Default Puck actions (undo/redo, publish button if no custom handler) */}
      {!onPublish && children}
    </>
  )
})
