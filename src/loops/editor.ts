'use client'

/**
 * `@delmaredigital/payload-puck/loops/editor`: the Loop blocks for the editor.
 *
 * @example
 * ```tsx
 * 'use client'
 * import { PuckConfigProvider } from '@delmaredigital/payload-puck/client'
 * import { editorConfig } from '@delmaredigital/payload-puck/config/editor'
 * import { loopsPuckEditor } from '@delmaredigital/payload-puck/loops/editor'
 * import { loopSources } from '@/loops'
 *
 * const integrations = [loopsPuckEditor({ sources: loopSources })]
 *
 * export function EditorProvider({ children }) {
 *   return <PuckConfigProvider config={editorConfig} integrations={integrations}>{children}</PuckConfigProvider>
 * }
 * ```
 */

export { loopsPuckEditor } from './Loop.editor.js'
export type { LoopsPuckEditorOptions } from './Loop.editor.js'
export { DEFAULT_LOOP_LABELS } from './labels.js'
export type { LoopLabels, LoopLabelOverrides } from './labels.js'
