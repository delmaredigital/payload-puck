'use client'

import { PuckConfigProvider } from '@delmaredigital/payload-puck/client'
import { editorConfig } from '@delmaredigital/payload-puck/config/editor'
import { collectionDataPuckEditor } from '@delmaredigital/payload-puck/collection-data/editor'
import type { ReactNode } from 'react'

// Once, at module scope. Pass `labels` to translate the editor's words.
const integrations = [collectionDataPuckEditor()]

export function EditorProvider({ children }: { children: ReactNode }) {
  return (
    <PuckConfigProvider config={editorConfig} integrations={integrations}>
      {children}
    </PuckConfigProvider>
  )
}
