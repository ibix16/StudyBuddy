# StudyBuddy

**StudyBuddy** turns an official SJSU MyRoadmaps degree plan into a personal one. Mark the courses you've taken and it shows what's left, what each course requires, and a semester-by-semester plan.

**Live app:** https://study-buddy-theta-rose.vercel.app

> StudyBuddy is an advising aid, not an official degree audit. Always confirm your plan with an SJSU advisor.

---

## Features
- **Progress:** your roadmap by year and term. Mark courses completed, in progress or planned, and assign courses to GE and elective slots.
- **Prerequisites:** a graph of which courses unlock which, colored by your status (completed, can take, blocked).
- **Plan:** an automatic term-by-term schedule based on prerequisites, a unit limit, a start term and a major-first preference, with an estimate of semesters remaining.


## How it works
1. **Import:** the SJSU catalog blocks server-side scraping, so a **Chrome extension** reads the official program and course pages from the student's browser and sends them to the app.
2. **Parse and store:** the server parses the pages into structured data and stores it in **Supabase**, shared by every student.
3. **Plan:** the browser combines that data with your own course entries to build the three views.

Imports are protected: the first import wins and is never overwritten, unexpected pages are rejected, and requests are rate-limited.

---

## Using the live app
1. Open the [live app](https://study-buddy-theta-rose.vercel.app), enter your major and catalog year, and click **Continue**.
2. **Already imported?** Click **Open plan**. You're done.
3. **Not imported yet?** Install the extension once (below), then:
   - click the search button to find your roadmap and open the **catalog.sjsu.edu** result for your year;
   - click **Import to Roadmap Assistant** (bottom-right of the catalog page);
   - go back to StudyBuddy. Your plan opens automatically.

### Installing the extension (Chrome, Edge or Brave)
1. On the onboarding page, click **Download the extension (.zip)** and unzip it.
2. Go to `chrome://extensions` (type it into the address bar).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the **`extension`** folder inside `StudyBuddy-main`, the folder that contains `manifest.json`.

---

## Running locally
**Requirements:** Node.js and npm.

```bash
git clone https://github.com/ibix16/StudyBuddy.git
cd StudyBuddy
npm ci
npm run dev          # http://localhost:3000
```

Without configuration, the app stores catalog data **in memory**, so it resets on restart. To import locally, open the extension's popup, set the App URL to `http://localhost:3000` and click **Save**.

**Production build:**
```bash
npm run build && npm run start
```


---

## Testing
```bash
npm test             # Vitest regression suite, runs offline
npm run typecheck    # run after a build, which generates Next.js route types
npm run lint
```
Optional tests against a real Supabase database:
```bash
SUPABASE_TEST=1 npx vitest run src/lib/cache.test.ts src/lib/server/rateLimit.test.ts
```

---

## Project structure
```
extension/            Chrome extension (catalog importer)
src/app/              Next.js pages and API routes (/api/import, /api/catalog, /api/admin)
src/components/       Onboarding and the Progress, Prerequisites and Plan views
src/lib/catalog/      Catalog parsers, prerequisite parser, import service, store
src/lib/engine/       Requirement status, prerequisite graph, semester planner
src/lib/server/       Supabase storage, rate limiting, admin access
src/lib/student/      Student progress saved in the browser
supabase/schema.sql   Database setup
```

## Tech stack
Next.js (App Router), React, TypeScript, Tailwind CSS, React Flow and dagre (graph), Zod (validation), cheerio (HTML parsing), Supabase (PostgreSQL), Vitest, deployed on Vercel.

## Limitations
- Imports need a desktop Chromium browser and the extension.
- Some prerequisite text (conditions, waivers) can't be parsed reliably. Those courses show a warning instead of being blocked.
- Plans assume every course is offered every term.
- Progress is stored per browser and doesn't move between devices.

