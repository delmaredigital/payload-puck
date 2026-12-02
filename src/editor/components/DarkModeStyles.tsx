'use client'

import { useEffect } from 'react'
import { useDarkMode } from '../hooks/useDarkMode.js'

// Puck draws its header and fields panel light whatever Payload's theme. Give
// the plugin's controls there light values for Payload's tokens; overlays
// (Save Failed, pickers, popovers) render on document.body and keep the admin
// theme.
const fields = '[class*="_PuckFields_"]'
const lightChrome = `${fields}, [class*="_PuckHeader_"]`

const DARK_MODE_CSS = `
${lightChrome} {
  color-scheme: light;
  color: #1f2937;
  --theme-elevation-0: rgb(255, 255, 255);
  --theme-elevation-50: rgb(245, 245, 245);
  --theme-elevation-100: rgb(235, 235, 235);
  --theme-elevation-150: rgb(221, 221, 221);
  --theme-elevation-200: rgb(208, 208, 208);
  --theme-elevation-250: rgb(195, 195, 195);
  --theme-elevation-300: rgb(181, 181, 181);
  --theme-elevation-350: rgb(168, 168, 168);
  --theme-elevation-400: rgb(154, 154, 154);
  --theme-elevation-450: rgb(141, 141, 141);
  --theme-elevation-500: rgb(128, 128, 128);
  --theme-elevation-550: rgb(114, 114, 114);
  --theme-elevation-600: rgb(101, 101, 101);
  --theme-elevation-650: rgb(87, 87, 87);
  --theme-elevation-700: rgb(74, 74, 74);
  --theme-elevation-750: rgb(60, 60, 60);
  --theme-elevation-800: rgb(47, 47, 47);
  --theme-elevation-850: rgb(34, 34, 34);
  --theme-elevation-900: rgb(20, 20, 20);
  --theme-elevation-950: rgb(7, 7, 7);
  --theme-elevation-1000: rgb(0, 0, 0);

  /* Force light-mode derived theme variables */
  --theme-bg: rgb(255, 255, 255);
  --theme-input-bg: rgb(255, 255, 255);
  --theme-text: rgb(47, 47, 47);

  --theme-error-50: var(--color-error-50, #faf1f0);
  --theme-error-100: var(--color-error-100, #fce5e3);
  --theme-error-200: var(--color-error-200, #fec1bc);
  --theme-error-700: var(--color-error-700, #902c2b);
  --theme-success-100: var(--color-success-100, #daedf8);
  --theme-success-200: var(--color-success-200, #9cd8fd);
  --theme-success-700: var(--color-success-700, #115879);
  --theme-warning-100: var(--color-warning-100, #f8e8db);
  --theme-warning-200: var(--color-warning-200, #f3c8a2);
  --theme-warning-700: var(--color-warning-700, #78460d);
}

${fields} :is(input, textarea, select) {
  color: #1f2937;
}

${fields} :is(input, textarea)::placeholder {
  color: #656565;
}
`.trim()

const STYLE_ID = 'puck-dark-mode-styles'

export interface DarkModeStylesProps {
  /**
   * Override automatic dark mode detection.
   * When true, always inject dark mode styles.
   * When false, never inject dark mode styles.
   * When undefined, use automatic detection.
   */
  forceEnabled?: boolean
}

/**
 * Injects dark mode CSS overrides for Puck when dark mode is detected.
 *
 * This component uses the useDarkMode hook to detect when PayloadCMS admin
 * is in dark mode (via its `data-theme` attribute, a `.dark` class, or the OS
 * preference). It then injects/removes the CSS overrides accordingly.
 *
 * Still needed with the chrome-free editor view: the editor runs in Payload's
 * admin document, whose `data-theme="dark"` flips the `--theme-*` tokens that
 * the plugin's custom fields use, while Puck's panels stay light. The overrides
 * are scoped to Puck's fields in the host document. The canvas iframe manages
 * its theme independently.
 *
 * @example
 * ```tsx
 * function MyEditor() {
 *   return (
 *     <>
 *       <DarkModeStyles />
 *       <Puck ... />
 *     </>
 *   )
 * }
 * ```
 */
export function DarkModeStyles({ forceEnabled }: DarkModeStylesProps) {
  const { isDarkMode } = useDarkMode()

  // Determine if we should inject styles
  const shouldInject = forceEnabled ?? isDarkMode

  useEffect(() => {
    if (typeof document === 'undefined') return

    // Check if style element already exists
    let styleElement = document.getElementById(STYLE_ID) as HTMLStyleElement | null

    if (shouldInject) {
      // Inject styles if not already present
      if (!styleElement) {
        styleElement = document.createElement('style')
        styleElement.id = STYLE_ID
        styleElement.textContent = DARK_MODE_CSS
        document.head.appendChild(styleElement)
      }
    } else {
      // Remove styles if present
      if (styleElement) {
        styleElement.remove()
      }
    }

    // Cleanup on unmount
    return () => {
      const el = document.getElementById(STYLE_ID)
      if (el) {
        el.remove()
      }
    }
  }, [shouldInject])

  // This component doesn't render anything
  return null
}
