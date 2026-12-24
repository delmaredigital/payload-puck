'use client'

/**
 * Renders a field layout with Puck's sidebar components. A client module:
 * `FieldTab` and `FieldGroup` aren't in Puck's server entry point, so
 * `fieldLayout.tsx` (reachable from server components through the `/fields`
 * and `/components` entry points) must not import them itself.
 */

import type { ReactNode } from 'react'
import { FieldGroup, FieldTab } from '@puckeditor/core'
import type { FieldLayout, FieldLayoutEntry, RenderedFields } from './fieldLayout.js'

function slugify(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

function renderEntry(entry: FieldLayoutEntry, fields: RenderedFields): ReactNode {
  if (typeof entry === 'string') return fields[entry]

  const nodes = entry.fields.map((name) => fields[name]).filter((node) => node != null)
  if (nodes.length === 0) return null

  const id = entry.id ?? `payload-puck-${slugify(entry.group)}`
  return entry.collapsible ? (
    <FieldGroup
      key={id}
      id={id}
      label={entry.group}
      variant={entry.variant}
      defaultExpanded={entry.defaultExpanded ?? true}
    >
      {nodes}
    </FieldGroup>
  ) : (
    <FieldGroup key={id} collapsible={false} label={entry.group} variant={entry.variant}>
      {nodes}
    </FieldGroup>
  )
}

export function FieldLayoutView({
  layout,
  placed,
  end,
  fields,
}: {
  layout: FieldLayout
  /** Every field name the layout places, from `getFieldLayoutNames` */
  placed: string[]
  /** The fields that end the last tab */
  end: string[]
  fields: RenderedFields
}) {
  const unplaced = Object.keys(fields).filter((name) => !placed.includes(name))
  const nodes = (names: string[]) => names.filter((name) => name in fields).map((name) => fields[name])

  return (
    <>
      {layout.pinned?.map((name) => fields[name])}
      {layout.tabs.map((tab, index) => {
        const content = tab.fields.map((entry) => renderEntry(entry, fields))
        if (index === 0) content.push(...nodes(unplaced))
        if (index === layout.tabs.length - 1) content.push(...nodes(end))
        if (content.every((node) => node == null)) return null

        return (
          <FieldTab key={tab.value ?? tab.label} label={tab.label} value={tab.value}>
            {content}
          </FieldTab>
        )
      })}
      {layout.tabs.length === 0 && nodes([...unplaced, ...end])}
    </>
  )
}
