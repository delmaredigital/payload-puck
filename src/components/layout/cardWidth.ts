/**
 * A Card placed right in a column of a Columns or Grid block fills it. Anywhere
 * else, and with a width or alignment of its own, a Card is as wide as its text.
 *
 * The columns apply this, with one stylesheet per page: a Card only says that
 * nobody chose a width or alignment for it. Child selectors keep it to the cards
 * right in the column. Only the elements that this plugin and Puck put around a
 * block may come between them, so a card in a Flex in a column is left alone.
 */

import { VISIBILITY_WRAPPER_CLASS } from '../../visibility/css.js'

/** On an element whose blocks are the cells of a column. */
export const CELL_CLASS = 'payload-puck-cell'
/** On the outer element of a Card without a width or alignment of its own. */
export const AUTO_CARD_CLASS = 'payload-puck-card-auto'
/** On the element around a block with an entrance animation. */
export const ANIMATED_CLASS = 'payload-puck-animated'
/** On the elements around the records of a Collection List with "Show more" or a random order. */
export const LIST_ITEM_CLASS = 'payload-puck-list-item'
/** On a Collection List on the editor's canvas, which stands for its records. */
export const LIST_CANVAS_CLASS = 'payload-puck-list-canvas'

const CELL = `.${CELL_CLASS}`
/** What Puck puts around each block on the canvas */
const CANVAS_BLOCK = '[data-puck-component]'

const parents = [
  CELL,
  `${CELL} > .${LIST_ITEM_CLASS}`,
  `${CELL} > ${CANVAS_BLOCK}`,
  `${CELL} > ${CANVAS_BLOCK} > .${LIST_CANVAS_CLASS} > * > ${CANVAS_BLOCK}`,
]
  .flatMap((parent) => [parent, `${parent} > .${VISIBILITY_WRAPPER_CLASS}`])
  .flatMap((parent) => [parent, `${parent} > .${ANIMATED_CLASS}`])

const CSS = `${parents.map((parent) => `${parent} > .${AUTO_CARD_CLASS} > *`).join(',\n')} { width: 100%; }`

/** Props of the stylesheet. React puts it in the page's head once, however many columns there are. */
export const cardWidthStyle = { href: 'payload-puck-card-width', precedence: 'default', children: CSS } as const
