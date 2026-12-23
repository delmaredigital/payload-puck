'use client'

import { useInsertionEffect } from 'react'

// The plugin's fields and dialogs are styled with Payload 3's `--theme-*`
// tokens. Payload 4 has none of them, so there this defines each one from
// Payload 4's own colors, which already follow light, dark and high contrast.
// The greys mix the background with its inverse, in Payload 3's proportions.
const grey = (percent: number) => `color-mix(in srgb, var(--color-bg-inverse) ${percent}%, var(--color-bg))`
const status = (name: string, token: string) => `
  --theme-${name}-50: var(--color-bg-${token}-tertiary);
  --theme-${name}-100: var(--color-bg-${token}-tertiary);
  --theme-${name}-200: var(--color-border-${token});
  --theme-${name}-500: var(--color-bg-${token});
  --theme-${name}-700: color-mix(in srgb, var(--color-text-${token}) 70%, var(--color-bg-inverse));`

export const PAYLOAD_4_TOKENS_CSS = `
:root, [data-theme] {
  --theme-elevation-0: var(--color-bg);
  --theme-elevation-50: ${grey(5)};
  --theme-elevation-100: ${grey(9)};
  --theme-elevation-150: ${grey(16)};
  --theme-elevation-200: ${grey(22)};
  --theme-elevation-300: ${grey(35)};
  --theme-elevation-400: ${grey(48)};
  --theme-elevation-500: ${grey(61)};
  --theme-elevation-600: ${grey(73)};
  --theme-elevation-700: ${grey(86)};
  --theme-elevation-800: var(--color-bg-inverse);
  --theme-elevation-900: var(--color-bg-inverse);
  --theme-bg: var(--color-bg);
  --theme-input-bg: var(--color-bg);
  --theme-text: var(--color-text);
  --theme-overlay: var(--color-modalbackdrop);${status('error', 'danger')}${status('success', 'success')}${status('warning', 'warning')}
}
`.trim()

const STYLE_ID = 'puck-payload-4-tokens'

/**
 * True in Payload 4's admin. False in Payload 3's, whose tokens are left alone,
 * and outside Payload's admin, where the plugin's fallbacks apply.
 */
export function needsPayload4Tokens(root: Element): boolean {
  const style = getComputedStyle(root)
  const has = (token: string) => style.getPropertyValue(token).trim() !== ''
  return has('--color-bg-inverse') && !has('--theme-elevation-0')
}

/** Defines the tokens above while the editor is open, if Payload 4 is running it. */
export function usePayload4Tokens(): void {
  useInsertionEffect(() => {
    if (!needsPayload4Tokens(document.documentElement)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = PAYLOAD_4_TOKENS_CSS
    document.head.appendChild(style)
    return () => style.remove()
  }, [])
}
