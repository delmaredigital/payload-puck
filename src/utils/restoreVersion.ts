import { createLocalReq, restoreVersionOperation } from 'payload'
import type { CollectionSlug, Payload, PayloadRequest } from 'payload'

/** What one Local API call runs as. The route factories mint a new object for each call, see `AccessArgsFactory` */
type AccessArgs = {
  overrideAccess: boolean
  user?: unknown
  req?: Partial<PayloadRequest>
}

/**
 * Restore a version for the editor's History. A version that is a draft (in
 * `locale`, where each language has its own status) is restored as a draft and
 * leaves the live document alone; a published version goes live.
 *
 * Not `payload.restoreVersion`: the Local API drops `draft`, and without it a
 * draft version overwrites the live document and takes the page off the site.
 */
export async function restoreVersion(
  payload: Payload,
  access: () => AccessArgs,
  { collection, id, locale }: { collection: string; id: string; locale?: string },
) {
  const localeArg = locale ? { locale } : {}

  const version = await payload.findVersionByID({
    collection: collection as CollectionSlug,
    ...access(),
    id,
    depth: 0,
    trash: true, // The restore has its own message for a trashed page
    ...localeArg,
  })
  const status = (version.version as { _status?: 'draft' | 'published' } | undefined)?._status

  const { overrideAccess, ...reqArgs } = access()
  return restoreVersionOperation({
    collection: payload.collections[collection as CollectionSlug],
    id,
    draft: status === 'draft',
    overrideAccess,
    req: await createLocalReq({ ...reqArgs, ...localeArg } as Parameters<typeof createLocalReq>[0], payload),
  })
}
