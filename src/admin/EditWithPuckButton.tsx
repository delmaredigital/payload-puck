'use client'

import type { UIFieldClientProps } from 'payload'
import { useAuth, useDocumentInfo, useConfig } from '@payloadcms/ui'
import { clipboardEnabled, useClipboardGuard } from '../clipboard/signOut.js'

/**
 * Props for EditWithPuckButton when used standalone
 */
export interface EditWithPuckButtonProps {
  /**
   * Document ID to edit
   */
  id?: string
  /**
   * Collection slug
   * @default 'pages'
   */
  collectionSlug?: string
  /**
   * Custom path pattern for the Puck editor
   * Use {id} as placeholder for the document ID, {collection} for collection slug
   * @default Uses admin view: '/admin/puck-editor/{collection}/{id}'
   */
  editorPathPattern?: string
  /**
   * Button label
   * @default 'Visual Editor'
   */
  label?: string
  /**
   * Whether to show as icon only
   * @default false
   */
  iconOnly?: boolean
}

/**
 * Pencil/Edit icon component
 */
function PuckIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z" />
    </svg>
  )
}

/**
 * Edit with Puck button for use in Payload admin document edit views
 *
 * Links to the Puck editor admin view. The editor is integrated directly
 * into Payload's admin UI.
 *
 * @example
 * ```tsx
 * // In your Payload collection config:
 * {
 *   name: 'puckEdit',
 *   type: 'ui',
 *   admin: {
 *     position: 'sidebar',
 *     components: {
 *       Field: '@delmaredigital/payload-puck/admin/client#EditWithPuckButton',
 *     },
 *     custom: {
 *       label: 'Visual Editor',
 *     },
 *   },
 * }
 * ```
 */
export const EditWithPuckButton = (props: UIFieldClientProps) => {
  // Get document and config context from Payload
  const { id, collectionSlug } = useDocumentInfo()
  // Outside Payload's config provider there is no config: use the defaults
  const config = (useConfig() as { config?: { routes?: { admin?: string } } } | undefined)?.config

  // Extract custom props passed via field config
  const customProps = (props as any)?.field?.custom as EditWithPuckButtonProps | undefined
  const label = customProps?.label || 'Visual Editor'
  const iconOnly = customProps?.iconOnly || false
  const collection = customProps?.collectionSlug || collectionSlug || 'pages'

  // Deletes a copied block left in this browser by someone else, or kept
  // after signing out (see the block clipboard docs)
  const authUserId = (useAuth() as { user?: { id?: string | number } | null } | undefined)?.user?.id
  useClipboardGuard(authUserId, { enabled: clipboardEnabled(config), clearWhenSignedOut: true })

  // Get admin route from config
  const adminRoute = config?.routes?.admin || '/admin'

  // Build editor URL - defaults to admin view
  let editorPath: string
  if (customProps?.editorPathPattern) {
    // Custom pattern provided (for backwards compatibility)
    editorPath = customProps.editorPathPattern
      .replace('{id}', String(id))
      .replace('{collection}', collection)
  } else {
    // Default: use admin view
    editorPath = `${adminRoute}/puck-editor/${collection}/${id}`
  }

  if (!id) {
    return null
  }

  return (
    <div style={{ marginBottom: '1rem' }}>
      <a
        href={editorPath}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: iconOnly ? '8px' : '10px 16px',
          backgroundColor: 'var(--theme-success-500, var(--color-bg-brand, #22c55e))',
          color: 'white',
          borderRadius: '6px',
          textDecoration: 'none',
          fontSize: '14px',
          fontWeight: 500,
          transition: 'background-color 0.15s, opacity 0.15s',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = '0.9'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = '1'
        }}
        title={iconOnly ? label : undefined}
      >
        <PuckIcon size={iconOnly ? 20 : 18} />
        {!iconOnly && label}
      </a>
    </div>
  )
}

/**
 * Standalone version of the button that doesn't rely on Payload context
 *
 * @example
 * ```tsx
 * <EditWithPuckLink
 *   id="123"
 *   collectionSlug="pages"
 *   adminRoute="/admin"
 * />
 * ```
 */
export function EditWithPuckLink({
  id,
  collectionSlug = 'pages',
  editorPathPattern,
  label = 'Visual Editor',
  iconOnly = false,
}: EditWithPuckButtonProps & { id: string; adminRoute?: string }) {
  // Build path - prefer admin view by default
  const path = editorPathPattern
    ? editorPathPattern.replace('{id}', id).replace('{collection}', collectionSlug)
    : `/admin/puck-editor/${collectionSlug}/${id}`

  return (
    <a
      href={path}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        padding: iconOnly ? '8px' : '10px 16px',
        backgroundColor: 'var(--theme-success-500, var(--color-bg-brand, #22c55e))',
        color: 'white',
        borderRadius: '6px',
        textDecoration: 'none',
        fontSize: '14px',
        fontWeight: 500,
        transition: 'opacity 0.15s',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.opacity = '0.9'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.opacity = '1'
      }}
      title={iconOnly ? label : undefined}
    >
      <PuckIcon size={iconOnly ? 20 : 18} />
      {!iconOnly && label}
    </a>
  )
}

export default EditWithPuckButton
