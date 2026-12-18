import { createContext } from 'react'
import type { Config, Data } from '@puckeditor/core'

// Internal editor hooks. Only an installed integration brings in its runtime.
export const configureEditor = Symbol('configureEditor')
export const preparePreview = Symbol('preparePreview')
export const EditorLocale = createContext<string | undefined>(undefined)

export type EditorSetup = { [configureEditor]?: (config: Config) => Config }
export type PreviewConfig = Config & {
  [preparePreview]?: {
    load(data: Data, config: Config, locale: string | undefined, signal: AbortSignal): Promise<Data>
    renderConfig?: (config: Config) => Config
    loading: string
    failure: string
  }
}
