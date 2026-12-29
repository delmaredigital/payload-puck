'use client'

/** Adding the blocks that the page has in another language to the one being edited. */

import { setDeep, type ComponentData, type Config, type Data, type useGetPuck } from '@puckeditor/core'
import { checkPaste, vetoPaste } from '../../clipboard/core.js'
import { pasteAncestors } from '../../clipboard/editor.js'
import { sanitizeRichTextBlock } from '../../sanitize/data.js'
import type { NewBlock } from '../../types/languages.js'
import { blocksById, idOf, isBlock, isPlain, onlyNew } from '../../utils/newBlocks.js'
import { slotsInBlock } from '../../utils/slots.js'

type Props = Record<string, unknown>
type PuckApi = ReturnType<ReturnType<typeof useGetPuck>>

/**
 * Those of `blocks` that can go in the page as it is on the screen: it may have them by now,
 * or no longer have the block they go in. What decides about a paste decides here too.
 */
export function addableBlocks(puck: PuckApi, blocks: NewBlock[]): NewBlock[] {
  const { appState: { data }, config, getPermissions } = puck
  const known = blocksById([data.content, data.zones])
  return blocks.flatMap((entry) => {
    const block = onlyNew(entry.block, known)
    const parent = entry.parent === undefined ? undefined : known.get(entry.parent)
    const slot = parent && slotsInBlock(parent, config).find(({ path }) => path === entry.slot)
    if (!block || (entry.parent !== undefined && !slot)) return []
    const zone = slot ? `${entry.parent}:${slot.path}` : 'root:default-zone'
    const index = placeAmong(slot ? asBlocks(slot.value) : data.content, entry)
    const { ok } = checkPaste(
      block,
      { parent, slotPath: slot?.path ?? '' },
      config,
      (type) => getPermissions({ type }).insert !== false,
      () => vetoPaste(block, { zone, index, ancestors: pasteAncestors(puck, zone) }, config),
    )
    return ok ? [{ ...entry, block }] : []
  })
}

const asBlocks = (value: unknown) => (Array.isArray(value) ? (value as ComponentData[]) : [])

/** After the nearest block that precedes it in the other language, or before the nearest that follows. */
function placeAmong(blocks: ComponentData[], { block, siblings }: NewBlock): number {
  const position = (id: string) => blocks.findIndex((other) => idOf(other) === id)
  const own = siblings.indexOf(idOf(block))
  const before = siblings.slice(0, own).reverse().map(position).find((index) => index >= 0)
  if (before !== undefined) return before + 1
  return siblings.slice(own + 1).map(position).find((index) => index >= 0) ?? blocks.length
}

/** `value` with the props of one block changed. What doesn't change is the same object. */
function changeBlock<T>(value: T, id: string, change: (block: ComponentData) => Props): T {
  if (isBlock(value) && idOf(value) === id) return { ...(value as ComponentData), props: change(value) } as T
  if (Array.isArray(value)) {
    const items = value.map((item) => changeBlock(item, id, change))
    return (items.some((item, index) => item !== value[index]) ? items : value) as T
  }
  if (!isPlain(value)) return value
  const entries = Object.entries(value).map(([name, item]) => [name, changeBlock(item, id, change)] as const)
  return entries.some(([name, item]) => item !== (value as Props)[name]) ? (Object.fromEntries(entries) as T) : value
}

/** The page with these blocks in it. Every block it already has stays as it is. */
export function withNewBlocks(data: Data, blocks: NewBlock[], config: Config): Data {
  return blocks.reduce((page, entry) => {
    const insert = (value: unknown) => {
      const list = asBlocks(value)
      const at = placeAmong(list, entry)
      // It comes from the database, and Puck writes rich text into the page as HTML
      return [...list.slice(0, at), sanitizeRichTextBlock(entry.block, config), ...list.slice(at)]
    }
    const { parent, slot: path } = entry
    if (parent === undefined || path === undefined) return { ...page, content: insert(page.content) }
    const change = (block: ComponentData) =>
      setDeep(block.props, path, insert(slotsInBlock(block, config).find((slot) => slot.path === path)?.value)) as Props
    return { ...page, content: changeBlock(page.content, parent, change), ...(page.zones && { zones: changeBlock(page.zones, parent, change) }) }
  }, data)
}

/** Selecting a block doesn't scroll to it, and Puck keeps its own way to do that to itself. */
function scrollToBlock(id: string) {
  // After Puck has drawn it
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const canvas = document.querySelector<HTMLIFrameElement>('iframe#preview-frame')?.contentDocument
    canvas?.querySelector(`[data-puck-component="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }))
}

/** Adds them as one change and one undo step, and selects the first. */
export function addNewBlocks(getPuck: () => PuckApi, blocks: NewBlock[]): void {
  const added = addableBlocks(getPuck(), blocks)
  if (!added.length) return
  const { dispatch, config, resolveDataById } = getPuck()
  dispatch({ type: 'setData', data: (data: Data) => withNewBlocks(data, added, config), recordHistory: true })
  const ids = added.map(({ block }) => idOf(block))
  dispatch({ type: 'setUi', ui: { itemSelector: getPuck().getSelectorForId(ids[0]) ?? null } })
  scrollToBlock(ids[0])
  // As after a paste: a block can look up its data, here in this language
  for (const id of ids) void resolveDataById(id, 'insert')
}
