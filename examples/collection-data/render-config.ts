import { baseConfig, extendConfig } from '@delmaredigital/payload-puck/config'
import { collectionDataPuck } from '@delmaredigital/payload-puck/collection-data/config'

export const renderConfig = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
