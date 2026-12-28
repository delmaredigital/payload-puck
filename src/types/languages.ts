/**
 * What there is of a page in one language:
 *
 * - `published`: visitors can open it, and nothing is waiting to be published.
 * - `changed`: visitors can open it, and there are changes they don't see yet.
 * - `draft`: there is content, but it is not public.
 * - `empty`: no content yet.
 */
export type LanguageState = 'published' | 'changed' | 'draft' | 'empty'

/** How a page stands in its languages. Every write of the plugin's endpoints answers with it. */
export interface LanguageReport {
  /** By language code */
  states: Record<string, LanguageState>
  /**
   * The language whose content Payload shows for the one asked for, if the newest draft
   * has none of its own in it
   */
  contentFrom?: string
  /** Whether there is a published page, in any language, that can be taken offline */
  isPublic: boolean
}

/** One language in the menu of the editor's header. */
export interface PageLanguage {
  /** The locale's code in Payload */
  code: string
  /** Its name, for people */
  label: string
  state: LanguageState
}
