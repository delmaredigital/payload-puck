'use client'

/**
 * "Random" order: a new order on every visit.
 *
 * Shuffling while the page renders would freeze one order into the cached HTML
 * for everyone. So the server writes the natural order, which is what search
 * engines read and what the first browser render matches, and the browser
 * shuffles the records after it has taken over.
 */

import { Children, useEffect, useState, type ReactNode } from 'react'

export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

export function LoopShuffle({ children }: { children: ReactNode }) {
  const items = Children.toArray(children)
  const [order, setOrder] = useState<number[] | null>(null)
  const count = items.length
  useEffect(() => {
    setOrder(shuffled(items.map((_, index) => index)))
    // Only the number of records matters: a new order per visit, not per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])
  if (!order || order.length !== count) return <>{items}</>
  return <>{order.map((index) => items[index])}</>
}
