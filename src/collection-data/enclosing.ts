/**
 * The Loops a block sits inside.
 *
 * A Puck field only sees its own value, so the editor finds out which records
 * a block can show by walking the page: slots inline on the props, and legacy
 * zones keyed `<id>:<zone>`. No React; used by the field button.
 */

type Node = { type: string; props: Record<string, unknown> }

const isNode = (value: unknown): value is Node =>
  !!value &&
  typeof value === 'object' &&
  typeof (value as Node).type === 'string' &&
  !!(value as Node).props &&
  typeof (value as Node).props === 'object'

/** The `source` of each Loop around the block with `id`, outermost first. Empty when there is none. */
export function enclosingLoopSources(data: unknown, id: string, loopType = 'Loop'): string[] {
  if (!data || typeof data !== 'object' || !id) return []
  const page = data as { content?: unknown; zones?: Record<string, unknown> }
  const zones = page.zones && typeof page.zones === 'object' ? page.zones : {}

  const children = (node: Node): Node[] => {
    const found: Node[] = []
    const collect = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach((item) => (isNode(item) ? found.push(item) : collect(item)))
      else if (value && typeof value === 'object' && !isNode(value)) Object.values(value).forEach(collect)
    }
    Object.entries(node.props).forEach(([key, value]) => key !== 'rows' && collect(value))
    const prefix = `${String(node.props.id ?? '')}:`
    for (const [key, value] of Object.entries(zones)) {
      if (key.startsWith(prefix) && Array.isArray(value)) found.push(...value.filter(isNode))
    }
    return found
  }

  const search = (nodes: Node[], around: string[]): string[] | undefined => {
    for (const node of nodes) {
      if (node.props.id === id) return around
      const inside = node.type === loopType ? [...around, String(node.props.source ?? '')] : around
      const result = search(children(node), inside)
      if (result) return result
    }
    return undefined
  }

  const top = [...(Array.isArray(page.content) ? page.content.filter(isNode) : []), ...(Array.isArray(zones['root:default-zone']) ? (zones['root:default-zone'] as unknown[]).filter(isNode) : [])]
  return search(top, []) ?? []
}
