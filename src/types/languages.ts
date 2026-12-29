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
  /** The blocks that the language asked for lacks */
  newBlocks?: NewBlocks[]
}

/** How many blocks a language lacks, and the code of the language that has them. */
export interface MissingBlocks {
  count: number
  from: string
}

/** Blocks that the page has in another language, and the place in this one where they go. */
export interface NewBlocks {
  /** As they are in the other language, with the same ids */
  blocks: ComponentData[]
  /** Id of the block they go in. Without one they go in the page itself */
  parent?: string
  /** The slot of `parent`, as Puck writes it in a zone: `content`, `tabs[0].body` */
  slot?: string
  /** Ids of all blocks in that place in the other language, in order */
  order: string[]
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
