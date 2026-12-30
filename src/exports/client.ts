'use client'

/**
 * Client component exports for Payload admin and custom UIs
 *
 * These components require 'use client' and can use React hooks.
 * Import via: '@delmaredigital/payload-puck/client'
 *
 * @example
 * ```tsx
 * import { PuckEditor, PuckConfigProvider } from '@delmaredigital/payload-puck/client'
 * ```
 */

// Main editor component
export { applyIntegrations } from '../config/merge.js'
export type { IntegrationPreview, IntegrationPreviewContext, PuckIntegration } from '../config/merge.js'

export { PuckEditor } from '../editor/PuckEditor.js'
export { useEditorPage, type EditorPage } from '../editor/integration.js'
export type { PuckEditorProps } from '../editor/PuckEditor.js'

// Save-completed signal (prop result type and DOM event)
export { PUCK_SAVE_EVENT, PUCK_EDITOR_ROOT_ATTRIBUTE, onPuckSave } from '../editor/saveEvents.js'
export type { PuckSaveEvent, PuckSaveOperation, PuckSaveResult } from '../editor/saveEvents.js'

// Context (optional - for multi-editor apps sharing config)
export { PuckConfigProvider, usePuckConfig } from '../views/PuckConfigContext.js'
export type { PuckConfigProviderProps, PuckConfigContextValue } from '../views/PuckConfigContext.js'

// Admin components
export { EditWithPuckButton, EditWithPuckLink } from '../admin/EditWithPuckButton.js'
export type { EditWithPuckButtonProps } from '../admin/EditWithPuckButton.js'

// Page-tree utilities
export { injectPageTreeFields } from '../editor/utils/injectPageTreeFields.js'
export { detectPageTree, hasPageTreeFields } from '../editor/utils/detectPageTree.js'
