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
      // Placeable, but not offered in the Order list.
      venue: { label: 'Venue', sortable: false },
      image: { label: 'Image' },
    },
    // Adds the placeholder {show.url}: the prefix followed by the record's slug,
    // e.g. "/shows/hamlet", for a button or a linked title. It only builds the
    // address; the page behind it is the site's own route, not part of Loops.
    // `slug` need not be listed in `fields`.
    link: { field: 'slug', prefix: '/shows/' },
    maxRecords: 24,
    // Orders of the site's own, offered in the Order list. One may sort by
    // several fields. A field leaves the list with `sortable: false`.
    orders: {
      dateThenTitle: { label: 'Date, then title', sort: ['startsAt', 'title'] },
    },
    // Presets: the filters editors pick by label, offered after "All", the
    // only built-in one. Editors cannot write a query. A `where` function gets
    // the time the page renders.
    presets: {
      upcoming: {
        label: 'Upcoming',
        where: ({ now }) => ({ startsAt: { greater_than_equal: now.toISOString() } }),
        sort: 'startsAt',
      },
      past: {
        label: 'Past',
        where: ({ now }) => ({ startsAt: { less_than: now.toISOString() } }),
        sort: '-startsAt',
      },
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
