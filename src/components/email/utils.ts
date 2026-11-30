/**
 * Shared email rendering utilities
 *
 * Helpers for building email-safe HTML with table-based layouts.
 * All email components use these to ensure consistent rendering.
 */

import type React from 'react'
import { escapeHtmlAttribute, isSafeUrl, safeCssValue } from '../../sanitize/values.js'
import { sanitizeRichTextHtml } from '../../sanitize/html.js'

// =============================================================================
// Table Helper Props
// =============================================================================

/** Standard table attributes for email-safe presentation tables */
export const TABLE_ATTRS = {
  role: 'presentation' as const,
  cellPadding: '0',
  cellSpacing: '0',
  border: 0,
} as const

/** Full-width table style (100% width, no borders) */
export const FULL_WIDTH_TABLE_STYLE: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse' as const,
  borderSpacing: 0,
}

/** Centered content table (max-width with auto margins) */
export function centeredTableStyle(maxWidth: number): React.CSSProperties {
  return {
    width: '100%',
    maxWidth: `${maxWidth}px`,
    margin: '0 auto',
    borderCollapse: 'collapse' as const,
    borderSpacing: 0,
  }
}

// =============================================================================
// Alignment Utilities
// =============================================================================

type EmailAlignment = 'left' | 'center' | 'right'

/** Maps alignment to table `align` attribute value */
export function emailAlign(alignment: EmailAlignment | null | undefined): 'left' | 'center' | 'right' {
  return alignment ?? 'left'
}

/** Maps alignment to margin style for block centering */
export function alignmentToMargin(alignment: EmailAlignment | null | undefined): React.CSSProperties {
  switch (alignment) {
    case 'center':
      return { marginLeft: 'auto', marginRight: 'auto' }
    case 'right':
      return { marginLeft: 'auto', marginRight: 0 }
    default:
      return { marginLeft: 0, marginRight: 'auto' }
  }
}

// =============================================================================
// Font Stacks (web-safe only)
// =============================================================================

export const WEB_SAFE_FONTS = [
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Helvetica', value: 'Helvetica, Arial, sans-serif' },
  { label: 'Georgia', value: 'Georgia, Times, serif' },
  { label: 'Times New Roman', value: "'Times New Roman', Times, serif" },
  { label: 'Courier New', value: "'Courier New', Courier, monospace" },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Tahoma', value: 'Tahoma, Geneva, sans-serif' },
  { label: 'Trebuchet MS', value: "'Trebuchet MS', Helvetica, sans-serif" },
] as const

export type WebSafeFont = (typeof WEB_SAFE_FONTS)[number]['value']

// =============================================================================
// TipTap HTML to Email-Safe HTML
// =============================================================================

/**
 * Converts TipTap-generated HTML to email-safe inline-styled HTML.
 *
 * TipTap outputs semantic HTML with classes. Email clients need:
 * - Inline styles instead of classes
 * - No CSS that email clients strip (position, display:flex, etc.)
 * - Block elements with explicit margins
 *
 * The HTML is sanitized first (stored content is untrusted), and an option
 * that isn't a plain CSS value falls back to its default.
 */
export function tiptapHtmlToEmailHtml(
  html: string,
  options?: {
    fontSize?: string
    color?: string
    lineHeight?: string
    fontFamily?: string
  }
): string {
  if (!html) return ''

  const fontFamily = safeCssValue(options?.fontFamily, '')
  // Goes inside a double-quoted style attribute
  const baseStyle = escapeHtmlAttribute(
    [
      `font-size:${safeCssValue(options?.fontSize, '16px')}`,
      `color:${safeCssValue(options?.color, '#333333')}`,
      `line-height:${safeCssValue(options?.lineHeight, '1.5')}`,
      fontFamily ? `font-family:${fontFamily}` : '',
      'margin:0',
      'padding:0',
    ]
      .filter(Boolean)
      .join(';'),
  ).replace(/&#39;/g, "'")

  // Sanitize, then strip existing style and class attributes (TipTap may add
  // them) so we don't end up with duplicate attributes
  const cleaned = sanitizeRichTextHtml(html)
    .replace(/\s+style="[^"]*"/g, '')
    .replace(/\s+class="[^"]*"/g, '')

  const result = cleaned
    // Paragraphs
    .replace(/<p(?=[\s>])/g, `<p style="${baseStyle};margin-bottom:1em"`)
    // Headings
    .replace(/<h1>/g, `<h1 style="${baseStyle};font-size:32px;font-weight:bold;margin-bottom:0.5em">`)
    .replace(/<h2>/g, `<h2 style="${baseStyle};font-size:24px;font-weight:bold;margin-bottom:0.5em">`)
    .replace(/<h3>/g, `<h3 style="${baseStyle};font-size:20px;font-weight:bold;margin-bottom:0.5em">`)
    // Lists
    .replace(/<ul>/g, `<ul style="margin:0 0 1em 0;padding-left:20px;${baseStyle}">`)
    .replace(/<ol>/g, `<ol style="margin:0 0 1em 0;padding-left:20px;${baseStyle}">`)
    .replace(/<li>/g, '<li style="margin-bottom:0.25em">')
    // Links
    .replace(/<a /g, '<a style="color:#007bff;text-decoration:underline" ')
    // Blockquotes
    .replace(
      /<blockquote>/g,
      `<blockquote style="margin:0 0 1em 0;padding:10px 20px;border-left:4px solid #dddddd;${baseStyle}">`
    )

  return result
}

// =============================================================================
// VML Background Image (Outlook)
// =============================================================================

/**
 * Generates VML markup for background images in Outlook.
 * Wrap around your content in a conditional comment.
 *
 * `src` is escaped and must be an http(s) or relative image URL; anything else
 * gives '' (no VML), since the markup is written out as raw HTML.
 */
export function vmlBackgroundOpen(options: {
  width: number
  height?: number
  src: string
}): string {
  const src = typeof options.src === 'string' ? options.src.trim() : ''
  // "--" could end the conditional comment this sits in
  if (!src || src.startsWith('data:') || !isSafeUrl(src, 'image') || src.includes('--')) return ''
  const width = Number(options.width) > 0 ? Number(options.width) : 600
  const height = Number(options.height) > 0 ? Number(options.height) : 0
  return `<!--[if gte mso 9]>
<v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:${width}px${height ? `;height:${height}px` : ''}">
<v:fill type="frame" src="${escapeHtmlAttribute(src)}" />
<v:textbox inset="0,0,0,0">
<![endif]-->`
}

export function vmlBackgroundClose(): string {
  return `<!--[if gte mso 9]>
</v:textbox>
</v:rect>
<![endif]-->`
}
