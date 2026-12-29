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
import type { NewBlock } from '../types/languages.js'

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

/** Every block in there, at any depth. */
export function blocksById(value: unknown, found = new Map<string, ComponentData>()): Map<string, ComponentData> {
  if (isBlock(value)) found.set(idOf(value), value)
  if (Array.isArray(value)) value.forEach((item) => blocksById(item, found))
  else if (isPlain(value)) Object.values(value).forEach((item) => blocksById(item, found))
  return found
}

function without(value: unknown, known: ReadonlyMap<string, unknown>): unknown {
  if (Array.isArray(value)) return value.filter((item) => !isBlock(item) || !known.has(idOf(item))).map((item) => without(item, known))
  if (isPlain(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, without(item, known)]))
  return value
}

/** A block with only what is new in it, or undefined if it is there already or holds only blocks that are. */
export function onlyNew(block: ComponentData, known: ReadonlyMap<string, unknown>): ComponentData | undefined {
  if (known.has(idOf(block))) return undefined
  if (![...blocksById(block.props).keys()].some((id) => known.has(id))) return block
  const rest = without(block, known) as ComponentData
  return blocksById(rest.props).size ? rest : undefined
}

/**
 * The blocks of `source` that `target` doesn't have, in the order to add them. A block with
 * new ones inside it is one entry.
 *
 * Nothing is new if the two share no block: they were written separately, and all of the
 * page would be added to it again. A block that `target` has elsewhere stays there, so a new
 * block around blocks it already has is left out, or comes with only what is new in it.
 */
export function findNewBlocks(source: Partial<Data> | null | undefined, target: Partial<Data> | null | undefined): NewBlock[] {
  const known = blocksById([target?.content, target?.zones])
  if (![...blocksById(source?.content).keys()].some((id) => known.has(id))) return []
  const found: NewBlock[] = []

  /** `place` is where these blocks go in `target`, if it has that place. */
  const visitBlocks = (blocks: ComponentData[], place: Pick<NewBlock, 'parent' | 'slot'> | undefined) => {
    for (const block of blocks) {
      const same = known.get(idOf(block))
      const added = place && onlyNew(block, known)
      if (added) {
        found.push({ ...place, block: added, siblings: blocks.map(idOf) })
        // Stored data can have an id twice, and the page may not
        blocksById(added, known)
      }
      visitProps(block.props, same?.props, idOf(block), '')
    }
  }
  /** Items of a list have no id. With as many of them in both, they are taken to be the same ones. */
  const visitProps = (value: unknown, same: unknown, parent: string, path: string) => {
    if (isBlocks(value)) return visitBlocks(value, same === undefined ? undefined : { parent, slot: path })
    if (Array.isArray(value)) {
      const items = Array.isArray(same) && same.length === value.length ? same : undefined
      value.forEach((item, index) => visitProps(item, items?.[index], parent, `${path}[${index}]`))
    } else if (isPlain(value)) {
      for (const [name, item] of Object.entries(value)) {
        // A slot that was never filled can be missing
        const there = isPlain(same) ? same[name] ?? (isBlocks(item) ? [] : undefined) : undefined
        visitProps(item, there, parent, path ? `${path}.${name}` : name)
      }
    }
  }
  visitBlocks((source?.content ?? []).filter(isBlock), {})
  return found
}
