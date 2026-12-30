import type { PayloadRequest } from 'payload'

export const NO_STORE = { 'Cache-Control': 'private, no-store' }

export function errorResponse(status: number, message: string, more?: Record<string, unknown>) {
  return Response.json({ error: message, ...more }, { status, headers: NO_STORE })
}

/** Match Payload's admin gate, including sites with several auth collections. Undefined if the user may go on. */
export async function checkEditor(req: PayloadRequest): Promise<Response | undefined> {
  if (!req.user) return errorResponse(401, 'Unauthorized')
  const { payload, user } = req
  const admin = payload.collections[user.collection]?.config
  const args = { req, slug: user.collection } // Payload 4 also passes `slug`; Payload 3 ignores it
  if (!admin || user.collection !== payload.config.admin.user ||
      (admin.access.admin && !await admin.access.admin(args))) {
    return errorResponse(403, 'Forbidden')
  }
}
