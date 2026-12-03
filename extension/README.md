# Roadmap Assistant Importer (Chrome extension)

Imports an SJSU MyRoadmaps program and its courses into StudyBuddy, from the
student's own browser (catalog.sjsu.edu blocks server-side fetching).

## Install
1. Download the repo as a zip (https://github.com/ibix16/StudyBuddy/archive/refs/heads/main.zip) and unzip it,
   or use your clone of the repo.
2. In Chrome (or Edge / Brave), go to `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select this `extension/` folder.
3. Open a program on catalog.sjsu.edu (MyRoadmaps catalog, e.g. `preview_program.php?catoid=10&poid=8855`).
4. Click **Import to Roadmap Assistant** (bottom-right of the page).

By default the extension imports into the deployed app, https://study-buddy-theta-rose.vercel.app.

## Development
Run the app with `npm run dev`, then open the extension's popup and set the App URL to
`http://localhost:3000`, then click **Save**. Clear the field and save to go back to the deployed
app. Any other app URL works too: Chrome asks you to allow it when you save. After editing the
extension's files, click the reload icon on its card in `chrome://extensions`.

## How it works
- `content.js` sends the rendered program page to `POST /api/import/program`, which answers with the
  course pages it doesn't have yet. It then fetches those course pages from the catalog **one every
  3 seconds** (max 200 per run) and sends each to `POST /api/import/course`; prerequisite courses
  linked from those pages are queued too. Already-cached courses are never fetched again.
- `background.js` makes the calls to the app (host permissions, so no CORS setup is needed).
- If the app answers `429 Too Many Requests`, the extension waits the `Retry-After` time (up to
  2 minutes, with a countdown) and retries the same course; longer waits stop the import, and
  running it again later continues where it left off.
- It never touches `/ajax/` URLs (disallowed by the catalog's robots.txt). If the catalog shows a
  verification challenge, the import stops and asks you to reload the page; re-running continues
  where it left off.
