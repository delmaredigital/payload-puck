import type { ComponentConfig, Config as PuckConfig, Data, Plugin as PuckPlugin } from '@puckeditor/core'
import type { MergeConfigOptions } from '../types/index.js'

const warnedMessages = new Set<string>()

/** Log each integration warning once in development, including across editor remounts. */
export function warnOnce(message: string): void {
  if (process.env.NODE_ENV === 'production' || warnedMessages.has(message)) return
  warnedMessages.add(message)
  console.warn(message)
}

/** @internal Test-only reset; not exported from package entry points. */
export function resetIntegrationWarningsForTests(): void {
  warnedMessages.clear()
}

export interface IntegrationPreviewContext {
  /** The editor's config, with every integration applied. */
  config: PuckConfig
  /** The content locale being edited, if the page is localized. */
  locale?: string
  /** Aborted when Preview closes or its data changes. Pass it to `fetch`. */
  signal: AbortSignal
}

/** Prepares page data for the editor's Preview, as the site's server does before it renders the page. */
export interface IntegrationPreview {
  /**
   * Returns the data to show. `data` is a copy of the page being edited, unsaved
   * changes included, after earlier integrations have prepared it. Return it as
   * it is when the page has none of your blocks. Runs in the browser, so the
   * server must check what it sends back. Leave it out if the integration has a
   * server part of the same name, which then prepares Preview.
   */
  load?(data: Data, context: IntegrationPreviewContext): Data | Promise<Data>
  /** Shown while the data loads. */
  loading?: string
  /** Shown instead of the page when `load`, or the server's part, fails. */
  failure?: string
}

/** A ready-made bundle of components, categories and optional editor plugins. */
export interface PuckIntegration {
  name: string
  components?: Record<string, ComponentConfig<any>>
  categories?: PuckConfig['categories']
  /** Editor only; ignored by render-side config helpers. */
  plugins?: readonly PuckPlugin[]
  /** Editor only; ignored by render-side config helpers. */
  preview?: IntegrationPreview
}

/** Fill missing host component keys, preserving host category fields and lists. */
export function applyIntegrations(
  config: PuckConfig,
  integrations?: readonly PuckIntegration[],
  exclude: readonly string[] = [],
): PuckConfig {
  return mergeIntegrations(config, integrations, exclude).config
}

/** Internal: also reports which integrations supplied at least one component. */
export function mergeIntegrations(
  config: PuckConfig,
  integrations?: readonly PuckIntegration[],
  exclude: readonly string[] = [],
): { config: PuckConfig; suppliers: ReadonlySet<PuckIntegration> } {
  const suppliers = new Set<PuckIntegration>()
  if (!integrations?.length) return { config, suppliers }

  const components = { ...config.components }
  const categories = { ...config.categories }
  const componentOwners = new Map<string, string>()

  for (const integration of integrations) {
    for (const [key, component] of Object.entries(integration.components || {})) {
      if (exclude.includes(key)) continue
      if (Object.hasOwn(components, key)) {
        if (components[key] !== component) {
          const owner = componentOwners.get(key)
          warnOnce(`[payload-puck] integration "${integration.name}": component "${key}" already defined by ${owner === undefined ? 'the host' : `integration "${owner}"`}; skipped`)
        }
        continue
      }
      components[key] = component
      suppliers.add(integration)
      componentOwners.set(key, integration.name)
    }

    for (const [key, category] of Object.entries(integration.categories || {})) {
      if (!category) continue
      const hostCategory = categories[key]
      const names = [...(hostCategory?.components || [])]
      for (const name of category.components || []) {
        if (!exclude.includes(String(name)) && !names.includes(name)) names.push(name)
      }
      if (!hostCategory && names.length === 0) continue
      categories[key] = { ...category, ...hostCategory, components: names }
    }
  }

  return { config: { ...config, components, categories }, suppliers }
}

/**
 * Merges Puck configurations together
 *
 * @example
 * ```typescript
 * import { extendConfig, fullConfig } from '@delmaredigital/payload-puck/config/editor'
 *
 * const puckConfig = extendConfig({
 *   base: fullConfig,
 *   components: {
 *     CustomHero: myHeroConfig,
 *   },
 *   categories: {
 *     custom: { title: 'Custom', components: ['CustomHero'] },
 *   },
 *   exclude: ['CallToAction'], // Remove if not needed
 * })
 * ```
 */
export function mergeConfigs(options: MergeConfigOptions): PuckConfig {
  const { base, components = {}, categories = {}, root, exclude = [], integrations } = options

  // Filter out excluded components from base
  const filteredBaseComponents = Object.fromEntries(
    Object.entries(base.components || {}).filter(([key]) => !exclude.includes(key))
  )

  // Merge categories
  const mergedCategories: PuckConfig['categories'] = {}

  // First, process base categories (filtering excluded components)
  for (const [key, category] of Object.entries(base.categories || {})) {
    if (category) {
      mergedCategories[key] = {
        ...category,
        components: category.components?.filter((c) => !exclude.includes(String(c))) || [],
      }
    }
  }

  // Then, merge in new categories
  for (const [key, category] of Object.entries(categories)) {
    if (category) {
      if (mergedCategories[key]) {
        // Merge with existing category
        mergedCategories[key] = {
          ...mergedCategories[key],
          ...category,
          components: [
            ...(mergedCategories[key]?.components || []),
            ...(category.components || []),
          ],
        }
      } else {
        // Add new category
        mergedCategories[key] = category
      }
    }
  }

  // Merge root config
  const mergedRoot = root
    ? {
        ...base.root,
        ...root,
        fields: {
          ...base.root?.fields,
          ...root.fields,
        },
        defaultProps: {
          ...base.root?.defaultProps,
          ...root.defaultProps,
        },
      }
    : base.root

  return applyIntegrations(
    {
      ...base,
      root: mergedRoot,
      categories: mergedCategories,
      components: {
        ...filteredBaseComponents,
        ...components,
      },
    },
    integrations,
    exclude,
  )
}
