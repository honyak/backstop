# Backstop results site

A static site that shows the scoreboard, the test cases, the policies and replays of
recorded conversations: the first run of every case and every run that failed. It reads only the JSON files in `data/`, which
`npm run site:data` in the repository root writes from the saved runs. No number on a
page is typed in: counts, rates and rule statistics are computed from those files.

## Build

Needs Node 24 or later.

```bash
npm install
npm run build        # writes the static site to out/
npm run serve        # serves out/ on http://127.0.0.1:4173
```

Options (environment variables):

- `SITE_BASE_PATH` serves the site from a sub-path, for example `SITE_BASE_PATH=/backstop npm run build`.
- `SITE_DATA_DIR` reads the JSON from another folder than `data/`.

The site makes no requests to other hosts: no web fonts, scripts, analytics or images.

## Test

```bash
npx playwright install chromium   # once
npm run build
npm run test:e2e                  # checks the files in out/, does not build
```

The smoke test loads each page type, fails on console errors or requests to other hosts,
opens a replay, checks that it shows an action call, and steps through it with the
arrow keys. Set `SITE_BASE_PATH` for the test if the build used one.

## Layout

| Path | What |
|---|---|
| `app/` | Pages: results, run list, replay, cases, policies, diary |
| `components/` | Scoreboard, case grid, replay viewer, small markdown renderer |
| `lib/` | Data loading, data types, formatting, transcript-to-steps conversion |
| `scripts/serve-out.mjs` | Dependency-free static server for `out/` |
| `e2e/` | Playwright smoke test |
