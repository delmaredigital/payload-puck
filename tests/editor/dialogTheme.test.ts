// @vitest-environment happy-dom

import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, createElement, Fragment, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Puck } from '@puckeditor/core'
import { describe, expect, it, vi } from 'vitest'
import { DarkModeStyles } from '../../src/editor/components/DarkModeStyles.js'
import { HeaderActions } from '../../src/editor/components/HeaderActions.js'
import { memoryStorage } from '../clipboard/memoryStorage.js'

vi.mock('@payloadcms/ui', () => ({ useLocale: () => ({ code: 'en' }) }))

const require = createRequire(import.meta.url)
const appPath = require.resolve('@payloadcms/ui/scss/app.scss')
const app = readFileSync(appPath, 'utf8')
const colors = readFileSync(join(dirname(appPath), 'colors.scss'), 'utf8')
const variable = /var\(\s*(--[\w-]+)/g
const declaration = /(--[\w-]+)\s*:\s*([^;]+);/g
const sourceRoot = join(dirname(fileURLToPath(import.meta.url)), '../../src')

function readRule(source: string, selector: string) {
  const lines = source.split('\n')
  const start = lines.findIndex((line) => line.trim() === `${selector} {`)
  if (start < 0) throw new Error(`Missing rule for ${selector} in Payload's admin styles`)
  const indent = lines[start].match(/^\s*/)?.[0]
  const end = lines.indexOf(`${indent}}`, start + 1)
  if (end < 0) throw new Error(`Unclosed rule for ${selector} in Payload's admin styles`)
  return lines.slice(start + 1, end).join('\n')
}

// Payload's component CSS consumes these tokens. Its admin Sass defines them
// in the default :root rules, with dark mode overrides on html.
const light = [readRule(colors, ':root'), readRule(app, ':root')]
const dark = [readRule(colors, "html[data-theme='dark']"), readRule(app, "&[data-theme='dark']")]

function declarations(rules: string[]) {
  return new Map(rules.flatMap((rule) => [...rule.matchAll(declaration)].map(([, name, value]) => [name, value] as const)))
}

function editorSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return editorSources(path)
    return /\.(ts|tsx|css)$/.test(path) ? [path] : []
  })
}

function luminance(color: string) {
  const rgb = color.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\)$/)
  if (!rgb) throw new Error(`Expected a resolved RGB color, received ${color}`)
  const [red, green, blue] = rgb.slice(1).map((channel) => {
    const srgb = Number(channel) / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}

function resolveColor(value: string, tokens: Map<string, string>): string {
  const token = value.match(/^var\((--[\w-]+)/)?.[1]
  if (!token) return value
  const declaration = tokens.get(token)
  if (!declaration) throw new Error(`Unresolved color token ${token}`)
  return resolveColor(declaration, tokens)
}

function expectAA(text: HTMLElement, surface: HTMLElement, color: (element: HTMLElement, property: string) => string) {
  const foreground = luminance(color(text, 'color'))
  const background = luminance(color(surface, 'background-color'))
  const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
  expect(contrast, text.textContent ?? '').toBeGreaterThanOrEqual(4.5)
}

describe('editor theme', () => {
  it('uses variables defined by Payload in both themes or by the editor library that owns them', () => {
    const lightTokens = declarations(light)
    const darkTokens = declarations([...light, ...dark])
    const puckTokens = declarations([readFileSync(require.resolve('@puckeditor/core/puck.css'), 'utf8')])
    const radix = readFileSync(require.resolve('@radix-ui/react-popover'), 'utf8')
    const missing: string[] = []

    for (const dir of ['editor', 'fields', 'clipboard', 'visibility', 'ai/plugins']) {
      for (const file of editorSources(join(sourceRoot, dir))) {
        const tokens = new Set([...readFileSync(file, 'utf8').matchAll(variable)].map(([, name]) => name))
        for (const token of tokens) {
          const exists = token.startsWith('--puck-') ? puckTokens.has(token)
            : token.startsWith('--radix-popover-') ? radix.includes(`"${token}":`)
            : lightTokens.has(token) && darkTokens.has(token)
          if (!exists) missing.push(`${relative(sourceRoot, file)}: ${token}`)
        }
      }
    }

    expect(missing).toEqual([])
  })

  it('keeps Save Failed readable as the admin switches themes with the dialog open', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('localStorage', memoryStorage())
    const html = document.documentElement
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    const field = document.body.appendChild(document.createElement('div'))
    field.className = '_PuckFields_test_1'
    field.style.backgroundColor = 'var(--theme-bg)'

    try {
      html.dataset.theme = 'light'
      await act(async () => {
        root.render(createElement(Fragment, null,
          createElement(DarkModeStyles),
          createElement(Puck, {
            config: { components: {} },
            data: { content: [], root: { props: {} } },
            iframe: { enabled: false },
            overrides: {
              headerActions: ({ children }: { children: ReactNode }) => createElement(HeaderActions, {
                children, onBack: vi.fn(), onPreview: vi.fn(), onSave: vi.fn(),
                isSaving: false, hasUnsavedChanges: true, lastSaved: null,
                saveError: 'The server rejected the save.',
              }),
            },
          }),
        ))
      })

      const title = [...document.querySelectorAll('h3')].find((heading) => heading.textContent === 'Save Failed')!
      const subtitle = title.nextElementSibling as HTMLElement
      const header = title.parentElement!.parentElement!
      const dialog = header.parentElement!
      const bodyText = dialog.querySelectorAll('p')[1]
      const close = dialog.querySelector('button')!
      const footer = close.parentElement!
      // The dialog renders on document.body, outside Puck's light header
      const puckHeader = container.querySelector<HTMLElement>('[class*="_PuckHeader_"]')!
      expect(puckHeader).toBeTruthy()
      expect(puckHeader.contains(title)).toBe(false)
      // A button in the header
      const back = [...puckHeader.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Back')!
      expect(back).toBeTruthy()

      for (const theme of ['light', 'dark'] as const) {
        await act(async () => {
          html.dataset.theme = theme
          await new Promise((resolve) => setTimeout(resolve, 0))
        })
        const overrides = document.getElementById('puck-dark-mode-styles')
        expect(Boolean(overrides)).toBe(theme === 'dark')

        // Happy DOM loses inherited custom properties when caching computed
        // styles. Match the injected selectors on the mounted DOM and resolve
        // their tokens against Payload's root declarations explicitly.
        const host = declarations(theme === 'dark' ? [...light, ...dark] : light)
        const rules = [...(overrides?.textContent ?? '').matchAll(/([^{}]+)\{([^{}]+)\}/g)]
          .map(([, selector, body]) => ({ selector: selector.trim(), tokens: declarations([body]) }))
        const color = (element: HTMLElement, property: string) => {
          const inherited = rules.flatMap(({ selector, tokens }) => element.closest(selector) ? [...tokens] : [])
          const tokens = new Map([...host, ...inherited])
          return resolveColor(element.style.getPropertyValue(property), tokens)
        }
        const background = (element: HTMLElement) => color(element, 'background-color')

        expect(background(field)).toBe('rgb(255, 255, 255)')
        expect(background(header)).toBe(theme === 'light' ? 'rgb(250, 241, 240)' : 'rgb(44, 26, 24)')
        expect(background(dialog)).toBe(theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(20, 20, 20)')
        expect(background(footer)).toBe(theme === 'light' ? 'rgb(245, 245, 245)' : 'rgb(34, 34, 34)')
        expectAA(title, header, color)
        expectAA(subtitle, header, color)
        expectAA(bodyText, dialog, color)
        expectAA(close, close, color)
        // The header keeps light values in both themes, matching Puck's white
        // header: without them its buttons swap to the dark palette
        expect(background(back)).toBe('rgb(255, 255, 255)')
        expectAA(back, back, color)
      }
    } finally {
      act(() => root.unmount())
      container.remove()
      field.remove()
      delete html.dataset.theme
      vi.unstubAllGlobals()
    }
  })
})
