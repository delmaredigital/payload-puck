import type { Field } from '@puckeditor/core'
import { createResponsiveVisibilityField } from './ResponsiveVisibilityField.js'

/** The XS to XL `visibility` field that the layout blocks and Image had before every block got the Visibility control. */
export const olderVisibilityField = createResponsiveVisibilityField({ label: 'Visible at these widths' })

type FieldsWithVisibility = Record<string, Field<any>>

/** The same fields always give the same result, so Puck keeps the sidebar mounted. */
const withoutVisibility = new WeakMap<object, FieldsWithVisibility>()

/**
 * `resolveFields` for a block with the older `visibility` field, which now only shows
 * on a block that has a value in it. Such a value keeps working.
 *
 * A site can copy the block and give it a `visibility` field of its own, which is left
 * alone. The two are told apart by `render`: adding AI settings copies the field object.
 */
export function hideUnusedVisibility({ props }: { props?: Record<string, any> }, { fields }: { fields: any }): any {
  if (props?.visibility || fields?.visibility?.render !== olderVisibilityField.render) return fields
  let hidden = withoutVisibility.get(fields)
  if (!hidden) withoutVisibility.set(fields, (hidden = { ...fields, visibility: { ...fields.visibility, visible: false } }))
  return hidden
}
