import type { Config as PuckConfig } from '@puckeditor/core'
import type { Config, Payload } from 'payload'
import { warnOnce } from '../config/merge.js'
import type { PuckServerIntegration } from './types.js'

/**
 * Where integrations are listed, in Payload's `config.custom`. Packages may add
 * to this list without depending on payload-puck, so the name must not change.
 */
const KEY = 'puckServerIntegrations'

export const RESOLVE_PATH = '/puck-integrations/resolve'

/** The page's render config, loaded when it is needed: the Payload CLI must not load React components. */
export type LoadRenderConfig = () => PuckConfig | Promise<PuckConfig>

/** For a Payload plugin that brings blocks: adds the part that fills them in. */
export function addServerIntegration(config: Config, ...integrations: PuckServerIntegration[]): Config {
  const listed = (config.custom?.[KEY] ?? []) as PuckServerIntegration[]
  return { ...config, custom: { ...config.custom, [KEY]: [...listed, ...integrations] } }
}

/** In the order they run. */
export function serverIntegrations(payload: Payload): PuckServerIntegration[] {
  const listed = (payload.config.custom as Record<string, unknown> | undefined)?.[KEY]
  const byName = new Map<string, PuckServerIntegration>()
  for (const integration of Array.isArray(listed) ? listed as PuckServerIntegration[] : []) {
    if (!byName.has(integration.name)) byName.set(integration.name, integration)
    else if (byName.get(integration.name) !== integration) {
      warnOnce(`[payload-puck] server integration "${integration.name}" is listed twice; the first one is used`)
    }
  }
  const all = [...byName.values()]
  return [...all.filter(({ phase }) => phase === 'expand'), ...all.filter(({ phase }) => phase !== 'expand')]
}

export function storedRenderConfig(payload: Payload): LoadRenderConfig | undefined {
  return (payload.config.custom as { puck?: { renderConfig?: LoadRenderConfig } } | undefined)?.puck?.renderConfig
}

/** What the editor needs to know so that its Preview can ask the server. */
export interface ServerPreview {
  url: string
  integrations: { name: string; blocks?: readonly string[] }[]
}

/**
 * For `PuckEditor`'s `serverPreview`, if you render the editor yourself. The
 * admin's editor has it already. Undefined if the server can't prepare a page:
 * without `renderConfig` or integrations.
 */
export function getServerPreview(payload: Payload): ServerPreview | undefined {
  const { config } = payload
  if (!storedRenderConfig(payload) || !config.endpoints?.some(({ path }) => path === RESOLVE_PATH)) return
  const integrations = serverIntegrations(payload).map(({ name, blocks }) => ({ name, ...(blocks && { blocks }) }))
  if (integrations.length) return { url: (config.routes?.api ?? '/api') + RESOLVE_PATH, integrations }
}
