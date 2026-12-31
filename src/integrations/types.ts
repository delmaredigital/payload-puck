import type { Config, Data } from '@puckeditor/core'
import type { CollectionSlug, DataFromCollectionSlug, PaginatedDocs, Payload, PayloadRequest, SelectType, Sort, Where } from 'payload'

/** The signed-in user. Taken from the request, because Payload 3 and 4 name the type differently. */
export type ResolveUser = NonNullable<PayloadRequest['user']>

/** The page being shown. */
export interface ResolvePage {
  collection: string
  id: string | number
}

export interface ResolveFindOptions<TSlug extends CollectionSlug> {
  collection: TSlug
  where?: Where
  sort?: Sort
  /** Default 10, as in Payload. */
  limit?: number
  page?: number
  /** `false` with `limit: 0` reads all. */
  pagination?: boolean
  select?: SelectType
  /**
   * Another of the site's languages than the page's, for example to link to a
   * page in each language it is published in. Only documents published in that
   * language come back. A site without languages ignores it.
   */
  locale?: string
}

export interface PuckResolveContext {
  /** Reads past all access rules unless you say otherwise. Use `find` for what visitors see. */
  payload: Payload
  /** The config the page is rendered with. */
  config: Config
  /** The content locale, if the site is localized and one was asked for. */
  locale?: string
  /** The page being shown, if the caller said which. */
  page?: ResolvePage
  /** Who the page is for. `null` for a visitor, also in the editor's Preview. */
  user: ResolveUser | null
  /** Whether to show drafts: only on a signed-in user's own draft view of the site. */
  draft: boolean
  /**
   * `payload.find` for whoever the page is for. It applies the collection's
   * access rules, reads in the page's language unless you ask for another, and gives a visitor published
   * documents only, also where the read rule would allow drafts. A reader who
   * may not read the collection at all gets no documents.
   *
   * Related documents stay IDs: Payload would also fill in ones that were never
   * published. Read them with another `find`.
   */
  find: <TSlug extends CollectionSlug>(options: ResolveFindOptions<TSlug>) => Promise<PaginatedDocs<DataFromCollectionSlug<TSlug>>>
  /** Reports collections whose changes affect the page. `find` does this by itself. */
  dependsOn: (...collections: string[]) => void
}

/** The server's part of an integration: it fills in blocks before a page is rendered. */
export interface PuckServerIntegration {
  /** The same name as the integration's part in the editor, if it has one. */
  name: string
  /** The blocks it fills in. Pages without any of them skip it. Without this it runs for every page. */
  blocks?: readonly string[]
  /**
   * `expand` runs before all others. For an integration that makes copies of
   * other blocks, so that each copy is filled in too. Default `fill`.
   */
  phase?: 'expand' | 'fill'
  /**
   * Returns the page to show. It is only rendered, never saved. Replace
   * whatever the page has stored in the props you fill in: page data can hold
   * anything. Runs for the published page and for the editor's Preview.
   */
  resolve(data: Data, context: PuckResolveContext): Data | Promise<Data>
}
