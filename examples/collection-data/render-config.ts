import { baseConfig, extendConfig } from '@delmaredigital/payload-puck/config'
import { loopsPuck } from '@delmaredigital/payload-puck/loops'

export const renderConfig = extendConfig({ base: baseConfig, integrations: [loopsPuck()] })
