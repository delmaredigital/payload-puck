/**
 * What the "Visual Editor" button and list cell have in common: where they link
 * to, how they look, and where their settings are.
 */

import type { CSSProperties } from 'react'

interface FieldWithSettings {
  admin?: { custom?: unknown }
  custom?: unknown
}

/**
 * The settings on the UI field. Payload sends `admin.custom` to the browser and
 * keeps `custom` on the server, so the latter only reaches a component that a
 * site renders itself.
 */
export function editorLinkSettings<Settings>(field: unknown): Partial<Settings> {
  const { admin, custom } = (field ?? {}) as FieldWithSettings
  return { ...(custom as Partial<Settings>), ...(admin?.custom as Partial<Settings>) }
}

/** The editor for a document: in the admin, or at the site's own `pattern`. */
export function editorHref({ id, collection, adminRoute = '/admin', pattern }: {
  id: string | number
  collection: string
  adminRoute?: string
  pattern?: string
}): string {
  if (!pattern) return `${adminRoute === '/' ? '' : adminRoute}/puck-editor/${collection}/${id}`
  return pattern.replace(/\{(id|collection|collectionSlug)\}/g, (_, name) => (name === 'id' ? String(id) : collection))
}

export const editorLinkStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  padding: '10px 16px',
  backgroundColor: 'var(--theme-success-500, var(--color-bg-brand, #22c55e))',
  color: 'white',
  borderRadius: '6px',
  textDecoration: 'none',
  fontSize: '14px',
  fontWeight: 500,
  whiteSpace: 'nowrap',
  transition: 'opacity 0.15s',
}
