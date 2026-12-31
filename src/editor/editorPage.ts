'use client'

/**
 * `@delmaredigital/payload-puck/editor-page`: which page is open in the editor.
 *
 * A block on the published page imports this too, so it must stay free of the
 * editor: React and nothing else.
 */

import { createContext, useContext } from 'react'

/** The page open in the editor. */
export interface EditorPage {
  /** Its collection, if the editor was told. The admin's editor always is. */
  collection?: string
  /** Always a string, also where the database counts its IDs. */
  id: string
  /** The content locale being edited, if the page is localized. */
  locale?: string
}

/** @internal Set by the editor. Read it with `useEditorPage()`. */
export const EditorPageContext = createContext<EditorPage | undefined>(undefined)

/**
 * The page open in the editor, for blocks in the canvas and Preview, and for
 * editor plugins: for example a menu that marks the page being edited.
 * `undefined` outside the editor, such as on the published page.
 *
 * It is a hook, so call it in a client component that the block renders. A
 * block's own `render` can run on the server.
 */
export function useEditorPage(): EditorPage | undefined {
  return useContext(EditorPageContext)
}
