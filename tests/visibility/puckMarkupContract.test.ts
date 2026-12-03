/**
 * Contract with the installed @puckeditor/core for block visibility.
 *
 * The editor marks hidden blocks with CSS keyed on attributes Puck renders:
 * - `data-puck-component="<id>"` on every block in the canvas;
 * - `data-puck-layer-tree-id="<id>"` on every Outline row (undocumented).
 * It also relies on the action bar being drawn outside the block, so graying
 * a block's content never dims its toolbar, and on `puck.isEditing` telling
 * editor renders from live ones.
 *
 * These read Puck's shipped code, so a Puck upgrade that changes any of this
 * fails here instead of silently dropping the badges or the live-page hiding.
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

/** Source of one module as bundled, from its `// path` marker to the next marker. */
function moduleSource(path: string): string {
  const parts = shipped.split(`// ${path}\n`)
  expect(parts.length, `${path} not found in the installed Puck`).toBeGreaterThan(1)
  // A module can appear in several pieces (imports first, body later); keep them all
  return parts.slice(1).map((part) => part.split(/\n\/\/ [\w@./-]+\.(?:tsx?|css)[^\n]*\n/)[0]).join('\n')
}

describe('installed Puck markup used by block visibility', () => {
  it('puts data-puck-layer-tree-id on each Outline row', () => {
    const layer = moduleSource('components/LayerTree/components/layer/index.tsx')
    expect(layer).toMatch(/\(\s*"li",\s*\{[^]*?"data-puck-layer-tree-id": node\.itemId/)
  })

  it('puts data-puck-component on each block in the canvas', () => {
    const draggable = moduleSource('components/DraggableComponent/index.tsx')
    expect(draggable).toContain('el.setAttribute("data-puck-component", id)')
  })

  it("draws the action bar in a portal outside the block, so graying a block can't dim it", () => {
    const draggable = moduleSource('components/DraggableComponent/index.tsx')
    expect(draggable).toMatch(/createPortal\d*\([^]*?CustomActionBar[^]*?portalEl \|\| document\.body/)
    expect(draggable).toContain('ownerDocument.body')
  })

  it('passes puck.isEditing true in the editor and false in <Render>', () => {
    expect(shipped).toMatch(/renderDropZone: DropZoneEditPure,\s*isEditing: true/)
    expect(moduleSource('components/Render/index.tsx')).toMatch(/isEditing: false/)
  })

  it('composes overrides.actionBar as a component that receives the actions as children', () => {
    const draggable = moduleSource('components/DraggableComponent/index.tsx')
    expect(draggable).toContain('overrides.actionBar || DefaultActionBar')
  })
})

describe('Outline rows', () => {
  const css = readFileSync(join(dist, 'index.css'), 'utf8')
  const ours = readFileSync(new URL('../../src/editor/outline.css', import.meta.url), 'utf8')
  const editor = readFileSync(new URL('../../src/editor/PuckEditorImpl.client.tsx', import.meta.url), 'utf8')

  it('inherit the editor root text color on block rows when the fallback token is undefined', () => {
    // DarkModeStyles sets the light text color on Puck's .Puck root.
    expect(css).toMatch(/color: var\(--_puck-outline-color-text\)/)
    expect(css).toMatch(/--_puck-outline-color-text: var\(\s*--puck-outline-color-text,\s*var\(\s*--puck-color-text-primary\s*\)\s*\)/)
    expect(css).not.toMatch(/--puck-color-text-primary\s*:/)
  })

  it('use the public zone variables for slot row styles', () => {
    expect(css).toMatch(/color: var\(--_puck-outline-zone-color-text\)/)
    expect(css).toMatch(/--_puck-outline-zone-color-text: var\(\s*--puck-outline-zone-color-text,/)
    expect(css).toMatch(/font-size: var\(\s*--puck-outline-zone-font-size,/)
  })

  it('set only the zone variables, at zero specificity, from Puck tokens', () => {
    const declarations = [...ours.replace(/\/\*[^]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
      .map(([, name, value]) => [name, value.trim()])
    expect(declarations).toEqual([
      ['--puck-outline-zone-color-text', 'var(--puck-color-text)'],
      ['--puck-outline-zone-font-size', 'var(--puck-font-size-xxxs)'],
    ])
    expect(ours).toContain(':where(:root)')
    expect(ours).not.toMatch(/\._?[A-Z]\w*-/) // no selectors on Puck's internal classes
  })

  it('are loaded by every editor', () => {
    expect(editor).toContain("import './outline.css'")
  })
})
