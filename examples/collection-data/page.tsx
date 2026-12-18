import { notFound } from 'next/navigation'
import { draftMode, headers as getHeaders } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { PageRenderer } from '@delmaredigital/payload-puck/render'
import { resolveCollectionData } from '@delmaredigital/payload-puck/collection-data'
import type { Data as PuckData } from '@puckeditor/core'
import { renderConfig } from './render-config'

// Read fresh records on every request, including time-based presets like Upcoming.
// If you cache public pages instead, invalidate them on changes and on a timer.
export const dynamic = 'force-dynamic'

type Params = Promise<{ slug: string[] }>

export default async function Page({ params }: { params: Params }) {
  const payload = await getPayload({ config })
  const { isEnabled: preview } = await draftMode()
  // Only a preview reads as the signed-in user; the public page reads as a visitor.
  const user = preview ? (await payload.auth({ headers: await getHeaders() })).user : null

  const { docs } = await payload.find({
    collection: 'pages',
    where: { slug: { equals: (await params).slug.join('/') } },
    draft: Boolean(user),
    overrideAccess: false,
    user,
    limit: 1,
  })
  const page = docs[0]
  if (!page?.puckData) notFound()

  const data = await resolveCollectionData(page.puckData as PuckData, {
    payload,
    config: renderConfig,
    ...(user ? { preview: { user, draft: true } } : {}),
  })

  return <PageRenderer data={data} config={renderConfig} />
}
