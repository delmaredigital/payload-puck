/** Shared declarations for both variants of a component. No editor dependencies. */
/**
 * `text`, `url` and `imageUrl` fill `{token.field}` placeholders in a string.
 * `media` fills a `{ collectionField }` selector. `richText` fills the record
 * nodes of stored rich text (HTML), and sanitizes the result.
 */
export type CollectionBindings = Readonly<Record<string, 'text' | 'url' | 'imageUrl' | 'media' | 'richText'>>

/** Stored in place of a fixed upload while editing a list template. */
export interface CollectionImage {
  collectionField: string
  url?: never
}

declare module '@puckeditor/core' {
  interface ComponentConfigExtensions {
    /** Only these props can be filled from a collection record. Dots select object fields. */
    collectionBindings?: CollectionBindings
  }
}

export const headingBindings = { text: 'text' } as const
export const textBindings = { content: 'text' } as const
export const buttonBindings = { text: 'text', link: 'url' } as const
export const imageBindings = { image: 'media', alt: 'text', link: 'url' } as const
// `image` last: what a record filled in is not searched for placeholders again
export const cardBindings = { heading: 'text', text: 'text', link: 'url', 'image.url': 'imageUrl', 'image.alt': 'text', image: 'media' } as const
export const richTextBindings = { content: 'richText' } as const
