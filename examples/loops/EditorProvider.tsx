'use client'

import { PuckConfigProvider } from '@delmaredigital/payload-puck/client'
import { editorConfig } from '@delmaredigital/payload-puck/config/editor'
import { loopsPuckEditor, withLoopPreview } from '@delmaredigital/payload-puck/loops/editor'
import type { ReactNode } from 'react'
import { loopSources } from './sources'

// Once, at module scope. Pass `labels` to translate the editor's words.
// The canvas fills a Loop's Template with its first record.
const config = withLoopPreview(editorConfig)
const integrations = [loopsPuckEditor({ sources: loopSources })]

export function EditorProvider({ children }: { children: ReactNode }) {
  return (
    <PuckConfigProvider config={config} integrations={integrations}>
      {children}
    </PuckConfigProvider>
  )
}
