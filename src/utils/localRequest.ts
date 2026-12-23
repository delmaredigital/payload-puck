/** A complete `PayloadRequest` for code that holds only a `Payload` instance. */

import type { Payload, PayloadRequest } from 'payload'
import * as payloadExports from 'payload'

type CreateRequest = (options: Record<string, unknown>, payload: Payload) => Promise<PayloadRequest>

/** Payload 3's name and Payload 4's. Importing the one that is missing would fail to load. */
const NAMES = ['createLocalReq', 'createPayloadRequest']

/**
 * Complete `req` the way the Local API does: Payload 3 takes `payload` as the second
 * argument, Payload 4 among the options. Changes and returns the `req` it is given.
 */
export function localRequest(
  payload: Payload,
  options: { req?: unknown; user?: unknown; locale?: string; context?: Record<string, unknown> }
): Promise<PayloadRequest> {
  const available = payloadExports as unknown as Record<string, CreateRequest | undefined>
  const name = NAMES.find((name) => name in available)
  const create = name && available[name]
  if (!create) throw new Error('[payload-puck] This version of Payload is not supported: it cannot create a request.')
  return create({ ...options, payload }, payload)
}
