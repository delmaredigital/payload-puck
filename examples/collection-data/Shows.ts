import type { CollectionConfig } from 'payload'

// This example uses the users collection for staff accounts.
const isStaff = (user: { collection?: string } | null | undefined) => user?.collection === 'users'

export const Stages: CollectionConfig = {
  slug: 'stages',
  admin: { useAsTitle: 'name' },
  access: {
    read: () => true,
    create: ({ req }) => isStaff(req.user),
    update: ({ req }) => isStaff(req.user),
    delete: ({ req }) => isStaff(req.user),
  },
  fields: [{ name: 'name', type: 'text', required: true }],
}

export const Shows: CollectionConfig = {
  slug: 'shows',
  admin: { useAsTitle: 'title' },
  versions: { drafts: true },
  access: {
    read: ({ req }) => isStaff(req.user) || { _status: { equals: 'published' } },
    create: ({ req }) => isStaff(req.user),
    update: ({ req }) => isStaff(req.user),
    delete: ({ req }) => isStaff(req.user),
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'startsAt', type: 'date', required: true, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    { name: 'venue', type: 'text' },
    { name: 'stage', type: 'relationship', relationTo: 'stages' },
    { name: 'image', type: 'upload', relationTo: 'media' },
    // This field is private even on published shows.
    { name: 'notes', type: 'textarea', access: { read: ({ req }) => isStaff(req.user) } },
  ],
}
