import { defineLoopSources } from '@delmaredigital/payload-puck/loops'

// Which collections and fields Loops may read. Imported by the Payload config
// (which enforces it) and by the editor (which shows the placeholders).
export const loopSources = defineLoopSources({
  shows: {
    label: 'Shows',
    token: 'show',
    fields: {
      title: { label: 'Title' },
      startsAt: { label: 'Date' },
      venue: { label: 'Venue' },
      image: { label: 'Image' },
    },
    link: { field: 'slug', prefix: '/shows/' },
    dateField: 'startsAt',
    maxRecords: 24,
  },
})
