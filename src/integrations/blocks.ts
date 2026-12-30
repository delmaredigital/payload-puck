/** Finding and changing blocks in page data. Shared with the browser: no server code here. */
import type { Data } from '@puckeditor/core'
import { isBlockHidden } from '../visibility/core.js'

type Props = Record<string, unknown>
const isRecord = (value: unknown): value is Props => !!value && typeof value === 'object' && !Array.isArray(value)

/** Whether a block of one of these types is anywhere in the page. */
export function hasBlock(value: unknown, types: readonly string[]): boolean {
  if (!value || typeof value !== 'object') return false
  return ('type' in value && types.includes(value.type as string)) || Object.values(value).some((item) => hasBlock(item, types))
}

/**
 * Changes the props of every block of one type, wherever it is in the page.
 * Returns a copy. Hidden blocks, and blocks inside them, stay as they are:
 * nobody sees them.
 *
 * `change` runs for all blocks at once. To read everything with one query,
 * collect what you need with `walkShownBlocks` first.
 */
export async function mapBlocks<T extends Data>(
  data: T,
  type: string,
  change: (props: Props & { id: string }) => Props | Promise<Props>,
): Promise<T> {
  const visit = async (value: unknown): Promise<unknown> => {
    if (Array.isArray(value)) return Promise.all(value.map(visit))
    if (!isRecord(value)) return value
    const isBlock = typeof value.type === 'string' && isRecord(value.props)
    if (isBlock && isBlockHidden(value)) return value
    const copy = Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await visit(item)])))
    // The blocks inside go first, so what `change` adds is never taken for a block.
    return isBlock && value.type === type ? { ...copy, props: await change(copy.props) } : copy
  }
  return await visit(data) as T
}
