'use client'

/**
 * What a Loop does in the visitor's browser: a random order, and the "Show
 * more" button.
 *
 * "Random": shuffling while the page renders would freeze one order into the
 * cached HTML for everyone. So the server writes the natural order, which is
 * what search engines read and what the first browser render matches, and the
 * browser shuffles the records after it has taken over.
 *
 * "Show more": the server renders every record up to the source's cap; the
 * browser shows `step` of them and `step` more per click. So the page stays
 * one cached HTML for all visitors and needs no public endpoint. Records past
 * the cap are never loaded: raise `maxRecords` to offer more.
 */

import { Children, useEffect, useState, type CSSProperties, type ReactNode } from 'react'

export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

export interface LoopListProps {
  children: ReactNode
  /** Shuffle after mount. */
  random?: boolean
  /** Show this many, and this many more per click. `0` shows all. */
  step?: number
  /** The button's text. */
  moreText?: string
}

/** A full row of a grid, at the start of a flex line. */
const MORE_STYLE: CSSProperties = { gridColumn: '1 / -1', justifySelf: 'start', alignSelf: 'flex-start' }

export function LoopList({ children, random = false, step = 0, moreText = 'Show more' }: LoopListProps) {
  const items = Children.toArray(children)
  const count = items.length
  const [order, setOrder] = useState<number[] | null>(null)
  const [shown, setShown] = useState(step > 0 ? step : count)

  useEffect(() => {
    if (random) setOrder(shuffled(items.map((_, index) => index)))
    // Only the number of records matters: a new order per visit, not per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [random, count])

  const ordered = random && order && order.length === count ? order.map((index) => items[index]) : items
  const visible = step > 0 ? ordered.slice(0, shown) : ordered
  return (
    <>
      {visible}
      {step > 0 && shown < count ? (
        <button type="button" className="puck-loop-more" style={MORE_STYLE} onClick={() => setShown((current) => current + step)}>
          {moreText}
        </button>
      ) : null}
    </>
  )
}
