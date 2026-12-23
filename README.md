# Christmas with CCC

Live site: https://christmaswithccc.com

## Editing
Staff edit at https://app.pagescms.org → `cccomaha/christmas-with-ccc`.
The sidebar follows the page from top to bottom:

1. Service times (enter once; cards, calendar buttons, invite options and Google event listings update automatically)
2. Top of page and story
3. Photo booth
4. What to expect
5. Photo gallery
6. Watch online
7. FAQ
8. Invite
9. Closing (Bethlehem)
10. Links, sharing and Google

Hand-written text that mentions times (FAQ answers, Google description,
text-a-friend message, social preview graphics) needs updating by hand.

Formatting in text fields: `*italic*` and `[link text](https://...)`.
Photos: keep uploads under 2 MB; larger ones are shrunk automatically.

## How it builds
Netlify runs `npm run build` (see `netlify.toml`), which fills the
templates in `src/` with `content/*.json` and writes the site to `dist/`.
Static files (images, the Quest game) live in `public/` and are copied as-is.

## Link previews
One link works everywhere. `netlify/edge-functions/social-preview.js`
serves the wide share graphic to social crawlers (Facebook, LinkedIn, X,
Slack...) and the tall 4:5 graphic to iMessage, Android texting and everyone
else. No need to share /share anymore.

## Photo booth
The section links to the SmugMug gallery set in Pages CMS: 3. Photo booth.
The short link christmaswithccc.com/photos goes to the same gallery (for signs
and QR codes) and keeps working even when the section is hidden.

The picture shows the newest photo in that gallery (`netlify/functions/latest-photo.mjs`),
usually within a minute or so of the upload. It needs a `SMUGMUG_API_KEY`
environment variable in Netlify (the key only, not the secret). Until then, or if
the gallery is empty or SmugMug is down, the sample picture stays up.
`/api/latest-photo?debug=1` says what's wrong.

## Live bar
While the YouTube channel in section 6 is live, a bar with a tassel appears
across the top of the page; clicking it slides down the stream. The page asks
`/api/live` (`netlify/functions/live.mjs`) once a minute, but only from 5 minutes before
to 75 minutes after each Christmas service and each weekly stream time. Netlify caches that
answer for 60 seconds, so YouTube is checked about once a minute in total.
Test it any time with `https://christmaswithccc.com/?live=` plus a YouTube video ID or link.
Turn it off in Pages CMS: 6. Watch online → Live bar on.

YouTube blocks servers from reading the channel's /live page ("confirm you're
not a bot"), so the check uses the official YouTube Data API. It needs a
`YOUTUBE_API_KEY` environment variable in Netlify (Google Cloud → APIs &
Services → enable YouTube Data API v3 → Credentials → API key). Each check
uses 2 of the 10,000 free daily units. `/api/live?debug=1` shows what
YouTube answered and works outside stream times too.

## Stats
Private counts at https://christmaswithccc.com/stats/ (needs the STATS_KEY
environment variable in Netlify; enter that key on the page). `public/t.js`
counts page views and key clicks with no cookies and nothing personal stored;
`netlify/functions/t.mjs` saves them to Netlify Blobs and
`netlify/functions/stats.mjs` adds them up. Open any page with `?notrack=1`
to stop counting your own visits on that browser.
