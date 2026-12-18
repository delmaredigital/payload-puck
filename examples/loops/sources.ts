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
    // Orders of the site's own, offered in the Order list. One may sort by
    // several fields. A field leaves the list with `sortable: false`.
    orders: {
      venueThenDate: { label: 'Venue, then date', sort: ['venue', 'startsAt'] },
    },
    // Presets of the site's own, offered after all, upcoming and past. Editors
    // pick one by its label; they cannot write a query.
    presets: {
      mainStage: { label: 'Main Stage', where: { venue: { equals: 'Main Stage' } } },
      thisWeek: {
        label: 'This week',
        where: ({ now }) => ({
          startsAt: {
            greater_than_equal: now.toISOString(),
            less_than: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          },
        }),
      },
    },
  },
})
