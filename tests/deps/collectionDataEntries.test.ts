import { expect, it, vi } from 'vitest'

// A shared render config and the editor both run in the browser. Import the
// actual entries to catch transitive imports of Payload and the collection
// server modules listed below. Type-only imports remain usable.
const serverOnly = vi.hoisted(() => () => {
  throw new Error('The collection data browser entry reached a server module')
})
vi.mock('payload', serverOnly)
vi.mock('../../src/collection-data/plugin.js', serverOnly)
vi.mock('../../src/collection-data/query.js', serverOnly)
vi.mock('../../src/collection-data/resolve.js', serverOnly)

it('loads the render config and editor without the Payload runtime or server handlers', async () => {
  const { collectionDataPuck } = await import('../../src/collection-data/config.js')
  const { collectionDataPuckEditor } = await import('../../src/collection-data/editor.js')
  expect(collectionDataPuck().components?.CollectionList).toBeDefined()
  expect(collectionDataPuckEditor().components?.CollectionList).toBeDefined()
})
