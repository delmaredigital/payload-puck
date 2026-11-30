/**
 * Static guard: a module without `'use client'` may only import from
 * `@puckeditor/core` what Puck's server entry point exports.
 *
 * In a React Server Components graph `@puckeditor/core` resolves to its
 * `react-server` entry, which has `Render` and a few data helpers and none of
 * the editor components. A non-client module importing `FieldTab` there fails
 * the consumer's build as soon as a server component imports anything from the
 * same entry point: `fieldLayout.tsx` did this from 0.10.0 to 0.12.3, breaking
 * `import { backgroundValueToCSS } from '@delmaredigital/payload-puck/fields'`
 * in server components.
 */

import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../../src/', import.meta.url))

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

const isClientModule = (source: string) => /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*['"]use client['"]/.test(source)

/** Names a module imports from `@puckeditor/core` at runtime (type-only imports excluded) */
function runtimePuckImports(source: string): string[] {
  const names: string[] = []
  for (const match of source.matchAll(/^import\s+(?!type\b)([^'";]*?)\s+from\s+['"]@puckeditor\/core['"]/gm)) {
    const clause = match[1]
    const braces = clause.match(/\{([\s\S]*)\}/)
    const defaultOrNamespace = clause.replace(/\{[\s\S]*\}/, '').replace(/,/g, '').trim()
    if (defaultOrNamespace) names.push(defaultOrNamespace)
    for (const specifier of braces?.[1].split(',') ?? []) {
      const name = specifier.trim()
      if (name && !name.startsWith('type ')) names.push(name.split(/\s+as\s+/)[0])
    }
  }
  return names
}

describe("Puck's server entry point", () => {
  it('exports everything non-client modules import from @puckeditor/core', async () => {
    const serverExports = new Set(Object.keys(await import('@puckeditor/core/rsc')))
    expect(serverExports.has('Render')).toBe(true)

    const offenders = sourceFiles(SRC).flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      if (isClientModule(source)) return []
      const missing = runtimePuckImports(source).filter((name) => !serverExports.has(name))
      return missing.length ? [`${relative(SRC, file)}: ${missing.join(', ')}`] : []
    })

    expect(offenders).toEqual([])
  })

  it('recognizes the import forms it guards', () => {
    expect(runtimePuckImports("import { FieldTab, type Config, Render as R } from '@puckeditor/core'")).toEqual(['FieldTab', 'Render'])
    expect(runtimePuckImports("import type { Config } from '@puckeditor/core'")).toEqual([])
    expect(isClientModule("/** doc */\n'use client'\nimport x from 'y'")).toBe(true)
    expect(isClientModule("import x from 'y'\n// 'use client'")).toBe(false)
  })
})
