/** Which integrations a page went through. A second run would empty lists that are already filled. */
const finished = new WeakMap<object, Set<string>>()
export const isFinished = (data: object, name: string): boolean => finished.get(data)?.has(name) ?? false
export function markFinished<T extends object>(data: T, names: Iterable<string>): T {
  finished.set(data, new Set([...(finished.get(data) ?? []), ...names]))
  return data
}
