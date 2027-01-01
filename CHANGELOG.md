# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.20.1] - 2027-01-01

### Security

- **A request could change built-in objects of the server, without signing in.** The plugin's own endpoints for saving pages merged what a request sent before Payload checked who sent it, and a prepared request could then set properties that every object in the server process has, until the next restart. What that leads to depends on the site and its other code. This affects every site with the built-in endpoints, which is the default, from 0.6.26 to 0.20.0. No settings change, and there's no migration. Thanks to Aditay Kumar for the report. (GHSA-cw28-3crc-2hwh)

## [0.20.0] - 2026-12-31

### Added

- **One function on the server for your own blocks.** Some blocks store only a reference, such as which form or menu to show, and the server fills in the rest. A package or your site can now bring a single function for that. `resolvePuckData` runs all of them for the published page, and the editor's Preview runs the same code, so both show the same. You no longer write an endpoint and a loader for Preview. [Blocks filled in on the server](https://plugins.delmaredigital.com/docs/puck/guides/server-blocks) shows how. ([#97](https://github.com/delmaredigital/payload-puck/issues/97))
- **`find` in that function reads as the visitor does:** published documents only, with your access rules, in the language of the page. Pass `locale` to read in another one, for example to link to a page in each language it's published in.
- `createPuckPlugin` takes `renderConfig` and `serverIntegrations`. Preview uses the server once `renderConfig` is set. Without it nothing changes.
- **Collection List works with it by itself.** One call to `resolvePuckData` takes the place of `resolveCollectionData`, which stays for sites that use it.
- `PuckEditor` takes `serverPreview`, for sites that show the editor on a page of their own. The admin view sets it.
- **`preview.load` of an integration is optional.** If the server prepares Preview, keep only `loading` and `failure` for its messages.
- **`useEditorPage()` tells a block or an editor plugin which page is open**, for example so that a menu can mark it: `{ collection, id, locale }` in the editor and its Preview, `undefined` on your site. It has an import path of its own, `@delmaredigital/payload-puck/editor-page`, which brings no editor code to your site. Thanks to [@LorinMuehlebach](https://github.com/LorinMuehlebach) for this one. ([#98](https://github.com/delmaredigital/payload-puck/pull/98))

## [0.19.0] - 2026-12-29

### Added

- **Blocks that a translation doesn't have yet.** If you add a block in German, the language menu says "1 block only in Deutsch" next to French. While you edit French, **Add 1 block from Deutsch** puts it in the same place, with its German text for you to translate. What is already there stays as it is, you can undo it, and nothing is stored until you save. This works for translations that were started from the other language's content. [Blocks added later](https://plugins.delmaredigital.com/docs/puck/guides/languages#blocks-added-later) has the details. ([#92](https://github.com/delmaredigital/payload-puck/issues/92))
- `PuckEditor` and `HeaderActions` take `newBlocks`, and an entry of `languages` can have `missing`. The admin view sets them, and the answers of the plugin's own endpoints have both in `languages`.

## [0.18.0] - 2026-12-28

### Added

- **A language menu in the editor's header**, for sites with several languages and localized fields in the collection. It shows the language you're editing and opens the page in another one. For each language it says whether the page is published, has unpublished changes, is a draft, or has no content yet. The browser asks first if you have unsaved changes. [Pages in several languages](https://plugins.delmaredigital.com/docs/puck/guides/languages) also shows how to give pages their own content per language. ([#92](https://github.com/delmaredigital/payload-puck/issues/92))
- **`previewUrl` gets the language**: ``previewUrl: (page, { locale }) => `/${locale}` `` lets **View page** open an address such as `/fr/about`.
- `PuckEditor` takes `locale`, `languages` and `contentFrom`, and `HeaderActions` takes `languages`, `language`, `isUnstored` and `onLanguageChange`. The admin view sets them. If you mount the editor yourself, outside the Payload admin, pass `locale` to save in that language.
- The answers of the plugin's own endpoints to a save, publish, unpublish and restore have `languages`, which says how the page stands in each. The route factories don't send it.

### Changed

- **A language without content says so.** The editor opens it with the content of its fallback language, as before, but now tells you whose content you see. **Save** stores it for the new language, also without a change.
- **Unpublish** names the languages it takes offline.
- In a narrow window with the language menu, the header leaves out the status, which is in the menu too.

### Fixed

- **The status in the header is about the language you're editing.** It said "Unpublished changes" or "Published" for a language that was never published.
- **Restoring a version that has nothing in the language you're editing** left the old blocks on the screen, and the next save wrote them back.
- **Restoring a version** shows the page's own title and settings, as opening it does. The editor showed those stored with the blocks, which can be older or in another language, and the next save wrote them back.
- The editor ignores a language in its address that the site doesn't have.

## [0.17.0] - 2026-12-27

### Added

- **`showPreviewDarkModeToggle` in the plugin options.** `false` hides the light and dark toggle in the admin editor. Until now only `PuckEditor` itself could. ([#91](https://github.com/delmaredigital/payload-puck/issues/91))

### Changed

- **The canvas shows your site's own colors.** The editor set a white background and a text color of its own on the page, over the colors in your `editorStylesheets` and `editorCss`. Without an `editorBackground` in the layout it now sets only `.dark` or `.light` and `data-theme`. A site without dark styles looks the same in both modes, as its pages do. A site that sets a pale text color for dark mode needs a background to go with it.
- **`editorBackground` is for the layout's own mode**: dark with `editorDarkMode`, light without. When the canvas is switched to the other mode, your site's background goes first, and `editorBackground` shows only if there is none. If your site sets no text color, the text is white or dark gray, whichever can be read on it. If your site's CSS already colors the page, you can leave `editorBackground` out.
- **Preview shows the page in a frame of its own**, with your site's CSS and in the same light or dark mode as the canvas. It used to take the theme of the Payload admin, and your site's CSS also changed the admin behind it. Three things to know:
  - CSS that is only imported in the admin no longer reaches Preview. Pass it as `editorStylesheets` or `editorCss`, as the canvas already needs.
  - A block that uses `document` or `window` gets the admin's, also for a dialog it puts in `document.body`. Use `element.ownerDocument` and its `defaultView`; [the guide](https://plugins.delmaredigital.com/docs/puck/components/extending#document-and-window) shows how.
  - On a background chosen for the page itself, text has the color your site gives it, or the browser's own if there is none.
- `PreviewModal` takes `isDarkMode`, `layoutKey` and `layoutStyles`. If you render it yourself, it follows the page's layout without them.
- If no layout has the value `default`, a page set to it shows the first layout in the canvas, as it does on your site.
- **The canvas follows the page's layout** when you choose one with another `editorDarkMode`, until you use the toggle. `initialPreviewDarkMode={false}` now starts a dark layout in light mode; leave it out to follow the layout.

### Fixed

- **Dark mode in the canvas showed white text on white** for a layout without a dark `editorBackground`. ([#91](https://github.com/delmaredigital/payload-puck/issues/91))
- **Choosing another layout loads its own `editorStylesheets` and `editorCss`**, in the canvas and in Preview. The editor kept those of the layout the page had when it was opened, and did not look at `layoutKey`.
- **Settings of a layout in `PuckConfigProvider` got lost** when the plugin has a layout with the same value: its `editorStylesheets`, `editorCss`, `classes`, `maxWidth`, `wrapper` and others. The plugin's settings still go first.
- **Undo after restoring a version** went back to the page from before the restore, over the restored version.
- Preview: Tab stays inside it, and closing it puts the focus back on the button that opened it.
- The light and dark toggle no longer loads the canvas and the header again.
- A solid page background covers a gradient or picture that your site's CSS sets on `body`.
- A page background in the canvas scrolls as it does on the page. It was always fixed.

## [0.16.0] - 2026-12-24

### Added

- **The Card's picture comes from the media library.** The Card asked for a media ID and a URL. It now has the same picker as the Image block, with the alt text below it. Cards on existing pages keep their picture. In a Collection List you can also choose the image field of the record; placeholders such as `{show.image}` that you typed before keep working, and **From URL** still takes them.
- **`initialPublished` on `PuckEditor`.** It tells the editor whether visitors can open the page now. The admin editor sets it, and `PuckEditorView` from `/editor` finds it out through the plugin's routes. You only need to do something in two cases. If you mount `PuckEditor` yourself, pass `initialPublished`. If `PuckEditorView` loads pages from a route you wrote yourself, send `published` next to `doc`, or pass `initialPublished`. Otherwise a public page with a newer draft still shows as a draft there.
- **The routes that load one page also answer `published`**: whether visitors can open the page now, in any language, as far as the user may read the live page. It is always `false` for a collection without drafts, where every page is public. This applies to the plugin's endpoint and to `createPuckApiRoutesWithId`.
- **`end` in `createFieldLayout()`** names fields that end the last tab.

### Changed

- **A Card in a column fills it.** This changes existing pages. Three cards in a Columns or Grid block were each as wide as their own text; now each is as wide as its column. A Card anywhere else keeps its width, and so does one with Dimensions or an Alignment of its own. To get the old width back for a Card, choose left under **Alignment**, on its Layout tab. That control now shows no choice until you make one. The AI instructions no longer suggest left for Cards.
- **Visitors no longer see "No image".** A Card without a picture shows only its text, and an Image without a picture or an Accordion without items shows nothing. They used to show a gray box with a note for the editor, also on published pages and in emails. The editor's canvas still has the note.
- **The editor's header stays in place.** It is one line in every window from a tablet's width up, and nothing moves when you edit, save or unpublish. One status says whether the page is published and whether your changes are saved. **View page** and **Unpublish** are in the menu at the end, and the version number is gone.
- **The sidebar starts with the block's own settings.** Visibility and **Reset to defaults** were at the top of every tab. They now end the last one, also for your own blocks: without tabs they come after the other fields. The eye in a block's toolbar still hides it in one click. The older XS to XL visibility of the layout blocks and Image shows only on blocks that use it, and keeps working there.
- **Links in Preview open in a new tab**, so there is no question to answer first and unsaved changes stay in the editor. Close and View page are in a bar at the top, where they no longer cover the page. `PreviewModal` ignores its `onSave` and `isSaving` props now.
- **Plainer names.** Page Segment is Page Address, URL Slug is Full Address, and both come right after the title. In the admin, Is Homepage is Homepage, No Index is Hide from search engines, and No Follow is Tell search engines not to follow links. Editor Version is hidden in a collection without a blocks field, unless the page is marked as legacy. If you add the field yourself with `getPuckFields()`, it shows as before. Help that only repeated a label is gone.
- **History shows when each version was saved**, with its date and time, and says Published or Draft in words. The list stays in place while it loads again.
- The media picker names pictures without alt text by their file name, searches file names too, and keeps one size while it loads.
- While the editor loads you see its outline instead of a small spinner in the corner. `LoadingState` shows text only if you pass a `message`.

### Fixed

- **Visual Editor in the Pages list opened a page that does not exist.** The button in that column now opens the editor.
- **`admin.buttonLabel` and `admin.editorPathPattern` had no effect.** They work now, in the page's edit view and in the list. If you once set `editorPathPattern` to a route your site no longer has, remove it. It takes `{collection}` or `{collectionSlug}`, and `{id}`.
- **A public page with unpublished changes said Draft** when you opened it again, and could not be unpublished from the editor. It now says Unpublished changes, and Unpublish is there whenever visitors can open the page in any language.
- **Rounded corners no longer add a border.** Changing only the radius also gave the block a gray line of 1 pixel. A border now starts as None. Colors that are not set no longer look black.
- **The message after a failed save says what failed**, such as "Couldn't publish", and why. If someone else changed the page at that moment, **Try again** repeats it.
- The Y field under Transform no longer runs out of the sidebar, and Copy and Duplicate in a block's toolbar have different icons.

## [0.15.0] - 2026-12-23

### Added

- **Integrations can prepare the page for Preview.** An integration whose blocks get their data on the server can now set `preview.load`, so the editor's Preview shows those blocks as visitors see them. Several integrations can do this on one page, alongside Collection List, and each works on what the one before it returned. If one of them or a block fails, Preview says so and offers to try again; the editor and unsaved changes stay as they are. See [Integrations](https://plugins.delmaredigital.com/docs/puck/guides/integrations#showing-server-data-in-preview). Thanks to [@LorinMuehlebach](https://github.com/LorinMuehlebach) for [pointing out](https://github.com/delmaredigital/payload-puck/issues/81) that only Collection List could do this.
- **Payload 4, which is still a beta.** The same package now works on Payload 3 (3.69.0 or later) and Payload 4 (from 4.0.0-beta.15). A later beta can still change something this plugin relies on, so try it on a copy of your site first. Nothing changes on Payload 3, and nothing in this plugin's data needs to move. Before upgrading a site to 4:
  - Payload 4 checks access in the Local API by default. The plugin always stated its own, but your page routes should too: pass `overrideAccess: false` where a page is read for visitors, and `overrideAccess: true` in scripts you trust.
  - With localized fields and drafts, Payload 4 publishes each language separately. Publish in the editor publishes the language being edited, Unpublish takes the page offline in every language, and a Collection List shows a record only in the languages it is published in. The homepage setting covers all languages, so a page can only replace the homepage once it is published in every language the current homepage is published in. A version you restore covers all languages too. It goes live only if it was published in the language you are editing and in every language that is public now; otherwise it comes back as a draft.
  - Payload 4 requires Node 24 from 24.22.3, or Node 26.13.1 or later (`^24.22.3 || >=26.13.1`), and Next.js 16.4.5 or later.

  Before you move an existing site, read [Payload 4](https://plugins.delmaredigital.com/docs/puck/upgrading#payload-4). With languages and drafts, Payload's own migration turns every published page into a draft unless you copy the status first. If you use payload-page-tree, wait: 0.4.2 and earlier don't support Payload 4.

### Changed

- **A save that collides with someone else's now says so.** MongoDB with transactions refuses the second of two people who change a page at the same moment, also when one of them restores a version or replaces the homepage. The plugin answered with a server error. It now answers 409, and the editor shows that nothing was saved and to try again.
- **Payload 3 with the experimental `localizeStatus`: replacing the homepage can now be refused.** If the current homepage is published in a language the new page is not, the swap answers 400 and names the missing languages. Before, visitors in those languages were left without a homepage. The same rule applies on Payload 4.
- **Page `0` works as in Payload.** In a collection with its own number `id`, on a database that numbers its documents, a rule such as `id !== 0` was asked about the text `'0'` and allowed the page. Rules now get the number. Payload itself refuses to change or delete a page with id `0`, so the plugin's editor and routes now refuse that too. You can still read it.
- The choices under **Show Header** and **Show Footer** in the editor read Default, Show and Hide, so they fit on one line on Payload 4.

### Fixed

- **History shows the version you just saved.** The panel loaded its list once, when the editor opened. After a save or publish it still marked an older version as current and left out the new ones.

### Known limits

- On Payload 3 with MongoDB and the experimental `localizeStatus`, a version can't come back as a draft: the restore fails and nothing changes. Payload's own restore fails there in the same way. Payload 4 is not affected.
- On Payload 4 beta.15, a collection with its own number `id` in a database with UUIDs can refuse every update because a unique field is "invalid". Payload's own API does the same.

## [0.14.3] - 2026-12-23

### Security

- **A rule that refuses one page by its id now holds however the id is written.** Databases also find page `1` as `01` or `1.0`, and Postgres finds a UUID in capitals. A hook or rule that refuses `1` was asked about `01`, allowed it, and page 1 was then read or changed.

  You are affected if a hook of your route factories (`canView`, `canEdit`, `canPublish`, `canDelete`) refuses **specific** pages by comparing the id, and the collection's own access rules would allow the user. An access rule that compares the id is affected in the same way. You are not affected if you list the pages someone **may** use, or decide by role or by the page's fields. If you are affected, look through the version history of the pages you protect for changes you don't expect.

  Every route now looks up the real id first, and gives it to all hooks, rules, reads and writes. Where ids are numbers, any other way to write one answers 404.
- **Access rules get the id in the same type as from Payload's own API.** That is a number where the database numbers its documents, as Postgres and SQLite do by default. The plugin's routes gave some rules text there, so a rule such as `id !== 1` allowed page 1. It is text with UUIDs or MongoDB, also in a collection whose own `id` field is a number, and in a collection whose own `id` field is text. If a rule of yours compares the id, `String(id) !== '1'` works everywhere. Hooks of the route factories always get text.

### Fixed

Restoring a version, in sites with more than one language:

- **Restoring a version no longer removes a translation from the site.** Payload writes a version back in every language. If the French text was added after that version, restoring it from the editor's History emptied the French page, or took it offline where each language has its own status (`localizeStatus`). Now such a version comes back as a draft and the live page stays as it is. In the draft, the other languages keep the text they have now, so publishing it removes nothing either. The language you are editing shows the version exactly as it was. A version that would remove nothing still goes live at once. A translation published at the same moment as the restore is kept too. Without database transactions, which SQLite and a single MongoDB server don't use by default, there is still a very short moment in which it can be lost.

  If you restored a version from the editor on a site with several languages, open the page in the other languages. A text that is missing is still in version history. This includes text fields in groups and tabs, but not text inside array or blocks fields.

Restoring a version, in every site:

- **The homepage stays the homepage.** Restoring a version from before a page became the homepage left the site without one. Restoring a version from the time a page was the homepage failed if another page had taken over. A restore now leaves that setting alone. If you restored a version of your homepage, check that a page is still marked as homepage.
- **A hook of your site can save other pages without changing the homepage.** If an `afterChange` hook saved another page with the same `req` during a homepage swap, the check for a second homepage was skipped for that page too.
- **A version without a status comes back as a draft.** Versions saved before the collection had drafts have none, and restoring one took the page offline.

In sites with their own routes from `createPuckApiRoutesWithId`:

- **A change without a status no longer takes the page offline.** If a published page had a newer draft, a request such as `{ title: 'New' }` put that draft over the live page and took it offline. The change is now saved in the draft, the live page stays, and the answer says `_status: 'draft'`. Without a newer draft the change goes live, as before.
- **`status: 'draft'` takes one language offline where each has its own status.** It covers the language in `?locale=`, or the default language, and so does `_status: 'draft'`. Since 0.14.1 it took down every language. To take the whole page offline, send `unpublish: true`. In a collection with one status per page nothing changes: `status: 'draft'` takes the page offline.

  If you use either request, check that the pages it changed are still online.

Unpublishing:

- **Unpublish works where drafts are validated.** With `drafts: { validate: true }` on Payload before 3.90, an incomplete newest draft kept the page public and Unpublish answered with an error. If someone could not unpublish a page, it is still online: unpublish it again.
- **An unpublished homepage stays marked as homepage** where `isHomepage` is a localized field. Since 0.14.1 unpublishing cleared it. Mark the page again if it should be the homepage when you publish it.
- **A rule about a page's content is checked on the live page too.** If your `update` rule decides by content who may publish, such as "only lawyers change the legal page", someone who could save drafts was able to pass it by editing the draft first, and then unpublish the page or, through the route factories, change it. The rule must now allow it for the live page and for the newest draft.

Thanks to @0xGondarxyz for tests that cover languages with their own status and direct calls to Payload's restore.

## [0.14.2] - 2026-12-23

### Fixed

- **Restoring a draft version no longer takes the page offline.** Restoring one from the editor's History wrote it over the live page as a draft, so a published page disappeared from the site. It now comes back as a draft, and the live page stays until you publish, as in Payload's own version view. Restoring a published version still puts it live, for people who may publish. This covers the built-in endpoint and `createPuckApiRoutesVersions`. The status badge and the Unpublish button now follow the restore. Pages that went offline this way stay offline until someone publishes them. (Thanks to @0xGondarxyz.)
- **Saving from Preview keeps the language you are editing.** Following a link in the editor's Preview and choosing **Save & Navigate** saved the page without its language. Where `puckData` is localized, the text went into the default language's draft and replaced it. Preview now sends the same request as the Save button, and the save event names the language. Text already saved into the wrong language is not repaired; the earlier draft is still in version history. (Thanks to @0xGondarxyz.)

## [0.14.1] - 2026-12-23

### Fixed

- **Unpublish takes the page offline.** With the plugin's built-in endpoints, the editor's Unpublish button only saved a draft: the editor showed the page as a draft while visitors could still open it. If you unpublished a page from the editor to hide it, check whether it still opens on your site. If it does, choose Unpublish on the page's normal edit screen in the admin panel, or publish it in the editor and unpublish it there. A site with its own routes from `createPuckApiRoutesWithId` was not affected.

  Requests to `PATCH /api/puck/:collection/:id` can now send `unpublish: true`. Saving a draft with `_status: 'draft'` still leaves the live page alone.
- **Unpublish works while the newest draft is incomplete.** Payload checks the newest draft when a page goes offline, so an empty required field kept the page public. This also works on Payload 3 releases without `unpublishAllLocales`, back to 3.69.0.
- **Only people who may publish can change what visitors see.** Everyone else can still save drafts.
  - In routes from the `createPuckApiRoutes*` factories, `canPublish` is now asked before a request changes or unpublishes a published page, takes over the homepage, or creates a page as published. Before, a request without `draft: true` needed only `canEdit`, and could take a page offline by accident when it had a newer draft. For a page that is being created, `canPublish` gets an empty `pageId`.
  - The collection's own rules must allow it too. Unpublishing a page, through the built-in endpoints or the factories, needs `update` access for that page with `_status: 'published'`. In the factories, so do changing a published page and replacing the homepage. That is the rule by which the editor already showed the buttons.
  - Deleting a page still asks only `canDelete`. In a collection without drafts every save is public, so there `canEdit` still covers saving and changing the homepage, and `canPublish` is asked only when a save sets the status to published.
  - Replacing the homepage now also asks about the page that is the homepage today: `canEdit`, and `canPublish` too in a collection with drafts. Before, the hooks were asked only about the new one.
  - Restoring a version used to change the live page for anyone who could edit. People who may not publish now get the version back as a draft. The version must belong to the page in the URL.
- **Publish shows for users whose `update` rule returns a query,** such as their own pages or those of their tenant. The editor hid Publish and Unpublish from them, although they could publish.
- **Changing the homepage leaves the previous one online.** If the previous homepage had a newer draft, making another page the homepage took it offline and replaced its content with the draft's. It now stays published with its own content, and the draft stays a draft. Your collection's `afterChange` hooks run for it with the published page, so cache invalidation there keeps working. In this one case field hooks and `beforeChange` hooks see only the draft.
- **The route factories use the language of the request.** `createPuckApiRoutesWithId`, `createPuckApiRoutesVersions` and `createPuckApiRoutes` ignored `?locale=` when they saved, so publishing a translation overwrote the default language. They still ignore a language that your site does not have.
- **No text is lost to an unknown language.** Saving, publishing or restoring through the built-in endpoints with a language that your site does not have, such as `?locale=en-US` where it is `en`, reported success and dropped the translated text. It now gets a 400 that lists the languages, and changes nothing. Reading falls back to the default language, as in Payload's own API.
- **A failed homepage change no longer leaves the site without a homepage.** The route factories removed the old homepage before they saved the new one. On a database without transactions, an error in between left none. There, they now save the new one first.
- **No Unpublish where it cannot work.** In a collection without drafts every page is public. The editor no longer offers Unpublish there, and a request with `unpublish: true` gets a 400 instead of a false success.
- **A page that goes offline never becomes the homepage.** A request that unpublished a page and also made it the homepage left the site without a homepage visitors could open, or with two pages marked as one.
- **Every collection hook you pass is used.** `beforeOperation`, and a few others such as `afterError`, were ignored in `collectionOverrides.hooks`.

## [0.14.0] - 2026-12-21

### Added

- **Inline Collection Lists read as sentences.** Set **Join records with** to **Commas and “and”** or **Commas and “or”** for “Hamlet, Macbeth, and Othello”. The words follow the plugin's `locale`, so `'de-DE'` writes “Hamlet, Macbeth und Othello”. With **Show more**, “and” moves to the last record shown. **Separator** remains the default.
- **Text size and color for inline lists**, with the same options as the Text block. Unset, the list keeps the surrounding text style as before.
- **Related lists** can link through a hasMany relationship as well as a single one. A record linked to several parents, such as a show playing on two stages, appears once under each parent the visitor may read. Read rules, drafts and per-parent limits apply as before, and the rows a child list returns stay within the same capacity. Polymorphic relationships are still refused. Nothing to change in your code.

Thanks to [@LorinMuehlebach](https://github.com/LorinMuehlebach) for [hasMany parent support](https://github.com/delmaredigital/payload-puck/pull/80).

## [0.13.2] - 2026-12-19

### Added

- **[Collection List](https://plugins.delmaredigital.com/docs/puck/guides/collection-data)** can display records inline with optional links, a separator and text before and after the list. Switching layouts preserves the block template.
- Developers can raise the 100-record ceiling for archives with `limits.perList` and the source's `maxRecords`. Page and size limits scale with the list limit and can be set separately.
- A source can display one subfield of a Payload array with `item`. Choose **Line Breaks → Keep** in Text to show each value on its own line. Inline record fields in Rich Text now preserve line breaks.
- Date fields accept `dateFormats` to customize each variant with `Intl.DateTimeFormat` options.

### Fixed

- Built-in Image and Card blocks inside lists use native lazy loading so browsers can defer images hidden by **Show more**. Standalone images keep their existing behavior.

Thanks to [@LorinMuehlebach](https://github.com/LorinMuehlebach) for testing the integration on a copy of a live site and [sharing these examples](https://github.com/delmaredigital/payload-puck/pull/78#issuecomment-7868176598).

## [0.13.1] - 2026-12-18

### Added

- **Show more** reveals a [Collection List](https://plugins.delmaredigital.com/docs/puck/guides/collection-data) in batches. Editors choose the initial count, records per click, button text, style and placement. All selected records are in the initial HTML.
- **Rich Text** accepts inline record fields and whole formatted fields. Sites supply a server-side HTML converter for Payload rich text. Inline values are plain text and formatted values are sanitized.
- **Related lists** show each parent record's own children through a single relationship approved by the site. One level of nesting is supported. The editor and public page share the same selection and expansion rules.
- Editors can choose a **random selection** from a bounded pool at render time or **shuffle** the selected records in the browser on each visit.
- Public routes can use the optional `onDependencies` callback on `resolveCollectionData` to tag cached results. The [example](https://github.com/delmaredigital/payload-puck/tree/main/examples/collection-data) includes Next.js cache invalidation hooks.

Thanks to [@LorinMuehlebach](https://github.com/LorinMuehlebach) for the original ideas and implementation in [#78](https://github.com/delmaredigital/payload-puck/pull/78).

### Fixed

- Responsive layout and image blocks generate stable CSS selectors so React can hydrate the server-rendered page without rebuilding it.

## [0.13.0] - 2026-12-18

### Added

- **[Collection List (experimental)](https://plugins.delmaredigital.com/docs/puck/guides/collection-data)** lets editors design one item with existing blocks and repeat it for each matching Payload record. Editors can insert fields into text and links and select a record's image in the Image block. Preview and the published page use the same template. Published records appear in the initial HTML.
- The optional `/collection-data` integration lets developers choose sources, fields, filter presets, sort orders and record limits. Queries respect Payload access rules and the selected content locale. Use `/collection-data/config` for rendering and `/collection-data/editor` for editing. Existing sites need no configuration changes or page migrations.

Thanks to [@LorinMuehlebach](https://github.com/LorinMuehlebach) for the original design and implementation in [#78](https://github.com/delmaredigital/payload-puck/pull/78), incorporated in [#79](https://github.com/delmaredigital/payload-puck/pull/79).

### Fixed

- Preview now has an opaque background and a readable close button when used without Payload's theme styles.

## [0.12.8] - 2026-12-17

### Security

- Requires `@puckeditor/core` 0.24.3 or later. Upgrade with `pnpm add @puckeditor/core@^0.24.3`. Puck now sanitizes the HTML it shows while a rich text field loads ([GHSA-39mc-c4jc-8q4q](https://github.com/puckeditor/puck/security/advisories/GHSA-39mc-c4jc-8q4q)). The plugin still sanitizes stored rich text before passing it to Puck. No page migration is needed.

## [0.12.7] - 2026-12-09

### Changed

- Raised the minimum versions of the plugin's dependencies to their current releases (TipTap 3.35.2, `html-react-parser` 6.1.12, `lucide-react` 1.89.0, `@radix-ui/react-popover` 1.3.4, Puck AI and cloud client 0.10.1, heading analyzer 0.24.2). Nothing changes in how you use the plugin.

### Security

- The development lockfile now resolves patched versions of `cross-spawn`, `ws`, `dompurify`, `minimatch` and `glob` (CVE-2026-137199, CVE-2026-140009, CVE-2026-140391, CVE-2026-144292, CVE-2026-141514, CVE-2026-144291). None of these is a direct dependency of the plugin. Fresh installs already pick up the patched `ws` through `happy-dom`'s `^8` range.
- The build no longer uses `copyfiles`, whose pinned `glob` 7 has no fix.

## [0.12.6] - 2026-12-03

### Fixed

- In 0.12.5 the Outline, Audit and History panels became unreadable or dark when the Payload admin is in dark mode. The editor's panels are light again; dialogs and popovers still follow the admin theme.
- Outline slot rows ("Content", "Variant 1", …) use the same text color and size as block rows, so they read at full contrast instead of Puck's muted grey.
- The editor's browser tab shows the page being edited ("<page title> · Edit page", or "Untitled · Edit page") instead of "Payload - Payload".

## [0.12.5] - 2026-12-02

### Added

- **Know when the editor saves a page.** Each save, publish and unpublish the editor sends now ends in one result: the operation, the page's id and collection, its API endpoint, the content locale written, the page's status afterwards and, if it failed, the error message the editor shows. It goes to a new `onSaveComplete` prop on `PuckEditor`, and is also dispatched as a `payload-puck:save` DOM event on the editor's root element (marked `data-payload-puck-editor`) that bubbles to `window`. The event reaches code that doesn't mount the editor itself, such as an integration's plugin panel or the Payload admin view, however the site routes its API. The collection comes from a new `collection` prop on `PuckEditor`, which the admin editor views set; pass it when you mount the editor yourself, or the result's `collection` is `undefined`. `onPuckSave(listener)` subscribes and returns an unsubscribe function. `PUCK_SAVE_EVENT`, `PUCK_EDITOR_ROOT_ATTRIBUTE` and the `PuckSaveResult`, `PuckSaveOperation` and `PuckSaveEvent` types are exported from `/editor` and `/client`. An action the user cancels before anything is sent (the unpublish confirmation, a declined homepage swap) produces no result. Nothing changes for existing code.

### Fixed

- **Typing in the editor no longer loses focus, and saving no longer resets the canvas (#49).** The editor rebuilt its Puck overrides whenever the save state changed: unsaved changes, saving, saved, the page's status or a save error. Puck renders each override as a component, so each change remounted the editor's panels and canvas. The first key typed into a field after loading or saving a page landed, then focus left the field, and anything open in the canvas (an accordion, say) closed on every save. The canvas reset dates from 0.4.0; the focus loss in the sidebar started in 0.12.0, when show/hide began wrapping the editor in a `puck` override. The save state now reaches the header through context, so the overrides keep one identity. Thanks to 0xGondarxyz (#67). Nothing to change in your code.
- **The Save Failed dialog is readable in dark mode.** With Payload's admin in dark mode, the dialog showed a dark red header with near-black text above a white body. The editor gave Puck's header light colors for Payload's theme tokens but left the error colors dark, and the dialog was drawn inside that header. It now renders on the page body and follows the admin theme (dark mode gets a dark dialog), while Puck's header, which is always light, keeps the light colors it had, now including its status badges. The preview window, media picker, version history, template errors, rich-text color and size menus, and the clipboard's toast and menu were checked the same way and use the matching colors.

## [0.12.4] - 2026-11-30

### Fixed

- **Importing from `/fields` or `/components` in a server component builds again.** Since 0.10.0, `createFieldLayout` imported Puck's sidebar components, which Puck's server entry point doesn't export. A server component that imported anything from `@delmaredigital/payload-puck/fields` (a CSS helper such as `backgroundValueToCSS`, say) failed the Next.js build with `Export FieldGroup doesn't exist in target module`. The sidebar rendering now lives in a client module. Nothing to change in your code.

## [0.12.3] - 2026-11-30

### Security

- **Stored HTML in page data is sanitized before it is rendered (GHSA-p58h-gw58-8m93).** Page data is stored as JSON whose contents Payload doesn't check, so a user who may save a page could store any HTML in a rich-text value through the API, bypassing the editor, and have it run in the browser of anyone who viewed the page or opened it in the editor. Upgrade to fix it; nothing to configure, and stored pages are not rewritten (they are sanitized each time they are rendered or opened). Reported by arpitjain099. What changed:
  - **The `RichText` block** on a published page rendered its stored HTML as-is, so a stored `<script>` ran for every visitor. It now passes through an allowlist first: text formatting, headings, lists, links, images, tables, task lists, and the colors, sizes and alignment the editor produces are kept; `<script>`, `<style>`, `<iframe>`, `<object>`, `<svg>`, forms, event handlers, `id` and `name` attributes, `javascript:` and `data:` links, and CSS that positions or loads anything are removed. A link with `target="_blank"` gets `rel="noopener"`.
  - **Any block with a Puck `richtext` field**, yours included. Puck writes such a field's stored string out as raw HTML while its rich-text code loads, on the page and in the editor's canvas and sidebar, where a stored `<img onerror>` ran in the session of whoever opened the page, an admin included. `PageRenderer`, `HybridPageRenderer`, `EmailRenderer`, `renderToEmailHtml` and `PuckEditor` now sanitize every `richtext` field value (in array items, object fields, slots and the root too) before Puck sees the data, as do loading a template, restoring a version and pasting a block. **If you pass page data straight to Puck's `<Render>` or `<Puck>`, wrap it: `sanitizeRichTextData(data, config)`**, exported from `/render` and `/email`. A block of your own that renders a stored HTML string some other way (`dangerouslySetInnerHTML`, an HTML parser) should run it through `sanitizeRichTextHtml(html)`, exported from the same places.
  - **Blocks that take their element from a stored setting.** `Heading` used its stored level as the tag name, so a stored level of `script` rendered a real `<script>` on the published page. It now renders only `h1` to `h6`, and `Section`, `Container`, `Flex` and `Grid` only a layout element (`div`, `section`, `article`, `aside`, `nav`, `header`, `footer`, `main`, `ul`, `ol`). A block of your own that builds its tag from a prop should check it against a list the same way.
  - **A `richtext` value that is neither a string nor a TipTap document** (an array, say, which Puck would join and write out as HTML) is replaced with an empty string.
  - **Email.** `EmailText` wrote its stored HTML into the email as-is, and its font size and line height, the wrapper's background image, and the document's preview text, background color, font family and max width were written into raw HTML unescaped. The HTML is now sanitized (`tiptapHtmlToEmailHtml` does it), preview text is escaped, a style setting that isn't a plain CSS value falls back to its default, and `vmlBackgroundOpen` returns `''` (no Outlook background) unless the image is an http(s) or relative URL. If you passed HTML entities in `previewText`, pass the plain characters instead.
  - **Padding, margin and size values.** Responsive ones are written into a `<style>` tag, where a stored value could close its rule and add CSS for the rest of the page (not script: React escapes `</style>`). A value that would end its declaration is now left out, and a stored length is only ever a number and a known unit.
  - **Not covered:** a `richtext` field that exists only through a block's `resolveFields` (declare it in `fields` too), and content Puck's AI plugin inserts into the editor, which doesn't pass through the plugin.
  - **If a `richtext` field of yours uses TipTap extensions whose markup the allowlist removes** (a video embed's `<iframe>`, say), give that block type its own sanitizer before you upgrade: `richText: { sanitize: (html) => ... }` on the component config, next to `blockVisibility`. Otherwise that markup is missing when the page opens in the editor, and saving the page then stores it without it. `richText: { sanitize: false }` turns sanitizing off for that block type; only do that if everyone who may save a page is trusted to run script in other users' browsers. The built-in `RichText` and `EmailText` blocks always use the allowlist. The `RichTextComponentOptions` type is exported from `/render` and `/email`.
- **Development dependencies:** `happy-dom` 21.0.4 and `minimatch` 11.0.9 in the lockfile, clearing three advisories. Neither changes what the published package installs.

### Fixed

- **`EmailText` no longer writes two `style` attributes on a paragraph.** `tiptapHtmlToEmailHtml` styled each `<p>` twice, leaving a duplicate attribute that some email clients mishandle.

- **Publish and Unpublish only show for users who may publish.** The admin editor showed both buttons to everyone, so a user whose access rules allow saving drafts but not publishing got buttons that always failed (#57). The editor now asks the collection's `update` access whether this user may publish this page, the same check Payload's own admin uses, and hides both buttons if not. Nothing to configure: the buttons follow the access rules that already decide whether a publish succeeds. If the check itself fails, the buttons are hidden. For a custom editor page, `PuckEditor` takes `canPublish` (default `true`) and `HeaderActions` takes `showPublish` (default `true`).

## [0.12.2] - 2026-11-20

### Fixed

- **A block type's own `canPaste` message wins over generic slot and permission text.** Paste checks now read the copy and check every block type before asking the hooks, then check slot allow lists and the insert permission. Generic refusal text no longer doubles "block" when a label ends in that word.

## [0.12.1] - 2026-11-20

### Added

- **Copy and paste blocks.** Every block's action bar has Copy block. Once something is copied, Paste after puts it right after the selected block, and Paste inside puts it into one of the selected block's slots, including an empty one and slots inside array or object fields (a block with several slots opens a menu of them, such as "Paste into Tabs 1 › Content"). With a block selected, Cmd/Ctrl+C and Cmd/Ctrl+V do the same; in text fields, or with text selected, they copy and paste text as usual. The copied block keeps its settings, its visibility and everything inside it, as the JSON saving the page would store, and gets new ids; a block holding something JSON can't carry (a function, a React element) can't be copied, and the editor says so. A paste reaches your `onChange` as one change holding the final block, is one undo step (a block whose `resolveData` then changes it adds one more change and undo step, as with Puck's own insert), selects the pasted block, and runs its `resolveData` with the `insert` trigger, as Puck's own insert does. It is refused, with a short message saying why, when the editor has no such block type, a slot's `allow`/`disallow` list forbids it (at any depth, including the slots inside the pasted block), Puck's `insert` permission forbids it, or the copy can't be read. Copy follows Puck's `duplicate` permission and Paste inside the block's `edit` permission. Turn it off with `copyPaste={false}` on `PuckEditor`.
- **Where a copied block is stored.** The copy is stored unencrypted in the browser's localStorage for 24 hours; an expired copy is deleted the next time the editor reads it. It belongs to the signed-in Payload user: the record carries a SHA-256 hash of the user id (and of your own scope, `copyPaste={{ scope }}`, for tenants or sites), and a copy belonging to another user or scope reads as empty, so no one else can paste it through the editor. The hash keeps the id out of plain view; it is not a secret, since ids are easy to guess. Signing out does not delete the copy: Payload's Log out navigates away from the page first, so the copy stays in this browser until a different user (or, in the admin's Edit button and list, no one) opens the editor, a Puck page's edit view, or the Pages list with the Puck column showing, or until it expires; until then it sits unencrypted in browser storage. If the user signs out in another tab while one of those is open, it is deleted as soon as Payload tells that open tab the user signed out (recent Payload versions do this through their tab session sync); otherwise on that tab's next navigation or refresh. No new admin component is registered, so your import map needs no update. Without a signed-in user, or without Web Crypto's `crypto.subtle` (an admin served over plain http), the copy is kept in sessionStorage for the tab instead, keyed by a short non-secret hash of the user id so the next user in that tab doesn't see it (unless the two ids collide on that 32-bit hash, about a 1 in 4 billion chance); in memory when storage is blocked. The editor reads the signed-in user with `useAuth` from `@payloadcms/ui`; outside the admin there is no user. **A test that mocks `@payloadcms/ui` must now provide `useAuth` for `PuckEditor`, `EditWithPuckButton` and `EditWithPuckCell`** (for example `useAuth: () => ({ user: null })`), **and `useConfig` for `EditWithPuckButton` and `EditWithPuckCell`** (it may return `undefined`). The plugin's new `copyPaste` option (or your own `custom.puck.copyPaste`) turns copy and paste off in the admin editor along with the Edit button and list's clean-up (`createPuckPlugin({ copyPaste: false })`), or sets a scope (`{ copyPaste: { scope } }`). When set, the plugin also writes it to `admin.custom.puck.copyPaste` (merged into any `admin.custom` you have), the part of the config the Edit button and list can read.
- **`blockClipboard.canPaste` lets a block type refuse a paste.** Set on a component config next to `blockVisibility`, it is asked for every block the paste would land inside (nearest first, so a container can refuse something pasted anywhere beneath it), then for the pasted block's own type, with `{ block, destination: { zone, index, ancestors }, ancestor }`. Return `true` to allow, or a message to refuse; the first message stops the paste and is shown. The `CanPasteArgs`, `PasteDestination`, `PasteAncestor` and `BlockClipboardComponentOptions` types are exported from `/editor`.

### Fixed

- **Reset to defaults works on blocks inside slots, without a console warning.** It replaced the whole page to change one block, which made Puck log "`setData` is expensive", and it never found blocks nested in a slot (for example inside a Section or Columns), so Reset did nothing there. It now replaces just that block, wherever it is, as one undo step. It resets the block's settings and keeps everything inside its slots, including slots inside array and object fields (an array field that holds slots keeps its items), so resetting a Columns, Section or Container no longer empties it; it still keeps the block's visibility. Slots are read from the block type's config fields, as Puck reads them; Puck doesn't treat a slot added only by `resolveFields` as a slot, so Reset resets that prop like any other.
- **Loading a template gives its blocks new ids.** A template's blocks kept the ids they were saved with, so loading the same template twice, or into two blocks, gave the page duplicate ids.
- **The preview strips editor-only props from nested blocks too.** `editorPreviewFilter` was removed only from top-level blocks; blocks inside slots (and legacy zones) kept it. Dates, class instances, React elements and other non-plain values in props pass through unchanged.
- **`validatePuckData` and `isPuckData` check blocks nested in slots.** They checked only top-level content and legacy zones, so nested blocks with missing or duplicate ids, missing props, or (with `strictComponentTypes`) unknown types passed. Pass `config` (a new option on `validatePuckData`, a new second argument to `isPuckData`) and nested blocks are found exactly, from each block type's slot fields; with a config, a type it doesn't know is reported as unknown and nothing inside it is guessed at. Without a config they are found by shape: an array whose items all have a string `type` and at least one has a `props` object. So lists of typed values without `props` (links, rich-text nodes) are left alone, but a data list of `{ type, props }` descriptors is treated as blocks; pass a config to follow slot fields exactly. Props given as an array are now rejected, and ids in legacy zones share the duplicate-id check with the rest of the page. Legacy zone items are now checked against `allowedComponentTypes` too, so with `strictComponentTypes` an unlisted type in a zone, valid in 0.12.0, is now an error. With a `config`, a type the config doesn't have is always an error, even without `strictComponentTypes`. Error and warning messages now name the block by its path, for example `content[0].props.content[1] missing or invalid props.id`, instead of `Content item at index 0 ...`.

### Changed

- **The Hidden help text says where a Hidden block goes.** It now reads "A Hidden block stays in the editor but is left out of the page's HTML entirely," to set it apart from hiding on a screen size, which only hides the block from view.

## [0.12.0] - 2026-11-18

### Added

- **Show and hide any block.** Every block, including your own and integration blocks, gets a Visibility setting at the top of its sidebar: Shown / Hidden, plus Hide on phone, tablet or desktop (phone below 768px, tablet 768px up to 1024px, desktop 1024px and up). The action bar has a Hide block / Show block button. In the editor a hidden block stays rendered and editable, grayed out with a "Hidden" or "Hidden on phone" badge, and its Outline row is tagged. On the live page a Hidden block renders nothing (its children don't run); a block hidden on some sizes is hidden with CSS and is still in the HTML. Hidden blocks, including ones hidden only on some screen sizes, remain in the saved page data your API returns. Don't use hiding for secrets or embargoed content. Ticking all three sizes is the same as Hidden. Puck's interactive preview leaves Hidden blocks out, like the live page. Stored as `props._visibility` in a stable shape other code may read, `{ hidden?: true, hideOn?: ('phone' | 'tablet' | 'desktop')[] }`; a missing or malformed value means shown, so no migration. Per-size hiding wraps the block in a `display: contents` element; block types whose root must be a direct child of its parent (`<li>`, `<tr>`, sibling selectors) can offer Shown/Hidden only with `blockVisibility: { screenSizes: false }`. Email blocks get Shown/Hidden only. `PuckEditor`, `PageRenderer`, `HybridPageRenderer`, `EmailRenderer` and `renderToEmailHtml` apply it automatically; wrap configs passed straight to Puck's `<Render>` with `withBlockVisibility` (from `/render` or `/email`).
- **`@delmaredigital/payload-puck/visibility`.** Server-safe helpers for other code and plugins: `getBlockVisibility`, `isBlockHidden`, `isBlockHiddenOn`, `walkShownBlocks` (follows slots inside array and object fields and legacy zones; never throws), and the `SCREEN_SIZES`, `SCREEN_BREAKPOINTS` and `SCREEN_MEDIA_QUERIES` constants.
- **Flex reaches children through the per-size wrapper.** Its `min-w-0` rule for children also applies to a child hidden on some screen sizes.

### Changed

- **Outline slot labels are easier to read.** For blocks with several slots, the slot labels ("Content", "Variant 1", ...) now use the same color and size as block rows instead of Puck's muted extra-small text. Set through Puck's public `--puck-outline-zone-color-text` and `--puck-outline-zone-font-size` variables on `:where(:root)`. Your own unlayered values win; values inside a CSS cascade layer (`@layer`, e.g. Tailwind v4) don't, so set them on `body` or an element inside the editor instead. Slot labels can't be collapsed individually: Puck doesn't offer it.
- **Block `render` functions are wrapped.** In configs returned by `withBlockVisibility`, including `emailEditorConfig.components.*.render`, each block's `render` is a wrapper around the original. The same original always gets the same wrapper. Code that compares or extracts `render` functions should use the original function.
- **Reset to defaults keeps a block's visibility.**
- **`_visibility` is a reserved prop name.** A block that defines its own `_visibility` field is left without the setting and logs one warning in development.

## [0.11.0] - 2026-11-09

### Security

- **Anonymous reads no longer expose unpublished pages.** The generated pages collection previously allowed anonymous callers to read drafts through Payload's REST API (`GET /api/pages?draft=true` and `/api/pages/:id?draft=true`). Default read access now filters anonymous callers to `_status: 'published'`; authenticated users can still read all pages. Consumer `access.read` and `collectionOverrides.access.read` continue to override the default. With drafts turned off (`collectionOverrides: { versions: { drafts: false } }`) there is no `_status` field and every save is live, so anonymous reads stay allowed. **Breaking** for code that reads drafts without a signed-in user, such as a preview route calling the REST API with `draft=true`: pass the user (or `overrideAccess: true` in a trusted server route), or set `access.read`.

### Added

- **Starter example typecheck.** `pnpm typecheck:examples` checks `examples/**` against the current source entry points using paths that mirror the package exports. CI runs it on Node 20 and 24.

### Fixed

- **Starter root prop mappings preserve SEO edits.** Removed mappings to nonexistent `seo.*` fields that overrode the working `meta.*` defaults. The remaining `pageLayout` example is configured identically on the plugin and custom route so admin loading and route saving agree.
- **Plugin theme reaches the admin editor.** `createPuckPlugin({ theme })` now passes the theme to the integrated editor's existing `ThemeProvider`, including its canvas and preview. An explicitly configured plugin theme takes precedence over `PuckConfigProvider`; omitting it preserves the provider fallback. Standalone editors still use `PuckConfigProvider` or `PuckEditor`, and frontend rendering uses `ThemeProvider`.
- **Working starter files.** Replaced stale examples with the documented routes, layouts, theme and custom component. Imports use `@puckeditor/core` and public plugin exports; frontend queries require published pages; custom API authentication preserves `payloadUser` for collection access; the standalone editor includes its `/restore` route. The plugin configuration is an explicitly typed fragment to merge into an existing Payload config with its own `db` and `secret`.

### Documentation

- Documentation moved to https://plugins.delmaredigital.com/docs/puck. The GitHub Pages site now redirects there.
- The example file guide and README now direct users to copy starters from GitHub or the docs page; examples are not shipped in the npm package.
- Corrected the documented focus-ring default to `focus:ring-ring`, identified the public CTA theme helpers as utilities for custom components (unused by built-ins), fixed preset imports to use `/config/editor`, and updated the exported theme example to wrap frontend rendering in `ThemeProvider`.

## [0.10.3] - 2026-11-05

### Added

- **Integration bundles for config helpers and the editor.** `mergeConfigs` / `extendConfig`, `PuckConfigProvider` and `PuckEditor` accept `integrations` to add components, categories and optional editor plugins. Host components win, category names are appended without duplicates, and named integration plugins are deduped against prop, context and earlier integration plugins. `applyIntegrations` and the `PuckIntegration` type are exported from `/config`, `/config/editor` and `/client`. The seam exists so bundles such as `@delmaredigital/payload-experiments` 0.4.0 can add components, categories and editor plugins without the host rebuilding its config. Existing configurations work unchanged without integrations.

## [0.10.2] - 2026-10-30

### Security

- **The admin editor view now applies the collection's read access.** `/admin/puck-editor/:collection/:id` read the page's draft through the Local API without an access posture, and the Local API defaults to `overrideAccess: true`. Any signed-in admin user could open the editor for a page the collection's `read` access denies them and see its draft content. Saving was never affected, because the save endpoints already enforce access. The view now reads as the signed-in user (`req`, `overrideAccess: false`), as does its read of the AI prompts collection. The static access-control guard now also covers `src/views`, and `.tsx` files.

### Changed

- **The admin editor is full-screen.** `/admin/puck-editor/:collection/:id` no longer renders inside Payload's `DefaultTemplate` (nav and header). Puck lays out its panels and auto-zooms the canvas against the space it's given. Inside the admin chrome that space was too narrow, so the canvas zoomed far below 100% and the component action bar, which Puck keeps at a constant screen size, came out oversized and clipped behind the left panel. The editor now fills the viewport (`100dvh`). It stays under `/admin`, so Payload's session and access handling are unchanged, and the editor's **Back** button returns to the document. "Edit with Puck" links need no changes.
- **The canvas no longer inherits the admin page's CSS.** Puck mirrors every host-page stylesheet, plus the host `<html>`/`<body>` attributes, into the canvas iframe by default. In Payload admin that put the admin CSS, its `data-theme`, and the editor's dark-mode overrides into the page preview. The editor now passes `iframe={{ syncHostStyles: false }}`, so the canvas gets exactly your `editorStylesheets` and `editorCss`. **If your preview was relying on a stylesheet loaded into the admin page rather than listed in `editorStylesheets`, add it there.**

### Fixed

- **Editor dark-mode detection follows Payload's theme setting.** `useDarkMode` (and so `DarkModeStyles`) now reads Payload's `data-theme` attribute, so choosing dark or light in Payload's account settings is honoured even when it differs from the OS preference. Previously only a `.dark` class or the OS preference counted. `DarkModeSource` gains an `'attribute'` value.

## [0.10.1] - 2026-10-29

### Changed

- **Dependency floors raised:** `@tiptap/*` `^3.31.3` → `^3.32.1` and `lucide-react` `^1.39.0` → `^1.64.0`, so installs pick up the current releases of the editor's bundled dependencies. Peer ranges are unchanged (`payload` and `@payloadcms/*` stay `>=3.69.0`, `@puckeditor/core` `>=0.24.0`).
- **Dev dependencies refreshed** (`payload` / `@payloadcms/*` 3.92, `vitest` / `@vitest/coverage-v8` 4.1.12, `@swc/core`, `@types/node`), covering Dependabot #44–#47. TypeScript stays on 5.9 (#41); the 7.0 rewrite will be evaluated on its own, since it generates the published declarations.

## [0.10.0] - 2026-10-29

### Breaking

- **`@puckeditor/core` peer dependency floor raised from `>=0.23.0` to `>=0.24.0`.** The built-in components now lay out their sidebar fields with Puck 0.24's `FieldTab` and `FieldGroup`, which don't exist in 0.23. The bundled `@puckeditor/plugin-heading-analyzer` moves to `^0.24.0` in lockstep. **To upgrade:** `pnpm add @puckeditor/core@^0.24.0`. See the [Puck 0.24 release notes](https://puckeditor.com/blog/puck-024).

### Added

- **Tabbed sidebar for the built-in components.** Fields are split into **General**, **Style** and **Layout** tabs, with the reset button pinned above them; Section also groups its outer box and content area. Every component uses the same tab names, so the open tab stays put as you select different components. Spacer is left as-is, having only three fields. Only the editor sidebar changes: props, saved page data and rendering are untouched, so no migration is needed.
- **`createFieldLayout()`** (from `@delmaredigital/payload-puck/fields`) builds a Puck `renderFields` function from a declarative tabs-and-groups layout, for your own components. Fields the layout doesn't mention are added to the first tab instead of being hidden, so extending a built-in component with extra fields keeps them visible.
- **Drag handle in the component action bar, on by default.** Moving components in deeply nested layouts (Section → Flex → Columns) no longer means hunting for a clickable edge. `PuckEditor` takes a new `dnd` prop, passed to Puck's own; use `dnd={{ enableDragHandle: false }}` to turn the handle off.

### Changed

- **AnimationField and TransformField use Puck's `FieldGroup`** for their collapsible sections (Intensity, Transform Origin, Easing, Scroll Trigger, 3D Transforms) instead of hand-rolled toggles, so they match the native sidebar. Animation sections now remember whether they're open while you switch between components.

## [0.9.6] - 2026-10-20

### Fixed

- **Undo after moving or duplicating a block reverts it again.** `<Puck>` received a new `iframe` object on every render, and the editor re-renders when a document first becomes dirty. That re-ran Puck's canvas viewport effect, which, while undo history holds a single entry, overwrites that entry with the current state, so the "initial" entry already held the change and undo restored it. The config is now a module constant with a stable reference. Thanks to @georgisoft2020 (#48).

## [0.9.5] - 2026-10-08

### Fixed

- **Publishing a draft that is marked as homepage is checked for uniqueness again.** 0.9.4 let draft saves set `isHomepage` without a conflict, but the uniqueness hook still skipped any page whose previous state "was already the homepage", and Payload hands the hook the latest *version*, which is that draft. Publishing it therefore skipped the check, never offered the swap, and left two published homepages. The shortcut is gone: the hook always looks for *other* homepages, which a page that really is the only homepage passes.
- **Live writes with no `_status` are checked again.** 0.9.4's draft exemption also covered saves with no `_status` on a drafts-enabled collection, but those are live writes (Local API, or REST without `?draft=true`) and could create a second published homepage. The exemption now applies only to `_status: 'draft'`, which Payload sets on every draft-only save.

  **Action:** upgrade from 0.9.4. If a site saw a draft homepage published on 0.9.4, check for more than one page with `isHomepage` set and unset the extra. Earlier versions are not affected by these two issues.

## [0.9.4] - 2026-10-08

### Fixed

- **Saving a draft no longer changes the live homepage.** Marking a draft as the homepage made the uniqueness hook prompt for a swap on every draft save, and accepting it unset the current homepage immediately, even though the draft stayed unpublished, which left the site with no live homepage until it was. On a drafts-enabled collection, the hook now skips draft saves (Payload leaves the live document untouched on them), and the swap runs only when the page is published, which is when the editor now offers it. Applies to the built-in `/api/puck/*` endpoint, `createPuckApiRoutesWithId`, and Payload's own admin. Collections without drafts are unchanged: every save there is live, so the check and swap still apply on each one.

### Security

- **Raised dependency floors so installs resolve patched transitive packages.** `@tiptap/*` `^3.31.0` → `^3.31.3`, which requires `prosemirror-view` `^1.42.3` (XSS in paste handling). `@puckeditor/plugin-ai` `^0.8.2` → `^0.8.3`; current releases of the AI SDK it depends on have moved from `undici` 5 to the patched 6.28 line and no longer pull in `@fastify/busboy`. Compiled JavaScript and declaration output are byte-identical to 0.9.3.

  **Action:** none. If your own lockfile predates these releases, `pnpm update @tiptap/pm prosemirror-view ai` (or your package manager's equivalent) picks up the fixes without waiting on this release.

  **Still open upstream:** `uuid@3` arrives through `@puckeditor/plugin-ai` → `qler`, whose latest release still requires `uuid@^3`. The advisory concerns `v3`/`v5`/`v6` with a caller-supplied buffer. `undici@7.29.0` is pinned exactly by `payload` itself (including the latest, 3.90.2), so it is present in every Payload app regardless of this plugin; it is overridden here only for this repository's own dev environment.

### Changed

- **Dev dependencies refreshed** (`next` 16.4.0, `vitest` / `@vitest/coverage-v8` 4.1.11, `@swc/core`, `@types/*`), clearing this repository's development-only alerts. TypeScript stays on 5.9; the 7.0 rewrite will be evaluated on its own, since it generates the published declarations.
- **Dependabot groups take only minor and patch updates,** so a major version arrives as its own PR.

## [0.9.3] - 2026-10-08

### Security

- **The homepage swap on the built-in update endpoint is now authorized before it changes anything ([GHSA-cphw-vvv5-c8p7](https://github.com/delmaredigital/payload-puck/security/advisories/GHSA-cphw-vvv5-c8p7)).** For `PATCH /api/puck/:collection/:id` with `swapHomepage: true` and `isHomepage: true`, the handler unset the current homepage, a deliberate `overrideAccess: true` write made without the caller's `req`, *before* the target page's own update was checked against collection access. A user who could read pages but not edit the target could therefore clear the site's homepage: their update was rejected, but the unset had already committed, outside any transaction.

  The target page's update now runs first, under the caller's access control. Only once it succeeds are other homepages unset, inside the same transaction, so a failure in either step rolls back both. The previous-homepage lookup now also finds pages the editor cannot read, so a swap can no longer leave two homepages. `swapHomepage` now only bypasses the uniqueness check when `isHomepage: true` is also sent. Regression tests pin all four behaviours.

  **Who can swap the homepage** is unchanged: anyone allowed to set `isHomepage` on a page they can edit. **Not affected:** the standalone `createPuckApiRoutesWithId` factory, which already ran both writes under the caller's access.

  **Action:** upgrade. No configuration changes.

### Changed

- **Dev dependencies: `payload`, `@payloadcms/next` and `@payloadcms/ui` 3.88.0 → 3.90.0, `next` 16.3.0 → 16.3.3.** Dev-only; the published package is unaffected and peer floors are unchanged.
- **pnpm is pinned via `packageManager` (`pnpm@10.9.0`).** Dependabot was regenerating `pnpm-lock.yaml` with a newer pnpm that dropped the `overrides` block, failing every dependency PR at install. CI and publish now read the same pin.

## [0.9.2] - 2026-09-09

### Fixed

- **`collectionOverrides` no longer clobbers the generated pages collection's merged `access`, `admin`, `hooks` and `versions`.** `generatePagesCollection()` merged each of those carefully and then ended with a shallow `...collectionOverrides` spread, so passing `collectionOverrides: { access: { readVersions } }` replaced the entire access object and silently handed `read`/`create`/`update`/`delete` back to Payload's defaults, ignoring whatever you passed via `access`. The same applied to partial `admin` and `versions` overrides (a `versions: { maxPerDoc }` override dropped `drafts: true`). Only keys not merged explicitly are now spread verbatim. Regression tests pin all four.

### Added

- **`access.readVersions`** on the plugin options, so version-history access can be restricted without reaching for `collectionOverrides`. Unset, Payload's default applies as before.

## [0.9.1] - 2026-09-09

### Changed

- **Runtime dependencies refreshed: the `@tiptap/*` family 3.29.2 → 3.31.0, `lucide-react` 1.30.0 → 1.39.0, `@radix-ui/react-popover` 1.1.15 → 1.1.23.** These change what consumers install, unlike the dev bumps below. Declaration output is byte-identical, so no public type surface moved, and the dependency contract tests pass: every Lucide icon imported across `src/` still resolves, and rendered SVG defaults are unchanged (24×24, `viewBox="0 0 24 24"`, `stroke-width="2"`, `currentColor`, `aria-hidden`). Declared floors were raised to match.

- **Dev dependencies: `payload`, `@payloadcms/next` and `@payloadcms/ui` 3.87.1 → 3.88.0.** Dev-only; declaration output verified byte-identical, so the published package is unaffected. The peer floor stays `>=3.69.0`.

  Checked explicitly against 3.88.0 because 0.9.0's access control depends on Payload internals: `createLocalReq` still threads the `user` option onto `req.user` (and still silently defaults a missing `collection`), still honours `headers` from a passed `req`, and all seven Local API operations still accept `overrideAccess`, `user` and `req`. This is also the version the GHSA-957g-hmmp-rchg reporter demonstrated against.

### Security

- **The generated pages collection no longer defaults to allow-all write access.** `createPuckPlugin()` filled any `access` function you did not pass with `() => true`, so a consumer who passed no `access` at all (the Quick Start, and the dd-starter template until today) shipped a `pages` collection that **anonymous** REST and GraphQL callers could create, update and delete. The `/api/puck/*` endpoints correctly enforced collection access since 0.6.23, which meant they enforced a rule that allowed everyone.

  `read` still defaults to public so the frontend can render published pages anonymously. `create`, `update` and `delete` now default to `({ req }) => Boolean(req.user)`, matching the `puck-templates` collection. Any `access` function you pass explicitly, and anything in `collectionOverrides.access`, still wins.

  **Action:** none if you already pass `access`. If you relied on the default, review it now: authenticated-but-untrusted users (public sign-up, for example) can still write pages, so pass role-aware functions such as `update: ({ req }) => req.user?.role === 'admin'`.

- **Cleared 45 of 53 Dependabot alerts** via `pnpm.overrides`, pinning 13 transitive packages to their patched versions: `brace-expansion` (both major lines), `dompurify`, `fast-uri`, `happy-dom`, `immutable`, `js-yaml`, `linkify-it`, `markdown-it`, `nanoid`, `piscina`, `postcss` and `ws`. All are same-major bumps with no API surface change. Declaration output verified byte-identical to the 0.9.0 build, so the published package is unaffected.

  **Two remain open, deliberately.** `undici@5.29.0` (7 alerts) and `uuid@3.4.0` (1) arrive through `@puckeditor/plugin-ai` → `ai` → `@ai-sdk/provider-utils`, and → `qler` respectively. `@puckeditor/plugin-ai` is already at its latest published version (`0.8.2`), so there is no bump available to us.

  They are **not** suppressed, for two reasons. `pnpm.overrides` applies only to this workspace, so forcing them would clear the alert here without protecting anyone installing this package — the exposure is real and the alert is accurate. And both would require multi-major jumps (`undici` 5 → 6+, `uuid` 3 → 11+, across a documented API break) that nothing in this repo's test suite exercises, so a green build would be no evidence of safety. These need an upstream fix in `@puckeditor/plugin-ai`'s dependency tree.

## [0.9.0] - 2026-09-01

### Security

- **Breaking: the standalone Next.js route factories in `src/api/` now enforce Payload collection access control ([GHSA-957g-hmmp-rchg](https://github.com/delmaredigital/payload-puck/security/advisories/GHSA-957g-hmmp-rchg)).** `createPuckApiRoutes`, `createPuckApiRoutesWithId` and `createPuckApiRoutesVersions` called Payload's Local API with its default `overrideAccess: true` across all eleven sinks, so collection and field `access` rules were never evaluated. CVE-2026-39397 (fixed in 0.6.23) hardened `src/endpoints/index.ts` but left these three files untouched, and the advisory for it wrongly stated they "had their own authentication checks" — they authenticate, which is not authorization.

  Any caller the integrator's `authenticate` hook accepted could read full version history including unpublished drafts, restore arbitrary versions over live content, publish arbitrary content, and — where the optional `canDelete`/`canCreate` hooks were omitted, as the type documentation permitted — create and delete published pages.

  **To upgrade:** build `authenticate` on `payload.auth({ headers: request.headers })`. That runs whatever auth strategies your Payload config registers — Better Auth, Clerk, custom strategies — and returns a real Payload user, which is detected automatically. This is the recommended wiring for *every* auth system, not just Payload's own.

  Do **not** return your auth library's session user (`auth.api.getSession()`, `getServerSession()`, a decoded JWT): those carry no `collection` and the routes now fail closed on them. And do not map one back by email — a bare collection row silently drops the fields an auth strategy decorates onto the user. With `payload-better-auth` that means losing `activeOrganizationId`, `organizationRole`, `apiKeyScopes` and `oauthScopes`, so an API-key caller can be judged as an ordinary session. The `toPayloadUser` hook remains for callers that genuinely have no Payload user; whatever it returns *is* the principal access control evaluates.

  **Better Auth compatibility:** any published `@delmaredigital/payload-better-auth` works — its strategy stamps `collection` on the user, which is what the resolution needs. `0.9.0` or later is recommended: it is the first release where this wiring, combined with the headers 0.9 forwards into Payload, is side-effect free for API-key requests. Current is `0.11.3` (requires Better Auth `1.7`).

  Routes **fail closed**: if the Payload user cannot be determined the request returns `500` / `PUCK_ACCESS_MISCONFIGURED` and performs no database operation, with the remediation in the server log. It never silently downgrades to anonymous and never silently skips authorization. `dangerouslyDisableCollectionAccessControl: true` restores the old behaviour as an emergency rollback and warns once per factory.

- **The AI context and prompts endpoints now enforce collection access control ([GHSA-rrx7-m589-5wfq](https://github.com/delmaredigital/payload-puck/security/advisories/GHSA-rrx7-m589-5wfq)).** The eight handlers in `src/endpoints/context.ts` and `src/endpoints/prompts.ts` gated only on `if (!req.user)` and then called the Local API without `req` or `overrideAccess: false`, contradicting the invariant documented at the top of `src/endpoints/index.ts`. Because entries from both collections are concatenated into the AI system prompt, any authenticated user — including one from an unrelated auth-enabled collection, such as a front-end `customers` collection — could tamper with the prompts used by trusted editors, and defeat any hardening a deployer had applied to those collections' `access` rules.

- **Breaking: `createPromptApiRoutes` / `createPromptApiRoutesWithId` now enforce collection access control.** A *fourth* route factory, exported from `@delmaredigital/payload-puck/ai` and named in neither advisory, had the identical defect across all four sinks — with a weaker gate than the others, since it checked only `authResult.authenticated` and never `authResult.user`, and exposes no `canX` hooks at all. It now uses the same resolver, requires a user, and accepts the same `toPayloadUser` / `dangerouslyDisableCollectionAccessControl` configuration. Found by the static guard added in this release, not by either report.

- **AI tools now read as the operator.** The `queryCollection`, `searchMedia`, `findPages` and `get<Global>` tools in `src/ai/tools/index.ts` queried Payload unfiltered, so a low-privilege editor could have the model read documents they cannot access and echo the content back through generated page output. They now pass `overrideAccess: false` and the invoking user. `AiToolContext` already declared `user` and the endpoint already populated it — the tools simply never used it.

- **`src/plugin/hooks/isHomepageUnique.ts` states its posture explicitly.** Its two sinks keep `overrideAccess: true`, which is correct: the hook runs inside an already-authorized operation and enforces a global "only one homepage" invariant. Access-controlling it would let a user create a second homepage merely because they cannot see the first. Previously this rested on Payload's default, making it indistinguishable from the bugs above.

- **`endpoints/ai.ts` marks its one deliberate `overrideAccess: true`.** The read that assembles the AI system prompt is intentionally trusted and unfiltered — the prompt must not vary with each operator's read permissions — but it previously rested on Payload's default, which is indistinguishable from the bug above. It now states its posture explicitly, so every sink in the request path is auditable.

### Fixed

- **Request headers now reach access rules.** The route factories forward the original request headers into every Payload operation. `createLocalReq` substitutes an empty `Headers` when none is passed, so an access rule that inspects them — an API-key scope check cannot see its own key otherwise — would silently misjudge the request; for an API-key caller that can fail **open**, treating a zero-scope key as a full session. Each operation receives its own request object, because Payload mutates the one it is given and sharing it across the several operations in a handler would leak locale, context and dataloader state between them.

- **Payload access denials are reported as denials.** All request-facing handlers flattened every error into `500`, so a `Forbidden` read the same as a database outage — to clients, to `onError`, and to error monitoring. They now return the status Payload intended (`403`, `404`, `409`), with non-public error messages replaced by generic ones so internal detail is not echoed back. This also affects the built-in `/api/puck/*` endpoints, where the behaviour was latent since 0.6.23.
- **`createPuckApiRoutes` POST returns `409` on a slug collision it cannot see.** Its uniqueness pre-check now runs under access control (so it can no longer be used to probe for documents the caller may not read), which means a collision with an unreadable document falls through to Payload's unique constraint. That `ValidationError` is mapped back to the same `409` the pre-check would have returned, instead of a generic `500`.

### Added

- **Access-control regression tests** (`tests/api/accessControl.test.ts`, `tests/api/accessControlSources.test.ts`, `tests/endpoints/aiCollectionsAccess.test.ts`) in two independent layers. The behavioural layer drives every handler and asserts each recorded Local API call carries `overrideAccess: false` and the resolved user. The static layer parses every `payload.*` call in `src/api/` and `src/endpoints/` — including indirect calls through a variable — and fails on any sink that does not state its access posture, walking `src/api`, `src/endpoints`, `src/ai` and `src/plugin` so a sink added in a *new* file is caught too. Every sink in `src/` now either enforces access control or documents in a comment why it deliberately does not — there are four of the latter. The static layer is what surfaced the fourth route factory and the AI tool reads. Every guarantee was mutation-tested rather than assumed: removing a single access spread, dropping the forwarded headers, and sharing one request object across sinks each produce failures.

### Changed

- **Dev tooling: `vitest` 3 → 4, `@types/node` 24 → 26, `@swc/cli` 0.6 → 0.8.** Dev-only; the published package is unaffected (declaration output verified byte-identical to the 0.8.3 build).

### Notes

- **No implicit `payload.auth()` fallback.** An earlier draft resolved unmappable users by re-running Payload's auth pipeline per request. Validation against `payload-better-auth` ruled it out: it double-decrements an API key's remaining quota and rate-limit budget (Better Auth deletes keys on exhaustion), adds a full access-evaluation pass, and can resolve a *different* principal than the one the `canX` hooks already gated — a confused deputy. Resolution stays pure and never touches Payload.

### Deferred

- **TypeScript 7 held at 5.9 deliberately.** It typechecks and builds cleanly, but it changes the *published* `.d.ts` surface. Most differences are harmless — union members and object properties get reordered (order-insensitive), and inference sharpens (`Extension<any, any>` → `Extension<{ types: string[] }, any>`). One is not: components wrapped in `React.memo` emit as `MemoExoticComponent<({ ...every destructured prop }) => JSX.Element>` instead of `NamedExoticComponent<Props>`, which leaks internal parameter names into consumer-facing types and is far noisier on hover. Deferred until TypeScript 7 has more soak time, since there is no benefit to us today — 5.9 typechecks the same code without the churn.

## [0.8.3] - 2026-08-07

### Changed

- **Dependency refresh, including two majors in bundled runtime dependencies.** `lucide-react` `0.469` → `1.30` and `html-react-parser` `5.2.17` → `6.1.5`, plus the `@tiptap/*` family `3.20.1` → `3.29.2` and a dev-tooling/React-types sweep. No API this package exposes changed.
  - **`lucide-react` v1** — all 68 icons imported across `src/` still resolve, and rendered SVG defaults are unchanged (24×24, `viewBox="0 0 24 24"`, `stroke-width="2"`, `currentColor`), so icons are visually identical. v1 additionally emits `aria-hidden="true"`, which is an accessibility improvement.
  - **`html-react-parser` v6** — the breaking changes are internal (`html-dom-parser`, `domhandler`, and an es5 → es2016 build target). This package calls `parse(htmlString)` with no options in exactly one place (`RichText.server`), and that signature is unchanged.
- **GitHub Actions updated:** `actions/checkout` v4 → v7, `actions/setup-node` v4 → v7, `pnpm/action-setup` v4 → v6. This clears the Node 20 deprecation warning every CI run was emitting.

### Added

- **Dependency contract tests** (`tests/deps/contracts.test.ts`) for the two libraries whose major versions can break rendering *silently* rather than loudly. A renamed Lucide export or a changed `parse()` return shape yields a broken page, not a type error — `lucide-react` re-exports a very large namespace and `parse()` is typed loosely. The suite scans `src/` for every icon actually imported and asserts each still exists, checks icons render to `<svg>`, and pins `parse()`'s handling of nested markup, attributes, inline styles, and empty input. It also guards its own scanner, so the icon assertion cannot pass vacuously.

## [0.8.2] - 2026-08-07

### Changed

- **Breaking-change notices now sit at the top of the README**, immediately after the badges rather than buried under `Install > Requirements`, matching the convention used across the sibling plugins. `0.7.0` and `0.8.0` were both breaking and shipped hours apart, so anyone upgrading from `0.6.x` needs both migrations — and the 0.8 one is easy to miss precisely because the symptom (an unstyled editor) only appears in production. Docs-only.

## [0.8.1] - 2026-08-07

### Fixed

- **Corrected the 0.8.0 upgrade instructions**, which did not work as written. Two problems, both found by running them against a real project: Tailwind **v4 ships its CLI as a separate package**, so `pnpm add -D @tailwindcss/cli` is required before the `tailwindcss` binary exists (v3 bundles it); and the example paths were unquoted, so an App Router route group like `src/app/(frontend)/globals.css` aborted with a shell syntax error on the parentheses. Docs-only — no code change.

## [0.8.0] - 2026-08-07

### Breaking

- **Editor CSS is no longer compiled by this plugin. You now build it with Tailwind's own CLI and hand the plugin a URL.** The three stylesheet options (`editorStylesheet`, `editorStylesheetCompiled`, `editorStylesheetUrls`) collapse into one: **`editorStylesheets: string[]`**, a plain ordered list of URLs the editor iframe loads. Removed alongside them: the `/api/puck/styles` runtime-compilation endpoint, the `@delmaredigital/payload-puck/next` entry point and its `withPuckCSS()` wrapper, and the `postcss` / `postcss-load-config` peer dependencies (nothing in the plugin imports them any more).

  **To upgrade**, generate the stylesheet in your build and pass its URL:

  Tailwind v4 ships its CLI separately, so install it first: `pnpm add -D @tailwindcss/cli` (v3 users already have the `tailwindcss` binary).

  ```jsonc
  // package.json — quote the paths; App Router route groups like (frontend) are shell syntax
  "scripts": {
    "build:puck-css": "tailwindcss -i './src/app/(frontend)/globals.css' -o './public/puck-editor-styles.css'",
    "dev:puck-css": "tailwindcss -i './src/app/(frontend)/globals.css' -o './public/puck-editor-styles.css' --watch",
    "build": "pnpm build:puck-css && next build",
    "dev": "pnpm build:puck-css && next dev"
  }
  ```

  Add `public/puck-editor-styles.css` to `.gitignore` — it is a build artifact. Run `dev:puck-css` in a second terminal when you are actively editing theme CSS.

  ```typescript
  // payload.config.ts — before
  createPuckPlugin({
    editorStylesheet: 'src/app/(frontend)/globals.css',
    editorStylesheetCompiled: '/puck-editor-styles.css',
    editorStylesheetUrls: ['https://fonts.googleapis.com/css2?family=Inter'],
  })

  // after
  createPuckPlugin({
    editorStylesheets: ['/puck-editor-styles.css', 'https://fonts.googleapis.com/css2?family=Inter'],
  })
  ```

  Then delete the `withPuckCSS` import and wrapper from `next.config.js`, and drop any `editorStylesheets` prop you were passing to `PuckConfigProvider` — the plugin publishes the resolved list on `config.custom.puck.editorStylesheets` and `PuckEditorView` passes it to the editor for you. (The prop still works as an escape hatch for custom editor routes.)

  **Why:** the old design resolved a *different* URL per environment — a runtime PostCSS/Tailwind compile in development, a build-time file in production — and the production half was produced by a **webpack plugin**. Next.js 16 defaults to Turbopack, which never calls the `webpack()` config hook, so on any Next 16 project the production stylesheet was silently never generated and the editor rendered completely unstyled — while local development, served by the runtime endpoint, looked perfect. Compiling at runtime was also wrong on its own terms: it put a full Tailwind build on the request path and required build tooling as production dependencies. Your app's own toolchain already compiles this CSS correctly; the plugin now consumes that artifact instead of reimplementing it, and the same URL resolves in every environment.

### Fixed

- **The editor preview rendered unstyled in production on any Next.js 16 project.** Root cause above: `withPuckCSS` was webpack-only and Next 16 defaults to Turbopack, so `public/puck-editor-styles.css` was never written and the iframe's stylesheet request 404'd. Now that the file is produced by an ordinary build script, it cannot depend on which bundler Next chose.

### Removed

- `@delmaredigital/payload-puck/next` entry point (`withPuckCSS`, `getPuckCSSPath`, `PUCK_CSS_OUTPUT_DEFAULT`).
- `/api/puck/styles` endpoint and the `PUCK_STYLES_ENDPOINT` constant.
- `postcss` and `postcss-load-config` peer dependencies.

### Added

- Tests pinning the stylesheet contract, including one asserting the resolved URLs are **identical across `development`, `production`, and `test`** — the environment-dependent resolution is what made the outage invisible locally, so it is now a test failure rather than a deploy-time surprise.

## [0.7.0] - 2026-08-07

### Breaking

- **`@puckeditor/core` peer dependency floor raised from `>=0.21.0` to `>=0.23.0`.** The plugins this package bundles (`@puckeditor/plugin-heading-analyzer`, `@puckeditor/plugin-ai`) are versioned in lockstep with Puck core and import it from the host, so shipping the 0.23 line of those plugins against an older core is not a supported combination. **To upgrade:** `pnpm add @puckeditor/core@^0.23.0`. Note that Puck 0.23 ships a rewritten canvas drag-and-drop engine and a redesigned outline — the editing experience changes visibly even though no API you call has changed. See the [Puck 0.23 release notes](https://puckeditor.com/blog/puck-023).
- **Minimum Node version raised from `^18.20.2 || >=20.9.0` to `>=20.9.0`.** Node 18 reached end-of-life and Puck core 0.23 itself declares `>=20.0.0`, so the old floor was a claim nothing verified. CI now runs the full matrix on Node 20 and 24, making the `engines` field an enforced guarantee rather than an aspiration.

### Fixed

- **The editor no longer flags a document as "Unsaved" on load without any user edit (production builds).** `handleChange` called `markDirty()` unconditionally on every `onChange`, but Puck's mount-time resolve pass dispatches a no-op change whose only difference from the loaded data is `undefined`-valued keys — which strict deep-equality treats as a real change. Incoming data is now diffed against the last loaded/saved state using a new undefined-tolerant comparison (`{}` ≡ `{ k: undefined }`), so a no-op resolve clears the flag instead of setting it while genuine edits still mark the document dirty. Thanks [@georgisoft2020](https://github.com/georgisoft2020). ([#12](https://github.com/delmaredigital/payload-puck/pull/12))
- **Saving from the preview modal left a stale "last saved" baseline.** `handleSaveFromPreview` marked the document clean but never recorded what it had just saved, so the next no-op `onChange` diffed against the pre-save state and re-flagged the document as dirty — reintroducing the bug above immediately after a successful save.
- **Restoring a version left the document flagged as dirty despite having just been persisted.** The restore dispatches `setData` into the editor, and the resulting `onChange` fired *after* `markClean()`, flipping the flag straight back. `onRestoreSuccess` now receives the restored data and adopts it as the new saved baseline. (`createVersionHistoryPlugin`'s `onRestoreSuccess` callback gained an optional `restoredData` argument — additive, so existing zero-argument callbacks continue to work unchanged.)

### Changed

- **Bundled Puck plugins updated:** `@puckeditor/plugin-ai` and `@puckeditor/cloud-client` `^0.7.0` → `^0.8.2`, `@puckeditor/plugin-heading-analyzer` `^0.21.2` → `^0.23.0`. The AI bump also resolves a latent peer conflict: `plugin-ai@0.7` pinned `@puckeditor/core` to `^0.21.0`, which warned for anyone already running core 0.22 or newer. `0.8.x` widens that to `^0`. No API surface used by this package changed.

### Added

- **Continuous integration.** `.github/workflows/ci.yml` runs typecheck, tests, and build on every pull request and every push to `main`, across Node 20 and 24. `publish.yml` now calls the same workflow as a hard gate, so a version tag cannot publish to npm unless those checks pass on the exact commit the tag points at — previously a tag published unconditionally.
- **A test suite.** `vitest` with 46 tests covering the new unsaved-changes comparison, the field-value → CSS converters (including the email-safe variants), and the `editorVersion` content-detection hook. `pnpm test`, `pnpm test:watch`, `pnpm test:coverage`.
- **Grouped Dependabot configuration** (`.github/dependabot.yml`) for npm and GitHub Actions, so routine dependency refreshes arrive as a few reviewable PRs instead of many near-identical ones.

### Changed (internal)

- **GitHub Releases now lead with the hand-written CHANGELOG entry for the version being released**, followed by GitHub's auto-generated commit/contributor summary, instead of the generated summary alone.
- `pnpm typecheck` now covers `tests/` as well as `src/`, via a separate `tsconfig.test.json` (the root `tsconfig.json` remains the build config, rooted at `src/`, so tests can never leak into `dist/`).
- **`typecheck` and `test` no longer fail on a fresh clone.** `src/version.ts` is generated (and git-ignored), but generation was attached only to `prebuild` — so any command that compiles `src/` without building first failed with `Cannot find module '../../version.js'`. It went unnoticed because a previous local build always left the file behind. Generation is now chained explicitly into `build`, `typecheck`, and the `test` scripts rather than relying on pnpm's pre/post script hooks. Caught by the new CI on its first run.

## [0.6.30] - 2026-07-03

### Changed

- **The editor's `/api/puck/styles` dev-time compile endpoint now uses conditional HTTP caching (`ETag`/`Last-Modified`, `Cache-Control: no-cache`) instead of `immutable, max-age=31536000`.** The previous header told browsers to cache the compiled CSS forever on a URL with no versioning, so browsers never learned when the underlying source CSS or the plugin's own compilation logic changed. Revalidation is now cheap (a `304` when unchanged) but always happens.
- **`IframeWrapper`'s editor stylesheet/CSS handling was simplified internally.** The consumer's stylesheets/CSS still render directly inside the Puck preview iframe only (never the host admin page — this was investigated and deliberately rejected; see below), but now as ordinary React children instead of manual `document.createElement`/`appendChild` calls, letting normal React reconciliation add/remove/update them instead of hand-rolled DOM bookkeeping. FOUC prevention is a small `onLoad`/`onError`-driven gate with a timeout safety net (in case a load event never fires for an already-cached resource), replacing the previous forced-reflow/remount-key machinery. No change to public props or behavior.

### Investigated and rejected

- **Rendering the compiled stylesheet on the host admin document so Puck's native `syncHostStyles` could mirror it into the iframe.** This was implemented, then reverted after live testing found it leaked the consumer's Tailwind preflight/reset rules into Payload's own admin UI (confirmed: it broke the admin nav sidebar's styling). A CSS `@layer` fix didn't work (Payload's own admin CSS is also Tailwind-based and also uses layers). A selector-scoping fix (a new `postcss-prefix-selector` dependency, marking the iframe's own `<html>` and rewriting selectors) closed that specific leak but only handled exact `html`/`:root`/`body` selectors — an independent review found it would silently fail to scope realistic compound selectors (e.g. `.dark .foo`, `html.dark {}`, `:root[data-theme='dark']`), a worse fragility class than what it replaced. Reverted in favor of keeping the stylesheet iframe-local, which has zero host-leak risk by construction. This also means the `@puckeditor/core` peer dependency did not need to move past its existing `>=0.21.0` floor — the only mechanism actually used (`waitForStyles`) predates the 0.22 release this investigation started from, so no peer bump was needed after all.

## [0.6.29] - 2026-06-03

### Fixed

- **`Grid`/`Columns` still stacked at all widths (incomplete `0.6.28` fix).** `0.6.28` set the mobile base `grid-template-columns: 1fr` as an **inline style**, which outranks the `@media (min-width: 768px)` rule in the scoped `<style>` block — inline styles beat stylesheet rules, media queries included — so the layout was pinned to a single column at every width (and this also regressed projects where the Tailwind-based layout previously worked). Both the mobile base and the responsive multi-column rule now live in the scoped `<style>` block, so the media query applies correctly. Verified in-browser: single column below 768px, multi-column (with the configured ratios) at and above 768px. ([#10](https://github.com/delmaredigital/payload-puck/issues/10))

## [0.6.28] - 2026-06-03

### Fixed

- **`Grid` and `Columns` now lay out correctly without requiring the consumer's Tailwind to generate the plugin's utility classes.** Both components previously relied on Tailwind classes (`flex flex-col w-full md:grid`) for their `display: grid` / responsive behavior, while only the dynamic `grid-template-columns` came from an inline `<style>`. In projects whose Tailwind build doesn't scan the plugin's `dist` (so those utilities, especially the `md:` variant, are never emitted), the container stayed a plain block and children stacked vertically at all widths. The grid is now fully self-contained: `display: grid` is applied inline (single column on mobile, multi-column at ≥768px via a scoped media query), with no dependency on consumer Tailwind classes. ([#10](https://github.com/delmaredigital/payload-puck/issues/10))

## [0.6.27] - 2026-06-03

### Added

- **`Columns` layout component with independent per-column drop zones.** Unlike `Grid` (a single CSS-grid slot where dropped components auto-place into cells and share one drop zone), `Columns` exposes a separate slot per column, so components can be targeted into a specific column. Supports 2–4 columns and width-distribution presets (equal, or `fr` ratios like `2:1`, `1:2`, `1:1:2`), stacks vertically on mobile, and switches to a CSS grid at ≥768px. Reuses the shared field set (background, padding, margin, border, gap, visibility, animation) for parity with `Grid`. ([#10](https://github.com/delmaredigital/payload-puck/issues/10))

## [0.6.26] - 2026-06-03

### Fixed

- **Plugin endpoints now sync Puck `root.props` back to Payload fields on save.** The plugin's own CRUD endpoints (`/api/puck/:collection/*`) persisted root-only fields (`meta.*`, `pageLayout`, `conversionTracking.*`, etc.) inside the `puckData` blob but never wrote them to their Payload columns — only the standalone `createPuckApiRoutesWithId` handler did. Because the editor load path hydrates `root.props` *from* those columns and lets them win (see 0.6.22), edits made through Puck root fields reverted on the next load or publish. The create/update handlers now map `root.props` → Payload fields, mirroring the standalone handler.
- The configured `rootPropsMapping` is now plumbed into both editor load views (`mapPayloadFieldsToRootProps`), so **custom** mappings round-trip symmetrically rather than only the built-in defaults. The homepage-swap check now reads the merged value, so it works whether `isHomepage` arrives as a top-level field or via `root.props`.

### Changed

- Bumped Puck dependencies: `@puckeditor/core` (dev) and `@puckeditor/plugin-heading-analyzer` to `^0.21.2` (performance improvements, no breaking changes), and `@puckeditor/plugin-ai` / `@puckeditor/cloud-client` to `^0.7.0`. The 0.7.0 releases are backward-compatible additive changes (plugin-ai gains optional message attachments and a widened `onSubmit` signature; cloud-client extracts a named `PuckAiOptions` type, makes `puckHandler`'s `options` optional, and adds an `./experimental` subpath). No code changes were required and the peer range (`@puckeditor/core` `>=0.21.0`) is unchanged.

### Docs

- Added a light/dark theme toggle to the documentation site. It defaults to the visitor's OS `prefers-color-scheme`, persists the choice to `localStorage`, and is applied before first paint to avoid a flash. ([#9](https://github.com/delmaredigital/payload-puck/issues/9))

## [0.6.25] - 2026-05-16

### Changed

- Bumped `payload`, `@payloadcms/next`, `@payloadcms/ui` dev dependencies to `^3.84.1` (from 3.79.0). Picks up patched transitives (`ajv` 8.18.0, `lodash` 4.18.1, `fast-uri` 3.1.2), clearing the high-severity lodash code-injection and fast-uri path-traversal/host-confusion CVEs from the dev tree. Peer dependency range (`>=3.69.0`) is unchanged — consumers are unaffected.

## [0.6.24] - 2026-05-16

### Changed

- Bumped `next` dev dependency to `^16.2.6` to clear [CVE-2026-44574](https://github.com/vercel/next.js/security/advisories/GHSA-492v-c6pp-mqqv) (middleware/proxy bypass via dynamic route parameter injection). The plugin itself ships no middleware and is not exploitable, but the dev-dep range was inside the vulnerable window.
- Documented the CVE in the README requirements so consumers using Next.js middleware know the minimum patched versions (15.5.16 / 16.2.5, or 15.5.18 / 16.2.6 for Turbopack).

## [0.6.23] - 2026-04-06

### Fixed

- **Security: API endpoints now enforce collection access control.** Previously, all Puck CRUD endpoints (`/api/puck/:collection/*`) bypassed collection-level access rules because they used Payload's local API with the default `overrideAccess: true`. The `access` config passed to `createPuckPlugin()` had no effect on these endpoints — unauthenticated users could read, create, update, and delete documents. All endpoint handlers now pass `overrideAccess: false` and forward `req` so Payload evaluates access rules against the current user. ([#7](https://github.com/delmaredigital/payload-puck/issues/7))

### Added

- **Locale-aware editing.** The Puck editor now propagates the active locale through save, publish, version history, and restore operations, enabling multi-language content management. Locale is resolved from the request body, query params, or Payload middleware. ([#6](https://github.com/delmaredigital/payload-puck/pull/6) — thanks [@georgisoft2020](https://github.com/georgisoft2020))
- **Version restore endpoint fix.** The version history UI now correctly calls `/restore` instead of `/versions` for restore operations. ([#6](https://github.com/delmaredigital/payload-puck/pull/6))

## [0.6.22] - 2026-03-31

### Fixed

- Editor now hydrates root.props from Payload fields when loading a page. Previously, saved values like `pageLayout`, `isHomepage`, conversion settings, and SEO fields were only stored in Payload columns during save but never read back into `puckData.root.props` on load. This caused the editor UI to show default values instead of the actual saved settings, and re-saving would overwrite the correct values with defaults.

## [0.6.21] - 2026-03-20

### Fixed

- Editor preview now defaults to dark mode when the active layout has `editorDarkMode: true`. Previously, the preview dark mode toggle always started as `false`, overriding the layout setting via the `??` operator. The toggle now reads the initial layout's `editorDarkMode` on mount.

## [0.6.20] - 2026-03-20

### Fixed

- `createPuckApiRoutesWithId` PATCH handler now accepts both `_status` and `status` in the request body. The editor sends `_status` (Payload convention) but the handler only read `status`, causing publish to silently fail. Pages remained in draft despite clicking Publish.

## [0.6.19] - 2026-03-12

### Fixed

- Multiple `createPuckPlugin()` instances now work correctly together. Previously, each instance overwrote the previous one's endpoint registrations and `custom.puck` config, causing only the first collection's API routes to function. Collections are now merged across plugin instances, parameterized endpoints are deduplicated, and shared config is preserved. ([#5](https://github.com/delmaredigital/payload-puck/issues/5))

## [0.6.17] - 2026-03-09

### Added

#### Email Builder

First-class email building with Puck. 12 email-safe components using table-based layouts with inline styles for maximum client compatibility.

**New export paths:**
- `@delmaredigital/payload-puck/email` — `EmailRenderer`, `renderToEmailHtml()`, `getEmailDocumentParts()`, `emailBaseConfig`, `emailEditorConfig`
- `@delmaredigital/payload-puck/email/components` — Individual email component configs (server, editor, and types)

**Email components:** EmailWrapper, EmailSection, EmailColumns, EmailHeading, EmailText, EmailButton, EmailImage, EmailSpacer, EmailDivider, EmailHeader, EmailFooter, EmailSocial

**Dual config system:** `emailBaseConfig` (server-safe, for rendering) and `emailEditorConfig` (interactive, for Puck editor) — mirrors the existing web page config architecture.

**Rendering pipeline:**
- `EmailRenderer` — React component wrapping Puck's `<Render>` with `emailBaseConfig`
- `renderToEmailHtml(data, options?)` — Produces complete email HTML document string via `renderToStaticMarkup`
- `getEmailDocumentParts(options)` — Returns `{ before, after }` HTML shell for custom wrapping

**Email CSS converters** added to `src/fields/shared.ts`:
- `colorValueToEmailCSS()` — Hex-only output, bakes opacity by blending with white
- `paddingValueToEmailCSS()` — Always outputs px values
- `backgroundValueToEmailCSS()` — Solid color only (gradients fall back to first stop)

**Utilities** in `src/components/email/utils.ts`:
- `tiptapHtmlToEmailHtml()` — Converts TipTap HTML to inline-styled email-safe HTML
- `vmlBackgroundOpen()` / `vmlBackgroundClose()` — Outlook VML background image support
- `TABLE_ATTRS`, `FULL_WIDTH_TABLE_STYLE`, `centeredTableStyle()` — Table layout helpers
- `WEB_SAFE_FONTS` — Font stack options for email

## [0.6.15] - 2026-02-19

### Changed

#### Puck AI 0.6.0 Upgrade

Bumped `@puckeditor/plugin-ai` and `@puckeditor/cloud-client` from `^0.5.0` to `^0.6.0`. This is an additive update — no APIs were removed. The Puck packages now use Vercel AI SDK v6 internally (up from v5); payload-puck does not import from `ai` directly, so this is transparent.

### Added

#### `prepareRequest` Callback for AI Requests

New option to intercept and modify outgoing AI requests before they're sent. Useful for adding custom headers, credentials, or body data.

```typescript
<PuckEditor
  enableAi={true}
  aiOptions={{
    prepareRequest: (opts) => ({
      ...opts,
      headers: { ...opts.headers, 'X-Custom': 'value' },
    }),
  }}
/>
```

Available on `PuckEditor` `aiOptions`, `createAiPlugin()`, and `AiPluginOptions`.

#### `scrollTracking` Option for AI Chat

New boolean option to control automatic scroll tracking in the AI chat panel.

```typescript
<PuckEditor
  enableAi={true}
  aiOptions={{
    scrollTracking: true,
  }}
/>
```

#### Tool `mode` Property

AI tools now support a `mode` property (`"auto" | "preload" | "inline"`) that controls how the tool is executed by the AI.

```typescript
const tools = {
  getProducts: {
    description: 'Fetch products',
    inputSchema: z.object({}),
    mode: 'preload', // Load results before generation
    execute: async () => payload.find({ collection: 'products' }),
  },
}
```

Supported in `createPuckAiApiRoutes`, `createAiGenerate`, and the Payload endpoint handler.

#### Tool `outputSchema` Property

AI tools can now define an `outputSchema` (Zod schema) to type-check tool return values.

#### `onFinish` Callback for AI Generation

New callback on all server-side AI paths, invoked when generation completes with usage metrics:

```typescript
createPuckPlugin({
  ai: {
    enabled: true,
    onFinish: ({ totalCost, tokenUsage }) => {
      console.log(`Cost: $${totalCost}, tokens: ${tokenUsage.totalTokens}`)
    },
  },
})
```

The `tokenUsage` object includes `inputTokens`, `outputTokens`, `totalTokens`, `reasoningTokens`, and `cachedInputTokens`.

Available on `createPuckPlugin` AI config, `createPuckAiApiRoutes`, `createAiGenerate`, and the Payload endpoint handler.

#### Component AI `exclude` Property

Components can now be fully excluded from AI generation:

```typescript
const aiConfig = {
  MyInternalComponent: {
    ai: { exclude: true },
  },
}
```

Supported in `injectAiConfig()` overrides and the `AiComponentConfig` type.

#### Component AI `defaultZone` Property

Components can now configure default zone behavior for AI generation:

```typescript
const aiConfig = {
  Section: {
    ai: {
      defaultZone: { allow: ['Text', 'Heading'], disallow: ['Image'] },
    },
  },
}
```

#### Field AI `bind` Property

Fields can now specify a `bind` value for AI field binding:

```typescript
fields: {
  title: {
    ai: { bind: 'heading' },
  },
}
```

#### Field AI `stream` Property

Fields can now opt into streaming AI generation with `stream: boolean`.

### Deprecated

- `AiComponentConfig.schema` — use component-level AI instructions instead

---

## [0.6.14] - 2026-01-28

### Fixed

#### Reduced Published Package Size

Disabled source maps (`.js.map`) and declaration maps (`.d.ts.map`) from the published package. These files doubled the unpacked size and served no purpose since source files are no longer included in the package.

#### Package Exports Pointing to Source Files

Fixed issue where the published package's `exports` field pointed to TypeScript source files (`src/`) instead of compiled JavaScript (`dist/`). This caused "Unknown module type" errors with Turbopack. Changed to point `exports` directly to `dist/`.

---

## [0.6.13] - 2026-01-28

### Changed

#### Build System Migration to SWC

Migrated from pure TypeScript compilation to SWC for faster builds:

- **Build time**: Significantly faster compilation (~85ms vs several seconds with tsc)
- **TypeScript**: Now only emits declaration files (`.d.ts`)

Build commands remain the same:
```bash
pnpm build      # Full build (SWC + types)
pnpm dev        # Watch mode with SWC
```

---

## [0.6.12] - 2026-01-24

### Added

#### Custom Preview URL Support

Added `previewUrl` plugin option to customize the "View" button in the editor. By default, the View button navigates to `/{slug}`. This option enables custom URL patterns for multi-tenant apps, preview environments, or non-standard routing.

```typescript
// Static prefix for all pages
createPuckPlugin({
  previewUrl: '/preview',
})

// Organization-scoped pages (multi-tenant)
createPuckPlugin({
  previewUrl: (page) => {
    const orgSlug = page.organization?.slug || 'default'
    return (slug) => slug ? `/${orgSlug}/${slug}` : `/${orgSlug}`
  },
})
```

When `previewUrl` is a function, page data is fetched with `depth: 1` to populate relationships like `organization`.

## [0.6.10] - 2025-01-23

### Changed

#### `legacyRenderer` Now Optional on HybridPageRenderer

The `legacyRenderer` prop is now optional for new projects that will only have Puck pages. Previously it was required even when there were no legacy blocks to render.

```typescript
// Before: required even for new projects
<HybridPageRenderer
  page={page}
  config={baseConfig}
  legacyRenderer={() => null}  // unnecessary boilerplate
/>

// After: optional for Puck-only projects
<HybridPageRenderer page={page} config={baseConfig} />
```

For migration projects with existing Payload blocks, provide `legacyRenderer` as before—behavior is unchanged.

### Fixed

#### Preview Modal Not Rendering Custom Components

Fixed a bug where the full-screen preview modal (opened via the "Preview" button) would show only the header/footer but no page content.

**Root cause:** The `PreviewModal` component was not passing the Puck `config` to `PageRenderer`, causing it to fall back to `baseConfig` which doesn't include custom components.

**The fix:** Added `config` prop to `PreviewModal` and passed it through from `PuckEditorImpl` to `PageRenderer`.

#### Preview Modal Now Strips Editor-Only Props

Fixed an issue where editor-only props (like `editorPreviewFilter` used for panel sync) would persist in component data and affect how the preview rendered, causing interactive features like gallery filter tabs to not respond to user clicks.

**The fix:** `PreviewModal` now strips known editor-only props from the data before passing it to `PageRenderer`, ensuring the preview renders as it would on the actual frontend.

### Added

#### Preview Theme Context for Reactive Dark Mode Detection

Added `PuckPreviewThemeContext` and `usePuckPreviewTheme()` hook to allow Puck components to reactively respond to the preview dark mode toggle without polling or MutationObserver hacks.

**The problem:** When users toggle dark mode in the Puck editor preview, CSS dark mode variants work correctly (via `data-theme` attribute), but JavaScript-based theme detection would fail due to race conditions with component remounting.

**The solution:** IframeWrapper now provides a React Context with the current dark mode state, which components can consume directly.

```typescript
import { usePuckPreviewTheme, PuckPreviewThemeContext } from '@delmaredigital/payload-puck/editor'

function MyComponent() {
  const previewTheme = usePuckPreviewTheme()

  // previewTheme is:
  // - null: not in editor (use DOM-based detection)
  // - boolean: in editor, indicates dark mode state

  const isDark = previewTheme !== null
    ? previewTheme
    : document.documentElement.getAttribute('data-theme') === 'dark'

  // Now render based on isDark...
}
```

This is particularly useful for components that need to dynamically change JavaScript-controlled styles (like overlay colors) based on the preview theme.

### Fixed

#### Rich Text Dropdown Controls Not Syncing Changes (Supersedes 0.6.4 Workaround)

Fixed the root cause of rich text dropdown controls (font size, text color, highlight) not triggering Puck's dirty state or updating the preview.

**What was happening:**
1. User clicks our dropdown (font size, color picker, etc.)
2. Focus moves from TipTap editor to the dropdown
3. Puck's blur handler checks: `e.relatedTarget?.closest("[data-puck-rte-menu]")`
4. Our dropdown didn't have this attribute, so Puck cleared `currentRichText`
5. All menu controls lost their editor reference, including native Puck ones like HeadingSelect
6. Changes were silently dropped due to Puck's `isFocused` guard

**The fix:** Add `data-puck-rte-menu` attribute to our dropdown content so Puck recognizes it as part of the rich text menu.

**What changed:**
- Dropdown controls now use `@radix-ui/react-popover` (matches Puck's pattern)
- Added `data-puck-rte-menu` attribute for Puck's focus management
- Removed the `forcePuckUpdate()` workaround from 0.6.4 (no longer needed)
- Fixed React warning about mixing border shorthand/non-shorthand properties

**Note:** The 0.6.4 release incorrectly identified this as a Puck core issue. It was actually a bug in our own code—missing the focus preservation attribute that Puck requires.

### Removed

- `docs/PUCK_CORE_RICH_TEXT_ISSUE.md` - This document incorrectly blamed Puck for an issue in our own code

## [0.6.4] - 2026-01-19

This release adds homepage swap functionality and fixes several issues with rich text editing, hook merging, and editor iframe styling.

### Added

#### Homepage Swap Functionality

When attempting to set a page as the homepage and another page already has that designation, the editor now shows a confirmation dialog offering to swap homepages. This provides a much better UX than simply failing with an error.

**How it works:**
1. User checks "Is Homepage" on a page
2. If another page is already the homepage, a dialog appears: "Page X is currently the homepage. Would you like to swap?"
3. If confirmed, the old homepage is unset and the new one is set atomically

**New exports:**
```typescript
import {
  createIsHomepageUniqueHook,
  HomepageConflictError,
  unsetHomepage,
} from '@delmaredigital/payload-puck'
```

#### `getPuckCollectionConfig()` Helper

New helper function that returns both fields AND hooks for hybrid collection integration. This ensures the `isHomepage` uniqueness hook is included when using the field.

```typescript
import { getPuckCollectionConfig } from '@delmaredigital/payload-puck'

const { fields, hooks } = getPuckCollectionConfig({
  includeIsHomepage: true,  // Includes uniqueness hook automatically
  includeSEO: true,
})

export const Pages: CollectionConfig = {
  slug: 'pages',
  hooks: {
    beforeChange: [
      ...(hooks.beforeChange ?? []),
      // Your other hooks...
    ],
  },
  fields: [
    { name: 'title', type: 'text' },
    ...fields,
  ],
}
```

#### Custom Plugin Rails Support

The `PuckEditor` component now accepts a `plugins` prop for custom Puck plugins. This enables adding custom panels to the plugin rail.

### Fixed

#### Rich Text Style Changes Not Triggering Dirty State

Fixed an issue where changing font size, text color, or highlights via dropdown controls wouldn't mark the editor as having unsaved changes. The root cause is a focus state race condition in Puck core's `useSyncedEditor` hook. This release includes a workaround that forces Puck to recognize the changes.

See `docs/PUCK_CORE_RICH_TEXT_ISSUE.md` for technical details.

#### Dark Mode Styling for Font Size Buttons

Fixed white-on-white text in the font size dropdown and custom size input when Payload admin is in dark mode.

#### Hook Merging in `generatePagesCollection`

Fixed a bug where the `isHomepage` uniqueness hook wasn't being triggered because:
1. When generating a new collection, the spread operator was overwriting the entire hooks object instead of merging arrays
2. When augmenting an existing collection, hooks weren't being added at all

#### Editor Iframe Stylesheet Loading

Fixed FOUC (Flash of Unstyled Content) in the editor iframe by forcing a browser repaint after stylesheets finish loading. The fix uses Puck's `waitForStyles` option combined with a forced repaint via opacity toggle.

#### `isHomepage` Field Not Saving

Fixed `isHomepage` field not being included in save/publish requests from the editor.

#### `./next` Export Not Working with `next.config.ts`

Fixed the `@delmaredigital/payload-puck/next` import failing when used in TypeScript Next.js configs (`next.config.ts`). The export now includes a `default` condition to support all module resolution strategies.

### Changed

- `TemplateField` now uses Puck's `getItemById` API instead of manual tree traversal for accessing slot content, simplifying the code significantly

### Documentation

- Added `docs/PUCK_CORE_RICH_TEXT_ISSUE.md` documenting the Puck core focus state issue and our workaround

---

## [0.6.3] - 2026-01-18

This release adds build-time CSS compilation for production deployments and fixes dark mode issues in Payload admin.

### Added

#### Build-Time CSS Compilation for Production

The `editorStylesheet` runtime compilation works great in development, but fails on serverless platforms (Vercel, Netlify, etc.) because source CSS files aren't deployed. This release adds `withPuckCSS()` - a Next.js config wrapper that compiles your CSS at build time.

**The problem:**
- Runtime CSS compilation reads source files (e.g., `src/app/globals.css`) at request time
- Serverless deployments only include compiled `.next` output, not source files
- Result: broken editor styles in production

**The solution:**
```javascript
// next.config.js
import { withPuckCSS } from '@delmaredigital/payload-puck/next'
import { withPayload } from '@payloadcms/next/withPayload'

export default withPuckCSS({
  cssInput: 'src/app/(frontend)/globals.css',
})(withPayload(nextConfig))
```

```typescript
// payload.config.ts
createPuckPlugin({
  editorStylesheet: 'src/app/(frontend)/globals.css',      // For dev (runtime)
  editorStylesheetCompiled: '/puck-editor-styles.css',     // For prod (static)
})
```

**How it works:**
1. During `next build`, the wrapper compiles your CSS to `public/puck-editor-styles.css`
2. In production, the plugin serves the static file instead of runtime compilation
3. In development, runtime compilation continues working for hot reload

**New exports:**
```typescript
import { withPuckCSS, getPuckCSSPath } from '@delmaredigital/payload-puck/next'
```

**New plugin options:**
- `editorStylesheetCompiled` - Path to pre-compiled CSS file for production (e.g., `/puck-editor-styles.css`)

### Fixed

#### Dark Mode Form Input Visibility

Fixed white-on-white text in Puck form inputs when Payload CMS is in dark mode. Puck's UI is always light-themed, but when nested inside Payload's dark mode admin, form inputs were inheriting white text color. The DarkModeStyles component now explicitly forces dark text in all Puck UI elements.

#### Editor Stylesheet Loading

Fixed editor iframe stylesheets not applying immediately on load. The compiled CSS (from `editorStylesheet` or `editorStylesheetCompiled`) now properly triggers a re-render when loaded, ensuring Tailwind classes and CSS variables are applied without requiring a dark mode toggle.

---

## [0.6.2] - 2026-01-17

This release adds dark mode support for the Puck editor and includes several bug fixes.

### Added

#### Dark Mode Support

The Puck editor now automatically detects PayloadCMS dark mode and applies CSS overrides to fix visibility issues (white-on-white text). Also includes a preview toggle to test how pages look in both light and dark modes.

**Features:**
- **Auto-detection**: Detects `.dark` class on `document.documentElement` (PayloadCMS) or `prefers-color-scheme: dark` (OS preference)
- **Preview toggle**: Sun/Moon toggle in the header to switch preview iframe between light/dark modes
- **CSS overrides**: Injects Puck color variable overrides when dark mode is detected

**New components:**
- `DarkModeStyles` - Injects Puck color variable overrides when dark mode detected
- `PreviewModeToggle` - Toggle for switching preview iframe dark/light mode
- `useDarkMode` hook - Detects dark mode from class or media query

**New props on `PuckEditor`:**
- `autoDetectDarkMode` (default: `true`) - Enable automatic dark mode detection for editor UI
- `showPreviewDarkModeToggle` (default: `true`) - Show light/dark toggle for preview iframe
- `initialPreviewDarkMode` (default: `false`) - Initial dark mode state for preview iframe

```typescript
<PuckEditor
  autoDetectDarkMode={true}           // Auto-detect PayloadCMS dark mode
  showPreviewDarkModeToggle={true}    // Show sun/moon toggle
  initialPreviewDarkMode={false}      // Start preview in light mode
/>
```

New exports from `@delmaredigital/payload-puck/editor`:
```typescript
import {
  DarkModeStyles,
  PreviewModeToggle,
  useDarkMode,
} from '@delmaredigital/payload-puck/editor'
```

#### createRenderLayouts Utility

New utility to strip header/footer from layouts for rendering. Use this when your host app already provides a global header/footer via its root layout:

```typescript
import { HybridPageRenderer, createRenderLayouts } from '@delmaredigital/payload-puck/render'
import { siteLayouts } from '@/lib/puck-layouts'

// Strip header/footer for rendering (host app provides them)
const renderLayouts = createRenderLayouts(siteLayouts)
```

This keeps header/footer in editor layouts for realistic preview while avoiding double headers when rendering.

Also exported from `@delmaredigital/payload-puck/layouts`.

### Fixed

- **Homepage preview URL**: Preview button now correctly navigates to `/` for pages marked as homepage instead of using the page slug
- **Editor iframe stylesheet URLs**: Relative stylesheet URLs (like `/api/puck/styles`) now resolve correctly in the Puck editor iframe, fixing broken styles when using `editorStylesheets` prop
- **Editor iframe data-theme attribute**: IframeWrapper now sets `data-theme` attribute in addition to CSS classes, fixing styles for projects using `[data-theme='dark']` selectors (common with shadcn/ui, Next.js themes)
- **CSS compilation now uses project's postcss.config**: The `/api/puck/styles` endpoint now loads the project's `postcss.config.js` via `postcss-load-config`, ensuring all plugins and configuration are properly applied. Falls back to direct Tailwind import if config loading fails.
- **MediaField styling**: Fixed border CSS syntax and resolved nested interactive element warning by replacing `<button>` with `<span>` inside the file input label

### Notes

**Fonts in Editor Preview**: If your project uses custom fonts loaded via `next/font` (like Google Fonts or local fonts), these won't automatically appear in the editor iframe. Add the font URLs to `editorStylesheetUrls`:

```typescript
createPuckPlugin({
  editorStylesheet: 'src/app/globals.css',
  editorStylesheetUrls: [
    'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300;400;500;600;700&display=swap'
  ],
})
```

---

## [0.6.1] - 2026-01-17

This patch release fixes editor state synchronization and adds quality-of-life improvements for page-tree integration and TypeScript.

### Added

#### Payload Fields Sync to Editor Root Props

When loading a page in the editor, Payload document fields are now properly synced to Puck's root.props:

- `isHomepage`, `title`, `slug`, `pageLayout` now load correctly
- SEO fields (`meta.title`, `meta.description`, `meta.image`) are synced
- Page-tree fields (`folder`, `pageSegment`) are synced

New exports:
```typescript
import { mapPayloadFieldsToRootProps } from '@delmaredigital/payload-puck/api'

// Reverse-map Payload fields back to root.props format
const rootProps = mapPayloadFieldsToRootProps(payloadDocument)
```

#### Locked PageSegmentField for Page-Tree

The page segment field is now locked by default in page-tree mode to prevent accidental URL changes:

- Lock icon appears in the field header
- Click to unlock and enable editing
- Warning message displayed when unlocked: "Changing may break existing links"
- Matches behavior of slug and isHomepage fields

New exports:
```typescript
import {
  LockedPageSegmentField,
  createLockedPageSegmentField,
} from '@delmaredigital/payload-puck/fields'

// For custom page-tree implementations
const field = createLockedPageSegmentField({
  label: 'Page Segment',
  warningMessage: 'Changing may break existing links',
})
```

#### Server Component Type Safety

New TypeScript types for server-only Puck configs reduce field definition pressure:

```typescript
import type { ServerComponentConfig, SlotField } from '@delmaredigital/payload-puck/config'

// No fields required for components without slots
export const ButtonConfig: ServerComponentConfig<ButtonProps> = {
  label: 'Button',
  render: ({ text }) => <button>{text}</button>,
}

// Only slot fields needed for container components
export const SectionConfig: ServerComponentConfig<SectionProps> = {
  fields: { content: { type: 'slot' } },
  render: ({ content: Content }) => <section><Content /></section>,
}
```

#### HybridPageRenderer Improvements

Type safety improvements for hybrid rendering:

- Generic type parameter for typed `legacyRenderer` blocks
- `toHybridPageData()` helper to convert Payload's generic JSON types
- `HybridPageDataInput` type for loose input

```typescript
import {
  HybridPageRenderer,
  toHybridPageData,
  type HybridPageDataInput,
} from '@delmaredigital/payload-puck/render'

// Typed legacy blocks
<HybridPageRenderer<NonNullable<Page['layout']>>
  page={toHybridPageData(page)}
  config={config}
  legacyRenderer={(blocks) => <RenderBlocks blocks={blocks} />}
/>
```

#### AnimatedWrapper Export

`AnimatedWrapper` component is now exported from the components entry point:

```typescript
import { AnimatedWrapper } from '@delmaredigital/payload-puck/components'
```

### Fixed

- **Editor field sync**: Fields like `isHomepage`, `title`, `pageLayout` now correctly load from Payload documents into the editor root.props
- **Editor stylesheet passthrough**: `editorStylesheets` from plugin config now properly passed to `PuckEditor`

### Changed

- Page-tree integration now uses `createLockedPageSegmentField()` instead of `createPageSegmentField()` by default

---

## [0.6.0] - 2026-01-15

This release significantly enhances AI-assisted page generation and introduces a rewritten RichText field implementation.

> **Note:** AI integration is still in early stages and under active development. Expect changes as we refine the integration.

### Breaking Changes

#### RichText Field API Change

The TipTap field exports have been replaced with a new RichText field API using Puck's native richtext with custom extensions.

**Removed exports:**
- `TiptapField`, `createTiptapField`
- `TiptapModal`
- `TiptapModalField`, `createTiptapModalField`

**Migration:**
```typescript
// Before
import { createTiptapField } from '@delmaredigital/payload-puck/fields'

const content = createTiptapField({ label: 'Content' })

// After
import { createRichTextField } from '@delmaredigital/payload-puck/fields'

const content = createRichTextField({ label: 'Content' })
```

**New preset options:**
```typescript
import {
  createRichTextField,      // Full customization
  fullRichTextField,        // All features enabled
  minimalRichTextField,     // Basic formatting only
  sidebarRichTextField,     // Optimized for Puck sidebar
} from '@delmaredigital/payload-puck/fields'
```

### Added

#### AI Integration Enhancements

##### Comprehensive Component Instructions

The AI now receives detailed instructions for all built-in components, teaching it:
- Correct field names (e.g., Button uses `text` not `label`, `link` not `href`)
- Component composition patterns (Section → Flex → Heading + Text + Button)
- Page structure best practices (Hero → Features → FAQ → CTA flow)
- Semantic HTML element selection

This dramatically improves generation quality—the AI now creates complete multi-section pages instead of minimal layouts.

**New exports:**
```typescript
import {
  comprehensiveComponentAiConfig,  // Full component instructions
  pagePatternSystemContext,        // System context with page patterns
} from '@delmaredigital/payload-puck/ai'
```

##### Dynamic Business Context Collection

Business context can now be managed through Payload admin instead of hardcoded in config:

```typescript
createPuckPlugin({
  ai: {
    enabled: true,
    contextCollection: true,  // Creates puck-ai-context collection
  },
})
```

The `puck-ai-context` collection includes:
- **name** - Context entry name (e.g., "Brand Guidelines")
- **content** - Markdown content for the AI
- **category** - Categorization (brand, tone, product, industry, technical, patterns, other)
- **enabled** - Toggle to include/exclude from AI prompts
- **order** - Sort order in the prompt

##### Context Editor Plugin

When `contextCollection: true`, a new "AI Context" panel appears in the Puck plugin rail:

- View all context entries with enable/disable toggles
- Create new entries with name, category, and markdown content
- Edit existing entries inline
- Delete entries with confirmation

```typescript
import { createContextEditorPlugin } from '@delmaredigital/payload-puck/ai'

const contextPlugin = createContextEditorPlugin({
  apiEndpoint: '/api/puck/ai-context',
  canCreate: true,
  canEdit: true,
  canDelete: true,
})
```

##### Context Hook

New React hook for managing AI context client-side:

```typescript
import { useAiContext } from '@delmaredigital/payload-puck/ai'

const { context, loading, error, create, update, remove, refetch } = useAiContext({
  apiEndpoint: '/api/puck/ai-context',
  includeDisabled: false,
})
```

#### Experimental Full Screen Canvas

New prop to enable Puck's experimental full-screen canvas mode:

```typescript
<PuckEditor experimentalFullScreenCanvas={true} />
```

#### New RichText Field Implementation

The RichText field has been rewritten using Puck's native richtext with custom TipTap extensions:

- **Font Sizes** - 9 presets with custom input support
- **Text Colors** - Theme-aware color picker with opacity
- **Highlights** - Background color highlighting
- **Inline Editing** - Edit directly on the canvas (no modal)

### Changed

- AI endpoint now combines static context (from config) + dynamic context (from collection) + page pattern system context
- `PuckEditor` uses `comprehensiveComponentAiConfig` by default when AI is enabled
- Context fetching is non-blocking—if collection doesn't exist or fetch fails, AI continues with static context only
- RichText component now uses Puck's native richtext internally instead of custom TipTap implementation

---

## [0.5.0] - 2026-01-14

### Breaking Changes

#### Puck 0.21 Package Scope Migration

Puck 0.21 introduced a breaking package scope change. All Puck packages have moved from `@measured/*` to `@puckeditor/*`.

**Peer dependency change:**
```json
// Before
"@measured/puck": ">=0.20.0"

// After
"@puckeditor/core": ">=0.21.0"
```

**Installation:**
```bash
# Before
pnpm add @delmaredigital/payload-puck @measured/puck

# After
pnpm add @delmaredigital/payload-puck @puckeditor/core
```

**Import changes for custom components:**
```typescript
// Before
import type { ComponentConfig } from '@measured/puck'

// After
import type { ComponentConfig } from '@puckeditor/core'
```

This plugin no longer supports Puck versions prior to 0.21.

### Added

#### Version History Plugin Rail

Version history has moved from a header dropdown to a dedicated plugin rail panel, utilizing Puck 0.21's new plugin rail API.

**What changed:**
- History icon now appears in the left plugin rail (alongside Blocks, Outline, Fields)
- Clicking opens a full sidebar panel instead of a dropdown
- Restore no longer triggers a page reload—uses Puck's `dispatch` to update editor state instantly
- Success message appears briefly after restore

**New exports:**
```typescript
import { createVersionHistoryPlugin } from '@delmaredigital/payload-puck/editor'

// For custom plugin configurations
const versionPlugin = createVersionHistoryPlugin({
  pageId: 'page-123',
  apiEndpoint: '/api/puck/pages',
  onRestoreSuccess: () => markEditorClean(),
})

<Puck plugins={[versionPlugin]} />
```

**Deprecations:**
- `VersionHistory` component export (use `createVersionHistoryPlugin` instead)
- `showVersionHistory` prop on `HeaderActions` (version history now lives in plugin rail)

#### Semantic HTML Elements

Layout components now support semantic HTML output for better SEO and accessibility. Each component has an "HTML Element" dropdown in the editor sidebar:

| Component | Available Elements |
|-----------|-------------------|
| **Section** | `section`, `article`, `aside`, `nav`, `header`, `footer`, `main`, `div` |
| **Flex** | `div`, `nav`, `ul`, `ol`, `aside`, `section` |
| **Container** | `div`, `article`, `aside`, `section` |
| **Grid** | `div`, `ul`, `ol` |

This enables proper document structure without wrapper elements:
- Use `<nav>` for navigation menus
- Use `<article>` for blog posts
- Use `<aside>` for sidebars
- Use `<ul>`/`<ol>` for list layouts

#### Full-Width Viewport Option

The editor now includes a "Full Width" (100%) viewport option alongside Mobile (360px), Tablet (768px), and Desktop (1280px). This helps preview how components behave at any viewport width.

#### Dynamic Accordion Defaults

The Accordion component now uses dynamic `defaultItemProps`:
- First item opens by default (`defaultOpen: true`)
- Items are numbered automatically ("Accordion Item 1", "Accordion Item 2", etc.)

#### ContentAlignmentField (D-Pad Positioning)

New visual 3x3 grid selector for content positioning within containers. Provides an intuitive d-pad style control for setting both horizontal and vertical alignment.

```typescript
import { createContentAlignmentField, alignmentToFlexCSS } from '@delmaredigital/payload-puck/fields'

const BannerConfig = {
  fields: {
    position: createContentAlignmentField({ label: 'Content Position' }),
  },
  render: ({ position }) => (
    <div style={{ display: 'flex', ...alignmentToFlexCSS(position) }}>
      {/* Content positioned at selected grid cell */}
    </div>
  ),
}
```

Helper functions:
- `alignmentToFlexCSS()` - For Flexbox containers
- `alignmentToGridCSS()` - For Grid containers
- `alignmentToPlaceSelfCSS()` - For individual grid items
- `alignmentToTailwind()` - Returns Tailwind classes

#### Unpublish Button

The editor header now includes an "Unpublish" link button that appears when viewing a published page. This allows reverting a published page back to draft status directly from the Puck editor, matching Payload's native document edit functionality.

#### Editor Stylesheet Injection

The Puck editor renders content in an iframe, which previously lacked access to your frontend CSS. New options enable stylesheet injection into the editor iframe:

**Plugin-level configuration:**
```typescript
createPuckPlugin({
  editorStylesheet: 'src/app/(frontend)/globals.css',  // Compiled with PostCSS/Tailwind
  editorStylesheetUrls: ['https://fonts.googleapis.com/...'],  // External stylesheets
})
```

This creates an endpoint at `/api/puck/styles` that compiles and serves your CSS (cached after first request).

**Component-level configuration:**
```typescript
<PuckConfigProvider
  config={editorConfig}
  editorStylesheets={['/api/puck/styles']}
  editorCss=":root { --custom: value; }"
/>

// Or per-layout in layout definitions
const layout: LayoutDefinition = {
  value: 'dark',
  editorStylesheets: ['/dark-theme.css'],
  editorCss: ':root { --background: #1a1a1a; }',
}
```

New props added to `PuckEditor`, `PuckConfigProvider`, and `LayoutDefinition`.

### Fixed

#### Server/Client Boundary Error

Fixed `getSizeClasses()` and `sizeValueToCSS()` being called from server components. These utilities have been moved to a server-safe module (`shared.ts`) to prevent the "Attempted to call client function from server" error when using the Button component with custom sizes in `PageRenderer`.

#### Publish Button Status

Fixed the Publish button not correctly setting `_status: 'published'` when publishing a draft page. The API now correctly omits the `draft` parameter when publishing to ensure Payload properly updates the document status.

#### Responsive Breakpoint Styles

Fixed responsive field styles not applying correctly at different breakpoints. Styles now properly cascade through Mobile, Tablet, and Desktop viewports.

#### Overflow Styling

Fixed overflow styling issues in layout components that could cause content clipping in certain configurations.

### Changed

- Internal imports updated from `@measured/puck` to `@puckeditor/core` (74 files)
- Plugin heading-analyzer import updated from `@measured/puck-plugin-heading-analyzer` to `@puckeditor/plugin-heading-analyzer`
- CSS import updated from `@measured/puck/puck.css` to `@puckeditor/core/puck.css`

### Notes

#### TipTap Implementation

This release evaluated Puck 0.21's built-in `richtext` field but retained the custom TipTap implementation. The custom implementation provides features not available in Puck's built-in:
- 9 font size presets with custom input
- Theme-aware color picker with opacity support
- Modal editing mode (full-screen expand)
- HTML source view/edit
- Auto-adapting colors for dark/light themes

The custom implementation uses standard TipTap packages (`@tiptap/react`, `@tiptap/starter-kit`, extensions) and official APIs—the customization is in the toolbar UI, not TipTap internals.

---

## [0.4.0] - 2026-01-12

### Breaking Changes

#### Unified PuckEditor Component

The editor component architecture has been simplified to a single `PuckEditor` component with built-in page-tree support.

**Removed exports:**
- `PuckEditorCore` - Use `PuckEditor` instead
- `PuckEditorClient` - Use `PuckEditor` instead

**Migration:**

```typescript
// Before
import { PuckEditorCore } from '@delmaredigital/payload-puck/editor'
// or
import { PuckEditorClient } from '@delmaredigital/payload-puck/client'

// After
import { PuckEditor } from '@delmaredigital/payload-puck/editor'
// or
import { PuckEditor } from '@delmaredigital/payload-puck/client'
```

The new `PuckEditor` component:
- Accepts `config` prop directly OR reads from `PuckConfigProvider` context
- Includes built-in page-tree support via `hasPageTree` prop
- Handles all save/publish functionality
- Includes dynamic loading to prevent hydration mismatches

### Added

#### Page-Tree Props on PuckEditor

For custom editor UIs using page-tree integration:

```typescript
<PuckEditor
  config={editorConfig}
  pageId={page.id}
  initialData={page.puckData}
  pageTitle={page.title}
  pageSlug={page.slug}
  apiEndpoint="/api/puck/pages"
  hasPageTree={true}           // Enable page-tree fields
  folder={page.folder}         // Initial folder ID
  pageSegment={page.pageSegment} // Initial page segment
/>
```

#### New Utility Exports

Page-tree field injection utilities exported from `/client` and `/editor`:

```typescript
import { injectPageTreeFields, hasPageTreeFields } from '@delmaredigital/payload-puck/client'

// Check if config already has page-tree fields
if (!hasPageTreeFields(config)) {
  config = injectPageTreeFields(config)
}
```

### Changed

- `PuckEditor` now supports both direct `config` prop and context-based config
- `PuckEditorView` (RSC) now renders `PuckEditor` directly instead of `PuckEditorClient`
- Page-tree field injection moved into `PuckEditor` component

---

## [0.3.0] - 2026-01-09

### Breaking Changes

#### Payload Admin UI Integration

The Puck editor now runs inside Payload's admin UI using `DefaultTemplate`. This provides a native admin experience with proper navigation, permissions, and styling.

**Migration:**
- Remove custom editor routes (`app/(manage)/pages/[id]/edit/page.tsx`)
- Remove custom editor layouts
- The plugin now auto-registers the editor view at `/admin/puck-editor/:collection/:id`
- "Edit with Puck" buttons in Payload admin now navigate to the integrated editor

#### PuckConfigProvider Pattern

The Puck configuration is now provided via React context instead of being passed directly to components.

**Before:**
```tsx
// app/(manage)/pages/[id]/edit/page.tsx
import { PuckEditor } from '@delmaredigital/payload-puck/editor'
import { editorConfig } from '@delmaredigital/payload-puck/config/editor'

<PuckEditor config={editorConfig} ... />
```

**After:**
```tsx
// app/(admin)/layout.tsx (or root layout)
import { PuckConfigProvider } from '@delmaredigital/payload-puck/client'
import { editorConfig } from '@delmaredigital/payload-puck/config/editor'

export default function Layout({ children }) {
  return (
    <PuckConfigProvider config={editorConfig}>
      {children}
    </PuckConfigProvider>
  )
}
```

The editor view automatically retrieves the config from context.

#### Build System Change

Migrated from tsup to tsc for simpler, more reliable builds.

- `tsup.config.ts` removed
- Build output structure unchanged
- No changes needed for consumers

### Added

#### Page-Tree Plugin Integration

Automatic integration with `@delmaredigital/payload-page-tree` when detected:

- **Auto-detection**: Checks if collection has `pageSegment` field (page-tree's signature)
- **Folder Picker Field**: Hierarchical folder selection in Puck sidebar
- **Page Segment Field**: Editable URL segment with live slugification
- **Slug Preview Field**: Read-only computed slug preview

When page-tree is active, the Puck editor sidebar shows:
```
Root Fields:
├── Page Title
├── Folder (picker dropdown with tree)
├── Page Segment (editable text, auto-slugified)
└── URL Slug (read-only preview)
```

**Configuration:**
```typescript
createPuckPlugin({
  // Auto-detect (default) - checks for pageSegment field
  pageTreeIntegration: undefined,

  // Explicitly enable with custom config
  pageTreeIntegration: {
    folderSlug: 'payload-folders',
    pageSegmentFieldName: 'pageSegment',
  },

  // Explicitly disable
  pageTreeIntegration: false,
})
```

#### New Field Exports

Three new custom Puck fields for page-tree integration:

```typescript
import {
  createFolderPickerField,
  createPageSegmentField,
  createSlugPreviewField,
} from '@delmaredigital/payload-puck/fields'

// Folder picker with hierarchical tree
const folderField = createFolderPickerField({
  label: 'Folder',
  folderSlug: 'payload-folders',
})

// Page segment with auto-slugification
const segmentField = createPageSegmentField({
  label: 'Page Segment',
})

// Read-only slug preview
const slugField = createSlugPreviewField({
  label: 'URL Slug',
  hint: 'Auto-generated from folder + page segment',
})
```

#### New Export Paths

- `@delmaredigital/payload-puck/client` - Client components including `PuckConfigProvider`
- `@delmaredigital/payload-puck/rsc` - React Server Component exports
- `@delmaredigital/payload-puck/admin/client` - Admin-specific client components

### Changed

- Editor view now uses `DefaultTemplate` from `@payloadcms/next/templates`
- API routes now support `folder` and `pageSegment` fields in save payload
- Folder picker includes "Manage folders" link to `/admin/page-tree`

### Fixed

- Folder picker dropdown now appears inline (fixed `position: relative`)
- Folder picker refreshes folder list when opened (catches newly created folders)
- "No folder" selection no longer breaks the dropdown

---

## [0.2.0] - 2026-01-09

### Breaking Changes

#### Section Component Redesign
The Section component now has a two-layer architecture for more powerful layout control:

- **Section layer** (outer, full-width): Controls the full-bleed background, border, padding, and margin
- **Content layer** (inner, constrained): Controls the content area with max-width, background, border, and padding

**Field renames:**
- `background` → `sectionBackground`
- `border` → `sectionBorder`
- `customPadding` → `sectionPadding`
- `margin` → `sectionMargin`

**New fields:**
- `contentDimensions` - Max-width, min-height for content area (default: 1200px centered)
- `contentBackground` - Background for the content area
- `contentBorder` - Border around the content area
- `contentPadding` - Padding inside the content area

**Removed fields:**
- `fullWidth` - No longer needed; set `contentDimensions` to full width instead

#### Container Component Simplified
The Container component has been simplified to a single-layer organizational wrapper:

**Removed fields:**
- `innerBackground` - Use Section for two-layer backgrounds
- `innerBorder` - Use Section for two-layer borders
- `innerPadding` - Now just `padding`

**Migration:** If you were using Container's inner/outer backgrounds, migrate to Section which now provides this functionality with clearer naming.

### Added

- Changelog file to track breaking changes and new features

### Fixed

- Slot/DropZone now expands to fill container's minHeight in the editor
- RichText component now fills available width (removed Tailwind prose max-width constraint)
- Removed hardcoded padding defaults across components; now properly set via defaultProps

### Changed

- Section component now provides full-bleed background with constrained content area out of the box
- Container component simplified for basic organizational use cases
- Better field grouping in the editor panel (Section styling → Content styling)
- Default content area max-width of 1200px makes the two-layer design immediately visible
