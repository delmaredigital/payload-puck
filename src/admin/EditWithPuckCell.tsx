'use client'

import type { DefaultCellComponentProps } from 'payload'
import { useAuth, useConfig } from '@payloadcms/ui'
import { clipboardEnabled, useClipboardGuard } from '../clipboard/signOut.js'
import { editorHref, editorLinkSettings, editorLinkStyle } from './editorLink.js'

/**
 * Props for configuring the EditWithPuckCell component
 */
export interface EditWithPuckCellConfig {
  /**
   * Collection slug for building the editor URL
   * @default 'pages'
   */
  collectionSlug?: string
  /**
   * Custom editor path pattern
   * Use {id} as placeholder for the document ID, {collection} or {collectionSlug} for collection slug
   * @default Uses admin view: '/admin/puck-editor/{collection}/{id}'
   */
  editorPathPattern?: string
  /**
   * Button label
   * @default 'Visual Editor'
   */
  label?: string
}

/**
 * Pencil/Edit icon component
 */
function PuckIcon({ size = 16 }: { size?: number }) {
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
 * Custom cell component that renders an "Edit with Puck" button in list views
 *
 * Add this to a UI field in your collection to show the visual editor button
 * in the list view table.
 *
 * @example
 * ```ts
 * // In your collection config:
 * {
 *   name: 'puckEdit',
 *   type: 'ui',
 *   admin: {
 *     components: {
 *       Cell: '@delmaredigital/payload-puck/admin/client#EditWithPuckCell',
 *     },
 *     custom: {
 *       collectionSlug: 'pages',
 *     },
 *   },
 * }
 * ```
 */
export const EditWithPuckCell: React.FC<DefaultCellComponentProps> = ({
  rowData,
  field,
  collectionSlug: contextCollectionSlug,
}) => {
  // Get document ID from row data
  const id = rowData?.id as string | number | undefined

  // Get custom config from field
  const settings = editorLinkSettings<EditWithPuckCellConfig>(field)
  const collection = settings.collectionSlug || contextCollectionSlug || 'pages'

  // Deletes a copied block left in this browser by someone else, or kept
  // after signing out (see the block clipboard docs); checked once per list
  const authUserId = (useAuth() as { user?: { id?: string | number } | null } | undefined)?.user?.id
  // Outside Payload's config provider (a host's own list, Storybook) there is
  // no config: the setting is unknown, so the guard stays on as by default
  const config = (useConfig() as { config?: { routes?: { admin?: string } } } | undefined)?.config
  useClipboardGuard(authUserId, { enabled: clipboardEnabled(config), clearWhenSignedOut: true })

  if (id === undefined || id === null || id === '') {
    return null
  }

  return (
    <a
      href={editorHref({ id, collection, adminRoute: config?.routes?.admin, pattern: settings.editorPathPattern })}
      onClick={(e) => e.stopPropagation()}
      style={{ ...editorLinkStyle, gap: '4px', padding: '6px 10px', borderRadius: '4px', fontSize: '12px' }}
      onMouseEnter={(e) => {
        e.currentTarget.style.opacity = '0.9'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.opacity = '1'
      }}
    >
      <PuckIcon size={14} />
      <span>{settings.label || 'Visual Editor'}</span>
    </a>
  )
}

export default EditWithPuckCell
