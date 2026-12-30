/**
 * Pages that are filled in already. Their lists have no template any more, and what they show is for one reader,
 * language and page. So they can't be filled in a second time, and that has to be said: it would leave the lists empty.
 */
const filled = new WeakSet<object>()

export function markFilled<T extends object>(data: T): T {
  filled.add(data)
  return data
}

export function refuseFilled(data: object, name: string): void {
  if (filled.has(data)) {
    throw new Error(`[payload-puck] ${name}: this page is filled in already. Pass the page as it is stored, and call only resolvePuckData(): it fills in Collection Lists too.`)
  }
}
