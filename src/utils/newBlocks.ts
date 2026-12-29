/**
 * Blocks that a page has in one language and not yet in another. A translation that was
 * started from another language keeps the ids of its blocks, so an id tells which blocks
 * are the same one.
 *
 * This reads the stored data by its shape, without a Puck config, because the server that
 * compares the languages doesn't always have one. `src/editor/utils/addNewBlocks.ts` checks
 * each block with the config and adds it.
 */

import type { ComponentData, Data } from '@puckeditor/core'
import type { NewBlocks } from '../types/languages.js'

type Props = Record<string, unknown>

/** An object as JSON has it, and not a React element, which refers back to itself. */
export function isPlain(value: unknown): value is Props {
  if (!value || typeof value !== 'object' || '$$typeof' in value) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export const isBlock = (value: unknown): value is ComponentData =>
  isPlain(value) && typeof value.type === 'string' && isPlain(value.props) && typeof value.props.id === 'string'

const isBlocks = (value: unknown): value is ComponentData[] => Array.isArray(value) && value.length > 0 && value.every(isBlock)
export const idOf = (block: ComponentData) => block.props.id as string

/** Every block in there, at any depth. Of blocks with the same id it has the last one. */
export function blocksById(value: unknown, found = new Map<string, ComponentData>()): Map<string, ComponentData> {
  for (const block of allBlocks(value)) found.set(idOf(block), block)
  return found
}

function* allBlocks(value: unknown): Generator<ComponentData> {
  if (isBlock(value)) yield value
  if (Array.isArray(value)) for (const item of value) yield* allBlocks(item)
  else if (isPlain(value)) for (const item of Object.values(value)) yield* allBlocks(item)
}

/** Ids that more than one block in there has. A page shouldn't have any, but stored data can. */
export function repeatedIds(value: unknown): Set<string> {
  const seen = new Set<string>()
  return new Set([...allBlocks(value)].map(idOf).filter((id) => seen.has(id) || !seen.add(id)))
}

/** `value` without the blocks that `known` has. */
function without(value: unknown, known: ReadonlyMap<string, unknown>): unknown {
  if (Array.isArray(value)) return value.filter((item) => !isBlock(item) || !known.has(idOf(item))).map((item) => without(item, known))
  if (isPlain(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, without(item, known)]))
  return value
}

/**
 * A block with only what is new in it. Undefined if it is there already, holds only blocks
 * that are, or has an id that a page can't: one that is there twice, or Puck's own `root`.
 */
export function onlyNew(block: ComponentData, known: ReadonlyMap<string, unknown>): ComponentData | undefined {
  if (known.has(idOf(block))) return undefined
  const inside = [...allBlocks(block.props)]
  const rest = inside.some((other) => known.has(idOf(other))) ? (without(block, known) as ComponentData) : block
  const left = rest === block ? inside : [...allBlocks(rest.props)]
  if (inside.length && !left.length) return undefined
  const ids = new Set([block, ...left].map(idOf))
  return ids.size === left.length + 1 && !ids.has('root') ? rest : undefined
}

/**
 * Items of a list have no id, so nothing says which tab is the same one in both languages.
 * It is if it holds a block that is next to the new one.
 */
export const isSamePlace = (slot: string, blocks: unknown, order: string[]) =>
  !slot.includes('[') || (Array.isArray(blocks) && blocks.some((block) => isBlock(block) && order.includes(idOf(block))))

/**
 * The blocks of `source` that `target` doesn't have, by the place they go. A block with new
 * ones inside it counts as one.
 *
 * Nothing is new if the two share no block: they were written separately, and all of the
 * page would be added to it again. A block that `target` has elsewhere stays there, so a new
 * block around blocks it already has is left out, or comes with only what is new in it.
 */
export function findNewBlocks(source: Partial<Data> | null | undefined, target: Partial<Data> | null | undefined): NewBlocks[] {
  const known = blocksById(target)
  if (![...blocksById(source).keys()].some((id) => known.has(id))) return []
  const repeated = repeatedIds(target)
  const found: NewBlocks[] = []

  /** `place` is where these blocks go in `target`, if it has that place. */
  const visitBlocks = (blocks: ComponentData[], place: Pick<NewBlocks, 'parent' | 'slot'> | undefined) => {
    const added: ComponentData[] = []
    for (const block of blocks) {
      // Two blocks with this id: it can't be told which one is meant
      const same = repeated.has(idOf(block)) ? undefined : known.get(idOf(block))
      const only = place && onlyNew(block, known)
      if (only) {
        added.push(only)
        blocksById(only, known)
      }
      visitProps(block.props, same?.props, idOf(block), '')
    }
    if (added.length) found.push({ ...place, blocks: added, order: blocks.map(idOf) })
  }
  const visitProps = (value: unknown, same: unknown, parent: string, path: string) => {
    if (isBlocks(value)) {
      visitBlocks(value, same !== undefined && isSamePlace(path, same, value.map(idOf)) ? { parent, slot: path } : undefined)
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => visitProps(item, Array.isArray(same) ? same[index] : undefined, parent, `${path}[${index}]`))
    } else if (isPlain(value)) {
      for (const [name, item] of Object.entries(value)) {
        // A slot that was never filled can be missing
        const there = isPlain(same) ? same[name] ?? (isBlocks(item) ? [] : undefined) : undefined
        visitProps(item, there, parent, path ? `${path}.${name}` : name)
      }
    }
  }
  if (Array.isArray(source?.content)) visitBlocks(source.content.filter(isBlock), {})
  // A slot of the page itself is no place to add to, but a block in it can have new ones inside
  visitProps(source?.root?.props, undefined, 'root', '')
  return found
}
