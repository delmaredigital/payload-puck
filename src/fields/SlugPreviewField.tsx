'use client'

/**
 * SlugPreviewField - Custom Puck field for displaying the computed slug
 *
 * Shows the address of the page, which the editor cannot change here.
 * When page-tree is enabled, slug = folderPath + '/' + pageSegment
 */

import type { CustomField } from '@puckeditor/core'

// =============================================================================
// Types
// =============================================================================

interface SlugPreviewFieldProps {
  value: string
  label?: string
  /** A line of help below the address */
  hint?: string
}

// =============================================================================
// SlugPreviewField Component
// =============================================================================

export function SlugPreviewField({
  value,
  label = 'Full Address',
  hint,
}: SlugPreviewFieldProps) {
  const displayValue = value ? (value.startsWith('/') ? value : `/${value}`) : '/'

  return (
    <div className="puck-field">
      <div
        style={{
          fontSize: '14px',
          fontWeight: 500,
          color: 'var(--puck-color-grey-04)',
          marginBottom: '8px',
        }}
      >
        {label}
      </div>

      <div style={{ fontSize: '14px', color: 'var(--puck-color-grey-04)', wordBreak: 'break-all' }}>
        {displayValue}
      </div>

      {hint && (
        <p
          style={{
            marginTop: '6px',
            fontSize: '12px',
            color: 'var(--puck-color-grey-06)',
          }}
        >
          {hint}
        </p>
      )}
    </div>
  )
}

// =============================================================================
// Field Configuration Factory
// =============================================================================

/**
 * Creates a Puck field configuration for slug preview
 */
export function createSlugPreviewField(config?: {
  label?: string
  hint?: string
}): CustomField<string> {
  return {
    type: 'custom',
    label: config?.label ?? 'Full Address',
    render: ({ value }) => (
      <SlugPreviewField
        value={value || ''}
        label={config?.label}
        hint={config?.hint}
      />
    ),
  }
}
