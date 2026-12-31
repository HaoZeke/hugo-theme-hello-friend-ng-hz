# Pair two copies of the reader

Open the bookshelf and choose **Sync devices**. On the device that already has your notes, choose **Start on this device**, then **Show pairing code**. On the other device, scan the image, open the private link or paste the code into the bookshelf. Check the address of the site before you click **Connect and combine my notes**.

The first connection combines the notes on the two devices. It also brings over bookmarks, highlights, flashcards, their review dates and your place in each book. The reader checks when you open a book, return to a tab or go back online. While the tab is visible it also checks every 90 seconds. A change starts a check after a pause in editing. You can check immediately with **Sync now**.

## What stays where

The book and your choice of type, page color, voice and names for the highlight colors stay on the device. The browser keeps the pairing code, the last combined records and a local copy of the notes. An export date is local to the device that saved the file.

Two people who have the same link have the same access. Anyone with it can read, change or delete the shared copy. The site cannot recover a lost link for you. Save an annotations file from the notes panel as a backup, especially before clearing the browser or changing devices.

**Disconnect this device** forgets the code here. **Remove the server copy** asks for confirmation, then removes the current record and disconnects this device. Other devices keep their local notes and can disconnect when the reader tells them the copy has gone. Removing the record does not revoke a copy of the notes someone has already saved. If you lose a device, remove the server copy from a device you still have and start a new pairing.

## Enable the service on a site

The default build has no pairing controls or service. It can still move notes between devices in a file. To add sync to a site on Cloudflare Pages, use the same origin as the books and serve it over HTTPS.

1. Install `qr@0.7.2` as a build dependency in the root of the Hugo site. Only a build with sync enabled imports it. The browser draws the QR code itself.
2. Create a D1 database for this site. Apply [schema.sql](schema.sql) and [bind the database to the Pages Function](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases) as `READER_SYNC`. Keep preview data separate.
3. Add a file at `functions/api/reading.ts`. Adjust the path to your copy of the theme.

```ts
import { readingData, type Database } from "../../themes/hello-friend-ng-hz/services/reader-sync/server.ts";

export function onRequest({ request, env }: { request: Request; env: { READER_SYNC: Database } }) {
  return readingData(request, env.READER_SYNC);
}
```

4. In the site's Hugo configuration set either a same-origin path or an explicit `https://` endpoint URL under the existing parameters.

```toml
[params]
  readerSync = "/api/reading"
  # or an explicit HTTPS object-store/API endpoint that sends CORS headers
  # and RFC 9110 strong quoted ETags with 409/412 conditional conflict responses:
  # readerSync = "https://sync.example.org/api/reading"
```

5. Allow requests to the configured endpoint origin in the page's `connect-src` policy. Exclude the route from caching and redirects. Keep authorization headers and request bodies out of logs. Check how much traffic the site and database can serve and limit new pairings at the edge.

## What the server receives

The browser makes a random 32-byte code and derives a content key and a separate access credential with HKDF-SHA-256. A pairing link puts the code after the fragment sign. The reader removes the fragment from the current address before starting the other reader scripts. As with any browser application, the site and the scripts it loads must be trusted. They can read local storage. A browser that saves or shares a link can keep the code.

The browser sends the access credential in a request header. The row contains its digest, a revision, an expiry and an AES-GCM encrypted record. The record includes the book identifiers, places, quoted words, notes and cards. It uses a fresh random 12-byte IV per write and is padded in units of 4096 bytes. The server can see request times and sizes and can associate requests for the same row. Site visits and ordinary book downloads are separate requests.

The service accepts up to 256 active records by default. Each encrypted record can take up to 1 MiB. A write renews the 180-day expiry. Reads renew it at most once a day. Expired records cannot be read and the next creation clears them. Database recovery copies follow the provider's [retention period](https://developers.cloudflare.com/d1/reference/time-travel/).

## When two devices write

Each annotation has a stable identity. The text of a note and the color of a highlight have separate dates, as do the question and the review schedule of a card. The reader keeps the newer change to each field. For equal dates a deletion takes precedence and the device identifier breaks remaining ties. Device clocks matter when two edits to the same field are made offline. Deletion records travel with the rest of the book so an old device cannot put an unchanged note back.

A write or removal names the revision it read. After a conflicting write the reader fetches the newer copy and combines the changes again. A write cannot recreate a deleted record. On a device that has already seen the current revision, an unchanged check returns no record.

## Check a local build

The theme's unit tests exercise the SQL against an in-memory SQLite database. The browser test uses the same handler on the local example site. No Cloudflare account or production binding is needed. Build the example with `HUGO_PARAMS_READERSYNC=/api/reading`, including its EPUBs, as in the reader job in [typescript.yml](../../.github/workflows/typescript.yml).

```sh
node --test scripts/reader-sync*.test.ts
SITE=exampleSite/public ENGINE=firefox node --test scripts/reader-sync/browser.ts
```

Choose `chromium`, `firefox` or `webkit` for the engine. The test reads the QR pixels, pairs three browser profiles, stops and restarts the HTTP server, and checks the stored record and the controls for removing it.
