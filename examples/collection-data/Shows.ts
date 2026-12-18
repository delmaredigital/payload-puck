import type { CollectionConfig } from 'payload'

// A collection a Loop lists. Anyone may read it; drafts stay out of the page
// because Loops ask for published records themselves.
export const Shows: CollectionConfig = {
  slug: 'shows',
  admin: { useAsTitle: 'title' },
  versions: { drafts: true },
  access: {
    read: () => true,
    create: ({ req }) => Boolean(req.user),
    update: ({ req }) => Boolean(req.user),
    delete: ({ req }) => Boolean(req.user),
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'startsAt', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    { name: 'venue', type: 'text' },
    { name: 'image', type: 'upload', relationTo: 'media' },
    // Editors only: a Loop in a preview may show it, the public page never does.
    { name: 'notes', type: 'textarea', access: { read: ({ req }) => Boolean(req.user) } },
  ],
}
