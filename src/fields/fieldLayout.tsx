/**
 * Field Layout - arranges a component's sidebar fields into tabs and groups
 *
 * Builds a Puck `renderFields` function (Puck 0.24+) from a declarative layout.
 * Only the editor sidebar changes; props, saved data and rendering are untouched.
 *
 * Fields the layout doesn't mention are appended to the first tab rather than
 * dropped, so a consumer who extends a built-in component with extra fields
 * still sees them.
 *
 * The Visibility control of the block comes at the end of the last tab.
 *
 * Usage:
 * ```tsx
 * renderFields: createFieldLayout({
 *   tabs: [
 *     { label: 'General', fields: ['text', 'link'] },
 *     { label: 'Style', fields: ['background', { group: 'Border', fields: ['border', 'radius'] }] },
 *   ],
 *   end: ['_reset'],
 * })
 * ```
 *
 * This module is safe to import from a server component: the Puck sidebar
 * components it renders live in `FieldLayoutView`, a client module. Puck's
 * server entry point doesn't export them.
 */

import type { ReactNode } from 'react'
import type { FieldGroupVariant } from '@puckeditor/core'
import { FieldLayoutView } from './FieldLayoutView.js'
import { VISIBILITY_PROP } from '../visibility/core.js'

// =============================================================================
// Types
// =============================================================================

export interface FieldLayoutGroup {
  /** Group label shown above its fields */
  group: string
  fields: string[]
  /** Let users collapse the group (default: false) */
  collapsible?: boolean
  /** Start expanded when collapsible (default: true) */
  defaultExpanded?: boolean
  variant?: FieldGroupVariant
  /**
   * Key for the group's expanded state. Groups sharing an id share that state,
   * which keeps it stable while switching between components.
   */
  id?: string
}

export type FieldLayoutEntry = string | FieldLayoutGroup

export interface FieldLayoutTab {
  label: string
  /** Tab identity; the selected tab persists across components with the same value */
  value?: string
  fields: FieldLayoutEntry[]
}

export interface FieldLayout {
  /** Fields shown above the tabs, on every tab */
  pinned?: string[]
  tabs: FieldLayoutTab[]
  /** Fields that end the last tab, below the block's Visibility control */
  end?: string[]
}

export type RenderedFields = Partial<Record<string, ReactNode>>

// =============================================================================
// Helpers
// =============================================================================

/** Every field name a layout places explicitly, in layout order */
export function getFieldLayoutNames(layout: FieldLayout): string[] {
  const names = [...(layout.pinned ?? [])]
  for (const tab of layout.tabs) {
    for (const entry of tab.fields) {
      if (typeof entry === 'string') names.push(entry)
      else names.push(...entry.fields)
    }
  }
  return [...names, ...(layout.end ?? [])]
}

/** The `renderFields` functions made here, which place the Visibility control themselves. */
const ownLayouts = new WeakSet<object>()

export function isFieldLayout(renderFields: unknown): boolean {
  return typeof renderFields === 'function' && ownLayouts.has(renderFields)
}

// =============================================================================
// Factory
// =============================================================================

/**
 * Creates a `renderFields` function that lays out fields in tabs and groups.
 *
 * Hidden fields (slots, or fields hidden by `resolveFields`) are absent from
 * Puck's rendered map and simply don't appear; a tab or group left with no
 * visible fields isn't rendered.
 */
export function createFieldLayout(layout: FieldLayout) {
  const names = getFieldLayoutNames(layout)
  // A layout can also give the control a place of its own
  const end = [...(names.includes(VISIBILITY_PROP) ? [] : [VISIBILITY_PROP]), ...(layout.end ?? [])]
  const placed = [...names, VISIBILITY_PROP]

  function renderFields({ fields }: { fields: RenderedFields }) {
    return <FieldLayoutView layout={layout} placed={placed} end={end} fields={fields} />
  }
  ownLayouts.add(renderFields)
  return renderFields
}
