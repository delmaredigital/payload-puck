// @vitest-environment happy-dom

import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, createElement, Fragment, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Puck } from '@puckeditor/core'
import headingAnalyzer from '@puckeditor/plugin-heading-analyzer'
import { describe, expect, it, vi } from 'vitest'
import { composeClipboardOverrides, createEditorClipboard } from '../../src/clipboard/editor.js'
import { DarkModeStyles } from '../../src/editor/components/DarkModeStyles.js'
import { HeaderActions } from '../../src/editor/components/HeaderActions.js'
import { PreviewModal } from '../../src/editor/components/PreviewModal.js'
import { VersionHistory } from '../../src/editor/components/VersionHistory.js'
import { overlayColors } from '../../src/editor/overlayColors.js'
import { createVersionHistoryPlugin } from '../../src/editor/plugins/versionHistoryPlugin.js'
import { FolderPickerField } from '../../src/fields/FolderPickerField.js'
import { MediaField } from '../../src/fields/MediaField.js'
import { Dropdown } from '../../src/fields/richtext/controls/DropdownPortal.js'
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

function declarations(rules: string[], pattern = declaration) {
  return new Map(rules.flatMap((rule) => [...rule.matchAll(pattern)].map(([, name, value]) => [name, value] as const)))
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

function buttonNamed(container: ParentNode, label: string) {
  const button = [...container.querySelectorAll('button')].find((element) => element.textContent?.trim() === label)
  if (!button) throw new Error(`Missing button ${label}`)
  return button
}

function expectBodyOverlay(element: HTMLElement, container: HTMLElement) {
  expect(document.body.contains(element)).toBe(true)
  expect(container.contains(element)).toBe(false)
  expect(element.style.backgroundColor).toBe(overlayColors.background)
  expect(resolveColor(element.style.backgroundColor, declarations([...light, ...dark]))).toBe('rgb(20, 20, 20)')
}

const version = {
  id: 'version', parent: 'page', version: { title: 'Page' },
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
}

const previewConfig = {
  components: { Link: { render: () => createElement('a', { href: '/next' }, 'Next page') } },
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
        // Written in Payload 4's colors, which payload4Tokens.test.ts checks.
        if (file.endsWith('usePayload4Tokens.ts')) continue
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

  it('keeps the docked chrome light and Save Failed readable as the admin switches themes', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('localStorage', memoryStorage())
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ docs: [version, { ...version, id: 'older' }] })))
    const html = document.documentElement
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    const clipboard = createEditorClipboard()

    try {
      html.dataset.theme = 'light'
      await act(async () => {
        root.render(createElement(Fragment, null,
          createElement(DarkModeStyles),
          createElement(Puck, {
            config: { components: { Example: { render: () => createElement('p', null, 'Example text') } } },
            data: { content: [{ type: 'Example', props: { id: 'example' } }], root: { props: {} } },
            iframe: { enabled: false },
            plugins: [headingAnalyzer, createVersionHistoryPlugin({ pageId: 'page' })],
            overrides: composeClipboardOverrides({
              headerActions: ({ children }: { children: ReactNode }) => createElement(HeaderActions, {
                children, onBack: vi.fn(), onPreview: vi.fn(), onSave: vi.fn(),
                onOpenPreview: vi.fn(), onPublish: vi.fn(),
                isSaving: false, hasUnsavedChanges: true, lastSaved: null,
                saveError: 'The server rejected the save.',
              }),
              fields: ({ children }) => createElement('div', {
                'data-field-probe': '', style: { backgroundColor: 'var(--theme-bg)' },
              }, children, createElement('input', { placeholder: 'Field placeholder' })),
            }, clipboard),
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
      const chrome = container.querySelector<HTMLElement>('.Puck')!
      const field = chrome.querySelector<HTMLElement>('[class*="_PuckFields_"] [data-field-probe]')!
      const fieldInput = field.querySelector('input[placeholder="Field placeholder"]')!
      const outline = chrome.querySelector<HTMLElement>('[data-puck-layer-tree-id="example"]')!
      const audit = [...chrome.querySelectorAll('div')].find((element) => element.textContent === 'No headings.')!
      const historyTitle = [...chrome.querySelectorAll('h3')].find((element) => element.textContent === 'Version History')!
      const history = historyTitle.parentElement!.parentElement!
      const restore = buttonNamed(history, 'Restore')
      expect(puckHeader).toBeTruthy()
      expect(puckHeader.contains(title)).toBe(false)
      expect(chrome.contains(title)).toBe(false)
      // A button in the header
      const back = buttonNamed(puckHeader, 'Back')
      expect(back).toBeTruthy()
      const primaryButtons = ['Preview', 'Publish'].map((label) => buttonNamed(puckHeader, label))

      await act(async () => clipboard.status.show('Block copied'))
      const toast = document.querySelector<HTMLElement>('[data-payload-puck-clipboard-toast]')!
      expect(toast.parentElement).toBe(document.body)
      expect(toast.style.backgroundColor).toBe(overlayColors.text)
      expect(toast.style.color).toBe(overlayColors.background)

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
          .map(([, selector, body]) => ({ selector: selector.trim(), properties: declarations([body], /([\w-]+)\s*:\s*([^;]+);/g) }))
        const color = (element: HTMLElement, property: string) => {
          const inherited = rules.flatMap(({ selector, properties }) => element.closest(selector) ? [...properties] : [])
          const tokens = new Map([...host, ...inherited])
          return resolveColor(element.style.getPropertyValue(property), tokens)
        }
        const background = (element: HTMLElement) => color(element, 'background-color')

        if (theme === 'dark') {
          const chromeRule = rules.find(({ selector }) => chrome.matches(selector))!
          expect(Object.fromEntries(chromeRule.properties)).toMatchObject({
            'color-scheme': 'light',
            color: '#1f2937',
            '--theme-bg': 'rgb(255, 255, 255)',
            '--theme-input-bg': 'rgb(255, 255, 255)',
            '--theme-text': 'rgb(47, 47, 47)',
            '--theme-elevation-900': 'rgb(20, 20, 20)',
            '--theme-error-700': 'var(--color-error-700, #902c2b)',
          })
          for (const element of [puckHeader, field, outline, audit, history]) {
            expect(element.closest(chromeRule.selector)).toBe(chrome)
          }
          const declared = (element: Element, property: string, pseudo = '') => rules.find(({ selector, properties }) =>
            selector.endsWith(pseudo) && element.matches(pseudo ? selector.slice(0, -pseudo.length) : selector) && properties.has(property),
          )?.properties.get(property)
          expect(declared(fieldInput, 'color')).toBe('#1f2937')
          expect(declared(fieldInput, 'background-color')).toBe('var(--theme-input-bg)')
          expect(declared(historyTitle, 'color')).toBe('inherit')
          expect(declared(fieldInput, 'color', '::placeholder')).toBe('#656565')
          expectBodyOverlay(dialog, container)
          expect(color(toast, 'color')).toBe('rgb(20, 20, 20)')
          expectAA(toast, toast, color)
        }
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
        for (const button of primaryButtons) {
          expect(background(button)).toBe('rgb(20, 20, 20)')
          expectAA(button, button, color)
        }
        expect(history.style.backgroundColor).toBe('var(--puck-color-white)')
        expect(history.style.color).toBe('var(--puck-color-grey-02)')
        expect(restore.style.color).toBe('var(--puck-color-grey-04)')
      }
    } finally {
      act(() => root.unmount())
      container.remove()
      delete html.dataset.theme
      vi.unstubAllGlobals()
    }
  })

  it.each([
    {
      name: 'preview navigation',
      render: () => createElement(PreviewModal, {
        isOpen: true, onClose: vi.fn(), config: previewConfig,
        data: { content: [{ type: 'Link', props: { id: 'link' } }], root: { props: {} } },
      }),
      open: (chrome: HTMLElement) => chrome.querySelector('a')!.click(),
      overlay: () => [...document.querySelectorAll('h3')]
        .find((heading) => heading.textContent === 'Navigate away?')!.parentElement!.parentElement!.parentElement!,
    },
    {
      name: 'media picker',
      render: () => createElement(MediaField, { value: null, onChange: vi.fn() }),
      open: (chrome: HTMLElement) => buttonNamed(chrome, 'Select Image').click(),
      overlay: () => [...document.querySelectorAll('h2')]
        .find((heading) => heading.textContent === 'Select Media')!.parentElement!.parentElement!,
    },
    {
      name: 'header history dropdown',
      render: () => createElement(VersionHistory, { pageId: 'page' }),
      open: (chrome: HTMLElement) => buttonNamed(chrome, 'History').click(),
      overlay: () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Version History"]')!,
    },
    {
      name: 'folder picker dropdown',
      render: () => createElement(FolderPickerField, { value: null, onChange: vi.fn() }),
      open: (chrome: HTMLElement) => buttonNamed(chrome, '(Root level)').click(),
      overlay: () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Select Folder"]')!,
    },
    {
      name: 'rich-text popover',
      render: () => createElement(Dropdown, {
        isOpen: true, onOpenChange: vi.fn(),
        trigger: createElement('button', null, 'Rich-text options'), children: 'Options',
      }),
      overlay: () => document.querySelector<HTMLElement>('[data-puck-rte-menu]')!,
    },
  ])('uses the dark admin palette in the $name', async ({ render, open, overlay }) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ docs: [] })))
    const html = document.documentElement
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)

    try {
      html.dataset.theme = 'dark'
      await act(async () => {
        root.render(createElement(Fragment, null,
          createElement(DarkModeStyles),
          createElement('div', { className: 'Puck' }, render()),
        ))
      })

      const chrome = container.querySelector<HTMLElement>('.Puck')!
      if (open) await act(async () => open(chrome))
      expectBodyOverlay(overlay(), container)
    } finally {
      act(() => root.unmount())
      container.remove()
      delete html.dataset.theme
      vi.unstubAllGlobals()
    }
  })
})
