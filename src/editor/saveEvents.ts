/**
 * Save-completed signal for code outside the editor's own component tree:
 * other plugins' editor panels, admin components, analytics.
 *
 * Every save, publish and unpublish that the built-in editor sends ends in
 * exactly one result, delivered two ways:
 *
 * - the `onSaveComplete` prop of `PuckEditor`, for a host that mounts it;
 * - a `payload-puck:save` DOM `CustomEvent` dispatched on the editor's root
 *   element (`[data-payload-puck-editor]`). It bubbles, so `window` and
 *   `document` listeners receive it too. This is the channel for code that
 *   does not mount the editor itself, such as a Puck plugin panel or the
 *   Payload admin view (`PuckEditorView`), which takes no callback props.
 *
 * An action the user cancels before anything is saved (the unpublish
 * confirmation, declining a homepage swap) produces no result.
 */

/** Name of the DOM event that carries a {@link PuckSaveResult}. */
export const PUCK_SAVE_EVENT = 'payload-puck:save'

/** Attribute that marks the editor's root element, the event's target. */
export const PUCK_EDITOR_ROOT_ATTRIBUTE = 'data-payload-puck-editor'

/**
 * What the editor sent: a draft save (header Save button or the preview
 * modal), a publish, or an unpublish (return to draft).
 */
export type PuckSaveOperation = 'save' | 'publish' | 'unpublish'

/** The outcome of one save, publish or unpublish. */
export type PuckSaveResult = {
  /** The operation that was sent. */
  operation: PuckSaveOperation
  /** The document's id (`pageId`). */
  id: string
  /**
   * The slug of the document's collection: ids repeat across collections.
   * Set by the admin editor views; `undefined` when a host mounts
   * `PuckEditor` without its `collection` prop.
   */
  collection: string | undefined
  /** The editor's API endpoint for the collection, e.g. `/api/puck/pages`. */
  apiEndpoint: string
  /**
   * The content locale the request wrote, when it sent one. Unpublish sends
   * none: it changes the document's status, not one locale's content.
   */
  locale?: string
  /**
   * The document's status after the attempt: the new one on success, the one
   * it kept on failure. `undefined` only when the editor was given no
   * `initialStatus` and nothing has succeeded yet.
   */
  status: 'draft' | 'published' | undefined
} & (
  | { ok: true; error?: undefined }
  | {
      ok: false
      /** The error message the editor shows. */
      error: string
    }
)

/** The DOM event dispatched for each {@link PuckSaveResult}. */
export type PuckSaveEvent = CustomEvent<PuckSaveResult>

declare global {
  interface WindowEventMap {
    [PUCK_SAVE_EVENT]: PuckSaveEvent
  }
  interface DocumentEventMap {
    [PUCK_SAVE_EVENT]: PuckSaveEvent
  }
  interface HTMLElementEventMap {
    [PUCK_SAVE_EVENT]: PuckSaveEvent
  }
}

/**
 * Listen for save results from every editor on the page (or only those under
 * `target`). Returns a function that stops listening.
 *
 * @example
 * ```ts
 * useEffect(() => onPuckSave((result) => {
 *   if (result.ok && result.id === pageId) recheck()
 * }), [pageId])
 * ```
 */
export function onPuckSave(
  listener: (result: PuckSaveResult) => void,
  target: EventTarget = window,
): () => void {
  const handler = (event: Event) => listener((event as PuckSaveEvent).detail)
  target.addEventListener(PUCK_SAVE_EVENT, handler)
  return () => target.removeEventListener(PUCK_SAVE_EVENT, handler)
}

/** @internal Deliver a result to the prop callback, then as a DOM event. */
export function emitPuckSaveResult(
  result: PuckSaveResult,
  root: Element | null,
  callback?: (result: PuckSaveResult) => void,
): void {
  // A throwing callback must not turn a completed save into a reported failure
  try {
    callback?.(result)
  } catch (error) {
    console.error('[payload-puck] onSaveComplete threw:', error)
  }
  const target: EventTarget | undefined = root?.isConnected ? root : typeof window !== 'undefined' ? window : undefined
  // Listener errors are reported by the browser, not thrown here
  target?.dispatchEvent(new CustomEvent(PUCK_SAVE_EVENT, { detail: result, bubbles: true }))
}
