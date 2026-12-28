/**
 * What there is of a page in one language:
 *
 * - `published`: visitors can open it, and nothing is waiting to be published.
 * - `changed`: visitors can open it, and there are changes they don't see yet.
 * - `draft`: there is content, but it is not public.
 * - `empty`: no content yet.
 */
export type LanguageState = 'published' | 'changed' | 'draft' | 'empty'

/** One language in the menu of the editor's header. */
export interface PageLanguage {
  /** The locale's code in Payload */
  code: string
  /** Its name, for people */
  label: string
  state: LanguageState
}
