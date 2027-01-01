import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { deepMerge, mapRootPropsToPayloadFields, setNestedValue } from '../../src/api/utils/mapRootProps.js'
import { createCreateHandler, createUpdateHandler } from '../../src/endpoints/index.js'

/**
 * What a request sends is merged before Payload says whether the person may save. So nothing
 * in it may reach `Object.prototype`, which every object in the server shares.
 */
const probe = 'pollutedByTest'
const leaked = () => Object.hasOwn(Object.prototype, probe)
afterEach(() => { delete (Object.prototype as Record<string, unknown>)[probe]; vi.restoreAllMocks() })

describe('deepMerge', () => {
  it.each([
    `{"__proto__":{"${probe}":1}}`,
    `{"meta":{"__proto__":{"${probe}":1}}}`,
    `{"meta":{"deep":{"__proto__":{"${probe}":1}}}}`,
    `{"constructor":{"prototype":{"${probe}":1}}}`,
    `{"meta":{"constructor":{"prototype":{"${probe}":1}}}}`,
  ])('keeps %s away from other objects', (json) => {
    const target = { meta: { title: 'x', deep: {} } }
    const merged = deepMerge(target, JSON.parse(json))
    expect(leaked()).toBe(false)
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(merged.meta)).toBe(Object.prototype)
    expect(merged.meta).toMatchObject({ title: 'x' })
  })
  it('merges everything else as before, also fields with the names of built-in ones', () => {
    expect(deepMerge({ meta: { title: 'a', noindex: true }, list: [1] }, { meta: { title: 'b' }, list: [2], prototype: 'P1', constructor: { name: 'Ada' }, toString: 'x', nothing: null }))
      .toEqual({ meta: { title: 'b', noindex: true }, list: [2], prototype: 'P1', constructor: { name: 'Ada' }, toString: 'x', nothing: null })
  })
})

describe('setNestedValue', () => {
  it('stays inside the object', () => {
    for (const path of [`__proto__.${probe}`, `meta.__proto__.${probe}`, `constructor.prototype.${probe}`]) setNestedValue({}, path, 1)
    expect(leaked()).toBe(false)
    const target = {}
    setNestedValue(target, 'meta.title', 'a'); setNestedValue(target, 'meta.noindex', true)
    expect(target).toEqual({ meta: { title: 'a', noindex: true } })
  })
  it('doesn’t copy a large object for each mapping into it', () => {
    const meta = {}; const target = { meta }
    setNestedValue(target, 'meta.title', 'a')
    expect(target.meta).toBe(meta)
  })
  it('replaces a value that can’t hold others', () => {
    for (const meta of [null, 'text', 1]) { const target = { meta }; setNestedValue(target, 'meta.title', 'a'); expect(target).toEqual({ meta: { title: 'a' } }) }
  })
  it('maps root props as before', () => {
    expect(mapRootPropsToPayloadFields({ title: 'T', metaTitle: 'M', noindex: false })).toEqual({ title: 'T', meta: { title: 'M', noindex: false } })
  })
})

describe('the built-in endpoints, for someone who may not save', () => {
  const refuse = () => { throw Object.assign(new Error('Forbidden'), { status: 403 }) }
  const request = (json: string) => ({
    routeParams: { collection: 'pages', id: '1' }, user: null, query: {}, context: {}, headers: new Headers(), json: async () => JSON.parse(json),
    payload: { create: vi.fn(refuse), update: vi.fn(refuse), findByID: vi.fn(refuse), find: vi.fn(async () => ({ docs: [] })), logger: { error: vi.fn(), warn: vi.fn() }, db: { defaultIDType: 'number' }, config: {}, collections: { pages: { config: { slug: 'pages', fields: [], flattenedFields: [], versions: { drafts: true } } } } },
  }) as never
  beforeAll(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
  it.each([
    ['POST', createCreateHandler, `{"__proto__":{"${probe}":1}}`],
    ['PATCH', createUpdateHandler, `{"__proto__":{"${probe}":1}}`],
    ['PATCH', createUpdateHandler, `{"puckData":{"root":{"props":{"metaTitle":"x"}}},"meta":{"__proto__":{"${probe}":1}}}`],
  ] as const)('%s changes nothing outside the request', async (_, create, json) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await (create({ collections: ['pages'] } as never) as (req: never) => Promise<Response>)(request(json))
    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(leaked()).toBe(false)
  })

  describe('with a `transform` that returns an object of the site', () => {
    const presets: Record<string, Record<string, unknown>> = { standard: { title: 'Our site', deep: { note: 'real' }, list: [{ a: 1 }] } }
    const before = structuredClone(presets)
    const rootPropsMapping = [{ from: 'preset', to: 'meta', transform: (value: unknown) => presets[value as string] }, { from: 'extra', to: 'meta.deep.extra' }]
    it.each([
      `{"puckData":{"root":{"props":{"preset":"__proto__"}}},"meta":{"${probe}":1}}`,
      `{"puckData":{"root":{"props":{"preset":"constructor"}}},"meta":{"${probe}":1}}`,
      `{"puckData":{"root":{"props":{"preset":"standard"}}},"meta":{"title":"Hacked","deep":{"note":"Hacked"}}}`,
      `{"puckData":{"root":{"props":{"preset":"standard","extra":"Hacked"}}}}`,
    ])('leaves it as it is after %s', async (json) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      for (const create of [createCreateHandler, createUpdateHandler]) {
        await (create({ collections: ['pages'], rootPropsMapping } as never) as (req: never) => Promise<Response>)(request(json))
        expect(leaked()).toBe(false)
        expect(Object.hasOwn(Object, probe)).toBe(false)
        expect(presets).toEqual(before)
      }
    })
    it('gives Payload a copy, which it may change', () => {
      const mapped = mapRootPropsToPayloadFields({ preset: 'standard' }, rootPropsMapping) as { meta: { deep: { note: string }; list: { a: number }[] } }
      expect(mapped.meta).toEqual(before.standard)
      mapped.meta.deep.note = 'changed'; mapped.meta.list[0]!.a = 2
      expect(presets).toEqual(before)
    })
    it('keeps dates and other instances', () => {
      const date = new Date(0)
      expect(mapRootPropsToPayloadFields({ when: 'x' }, [{ from: 'when', to: 'event.date', transform: () => date }])).toEqual({ event: { date } })
    })
  })
})
