import type { ComponentData } from '@puckeditor/core'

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
  /** By language code, for languages that lack blocks of the language they fall back to */
  missing?: Record<string, MissingBlocks>
  /** The blocks that the language asked for lacks, in the order to add them */
  newBlocks?: NewBlock[]
}

/** How many blocks a language lacks, and the code of the language that has them. */
export interface MissingBlocks {
  count: number
  from: string
}

/** A block that the page has in another language, and where it goes in this one. */
export interface NewBlock {
  /** As it is in the other language, with the same id */
  block: ComponentData
  /** Id of the block it goes in. Without one it goes in the page itself */
  parent?: string
  /** The slot of `parent`, as Puck writes it in a zone: `content`, `tabs[0].body` */
  slot?: string
  /** Ids of the blocks next to it in the other language, in order and with its own */
  siblings: string[]
}

/** One language in the menu of the editor's header. */
export interface PageLanguage {
  /** The locale's code in Payload */
  code: string
  /** Its name, for people */
  label: string
  state: LanguageState
  /** Blocks that are in the language it falls back to, and not in this one */
  missing?: MissingBlocks
}
