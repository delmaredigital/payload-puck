/**
 * `@delmaredigital/payload-puck/loops`: blocks that show records from Payload
 * collections. Server-safe.
 *
 * - `defineLoopSources`: which collections and fields Loops may read. Share one
 *   definition between the Payload config and the editor.
 * - `loopsPlugin`: add to the Payload config. Enforces the definition and adds
 *   the editor's endpoint.
 * - `loopsPuck`: add to `extendConfig({ integrations })` for rendering.
 * - `resolveLoops`: run on the page data in the page route, before rendering.
 *
 * The editor side is `@delmaredigital/payload-puck/loops/editor`.
 */

export { defineLoopSources, DEFAULT_LIMIT, DEFAULT_MAX_RECORDS, HARD_MAX_RECORDS } from './sources.js'
export type { LoopBuiltInPreset, LoopFieldDefinition, LoopMoreMode, LoopOrderDefinition, LoopPreset, LoopPresetDefinition, LoopSourceDefinition, LoopSources } from './sources.js'
export { loopsPlugin } from './plugin.js'
export type { LoopsPluginOptions } from './plugin.js'
export { MAX_LOOP_BLOCKS, MAX_LOOP_DEPTH, resolveLoops } from './resolve.js'
export type { ResolveLoopsOptions } from './resolve.js'
export { loopsPuck } from './Loop.server.js'
export type { LoopProps, LoopImageProps } from './Loop.server.js'
export type { LoopFormatOptions } from './query.js'
export type { LoopRow } from './expand.js'
