/** Who may change what visitors see, for the route factories. */

import type { Payload } from 'payload'
import { localRequest } from '../../utils/localRequest.js'
import type { AuthenticatedUser, PermissionResult, PuckApiAuthHooks } from '../types.js'
import type { AccessArgsFactory } from './access.js'
import { collectionHasDrafts } from '../../plugin/hooks/isHomepageUnique.js'
import { mayPublish, mayUpdate } from './liveDocument.js'

/**
 * Whether this user may change a page that visitors can open: `canPublish` (or
 * `canEdit` without it) must allow it, and so must the collection's `update`
 * access for a published page.
 *
 * In a collection without drafts every page is public and every save is live, so
 * there `canEdit` and `update` access decide.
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
  const hasDrafts = collectionHasDrafts(payload.collections?.[collection]?.config)
  const hook = hasDrafts ? auth.canPublish || auth.canEdit : auth.canEdit
  // SQL databases have numeric ids; the hooks compare with the string from the URL
  const permission = hook ? await hook(user, String(id)) : { allowed: true }
  if (!permission.allowed) return permission

  const args = access()
  if (args.overrideAccess) return permission // dangerouslyDisableCollectionAccessControl
  const req = await localRequest(payload, { req: args.req, user: args.user, locale })
  return { allowed: await (hasDrafts ? mayPublish(req, collection, id) : mayUpdate(req, collection, id, {})) }
}
