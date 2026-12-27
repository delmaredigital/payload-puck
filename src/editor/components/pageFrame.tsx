'use client'

/** What the canvas and Preview share: both show the page in a frame with the site's CSS. */

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { getLayout, type LayoutDefinition } from '../../layouts/index.js'
import { backgroundValueToCSS, type BackgroundValue } from '../../fields/shared.js'
import type { LayoutStyle } from './IframeWrapper.js'

export interface PageLayout {
  /** Not set: the site's own CSS decides */
  background?: string
  isDark: boolean
  header?: ComponentType
  footer?: ComponentType
  stickyHeaderHeight?: number
  stylesheets?: string[]
  css?: string
}

export interface LayoutSettings {
  layouts?: LayoutDefinition[]
  layoutStyles?: Record<string, LayoutStyle>
  layoutKey?: string
  defaultLayout?: string
}

const NO_LAYOUT: PageLayout = { isDark: false }

/** The layout the page's root props name. */
export function layoutValue(data: { root?: { props?: unknown } } | null | undefined, layoutKey = 'pageLayout'): unknown {
  return (data?.root?.props as Record<string, unknown> | undefined)?.[layoutKey]
}

/** Whether the page has a background of its own: not None, or a picture that was never chosen. */
export function hasOwnBackground(background: BackgroundValue | null | undefined): boolean {
  return Object.keys(backgroundValueToCSS(background)).length > 0
}

export function resolvePageLayout(
  value: unknown,
  { layouts, layoutStyles, defaultLayout = 'default' }: Omit<LayoutSettings, 'layoutKey'>,
): PageLayout {
  if (!layouts) return layoutStyles?.[value as string] || layoutStyles?.[defaultLayout] || NO_LAYOUT
  // As PageRenderer does for a layout that isn't there. Without a value the page
  // has none, and only the colors of the default one are used
  const layout = value
    ? getLayout(layouts, String(value), defaultLayout)
    : layouts.find((l) => l.value === defaultLayout)
  if (!layout) return NO_LAYOUT
  return {
    background: layout.editorBackground,
    isDark: layout.editorDarkMode ?? false,
    header: layout.header,
    footer: layout.footer,
    stickyHeaderHeight: layout.stickyHeaderHeight,
    stylesheets: layout.editorStylesheets,
    css: layout.editorCss,
  }
}

/**
 * The site's CSS and that of the layout, as elements to render in the frame.
 *
 * Because they render inside the frame's own portaled tree, this CSS never
 * reaches the Payload admin page. They are ordinary (non-resource) elements, so
 * React adds and removes them as the layout changes.
 */
export function usePageStyles(layout: PageLayout, editorStylesheets?: string[], editorCss?: string) {
  // Both frames use srcDoc, whose relative-URL resolution can't be relied on to
  // match the host origin, so resolve explicitly against window.location.origin.
  const hrefs = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return [...new Set([...(editorStylesheets ?? []), ...(layout.stylesheets ?? [])])]
      .map((href) => (href.startsWith('/') && !href.startsWith('//') ? `${origin}${href}` : href))
  }, [editorStylesheets, layout.stylesheets])
  const css = [editorCss, layout.css].filter(Boolean).join('\n')

  // Which stylesheets have loaded (or errored, so that a broken URL can't hide
  // the page forever). Accumulates: a layout chosen again needs no second wait.
  const [loadedHrefs, setLoadedHrefs] = useState<ReadonlySet<string>>(() => new Set())
  const markLoaded = useCallback((href: string) => {
    setLoadedHrefs((prev) => (prev.has(href) ? prev : new Set(prev).add(href)))
  }, [])

  // Safety net: a <link>'s onLoad can fail to fire for a resource that's
  // already complete in the browser cache before React attaches the handler.
  // Without it the page would stay hidden. A no-op if the event did fire.
  useEffect(() => {
    const timers = hrefs.map((href) => setTimeout(() => markLoaded(href), 2000))
    return () => timers.forEach(clearTimeout)
  }, [hrefs, markLoaded])

  const settled = hrefs.every((href) => loadedHrefs.has(href))
  // The page waits for its first stylesheets, to avoid a flash of unstyled
  // content. A layout chosen later adds to them, and must not mount it again.
  const shown = useRef(false)
  if (settled) shown.current = true

  const styleElements = useMemo<ReactNode>(
    () => (
      <>
        {hrefs.map((href) => (
          <link key={href} rel="stylesheet" href={href} onLoad={() => markLoaded(href)} onError={() => markLoaded(href)} />
        ))}
        {css ? <style>{css}</style> : null}
      </>
    ),
    [hrefs, css, markLoaded],
  )
  return { styleElements, stylesReady: settled, showPage: shown.current }
}

const FALLBACK_STYLES_ID = 'puck-canvas-fallback-styles'

const DARK_TEXT = { color: '#1f2937', luminance: 0.0232 }
const LIGHT_TEXT = { color: '#ffffff', luminance: 1 }

/**
 * The luminance of what shows behind the page: the background of `<body>`, over
 * that of `<html>`, over white, whether the canvas or the site set it.
 * Undefined for a gradient or picture, and where it can't be measured.
 */
function backgroundLuminance(doc: Document): number | undefined {
  const { documentElement: html, body, defaultView: view } = doc
  const context = doc.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!view || !context) return undefined
  // The color it ends up with, not one on the way there
  for (const { style } of [html, body]) style.setProperty('transition', 'none', 'important')
  const [below, above] = [html, body].map((element) => {
    const { backgroundColor, backgroundImage } = view.getComputedStyle(element)
    // url(…) or a gradient
    return { color: backgroundColor, hasImage: backgroundImage.includes('(') }
  })
  for (const { style } of [html, body]) style.removeProperty('transition')

  // Drawn, because a color can also be in oklch() and the like
  const draw = (...colors: string[]) => {
    context.clearRect(0, 0, 1, 1)
    for (const color of colors) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
    }
    return [...context.getImageData(0, 0, 1, 1).data]
  }
  const coversHtml = draw(above.color)[3] === 255
  if (above.hasImage || (below.hasImage && !coversHtml)) return undefined
  const [red, green, blue] = draw('#ffffff', below.color, above.color).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}

/** White text if `preferLight`, else dark text, unless that is hard to read on the background. */
function readableText(preferLight: boolean, background: number | undefined): string {
  const [preferred, other] = preferLight ? [LIGHT_TEXT, DARK_TEXT] : [DARK_TEXT, LIGHT_TEXT]
  if (background === undefined) return preferred.color
  const [low, high] = [background, preferred.luminance].sort((a, b) => a - b)
  return (high + 0.05) / (low + 0.05) < 3 ? other.color : preferred.color
}

/**
 * Colors the canvas, or Preview, without getting in the way of the site's own CSS.
 *
 * A page background is part of the page, so it always applies. A layout's
 * `editorBackground` was chosen for the layout's own mode: there it applies too.
 * In the other mode it is only a fallback, or a light background would stay
 * under the site's dark-mode text. The text color that goes with either is
 * always a fallback. Without a background the page is left as the site has it.
 *
 * Fallbacks are in the first cascade layer, below any rule of the site, and on
 * `<html>`, below what the site sets on either `<html>` or `<body>`.
 */
export function applyPageColors(
  doc: Document,
  layout: PageLayout,
  isDark: boolean,
  pageBackground: BackgroundValue | null | undefined,
) {
  const { documentElement: html, body } = doc

  // Supports both patterns: CSS classes (.dark/.light) and data attributes ([data-theme='dark'])
  html.classList.toggle('dark', isDark)
  html.classList.toggle('light', !isDark)
  html.setAttribute('data-theme', isDark ? 'dark' : 'light')

  // A browser shows a page without a background on white. The frame is see-through
  const frame = doc.defaultView?.frameElement as HTMLElement | null | undefined
  if (frame) frame.style.backgroundColor = '#ffffff'

  const pageStyles = backgroundValueToCSS(pageBackground)
  const hasPageBackground = hasOwnBackground(pageBackground)
  const inLayoutMode = isDark === layout.isDark

  for (const property of ['background', 'mask-image', '-webkit-mask-image']) body.style.removeProperty(property)
  if (hasPageBackground) {
    // A solid color would stay under a gradient or picture of the site's
    body.style.backgroundImage = 'none'
    Object.assign(body.style, pageStyles)
  } else if (layout.background && inLayoutMode) {
    body.style.background = layout.background
    body.style.backgroundAttachment = 'fixed'
  }
  body.style.minHeight = '100vh'

  let fallback = doc.getElementById(FALLBACK_STYLES_ID)
  if (!fallback) {
    fallback = doc.createElement('style')
    fallback.id = FALLBACK_STYLES_ID
    // The first layer named is the weakest
    doc.head.prepend(fallback)
  }
  // Through a property, so that the value can't end the rule it is in
  if (layout.background) html.style.setProperty('--puck-canvas-background', layout.background)
  else html.style.removeProperty('--puck-canvas-background')
  // flow-root keeps the first block's margin inside <body>, or this shows above the site's own background
  const background =
    layout.background && !hasPageBackground && !inLayoutMode
      ? 'html { background: var(--puck-canvas-background); background-attachment: fixed; } body { display: flow-root; }'
      : ''
  // First without the text color, which depends on whose background shows
  fallback.textContent = `@layer puck-canvas-fallback { ${background} }`
  if (hasPageBackground || layout.background) {
    const color = readableText(hasPageBackground ? isDark : layout.isDark, backgroundLuminance(doc))
    fallback.textContent = `@layer puck-canvas-fallback { ${background} html { color: ${color}; } }`
  }
}
