# @delmaredigital/payload-puck

A PayloadCMS plugin for integrating [Puck](https://puckeditor.com) visual page builder. Build pages visually with drag-and-drop components while leveraging Payload's content management capabilities.

![The Puck editor inside the Payload admin, with a Card selected and its Style tab open](https://plugins.delmaredigital.com/images/puck/editor-style-tab.png)

<p align="center">
  <a href="https://github.com/delmaredigital/dd-starter"><img src="https://img.shields.io/badge/Starter_Template-Use_This-blue?style=for-the-badge&logo=github&logoColor=white" alt="Starter Template - Use This"></a>
</p>

<p align="center">
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fdelmaredigital%2Fdd-starter&project-name=my-payload-site&build-command=pnpm%20run%20ci&env=PAYLOAD_SECRET,BETTER_AUTH_SECRET&stores=%5B%7B%22type%22%3A%22integration%22%2C%22protocol%22%3A%22storage%22%2C%22productSlug%22%3A%22neon%22%2C%22integrationSlug%22%3A%22neon%22%7D%2C%7B%22type%22%3A%22blob%22%7D%5D"><img src="https://vercel.com/button" alt="Deploy with Vercel" height="32"></a>
</p>

**Documentation:** [plugins.delmaredigital.com/docs/puck](https://plugins.delmaredigital.com/docs/puck) · [Overview](https://plugins.delmaredigital.com/puck)

> ⚠️ **Upgrading to 0.10.x from 0.9? Breaking — requires `@puckeditor/core` 0.24.** Run `pnpm add @puckeditor/core@^0.24.3`. The built-in components now arrange their sidebar fields in General / Style / Layout tabs, and the action bar shows a drag handle (`dnd={{ enableDragHandle: false }}` on `PuckEditor` hides it). Saved page data is unchanged. 0.10.1 only raises dependency floors. **0.10.2 is a security fix — upgrade recommended:** the admin editor view now applies the collection's read access. It also makes the admin editor full-screen, and the canvas no longer inherits the admin page's CSS; list any stylesheet your preview needs in `editorStylesheets`. **0.10.3 adds `integrations`** (bundles of components, categories and editor plugins from other packages); nothing changes if you don't use them. **0.11.0 is a security fix and breaking:** anonymous callers can read published pages only (collections with drafts turned off are unaffected), so a preview that reads drafts without a signed-in user must pass one or set `access.read`; see [upgrading](https://plugins.delmaredigital.com/docs/puck/upgrading). See the [CHANGELOG](./CHANGELOG.md).
>
> Coming from an older version? The [Upgrade Guide](https://plugins.delmaredigital.com/docs/puck/upgrading) lists what each breaking or security release needs.

---

## Documentation

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/delmaredigital/payload-puck)

Covers installation, configuration, components, custom fields, theming, layouts, dark mode, page-tree integration, hybrid integration, AI integration, and more.

---

## Install

```bash
pnpm add @delmaredigital/payload-puck @puckeditor/core
```

### Requirements

| Dependency | Version |
|------------|---------|
| `node` | >= 20.9.0 |
| `@puckeditor/core` | >= 0.24.3 |
| `payload` | >= 3.69.0 |
| `@payloadcms/next` | >= 3.69.0 |
| `next` | >= 15.4.8 (see security note below) |
| `react` | >= 19.2.1 |

> **Using [`@delmaredigital/payload-better-auth`](https://github.com/delmaredigital/payload-better-auth)?** Any published version works — its auth strategy stamps `collection` on the user, which is what 0.9's access resolution needs. **0.9.0 or later is recommended:** it is the first release where the recommended `payload.auth()` wiring, combined with the request headers 0.9 now forwards into Payload, is free of side effects for API-key requests. Current is `0.11.3`, which requires Better Auth `1.7`.

> **Note:** Puck 0.21+ moved from `@measured/puck` to `@puckeditor/core`. This plugin requires the new package scope.

> **Security:** If your app uses Next.js middleware (or proxy.ts) to protect dynamic routes, use `next` >= 15.5.16 / 16.2.5 to pick up the fix for [CVE-2026-44574](https://github.com/vercel/next.js/security/advisories/GHSA-492v-c6pp-mqqv) (middleware bypass via dynamic route parameter injection). Turbopack users need >= 15.5.18 / 16.2.6.

---

## Quick Start

### 1. Add the Plugin

```typescript
// src/payload.config.ts
import { buildConfig } from 'payload'
import { createPuckPlugin } from '@delmaredigital/payload-puck/plugin'

export default buildConfig({
  plugins: [
    createPuckPlugin({
      pagesCollection: 'pages',
    }),
  ],
})
```

### 2. Provide Puck Configuration

```typescript
// app/(app)/layout.tsx
import { PuckConfigProvider } from '@delmaredigital/payload-puck/client'
import { editorConfig } from '@delmaredigital/payload-puck/config/editor'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <PuckConfigProvider config={editorConfig}>
          {children}
        </PuckConfigProvider>
      </body>
    </html>
  )
}
```

### 3. Create a Frontend Route

```typescript
// app/(frontend)/[[...slug]]/page.tsx
import { getPayload } from 'payload'
import config from '@payload-config'
import { PageRenderer } from '@delmaredigital/payload-puck/render'
import { baseConfig } from '@delmaredigital/payload-puck/config'
import { notFound } from 'next/navigation'

async function getPage(slug?: string[]) {
  const payload = await getPayload({ config })
  const slugPath = slug?.join('/') || ''
  const { docs } = await payload.find({
    collection: 'pages',
    where: {
      and: [
        { _status: { equals: 'published' } },
        slugPath
          ? { slug: { equals: slugPath } }
          : { isHomepage: { equals: true } },
      ],
    },
    limit: 1,
  })
  return docs[0] || null
}

export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params
  const page = await getPage(slug)
  if (!page) notFound()
  return <PageRenderer config={baseConfig} data={page.puckData} />
}
```

That's it! The plugin registers the editor view, API endpoints, and "Edit with Puck" buttons automatically.

Copy starter files from [GitHub](https://github.com/delmaredigital/payload-puck/tree/main/examples) or the [starter files guide](https://plugins.delmaredigital.com/docs/puck/guides/starter-files). See [examples/README.md](examples/README.md) for the file guide and setup notes. The npm package ships only `dist`; examples must be copied from GitHub or the docs. Contributors can check them against the source exports with `pnpm typecheck:examples`.

---

## Documentation

For everything else — components, custom fields, theming, layouts, dark mode, page-tree integration, hybrid integration, AI integration, advanced configuration, and the full export reference — see the [full documentation](https://plugins.delmaredigital.com/docs/puck).

---

## Integrations

An integration bundles Puck components, categories and optional editor plugins. Host components and category fields win; integrations fill missing component keys and append category names. Config helpers ignore plugins.

```tsx
// Render config
import { extendConfig, baseConfig, type PuckIntegration } from '@delmaredigital/payload-puck/config'

const integrations: readonly PuckIntegration[] = [{
  name: 'dummy',
  components: { DummyBlock: { render: () => <div>Dummy block</div> } },
  categories: { custom: { title: 'Custom', components: ['DummyBlock'] } },
}]

export const renderConfig = extendConfig({ base: baseConfig, integrations })
```

```tsx
'use client'

import { PuckConfigProvider, type PuckIntegration } from '@delmaredigital/payload-puck/client'
import { editorConfig } from '@delmaredigital/payload-puck/config/editor'
import type { ReactNode } from 'react'

const integrations: readonly PuckIntegration[] = [{
  name: 'dummy',
  components: { DummyBlock: { render: () => <div>Dummy block</div> } },
  categories: { custom: { title: 'Custom', components: ['DummyBlock'] } },
}]

export function EditorProvider({ children }: { children: ReactNode }) {
  return <PuckConfigProvider config={editorConfig} integrations={integrations}>{children}</PuckConfigProvider>
}
```

Create the integration array once at module scope: a new array per render rebuilds the editor config. `PuckEditor` also accepts `integrations` directly. Integration plugins follow prop and context plugins; named integration plugins are deduped against prop, context and earlier integration plugins. `plugins={false}` disables all plugins while integration components still apply.

The editor applies integrations without `exclude`, so to opt out of an integration's component, omit that integration from the provider or define your own component under the same key, which wins.

### Loops (experimental)

A Loop block lists records from a Payload collection. It holds the blocks that show one record and adds one copy of them per record to the layout it sits in, with no element of its own: put a Flex inside the Loop, and in a Grid every record is one cell. Blocks inside a Loop use placeholders such as `{show.title}` in text, links and rich text; an **Insert field** button under each of their text fields lists the fields. The Record Image block takes `{show.image}`; it is a temporary workaround until the core Image block can take a record's picture (a separate change to its media field), and will then be removed.

A Loop sorts by any opted-in field (on the server, before the cap) or randomly: the page is written in the natural order and the visitor's browser shuffles it, so the cached HTML stays the same. Dates come in four spellings: `{show.startsAt}`, `.weekday`, `.day` and `.time`. The site can add orders of its own, also over several fields (`orders`), and take a field out of the Order list with `sortable: false`. Fields with a read rule of their own cannot be sorted by, as the order would give their values away.

Editors pick a filter from presets: "All", the only built-in one, plus those the site defines with a Payload `where`, which may also be a function of the render time; "Upcoming" and "Past" are presets like any other. Editors cannot write a query of their own. A preset is combined with "published only" and runs with the reader's access; one that filters by a field with a read rule of its own, or a field that doesn't exist, stops Payload at start-up. A Loop whose preset was removed from the code shows nothing rather than everything.

With **Show more** on, the page holds every record up to the source's `maxRecords` and shows the Loop's maximum of them, plus a button (its text set in the editor, `Show more` by default) that shows that many more per click. The button is one more item after the records, either **as text**, at its own size, or **as a card**, a cell as large as a record's (it holds an invisible copy of the next one) with the button in its middle. The editor shows it the same way next to the Loop. Like the random order this happens in the visitor's browser, so the page stays one cached HTML; the button has the classes of a Button block of the variant chosen under **Button style** (Default, Outline, Link, ...), so it looks like the page's other buttons; a site with buttons of its own can style `.puck-loop-more` and its cell `.puck-loop-more-cell`.

Loops may sit inside each other, three deep at most (`MAX_LOOP_DEPTH`): a Loop inside three others shows no records. As every Loop multiplies the blocks inside it, all Loops of a page together may add at most a set amount (`MAX_LOOP_SIZE`, counted in copied values, a card of a few blocks being a few hundred; about a million in all); a Loop that would add more shows only the records that fit, the first Loops of the page first.

Nothing is offered by default. List each collection and field a Loop may read, once, and share it:

```ts
// loops.ts
import { defineLoopSources } from '@delmaredigital/payload-puck/loops'

export const loopSources = defineLoopSources({
  shows: {
    token: 'show',                                // {show.title}
    fields: { title: true, startsAt: true, image: true, venue: { sortable: false } },
    link: { field: 'slug', prefix: '/shows/' },   // {show.url}
    maxRecords: 24,                               // the server never returns more
    orders: {                                     // offered in the Order list, after Automatic and Random
      dateThenTitle: { label: 'Date, then title', sort: ['startsAt', 'title'] },
    },
    presets: {                                    // offered after "All"
      upcoming: { label: 'Upcoming', where: ({ now }) => ({ startsAt: { greater_than_equal: now } }), sort: 'startsAt' },
      past: { label: 'Past', where: ({ now }) => ({ startsAt: { less_than: now } }), sort: '-startsAt' },
      mainStage: { label: 'Main Stage', where: { venue: { equals: 'Main Stage' } } },
      thisWeek: {
        label: 'This week',
        where: ({ now }) => ({ startsAt: { greater_than_equal: now, less_than: addDays(now, 7) } }),
      },
    },
  },
})
```

```ts
// payload.config.ts
plugins: [createPuckPlugin({ /* ... */ }), loopsPlugin({ sources: loopSources })]

// render config
extendConfig({ base: baseConfig, integrations: [loopsPuck()] })

// editor provider ('use client', module scope)
const config = withLoopPreview(editorConfig)   // the canvas fills the Loop's blocks with the first record
const integrations = [loopsPuckEditor({ sources: loopSources /*, labels: { loop: 'Schleife' } */ })]

// page route, before <PageRenderer>
const data = await resolveLoops(page.puckData, { payload })   // a visitor: published records, public fields
```

Every query runs with `overrideAccess: false`, so the collection's and each field's read rules apply. `resolveLoops` reads as a visitor unless you pass `user`; pass the signed-in user, and `draft: true`, only for a preview that is not cached. In the editor a Loop is one element: its blocks, editable, filled with the first record it would show; the sidebar keeps the placeholders. Rich text is shown filled until you select its block, then Puck's inline editor shows the placeholders; its Insert field button adds to the end of the last paragraph. The editor's **Preview** shows every record a visitor would see, laid out as on the live page: there a Loop reads its records in the browser with `as=visitor`. The editor's endpoints, `GET /api/puck-loops/rows` (the records a Loop shows, opted-in values only; with `as=visitor` as a visitor reads them) and `GET /api/puck-loops/fields` (each source's placeholders and sort fields), answer signed-in users only, never read drafts and send `Cache-Control: private, no-store`. See [examples/loops](examples/loops).

## Showing and hiding blocks

Every block can be hidden from the live page, or only on phone, tablet or desktop, while staying editable (grayed out) in the editor. Nothing to set up. See [Showing and hiding blocks](https://plugins.delmaredigital.com/docs/puck/guides/show-hide).

## Copying and pasting blocks

Every block's action bar has Copy block. Once a block is copied, Paste after puts it right after the selected block, and Paste inside fills one of a block's slots, including an empty one. Cmd/Ctrl+C and Cmd/Ctrl+V do the same on a selected block, outside text fields. The copied block, with everything inside it, is stored unencrypted in the browser for up to 24 hours, readable through the editor by the signed-in user only, so you can paste it on another page. Signing out doesn't delete it; see the docs for when it's deleted. Turn it off with `copyPaste={false}` on `PuckEditor`. See [Copying and pasting blocks](https://plugins.delmaredigital.com/docs/puck/guides/copy-paste).

## Running experiments on slots

Use [@delmaredigital/payload-experiments](https://www.npmjs.com/package/@delmaredigital/payload-experiments) to run experiments on Puck slots through an integration.
Works with: payload-experiments ≥0.4.0 ↔ payload-puck ≥0.10.3.

## License

MIT
