# Acalog page fixtures

Real HTML saved from catalog.sjsu.edu, used to build and test the parsers.
Never edit these by hand; re-save if a page changes.

## Layout & naming

```
programs/catoid-<catoid>_poid-<poid>.html     # rendered DOM (console method)
courses/catoid-<catoid>_coid-<coid>.html      # raw HTML (Cmd+S, "HTML Only")
index/<what>_catoid-<catoid>.html             # catalog list, program list, etc.
sources.json                                  # where each file came from
```

## How to save

- **Program pages** — this is what the extension will read (the rendered page).
  Open the page, open DevTools console (Cmd+Opt+J), run:
  `copy(document.documentElement.outerHTML)`, then paste into the file.
- **Course pages** — this is what the extension's background fetch will receive.
  Open `preview_course_nopop.php?catoid=…&coid=…`, press Cmd+S, choose
  format **"Webpage, HTML Only"**.

Then run `npm run fixtures:rename` from the repo root. Files can have any name and sit
anywhere in this folder; the script reads the catoid/poid/coid from inside each page,
moves it to the right folder and name, and adds it to `sources.json`. It also warns about
duplicates and about empty bot-challenge saves. Add your own `notes` in `sources.json`
afterwards (e.g. "CS 146 — and/or + grade + consent").
