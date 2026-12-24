import type { Field } from '@puckeditor/core'

type FieldsWithVisibility = Record<string, Field<any>>

/** The same fields always give the same result, so Puck keeps the sidebar mounted. */
const withoutVisibility = new WeakMap<object, FieldsWithVisibility>()

/**
 * `resolveFields` for a block with the older XS to XL `visibility` field. Every
 * block has the Visibility control (`_visibility`) now, so the older field only
 * shows on a block that has a value in it. Such a value keeps working.
 */
export function hideUnusedVisibility({ props }: { props?: Record<string, any> }, { fields }: { fields: any }): any {
  if (props?.visibility || !fields?.visibility) return fields
  let hidden = withoutVisibility.get(fields)
  if (!hidden) withoutVisibility.set(fields, (hidden = { ...fields, visibility: { ...fields.visibility, visible: false } }))
  return hidden
}
