// app/(frontend)/[...slug]/page.tsx, with Loops. Only the lines marked "Loops"
// differ from the plain starter.
import { notFound } from 'next/navigation'
import { draftMode, headers as getHeaders } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { PageRenderer } from '@delmaredigital/payload-puck/render'
import { resolveLoops } from '@delmaredigital/payload-puck/loops' // Loops
import type { Data as PuckData } from '@puckeditor/core'
import { renderConfig } from './render-config' // Loops

type Params = Promise<{ slug: string[] }>

export default async function Page({ params }: { params: Params }) {
  const payload = await getPayload({ config })
  const { isEnabled: preview } = await draftMode()
  // Only a preview reads as the signed-in user; the public page reads as a visitor.
  const user = preview ? (await payload.auth({ headers: await getHeaders() })).user : null

  const { docs } = await payload.find({
    collection: 'pages',
    where: { slug: { equals: (await params).slug.join('/') } },
    draft: preview,
    overrideAccess: false,
    user,
    limit: 1,
  })
  const page = docs[0]
  if (!page?.puckData) notFound()

  // Loops: fill every Loop with its records before rendering. Drafts and
  // editor-only fields only in a preview; a preview is dynamic and never cached.
  const data = await resolveLoops(page.puckData as PuckData, { payload, user, draft: preview && Boolean(user) })

  return <PageRenderer data={data} config={renderConfig} />
}
