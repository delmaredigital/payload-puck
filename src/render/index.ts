/**
 * Rendering components for Puck pages
 *
 * This module only exports server-safe components.
 * For the client-side editor, use '@delmaredigital/payload-puck/editor'
 */

export { PageRenderer } from './PageRenderer.js'
export type { PageRendererProps } from './PageRenderer.js'

export { HybridPageRenderer, toHybridPageData } from './HybridPageRenderer.js'
export type {
  HybridPageRendererProps,
  HybridPageData,
  HybridPageDataInput,
} from './HybridPageRenderer.js'

// Show/hide for every block. PageRenderer applies it; call it yourself only
// when passing a config straight to Puck's <Render>.
export { withBlockVisibility } from '../visibility/withBlockVisibility.js'
export type { BlockVisibilityOptions, BlockVisibilityComponentOptions } from '../visibility/withBlockVisibility.js'

// Sanitizing stored rich text. PageRenderer applies it; call sanitizeRichTextData
// yourself only when passing page data straight to Puck's <Render>, and
// sanitizeRichTextHtml when a block of your own renders a stored HTML string.
export { sanitizeRichTextData, sanitizeRichTextHtml } from '../sanitize/index.js'
export type { RichTextComponentOptions } from '../sanitize/index.js'

// Re-export createRenderLayouts for convenience (commonly used with renderers)
export { createRenderLayouts } from '../layouts/utils.js'

// Note: PuckEditor has been moved to '@delmaredigital/payload-puck/editor'
// to avoid RSC import issues with the client-only Puck component
