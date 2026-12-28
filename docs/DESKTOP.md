# APG Intern Systems, the desktop app

APG Intern Systems is the interns' systems as one program installed on each computer, modelled on the other APG apps
Keystone opens (the attendance tracker, the ID Maker, Alpha Branding Studio): a Tauri desktop app with installers on
this repository's GitHub releases, signed in with a **Keystone account**, keeping its records in **Keystone's Firebase
project**. So it works the same on every computer that has it, and no office computer has to be on.

<p align="center">
  <img src="screenshots/desktop-systems.png" width="760" alt="APG Intern Systems: Choose a system, after signing in with a Keystone account" />
</p>

## What is in it

| System | Records in Keystone's Firebase | Its files (Firebase Storage) |
| --- | --- | --- |
| APG Daily Progress | `keystone/apg/isys_progress`, and each task in `keystone/apg/isys_progress_tasks` | none |
| APG Onboard | `keystone/apg/isys_onboard` | `keystone/apg/files/isys-onboard/` |
| APG Certify | `keystone/apg/isys_certify` | `keystone/apg/files/isys-certify/` |

The desktop app started empty: nothing is copied in from the office computer's SQLite files. The web version
(`npm start`) keeps running as before for whoever still uses it, with its own records.

## How it works

- **The app** (`src-tauri/`) is one window showing the pages in `client/dist-desktop` (`client/desktop.html`, built as `index.html`;
  `client/src/desktop/`): the chooser at `/`, then `/progress`, `/onboard/…` and `/certify/…`. The pages talk to
  Firebase themselves with the Firebase SDK. The native side keeps no records, keys or server, and gives the pages
  nothing of the computer beyond what a browser tab has.
- **Signing in** (`client/src/desktop/cloud.ts`) is a Keystone account: an email and password the CEO made in Keystone's
  User Accounts. A sign-in opens the records only when it is a member of APG's records (`keystone/apg/members/{uid}`),
  as in Keystone and the attendance tracker. "Forgot your password" sends Firebase's reset email, the same one Keystone
  sends. The sign-in stays on the computer until Sign out: only an account Keystone refuses is signed out, never one
  that could not be checked, as on weak Wi-Fi, where the page says that the records did not open and offers to try again. Onboard's and Certify's own accounts, passwords and backups
  are Keystone's here: their screens say so instead.
- **APG Daily Progress** (`client/src/progress/`) is the same screens as the web version, with the same saving
  (`services/sync.ts`): one records file with a version, saved a few seconds after each change, and a save that never
  overwrites what another computer saved since (the person chooses). On the desktop the file is kept in Firestore
  (`services/firebaseBackend.ts`): a `head` document naming the version, who saved it and when, and the version's
  text in parts of at most 300,000 characters (`v{n}p{i}`), since a document holds at most 1 MiB. A save writes the
  new parts and moves the head in one transaction, refused when the head moved since the page opened the records.
- **Daily Progress is live on the desktop** (`services/liveSync.ts`, `live.ts`, `liveFirestore.ts`): each task is also
  saved on its own, `keystone/apg/isys_progress_tasks/{task}`, a moment after it changes, and every open computer
  listens to those saves, so another computer's change shows in about a second and nobody is asked whose changes to
  keep. A row another computer changed lights up in gold for a moment and says who changed it ("Ben · just now",
  `services/recentEdits.ts`) for two minutes. A save names only the fields that changed (the first save of a task names them all), and the counts' + and −
  are saved as differences, so two people editing one task keep both changes; where both changed the same field, the
  later save stays. A removed task is saved as `removed`, never deleted, so every computer hears of it; the save keeps
  the fields it had, and the page offers **Undo** for a few seconds (`components/RemovedNotice.tsx`). Each save is
  stamped with the time the server took it (`at`, held to it by Keystone's rules), and the records as a whole carry
  `liveMark`, the time of the last task they hold: a computer that opens reads the records, then only the tasks saved
  after that time. One that opens with 300 or more on top saves the whole again ("folds"), so opening stays a few
  hundred reads. The records as a whole are otherwise saved when the other records change (interns, school report
  edits, turnovers); when another computer saved them meanwhile, each intern, edit and turnover is kept as whichever
  computer changed it. Changes not saved yet are kept in the browser and saved the next time the page opens. Without
  Keystone's rule for `isys_progress_tasks`, the records are saved whole as before, so the app and the rule can be
  released in either order. When the single tasks only do not come in time, the page says that the records did not open:
  saved whole, it would show old tasks and its saves would give way to them.
- **APG Onboard and APG Certify run their own server code in the page** (`client/src/desktop/server/`,
  `vite.desktop.config.ts`). The same routes, rules and SQL as `npm start`, unchanged, on stand-ins: SQLite is sql.js
  (WebAssembly) shaped like `node:sqlite`, Express and multer are small stand-ins, and `fetch('/api/…')` is answered in
  the page instead of going out. Certify asks Onboard for interns over the same bridge as on the office computer,
  answered in the page too.
- **Their records** are each system's SQLite file, gzipped, kept like Daily Progress's: a `head` and the version's parts
  as bytes (`desktop/server/system.ts`). A request that changes something saves a new version before it answers; when
  another computer saved since, the page opens that version and runs the request again on it, so both changes are kept.
  When the save is refused, the request is not done and the screen says why. Each page follows the head, so another
  computer's changes appear without a reload.
- **Their files** (scanned papers, ID pictures, certificates, signatures) go to Firebase Storage before the version that
  names them is saved, and are removed after the version that dropped them is. Only members read them.
  An upload that stands still for 45 seconds is given up with a word about the internet, since every other request
  waits behind it; one that is only slow goes on, and the page says how far it is (`Sending.tsx`).
- **The interns** for Daily Progress come from APG Onboard, as on the office computer: each time the records open,
  Onboard's roster (`GET /api/bridge/roster`, every intern with an APG employee ID) is brought into the intern list by
  employee ID (`progress/services/roster.ts`). Daily Progress has no server here, so it starts Onboard in its page and
  asks it with the bridge's key, as Certify does (`askOnboard`, `desktop/systems.ts`). An intern past their
  last day, marked Incomplete or Terminated, or archived in Onboard is archived in Daily Progress; having the required
  hours does not end it. One Onboard says is on OJT again is made Active again, unless HR archived them in Daily Progress
  itself. A finished intern it did not have is never added. While the page is open it listens to the list Onboard shares
  (`isys_shared/roster`), so an intern added in Onboard is there without a reload.
- **ID cards.** Add intern in Onboard lists the interns who have an ID card and are not in Onboard yet
  (`components/IdCardPicker.tsx`, `idCards.ts`). The cards are Keystone's list of issued IDs, `keystone/apg/idreg`, which the
  Alpha Premier ID Maker writes and any member may read (Keystone docs/adr/0025). `desktop/onboard/idCards.ts` reads the
  cards marked `intern` each time the form opens, and writes nothing there. Employees' cards, and cards from before the ID
  Maker asked who a card is for, are not listed. A name corrected in the ID Maker later does not change the intern's record.
- **Hours and last days** connect Onboard to the attendance tracker (Keystone docs/adr/0083), by employee ID:
  - **In:** `desktop/onboard/sheetHours.ts` listens to `keystone/apg/internhours`, which the tracker writes from the INTERN
    DTR sheet, and sends what it hears through Onboard's own `POST /api/hours/sheet` (`server/src/sheetHours.ts` has the
    rules). Two computers doing so at once is harmless: the second finds nothing to change and saves nothing.
  - **Out:** `desktop/onboard/lastDays.ts` keeps `keystone/apg/internended` the same as the last days in each version this
    computer opens or saves. After one, the tracker turns the intern's card off and Keystone reminds the CEO of their
    account. Only the day is shared, never how the internship ended. It is taken back when HR clears it, not when the
    record is deleted or its employee ID corrected.
  - Until the tracker shares hours, the screens say nothing of either, as in the office version.
- **Who may read and write** is decided by Keystone's `firestore.rules` and `storage.rules` (Keystone docs/adr/0070 and
  0071): any member reads and saves these records; a save names its own member; nobody removes a head; someone who is
  not a member sees nothing.

## Intern links

On the office computer an intern's link opens Onboard's own server. The desktop app has no server on the office network
for a phone to reach, so its links open **the intern link page** instead: the same submit screens
(`client/src/link/`, `client/link.html`), on Keystone's Firebase Hosting (`https://apg-keystone.web.app/submit/<token>`,
`firebase.json`). The two meet in Keystone's Firebase (`client/src/internLink.ts`):

- **What the link shows.** After each saved version, any computer with Onboard open publishes each open link's view
  (what Onboard's own `GET /api/submit/<token>` answers) to `keystone/apg/isys_links/<token>`, with the intern's email
  address and the link's expiry. It removes the documents of links that were turned off, expired or archived
  (`desktop/onboard/links.ts`). A link is made only once the intern's record has an email address, one by one or for
  many interns at once. Files come as PDFs or pictures: Keystone's `storage.rules` take no Word file from an intern.
- **Signing in.** Having the link opens nothing. The page asks for the intern's email address and Firebase emails a
  sign-in link to it (`client/src/link/SignIn.tsx`). Signed in with the address on the record, the intern reads that
  one document until the link expires; any other address, or none, is refused by Keystone's rules. The page never says
  whether an address is the one HR has. The intern stays signed in on that phone until **Sign out**, and the email field
  shows the address they signed in with, read-only.
- **A password made beforehand is no use.** Anyone can make a Firebase account with a password for someone else's
  address, and once its owner verifies it with a sign-in link, that password would sign in as them. So each time an
  intern signs in from an emailed link, the page gives the account a random password nobody knows, which also ends the
  account's other sessions. Keystone's rules never open a link to a Keystone member, so this never touches a member's
  account.
- **What the intern sends** goes to that link's inbox, `isys_links/<token>/inbox/<id>`, with its files in Storage under
  `keystone/apg/intake/<token>/`. The signed-in intern can add requests while the link is open; they can never read them
  back.
  The page shows the change as Onboard would make it straight away, kept on the phone until it is in.
- **Taking it in.** Any computer with Onboard open claims each request (one computer at a time), runs it through
  Onboard's own submit routes, exactly as the office server would take it from the phone, then records it as received,
  or refused with Onboard's sentence (which the intern's page then shows), and removes it and its files. With no
  computer open, requests wait in the inbox. What was sent before a link closed is taken in too, up to 60 days later:
  each request carries the time Firebase took it, which Onboard holds against when the link expired or was turned off.
  Taken in late, it changes nothing HR changed since, nor anything the intern sent again after it (`sent_answers`), and
  the activity log says what was kept. Refused on a closed link, it is noted on the intern's record for HR.

The link page is a separate build (`npm run build:link -w client`, into `client/dist-link`), deployed with
`npm run deploy:link` (Firebase Hosting on `apg-keystone`, needs a Firebase sign-in that may deploy). Its headers
(`firebase.json`) keep the address out of other sites' logs (`Referrer-Policy: no-referrer`), out of search engines,
and out of frames.

## Getting it

Keystone's **Intern Systems** shortcut on Home opens the app, installs it from the latest release when the computer
does not have it, and shows "Update to …" when a newer release is out. Without Keystone, download the installer for the
computer from the latest release: `…_x64-setup.exe` on Windows, `…_aarch64.dmg` on an Apple-silicon Mac,
`…_x64.dmg` on an Intel Mac. The app is not code-signed, so Windows SmartScreen and macOS ask on first open, as for the
other APG apps.

## Releasing

1. The release builds against Keystone's project, `apg-keystone`, with the web config of Keystone's web app written in
   `.github/workflows/release.yml`, and opens interns' links at `https://apg-keystone.web.app`. They name the project
   and are not secrets. To build against another project, set repository variables of the same names (Settings ›
   Secrets and variables › Actions › **Variables**).
2. Keystone's `firestore.rules` and `storage.rules` with the `isys_…` and `intake` rules must be published to the
   project (`firebase deploy --only firestore:rules,storage` from Keystone), or every save is refused.
3. The intern link page must be on the project's Hosting (`npm run deploy:link`, with the same `VITE_FIREBASE_*`
   variables as the release), or links made in the app open nothing. Its sign-in needs **Email link (passwordless
   sign-in)** switched on under Authentication › Sign-in method › Email/Password, and the Hosting address
   (`apg-keystone.web.app`) among Authentication's authorized domains (a project's own Hosting addresses are by
   default).
4. Push a tag: `git tag v0.2.0 && git push origin v0.2.0`. `.github/workflows/release.yml` builds Windows and both Macs
   and publishes the release once all three installers are attached.

## Developing

```bash
npm install
# Keystone's project, or the emulators with a demo project:
VITE_FIREBASE_API_KEY=… VITE_FIREBASE_PROJECT_ID=… VITE_FIREBASE_APP_ID=… npm run desktop
```

`npm run desktop` opens the app with the pages served on port 5183 (`npm run dev:desktop -w client` serves them alone,
in a browser at http://localhost:5183/). With `VITE_FIREBASE_PROJECT_ID=demo-…`,
`VITE_FIREBASE_AUTH_EMULATOR=127.0.0.1:9099` and `VITE_FIREBASE_FIRESTORE_EMULATOR=127.0.0.1:8085` the pages use the
Firebase emulators instead (Keystone's `e2e.firebase.json` starts them with Keystone's rules). `npm run build:desktop`
builds the installer for this computer. Linux needs WebKitGTK (`libwebkit2gtk-4.1-dev`) to build.

Onboard and Certify also need `VITE_FIREBASE_STORAGE_EMULATOR=127.0.0.1:9199` with the emulators. For interns' links,
serve the link page with `npm run dev:link -w client` (port 5184, the same variables) and start the desktop pages with
`VITE_INTERN_LINK_URL=http://localhost:5184`. The Auth emulator sends no email: the sign-in links it would have sent
are listed at `http://127.0.0.1:9099/emulator/v1/projects/<project>/oobCodes`.

`npm test` runs the in-page servers' tests (`client/src/desktop/test/`): the Express stand-in, saving to Firebase and
replaying on a newer version, the link requests, and Onboard's server tests again on sql.js.

## Inside Keystone

The same pages also open as part of Keystone, at `/interns` of its own address, on Keystone's sign-in (Keystone's
docs/adr/0088). Keystone's `scripts/intern-apps.mjs` builds them from a checkout of this repository, with
`VITE_INSIDE_KEYSTONE=1` (`client/src/place.ts`), into its own build. They keep their look, with a way back to Keystone at the top.

**Signing out.** Ten minutes unused signs out here as in Keystone, with the same "Still there?" for the last minute
(`client/src/desktop/idle.ts`, `StillThere.tsx`). Use in any tab counts for all of them.

Whether they are inside it or this desktop app:

- **Onboard and Certify open for the CEO, staff, IT, HR and HR's interns** (`client/src/access.ts`), as Keystone's rules do,
  until Keystone's Roles screen ticks something else for a role.
- **What they share** is under `keystone/apg/isys_shared`: `roster` (interns' names, which Daily Progress reads) and
  `onboard` (what waits on HR, for Keystone's Home), both from Onboard (`server/src/keystoneLists.ts`), and `progress`
  (how many are in today). Never a paper, hours or a reason.
- **Days HR excused** come from `keystone/apg/excused` (`client/src/excused.ts`): who and when. The pace does not count them.
- **Signatories named in Keystone's Company Details** take the place of Certify's own (`certify/src/keystoneSignatories.ts`).

Inside Keystone the three systems share **one page** (`client/src/desktop/stage.tsx`), so moving between them signs in,
connects and reads the records only once:

- **Each system opens once and is kept.** The other two open by themselves a moment after the first. Onboard's and
  Certify's screens are drawn again at the address, filters and scroll they were left at; Daily Progress's screen is
  hidden, not closed, and goes on saving. A red dot on its tab says that a save failed.
- **The tabs belong to the page**, not to a system's header (`client/src/components/KeystoneBar.tsx` keeps their room
  free), so they are in the same place in all three.
  They are equally wide, so the gold pill only slides, and they stay up while a move is on its way: hiding them, even for
  a moment, ends the slide.
- **Only the open system's stylesheets are on.** Onboard's and Certify's styles and Daily Progress's say different things
  of the same elements. The build writes which stylesheet is whose into the page (`systemStyles` in
  `client/vite.desktop.config.ts`), and `stagePlan.ts` decides from it.
- **Another system is opened with `appUrl` in a link, or `goToSystem` (`client/src/stage.ts`) from code.** A form with
  unsaved changes uses `useUnsavedWarning` or `useLeaveGuard`, and is then asked about before a move too.

In the desktop app each system is still a page of its own.
