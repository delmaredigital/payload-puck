/** Which blocks a language lacks, and where they go. Ids tell which blocks are the same one. */

import type { ComponentData, Config, Data } from '@puckeditor/core'
import { describe, expect, it } from 'vitest'
import { planNewBlocks } from '../../src/editor/utils/addNewBlocks.js'
import { findNewBlocks } from '../../src/utils/newBlocks.js'

const slot = { type: 'slot' } as const
const config = {
  components: {
    Text: { fields: { text: { type: 'text' } }, render: () => null },
    Rich: { fields: { body: { type: 'richtext' } }, render: () => null },
    Section: { fields: { content: slot }, render: () => null },
    Tabs: { fields: { tabs: { type: 'array', arrayFields: { body: slot } }, side: { type: 'object', objectFields: { aside: slot } } }, render: () => null },
  },
} as unknown as Config

const block = (type: string, id: string, props: object = {}) => ({ type, props: { id, ...props } }) as ComponentData
const text = (id: string, value = `${id} de`) => block('Text', id, { text: value })
const section = (id: string, ...content: ComponentData[]) => block('Section', id, { content })
const page = (...content: ComponentData[]): Data => ({ content, root: { props: {} } })

/** The French page after adding what it lacks. */
const plan = (french: Data, places: ReturnType<typeof findNewBlocks>, more: object = config) =>
  planNewBlocks({ config: more, getPermissions: () => ({}), getSelectorForId: () => undefined, appState: { data: french } } as never, places)
const count = (places: ReturnType<typeof findNewBlocks>) => places.flatMap(({ blocks }) => blocks).length

/** The page as short text, such as `a Section(b c)`. */
const outline = (value: unknown): string => {
  if (Array.isArray(value)) return value.map(outline).join(' ')
  const { id, text: said, ...props } = (value as ComponentData).props as Record<string, unknown>
  const inside = JSON.stringify(props) === '{}' ? [] : Object.values(props).flatMap((item) => (Array.isArray(item) ? item : Object.values(item as object).flat()))
  const blocks = inside.flatMap((item) => ('props' in item ? [item] : Object.values(item).flat())) as ComponentData[]
  return `${id}${String(said ?? '').endsWith(' fr') ? '*' : ''}${'content' in props || blocks.length ? `(${outline(blocks)})` : ''}`
}
/** What French looks like with the new German blocks in it, and how many there were. */
const add = (german: Data, french: Data) => {
  const places = findNewBlocks(german, french)
  const { data, ids } = plan(french, places)
  expect(ids).toHaveLength(count(places))
  return [ids.length, outline(data.content)]
}
const fr = (id: string) => text(id, `${id} fr`)

describe('new blocks', () => {
  it('go next to the blocks they are next to, and leave the translated ones as they are', () => {
    expect(add(page(text('a'), text('new'), text('b')), page(fr('a'), fr('b')))).toEqual([1, 'a* new b*'])
    expect(add(page(text('new'), text('a')), page(fr('a')))).toEqual([1, 'new a*'])
    expect(add(page(text('a'), text('x'), text('y')), page(fr('a'), fr('own')))).toEqual([2, 'a* x y own*'])
    // In another order here: after the one it follows there
    expect(add(page(text('a'), text('b'), text('new'), text('c')), page(fr('c'), fr('b'), fr('a')))).toEqual([1, 'c* b* new a*'])
  })

  it('go into the slot they are in, at any depth', () => {
    expect(add(page(section('s', text('a'), section('t', text('new')))), page(section('s', fr('a'), section('t'))))).toEqual([1, 's(a* t(new))'])
    expect(add(page(section('s', text('new'))), page(block('Section', 's')))).toEqual([1, 's(new)'])
    const tabs = (...bodies: ComponentData[][]) => block('Tabs', 'tabs', { tabs: bodies.map((body) => ({ body })), side: { aside: [] } })
    expect(add(page(tabs([text('a')], [text('b'), text('new')])), page(tabs([fr('a')], [fr('b')])))).toEqual([1, 'tabs(a* b* new)'])
    const aside = (...blocks: ComponentData[]) => block('Tabs', 'tabs', { tabs: [], side: { aside: blocks } })
    expect(add(page(aside(text('a'), text('new'))), page(aside(fr('a'))))).toEqual([1, 'tabs(a* new)'])
  })

  it('go into an item of a list only next to a block they are next to', () => {
    const tabs = (...bodies: ComponentData[][]) => page(block('Tabs', 'tabs', { tabs: bodies.map((body) => ({ body })) }))
    expect(add(tabs([text('a'), text('new')], [text('b')], [text('c')]), tabs([fr('a')], [fr('b')]))).toEqual([1, 'tabs(a* new b*)'])
    // A tab came first in German, and a new one has nothing to know it by
    expect(findNewBlocks(tabs([text('new')], [text('a')]), tabs([fr('a')]))).toEqual([])
    // French took the first tab out after the page was opened
    expect(plan(tabs([fr('b')]), findNewBlocks(tabs([text('a'), text('new')], [text('b')]), tabs([fr('a')], [fr('b')]))).ids).toEqual([])
  })

  it('count once with everything new inside them', () => {
    expect(add(page(text('a'), section('s', text('x'), section('t', text('y')))), page(fr('a')))).toEqual([1, 'a* s(x t(y))'])
  })

  it('never bring a block that is there already, wherever that is', () => {
    // Only moved
    expect(add(page(section('s', text('a')), text('b')), page(section('s'), fr('b'), fr('a')))).toEqual([0, 's() b* a*'])
    // Wrapped in a new block
    expect(add(page(section('new', text('a')), text('b')), page(fr('a'), fr('b')))).toEqual([0, 'a* b*'])
    // Wrapped together with a new one
    expect(add(page(section('new', text('a'), text('x')), text('b')), page(fr('a'), fr('b')))).toEqual([1, 'a* new(x) b*'])
    // Something new inside what was moved
    expect(add(page(section('new', section('s', text('x'))), text('b')), page(section('s'), fr('b')))).toEqual([1, 's(x) b*'])
    // In a slot of the page itself
    const banner = (...blocks: ComponentData[]) => ({ props: { banner: blocks } }) as Data['root']
    expect(findNewBlocks(page(text('a'), text('b')), { ...page(fr('a')), root: banner(fr('b')) })).toEqual([])
    const { data } = plan({ ...page(fr('a')), root: banner(section('s')) }, findNewBlocks(page(text('a'), section('s', text('new'))), { ...page(fr('a')), root: banner(section('s')) }))
    expect(outline((data.root.props as Record<string, unknown>).banner)).toBe('s(new)')
  })

  it('never bring an id twice, or a block without one', () => {
    expect(add(page(text('a'), text('twice'), text('twice')), page(fr('a')))).toEqual([1, 'a* twice'])
    expect(add(page(text('a'), section('s', text('x'), text('x'))), page(fr('a')))).toEqual([0, 'a*'])
    const nameless = findNewBlocks(page(text('a'), section('s', { type: 'Text', props: {} } as ComponentData)), page(fr('a')))
    expect(plan(page(fr('a')), nameless).ids).toEqual([])
  })

  it('leave blocks alone that share an id, as they can in stored data', () => {
    const german = page(section('s', text('b'), text('new')))
    const french = page(section('s', fr('a')), section('s', fr('b')))
    expect(findNewBlocks(german, french)).toEqual([])
    // They came to share it after the page was opened
    expect(plan(french, findNewBlocks(german, page(section('s', fr('b')))))).toEqual({ data: french, ids: [] })
  })

  it('never have the id that Puck keeps for the page', () => {
    expect(add(page(text('a'), text('root'), section('s', text('root'))), page(fr('a')))).toEqual([0, 'a*'])
  })

  it('ask what may be pasted about the place they really go to', () => {
    const asked: number[] = []
    const First = { ...config.components.Text, blockClipboard: { canPaste: ({ destination }: any) => { asked.push(destination.index); return destination.index === 0 } } }
    const places = findNewBlocks(page(text('x'), block('First', 'f'), text('a')), page(fr('a')))
    expect(plan(page(fr('a')), places, { components: { ...config.components, First } }).ids).toEqual(['x'])
    expect(asked).toEqual([1])
  })

  it('are none where the pages were written separately, or one has nothing', () => {
    expect(findNewBlocks(page(text('a')), page(fr('z')))).toEqual([])
    expect(findNewBlocks(page(text('a')), page())).toEqual([])
    expect(findNewBlocks(page(text('a')), null)).toEqual([])
    expect(findNewBlocks(undefined, page(fr('a')))).toEqual([])
  })

  it('find their place in a legacy zone too', () => {
    const french = { ...page(fr('a')), zones: { 'a:zone': [section('s')] } }
    const german = page(text('a'), section('s', text('new')))
    expect(outline(plan(french, findNewBlocks(german, french)).data.zones!['a:zone'])).toBe('s(new)')
  })

  it('come without the script someone stored in them', () => {
    const german = page(text('a'), block('Rich', 'rich', { body: '<p>Hi<img src=x onerror=alert(1)></p>' }))
    const added = plan(page(fr('a')), findNewBlocks(german, page(fr('a')))).data.content[1]
    expect(added.props.body).toContain('Hi')
    expect(added.props.body).not.toContain('onerror')
  })

  it('survive stored data of any shape', () => {
    const odd = { content: [null, 'x', { type: 'Text' }, text('a'), { type: 'Text', props: { id: 'b', list: [1, null, [text('c')]] } }] } as unknown as Data
    expect(() => findNewBlocks(odd, odd)).not.toThrow()
    expect(findNewBlocks({ content: 'x' } as never, { content: {} } as never)).toEqual([])
    expect(findNewBlocks({ content: text('a') } as never, page(fr('a')))).toEqual([])
    expect(findNewBlocks(page(text('a')), { content: fr('a') } as never)).toEqual([])
  })
})
