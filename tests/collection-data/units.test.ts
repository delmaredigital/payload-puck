import type { Config, Data } from '@puckeditor/core'
import { describe, expect, it } from 'vitest'
import { collectionDataPuck } from '../../src/collection-data/config.js'
import { baseConfig, extendConfig } from '../../src/config/index.js'
import { editorConfig } from '../../src/config/config.editor.js'
import { collectionLimits, MAX_QUERIES, MAX_ROWS } from '../../src/collection-data/limits.js'
import { bindProps, listQuery, planCollectionData } from '../../src/collection-data/expand.js'
import { buttonBindings, cardBindings, imageBindings } from '../../src/config/bindings.js'
import { clampLimit, definitionProblems } from '../../src/collection-data/sources.js'
import { mergeCollectionLabels, orderOptions } from '../../src/collection-data/labels.js'
import { inlineFormat, inlineGaps, inlineStyle, normalizeColor } from '../../src/collection-data/inline.js'

const row = { id: '7', values: {
  'show.title': 'Data: A Musical', 'show.venue': 'Arts & Theatre', 'show.url': '/show',
  'show.image': '/set.png', 'show.image.alt': 'Stage',
} }
const heading = { type: 'Heading', props: { id: 'title', text: '{show.title}' } }
const list = (id: string, props: Record<string, unknown> = {}) => ({
  type: 'CollectionList', props: { id, source: 'shows', content: [heading], ...props },
})
const config = extendConfig({ base: baseConfig, integrations: [collectionDataPuck()] })
const plan = (...content: unknown[]) => planCollectionData({ root: { props: {} }, content } as Data, config)

describe('component bindings', () => {
  it('keeps every built-in declaration identical on the server and in the editor', () => {
    const bindings = (config: Config) => Object.fromEntries(Object.entries(config.components)
      .filter(([, component]) => component.collectionBindings)
      .map(([key, component]) => [key, component.collectionBindings]))
    expect(Object.keys(bindings(baseConfig)).sort()).toEqual(['Button', 'Card', 'Heading', 'Image', 'RichText', 'Text'])
    expect(bindings(editorConfig)).toEqual(bindings(baseConfig))
  })

  it('uses the declared destination for a title containing a colon or markup-like text', () => {
    const props = { text: '{show.title}', link: '{show.title}', style: '{show.title}', id: '{show.title}' }
    expect(bindProps(props, buttonBindings, row)).toEqual({ ...props, text: 'Data: A Musical', link: '' })
    expect(bindProps({ text: '<b {show.venue}', link: '{show.url}' }, buttonBindings, row))
      .toEqual({ text: '<b Arts & Theatre', link: '/show' })
  })

  it('fills nested Card image values and structured Image selections without mutating the template', () => {
    const image = { url: '{show.image}', alt: '{show.image.alt}' }
    expect(bindProps({ image }, cardBindings, row).image).toEqual({ url: '/set.png', alt: 'Stage' })
    expect(image.url).toBe('{show.image}')
    const props = { image: { collectionField: 'show.image' } }
    expect(bindProps(props, imageBindings, row).image).toEqual({ url: '/set.png', alt: 'Stage' })
    expect(bindProps(props, imageBindings, { ...row, values: {} })).toEqual(props)
    expect(bindProps({ image }, imageBindings, row).image).toEqual(image)
  })
})

describe('planning a page', () => {
  it('leaves a host component with the same name alone', () => {
    const data = { root: { props: {} }, content: [list('owned')] } as Data
    const host = { components: { CollectionList: baseConfig.components.Flex } }
    const prepared = planCollectionData(data, host)
    expect(prepared.queries).toEqual([])
    expect(prepared.expand([])).toBe(data)
  })

  it('uses a single request for identical lists, replacing any saved results', () => {
    const a = list('a', { rows: [{ content: ['stale'] }] })
    const b = list('b')
    const original = structuredClone(a)
    const prepared = plan(a, b)
    expect(prepared.queries).toEqual([{ source: 'shows', preset: 'all', order: 'default', limit: 6 }])
    const result = prepared.expand([[row]])
    expect(JSON.stringify(result)).not.toContain('stale')
    expect(JSON.stringify(result).match(/Data: A Musical/g)).toHaveLength(2)
    expect(a).toEqual(original)
  })

  it('skips empty and hidden trees and ties children in containers to their outer query', () => {
    const flex = (child: unknown, hidden: boolean) => ({
      type: 'Flex', props: { id: 'box', _visibility: { hidden }, content: [child] },
    })
    const nested = list('inner', { source: 'other', rows: [{ content: ['stale'] }] })
    const prepared = plan(flex(list('hidden', { source: 'hidden' }), true), list('empty', { content: [] }),
      list('outer', { content: [heading, flex(nested, false)] }))
    expect(prepared.queries.map((q) => [q.source, q.parent])).toEqual([['shows', undefined], ['other', 0]])
    const json = JSON.stringify(prepared.expand([[row]]))
    expect(json).not.toContain('stale')
    expect(json.match(/Data: A Musical/g)).toHaveLength(1)
  })

  it('plans inline lists without their inactive slots and keeps text, links and saved rows separate', () => {
    const inline = (id: string, itemLink: string) => list(id, {
      layout: 'inline', itemText: '{show.title}', itemLink, rows: [{ text: 'saved' }],
      content: [list('child', { source: 'ignored' })],
    })
    const prepared = plan(inline('a', '{show.url}'), inline('b', 'data:bad'), list('empty', { layout: 'inline' }))
    expect(prepared.queries).toHaveLength(1)
    const values = { 'show.title': '  ', 'show.url': '/blank' }
    const result = prepared.expand([[{ id: '1', values }, row]])
    expect(result.content[0].props.rows).toEqual([{ content: [], text: 'Data: A Musical', link: '/show' }])
    expect(result.content[1].props.rows).toEqual([{ content: [], text: 'Data: A Musical', link: '' }])
    expect(result.content[2].props.rows).toEqual([])
  })

  it('keeps an index for a child sample when the page budget clamps its limit', () => {
    const child = list('child', { source: 'shows', limit: 70 })
    const outer = list('parent', { source: 'stages', limit: 100, content: [
      list('a', { source: 'artists', limit: 90 }), child,
    ] })
    const prepared = plan(outer)
    expect(prepared.queries.map((q) => q.limit)).toEqual([100, 90, 10])
    expect(prepared.indexFor(child.props, 0)).toBe(2)
  })

  it('never substitutes inside rich text or an undeclared component', () => {
    const content = ['RichText', 'Other'].map((type) => ({ type, props: { id: type, content: '{show.title}' } }))
    const json = JSON.stringify(plan(list('a', { content })).expand([[row]]))
    expect(json.match(/\{show.title\}/g)).toHaveLength(2)
  })

  it('caps selections, total rows, repeated copies and expanded template size', () => {
    const many = (limit: number) => plan(...Array.from({ length: 25 }, (_, i) => list(String(i), { order: String(i), limit })))
    expect(many(1).queries).toHaveLength(MAX_QUERIES)
    expect(many(90).queries.map((q) => q.limit)).toEqual([90, 90, 20])
    const repeated = plan(...['a', 'b', 'c'].map((id) => list(id, { limit: 100 })))
    const copies = repeated.expand([Array(100).fill(row)])
    expect(JSON.stringify(copies).match(/Data: A Musical/g)).toHaveLength(MAX_ROWS)
    const big = { type: 'Heading', props: { id: 'big', text: '{show.title}', extra: 'x'.repeat(510000) } }
    expect(JSON.stringify(plan(list('big', { content: [big] })).expand([[row, row]])).match(/Data: A Musical/g)).toHaveLength(1)
  })
})

describe('source limits and labels', () => {
  it('requires positive site limits, preserves the copy budget and permits larger pages', () => {
    expect(collectionLimits({ perList: 500 }).perPage).toBe(1000)
    for (const settings of [{ perList: Infinity }, { perList: 1.5 }, { perPage: 99 }, { expandedCharacters: 0 }]) {
      expect(() => collectionLimits(settings)).toThrow(RangeError)
    }
    const data = { root: {}, content: [list('limited')] } as Data
    const small = collectionLimits({ perList: 2, expandedCharacters: 5 })
    const prepared = planCollectionData(data, config, small)
    expect(prepared.queries[0].limit).toBe(2)
    expect(prepared.expand([[row]]).content[0].props.rows).toEqual([])
  })

  it('leaves space for a second list and for the expanded cards when perList increases', () => {
    const limits = collectionLimits({ perList: 1000 })
    const card = { type: 'Flex', props: { id: 'card', content: ['Image', 'Heading', 'Text', 'Button'].map((type) => ({
      type, props: { ...config.components[type].defaultProps, id: type },
    })) } }
    const archive = list('archive', { limit: 1000, content: [card] })
    const second = list('other', { limit: 12 })
    const data = { root: {}, content: [archive, second] } as Data
    const plan = planCollectionData(data, config, limits)
    expect(plan.queries.map((query) => query.limit)).toEqual([1000, 12])
    const records = Array.from({ length: 1000 }, (_, i) => ({ ...row, id: String(i) }))
    const page = plan.expand([records, records.slice(0, 12)])
    expect(page.content.map((item) => item.props.rows.length)).toEqual([1000, 12])
  })

  it('applies the default limit even when the source asks for more', () => {
    expect(clampLimit(50, { fields: { title: true }, maxRecords: 10 })).toBe(10)
    expect(clampLimit(500, { fields: { title: true }, maxRecords: 500 })).toBe(100)
    expect(listQuery({ limit: -1 }).limit).toBe(6)
    expect(listQuery({ limit: 500 }).limit).toBe(100)
    expect(listQuery({ limit: 2.8 }).limit).toBe(2)
  })

  it('rejects conflicting tokens and empty field lists', () => {
    expect(definitionProblems({ a: { token: 'b', fields: { title: true } }, b: { fields: {} } })).toHaveLength(2)
  })

  it('retains default labels and supports translated date and sort choices', () => {
    const labels = mergeCollectionLabels({ orderEarliest: '{field} ↑', variants: { day: 'Jour' } })
    expect(labels.variants.day).toBe('Jour')
    expect(labels.variants.time).toBe('time only')
    expect(orderOptions(labels, { value: 'startsAt', label: 'Date', kind: 'date' })[0])
      .toEqual({ value: 'asc:startsAt', label: 'Date ↑' })
  })
})

describe('inline joins', () => {
  const gaps = (labels: string[], props: Record<string, unknown>) => inlineGaps(labels, inlineFormat(props))
  const three = ['Hamlet', 'Lear', 'Macbeth']
  it('uses the separator by default and the site language for "and" and "or"', () => {
    expect(gaps(three, {})).toEqual(['', ' · ', ' · '])
    expect(gaps(three, { join: 'and', listLocale: 'en-US' })).toEqual(['', ', ', ', and '])
    expect(gaps(['Hamlet', 'Lear'], { join: 'and', listLocale: 'en-US' })).toEqual(['', ' and '])
    expect(gaps(three, { join: 'and', listLocale: 'de-DE' })).toEqual(['', ', ', ' und '])
    expect(gaps(three, { join: 'or', listLocale: 'en-US' })).toEqual(['', ', ', ', or '])
    expect(gaps(['Hamlet'], { join: 'and' })).toEqual([''])
    expect(gaps([], { join: 'and' })).toEqual([])
    expect(gaps(['Hamlet', ''], { join: 'and', listLocale: 'en-US' })).toEqual(['', ' and '])
  })
  it('lets the language adapt the word to the next record', () => {
    // Spanish writes "e" before an "i" sound. Placeholder labels would give "y".
    expect(gaps(['Ana', 'Isabel'], { join: 'and', listLocale: 'es' })).toEqual(['', ' e '])
  })
  it('falls back to the separator for an unknown join or an unsupported or malformed locale', () => {
    expect(gaps(three, { join: 'both', separator: ' / ' })).toEqual(['', ' / ', ' / '])
    expect(gaps(three, { join: 'and', listLocale: 'not a locale!', separator: ' / ' })).toEqual(['', ' / ', ' / '])
    expect(gaps(three, { join: 'and', listLocale: 'zz-ZZ', separator: ' / ' })).toEqual(['', ' / ', ' / '])
  })
  it('sets the plugin locale on inline lists only and never keeps a stored one', () => {
    const data = { root: {}, content: [
      { type: 'CollectionList', props: { id: 'a', source: 'show', layout: 'inline', itemText: '{show.title}', listLocale: 'de-DE', content: [] } },
      { type: 'CollectionList', props: { id: 'b', source: 'show', listLocale: 'de-DE', content: [{ type: 'Heading', props: { id: 'h', text: '{show.title}' } }] } },
    ] } as unknown as Data
    const planned = planCollectionData(data, config)
    const results = planned.queries.map(() => [row])
    expect(planned.expand(results, { locale: 'fr-FR' }).content[0].props.listLocale).toBe('fr-FR')
    const [a, b] = planned.expand(results).content
    expect(a.props.listLocale).toBe('en-US')
    expect(b.props).not.toHaveProperty('listLocale')
  })
})

describe('inline colors from stored page data', () => {
  it('keeps only the picker\'s shape', () => {
    expect(normalizeColor({ hex: '#3B82F6' })).toEqual({ hex: '#3B82F6' })
    expect(normalizeColor({ hex: '#abc', opacity: 50 })).toEqual({ hex: '#aabbcc', opacity: 50 })
    expect(inlineStyle({ textColor: { hex: '#abc', opacity: 50 } }).style?.color).toBe('rgba(170, 187, 204, 0.5)')
    expect(normalizeColor({ hex: '#abc', opacity: 500 })).toEqual({ hex: '#aabbcc' })
    for (const bad of [null, 'red', { hex: 123456 }, { hex: 'red' }, { hex: '#12345' }, { hex: '#fff;background:url(x)' }]) {
      expect(normalizeColor(bad)).toBeNull()
    }
    expect(inlineStyle({ textColor: { hex: 123456 }, textSize: 'nope' })).toEqual({})
  })
})
