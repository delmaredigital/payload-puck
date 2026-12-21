import { createContext } from 'react'
import type { Config, Data } from '@puckeditor/core'
import type { PuckIntegration } from '../config/merge.js'

// Internal editor hooks. Only an installed integration brings in its runtime.
export const configureEditor = Symbol('configureEditor')
export const previewLoaders = Symbol('previewLoaders')
export const EditorLocale = createContext<string | undefined>(undefined)

export type EditorSetup = { [configureEditor]?: (config: Config) => Config }
export interface PreviewLoader {
  load(data: Data, config: Config, locale: string | undefined, signal: AbortSignal): Data | Promise<Data>
  renderConfig?: (config: Config) => Config
  loading?: string
  failure?: string
}
export type PreviewConfig = Config & { [previewLoaders]?: readonly PreviewLoader[] }

/** Adds a loader after those already on the config, so each one gets the data the last one prepared. */
export function addPreviewLoader(config: PreviewConfig, loader: PreviewLoader): PreviewConfig {
  return { ...config, [previewLoaders]: [...(config[previewLoaders] ?? []), loader] }
}

/**
 * Runs the editor-only setup of the installed integrations, in order. `config`
 * is the result of `applyIntegrations`. An integration whose blocks were all
 * skipped (the host or an earlier integration has them) gets no Preview data.
 */
export function setupIntegrations(config: Config, integrations: readonly PuckIntegration[]): PreviewConfig {
  let result: PreviewConfig = config
  // The same integration may come from both the provider and the editor's props.
  for (const integration of new Set(integrations)) {
    const setup = (integration as EditorSetup)[configureEditor]
    if (setup) result = setup(result)

    const { preview } = integration
    const blocks = Object.entries(integration.components ?? {})
    if (preview && (!blocks.length || blocks.some(([key, block]) => config.components[key] === block))) {
      result = addPreviewLoader(result, {
        load: (data, composed, locale, signal) => preview.load(data, { config: composed, locale, signal }),
        loading: preview.loading,
        failure: preview.failure,
      })
    }
  }
  return result
}
