# APG Onboard, Certify and Daily Progress

Alpha Premier Group's intern systems: three web apps with one HR sign-in, plus APG Intern Systems, a Tauri desktop app
showing the same three on Keystone's Firebase. npm workspaces, TypeScript, React 18, Express, Node's built-in SQLite.

## Read first

- `README.md`: what each app does, settings, data and privacy.
- `DESIGN.md` before any UI change.
- `docs/DESKTOP.md` before touching `client/src/desktop`, `client/src/link`, Firebase or `src-tauri`.

## Commands

Needs Node 22.13 or newer.

```
npm run seed         # demo HR account and made-up interns, into an empty database
npm run dev          # Onboard :5180, Certify :5181, Daily Progress :5182 (APIs :4310, :4320, :4330)
npm run typecheck    # every workspace
npm test             # every workspace; add -w server (or shared, certify, progress, client) for one
npm run build
npm run test:e2e     # the three apps in a real browser, on made-up data; run npm run build first
npm run desktop      # the desktop app, needs Rust
```

CI runs typecheck, test, build and test:e2e on every pull request. Run typecheck and tests before calling a change done.
On a busy PC a slow Onboard test can hit the 5-second limit; rerun in `server/` with `npx vitest run --testTimeout 30000`
before treating a timeout as a bug.

## End-to-end tests

Load the `e2e` skill (`.claude/skills/e2e`, the upstream text, unchanged) before writing, running or debugging one. What is
particular to this repo:

- `e2e/*.e2e.ts` drive the built screens on the real servers. `e2e/support/start.mjs` starts the three apps together, seeded, in
  a temporary folder it deletes after. It never opens `data/`. It needs ports 4310, 4320 and 4330, so stop a running copy first.
- `npx e2e run e2e/onboard.e2e.ts` runs one file. The first time, `npx @e2e-dev/web install chromium`. After a failure, read
  `.e2e/results/<test>/trace.md` before changing anything.
- Tests share one set of records in a run: change a different made-up intern than the other tests do, or add one.
- Exact locators by role and label, and assertions on what HR or the intern sees. No `agent.*` steps (there is no model key), no
  sleeps, no skips.
- They do not cover the desktop app. A server change is still checked in both (Rules).
- A new screen or flow gets a test here, and a bug fix gets the test that would have caught it.

## Layout

- `shared/`: requirements, statuses, hours, validation, certificate text. Reuse it before writing a helper.
- `server/`: Onboard's API, database, uploads, intern links, imports.
- `certify/` and `progress/`: the other two servers. They reach Onboard over the private bridge, never its database.
- `client/src/`: Onboard's screens, with `certify/`, `progress/`, `desktop/` and `link/` (the intern's phone page) inside.

## Rules

- **Never commit or print anything from `data/`**, `.env` files or `data/bridge.key`. It is interns' personal information,
  including medical papers. Use the seed data for tests and screenshots.
- **The desktop app runs the Onboard and Certify server code inside the page**, with sql.js in place of `node:sqlite` and
  small stand-ins for Express and multer. A server change must work in both.
- Database changes are new numbered migrations in `server/src/db/migrations` or `certify/src/db/migrations`. Do not edit one
  that has shipped.
- Write colours as theme tokens (`var(--ink)`), never literals, so light and dark both work.
- Who may read or write the desktop app's records is decided by the rules in the `apg-keystone` repo, not here.

## Git and releases

- This repo is shared. Work on a branch and open a pull request; do not push to `main`.
- Only when asked: `npm run deploy:link` publishes the live intern link page, and pushing a `v*` tag publishes a desktop
  release to every office computer.
- Commit messages and pull requests carry no co-author or AI attribution lines.
