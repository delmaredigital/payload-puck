// Site-defined order names cannot contain a colon. Keep existing named orders intact.
export const SAMPLE = 'random:sample'
export const SHUFFLE = 'random:shuffle'

export function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const item = copy[i]
    copy[i] = copy[j]
    copy[j] = item
  }
  return copy
}
