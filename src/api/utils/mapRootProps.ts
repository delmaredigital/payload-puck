import type { FlattenedField } from 'payload'
import type { Data } from '@puckeditor/core'
import type { RootPropsMapping } from '../types.js'

/**
 * Default mappings from Puck root.props to Payload fields
 *
 * These mappings sync common page properties from Puck's visual editor
 * to the corresponding Payload collection fields.
 *
 * SEO fields use the official @payloadcms/plugin-seo convention: meta.title, meta.description
 */
export const DEFAULT_ROOT_PROPS_MAPPINGS: RootPropsMapping[] = [
  // Core page fields
  { from: 'title', to: 'title' },
  { from: 'slug', to: 'slug' },
  { from: 'pageLayout', to: 'pageLayout' },
  { from: 'pageType', to: 'pageType' },
  { from: 'isHomepage', to: 'isHomepage' },

  // Page-tree integration fields
  { from: 'folder', to: 'folder' },
  { from: 'pageSegment', to: 'pageSegment' },

  // SEO/Meta fields (uses official @payloadcms/plugin-seo convention)
  { from: 'metaTitle', to: 'meta.title' },
  { from: 'metaDescription', to: 'meta.description' },
  { from: 'noindex', to: 'meta.noindex' },
  { from: 'nofollow', to: 'meta.nofollow' },
  { from: 'excludeFromSitemap', to: 'meta.excludeFromSitemap' },

  // Conversion tracking fields
  { from: 'isConversionPage', to: 'conversionTracking.isConversionPage' },
  { from: 'conversionType', to: 'conversionTracking.conversionType' },
  { from: 'conversionValue', to: 'conversionTracking.conversionValue' },
]

const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  // Also true for `{}` of another JavaScript context, which has an `Object.prototype` of its own
  return prototype === null || Object.getPrototypeOf(prototype) === null
}

/**
 * A copy that nobody else has. What a mapping's `transform` returns can be an object that the
 * site shares, such as an entry of a lookup table, and saving a page writes into its data.
 */
function copyPlain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyPlain)
  if (!isPlain(value)) return value
  const copy: Record<string, unknown> = {}
  for (const key of Object.keys(value)) if (key !== '__proto__') copy[key] = copyPlain(value[key])
  return copy
}

/**
 * Set a nested value in an object using dot notation path
 *
 * @example
 * ```typescript
 * const obj = {}
 * setNestedValue(obj, 'meta.title', 'My Title')
 * // Result: { meta: { title: 'My Title' } }
 * ```
 */
export function setNestedValue(
  obj: Record<string, unknown>,
  path: string,
  value: unknown
): void {
  const keys = path.split('.')
  if (keys.includes('__proto__')) return
  let current = obj

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i]
    const child = Object.hasOwn(current, key) ? current[key] : undefined
    const next = (Array.isArray(child) || isPlain(child) ? child : {}) as Record<string, unknown>
    current[key] = next
    current = next
  }

  const finalKey = keys[keys.length - 1]
  current[finalKey] = value
}

/**
 * Get a nested value from an object using dot notation path
 *
 * @example
 * ```typescript
 * const obj = { meta: { title: 'My Title' } }
 * getNestedValue(obj, 'meta.title') // 'My Title'
 * ```
 */
export function getNestedValue(
  obj: Record<string, unknown>,
  path: string
): unknown {
  const keys = path.split('.')
  let current: unknown = obj

  for (const key of keys) {
    if (current === null || current === undefined) {
      return undefined
    }
    if (typeof current !== 'object') {
      return undefined
    }
    current = (current as Record<string, unknown>)[key]
  }

  return current
}

/**
 * Merge mappings, with custom mappings taking precedence over defaults
 *
 * @param customMappings - Custom mappings to merge with defaults
 * @returns Merged array of mappings with duplicates resolved (custom wins)
 */
export function mergeMappings(
  customMappings?: RootPropsMapping[]
): RootPropsMapping[] {
  if (!customMappings || customMappings.length === 0) {
    return DEFAULT_ROOT_PROPS_MAPPINGS
  }

  // Create a map to track unique mappings by 'from' field
  const mappingMap = new Map<string, RootPropsMapping>()

  // Add defaults first
  for (const mapping of DEFAULT_ROOT_PROPS_MAPPINGS) {
    mappingMap.set(mapping.from, mapping)
  }

  // Custom mappings override defaults
  for (const mapping of customMappings) {
    mappingMap.set(mapping.from, mapping)
  }

  return Array.from(mappingMap.values())
}

/**
 * Map Puck root.props to Payload field update data
 *
 * Takes the root.props from Puck data and maps them to the appropriate
 * Payload fields based on the provided mappings.
 *
 * @param rootProps - The root.props object from Puck data
 * @param customMappings - Optional custom mappings to merge with defaults
 * @returns Object ready to be spread into Payload update data
 *
 * @example
 * ```typescript
 * const rootProps = {
 *   title: 'My Page',
 *   metaTitle: 'My Page | Site Name',
 *   metaDescription: 'Description here',
 * }
 *
 * const updateData = mapRootPropsToPayloadFields(rootProps)
 * // Result: {
 * //   title: 'My Page',
 * //   meta: {
 * //     title: 'My Page | Site Name',
 * //     description: 'Description here',
 * //   },
 * // }
 * ```
 */
export function mapRootPropsToPayloadFields(
  rootProps: Record<string, unknown>,
  customMappings?: RootPropsMapping[]
): Record<string, unknown> {
  const mappings = mergeMappings(customMappings)
  const result: Record<string, unknown> = {}

  for (const mapping of mappings) {
    const value = rootProps[mapping.from]

    // Skip undefined values to avoid overwriting existing data
    if (value === undefined) {
      continue
    }

    // Apply transformation if provided
    const transformedValue = mapping.transform ? mapping.transform(value) : value

    // Set the value at the target path
    setNestedValue(result, mapping.to, copyPlain(transformedValue))
  }

  return result
}

/**
 * Deep merge objects, with source values overwriting target values
 *
 * The source can be the body of a request that nobody has checked yet, so it must not reach
 * an object that someone else has too. `__proto__` would lead to `Object.prototype`, which
 * every object in the server shares, and a nested object of the target can belong to the
 * site. So only the target itself is changed, and what is nested in it is copied first
 * (GHSA-cw28-3crc-2hwh).
 *
 * @param target - The target object to merge into
 * @param source - The source object to merge from
 * @returns The merged object (target is modified in place)
 */
export function deepMerge(
  target: Record<string, unknown>,
  source: Record<string, unknown>
): Record<string, unknown> {
  for (const key of Object.keys(source)) {
    if (key === '__proto__') continue
    const sourceValue = source[key]
    const targetValue = Object.hasOwn(target, key) ? target[key] : undefined

    if (
      sourceValue !== null &&
      typeof sourceValue === 'object' &&
      !Array.isArray(sourceValue) &&
      isPlain(targetValue)
    ) {
      // Recursively merge nested objects
      target[key] = deepMerge({ ...targetValue }, sourceValue as Record<string, unknown>)
    } else {
      // Direct assignment for non-object values or arrays
      target[key] = sourceValue
    }
  }

  return target
}

/**
 * Map Payload document fields to Puck root.props format
 *
 * This is the reverse of mapRootPropsToPayloadFields. It takes a Payload
 * document and extracts the fields that should be synced to root.props
 * when loading the editor.
 *
 * @param doc - The Payload document
 * @param customMappings - Optional custom mappings to merge with defaults
 * @returns Object with root.props field names and values
 *
 * @example
 * ```typescript
 * const page = { title: 'My Page', isHomepage: true, meta: { title: 'SEO Title' } }
 * const rootProps = mapPayloadFieldsToRootProps(page)
 * // Result: { title: 'My Page', isHomepage: true, metaTitle: 'SEO Title' }
 * ```
 */
export function mapPayloadFieldsToRootProps(
  doc: Record<string, unknown>,
  customMappings?: RootPropsMapping[]
): Record<string, unknown> {
  const mappings = mergeMappings(customMappings)
  const result: Record<string, unknown> = {}

  for (const mapping of mappings) {
    // Get value from Payload field (supports dot notation for nested fields)
    const value = getNestedValue(doc, mapping.to)

    // Skip undefined values
    if (value === undefined) {
      continue
    }

    // Set the value using the root.props field name
    result[mapping.from] = value
  }

  return result
}

/**
 * What the editor shows for a page: its stored blocks, with the document's own fields over
 * the copies in `root.props`. Those can be older, or in another language when Payload filled
 * in the blocks of a fallback. Opening a page and restoring a version both use this.
 *
 * Populated, the page-tree's folder is a document, and the editor works with its id. A site
 * can have a field of its own by that name, so pass the collection's `fields` to tell. Without
 * them an object is left out, and the copy stored with the blocks stays.
 */
export function editorData(page: Record<string, unknown>, customMappings?: RootPropsMapping[], collectionFields?: FlattenedField[]): Data {
  const stored = (page.puckData || { content: [], root: { props: {} } }) as Data
  const fields = mapPayloadFieldsToRootProps(page, customMappings)
  const folder = page.folder
  if (typeof folder === 'object' && folder !== null) {
    const field = collectionFields?.find(({ name }) => name === 'folder')
    if (!collectionFields) delete fields.folder
    else if (field?.type === 'relationship' && !field.hasMany && !Array.isArray(field.relationTo)) fields.folder = (folder as { id?: unknown }).id ?? null
  }
  return { ...stored, root: { ...stored.root, props: { ...stored.root?.props, ...fields } } }
}
