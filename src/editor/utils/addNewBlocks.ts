'use client'

/** Adding the blocks that the page has in another language to the one being edited. */

import { setDeep, type ComponentData, type Config, type Data, type useGetPuck } from '@puckeditor/core'
import { checkPaste, vetoPaste } from '../../clipboard/core.js'
import { pasteAncestors } from '../../clipboard/editor.js'
import { sanitizeRichTextBlock } from '../../sanitize/data.js'
import type { NewBlocks } from '../../types/languages.js'
import { blocksById, idOf, isBlock, isPlain, isSamePlace, onlyNew, repeatedIds } from '../../utils/newBlocks.js'
import { slotsInBlock } from '../../utils/slots.js'

type PuckApi = ReturnType<ReturnType<typeof useGetPuck>>

/** Where a block goes among `blocks`: after the nearest that precedes it in the other language, or before the next. */
function placeAmong(blocks: ComponentData[], id: string, order: string[]): number {
  const positions = new Map(blocks.map((block, index) => [idOf(block), index]))
  const own = order.indexOf(id)
  for (let i = own - 1; i >= 0; i--) if (positions.has(order[i])) return positions.get(order[i])! + 1
  for (let i = own + 1; i < order.length; i++) if (positions.has(order[i])) return positions.get(order[i])!
  return blocks.length
}

/** `value` with one block changed. What doesn't change is the same object. */
function changeBlock<T>(value: T, id: string, change: (block: ComponentData) => ComponentData): T {
  if (isBlock(value) && idOf(value) === id) return change(value) as T
  if (Array.isArray(value)) {
    const items = value.map((item) => changeBlock(item, id, change))
    return (items.some((item, index) => item !== value[index]) ? items : value) as T
  }
  if (!isPlain(value)) return value
  const entries = Object.entries(value).map(([name, item]) => [name, changeBlock(item, id, change)] as const)
  return entries.some(([name, item]) => item !== (value as Record<string, unknown>)[name]) ? (Object.fromEntries(entries) as T) : value
}

/** Puck needs an id on every block, and a paste, whose checks are used here, gives new ones. */
const hasIds = (block: ComponentData, config: Config): boolean =>
  isBlock(block) && slotsInBlock(block, config).every(({ value }) => ((value ?? []) as ComponentData[]).every((child) => hasIds(child, config)))

/**
 * The page on the screen with these blocks in it, and the ids of those that could be added.
 * It may have a block by now, or no longer have the place it goes in, and what decides about
 * a paste decides here too. Every block the page has stays as it is.
 */
export function planNewBlocks(puck: PuckApi, places: NewBlocks[]): { data: Data; ids: string[] } {
  const { config, getPermissions } = puck
  const canInsert = (type: string) => getPermissions({ type }).insert !== false
  const ids: string[] = []
  let data: Data = puck.appState.data

  for (const { blocks, parent: parentId, slot: slotPath = '', order } of places) {
    const known = blocksById(data)
    const parent = parentId === undefined ? undefined : known.get(parentId)
    const slot = parent && slotsInBlock(parent, config).find(({ path }) => path === slotPath)
    if (parentId !== undefined && !(slot && isSamePlace(slotPath, slot.value, order) && !repeatedIds(data).has(parentId))) continue

    const zone = slot ? `${parentId}:${slotPath}` : 'root:default-zone'
    const list = [...((slot ? slot.value ?? [] : data.content) as ComponentData[])]
    const before = list.length
    for (const candidate of blocks) {
      const block = onlyNew(candidate, known)
      if (!block) continue
      const index = placeAmong(list, idOf(block), order)
      const veto = () => vetoPaste(block, { zone, index, ancestors: pasteAncestors(puck, zone) }, config)
      if (!checkPaste(block, { parent, slotPath }, config, canInsert, veto).ok || !hasIds(block, config)) continue
      // It comes from the database, and Puck writes rich text into the page as HTML
      list.splice(index, 0, sanitizeRichTextBlock(block, config))
      blocksById(block, known)
      ids.push(idOf(block))
    }
    if (list.length === before) continue
    data = parentId === undefined
      ? { ...data, content: list }
      : changeBlock(data, parentId, (block) => ({ ...block, props: setDeep(block.props, slotPath, list) as ComponentData['props'] }))
  }
  return { data, ids }
}

/** Selecting a block doesn't scroll to it, and Puck keeps its own way to do that to itself. */
function scrollToBlock(id: string) {
  // After Puck has drawn it
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const canvas = document.querySelector<HTMLIFrameElement>('iframe#preview-frame')?.contentDocument
    canvas?.querySelector(`[data-puck-component="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }))
}

/** Adds them as one change, and selects the first on the page. */
export function addNewBlocks(getPuck: () => PuckApi, places: NewBlocks[]): void {
  const { data, ids } = planNewBlocks(getPuck(), places)
  if (!ids.length) return
  const { dispatch, resolveDataById } = getPuck()
  dispatch({ type: 'setData', data: () => data, recordHistory: true })
  const first = [...blocksById(data.content).keys()].find((id) => ids.includes(id)) ?? ids[0]
  dispatch({ type: 'setUi', ui: { itemSelector: getPuck().getSelectorForId(first) ?? null } })
  scrollToBlock(first)
  // As after a paste: a block can look up its data, here in this language
  for (const id of ids) void resolveDataById(id, 'insert')
}
