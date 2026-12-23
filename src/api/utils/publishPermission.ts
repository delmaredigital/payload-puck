/** Who may change what visitors see, for the route factories. */

import type { Payload } from 'payload'
import { localRequest } from '../../utils/localRequest.js'
import type { AuthenticatedUser, PermissionResult, PuckApiAuthHooks } from '../types.js'
import type { AccessArgsFactory } from './access.js'
import { mayPublish } from './liveDocument.js'

/**
 * Whether this user may change a page that visitors can open: `canPublish` (or
 * `canEdit` without it) must allow it, and so must the collection's `update`
 * access for a published page.
 */
export async function mayChangeLivePage({ auth, user, payload, access, collection, id, locale }: {
  auth: PuckApiAuthHooks
  user: AuthenticatedUser
  payload: Payload
  access: AccessArgsFactory
  collection: string
  id: string
  locale?: string
}): Promise<PermissionResult> {
  const hook = auth.canPublish || auth.canEdit
  const permission = hook ? await hook(user, id) : { allowed: true }
  if (!permission.allowed) return permission

  const args = access()
  if (args.overrideAccess) return permission // dangerouslyDisableCollectionAccessControl
  const req = await localRequest(payload, { req: args.req, user: args.user, locale })
  return { allowed: await mayPublish(req, collection, id) }
}
