/** Record field keys in rich text. No React and no editor code: the route uses these too. */

/** A record field key, such as `show.title`. Never holds `:`. */
export const COLLECTION_FIELD_KEY = /^[A-Za-z_][\w-]*\.[\w.-]+$/

/** The key under which a row holds a field's whole rich text as sanitized HTML. */
export const htmlKey = (field: string) => 'html:' + field
