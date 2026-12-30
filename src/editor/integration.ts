import { createContext, useContext } from 'react'
import type { Config, Data } from '@puckeditor/core'
import { mergeIntegrations, type PuckIntegration } from '../config/merge.js'

// Internal editor hooks. Only an installed integration brings in its runtime.
export const configureEditor = Symbol('configureEditor')
export const previewLoaders = Symbol('previewLoaders')
export const EditorLocale = createContext<string | undefined>(undefined)

/** The page open in the editor. */
export interface EditorPage {
  /** Its collection, if the editor was told. The admin's editor always is. */
  collection?: string
  id: string
  /** The content locale being edited, if the page is localized. */
  locale?: string
}
export const EditorPageContext = createContext<EditorPage | undefined>(undefined)

/**
 * The page open in the editor, for blocks in the canvas and Preview, and for
 * editor plugins: for example a menu that marks the page being edited.
 * `undefined` outside the editor, such as on the published page.
 */
export function useEditorPage(): EditorPage | undefined {
  return useContext(EditorPageContext)
}

export type EditorSetup = { [configureEditor]?: (config: Config) => Config }
export interface PreviewLoader {
  /** The integration's name. The server's part of it, if there is one, goes first. */
  name?: string
  /** Missing if only the server prepares the page. The texts below are then for that. */
  load?(data: Data, config: Config, locale: string | undefined, signal: AbortSignal): Data | Promise<Data>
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
 * Applies the integrations to the host's config, then runs their editor-only
 * setup in order. An integration whose blocks were all skipped (the host or an
 * earlier integration has them) loads no Preview data in the browser. Its texts
 * stay, for the server's part of the same name.
 */
export function setupIntegrations(config: Config, integrations: readonly PuckIntegration[]): PreviewConfig {
  const { config: merged, suppliers } = mergeIntegrations(config, integrations)
  let result: PreviewConfig = merged
  // The same integration may come from both the provider and the editor's props.
  for (const integration of new Set(integrations)) {
    const setup = (integration as EditorSetup)[configureEditor]
    if (setup) result = setup(result)

    const { preview } = integration
    if (preview) {
      const loads = suppliers.has(integration) || !Object.keys(integration.components ?? {}).length
      result = addPreviewLoader(result, {
        name: integration.name,
        load: loads && preview.load ? (data, composed, locale, signal) => preview.load!(data, { config: composed, locale, signal }) : undefined,
        loading: preview.loading,
        failure: preview.failure,
      })
    }
  }
  return result
}
