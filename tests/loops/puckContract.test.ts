/**
 * Contract with the installed @puckeditor/core for Loops in the canvas.
 *
 * Puck hands a block its rich text as an element: its inline editor with the
 * HTML in `value`, or its read-only view with the HTML in `content`, each with
 * the richtext `field`. The canvas reads the HTML from there to show it filled
 * (see src/loops/preview.tsx). This fails if a Puck upgrade renames them.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const dist = join(dirname(require.resolve('@puckeditor/core/package.json')), 'dist')
const shipped = readdirSync(dist)
  .filter((file) => file.endsWith('.mjs'))
  .map((file) => readFileSync(join(dist, file), 'utf8'))
  .join('\n')

describe('installed Puck rich text transform used by Loops', () => {
  const transform = shipped.slice(shipped.indexOf('getRichTextTransform = '), shipped.indexOf('getRichTextTransform = ') + 1200)

  it('exists', () => {
    expect(transform.length).toBeGreaterThan(100)
  })

  it('passes the HTML to the read-only view as content, with the field', () => {
    expect(transform).toMatch(/RichTextRender,\s*\{\s*content: value,\s*field\s*\}/)
  })

  it('passes the HTML to the inline editor as value, with the field', () => {
    expect(transform).toMatch(/InlineEditorWrapper,\s*\{\s*value,[^}]*field,/)
  })
})
