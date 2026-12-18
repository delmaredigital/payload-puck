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
 *
 * The button sits in a cell of its own after the records, as one more item of
 * the layout. As `text` the cell is just the button; as `card` it holds an
 * invisible copy of the next record, so it is as large as a record's cell
 * would be, with the button in its middle.
 */

import { Children, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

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
  /** The button's classes, see `moreButtonClasses`. */
  buttonClassName?: string
  /** `text`: the button at its own size; `card` (default): as large as a record. */
  more?: 'text' | 'card'
}

/** The button's cell: the invisible record and the button on top of each other. */
const CELL_STYLE: CSSProperties = { display: 'grid' }
/** As text: only as large as the button, at the start of its place. */
const TEXT_CELL_STYLE: CSSProperties = { justifySelf: 'start', alignSelf: 'start' }
const GHOST_STYLE: CSSProperties = { gridArea: '1 / 1', visibility: 'hidden', minWidth: 0 }
const BUTTON_STYLE: CSSProperties = { gridArea: '1 / 1', placeSelf: 'center' }

export function LoopList({ children, random = false, step = 0, moreText = 'Show more', more = 'card', buttonClassName = 'puck-loop-more' }: LoopListProps) {
  const items = Children.toArray(children)
  const count = items.length
  const [order, setOrder] = useState<number[] | null>(null)
  const [shown, setShown] = useState(step > 0 ? step : count)
  const button = useRef<HTMLButtonElement>(null)
  const clicked = useRef(false)

  // The cell moves behind the new records; keep the keyboard on its button.
  useEffect(() => {
    if (!clicked.current) return
    clicked.current = false
    button.current?.focus({ preventScroll: true })
  }, [shown])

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
        <div key="more" className={`puck-loop-more-cell puck-loop-more-cell--${more}`} style={more === 'card' ? CELL_STYLE : TEXT_CELL_STYLE}>
          {more === 'card' ? (
            <div className="puck-loop-more-size" style={GHOST_STYLE} aria-hidden="true" inert>
              {ordered[shown]}
            </div>
          ) : null}
          <button
            ref={button}
            type="button"
            className={buttonClassName}
            style={more === 'card' ? BUTTON_STYLE : undefined}
            onClick={() => {
              clicked.current = true
              setShown((current) => current + step)
            }}
          >
            {moreText}
          </button>
        </div>
      ) : null}
    </>
  )
}
