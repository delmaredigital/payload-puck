// @vitest-environment happy-dom

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { PAYLOAD_4_TOKENS_CSS, usePayload4Tokens } from '../../src/editor/hooks/usePayload4Tokens.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const names = (css: string, pattern: RegExp) => new Set([...css.matchAll(pattern)].map(([, name]) => name))
const root = document.documentElement
const injected = () => document.getElementById('puck-payload-4-tokens')

function open() {
  const host = createRoot(document.createElement('div'))
  const Editor = () => (usePayload4Tokens(), null)
  act(() => host.render(createElement(Editor)))
  return () => act(() => host.unmount())
}

afterEach(() => root.removeAttribute('style'))

describe("Payload 3's tokens on Payload 4", () => {
  it('defines every token the plugin uses', () => {
    const src = join(process.cwd(), 'src')
    const source = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(tsx?|css)$/.test(file))
      .map((file) => readFileSync(join(src, file), 'utf8'))
      .join('\n')
    const used = names(source, /var\((--theme-[a-z]+(?:-[a-z]+)?(?:-\d+)?)/g)
    const defined = names(PAYLOAD_4_TOKENS_CSS, /(--theme-[\w-]+):/g)
    expect(used.size).toBeGreaterThan(20)
    expect([...used].filter((name) => !defined.has(name))).toEqual([])
  })

  const payload4Colors = join(process.cwd(), 'compat/payload-4/node_modules/@payloadcms/ui/dist/css/colors.css')
  it.skipIf(!existsSync(payload4Colors))('builds them from colors Payload 4 has', () => {
    const available = names(readFileSync(payload4Colors, 'utf8'), /(--color-[\w-]+):/g)
    expect([...names(PAYLOAD_4_TOKENS_CSS, /var\((--color-[\w-]+)/g)].filter((name) => !available.has(name))).toEqual([])
  })

  it('adds them on Payload 4 while the editor is open', () => {
    root.style.setProperty('--color-bg-inverse', '#2c2c2c')
    const close = open()
    expect(injected()?.textContent).toBe(PAYLOAD_4_TOKENS_CSS)
    close()
    expect(injected()).toBeNull()
  })

  it('leaves Payload 3 and pages outside the admin alone', () => {
    const close = open()
    expect(injected()).toBeNull()
    close()
    root.style.setProperty('--color-bg-inverse', '#2c2c2c')
    root.style.setProperty('--theme-elevation-0', '#fff')
    const closeAgain = open()
    expect(injected()).toBeNull()
    closeAgain()
  })
})
