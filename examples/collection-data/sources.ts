import { defineCollectionSources } from '@delmaredigital/payload-puck/collection-data'

// Import only from the Payload config. The editor requests field and preset labels.
export const collectionSources = defineCollectionSources({
  stages: { label: 'Stages', token: 'stage', fields: { name: true }, sort: 'name' },
  shows: {
    // Put a Shows list inside a Stages list to show each stage's own program.
    parent: { source: 'stages', field: 'stage' },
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
    // address; the page behind it is the site's own route, outside this integration.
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
