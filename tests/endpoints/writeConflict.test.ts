/**
 * MongoDB does not let a second writer wait: it undoes that one's transaction with an error.
 * Whoever saved must read that nothing was saved, not that the server is broken.
 */

import { NextRequest } from 'next/server'
import { buildConfig, getPayload, type Payload, type SanitizedConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createPuckApiRoutesVersions, createPuckApiRoutesWithId } from '../../src/api/index.js'
import { createDeleteHandler, createRestoreHandler, createUpdateHandler } from '../../src/endpoints/index.js'
import { createPuckPlugin } from '../../src/plugin/index.js'
import { localRequest } from '../../src/utils/localRequest.js'
import { writeConflictResponse } from '../../src/utils/payloadErrors.js'
import { testDatabase } from '../database.js'

let config: SanitizedConfig
let payload: Payload
let user: Record<string, unknown>
let id: string
let versionId: unknown

beforeAll(async () => {
  config = await buildConfig({
    secret: 'write-conflict-secret', telemetry: false, typescript: { autoGenerate: false }, db: await testDatabase(),
    collections: [{ slug: 'users', auth: true, fields: [] }, { slug: 'media', fields: [{ name: 'alt', type: 'text' }] }],
    plugins: [createPuckPlugin()],
  } as never)
  payload = await getPayload({ config })
  user = { ...(await payload.create({ collection: 'users', overrideAccess: true, data: { email: 'a@example.test', password: 'a-long-password' } as never })), collection: 'users' }
  const page = await payload.create({ collection: 'pages', overrideAccess: true, data: { title: 'Page', slug: 'page', _status: 'published' } as never })
  id = String(page.id)
  versionId = (await payload.findVersions({ collection: 'pages', overrideAccess: true })).docs[0].id
}, 60_000)

afterAll(() => payload?.destroy())
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

const collections = ['pages']
const endpoint = (handler: ReturnType<typeof createUpdateHandler>, body: object = {}) => async () =>
  handler(Object.assign(await localRequest(payload, { user }), { routeParams: { collection: 'pages', id }, query: {}, json: async () => body }) as never)
const settings = () => ({ collection: 'pages', payloadConfig: Promise.resolve(config), auth: { authenticate: async () => ({ authenticated: true, user }) } }) as never
const factory = (handler: () => (request: NextRequest, context: never) => Promise<Response>, method: string, body: object = {}) => async () =>
  handler()(new NextRequest('http://localhost/x', { method, ...(method !== 'DELETE' && { body: JSON.stringify(body) }) }), { params: Promise.resolve({ id }) } as never)

const conflict = Object.assign(new Error('Caused by :: Write conflict during plan execution'), { name: 'MongoServerError', code: 112 })

it.each([
  ['endpoint, saving', endpoint(createUpdateHandler({ collections }), { title: 'New', _status: 'published' })],
  ['endpoint, unpublishing', endpoint(createUpdateHandler({ collections }), { unpublish: true })],
  ['endpoint, restoring', endpoint(createRestoreHandler({ collections }), { get versionId() { return versionId } })],
  ['endpoint, deleting', endpoint(createDeleteHandler({ collections }))],
  ['factory, saving', factory(() => createPuckApiRoutesWithId(settings()).PATCH as never, 'PATCH', { title: 'New', status: 'published' })],
  ['factory, unpublishing', factory(() => createPuckApiRoutesWithId(settings()).PATCH as never, 'PATCH', { unpublish: true })],
  ['factory, restoring', factory(() => createPuckApiRoutesVersions(settings()).POST as never, 'POST', { get versionId() { return versionId } })],
  ['factory, deleting', factory(() => createPuckApiRoutesWithId(settings()).DELETE as never, 'DELETE')],
])('answers 409 and says that nothing was saved (%s)', async (_, send) => {
  for (const write of ['updateOne', 'deleteOne', 'createVersion', 'updateVersion', 'deleteVersions'] as const) vi.spyOn(payload.db, write).mockRejectedValue(conflict)
  const response = await send()
  expect([response.status, (await response.json()).error]).toEqual([409, expect.stringMatching(/nothing was saved/)])
})

it('knows a conflict inside the error of a SQL adapter, and nothing else', () => {
  const wrapped = (code: unknown) => new Error('Failed query', { cause: Object.assign(new Error('deadlock detected'), { code }) })
  expect(writeConflictResponse(wrapped('40P01'))?.status).toBe(409)
  for (const other of [wrapped('23505'), wrapped(undefined), new Error('x'), null, 'text', { code: 11000 }]) expect(writeConflictResponse(other)).toBe(null)
})
