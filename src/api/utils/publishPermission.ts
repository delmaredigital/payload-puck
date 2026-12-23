/** Who may change what visitors see, for the route factories. */

import type { Payload } from 'payload'
import { localRequest } from '../../utils/localRequest.js'
import type { AuthenticatedUser, PermissionResult, PuckApiAuthHooks } from '../types.js'
import type { AccessArgsFactory } from './access.js'
import { collectionHasDrafts } from '../../plugin/hooks/isHomepageUnique.js'
import { mayPublish, mayUpdate } from './liveDocument.js'

/**
 * Whether this user may change a page that visitors can open: `canEdit` and
 * `canPublish` must allow it, and so must the collection's `update` access for a
 * published page. Set `canEditAsked` for the page in the URL, where the route has
 * asked `canEdit` already.
 *
 * In a collection without drafts every page is public and every save is live, so
 * there `canPublish` is not asked, and `update` access needs no published status.
 */
export async function mayChangeLivePage({ auth, user, payload, access, collection, id, locale, canEditAsked }: {
  auth: PuckApiAuthHooks
  user: AuthenticatedUser
  payload: Payload
  access: AccessArgsFactory
  collection: string
  id: string | number
  locale?: string
  canEditAsked?: boolean
}): Promise<PermissionResult> {
  const hasDrafts = collectionHasDrafts(payload.collections?.[collection]?.config)
  for (const hook of [!canEditAsked && auth.canEdit, hasDrafts && auth.canPublish]) {
    if (!hook) continue
    // SQL databases have numeric ids; the hooks compare with the string from the URL
    const permission = await hook(user, String(id))
    if (!permission.allowed) return permission
  }

  const args = access()
  if (args.overrideAccess) return { allowed: true } // dangerouslyDisableCollectionAccessControl
  const req = await localRequest(payload, { req: args.req, user: args.user, locale })
  return { allowed: await (hasDrafts ? mayPublish(req, collection, id) : mayUpdate(req, collection, id, {})) }
}
