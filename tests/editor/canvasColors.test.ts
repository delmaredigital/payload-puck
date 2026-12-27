// @vitest-environment happy-dom

/**
 * The canvas leaves the site's own colors alone (#91). It used to set the text
 * and background inline on <body>: white text on white in dark mode, and never
 * the site's colors. Which rule wins is the browser's business; here is what the
 * canvas writes.
 */

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Puck } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IframeWrapper, type IframeWrapperProps } from '../../src/editor/components/IframeWrapper.js'

let root: Root
let doc: Document

const light = [{ value: 'default', label: 'Default', editorBackground: '#f8fafc' }]
const dark = [{ value: 'default', label: 'Default', editorBackground: '#111827', editorDarkMode: true }]

function render(props: Partial<IframeWrapperProps> = {}, rootProps: Record<string, unknown> = {}) {
  act(() =>
    root.render(
      createElement(Puck, {
        key: JSON.stringify(rootProps),
        config: { components: {} },
        data: { content: [], root: { props: rootProps } },
        children: createElement(IframeWrapper, { document: doc, children: null, ...props }),
      } as never),
    ),
  )
  return {
    fallback: doc.head.firstElementChild!.textContent!,
    background: doc.body.style.background,
    color: doc.body.style.color,
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  doc = document.implementation.createHTMLDocument()
  doc.head.append(doc.createElement('style'))
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

describe('canvas colors', () => {
  it.each([false, true])('sets only the theme without a layout background (dark: %s)', (isDark) => {
    const { fallback, background, color } = render({ previewDarkModeOverride: isDark })
    expect(doc.documentElement.dataset.theme).toBe(isDark ? 'dark' : 'light')
    expect(doc.documentElement.classList.contains('dark')).toBe(isDark)
    expect(doc.documentElement.classList.contains('light')).toBe(!isDark)
    expect([background, color]).toEqual(['', ''])
    expect(fallback).not.toMatch(/color|background/)
  })

  it.each([
    ['light', light, '#f8fafc', '#1f2937'],
    ['dark', dark, '#111827', '#ffffff'],
  ])("applies a %s layout's background in its own mode, and as a fallback in the other", (_name, layouts, value, ink) => {
    const isDark = layouts === dark
    const own = render({ layouts })
    expect(own.background).toContain(value)
    expect(own.color).toBe('')
    expect(own.fallback).toContain(`color: ${ink}`)
    expect(own.fallback).not.toContain('background')

    const other = render({ layouts, previewDarkModeOverride: !isDark })
    expect(other.background).toBe('')
    expect(other.fallback).toMatch(/^@layer puck-canvas-fallback \{ html \{/)
    expect(other.fallback).toContain(`color: ${ink}`)
    expect(other.fallback).toContain('background: var(--puck-canvas-background)')
    expect(doc.documentElement.style.getPropertyValue('--puck-canvas-background')).toBe(value)
  })

  it("keeps the page's own background in both modes", () => {
    const pageBackground = { type: 'solid', solid: { hex: '#ff0000', opacity: 100 } }
    for (const previewDarkModeOverride of [false, true]) {
      const { fallback } = render({ layouts: light, previewDarkModeOverride }, { pageBackground })
      expect(doc.body.style.backgroundColor).toMatch(/#ff0000|rgba?\(255, 0, 0/)
      expect(fallback).not.toContain('background')
    }
  })

  it('treats a page background of none as not set', () => {
    expect(render({ layouts: light }, { pageBackground: { type: 'none' } }).background).toContain('#f8fafc')
  })
})
