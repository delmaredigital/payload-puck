'use client'

import type { UIFieldClientProps } from 'payload'
import { useAuth, useDocumentInfo, useConfig } from '@payloadcms/ui'
import { clipboardEnabled, useClipboardGuard } from '../clipboard/signOut.js'
import { editorHref, editorLinkSettings, editorLinkStyle } from './editorLink.js'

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
   * Use {id} as placeholder for the document ID, {collection} or {collectionSlug} for collection slug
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
  const settings = editorLinkSettings<EditWithPuckButtonProps>(props?.field)
  const { label = 'Visual Editor', iconOnly = false } = settings
  const collection = settings.collectionSlug || collectionSlug || 'pages'

  // Deletes a copied block left in this browser by someone else, or kept
  // after signing out (see the block clipboard docs)
  const authUserId = (useAuth() as { user?: { id?: string | number } | null } | undefined)?.user?.id
  useClipboardGuard(authUserId, { enabled: clipboardEnabled(config), clearWhenSignedOut: true })

  if (!id) {
    return null
  }

  return (
    <div style={{ marginBottom: '1rem' }}>
      <EditorLink
        href={editorHref({ id, collection, adminRoute: config?.routes?.admin, pattern: settings.editorPathPattern })}
        label={label}
        iconOnly={iconOnly}
      />
    </div>
  )
}

function EditorLink({ href, label, iconOnly }: { href: string; label: string; iconOnly: boolean }) {
  return (
    <a
      href={href}
      style={{ ...editorLinkStyle, ...(iconOnly ? { padding: '8px' } : {}) }}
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
  adminRoute,
}: EditWithPuckButtonProps & { id: string; adminRoute?: string }) {
  return (
    <EditorLink
      href={editorHref({ id, collection: collectionSlug, adminRoute, pattern: editorPathPattern })}
      label={label}
      iconOnly={iconOnly}
    />
  )
}

export default EditWithPuckButton
