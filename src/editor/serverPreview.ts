import type { Config, Data } from '@puckeditor/core'
import { hasBlock } from '../integrations/blocks.js'
import type { ServerPreview } from '../integrations/registry.js'
import type { PreviewLoader } from './integration.js'

/** What the editor's Preview needs to have the page prepared on the server. */
export interface PreviewServer extends ServerPreview {
  page?: { collection: string; id: string | number }
}

export interface PreviewStep {
  run(data: Data, config: Config, locale: string | undefined, signal: AbortSignal): Data | Promise<Data>
  loading?: string
  /** Shown when `run` fails. */
  failure(error: unknown): string | undefined
}

/** One of the server's integrations failed. */
class ServerPreviewError extends Error {
  override readonly name = 'ServerPreviewError'
  constructor(message: string, readonly integration?: string) { super(message) }
}

/**
 * What prepares a page for Preview, in order: first the server with all of its
 * integrations at once, then those that only have a loader in the browser. An
 * integration that the server has never loads in the browser too.
 */
export function previewSteps(data: Data, loaders: readonly PreviewLoader[] = [], server?: PreviewServer): PreviewStep[] {
  const onServer = new Set(server?.integrations.map(({ name }) => name))
  const inBrowser = loaders.filter(({ name }) => !name || !onServer.has(name))
  const steps: PreviewStep[] = inBrowser.map((loader) => ({ run: loader.load, loading: loader.loading, failure: () => loader.failure }))

  const needed = server?.integrations.filter(({ blocks }) => !blocks || hasBlock(data, blocks))
  if (!server || !needed?.length) return steps
  const own = (name?: string) => loaders.find((loader) => loader.name !== undefined && loader.name === name)
  return [{
    async run(data, _config, locale, signal) {
      const response = await fetch(server.url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data, locale, page: server.page }),
        signal,
      })
      const body = await response.json().catch(() => undefined) as { data?: Data; integration?: string; error?: string } | undefined
      if (!response.ok || !body?.data) throw new ServerPreviewError(body?.error ?? `The server answered ${response.status}`, body?.integration)
      return body.data
    },
    loading: needed.map(({ name }) => own(name)?.loading).find(Boolean),
    failure: (error) => own(error instanceof ServerPreviewError ? error.integration : undefined)?.failure,
  }, ...steps]
}
