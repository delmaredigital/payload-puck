import type { Config } from 'payload'
import { loopsPlugin } from '@delmaredigital/payload-puck/loops'
import { Shows } from './Shows'
import { loopSources } from './sources'

// Merge into your buildConfig({...}) next to createPuckPlugin(). Shows uploads
// to a `media` collection, which you need as well.
export const loopsConfig = {
  collections: [Shows],
  plugins: [loopsPlugin({ sources: loopSources, locale: 'en-US' })],
} satisfies Pick<Config, 'collections' | 'plugins'>
